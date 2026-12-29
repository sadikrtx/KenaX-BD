import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Send,
  ExternalLink,
  Check,
  Sparkles,
  PhoneCall,
  ShoppingBag,
  Clock,
  ArrowLeft,
  Truck,
  Search,
  Trash2,
  CheckCircle2,
  Info,
  Star,
  Copy,
} from 'lucide-react';
import { WhatsAppIcon as SiWhatsapp, TelegramIcon as SiTelegram, MessengerIcon as SiMessenger } from './common/BrandSocialIcons';
import { CustomerRecord, SiteSettings, Order, Product } from '../types';
import {
  BANGLADESH_LOCATIONS,
  BANGLADESH_DIVISION_NAMES_BN,
  BANGLADESH_DISTRICT_NAMES_BN,
} from '../data/bangladeshData';
import { ClickableOrderId } from './common/ClickableOrderId';
import { KenaXLogo } from './KenaXLogo';
import { evaluateChatBotRules, searchCatalogHierarchicalMatrix } from '../lib/chatBotRuleMatcher';
import { resolveGroundedStoreAnswer } from '../lib/groundedStoreAnswer';
import { getEnvApiHeaders, isPreviewEnvironment } from '../utils/envHelper';
import { buildBackendApiUrl } from '../lib/appEnv';
import {
  captureCustomerMemoryApi,
  ensureServerClockCalibrated,
  recordBotOrderLink,
  flagConversationHumanRequest,
  logStorefrontChatExchangeToBackend,
  syncInboundXadikMerchantEvents,
} from '../lib/chatBotApiClient';
import { getUnifiedDeliverySettings } from '../utils/deliveryZoneHelper';
import {
  getUnifiedConversationById,
  getUnifiedConversationByPhone,
  isJsonContentResponse,
  reconcileUnifiedConversationFromServer,
  recordStorefrontChatExchange,
  setUnifiedHumanTakeover,
  sortChatBotMessagesChronologically,
  subscribeChatBotUnifiedSync,
} from '../lib/chatBotUnifiedSync';
import { canonicalizeBdPhone } from '../utils/phoneUtils';
import {
  calibrateServerClock,
  formatDhakaTime,
  getCalibratedNowIso,
  getCalibratedNowMs,
  hasServerClockCalibrated,
} from '../utils/formatters';
import { enrichProductsWithPopularity, getSortedPopularProducts } from '../utils/productPopularity';
import { useHistoryModal } from '../utils/navigationHistory';
import {
  INTEGRATIONS_UPDATED_EVENT,
  fetchStorefrontXadikWidgetConfig,
  usePayVerifyPublicNumbers,
} from '../lib/integrationsApiClient';
import {
  getCheckoutEligibleGateways,
  matchPayVerifyMethodKey,
  resolveEffectivePaymentGateways,
  type EffectivePaymentGatewayConfig,
} from '../utils/payverifySyncHelper';
import { IntegrationLogo } from './admin/integrations/IntegrationLogo';
import { getEngineMeta, getSourceBotBadgeLabel, normalizeEngineKey } from '../lib/aiEngineRegistry';
import { resolveXadikDisplayBotName } from '../lib/aiStatusSnapshot';
import {
  enqueueXadikSyncEvent,
  extractConfirmedXadikSync,
  makeStableEventId,
  reconcileXadikSyncEventResult,
  recordXadikWidgetVisit,
} from '../lib/xadikSyncOutbox';
import { registerCustomerViaServer } from '../lib/firebase';
import {
  buildPhoneCustomerId,
  isPseudoStaffCustomerId,
  normalizePhoneKey,
} from '../utils/customerPhoneIdentity';

interface CustomerFloatingChatProps {
  currentCustomer: CustomerRecord | null;
  siteSettings: SiteSettings;
  onAddOrder?: (newOrder: Order) => Promise<Order | void> | void;
  products?: Product[];
  onOpenProductDetail?: (product: Product) => void;
  orders?: Order[];
  wishlist?: Product[];
  cart?: any[];
  defaultOpen?: boolean;
}

interface OrderCartItem {
  product: Product;
  quantity: number;
  selectedColor?: string;
  selectedColorImage?: string;
  selectedSize?: string;
}

interface ChatMessage {
  id: string;
  sender: 'customer' | 'support' | 'bot';
  text: string;
  timestamp: string;
  rawTimestamp?: string;
  seq?: number;
  status?: 'sent' | 'delivered' | 'read';
  sourceBot?: string;
  sourceBotLabel?: string;
  staffName?: string;
  actionLinks?: Array<{ label: string; url: string; type: string }>;
  suggestedProducts?: any[];
  productSectionTitle?: string;
  productTitleChips?: string[];
  categoryChips?: string[];
  quickReplies?: Array<{ label: string; text: string; icon?: string }>;
  isTrackForm?: boolean;
  trackedOrder?: any;
  orderData?: {
    orderId: string;
    productName: string;
    productId?: string;
    productImage?: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
    totalAmount: number;
    deliveryCharge: number;
    customerName: string;
    customerMobile: string;
    deliveryAddress: string;
    deliveryZone: 'dhaka' | 'outside';
    paymentMethod: 'cod' | 'advance_delivery' | 'full_advance';
    selectedColor?: string;
    selectedSize?: string;
    variant?: string;
    status: 'pending';
  };
}

// Helper function to render formatted text with bold Markdown (**bold**), bullet items, and paragraphs cleanly
function renderFormattedMessage(text: string) {
  if (!text) return null;
  const lines = text.split('\n');

  return (
    <div className="space-y-1.5 leading-relaxed text-xs">
      {lines.map((line, lIdx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={lIdx} className="h-1" />;
        }

        const isBullet = trimmed.startsWith('•') || trimmed.startsWith('- ') || trimmed.startsWith('* ');
        const contentText = isBullet ? trimmed.replace(/^[•\-\*]\s*/, '') : trimmed;

        // Parse **bold** syntax
        const parts = contentText.split(/(\*\*.*?\*\*)/g);
        const renderedParts = parts.map((part, pIdx) => {
          if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
            const boldInner = part.slice(2, -2);
            return (
              <strong key={pIdx} className="font-black text-slate-950 dark:text-white">
                {boldInner}
              </strong>
            );
          }
          return part;
        });

        if (isBullet) {
          return (
            <div key={lIdx} className="flex items-start gap-1.5 pl-1">
              <span className="text-emerald-600 dark:text-emerald-400 font-bold mt-0.5">•</span>
              <span className="flex-1 text-slate-800 dark:text-slate-200">{renderedParts}</span>
            </div>
          );
        }

        return (
          <p key={lIdx} className="text-slate-800 dark:text-slate-200">
            {renderedParts}
          </p>
        );
      })}
    </div>
  );
}

export const CustomerFloatingChat: React.FC<CustomerFloatingChatProps> = ({
  currentCustomer,
  siteSettings,
  onAddOrder,
  products = [],
  onOpenProductDetail,
  orders = [],
  wishlist = [],
  cart = [],
  defaultOpen = false,
}) => {
  const { payverifyState } = usePayVerifyPublicNumbers();
  // Active chat modal: 'none' | 'ai_bot'
  const [activeChatModal, setActiveChatModal] = useState<'none' | 'ai_bot'>(
    defaultOpen ? 'ai_bot' : 'none'
  );
  useHistoryModal(activeChatModal !== 'none', () => setActiveChatModal('none'), 'floating-chat-modal');
  const [isSpeedDialOpen, setIsSpeedDialOpen] = useState(false);
  const [hasUnread, setHasUnread] = useState(false);
  const [showGreetingTooltip, setShowGreetingTooltip] = useState(!defaultOpen);
  const [isSupportMenuOpen, setIsSupportMenuOpen] = useState(false);

  // 2.5-second auto-dismiss greeting tooltip upon initial load or browser reload/refresh
  useEffect(() => {
    setShowGreetingTooltip(true);
    const timer = setTimeout(() => {
      setShowGreetingTooltip(false);
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  // Floating Chatbot Draggable Position state
  // Default is ALWAYS null (anchored cleanly in bottom-right corner)
  const [customPosition, setCustomPosition] = useState<{ side: 'left' | 'right'; y: number } | null>(null);

  // Clear any legacy absolute position data from storage so it never glitches into the center
  useEffect(() => {
    try {
      localStorage.removeItem('kenax_chatbot_position');
      sessionStorage.removeItem('kenax_chatbot_position');
    } catch {}
  }, []);

  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ clientX: number; clientY: number }>({ clientX: 0, clientY: 0 });
  const buttonStartPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const currentDragPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const hasDraggedRef = useRef(false);
  const isPointerDownRef = useRef(false);
  const triggerButtonRef = useRef<HTMLButtonElement>(null);

  // Keep button within window bounds on resize with edge snapping (anchored to side)
  useEffect(() => {
    const handleResize = () => {
      // In mobile view (window.innerWidth < 768), if user hasn't explicitly dragged in this session,
      // always reset to default bottom-right corner so it never glitches into center on resize or rotation!
      if (window.innerWidth < 768 && !hasDraggedRef.current) {
        setCustomPosition(null);
        if (chatContainerRef.current) {
          chatContainerRef.current.style.left = '';
          chatContainerRef.current.style.top = '';
          chatContainerRef.current.style.right = '';
          chatContainerRef.current.style.bottom = '';
        }
        return;
      }
      setCustomPosition((prev) => {
        if (!prev) return null;
        const btnSize = 56;
        const isMobile = window.innerWidth < 768;
        const bottomNavHeight = isMobile ? 84 : 40;
        const clampedY = Math.max(50, Math.min(window.innerHeight - btnSize - bottomNavHeight, prev.y));
        return { side: prev.side, y: clampedY };
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // When chat modal closes, automatically return chatbot to default position
  const prevModalRef = useRef(activeChatModal);
  useEffect(() => {
    if (prevModalRef.current !== 'none' && activeChatModal === 'none') {
      setCustomPosition(null);
      if (chatContainerRef.current) {
        chatContainerRef.current.style.transition = 'left 0.42s cubic-bezier(0.25, 1, 0.5, 1), top 0.42s cubic-bezier(0.25, 1, 0.5, 1)';
        chatContainerRef.current.style.left = '';
        chatContainerRef.current.style.top = '';
        chatContainerRef.current.style.right = '';
        chatContainerRef.current.style.bottom = '';
      }
      try {
        localStorage.removeItem('kenax_chatbot_position');
        sessionStorage.removeItem('kenax_chatbot_position');
      } catch {}
    }
    prevModalRef.current = activeChatModal;
  }, [activeChatModal]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return; // left click only
    isPointerDownRef.current = true;
    hasDraggedRef.current = false;
    dragStartRef.current = { clientX: e.clientX, clientY: e.clientY };

    if (chatContainerRef.current) {
      const rect = chatContainerRef.current.getBoundingClientRect();
      buttonStartPosRef.current = { x: rect.left, y: rect.top };
      currentDragPosRef.current = { x: rect.left, y: rect.top };
      chatContainerRef.current.style.transition = 'none';
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isPointerDownRef.current) return;
    const dx = e.clientX - dragStartRef.current.clientX;
    const dy = e.clientY - dragStartRef.current.clientY;

    // Threshold of 18px prevents touch taps and scroll jitters from accidentally starting a drag
    if (!hasDraggedRef.current && (Math.abs(dx) > 18 || Math.abs(dy) > 18)) {
      hasDraggedRef.current = true;
      setIsDragging(true);
    }

    if (hasDraggedRef.current && chatContainerRef.current) {
      const btnSize = 56;
      const margin = 8;
      const newX = Math.max(margin, Math.min(window.innerWidth - btnSize - margin, buttonStartPosRef.current.x + dx));
      const newY = Math.max(50, Math.min(window.innerHeight - btnSize - 75, buttonStartPosRef.current.y + dy));

      currentDragPosRef.current = { x: newX, y: newY };

      // Direct hardware-accelerated DOM update for silky 120 FPS without re-render jank
      chatContainerRef.current.style.left = `${newX}px`;
      chatContainerRef.current.style.top = `${newY}px`;
      chatContainerRef.current.style.bottom = 'auto';
      chatContainerRef.current.style.right = 'auto';
      chatContainerRef.current.style.transition = 'none';
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}

    if (hasDraggedRef.current) {
      setIsDragging(false);

      // Super-Smooth Magnetic Snap to Edge (Anchored to Left or Right edge - NEVER floats in middle!)
      const btnSize = 56;
      const isMobile = window.innerWidth < 768;
      const bottomNavHeight = isMobile ? 84 : 40;
      const screenMidX = window.innerWidth / 2;
      const curr = currentDragPosRef.current;

      const isRightSide = (curr.x + btnSize / 2) >= screenMidX;
      const side: 'left' | 'right' = isRightSide ? 'right' : 'left';
      const clampedY = Math.max(50, Math.min(window.innerHeight - btnSize - bottomNavHeight, curr.y));

      // If user dropped it near default bottom-right area, snap directly back to default
      const isNearDefault = isRightSide && (curr.y >= window.innerHeight - btnSize - bottomNavHeight - 45);

      if (isNearDefault) {
        setCustomPosition(null);
        if (chatContainerRef.current) {
          chatContainerRef.current.style.transition = 'left 0.35s cubic-bezier(0.25, 1, 0.5, 1), top 0.35s cubic-bezier(0.25, 1, 0.5, 1)';
          chatContainerRef.current.style.left = '';
          chatContainerRef.current.style.top = '';
          chatContainerRef.current.style.right = '';
          chatContainerRef.current.style.bottom = '';
        }
      } else {
        const snappedPos = { side, y: Math.round(clampedY) };
        setCustomPosition(snappedPos);
        if (chatContainerRef.current) {
          chatContainerRef.current.style.transition = 'left 0.35s cubic-bezier(0.25, 1, 0.5, 1), top 0.35s cubic-bezier(0.25, 1, 0.5, 1), right 0.35s cubic-bezier(0.25, 1, 0.5, 1)';
          if (side === 'right') {
            chatContainerRef.current.style.left = 'auto';
            chatContainerRef.current.style.right = isMobile ? '14px' : '24px';
          } else {
            chatContainerRef.current.style.right = 'auto';
            chatContainerRef.current.style.left = '12px';
          }
          chatContainerRef.current.style.top = `${snappedPos.y}px`;
        }
      }

      e.preventDefault();
      e.stopPropagation();
      setTimeout(() => {
        hasDraggedRef.current = false;
      }, 50);
    } else {
      setIsDragging(false);
      hasDraggedRef.current = false;
      handleToggleChat();
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    isPointerDownRef.current = false;
    setIsDragging(false);
    hasDraggedRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  const handleToggleChat = () => {
    if (activeChatModal !== 'none') {
      setActiveChatModal('none');
      setIsSpeedDialOpen(false);
      // Return to default position
      setCustomPosition(null);
      try {
        localStorage.removeItem('kenax_chatbot_position');
        sessionStorage.removeItem('kenax_chatbot_position');
      } catch {}
    } else {
      setActiveChatModal('ai_bot');
      setShowGreetingTooltip(false);
      setHasUnread(false);
    }
  };

  // Refs for tracking outside clicks
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const supportMenuRef = useRef<HTMLDivElement>(null);

  // Official Channel Numbers — read from Store Profile first (single source of truth)
  const officialAgentNumber =
    siteSettings.whatsappNumber ||
    siteSettings.phone ||
    siteSettings.officialWhatsAppAgentNumber ||
    '01887713212';
  const superAdminNumber = siteSettings.whatsappSuperAdminNumber || officialAgentNumber;
  const telegramBotUsername = siteSettings.telegramBotUsername || 'kenaxbd_bot';
  const messengerUrl = siteSettings.messengerLink || 'https://m.me/kenaxbd';
  const aiSetup = siteSettings.aiAssistantSettings;
  const widgetAppearance = siteSettings.chatWidgetAppearance;
  const widgetIsLeft = widgetAppearance?.position === 'bottom-left';
  const widgetShowOnMobile = widgetAppearance?.showOnMobile !== false;
  const widgetBubbleColor = /^#[0-9a-fA-F]{3,8}$/.test(widgetAppearance?.bubbleColor || '')
    ? String(widgetAppearance?.bubbleColor)
    : '#B23A55';
  const [xadikWidgetState, setXadikWidgetState] = useState<{
    enabled: boolean;
    botOff?: boolean;
    xadikConfirmed?: boolean;
    widgetId: string;
    activeProvider?: string;
    activeModel?: string;
    botName?: string;
    botLogoUrl?: string;
  }>({
    enabled: false,
    botOff: false,
    xadikConfirmed: false,
    widgetId: '',
  });
  useEffect(() => {
    let mounted = true;
    const syncXadik = async () => {
      try {
        const res = await fetchStorefrontXadikWidgetConfig();
        if (!mounted) return;
        const providerStr = String(res?.activeProvider || '');
        const confirmed = Boolean(res?.xadikConfirmed && res?.widgetId);
        const isEnabled = Boolean(res?.enabled && res?.widgetId && res?.isActiveBrain !== false && !res?.botOff);
        setXadikWidgetState({
          enabled: isEnabled,
          botOff: Boolean(res?.botOff || normalizeEngineKey(providerStr) === 'off'),
          xadikConfirmed: confirmed,
          widgetId: String(res?.widgetId || ''),
          activeProvider: providerStr || undefined,
          activeModel: res?.activeEngine?.activeModel ? String(res.activeEngine.activeModel) : undefined,
          botName: res?.botName || undefined,
          botLogoUrl: res?.botLogoUrl || undefined,
        });
        if (isEnabled && confirmed && res?.widgetId) {
          recordXadikWidgetVisit({
            activeProvider: 'xadik_ai',
            xadikConfirmed: confirmed,
            widgetId: res.widgetId,
          });
        }
      } catch {}
    };
    void ensureServerClockCalibrated();
    syncXadik();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, syncXadik);
    return () => {
      mounted = false;
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, syncXadik);
    };
  }, []);
  const configuredEngineKey = normalizeEngineKey(
    xadikWidgetState.activeProvider ||
      siteSettings.aiBotActiveBrainId ||
      siteSettings.aiAssistantSettings?.provider ||
      'kenax'
  );
  const isChatbotOff = Boolean(
    xadikWidgetState.botOff || siteSettings.aiBotEnabled === false || configuredEngineKey === 'off'
  );
  const isXadikActive = Boolean(!isChatbotOff && xadikWidgetState.enabled && xadikWidgetState.widgetId);
  const activeEngineMeta = useMemo(
    () => getEngineMeta(isXadikActive ? 'xadik_ai' : configuredEngineKey),
    [isXadikActive, configuredEngineKey]
  );
  const effectiveProviderKey = isXadikActive ? 'xadik_ai' : activeEngineMeta.key;
  const resolvedXadikBotName = resolveXadikDisplayBotName(xadikWidgetState.botName, 'XADIK AI');
  const effectiveSourceLabel = isXadikActive
    ? resolvedXadikBotName === 'XADIK AI'
      ? 'XADIK'
      : resolvedXadikBotName
    : getSourceBotBadgeLabel(effectiveProviderKey);
  const configuredBotName = aiSetup?.assistantName?.trim() || siteSettings.aiBotName?.trim() || activeEngineMeta.labelBn;
  const botName = isXadikActive ? resolvedXadikBotName : configuredBotName;
  const widgetHeaderTitle = isXadikActive
    ? resolvedXadikBotName
    : widgetAppearance?.headerTitle?.trim() || configuredBotName || siteSettings.siteName || 'KenaX BD';
  const widgetHeaderSubtitle = isXadikActive
    ? undefined
    : widgetAppearance?.headerSubtitle?.trim() || undefined;
  const widgetSoundEnabled = widgetAppearance?.soundEnabled !== false;
  const widgetUnreadEnabled = widgetAppearance?.unreadBadge !== false;

  // Use sessionStorage (per-tab visitor session) so new customer sessions never merge into old threads
  const [serverConversationId, setServerConversationIdState] = useState<string | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    try {
      const saved =
        window.sessionStorage.getItem('kenax_chat_session_conv_id_v1') ||
        window.localStorage.getItem('kenax_chat_session_conv_id_v1');
      if (saved && saved.trim()) return saved.trim();
    } catch {}
    return undefined;
  });
  const [isHumanTakeoverActive, setIsHumanTakeoverActive] = useState(false);
  const setServerConversationId = (nextId: string | undefined) => {
    setServerConversationIdState(nextId);
    if (typeof window === 'undefined') return;
    try {
      if (nextId && nextId.trim()) {
        const clean = nextId.trim();
        window.sessionStorage.setItem('kenax_chat_session_conv_id_v1', clean);
        window.localStorage.setItem('kenax_chat_session_conv_id_v1', clean);
      } else {
        window.sessionStorage.removeItem('kenax_chat_session_conv_id_v1');
        window.localStorage.removeItem('kenax_chat_session_conv_id_v1');
      }
    } catch {}
  };
  const [activeServerBot, setActiveServerBot] = useState<{ id: string; name: string }>({
    id: siteSettings.aiBotActiveBrainId || 'brain-gemini-default',
    name: botName,
  });
  const seenStaffMsgIdsRef = useRef<Set<string>>(new Set());
  const msgSeqRef = useRef<number>(1);
  const nextMsgSeq = () => ++msgSeqRef.current;
  const sortWidgetMessages = (list: ChatMessage[]): ChatMessage[] => {
    const seenIds = new Set<string>();
    const seenText: Array<{ sender: string; norm: string; ms: number }> = [];
    const deduped = (list || []).filter((m) => {
      const id = String((m as any)?.id || '');
      if (id && seenIds.has(id)) return false;
      if (id) seenIds.add(id);
      const norm = String((m as any)?.text || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const ms = Date.parse((m as any)?.rawTimestamp || (m as any)?.timestamp || '') || 0;
      if (norm && seenText.some((x) => x.sender === m.sender && x.norm === norm && (!ms || !x.ms || Math.abs(ms - x.ms) <= 120000))) return false;
      if (norm) seenText.push({ sender: m.sender, norm, ms });
      return true;
    });
    return sortChatBotMessagesChronologically(deduped);
  };

  const playReplyChime = () => {
    if (!widgetSoundEnabled || typeof window === 'undefined') return;
    try {
      const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      gain.gain.setValueAtTime(0.04, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.2);
    } catch {}
  };

  useEffect(() => {
    setActiveServerBot((prev) => ({
      id: siteSettings.aiBotActiveBrainId || prev.id || 'brain-gemini-default',
      name: botName,
    }));
  }, [siteSettings.aiBotActiveBrainId, botName]);

  // Resolve customer thread by session ID or canonical phone so reload restores full history incl. human/merchant replies
  const widgetCustomerPhone =
    currentCustomer?.mobile || currentCustomer?.phone || '';

  useEffect(() => {
    const canon = canonicalizeBdPhone(widgetCustomerPhone);
    if (!canon) return;
    const match = getUnifiedConversationByPhone(canon);
    if (match?.id && match.id !== serverConversationId) {
      setServerConversationId(match.id);
    }
  }, [widgetCustomerPhone, serverConversationId]);

  // Live sync FULL thread history (customer, bot, staff & XADIK merchant replies) from local unified store + server poll
  useEffect(() => {
    let sessionPhoneFallback = '';
    try {
      const savedProf = window.sessionStorage?.getItem('kenax_customer_chat_profile');
      if (savedProf) sessionPhoneFallback = String(JSON.parse(savedProf)?.phone || '');
    } catch {}
    const effectivePhone = widgetCustomerPhone || sessionPhoneFallback;
    const canonEffectivePhone = canonicalizeBdPhone(effectivePhone);
    const resolvedId =
      serverConversationId ||
      (canonEffectivePhone ? getUnifiedConversationByPhone(canonEffectivePhone)?.id : undefined);

    const isOptimisticWidgetMsgId = (id?: string) =>
      Boolean(
        id &&
          (id.startsWith('ai-u-') ||
            id.startsWith('ai-b-') ||
            id.startsWith('staff-') ||
            id.startsWith('msg-u-') ||
            id.startsWith('msg-b-'))
      );

    const normalizeWidgetMsgText = (t?: string) =>
      String(t || '').normalize('NFC').replace(/\s+/g, ' ').trim();

    const mapThreadMsgToWidget = (m: any): ChatMessage | null => {
      if (!m || !m.id) return null;
      const isMerchantHuman =
        m.eventType === 'human_reply' ||
        m.eventType === 'merchant_reply' ||
        m.sourceBot === 'xadik_human' ||
        String(m.sourceBotLabel || '').includes('মানুষ · XADIK');
      const isStaff = m.sender === 'staff' || m.sender === 'support' || isMerchantHuman;
      const sender: ChatMessage['sender'] = isStaff
        ? 'support'
        : m.sender === 'customer'
          ? 'customer'
          : 'bot';
      const rawTs = String(m.rawTimestamp || m.timestamp || getCalibratedNowIso());
      return {
        id: m.id,
        sender,
        text: String(m.text || ''),
        sourceBot: isMerchantHuman ? 'xadik_human' : isStaff ? 'human' : m.sourceBot,
        sourceBotLabel: isMerchantHuman
          ? 'মানুষ · XADIK'
          : isStaff
            ? m.staffName
              ? `Human · ${m.staffName}`
              : 'Human'
            : m.sourceBotLabel,
        staffName: m.staffName,
        rawTimestamp: rawTs,
        seq: typeof m.seq === 'number' ? m.seq : undefined,
        timestamp: formatDhakaTime(rawTs),
        status: 'read',
      };
    };

    const mergeThreadMessages = (messages: any[], isPoll = false) => {
      if (!Array.isArray(messages) || messages.length === 0) return;
      const mapped = messages
        .map(mapThreadMsgToWidget)
        .filter((x): x is ChatMessage => Boolean(x && x.text.trim()));
      if (mapped.length === 0) return;

      let newlyAddedStaff = false;
      for (const m of mapped) {
        if (m.sender === 'support' && !seenStaffMsgIdsRef.current.has(m.id)) {
          seenStaffMsgIdsRef.current.add(m.id);
          newlyAddedStaff = true;
        }
      }

      setAiMessages((prev) => {
        const hasOnlyWelcome =
          prev.length === 1 && prev[0]?.id?.startsWith('welcome-');
        if (hasOnlyWelcome) {
          return sortWidgetMessages(mapped);
        }
        const next = [...prev];
        let changed = false;

        for (const incoming of mapped) {
          const incomingNorm = normalizeWidgetMsgText(incoming.text);
          const incomingMs = Date.parse(incoming.rawTimestamp || '') || getCalibratedNowMs();

          let matchIdx = next.findIndex((p) => p.id === incoming.id);
          if (matchIdx < 0) {
            matchIdx = next.findIndex((p) => {
              if (p.sender !== incoming.sender) return false;
              const pNorm = normalizeWidgetMsgText(p.text);
              if (!pNorm || pNorm !== incomingNorm) return false;
              const pMs = Date.parse(p.rawTimestamp || '') || incomingMs;
              return Math.abs(pMs - incomingMs) <= 12_000_000;
            });
          }

          if (matchIdx >= 0) {
            const existing = next[matchIdx];
            const incomingIsCanonical = !isOptimisticWidgetMsgId(incoming.id);
            const existingIsOptimistic = isOptimisticWidgetMsgId(existing.id);
            const existingMs = Date.parse(existing.rawTimestamp || '') || 0;
            const tsDeltaLarge =
              existingMs > 0 &&
              incomingMs > existingMs &&
              Math.abs(incomingMs - existingMs) > 30_000;
            const preferIncomingMeta =
              (existingIsOptimistic && incomingIsCanonical) ||
              (incomingIsCanonical && tsDeltaLarge) ||
              (incoming.sourceBot === 'xadik_human' && existing.sourceBot !== 'xadik_human');
            const nextId = preferIncomingMeta ? incoming.id : existing.id;
            const nextRawTs = preferIncomingMeta
              ? incoming.rawTimestamp
              : existing.rawTimestamp || incoming.rawTimestamp;
            const nextFormattedTs = nextRawTs
              ? formatDhakaTime(nextRawTs)
              : existing.timestamp;
            const nextSourceLabel =
              incoming.sourceBot === 'xadik_human'
                ? 'মানুষ · XADIK'
                : incoming.sourceBotLabel || existing.sourceBotLabel;
            const nextSeq = existing.seq ?? incoming.seq;
            if (
              nextId !== existing.id ||
              nextFormattedTs !== existing.timestamp ||
              nextRawTs !== existing.rawTimestamp ||
              nextSourceLabel !== existing.sourceBotLabel ||
              nextSeq !== existing.seq
            ) {
              next[matchIdx] = {
                ...existing,
                id: nextId,
                rawTimestamp: nextRawTs,
                timestamp: nextFormattedTs,
                seq: nextSeq,
                sourceBot: incoming.sourceBot || existing.sourceBot,
                sourceBotLabel: nextSourceLabel,
                staffName: incoming.staffName || existing.staffName,
              };
              changed = true;
            }
          } else {
            next.push(incoming);
            changed = true;
          }
        }

        const sorted = sortWidgetMessages(next);
        const orderChanged =
          sorted.length === prev.length &&
          sorted.some((item, idx) => item.id !== prev[idx]?.id);
        if (!changed && !orderChanged) return prev;
        return sorted;
      });

      if (newlyAddedStaff && isPoll) {
        if (activeChatModal === 'none' && widgetUnreadEnabled) {
          setHasUnread(true);
        }
        playReplyChime();
      }
    };

    const syncFromUnified = () => {
      const conv =
        (resolvedId ? getUnifiedConversationById(resolvedId) : null) ||
        (canonEffectivePhone ? getUnifiedConversationByPhone(canonEffectivePhone) : null);
      if (conv) {
        setIsHumanTakeoverActive(Boolean(conv.humanTakeover));
        if (conv.messages?.length) mergeThreadMessages(conv.messages, true);
      }
    };

    if (resolvedId || canonEffectivePhone) {
      syncFromUnified();
    }

    const unsubscribeUnified = subscribeChatBotUnifiedSync(syncFromUnified);

    let pollTimer: number | undefined;
    const pollServer = async () => {
      try {
        if (isXadikActive && isPreviewEnvironment()) {
          const syncRes = await syncInboundXadikMerchantEvents({
            widgetId: xadikWidgetState.widgetId || undefined,
            storeKey: xadikWidgetState.widgetId || undefined,
            conversationId: resolvedId || undefined,
            phone: canonEffectivePhone || undefined,
            propagateStateToWorker: false,
          });
          const matchingReplyEvents = (syncRes.events || []).filter((ev) => {
            const evType = String(ev?.eventType || '').toLowerCase();
            if (evType !== 'merchant_reply' && evType !== 'human_reply') return false;
            if (!String(ev?.text || '').trim()) return false;
            const matchesConv = Boolean(resolvedId && ev.conversationId === resolvedId);
            const evCanon = canonicalizeBdPhone(ev.customerPhone || '');
            const matchesPhone = Boolean(canonEffectivePhone && evCanon && evCanon === canonEffectivePhone);
            return matchesConv || matchesPhone;
          });
          if (matchingReplyEvents.length > 0) {
            setIsHumanTakeoverActive(true);
            mergeThreadMessages(
              matchingReplyEvents.map((ev) => ({
                id: ev.eventId,
                sender: 'staff',
                eventType: ev.eventType,
                sourceBot: 'xadik_human',
                sourceBotLabel: 'মানুষ · XADIK',
                staffName: ev.staffName || 'XADIK',
                text: ev.text,
                timestamp: ev.timestamp || getCalibratedNowIso(),
              })),
              true
            );
            if (!resolvedId && matchingReplyEvents[0]?.conversationId) {
              setServerConversationId(matchingReplyEvents[0].conversationId);
            }
          }
        }
        if (!resolvedId) return;
        const res = await fetch(
          buildBackendApiUrl(`/api/chatbot/conversation/${encodeURIComponent(resolvedId)}/poll`),
          { cache: 'no-store', headers: { Accept: 'application/json', ...getEnvApiHeaders() } }
        );
        if (!res.ok || !isJsonContentResponse(res)) return;
        const payload = await res.json();
        const dateHeader = res.headers.get('date');
        if (payload?.serverTime || dateHeader) {
          calibrateServerClock(payload?.serverTime || dateHeader);
        }
        if (typeof payload?.humanTakeover === 'boolean') {
          setIsHumanTakeoverActive(payload.humanTakeover);
        }
        const hasPayloadMessages = Array.isArray(payload?.messages) && payload.messages.length > 0;
        if (payload?.found || payload?.exists || hasPayloadMessages) {
          if (hasPayloadMessages) {
            mergeThreadMessages(payload.messages, true);
          }
          const existingLocal =
            getUnifiedConversationById(resolvedId) ||
            (canonEffectivePhone ? getUnifiedConversationByPhone(canonEffectivePhone) : null);
          const serverHasHumanChange =
            typeof payload?.humanTakeover === 'boolean' &&
            existingLocal &&
            Boolean(existingLocal.humanTakeover) !== Boolean(payload.humanTakeover);
          const localIds = new Set((existingLocal?.messages || []).map((m) => m.id));
          const serverHasNewMsg =
            hasPayloadMessages &&
            payload.messages.some((m: any) => m?.id && !localIds.has(m.id));
          if (serverHasHumanChange || serverHasNewMsg) {
            reconcileUnifiedConversationFromServer({
              id: resolvedId,
              botId: existingLocal?.botId || activeEngineMeta.brainId,
              botName: existingLocal?.botName || botName,
              visitorIp: existingLocal?.visitorIp || 'browser',
              customerName: existingLocal?.customerName,
              customerPhone: existingLocal?.customerPhone || effectivePhone || undefined,
              outcome: existingLocal?.outcome || 'inquiry',
              humanTakeover:
                typeof payload?.humanTakeover === 'boolean'
                  ? payload.humanTakeover
                  : Boolean(existingLocal?.humanTakeover),
              aiEnabled:
                typeof payload?.aiEnabled === 'boolean'
                  ? payload.aiEnabled
                  : !Boolean(payload?.humanTakeover),
              takenOverBy: payload?.takenOverBy || existingLocal?.takenOverBy,
              unreadCount: existingLocal?.unreadCount || 0,
              sessionMemory: existingLocal?.sessionMemory || {},
              messages: hasPayloadMessages ? payload.messages : existingLocal?.messages || [],
              createdAt: existingLocal?.createdAt || getCalibratedNowIso(),
              updatedAt: payload?.serverTime || getCalibratedNowIso(),
              isTest: isPreviewEnvironment(),
            });
          }
        }
      } catch {}
    };
    const onFocusPoll = () => {
      void pollServer();
    };
    if (activeChatModal === 'ai_bot') {
      void pollServer();
      pollTimer = window.setInterval(pollServer, 4000);
      window.addEventListener('focus', onFocusPoll);
    } else if (isPreviewEnvironment() && (resolvedId || canonEffectivePhone)) {
      pollTimer = window.setInterval(pollServer, 12000);
      window.addEventListener('focus', onFocusPoll);
    }

    return () => {
      unsubscribeUnified();
      window.removeEventListener('focus', onFocusPoll);
      if (pollTimer) window.clearInterval(pollTimer);
    };
  }, [
    serverConversationId,
    widgetCustomerPhone,
    activeChatModal,
    widgetUnreadEnabled,
    widgetSoundEnabled,
    isXadikActive,
    xadikWidgetState.widgetId,
    activeEngineMeta.brainId,
    botName,
  ]);

  // Delivery Charges & Free Delivery Threshold (always live from siteSettings — Shop Memory)
  const liveDeliverySettings = useMemo(() => getUnifiedDeliverySettings(siteSettings), [siteSettings]);
  const insideDhakaFee = liveDeliverySettings.insideDhakaFee;
  const outsideDhakaFee = liveDeliverySettings.outsideDhakaFee;
  const computeChatDeliveryCharge = (subtotal: number, zone: 'dhaka' | 'outside') =>
    liveDeliverySettings.isFreeDeliveryEnabled &&
    liveDeliverySettings.freeDeliveryThreshold > 0 &&
    subtotal >= liveDeliverySettings.freeDeliveryThreshold
      ? 0
      : zone === 'dhaka'
        ? insideDhakaFee
        : outsideDhakaFee;

  // Transient Session Memory (lives ONLY inside current open conversation; never saved as customer record)
  const [chatSessionContext, setChatSessionContext] = useState<{
    activeProductId?: string;
    activeProductName?: string;
    activeColor?: string;
    lastMentionedProducts: string[];
  }>({ lastMentionedProducts: [] });

  useEffect(() => {
    if (activeChatModal === 'none') {
      setChatSessionContext({ lastMentionedProducts: [] });
    }
  }, [activeChatModal]);

  // Active user details - persisted in sessionStorage (cleared on browser tab close, preserved on refresh)
  const [guestName] = useState(() => {
    try {
      const saved = sessionStorage.getItem('kenax_customer_chat_profile');
      if (saved) return JSON.parse(saved).name || '';
    } catch {}
    return '';
  });

  const [guestPhone] = useState(() => {
    try {
      const saved = sessionStorage.getItem('kenax_customer_chat_profile');
      if (saved) return JSON.parse(saved).phone || '';
    } catch {}
    return '';
  });

  // Clear legacy localStorage chat data on mount
  useEffect(() => {
    try {
      localStorage.removeItem('kenax_ai_chat_messages_v5');
      localStorage.removeItem('kenax_ai_chat_messages_v2');
      localStorage.removeItem('kenax_wa_chat_messages');
      localStorage.removeItem('kenax_tg_chat_messages');
      localStorage.removeItem('kenax_customer_chat_profile');
    } catch {}
  }, []);

  // Track product IDs shown in current session to prevent repeating same items
  const [shownProductIds, setShownProductIds] = useState<string[]>(() => {
    try {
      const saved = sessionStorage.getItem('kenax_shown_product_ids');
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('kenax_shown_product_ids', JSON.stringify(shownProductIds));
    } catch {}
  }, [shownProductIds]);

  // Handle click outside to close speed dial or chat modal (hover will not close it)
  useEffect(() => {
    if (!isSpeedDialOpen && activeChatModal === 'none') return;

    const handleDocumentPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (chatContainerRef.current && target && !chatContainerRef.current.contains(target)) {
        setIsSpeedDialOpen(false);
        setActiveChatModal('none');
      }
    };

    document.addEventListener('mousedown', handleDocumentPointerDown);
    document.addEventListener('touchstart', handleDocumentPointerDown, { passive: true });

    return () => {
      document.removeEventListener('mousedown', handleDocumentPointerDown);
      document.removeEventListener('touchstart', handleDocumentPointerDown);
    };
  }, [isSpeedDialOpen, activeChatModal]);

  // Close support menu when clicking outside
  useEffect(() => {
    if (!isSupportMenuOpen) return;

    const handleSupportClickOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (supportMenuRef.current && target && !supportMenuRef.current.contains(target)) {
        setIsSupportMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleSupportClickOutside);
    document.addEventListener('touchstart', handleSupportClickOutside, { passive: true });

    return () => {
      document.removeEventListener('mousedown', handleSupportClickOutside);
      document.removeEventListener('touchstart', handleSupportClickOutside);
    };
  }, [isSupportMenuOpen]);

  // Language Selection State: 'bn' | 'en' (sessionStorage)
  const [selectedLanguage, setSelectedLanguage] = useState<'bn' | 'en'>('bn');

  // -------------------------------------------------------------
  // AI BOT MESSAGES STATE & LOGIC (sessionStorage)
  // -------------------------------------------------------------
  const [aiMessages, setAiMessages] = useState<ChatMessage[]>(() => {
    try {
      const saved = sessionStorage.getItem('kenax_ai_chat_messages_v5');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const cleaned = parsed.filter((m) => m && m.id !== 'ai-welcome-lang');
          if (cleaned.length > 0) return sortChatBotMessagesChronologically(cleaned);
        }
      }
    } catch {}
    const customWelcome = siteSettings.aiAssistantSettings?.welcomeMessage?.trim();
    const initialWelcomeText = isXadikActive
      ? `আসসালামু আলাইকুম স্যার! **${resolvedXadikBotName}**-তে আপনাকে স্বাগতম।\n\nআজ আপনাকে কীভাবে সহায়তা করতে পারি বলুন? আপনি কি কোনো নির্দিষ্ট পণ্য সম্পর্কে জানতে চান নাকি আমাদের কালেকশন দেখতে চান?`
      : customWelcome ||
        `আসসালামু আলাইকুম স্যার! **${siteSettings.siteName || 'KenaX BD'}**-তে আপনাকে স্বাগতম। আমি আপনার ব্যক্তিগত শপিং অ্যাসিস্ট্যান্ট **${botName}**।\n\nআজ আপনাকে কীভাবে সহায়তা করতে পারি বলুন? আপনি কি কোনো নির্দিষ্ট পণ্য সম্পর্কে জানতে চান নাকি আমাদের আকর্ষণীয় কালেকশন দেখতে চান?`;
    const welcomeIso = getCalibratedNowIso();
    return [
      {
        id: `welcome-${Date.now()}`,
        sender: 'bot',
        sourceBot: effectiveProviderKey,
        sourceBotLabel: effectiveSourceLabel,
        text: initialWelcomeText,
        rawTimestamp: welcomeIso,
        seq: 0,
        timestamp: formatDhakaTime(welcomeIso),
        status: 'read',
      },
    ];
  });

  // Sync un-interacted welcome bubble text when active engine / XADIK state changes
  useEffect(() => {
    setAiMessages((prev) => {
      if (prev.length !== 1 || !prev[0]?.id?.startsWith('welcome-')) return prev;
      const customWelcome = siteSettings.aiAssistantSettings?.welcomeMessage?.trim();
      const nextWelcomeText = isXadikActive
        ? `আসসালামু আলাইকুম স্যার! **${resolvedXadikBotName}**-তে আপনাকে স্বাগতম।\n\nআজ আপনাকে কীভাবে সহায়তা করতে পারি বলুন? আপনি কি কোনো নির্দিষ্ট পণ্য সম্পর্কে জানতে চান নাকি আমাদের কালেকশন দেখতে চান?`
        : customWelcome ||
          `আসসালামু আলাইকুম স্যার! **${siteSettings.siteName || 'KenaX BD'}**-তে আপনাকে স্বাগতম। আমি আপনার ব্যক্তিগত শপিং অ্যাসিস্ট্যান্ট **${botName}**।\n\nআজ আপনাকে কীভাবে সহায়তা করতে পারি বলুন? আপনি কি কোনো নির্দিষ্ট পণ্য সম্পর্কে জানতে চান নাকি আমাদের আকর্ষণীয় কালেকশন দেখতে চান?`;
      const nowTime = formatDhakaTime();
      if (
        prev[0].text === nextWelcomeText &&
        prev[0].sourceBot === effectiveProviderKey &&
        prev[0].timestamp === nowTime
      ) {
        return prev;
      }
      return [
        {
          ...prev[0],
          text: nextWelcomeText,
          sourceBot: effectiveProviderKey,
          sourceBotLabel: effectiveSourceLabel,
          timestamp: nowTime,
        },
      ];
    });
  }, [isXadikActive, resolvedXadikBotName, botName, effectiveProviderKey, effectiveSourceLabel, siteSettings.siteName, siteSettings.aiAssistantSettings?.welcomeMessage]);

  const [aiInput, setAiInput] = useState('');
  const [isAiThinking, setIsAiThinking] = useState(false);
  const aiScrollRef = useRef<HTMLDivElement>(null);
  const latestBotMsgRef = useRef<HTMLDivElement>(null);
  const orderFormRef = useRef<HTMLDivElement>(null);
  const shouldScrollToOrderFormTop = useRef<boolean>(false);

  // In-Chat Interactive Step-by-Step Order State
  const [activeOrderProduct, setActiveOrderProduct] = useState<any | null>(null);
  const [lastActiveOrderProduct, setLastActiveOrderProduct] = useState<any | null>(null);
  const [orderCartItems, setOrderCartItems] = useState<OrderCartItem[]>([]);

  const [orderProductName, setOrderProductName] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string | undefined>(undefined);
  const [orderProductQty, setOrderProductQty] = useState(1);
  const [orderSelectedColor, setOrderSelectedColor] = useState<string>('');
  const [orderSelectedColorImage, setOrderSelectedColorImage] = useState<string>('');
  const [orderSelectedSize, setOrderSelectedSize] = useState<string>('');
  const [orderCustomerName, setOrderCustomerName] = useState(() => currentCustomer?.name || '');
  const [orderCustomerMobile, setOrderCustomerMobile] = useState(() => currentCustomer?.mobile || '');
  const [orderCustomerEmail, setOrderCustomerEmail] = useState(() => currentCustomer?.email || '');

  // Synchronize customer order form details with logged-in status
  useEffect(() => {
    if (currentCustomer) {
      setOrderCustomerName(currentCustomer.name || '');
      setOrderCustomerMobile(currentCustomer.mobile || '');
      setOrderCustomerEmail(currentCustomer.email || '');
      setOrderCreateAccount(false);
      setOrderPassword('');
      const defaultAddr: any = currentCustomer.savedAddresses?.find((a: any) => a?.isDefault) || currentCustomer.savedAddresses?.[0] || (currentCustomer as any).addresses?.[0];
      const addrStr = typeof defaultAddr === 'string' ? defaultAddr : defaultAddr?.address || '';
      if (addrStr) {
        setOrderAddress(addrStr);
        setOrderAddressDetails(addrStr);
      }
    } else {
      // When logged out, do NOT prefill name, number, or email
      setOrderCustomerName('');
      setOrderCustomerMobile('');
      setOrderCustomerEmail('');
      setOrderAddress('');
      setOrderAddressDetails('');
      setOrderCreateAccount(false);
      setOrderPassword('');
    }
  }, [currentCustomer]);
  
  // 3-Level Address Selectors State
  const [orderDivision, setOrderDivision] = useState<string>('Dhaka');
  const [orderDistrict, setOrderDistrict] = useState<string>('Dhaka');
  const [orderUpazila, setOrderUpazila] = useState<string>('Dhanmondi');
  const [orderAddressDetails, setOrderAddressDetails] = useState<string>('');
  const [orderDeliveryZone, setOrderDeliveryZone] = useState<'dhaka' | 'outside'>('dhaka');
  const [orderAddress, setOrderAddress] = useState('');

  // Payment & Transaction States
  const [orderPaymentMethod, setOrderPaymentMethod] = useState<'cod' | 'advance_delivery' | 'full_advance'>('cod');
  const [orderPaymentProvider, setOrderPaymentProvider] = useState<string>('');
  const [orderSenderMobile, setOrderSenderMobile] = useState<string>('');
  const [orderTrxId, setOrderTrxId] = useState<string>('');
  const [orderCreateAccount, setOrderCreateAccount] = useState<boolean>(false);
  const [orderPassword, setOrderPassword] = useState<string>('');
  const [copiedNumber, setCopiedNumber] = useState<string | null>(null);
  const [inquiredProductIds, setInquiredProductIds] = useState<string[]>([]);
  const [productButtonStages, setProductButtonStages] = useState<Record<string, 'details' | 'reviews' | 'page'>>({});
  const [isOrderBoxMinimized, setIsOrderBoxMinimized] = useState<boolean>(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});

  // Input Refs for Form Validation Focus & Auto-scroll
  const inputNameRef = useRef<HTMLInputElement>(null);
  const inputMobileRef = useRef<HTMLInputElement>(null);
  const inputAddressRef = useRef<HTMLTextAreaElement>(null);
  const inputSenderMobileRef = useRef<HTMLInputElement>(null);
  const inputTrxIdRef = useRef<HTMLInputElement>(null);

  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [orderFormError, setOrderFormError] = useState('');
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  useHistoryModal(isOrderModalOpen, () => setIsOrderModalOpen(false), 'floating-chat-order-modal');

  const lockedChatGatewayNumbersRef = useRef<Record<string, string>>({});
  const lockedChatSyncedAtRef = useRef<string | undefined>(undefined);
  const lockedChatSettingsUpdatedAtRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!isOrderModalOpen) {
      lockedChatGatewayNumbersRef.current = {};
      lockedChatSyncedAtRef.current = undefined;
    }
  }, [isOrderModalOpen]);

  const chatEffectiveGateways = useMemo<EffectivePaymentGatewayConfig[]>(() => {
    const currentSettingsUpdatedAt = siteSettings?.paymentGatewaysUpdatedAt;
    if (lockedChatSettingsUpdatedAtRef.current !== currentSettingsUpdatedAt) {
      lockedChatGatewayNumbersRef.current = {};
      lockedChatSettingsUpdatedAtRef.current = currentSettingsUpdatedAt;
    }

    const manualBase =
      siteSettings?.paymentGateways && siteSettings.paymentGateways.length > 0
        ? siteSettings.paymentGateways
        : payverifyState?.connected
        ? []
        : [
            {
              id: 'bkash',
              name: 'bKash',
              accountNumber: siteSettings?.bkashNumber || '01887713212',
              accountType: (siteSettings?.bkashType as any) || 'Personal',
              txType: 'Send Money',
              instructions: '',
              isEnabled: true,
              assignedTo: 'all' as const,
            },
            {
              id: 'nagad',
              name: 'Nagad',
              accountNumber: siteSettings?.nagadNumber || '01887713212',
              accountType: (siteSettings?.nagadType as any) || 'Merchant',
              txType: 'Payment',
              instructions: '',
              isEnabled: true,
              assignedTo: 'all' as const,
            },
          ];

    const effective = resolveEffectivePaymentGateways(manualBase, payverifyState);
    const snapshotted = effective.map((gw) => {
      if (isOrderModalOpen) {
        if (lockedChatGatewayNumbersRef.current[gw.id]) {
          return {
            ...gw,
            accountNumber: lockedChatGatewayNumbersRef.current[gw.id],
            isEnabled: true,
            payverifyHasNumber: true,
          };
        }
        if (gw.accountNumber && gw.isEnabled !== false) {
          lockedChatGatewayNumbersRef.current[gw.id] = gw.accountNumber;
        }
      }
      return gw;
    });

    if (isOrderModalOpen && !lockedChatSyncedAtRef.current && payverifyState?.lastSyncedAt) {
      lockedChatSyncedAtRef.current = payverifyState.lastSyncedAt;
    }

    return getCheckoutEligibleGateways(snapshotted);
  }, [siteSettings, payverifyState, isOrderModalOpen]);

  // Order Tracking Form State
  const [trackFormOrderId, setTrackFormOrderId] = useState('');
  const [trackFormPhone, setTrackFormPhone] = useState('');
  const [isTrackingLoading, setIsTrackingLoading] = useState(false);
  const [trackErrorMsg, setTrackErrorMsg] = useState('');

  const normalizeColorName = (name: string): string => {
    if (!name) return 'Black';
    const lower = name.trim().toLowerCase();
    if (lower.includes('black') || lower.includes('ব্ল্যাক') || lower.includes('কালো')) return 'Black';
    if (lower.includes('white') || lower.includes('হোয়াইট') || lower.includes('হোয়াইট') || lower.includes('সাদা')) return 'White';
    if (lower.includes('teal') || lower.includes('টিল')) return 'Teal';
    if (lower.includes('red') || lower.includes('লাল')) return 'Red';
    if (lower.includes('blue') || lower.includes('ব্লু') || lower.includes('নীল')) return 'Blue';
    if (lower.includes('green') || lower.includes('গ্রিন') || lower.includes('সবুজ')) return 'Green';
    if (lower.includes('yellow') || lower.includes('হলুদ')) return 'Yellow';
    if (lower.includes('purple') || lower.includes('পার্পল') || lower.includes('বেগুনি')) return 'Purple';
    if (lower.includes('navy') || lower.includes('নেভি')) return 'Navy';
    if (lower.includes('maroon') || lower.includes('মেরুন')) return 'Maroon';
    return name.trim();
  };

  // Helper to safely extract colors from any product structure
  const getProductColors = (product: any): Array<{ name: string; hexCode?: string; imageUrl?: string }> => {
    if (!product) return [];
    let list: Array<{ name: string; hexCode?: string; imageUrl?: string }> = [];
    if (Array.isArray(product.colors) && product.colors.length > 0) {
      list = product.colors.map((c: any) => ({
        name: normalizeColorName(typeof c === 'string' ? c : (c.name || c.colorName || 'Black')),
        hexCode: c.hexCode || c.colorCode || '#000000',
        imageUrl: c.imageUrl || '',
      }));
    } else if (Array.isArray(product.variations)) {
      const colorVar = product.variations.find((v: any) => v.type === 'color' || (v.name && v.name.toLowerCase().includes('color')) || (v.name && v.name.includes('কালার')));
      if (colorVar) {
        if (Array.isArray(colorVar.colorItems) && colorVar.colorItems.length > 0) {
          list = colorVar.colorItems.map((c: any) => ({
            name: normalizeColorName(c.name || c.colorName || 'Black'),
            hexCode: c.hexCode || c.colorCode || '#000000',
            imageUrl: c.imageUrl || '',
          }));
        } else if (Array.isArray(colorVar.options || colorVar.values)) {
          list = (colorVar.options || colorVar.values).map((opt: string) => ({
            name: normalizeColorName(opt),
            hexCode: '#000000',
            imageUrl: '',
          }));
        }
      }
    }

    if (list.length === 0) {
      list = [
        { name: 'Black', hexCode: '#000000', imageUrl: '' },
        { name: 'White', hexCode: '#FFFFFF', imageUrl: '' },
        { name: 'Teal', hexCode: '#008080', imageUrl: '' },
      ];
    }
    return list;
  };

  // Helper to safely extract sizes from any product structure
  const getProductSizes = (product: any): string[] => {
    if (!product) return ['S', 'M', 'L', 'XL'];
    let list: string[] = [];
    if (Array.isArray(product.sizes) && product.sizes.length > 0) {
      list = product.sizes.map((s: any) => (typeof s === 'string' ? s : s.name || s.value || '')).filter(Boolean);
    } else if (Array.isArray(product.variations)) {
      const sizeVar = product.variations.find((v: any) => v.type === 'size' || (v.name && v.name.toLowerCase().includes('size')) || (v.name && v.name.includes('সাইজ')));
      if (sizeVar && Array.isArray(sizeVar.options || sizeVar.values)) {
        list = (sizeVar.options || sizeVar.values).filter(Boolean);
      }
    }
    if (list.length === 0) {
      list = ['S', 'M', 'L', 'XL'];
    }
    return list;
  };

  // Real-time dynamic categories derived directly from live active store products
  const dynamicCategories = React.useMemo(() => {
    const map = new Map<string, number>();
    (products || []).forEach((p) => {
      const cat = (p.category || 'অন্যান্য').trim();
      map.set(cat, (map.get(cat) || 0) + 1);
    });
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [products]);

  // Save messages to session cache (preserved on refresh, cleared on tab close)
  useEffect(() => {
    try {
      sessionStorage.setItem('kenax_ai_chat_messages_v5', JSON.stringify(aiMessages));
    } catch {}
  }, [aiMessages]);

  const lastScrolledMsgIdRef = useRef<string>('');
  // Auto-scroll chat bodies (Scrolls to top of bot response so user reads from top down through products)
  useEffect(() => {
    const lastId = String(aiMessages[aiMessages.length - 1]?.id || '');
    if (lastId && lastId === lastScrolledMsgIdRef.current && !shouldScrollToOrderFormTop.current) return;
    if (lastId) lastScrolledMsgIdRef.current = lastId;
    if (activeChatModal === 'ai_bot') {
      if (shouldScrollToOrderFormTop.current && orderFormRef.current) {
        shouldScrollToOrderFormTop.current = false;
        if (aiScrollRef.current) {
          aiScrollRef.current.scrollTop = Math.max(0, orderFormRef.current.offsetTop - 12);
        }
      } else {
        const lastMsg = aiMessages[aiMessages.length - 1];
        if (lastMsg && lastMsg.sender === 'bot') {
          // When bot replies (with products, answers, or guides), scroll to the top of the bot's message inside chat container
          const timer = setTimeout(() => {
            if (latestBotMsgRef.current && aiScrollRef.current) {
              aiScrollRef.current.scrollTop = Math.max(0, latestBotMsgRef.current.offsetTop - 12);
            } else if (aiScrollRef.current) {
              aiScrollRef.current.scrollTop = aiScrollRef.current.scrollHeight;
            }
          }, 80);
          return () => clearTimeout(timer);
        } else if (aiScrollRef.current) {
          // When customer sends message or bot is thinking, scroll to bottom
          aiScrollRef.current.scrollTop = aiScrollRef.current.scrollHeight;
        }
      }
    }
  }, [aiMessages, activeChatModal, isAiThinking, isOrderModalOpen, isOrderBoxMinimized, activeOrderProduct]);

  // Close chat modal when clicking outside the chat widget
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        chatContainerRef.current &&
        !chatContainerRef.current.contains(event.target as Node) &&
        activeChatModal !== 'none'
      ) {
        setActiveChatModal('none');
        setIsSpeedDialOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [activeChatModal]);

  // -------------------------------------------------------------
  // HIDE ORDER FORM HANDLER
  // -------------------------------------------------------------
  const handleHideOrderForm = () => {
    setActiveOrderProduct(null);
    setOrderCartItems([]);
    setIsOrderBoxMinimized(false);
  };

  // -------------------------------------------------------------
  // INQUIRE ABOUT PRODUCT (DETAILS & SPECIFICATIONS)
  // -------------------------------------------------------------
  const handleInquireProduct = (product: any) => {
    const pName = product.name || product.title;
    const pId = String(product.id || pName);
    setInquiredProductIds((prev) => (prev.includes(pId) ? prev : [...prev, pId]));
    setProductButtonStages((prev) => ({ ...prev, [pId]: 'reviews' }));
    handleSendAiMessage(`${pName} সম্পর্কে বিস্তারিত জানতে চাই`, product);
  };

  // -------------------------------------------------------------
  // VIEW REVIEWS & RATINGS OF PRODUCT
  // -------------------------------------------------------------
  const handleViewReviews = (product: any) => {
    const pName = product.name || product.title;
    const pId = String(product.id || pName);
    setProductButtonStages((prev) => ({ ...prev, [pId]: 'page' }));
    handleSendAiMessage(`${pName} এর কাস্টমার রিভিউ ও রেটিং দেখতে চাই`, product);
  };

  // -------------------------------------------------------------
  // GO TO FULL PRODUCT PAGE
  // -------------------------------------------------------------
  const handleGoToProductPage = (product: any) => {
    const pName = product.name || product.title;
    const pId = String(product.id || pName);
    setProductButtonStages((prev) => ({ ...prev, [pId]: 'details' }));
    if (onOpenProductDetail) {
      onOpenProductDetail(product);
      setActiveChatModal('none');
    } else {
      handleSendAiMessage(`${pName} এর মূল প্রোডাক্ট পেজে যেতে চাই`, product);
    }
  };

  // -------------------------------------------------------------
  // SELECT PRODUCT DIRECTLY FROM SUGGESTION CARDS / CHIPS
  // -------------------------------------------------------------
  const handleSelectProductForOrder = (product: any) => {
    const pName = product.name || product.title;
    const pId = String(product.id || pName);

    // Check if product is already in the order form / cart
    const isAlreadyInCart =
      (activeOrderProduct && (String(activeOrderProduct.id) === pId || activeOrderProduct.name === pName)) ||
      orderCartItems.some((item) => String(item.product.id) === pId || item.product.name === pName);

    if (isAlreadyInCart) {
      // Re-open the existing form for this same product without incrementing quantity or duplicating!
      setActiveOrderProduct(product);
      setLastActiveOrderProduct(product);
      setIsOrderBoxMinimized(false);
      setFieldErrors({});

      // Scroll to start of the order form so user can begin from top
      shouldScrollToOrderFormTop.current = true;
      setTimeout(() => {
        if (aiScrollRef.current && orderFormRef.current) {
          aiScrollRef.current.scrollTop = Math.max(0, orderFormRef.current.offsetTop - 12);
        }
      }, 100);
      return;
    }

    setOrderProductName(pName);
    setSelectedProductId(product.id);
    setActiveOrderProduct(product);
    setLastActiveOrderProduct(product);
    setIsOrderBoxMinimized(false);
    setFieldErrors({});

    const availableColors = getProductColors(product);
    const availableSizes = getProductSizes(product);

    const defaultColor = availableColors.length > 0 ? availableColors[0].name : '';
    const defaultColorImg = availableColors.length > 0 ? (availableColors[0].imageUrl || '') : '';
    const defaultSize = availableSizes.length > 0 ? availableSizes[0] : '';

    if (availableColors.length > 0) {
      setOrderSelectedColor(defaultColor);
      setOrderSelectedColorImage(defaultColorImg);
    } else {
      setOrderSelectedColor('');
      setOrderSelectedColorImage('');
    }

    if (availableSizes.length > 0) {
      setOrderSelectedSize(defaultSize);
    } else {
      setOrderSelectedSize('');
    }

    setOrderCartItems((prevItems) => {
      return [
        ...prevItems,
        {
          product,
          quantity: 1,
          selectedColor: defaultColor,
          selectedColorImage: defaultColorImg,
          selectedSize: defaultSize,
        },
      ];
    });

    const selMs = getCalibratedNowMs();
    const selUserIso = new Date(selMs).toISOString();
    const selBotIso = new Date(selMs + 1).toISOString();
    const userSelectMsg: ChatMessage = {
      id: `ai-u-sel-${selMs}`,
      sender: 'customer',
      text: `আমি "${pName}" কার্টে/অর্ডারে যোগ করতে চাই।`,
      rawTimestamp: selUserIso,
      seq: nextMsgSeq(),
      timestamp: formatDhakaTime(selUserIso),
      status: 'sent',
    };

    const unitPrice = Number(product.price) || 1200;

    let variationGuide = '';
    if (availableColors.length > 0) {
      variationGuide += `\n🎨 **কালার:** ${availableColors.map((c) => c.name).join(', ')}`;
    }
    if (availableSizes.length > 0) {
      variationGuide += `\n📏 **সাইজ:** ${availableSizes.join(', ')}`;
    }

    const botGuideMsg: ChatMessage = {
      id: `ai-b-sel-${selMs + 1}`,
      sender: 'bot',
      text: `✨ চমৎকার পছন্দ! **${pName}** আপনার অর্ডার কার্টে যুক্ত করা হয়েছে (প্রোডাক্টের মূল্য: ৳${unitPrice.toLocaleString()})।${variationGuide}\n\nঅর্ডার কনফার্মেশন ফর্মটি নিচে শুরু থেকে খোলা হয়েছে — নাম, মোবাইল নম্বর ও ঠিকানা দিয়ে **'অর্ডার কনফার্ম করুন'** বাটনে চাপ দিন।`,
      rawTimestamp: selBotIso,
      seq: nextMsgSeq(),
      timestamp: formatDhakaTime(selBotIso),
      quickReplies: [
        { label: '💵 Cash on Delivery', text: 'Cash on Delivery-তে নিতে চাই' },
        { label: '🚚 ডেলিভারি চার্জ অগ্রিম', text: 'শুধু ডেলিভারি চার্জ অগ্রিম দেব' },
        { label: '💳 ফুল পেমেন্ট করব', text: 'সম্পূর্ণ টাকা অগ্রিম দেব' },
      ],
    };

    setAiMessages((prev) => sortWidgetMessages([...prev, userSelectMsg, botGuideMsg]));

    // Scroll to start of the order form
    shouldScrollToOrderFormTop.current = true;
    setTimeout(() => {
      if (aiScrollRef.current && orderFormRef.current) {
        aiScrollRef.current.scrollTop = Math.max(0, orderFormRef.current.offsetTop - 12);
      }
    }, 100);
  };

  // Helper for Order Status Bangla details
  const getStatusBanglaDetails = (status: string = 'pending') => {
    const s = String(status).toLowerCase();
    if (s.includes('confirm') || s.includes('approve')) {
      return {
        badge: '✅ কনফার্মড',
        description: 'আপনার অর্ডারটি কনফার্ম হয়েছে এবং ডেলিভারির জন্য প্যাকিং সম্পন্ন করা হচ্ছে।',
        color: 'bg-emerald-100 text-emerald-900 border-emerald-300'
      };
    }
    if (s.includes('process') || s.includes('pack')) {
      return {
        badge: '📦 প্রসেসিং চলছে',
        description: 'আপনার পণ্যের কোয়ালিটি চেক ও প্যাকিং সম্পন্ন হচ্ছে।',
        color: 'bg-blue-100 text-blue-900 border-blue-300'
      };
    }
    if (s.includes('ship') || s.includes('transit')) {
      return {
        badge: '🚚 শিপড',
        description: 'আপনার অর্ডারটি কুরিয়ারে হস্তান্তরিত হয়ে আপনার ঠিকানার উদ্দেশ্যে বের হয়েছে।',
        color: 'bg-purple-100 text-purple-900 border-purple-300'
      };
    }
    if (s.includes('deliver') || s.includes('complete')) {
      return {
        badge: '🎉 ডেলিভারড',
        description: 'পার্সেলটি আপনার ঠিকানায় সফলভাবে ডেলিভারি করা হয়েছে। KenaX BD-তে কেনাকাটার জন্য ধন্যবাদ!',
        color: 'bg-teal-100 text-teal-900 border-teal-300'
      };
    }
    if (s.includes('cancel')) {
      return {
        badge: '❌ বাতিলকৃত',
        description: 'যেকোনো একটি কারণে এই অর্ডারটি বাতিল করা হয়েছে। বিস্তারিত জানতে আমাদের সাপোর্টে কল করুন।',
        color: 'bg-rose-100 text-rose-900 border-rose-300'
      };
    }
    return {
      badge: '⏳ অপেক্ষমাণ',
      description: 'আপনার অর্ডারটি সিস্টেমে গ্রহণ করা হয়েছে। দ্রুতই আমাদের প্রতিনিধি কল করে কনফার্ম করবেন।',
      color: 'bg-amber-100 text-amber-900 border-amber-300'
    };
  };

  // Handle Order Tracking execution
  const handleExecuteTrackOrder = async (orderIdInput: string, phoneInput: string) => {
    const cleanId = orderIdInput.trim();
    const cleanPhone = phoneInput.replace(/[^0-9]/g, '');

    if (!cleanId || !cleanPhone || cleanPhone.length < 11) {
      setTrackErrorMsg('অনুগ্রহ করে সঠিক অর্ডার আইডি এবং ১১ ডিজিটের মোবাইল নম্বর উভয়ই লিখুন।');
      return;
    }

    // Automatically hide/minimize any active open order form box when tracking
    if (activeOrderProduct) {
      setLastActiveOrderProduct(activeOrderProduct);
      setActiveOrderProduct(null);
    }
    setIsOrderBoxMinimized(true);

    setIsTrackingLoading(true);
    setTrackErrorMsg('');

    try {
      const res = await fetch('/api/track-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: cleanId, mobile: cleanPhone }),
      });
      const data = await res.json();

      if (data.success && data.order) {
        // EXACT MATCH FOUND!
        const ord = data.order;
        const stDetails = getStatusBanglaDetails(ord.status);
        const trackResIso = getCalibratedNowIso();

        const botMsg: ChatMessage = {
          id: `ai-track-res-${Date.now()}`,
          sender: 'bot',
          text: `📦 **আপনার অর্ডার ট্র্যাকিং রিপোর্ট:**\n\n🔹 **অর্ডার আইডি:** #${ord.id}\n🔹 **গ্রাহকের নাম:** ${ord.customerName || ord.deliveryName || 'সম্মানিত গ্রাহক'}\n🔹 **মোবাইল নম্বর:** ${ord.customerMobile || ord.deliveryMobile}\n\n🟢 **অর্ডারের বর্তমান অবস্থা:** ${stDetails.badge}\n📝 **স্ট্যাটাস বিবরণ:** ${stDetails.description}\n\n📍 **ডেলিভারি ঠিকানা:** ${ord.deliveryAddress || ord.fullAddress || 'N/A'}\n💰 **মোট পরিশোধযোগ্য (বকেয়া):** ৳${Number(ord.dueAmount ?? (ord.totalAmount || ord.total || 0)).toLocaleString()}`,
          rawTimestamp: trackResIso,
          seq: nextMsgSeq(),
          timestamp: formatDhakaTime(trackResIso),
          trackedOrder: ord,
          suggestedProducts: [], // Strictly NO suggested products shown on order tracking
        };

        setAiMessages((prev) => sortWidgetMessages([...prev, botMsg]));
      } else if (data.matchType === 'mismatch') {
        // MISMATCH SCENARIO
        const mismatchIso = getCalibratedNowIso();
        const botMsg: ChatMessage = {
          id: `ai-track-mismatch-${Date.now()}`,
          sender: 'bot',
          text: `❌ **অর্ডারের তথ্যে গরমিল রয়েছে!**\n\nআপনার এই নাম্বারে কোন অর্ডার নাই কিংবা এই অর্ডার আইডিতে ভুল। আপনি সঠিক নাম্বার কিংবা সঠিক অর্ডার আইডি দিয়ে পুনরায় চেষ্টা করুন।`,
          rawTimestamp: mismatchIso,
          seq: nextMsgSeq(),
          timestamp: formatDhakaTime(mismatchIso),
          isTrackForm: true, // Re-open tracking form card
          suggestedProducts: [], // Strictly NO products shown
        };
        setAiMessages((prev) => sortWidgetMessages([...prev, botMsg]));
      } else {
        // NO ORDER FOUND FOR THAT MOBILE / ORDER ID
        const notFoundIso = getCalibratedNowIso();
        const botMsg: ChatMessage = {
          id: `ai-track-notfound-${Date.now()}`,
          sender: 'bot',
          text: `❌ **কোনো অর্ডার পাওয়া যায়নি!**\n\nআপনার প্রদত্ত অর্ডার আইডি বা মোবাইল নম্বর দিয়ে কোনো অর্ডার রেকর্ড পাওয়া যায়নি। অনুগ্রহ করে সঠিক তথ্য দিয়ে পুনরায় চেষ্টা করুন:`,
          rawTimestamp: notFoundIso,
          seq: nextMsgSeq(),
          timestamp: formatDhakaTime(notFoundIso),
          isTrackForm: true,
          suggestedProducts: [],
        };
        setAiMessages((prev) => sortWidgetMessages([...prev, botMsg]));
      }
    } catch {
      setTrackErrorMsg('সার্ভারে যোগাযোগ করতে সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।');
    } finally {
      setIsTrackingLoading(false);
    }
  };

  // -------------------------------------------------------------
  // SEND MESSAGE TO AI BOT
  // -------------------------------------------------------------
  const handleSendAiMessage = async (customText?: string, explicitTargetProduct?: any) => {
    const textToSend = (customText || aiInput).trim();
    if (!textToSend || isAiThinking) return;

    // Special trigger: open order modal directly
    if (textToSend === 'অর্ডার ফর্ম খুলুন' || textToSend === '📝 অর্ডার ফর্ম খুলুন') {
      setIsOrderModalOpen(true);
      setAiInput('');
      return;
    }

    // Special trigger: Order Tracking Request
    const lowerTxt = textToSend.toLowerCase().trim();
    const isTrackTrigger =
      textToSend.includes('অর্ডার ট্র্যাক') ||
      textToSend.includes('অর্ডার ট্র্যাকিং') ||
      textToSend.includes('অর্ডার ট্রাক') ||
      textToSend.includes('অর্ডার কোথায়') ||
      textToSend.includes('অর্ডার কই') ||
      textToSend.includes('অর্ডার স্ট্যাটাস') ||
      textToSend.includes('অর্ডার স্টেটাস') ||
      textToSend.includes('অর্ডার চেক') ||
      textToSend.includes('পার্সেল ট্র্যাক') ||
      textToSend.includes('পার্সেল কোথায়') ||
      textToSend.includes('ডেলিভারি কোথায়') ||
      textToSend.includes('ডেলিভারি স্ট্যাটাস') ||
      lowerTxt.includes('track order') ||
      lowerTxt.includes('track my order') ||
      lowerTxt.includes('order track') ||
      lowerTxt.includes('order status') ||
      lowerTxt.includes('tracking') ||
      lowerTxt.includes('track') ||
      lowerTxt.includes('ট্র্যাক') ||
      lowerTxt === 'status' ||
      lowerTxt === 'স্ট্যাটাস' ||
      lowerTxt === 'অর্ডার স্ট্যাটাস';

    if (isTrackTrigger) {
      if (activeOrderProduct) {
        setLastActiveOrderProduct(activeOrderProduct);
        setActiveOrderProduct(null);
      }
      setIsOrderBoxMinimized(true);

      const trackMs = getCalibratedNowMs();
      const trackUserIso = new Date(trackMs).toISOString();
      const trackBotIso = new Date(trackMs + 1).toISOString();
      const userMsg: ChatMessage = {
        id: `ai-u-${trackMs}`,
        sender: 'customer',
        text: textToSend,
        rawTimestamp: trackUserIso,
        seq: nextMsgSeq(),
        timestamp: formatDhakaTime(trackUserIso),
        status: 'sent',
      };

      const trackFormMsg: ChatMessage = {
        id: `ai-track-form-${trackMs + 1}`,
        sender: 'bot',
        text: `🔍 **অর্ডার ট্র্যাকিং সিস্টেম**\n\nআপনার অর্ডারের সঠিক বর্তমান অবস্থা জানতে নিচে আপনার **অর্ডার আইডি** এবং **১১ ডিজিটের মোবাইল নম্বর** দিন:`,
        rawTimestamp: trackBotIso,
        seq: nextMsgSeq(),
        timestamp: formatDhakaTime(trackBotIso),
        isTrackForm: true,
        suggestedProducts: [], // CRITICAL: NO PRODUCTS OR CATEGORIES SHOWN AT THIS STAGE
      };

      setAiMessages((prev) => sortWidgetMessages([...prev, userMsg, trackFormMsg]));
      setAiInput('');
      return;
    }

    // Determine and update language choice
    const textLower = textToSend.toLowerCase().trim();
    let currentLang = selectedLanguage;

    if (
      textToSend === 'আমি বাংলায় কথা বলতে চাই' ||
      textLower === 'বাংলা' ||
      textLower === 'bangla' ||
      textLower === 'bengali'
    ) {
      currentLang = 'bn';
      setSelectedLanguage('bn');
      try { sessionStorage.setItem('kenax_ai_chat_lang', 'bn'); } catch {}
    } else if (
      textToSend === 'I want to speak in English' ||
      textLower === 'english' ||
      textLower === 'en'
    ) {
      currentLang = 'en';
      setSelectedLanguage('en');
      try { sessionStorage.setItem('kenax_ai_chat_lang', 'en'); } catch {}
    } else {
      // Auto switch language if customer writes in Bengali script or Banglish
      const hasBanglaScript = /[\u0980-\u09FF]/.test(textToSend);
      const banglishKeywords = [
        'kemon', 'koto', 'dam', 'daam', 'taka', 'tk', 'kivabe', 'kora', 'jabe', 'chai',
        'dekhau', 'dekhan', 'dekhi', 'nibo', 'nite', 'thikana', 'nam', 'bhai', 'apnadr',
        'কেমন', 'কত', 'দাম', 'টাকা', 'চাই'
      ];
      const hasBanglish = banglishKeywords.some((w) => textLower.includes(w));

      if (currentLang === 'en' && (hasBanglaScript || hasBanglish)) {
        currentLang = 'bn';
        setSelectedLanguage('bn');
        try { sessionStorage.setItem('kenax_ai_chat_lang', 'bn'); } catch {}
      }
    }

    if (!hasServerClockCalibrated()) {
      await Promise.race([
        ensureServerClockCalibrated(true),
        new Promise<void>((resolve) => window.setTimeout(resolve, 650)),
      ]);
    }
    const calibratedNowMs = getCalibratedNowMs();
    const calibratedNowIso = new Date(calibratedNowMs).toISOString();
    const userMsgId = `ai-u-${calibratedNowMs}`;
    const userMsg: ChatMessage = {
      id: userMsgId,
      sender: 'customer',
      text: textToSend,
      rawTimestamp: calibratedNowIso,
      seq: nextMsgSeq(),
      timestamp: formatDhakaTime(calibratedNowIso),
      status: 'sent',
    };

    setAiMessages((prev) => sortWidgetMessages([...prev, userMsg]));
    setAiInput('');
    setIsAiThinking(true);

    // If staff/merchant has taken over this conversation, pause AI auto-reply and forward message to Inbox
    const rawCheckPhone = currentCustomer?.mobile || currentCustomer?.phone || orderCustomerMobile || '';
    const activeUnifiedConv =
      (serverConversationId ? getUnifiedConversationById(serverConversationId) : null) ||
      (rawCheckPhone ? getUnifiedConversationByPhone(rawCheckPhone) : null);
    if (isHumanTakeoverActive || activeUnifiedConv?.humanTakeover) {
      const targetId = activeUnifiedConv?.id || serverConversationId;
      const savedId = recordStorefrontChatExchange({
        conversationId: targetId,
        customerText: textToSend,
        botReplyText: '',
        customerMessageId: userMsgId,
        timestamp: calibratedNowIso,
        botId: activeEngineMeta.brainId,
        botName: activeServerBot.name || botName,
        sourceBot: effectiveProviderKey,
        sourceBotLabel: effectiveSourceLabel,
        customerName: currentCustomer?.name || guestName || 'স্টোরফ্রন্ট ক্রেতা',
        customerPhone: canonicalizeBdPhone(rawCheckPhone) || rawCheckPhone || undefined,
        outcome: 'agent_handoff',
        isTest: isPreviewEnvironment(),
      });
      if (!serverConversationId && savedId) setServerConversationId(savedId);
      void logStorefrontChatExchangeToBackend({
        conversationId: savedId || targetId,
        customerText: textToSend,
        botReplyText: '',
        customerMessageId: userMsgId,
        timestamp: calibratedNowIso,
        botId: activeEngineMeta.brainId,
        botName: activeServerBot.name || botName,
        sourceBot: effectiveProviderKey,
        sourceBotLabel: effectiveSourceLabel,
        customerName: currentCustomer?.name || guestName || 'স্টোরফ্রন্ট ক্রেতা',
        customerPhone: canonicalizeBdPhone(rawCheckPhone) || rawCheckPhone || undefined,
        outcome: 'agent_handoff',
        isTest: isPreviewEnvironment(),
      }).catch(() => {});
      setIsAiThinking(false);
      return;
    }

    // Detect explicit customer request for a human agent
    const isExplicitHumanRequest =
      /(?:human|live\s*agent|real\s*person|customer\s*(?:care|support)|talk\s*to\s*(?:a\s*)?(?:human|agent|staff|support)|representative|manush|মানুষ|এজেন্ট|প্রতিনিধি|কাস্টমার\s*কেয়ার|কাস্টমার\s*কেয়ার|লাইভ\s*সাপোর্ট|স্টাফের\s*সাথে|মানবের\s*সাথে|অ্যাডমিনের\s*সাথে)/i.test(
        textToSend
      );

    if (isExplicitHumanRequest && siteSettings.chatHandoffSettings?.enableHumanHandoff !== false) {
      const handoffReply =
        currentLang === 'en'
          ? 'We have notified our live support team. A staff member will reply right here shortly.'
          : 'আপনার অনুরোধটি আমাদের লাইভ সাপোর্ট টিমকে জানানো হয়েছে। খুব শীঘ্রই একজন প্রতিনিধি এখানেই আপনাকে উত্তর দেবেন।';

      const unifiedConvId = recordStorefrontChatExchange({
        conversationId: serverConversationId,
        customerText: textToSend,
        botReplyText: handoffReply,
        botId: activeEngineMeta.brainId,
        botName: activeServerBot.name || botName,
        sourceBot: effectiveProviderKey,
        sourceBotLabel: effectiveSourceLabel,
        customerName: currentCustomer?.name || guestName || 'স্টোরফ্রন্ট ক্রেতা',
        customerPhone:
          currentCustomer?.mobile || currentCustomer?.phone || orderCustomerMobile || undefined,
        outcome: 'agent_handoff',
        humanRequested: true,
        isTest: isPreviewEnvironment(),
      });
      if (!serverConversationId && unifiedConvId) {
        setServerConversationId(unifiedConvId);
      }
      void flagConversationHumanRequest(
        unifiedConvId || serverConversationId || '',
        currentCustomer?.name || guestName || undefined,
        currentCustomer?.mobile || currentCustomer?.phone || orderCustomerMobile || undefined
      );

      const handoffIso = new Date(Math.max(getCalibratedNowMs(), calibratedNowMs + 1)).toISOString();
      setAiMessages((prev) =>
        sortWidgetMessages([
          ...prev,
          {
            id: `ai-handoff-${Date.now()}`,
            sender: 'bot',
            text: handoffReply,
            rawTimestamp: handoffIso,
            seq: nextMsgSeq(),
            timestamp: formatDhakaTime(handoffIso),
            status: 'read',
          },
        ])
      );
      setIsAiThinking(false);
      return;
    }

    try {
      // Check if this is a genuine order or product inquiry (NEVER treat payment/advance/COD/policy questions as product search!)
      const isPolicyOrPaymentQuestion =
        /(অগ্রিম|advance|এডভান্স|আগে\s*টাকা|টাকা\s*লাগবে|পেমেন্ট|payment|বিকাশ|bkash|নগদ|nagad|রকেট|rocket|cod|ক্যাশ\s*অন|cash\s*on|রিটার্ন|return|এক্সচেঞ্জ|exchange|পলিসি|policy|ডেলিভারি\s*চার্জ|delivery\s*charge)/i.test(textToSend);
      const isOrderOrProductQuery =
        !isPolicyOrPaymentQuestion &&
        /(?:order|অর্ডার|কিনতে|নিতে চাই|buy|বুকিং|পণ্য|প্রোডাক্ট|দাম|price|স্টক|stock|কালেকশন|লিস্ট|list|দেখান|dekhan)/i.test(textToSend);

      // Check Rule Matrix only for generic non-product queries
      const ruleMatch = !isOrderOrProductQuery
        ? evaluateChatBotRules(
            textToSend,
            siteSettings.chatBotRules,
            siteSettings,
            currentLang === 'en' ? 'en' : 'bn'
          )
        : null;

      if (ruleMatch) {
        const actionLinks: Array<{ label: string; url: string; type: string }> = [];
        if (ruleMatch.actionData?.quickButtons) {
          ruleMatch.actionData.quickButtons.forEach((btn: any) => {
            actionLinks.push({
              label: btn.label,
              url: btn.payload || '#',
              type: btn.action || 'button',
            });
          });
        }
        if (ruleMatch.actionType === 'connect_whatsapp') {
          actionLinks.push({
            label: `WhatsApp Agent (${officialAgentNumber})`,
            url: `https://wa.me/88${officialAgentNumber.replace(/[^0-9]/g, '')}`,
            type: 'whatsapp',
          });
        }

        let suggestedProds: any[] = [];
        if (ruleMatch.actionType === 'suggest_products') {
          suggestedProds = getSortedPopularProducts(products || [], orders || [], wishlist || [], cart || [], 4);
        }

        const botMsgMs = Math.max(getCalibratedNowMs(), calibratedNowMs + 1);
        const botMsgId = `ai-b-${botMsgMs}`;
        const botMsgTsIso = new Date(botMsgMs).toISOString();
        const botMsg: ChatMessage = {
          id: botMsgId,
          sender: 'bot',
          text: ruleMatch.replyText,
          rawTimestamp: botMsgTsIso,
          seq: nextMsgSeq(),
          timestamp: formatDhakaTime(botMsgTsIso),
          actionLinks: actionLinks.length > 0 ? actionLinks : undefined,
          suggestedProducts: suggestedProds.length > 0 ? suggestedProds : undefined,
        };

        const rawRulePhone = currentCustomer?.mobile || currentCustomer?.phone || orderCustomerMobile || '';
        const normRulePhone = canonicalizeBdPhone(rawRulePhone) || rawRulePhone || undefined;
        const existingRuleConvId = normRulePhone ? getUnifiedConversationByPhone(normRulePhone)?.id : undefined;
        const targetRuleConvId = existingRuleConvId || serverConversationId;
        const unifiedConvId = recordStorefrontChatExchange({
          conversationId: targetRuleConvId,
          customerText: textToSend,
          botReplyText: ruleMatch.replyText,
          customerMessageId: userMsgId,
          botMessageId: botMsgId,
          timestamp: calibratedNowIso,
          botId: activeEngineMeta.brainId,
          botName: activeServerBot.name || botName,
          sourceBot: effectiveProviderKey,
          sourceBotLabel: effectiveSourceLabel,
          customerName: currentCustomer?.name || guestName || 'স্টোরফ্রন্ট ক্রেতা',
          customerPhone: normRulePhone,
          outcome: ruleMatch.actionType === 'connect_whatsapp' ? 'agent_handoff' : 'inquiry',
          matchedRuleId: ruleMatch.matchedRule?.id,
          isTest: isPreviewEnvironment(),
        });
        if (!serverConversationId) setServerConversationId(unifiedConvId);

        logStorefrontChatExchangeToBackend({
          conversationId: unifiedConvId || targetRuleConvId,
          customerText: textToSend,
          botReplyText: ruleMatch.replyText,
          customerMessageId: userMsgId,
          botMessageId: botMsgId,
          botId: activeEngineMeta.brainId,
          botName: activeServerBot.name || botName,
          sourceBot: effectiveProviderKey,
          sourceBotLabel: effectiveSourceLabel,
          matchedRuleId: ruleMatch.matchedRule?.id,
          matchedRuleName: ruleMatch.matchedRule?.nameBn || ruleMatch.matchedRule?.name,
          customerName: currentCustomer?.name || guestName || 'স্টোরফ্রন্ট ক্রেতা',
          customerPhone: normRulePhone,
          outcome: ruleMatch.actionType === 'connect_whatsapp' ? 'agent_handoff' : 'inquiry',
          isTest: isPreviewEnvironment(),
        })
          .then((backendConvId) => {
            if (backendConvId && backendConvId !== serverConversationId) {
              setServerConversationId(backendConvId);
            }
          })
          .catch(() => {});

        setAiMessages((prev) => sortWidgetMessages([...prev, botMsg]));
        setIsAiThinking(false);
        return;
      }

      // Pre-compute popularity-enriched product catalog (Favorites, Add to Cart, Buy Now Orders)
      const enrichedProducts = enrichProductsWithPopularity(
        products || [],
        orders || [],
        wishlist || [],
        cart || []
      );

      // Evaluate hierarchical search rule matrix (Main -> Sub -> Child -> Title Words -> Description/Specs)
      const hierarchicalMatch = searchCatalogHierarchicalMatrix(
        textToSend,
        enrichedProducts as any,
        (siteSettings?.categories as any) || [],
        currentLang === 'en' ? 'en' : 'bn'
      );

      // Build previous conversation history
      const historyPayload = aiMessages.slice(-6).map((m) => ({
        role: m.sender === 'customer' ? 'user' : 'model',
        text: m.text,
      }));

      const groundedAnswer = resolveGroundedStoreAnswer(textToSend, products || [], siteSettings);
      let botReply = groundedAnswer ? groundedAnswer.reply : '';
      let actionLinks: any[] = [];
      let suggestedProds: any[] = hierarchicalMatch ? hierarchicalMatch.products : [];
      let productSectionTitle: string | undefined = hierarchicalMatch ? hierarchicalMatch.title : undefined;
      let data: any = {};

      let persistedByWorker = false;
      if (groundedAnswer?.product) {
        suggestedProds = [groundedAnswer.product];
        productSectionTitle = '🛍️ পণ্য বিস্তারিত';
      }
      if (!groundedAnswer) try {
        const res = await fetch('/api/gemini/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...getEnvApiHeaders() },
          body: JSON.stringify({
            message: textToSend,
            language: currentLang,
            conversationId: serverConversationId,
            provider: effectiveProviderKey,
            isTest: isPreviewEnvironment(),
            timestamp: calibratedNowIso,
            history: historyPayload,
            excludeProductIds: shownProductIds,
            orderContext: {
              productName: orderProductName,
              productId: selectedProductId,
              customerName: orderCustomerName,
              customerMobile: orderCustomerMobile,
              deliveryAddress: orderAddress,
              deliveryZone: orderDeliveryZone,
              paymentMethod: orderPaymentMethod,
            },
            botSettings: {
              aiBotName: botName,
              provider: effectiveProviderKey,
              aiBotActiveBrainId: activeEngineMeta.brainId,
              aiBotShowExactStock: siteSettings.aiBotShowExactStock,
              whatsappNumber: officialAgentNumber,
              officialWhatsAppAgentNumber: officialAgentNumber,
              whatsappSuperAdminNumber: superAdminNumber,
              telegramBotUsername: telegramBotUsername,
              messengerLink: messengerUrl,
            },
            sessionMemory: {
              ...chatSessionContext,
              selectedProductId: selectedProductId || chatSessionContext.activeProductId,
              selectedProductName: orderProductName || chatSessionContext.activeProductName,
            },
            shopMemory: {
              insideDhakaFee,
              outsideDhakaFee,
              ...(liveDeliverySettings.isFreeDeliveryEnabled && liveDeliverySettings.freeDeliveryThreshold > 0
                ? { freeDeliveryThreshold: liveDeliverySettings.freeDeliveryThreshold }
                : {}),
              ...(typeof siteSettings.enableCod === 'boolean' ? { codAvailable: siteSettings.enableCod } : {}),
              ...(() => {
                const methods = (siteSettings.paymentGateways || [])
                  .filter((g) => g.isEnabled !== false && (g.name || g.id))
                  .map((g) => g.name || g.id);
                if (siteSettings.enableCod === true && !methods.some((m) => /cod|ক্যাশ/i.test(m))) {
                  methods.unshift('ক্যাশ অন ডেলিভারি');
                }
                return methods.length > 0 ? { paymentMethods: methods } : {};
              })(),
              ...(siteSettings.returnPolicy ? { returnPolicy: siteSettings.returnPolicy } : {}),
              ...((siteSettings as any).address ? { storeAddress: (siteSettings as any).address } : {}),
            },
            productsList: enrichedProducts,
          }),
        });

        if (!res.ok || !isJsonContentResponse(res)) {
          throw new Error('Non-JSON AI endpoint response');
        }
        data = await res.json();
        const geminiDateHdr = res.headers.get('date');
        if (data?.serverTime || geminiDateHdr) {
          calibrateServerClock(data?.serverTime || geminiDateHdr);
        }
        if (data.conversationId) {
          setServerConversationId(data.conversationId);
        }
        if (data.botId || data.botName) {
          setActiveServerBot({
            id: data.botId || activeEngineMeta.brainId,
            name: data.botName || botName,
          });
        }
        if (data.humanTakeover) {
          setIsHumanTakeoverActive(true);
          const convIdToPause = data.conversationId || serverConversationId;
          if (convIdToPause) setUnifiedHumanTakeover(convIdToPause, true, 'Staff');
          setIsAiThinking(false);
          return;
        }
        botReply = data.reply || (hierarchicalMatch ? hierarchicalMatch.replyMessage : 'আমি আপনাকে সাহায্য করতে প্রস্তুত।');
        actionLinks = data.actionLinks || [];
        if (data.suggestedProducts && Array.isArray(data.suggestedProducts) && data.suggestedProducts.length > 0) {
          suggestedProds = data.suggestedProducts;
          if (data.productSectionTitle) {
            productSectionTitle = data.productSectionTitle;
          }
        }
      } catch {
        // Static hosting fallback (e.g. Firebase TEST): call Cloudflare Worker /api/chatbot/respond
        try {
          const workerRes = await fetch(buildBackendApiUrl('/api/chatbot/respond'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8', ...getEnvApiHeaders() },
            body: JSON.stringify({
              message: textToSend,
              provider: effectiveProviderKey,
              model: xadikWidgetState.activeModel || siteSettings.aiAssistantSettings?.model || activeEngineMeta.defaultModel,
              conversationId: serverConversationId,
              customerName: orderCustomerName || currentCustomer?.name || guestName || 'স্টোরফ্রন্ট ক্রেতা',
              customerPhone: currentCustomer?.mobile || currentCustomer?.phone || orderCustomerMobile || undefined,
              timestamp: calibratedNowIso,
              isTest: isPreviewEnvironment(),
              sessionMemory: {
                ...chatSessionContext,
                selectedProductId: selectedProductId || chatSessionContext.activeProductId,
                selectedProductName: orderProductName || chatSessionContext.activeProductName,
              },
              shopMemory: {
                insideDhakaFee,
                outsideDhakaFee,
                ...(liveDeliverySettings.isFreeDeliveryEnabled && liveDeliverySettings.freeDeliveryThreshold > 0
                  ? { freeDeliveryThreshold: liveDeliverySettings.freeDeliveryThreshold }
                  : {}),
                ...(typeof siteSettings.enableCod === 'boolean' ? { codAvailable: siteSettings.enableCod } : {}),
                ...(() => {
                  const methods = (siteSettings.paymentGateways || [])
                    .filter((g) => g.isEnabled !== false && (g.name || g.id))
                    .map((g) => g.name || g.id);
                  if (siteSettings.enableCod === true && !methods.some((m) => /cod|ক্যাশ/i.test(m))) {
                    methods.unshift('ক্যাশ অন ডেলিভারি');
                  }
                  return methods.length > 0 ? { paymentMethods: methods } : {};
                })(),
                ...(siteSettings.returnPolicy ? { returnPolicy: siteSettings.returnPolicy } : {}),
              ...((siteSettings as any).address ? { storeAddress: (siteSettings as any).address } : {}),
              },
              botSettings: {
                provider: effectiveProviderKey,
                model: xadikWidgetState.activeModel || siteSettings.aiAssistantSettings?.model || activeEngineMeta.defaultModel,
                systemPrompt: siteSettings.aiAssistantSettings?.systemPrompt || siteSettings.aiBotPrompt,
                knowledgeBase: siteSettings.aiAssistantSettings?.knowledgeBase,
                temperature: siteSettings.aiAssistantSettings?.temperature,
                maxTokens: siteSettings.aiAssistantSettings?.maxTokens,
                aiBotName: botName,
                aiBotActiveBrainId: activeEngineMeta.brainId,
              },
              productsList: enrichedProducts.slice(0, 25).map((p: any) => ({
                id: p.id,
                name: p.name,
                price: p.price,
                discountPrice: p.discountPrice,
                stock: p.stock,
                color: p.color,
                colors: p.colors,
                variants: p.variants,
              })),
            }),
          });
          if (isJsonContentResponse(workerRes)) {
            const wData = await workerRes.json().catch(() => ({}));
            const wDateHdr = workerRes.headers.get('date');
            if (wData?.serverTime || wDateHdr) {
              calibrateServerClock(wData?.serverTime || wDateHdr);
            }
            if (wData?.serverTime && !data.serverTime) {
              data.serverTime = wData.serverTime;
            }
            if (wData?.timestamp && !data.timestamp) {
              data.timestamp = wData.timestamp;
            }
            if (workerRes.status === 403 && (wData.botOff || wData.error === 'chatbot_disabled')) {
              setXadikWidgetState((prev) => ({ ...prev, botOff: true, enabled: false }));
              setIsAiThinking(false);
              return;
            }
            if (wData.humanTakeover) {
              setIsHumanTakeoverActive(true);
              const convIdToPause = wData.conversationId || serverConversationId;
              if (wData.conversationId) setServerConversationId(wData.conversationId);
              if (convIdToPause) setUnifiedHumanTakeover(convIdToPause, true, 'Staff');
              setIsAiThinking(false);
              return;
            }
            if (wData.sourceBot) data.sourceBot = wData.sourceBot;
            if (wData.sourceBotLabel) data.sourceBotLabel = wData.sourceBotLabel;
            if (wData.botId) data.botId = wData.botId;
            if (wData.botName) data.botName = wData.botName;
            if (wData.resolvedSessionProduct) {
              setChatSessionContext((prev) => ({
                activeProductId: wData.resolvedSessionProduct.id || prev.activeProductId,
                activeProductName: wData.resolvedSessionProduct.name || prev.activeProductName,
                activeColor: wData.resolvedSessionProduct.color || prev.activeColor,
                lastMentionedProducts: [
                  wData.resolvedSessionProduct.name,
                  ...prev.lastMentionedProducts.filter((x) => x !== wData.resolvedSessionProduct.name),
                ].slice(0, 5),
              }));
            }
            if (wData.recognizedCustomer) {
              if (wData.recognizedCustomer.name && !orderCustomerName) {
                setOrderCustomerName(wData.recognizedCustomer.name);
              }
              if (wData.recognizedCustomer.phone && !orderCustomerMobile) {
                setOrderCustomerMobile(wData.recognizedCustomer.phone);
              }
              if (wData.recognizedCustomer.address && !orderAddressDetails) {
                setOrderAddressDetails(wData.recognizedCustomer.address);
                setOrderAddress(wData.recognizedCustomer.address);
              }
            }
            if (wData.conversationId) {
              data.conversationId = wData.conversationId;
              setServerConversationId(wData.conversationId);
              persistedByWorker = true;
            }
            if (wData.ok && wData.reply) {
              botReply = String(wData.reply);
            }
            if (wData.xadikSync) {
              data.xadikSync = wData.xadikSync;
            }
          }
        } catch {}
        if (!botReply) {
          botReply = hierarchicalMatch
            ? hierarchicalMatch.replyMessage
            : isXadikActive
              ? `আসসালামু আলাইকুম! ${resolvedXadikBotName}-তে স্বাগতম! আপনি কোন পণ্যটি সম্পর্কে জানতে বা অর্ডার করতে চান? আমাকে জানান, আমি সাহায্য করছি।`
              : `${siteSettings.siteName || 'KenaX BD'}-তে স্বাগতম! আপনি কোন পণ্যটি সম্পর্কে জানতে বা অর্ডার করতে চান? আমাকে জানান, আমি সাহায্য করছি।`;
        }
      }

      // Check if user query is asking for other/more diverse products
      const qLower = textToSend.toLowerCase();

      const isShowMoreOrDifferentProductsQuery =
        qLower.includes('অন্যরকম') ||
        qLower.includes('অন্য রকম') ||
        qLower.includes('অন্যান্য') ||
        qLower.includes('অন্য প্রোডাক্ট') ||
        qLower.includes('অন্য পণ্য') ||
        qLower.includes('অন্যগুলো') ||
        qLower.includes('আরও প্রোডাক্ট') ||
        qLower.includes('আরো প্রোডাক্ট') ||
        qLower.includes('আরও পণ্য') ||
        qLower.includes('আরো পণ্য') ||
        qLower.includes('আরও দেখাও') ||
        qLower.includes('আরো দেখাও') ||
        qLower.includes('অন্য কিছু') ||
        qLower.includes('ভিন্ন') ||
        qLower.includes('different') ||
        qLower.includes('other') ||
        qLower.includes('more products') ||
        qLower.includes('show more') ||
        qLower.includes('next');

      // Check if user query is product or category related
      const isProductRelatedQuery =
        Boolean(hierarchicalMatch) ||
        isShowMoreOrDifferentProductsQuery ||
        qLower.includes('product') ||
        qLower.includes('প্রোডাক্ট') ||
        qLower.includes('পণ্য') ||
        qLower.includes('পন্য') ||
        qLower.includes('আইটেম') ||
        qLower.includes('লিস্ট') ||
        qLower.includes('list') ||
        qLower.includes('suggest') ||
        qLower.includes('সাজেস্ট') ||
        qLower.includes('জনপ্রিয়') ||
        qLower.includes('popular') ||
        qLower.includes('কালেকশন') ||
        qLower.includes('collection') ||
        qLower.includes('ক্যাটালগ') ||
        qLower.includes('ক্যাটাগরি') ||
        qLower.includes('category') ||
        qLower.includes('দেখান') ||
        qLower.includes('dekhan') ||
        qLower.includes('dekhau') ||
        qLower.includes('দাম') ||
        qLower.includes('price') ||
        qLower.includes('অর্ডার') ||
        qLower.includes('কিনব') ||
        qLower.includes('নিতে চাই') ||
        qLower.includes('রিভিউ') ||
        qLower.includes('review') ||
        qLower.includes('স্টক') ||
        dynamicCategories.some((cat) => qLower.includes(cat.name.toLowerCase())) ||
        products.some((p) => {
          const pName = (p.name || '').toLowerCase();
          const pBn = (p.banglaName || '').toLowerCase();
          return (pName.length > 2 && qLower.includes(pName)) || (pBn.length > 2 && qLower.includes(pBn));
        });

      if (!isProductRelatedQuery && !hierarchicalMatch) {
        suggestedProds = [];
        productSectionTitle = undefined;
        if (activeOrderProduct) {
          setIsOrderBoxMinimized(true);
        }
      } else {
        setIsOrderBoxMinimized(false);
      }

      // Check if user is inquiring about a single specific product
      const isSingleProductInquiry =
        !isShowMoreOrDifferentProductsQuery &&
        (qLower.includes('সম্পর্কে') ||
        qLower.includes('details') ||
        qLower.includes('বিস্তারিত') ||
        qLower.includes('description') ||
        qLower.includes('বিবরণ') ||
        qLower.includes('জানতে চাই') ||
        Boolean(explicitTargetProduct));

      // Check general store browsing inquiry (when user wants to see all/store products)
      const isGeneralBrowsingQuery =
        qLower.includes('সব প্রোডাক্ট') ||
        qLower.includes('সব পণ্য') ||
        qLower.includes('সবগুলো') ||
        qLower.includes('সকল পণ্য') ||
        qLower.includes('সব কালেকশন') ||
        qLower.includes('সকল কালেকশন') ||
        qLower.includes('সব দেখাও') ||
        qLower.includes('all products') ||
        qLower.includes('store products');

      // Guarantee product suggestion cards if bot or user discusses products
      if (explicitTargetProduct) {
        suggestedProds = [explicitTargetProduct];
        productSectionTitle = `🛍️ ${explicitTargetProduct.name || explicitTargetProduct.banglaName || 'পণ্য বিস্তারিত'}`;
      } else if (isProductRelatedQuery && products && products.length > 0) {
        if (isShowMoreOrDifferentProductsQuery) {
          const excludeSet = new Set(shownProductIds);
          let pool = products.filter((p) => !excludeSet.has(p.id));
          if (pool.length === 0) pool = [...products];

          const catMap = new Map<string, any[]>();
          pool.forEach((p) => {
            const c = p.category || 'Other';
            if (!catMap.has(c)) catMap.set(c, []);
            catMap.get(c)!.push(p);
          });

          const diverse: any[] = [];
          const cats = Array.from(catMap.keys());
          let round = 0;
          while (diverse.length < 3 && round < 10) {
            for (const c of cats) {
              const list = catMap.get(c)!;
              if (list.length > round && diverse.length < 3) {
                diverse.push(list[round]);
              }
            }
            round++;
          }
          suggestedProds = diverse.length > 0 ? diverse : pool.slice(0, 3);
          productSectionTitle = currentLang === 'en' ? '🛍️ More Diverse Products' : '🛍️ আরও বৈচিত্র্যময় পণ্যসমূহ:';
        } else if (suggestedProds.length > 0) {
          // STRICT RULE: Keep the exact 1-3 matching products from server (never pad with unrelated products!)
          suggestedProds = suggestedProds.slice(0, suggestedProds.length === 1 ? 1 : 3);
        } else if (hierarchicalMatch && hierarchicalMatch.products.length > 0) {
          suggestedProds = hierarchicalMatch.products.slice(0, hierarchicalMatch.products.length === 1 ? 1 : 3);
          productSectionTitle = hierarchicalMatch.title;
        } else if (isGeneralBrowsingQuery) {
          const featuredOrStock = products.filter((p) => p.isFeatured || (p.stock && p.stock > 0));
          suggestedProds = featuredOrStock.slice(0, 3);
          productSectionTitle = currentLang === 'en' ? '🛍️ Featured Products:' : '🛍️ নির্বাচিত সেরা পণ্যসমূহ:';
        }

        // Keep track of shown product IDs across conversational session & update transient session context
        if (suggestedProds && suggestedProds.length > 0) {
          const firstProd = suggestedProds[0];
          if (firstProd?.id || firstProd?.name) {
            setChatSessionContext((prev) => ({
              ...prev,
              activeProductId: firstProd.id || prev.activeProductId,
              activeProductName: firstProd.name || prev.activeProductName,
              lastMentionedProducts: [
                ...suggestedProds.map((p: any) => p.name).filter(Boolean),
                ...prev.lastMentionedProducts,
              ]
                .filter((v, idx, arr) => arr.indexOf(v) === idx)
                .slice(0, 5),
            }));
          }
          const newIds = suggestedProds.map((p: any) => p.id).filter(Boolean);
          setShownProductIds((prev) => {
            const combined = Array.from(new Set([...prev, ...newIds]));
            return combined.length >= (products?.length || 0) ? newIds : combined;
          });
        }
      }

      // If user query is order tracking related, strictly suppress suggested product cards
      const isTrackingQuery =
        qLower.includes('track') ||
        qLower.includes('ট্র্যাক') ||
        qLower.includes('স্ট্যাটাস') ||
        qLower.includes('status') ||
        qLower.includes('কখন আসবে') ||
        qLower.includes('অর্ডার কোথায়') ||
        qLower.includes('অর্ডার আইডি') ||
        qLower.includes('অর্ডার নম্বর');

      if (isTrackingQuery) {
        suggestedProds = [];
        productSectionTitle = undefined;
        if (activeOrderProduct) {
          setLastActiveOrderProduct(activeOrderProduct);
          setActiveOrderProduct(null);
        }
        setIsOrderBoxMinimized(true);
      } else if (!isSingleProductInquiry && isGeneralBrowsingQuery && (!botReply || botReply.length < 25)) {
        botReply = 'আপনি কী ধরনের পণ্য চান তা সম্পর্কে বলুন। নিচে আমাদের ট্রেন্ডিং ও সেরা পণ্যগুলো দেওয়া হলো, আপনার পছন্দেরটিতে ক্লিক করে সরাসরি অর্ডার করতে পারেন:';
        if (!suggestedProds || suggestedProds.length === 0) {
          suggestedProds = (products || []).filter((p) => p.isFeatured || (p.stock && p.stock > 0)).slice(0, 3);
          productSectionTitle = currentLang === 'en' ? '🛍️ Recommended for You:' : '🛍️ আপনার জন্য সুপারিশকৃত পণ্যসমূহ:';
        }
      }

      // Channel link guarantee & External link suppression rules
      const lower = textToSend.toLowerCase();
      const isPolicyOrAdvanceQuery =
        /(অগ্রিম|advance|এডভান্স|আগে\s*টাকা|টাকা\s*লাগবে|পেমেন্ট|payment|বিকাশ|bkash|নগদ|nagad|রকেট|rocket|cod|ক্যাশ\s*অন|cash\s*on|রিটার্ন|return|এক্সচেঞ্জ|exchange|পলিসি|policy)/i.test(textToSend);
      const isOrderIntent =
        !isPolicyOrAdvanceQuery &&
        (lower.includes('order') ||
          lower.includes('অর্ডার') ||
          lower.includes('কিনতে') ||
          lower.includes('নিতে চাই') ||
          lower.includes('buy') ||
          lower.includes('বুকিং') ||
          lower.includes('order korte chai'));

      if (isPolicyOrAdvanceQuery) {
        suggestedProds = [];
        productSectionTitle = undefined;
      }

      // STRICT RULE: If ordering or inquiring about products, NEVER inject external social/messenger links!
      if (isOrderIntent || isProductRelatedQuery) {
        actionLinks = [];
        if (isOrderIntent && (!suggestedProds || suggestedProds.length === 0) && isGeneralBrowsingQuery && products && products.length > 0) {
          suggestedProds = products.slice(0, 3);
          productSectionTitle = currentLang === 'en' ? '🛍️ Available Products to Order:' : '🛍️ অর্ডারের জন্য উপলব্ধ পণ্যসমূহ:';
        }
      } else {
        // Only attach external links if user explicitly asks for them
        const wantsAgent = lower.includes('whatsapp agent') || lower.includes('হোয়াটসঅ্যাপ এজেন্ট') || lower.includes('এজেন্ট নম্বর');
        const wantsSuperAdmin = lower.includes('super admin') || lower.includes('সুপার এডমিন') || lower.includes('মালিকের নম্বর');
        const wantsTelegram = lower.includes('telegram') || lower.includes('টেলিগ্রাম');
        const wantsMessenger = lower.includes('messenger') || lower.includes('মেসেঞ্জার');

        actionLinks = [];
        if (wantsAgent) {
          actionLinks.push({
            label: `হোয়াটসঅ্যাপ এজেন্ট`,
            url: `https://wa.me/88${officialAgentNumber.replace(/[^0-9]/g, '')}`,
            type: 'agent',
          });
        }
        if (wantsSuperAdmin) {
          actionLinks.push({
            label: `সুপার অ্যাডমিন`,
            url: `https://wa.me/88${superAdminNumber.replace(/[^0-9]/g, '')}`,
            type: 'super-admin',
          });
        }
        if (wantsTelegram) {
          actionLinks.push({
            label: `টেলিগ্রাম`,
            url: `https://t.me/${telegramBotUsername.replace('@', '')}`,
            type: 'telegram',
          });
        }
        if (wantsMessenger) {
          actionLinks.push({
            label: `মেসেঞ্জার`,
            url: messengerUrl,
            type: 'messenger',
          });
        }
      }

      // Check if order intent or details detected
      let finalOrderData: any = null;
      if (data.detectedOrder && data.detectedOrder.isOrder) {
        const det = data.detectedOrder;
        if (det.productName) setOrderProductName(det.productName);
        if (det.productId) setSelectedProductId(det.productId);
        if (det.customerName && det.customerName !== 'Customer') setOrderCustomerName(det.customerName);
        if (det.customerMobile) setOrderCustomerMobile(det.customerMobile);
        if (det.deliveryAddress && det.deliveryAddress.length > 5) setOrderAddress(det.deliveryAddress);
        if (det.division === 'Outside Dhaka') setOrderDeliveryZone('outside');
        if (det.paymentMethod) setOrderPaymentMethod(det.paymentMethod);

        // If complete order was placed via chat text
        if (det.isComplete && det.customerMobile && (det.productName || orderProductName)) {
          const matchedProd = products.find(
            (p) =>
              p.name.toLowerCase().includes((det.productName || orderProductName).toLowerCase()) ||
              (det.productName || orderProductName).toLowerCase().includes(p.name.toLowerCase())
          );
          const uPrice = matchedProd?.price || det.unitPrice || 1200;
          const dFee = det.division === 'Outside Dhaka' ? outsideDhakaFee : insideDhakaFee;
          const totalAmt = uPrice * (det.quantity || 1) + dFee;

          finalOrderData = {
            orderId: 'KB-PENDING',
            productName: matchedProd?.name || det.productName || orderProductName,
            productId: matchedProd?.id || det.productId,
            productImage: matchedProd?.featuredImage || matchedProd?.images?.[0] || '',
            quantity: det.quantity || 1,
            unitPrice: uPrice,
            subtotal: uPrice * (det.quantity || 1),
            deliveryCharge: dFee,
            totalAmount: totalAmt,
            customerName: det.customerName || orderCustomerName || 'সম্মানিত গ্রাহক',
            customerMobile: det.customerMobile || orderCustomerMobile,
            deliveryAddress: det.deliveryAddress || orderAddress,
            deliveryZone: det.division === 'Outside Dhaka' ? 'outside' : 'dhaka',
            paymentMethod: det.paymentMethod || orderPaymentMethod || 'cod',
            status: 'pending',
          };

          // Save order atomically to Cloud Firestore (default)
          const newOrder: Order = {
            id: 'KB-PENDING',
            customerId: currentCustomer?.id || `guest-${Date.now()}`,
            customerName: finalOrderData.customerName,
            customerEmail: currentCustomer?.email || 'guest@kenaxbd.com',
            customerMobile: finalOrderData.customerMobile,
            deliveryName: finalOrderData.customerName,
            deliveryMobile: finalOrderData.customerMobile,
            deliveryAddress: finalOrderData.deliveryAddress,
            fullAddress: finalOrderData.deliveryAddress,
            division: finalOrderData.deliveryZone === 'dhaka' ? 'Dhaka' : 'Outside Dhaka',
            district: finalOrderData.deliveryZone === 'dhaka' ? 'Dhaka City' : 'Nationwide',
            items: [
              {
                id: matchedProd?.id || `item-${Date.now()}`,
                productId: matchedProd?.id || `item-${Date.now()}`,
                productName: finalOrderData.productName,
                name: finalOrderData.productName,
                price: uPrice,
                quantity: det.quantity || 1,
                image: matchedProd?.featuredImage || matchedProd?.images?.[0] || '',
              },
            ],
            subtotal: uPrice * (det.quantity || 1),
            deliveryFee: dFee,
            deliveryCharge: dFee,
            total: totalAmt,
            totalAmount: totalAmt,
            paymentMethod: finalOrderData.paymentMethod,
            paymentStatus: 'unpaid',
            orderStatus: 'Pending',
            status: 'Pending',
            isV2Order: true,
            createdAt: getCalibratedNowIso(),
            isAiBotOrder: true,
            orderSource: 'chatbot',
            sourceBot: effectiveProviderKey,
            sourceBotLabel: effectiveSourceLabel,
            botId: activeEngineMeta.brainId,
            botName: activeServerBot.name || botName,
            botConversationId: serverConversationId,
            isTest: isPreviewEnvironment() ? true : undefined,
            source: `Ordered by ${effectiveSourceLabel}`,
            sourceChannel: `Ordered by ${effectiveSourceLabel}`,
            createdByStaffName: `Ordered by ${effectiveSourceLabel}`,
            notes: `Auto-booked by ${botName} with status pending.`,
          } as any;

          if (onAddOrder) {
            const savedBotOrder = await onAddOrder(newOrder);
            if (savedBotOrder && savedBotOrder.id) {
              finalOrderData.orderId = savedBotOrder.id;
              newOrder.id = savedBotOrder.id;
            }
          }
          recordBotOrderLink({
            orderId: newOrder.id,
            conversationId: serverConversationId,
            botId: activeEngineMeta.brainId,
            botName: activeServerBot.name || botName,
            sourceBot: effectiveProviderKey,
            sourceBotLabel: effectiveSourceLabel,
            totalAmount: totalAmt,
            customerPhone: newOrder.customerMobile,
            customerName: newOrder.customerName,
            customerAddress: newOrder.deliveryAddress,
            isTest: isPreviewEnvironment(),
          });
          try {
            await fetch('/api/orders', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(newOrder),
            });
          } catch {}
        }
      }

      // Quick replies setup - actionable choices only
      const dynamicQuickReplies: Array<{ label: string; text: string }> = [
        { label: '🛍️ পণ্য অর্ডার করতে চাই', text: 'আমি একটি পণ্য অর্ডার করতে চাই' },
        { label: '✨ অন্য প্রোডাক্ট দেখান', text: 'আরও অন্যরকম প্রোডাক্ট দেখাও' },
        { label: '🚚 ডেলিভারি চার্জ কত?', text: 'ডেলিভারি চার্জ ও নিয়ম বলুন' },
        { label: '📦 অর্ডার ট্র্যাক করুন', text: 'আমার অর্ডার ট্র্যাক করতে চাই' },
      ];

      const msgSourceBot = data?.sourceBot || effectiveProviderKey;
      const msgSourceLabel =
        data?.sourceBotLabel || (msgSourceBot === 'xadik_ai' ? effectiveSourceLabel : getSourceBotBadgeLabel(msgSourceBot));

      if (!hasServerClockCalibrated()) {
        await Promise.race([
          ensureServerClockCalibrated(true),
          new Promise<void>((resolve) => window.setTimeout(resolve, 400)),
        ]);
      }
      const explicitServerMs = Date.parse(String(data?.serverTime || data?.timestamp || '')) || 0;
      const currentCalibratedMs = getCalibratedNowMs();
      const authReplyMs = Math.max(explicitServerMs, currentCalibratedMs);
      const userNeedsCorrection = Math.abs(authReplyMs - calibratedNowMs) > 10_000;
      const correctedUserMs = userNeedsCorrection ? Math.max(1, authReplyMs - 200) : calibratedNowMs;
      const correctedUserIso = userNeedsCorrection
        ? new Date(correctedUserMs).toISOString()
        : calibratedNowIso;
      const exchangeTsMs = Math.max(authReplyMs, correctedUserMs + 1);
      const exchangeTsIso = new Date(exchangeTsMs).toISOString();

      const botMsgId = `ai-b-${exchangeTsMs}`;
      const botMsg: ChatMessage = {
        id: botMsgId,
        sender: 'bot',
        sourceBot: msgSourceBot,
        sourceBotLabel: msgSourceLabel,
        text: botReply,
        rawTimestamp: exchangeTsIso,
        seq: nextMsgSeq(),
        timestamp: formatDhakaTime(exchangeTsIso),
        status: 'read',
        suggestedProducts: suggestedProds.length > 0 ? suggestedProds : undefined,
        productSectionTitle: productSectionTitle || (suggestedProds.length > 0 ? (currentLang === 'en' ? 'Featured Products:' : 'পণ্যসমূহ:') : undefined),
        actionLinks,
        quickReplies: dynamicQuickReplies.length > 0 ? dynamicQuickReplies : undefined,
        orderData: finalOrderData,
      };

      const rawExchangePhone =
        finalOrderData?.customerMobile ||
        currentCustomer?.mobile ||
        currentCustomer?.phone ||
        orderCustomerMobile ||
        '';
      const canonExchangePhone = canonicalizeBdPhone(rawExchangePhone);
      const normExchangePhone = canonExchangePhone || rawExchangePhone || undefined;
      const existingPhoneConvId = canonExchangePhone
        ? getUnifiedConversationByPhone(canonExchangePhone)?.id
        : undefined;
      const resolvedExchangeConvId =
        existingPhoneConvId || data?.conversationId || serverConversationId;
      const savedConvId = recordStorefrontChatExchange({
        conversationId: resolvedExchangeConvId,
        customerText: textToSend,
        botReplyText: botReply,
        customerMessageId: userMsgId,
        botMessageId: botMsgId,
        timestamp: correctedUserIso,
        botId: data?.botId || activeEngineMeta.brainId,
        botName: data?.botName || activeServerBot.name || botName,
        sourceBot: msgSourceBot,
        sourceBotLabel: msgSourceLabel,
        customerName:
          finalOrderData?.customerName ||
          currentCustomer?.name ||
          guestName ||
          'স্টোরফ্রন্ট ক্রেতা',
        customerPhone: normExchangePhone,
        outcome: finalOrderData?.orderId
          ? 'ordered'
          : actionLinks.length > 0
            ? 'agent_handoff'
            : 'inquiry',
        orderId: finalOrderData?.orderId,
        isTest: isPreviewEnvironment(),
      });
      if (!serverConversationId && savedConvId) {
        setServerConversationId(savedConvId);
      }

      // Honest XADIK outbox tracking (TEST only when XADIK is active & confirmed)
      if (isXadikActive && xadikWidgetState.xadikConfirmed && xadikWidgetState.widgetId) {
        const outboxCtx = {
          activeProvider: 'xadik_ai',
          xadikConfirmed: true,
          widgetId: xadikWidgetState.widgetId,
        };
        const stableThreadId =
          savedConvId ||
          (canonExchangePhone ? `cust-${canonExchangePhone}` : data?.conversationId || serverConversationId);
        const outboxEventId = makeStableEventId('message', `${stableThreadId || 'conv'}-${userMsgId}`);
        enqueueXadikSyncEvent(outboxCtx, {
          eventId: outboxEventId,
          threadId: stableThreadId,
          kind: 'message',
          payload: {
            eventId: outboxEventId,
            threadId: stableThreadId,
            conversationId: data?.conversationId || savedConvId || serverConversationId,
            customerText: textToSend,
            botReplyText: botReply,
            timestamp: correctedUserIso,
            customerName:
              finalOrderData?.customerName ||
              currentCustomer?.name ||
              guestName ||
              'স্টোরফ্রন্ট ক্রেতা',
            customerPhone: normExchangePhone,
            ...(canonExchangePhone ? { customerKey: `phone:${canonExchangePhone}` } : {}),
            botName: data?.botName || botName,
            sourceBot: 'xadik_ai',
          },
        });
        if (persistedByWorker) {
          const check = extractConfirmedXadikSync(data);
          reconcileXadikSyncEventResult(outboxCtx, outboxEventId, {
            synced: check.confirmed,
            reason: check.reason,
          });
        }
      }
      if (!persistedByWorker) {
        logStorefrontChatExchangeToBackend({
          conversationId: data?.conversationId || savedConvId || serverConversationId,
          customerText: textToSend,
          botReplyText: botReply,
          customerMessageId: userMsgId,
          botMessageId: botMsgId,
          timestamp: correctedUserIso,
          botId: data?.botId || activeEngineMeta.brainId,
          botName: data?.botName || activeServerBot.name || botName,
          sourceBot: data?.sourceBot || effectiveProviderKey,
          sourceBotLabel: data?.sourceBotLabel || effectiveSourceLabel,
          customerName:
            finalOrderData?.customerName ||
            currentCustomer?.name ||
            guestName ||
            'স্টোরফ্রন্ট ক্রেতা',
          customerPhone:
            finalOrderData?.customerMobile ||
            currentCustomer?.mobile ||
            currentCustomer?.phone ||
            orderCustomerMobile ||
            undefined,
          outcome: finalOrderData?.orderId
            ? 'ordered'
            : actionLinks.length > 0
              ? 'agent_handoff'
              : 'inquiry',
          orderId: finalOrderData?.orderId,
          isTest: isPreviewEnvironment(),
        }).then((backendConvId) => {
          if (backendConvId && backendConvId !== serverConversationId) {
            setServerConversationId(backendConvId);
          }
        }).catch(() => {});
      }

      setAiMessages((prev) => {
        const formattedCorrectedUser = userNeedsCorrection ? formatDhakaTime(correctedUserIso) : '';
        const updated = userNeedsCorrection
          ? prev.map((m) =>
              m.id === userMsgId
                ? { ...m, rawTimestamp: correctedUserIso, timestamp: formattedCorrectedUser }
                : m
            )
          : prev;
        return sortWidgetMessages([...updated, botMsg]);
      });
    } catch {
      // Offline fallback
      const fallbackMs = Math.max(getCalibratedNowMs(), calibratedNowMs + 1);
      const fallbackTs = new Date(fallbackMs).toISOString();
      setAiMessages((prev) =>
        sortWidgetMessages([
          ...prev,
          {
            id: `ai-err-${fallbackMs}`,
            sender: 'bot',
            text: `KenaX BD-তে স্বাগতম! আপনি কোন পণ্যটি সম্পর্কে জানতে বা অর্ডার করতে চান? আমাকে জানান, আমি সাহায্য করছি।`,
            rawTimestamp: fallbackTs,
            seq: nextMsgSeq(),
            timestamp: formatDhakaTime(fallbackTs),
          },
        ])
      );
    } finally {
      setIsAiThinking(false);
    }
  };

  // -------------------------------------------------------------
  // PLACE ORDER THROUGH MANUAL IN-CHAT FORM (STATUS: PENDING)
  // -------------------------------------------------------------
  const handleConfirmAiOrder = async (e?: React.FormEvent) => {
    if (e && e.preventDefault) e.preventDefault();
    setFieldErrors({});

    let activeCart = [...orderCartItems];
    if (activeCart.length === 0 && activeOrderProduct) {
      const availC = getProductColors(activeOrderProduct);
      const availS = getProductSizes(activeOrderProduct);
      activeCart = [
        {
          product: activeOrderProduct,
          quantity: orderProductQty || 1,
          selectedColor: orderSelectedColor || (availC.length > 0 ? availC[0].name : undefined),
          selectedColorImage: orderSelectedColorImage || (availC.length > 0 ? availC[0].imageUrl : undefined),
          selectedSize: orderSelectedSize || (availS.length > 0 ? availS[0] : undefined),
        },
      ];
    }

    if (activeCart.length === 0) {
      setOrderFormError('আপনার অর্ডার ফর্মে কোনো পণ্য পাওয়া যায়নি। লিস্ট থেকে পণ্য অর্ডার দিন।');
      return;
    }

    if (!orderCustomerName.trim()) {
      setOrderFormError('অনুগ্রহ করে স্যার, আপনার নাম লিখুন!');
      setFieldErrors({ name: true });
      setTimeout(() => {
        inputNameRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        inputNameRef.current?.focus();
      }, 50);
      return;
    }

    const cleanPhone = orderCustomerMobile.replace(/[^0-9]/g, '');
    const validBdPrefixes = ['013', '014', '015', '016', '017', '018', '019'];
    const hasValidPrefix = validBdPrefixes.some((prefix) => cleanPhone.startsWith(prefix));

    if (!cleanPhone || cleanPhone.length !== 11 || !hasValidPrefix) {
      setOrderFormError('অনুগ্রহ করে সঠিক মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
      setFieldErrors({ mobile: true });
      setTimeout(() => {
        inputMobileRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        inputMobileRef.current?.focus();
      }, 50);
      return;
    }

    const emailRegex = /^[^s@]+@[^s@]+.[^s@]{2,}$/;
    if (orderCustomerEmail.trim() && !emailRegex.test(orderCustomerEmail.trim())) {
      setOrderFormError('অনুগ্রহ করে সঠিক ফরম্যাটের ইমেইল লিখুন (যেমন: name@example.com)!');
      setFieldErrors({ email: true });
      return;
    }

    if (orderCreateAccount) {
      if (!orderCustomerEmail.trim() || !emailRegex.test(orderCustomerEmail.trim())) {
        setOrderFormError('অ্যাকাউন্ট তৈরি করার জন্য সঠিক ইমেইল অ্যাড্রেস লিখুন (যেমন: name@example.com)!');
        setFieldErrors({ email: true });
        return;
      }
      if (!orderPassword.trim() || orderPassword.trim().length < 6) {
        setOrderFormError('অ্যাকাউন্টের জন্য কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড লিখুন!');
        setFieldErrors({ password: true });
        return;
      }
    }

    if (!orderAddressDetails.trim()) {
      setOrderFormError('অনুগ্রহ করে স্যার, আপনার বিস্তারিত ঠিকানা (বাসা/রোড/গ্রাম/এলাকা) লিখুন!');
      setFieldErrors({ address: true });
      setTimeout(() => {
        inputAddressRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        inputAddressRef.current?.focus();
      }, 50);
      return;
    }

    const selectedChatGateway =
      chatEffectiveGateways.find((g) => g.id === orderPaymentProvider) ||
      chatEffectiveGateways[0];

    if (orderPaymentMethod === 'advance_delivery' || orderPaymentMethod === 'full_advance') {
      if (!selectedChatGateway) {
        setOrderFormError('বর্তমানে কোনো অনলাইন পেমেন্ট নম্বর সক্রিয় নেই — ক্যাশ অন ডেলিভারি বেছে নিন।');
        return;
      }
      const providerLabel = selectedChatGateway.name;
      if (!orderSenderMobile.trim() || orderSenderMobile.trim().length < 11) {
        setOrderFormError(`অনুগ্রহ করে স্যার, আপনার ${providerLabel} সেন্ডার মোবাইল নম্বরটি ফিলআপ করুন!`);
        setFieldErrors({ senderMobile: true });
        setTimeout(() => {
          inputSenderMobileRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          inputSenderMobileRef.current?.focus();
        }, 50);
        return;
      }

      if (!orderTrxId.trim() || orderTrxId.trim().length < 4) {
        setOrderFormError(`অনুগ্রহ করে স্যার, ${providerLabel} পেমেন্টের ট্রানজেকশন আইডি (TrxID) ফিলআপ করুন!`);
        setFieldErrors({ trxId: true });
        setTimeout(() => {
          inputTrxIdRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          inputTrxIdRef.current?.focus();
        }, 50);
        return;
      }
    }

    setOrderFormError('');
    setOrderSubmitting(true);

    try {
      const subtotal = activeCart.reduce(
        (sum, item) => sum + (Number(item.product.price) || 0) * item.quantity,
        0
      );
      const deliveryCharge = computeChatDeliveryCharge(subtotal, orderDeliveryZone);
      const totalAmount = subtotal + deliveryCharge;

      let orderId = 'KB-PENDING';

      const divisionNameBn = BANGLADESH_DIVISION_NAMES_BN[orderDivision] || orderDivision;
      const districtNameBn = BANGLADESH_DISTRICT_NAMES_BN[orderDistrict] || orderDistrict;
      const fullComputedAddress = [
        orderAddressDetails.trim(),
        orderUpazila,
        districtNameBn.split(' ')[0],
        divisionNameBn.split(' ')[0],
      ].filter(Boolean).join(', ');

      const orderItemsList = activeCart.map((item) => {
        const uPrice = Number(item.product.price) || 0;
        const variationParts = [];
        if (item.selectedColor) variationParts.push(`Color: ${item.selectedColor}`);
        if (item.selectedSize) variationParts.push(`Size: ${item.selectedSize}`);
        const varStr = variationParts.join(' | ');

        return {
          id: item.product.id || `item-${Date.now()}`,
          productId: item.product.id || `item-${Date.now()}`,
          productName: item.product.name,
          name: item.product.name,
          price: uPrice,
          quantity: item.quantity,
          image: item.selectedColorImage || item.product.featuredImage || item.product.images?.[0] || '',
          selectedColor: item.selectedColor,
          selectedSize: item.selectedSize,
          variant: varStr || undefined,
        };
      });

      const mainProductName = activeCart
        .map((i) => `${i.product.name} (x${i.quantity})`)
        .join(', ');

      const firstProd = activeCart[0]?.product;

      const normalizedChatPhone = normalizePhoneKey(cleanPhone) || cleanPhone;
      const canUseCurrentChatCustomer = Boolean(
        currentCustomer?.id &&
          !isPseudoStaffCustomerId(currentCustomer.id) &&
          normalizePhoneKey(currentCustomer.mobile || currentCustomer.phone) === normalizedChatPhone
      );

      const newOrder: Order = {
        id: 'KB-PENDING',
        customerId: canUseCurrentChatCustomer
          ? currentCustomer!.id
          : buildPhoneCustomerId(normalizedChatPhone) || `cust-phone-${normalizedChatPhone}`,
        customerName: orderCustomerName.trim(),
        customerEmail: orderCustomerEmail.trim() || currentCustomer?.email || '',
        customerMobile: normalizedChatPhone,
        deliveryName: orderCustomerName.trim(),
        deliveryMobile: cleanPhone,
        deliveryAddress: fullComputedAddress,
        fullAddress: fullComputedAddress,
        division: orderDivision,
        district: orderDistrict,
        upazila: orderUpazila,
        productName: mainProductName,
        items: orderItemsList,
        subtotal,
        deliveryFee: deliveryCharge,
        deliveryCharge,
        total: totalAmount,
        totalAmount,
        paymentMethod: orderPaymentMethod,
        paymentStatus: orderPaymentMethod === 'cod' ? 'unpaid' : 'Pending Verification',
        transactionId: orderTrxId.trim() || undefined,
        senderNumber: orderSenderMobile.trim() || undefined,
        ...(orderPaymentMethod !== 'cod' && selectedChatGateway?.accountNumber
          ? { receivingNumber: selectedChatGateway.accountNumber }
          : {}),
        ...(orderPaymentMethod !== 'cod' &&
        (lockedChatSyncedAtRef.current || payverifyState?.lastSyncedAt)
          ? { payverifySyncedAt: lockedChatSyncedAtRef.current || payverifyState?.lastSyncedAt || undefined }
          : {}),
        orderStatus: 'Pending',
        status: 'Pending',
        isV2Order: true,
        createdAt: getCalibratedNowIso(),
        isAiBotOrder: true,
        orderSource: 'chatbot',
        sourceBot: effectiveProviderKey,
        sourceBotLabel: effectiveSourceLabel,
        botId: activeEngineMeta.brainId,
        botName: activeServerBot.name || botName,
        botConversationId: serverConversationId,
        isTest: isPreviewEnvironment() ? true : undefined,
        source: `Ordered by ${effectiveSourceLabel}`,
        sourceChannel: `Ordered by ${effectiveSourceLabel}`,
        createdByStaffName: `Ordered by ${effectiveSourceLabel}`,
        notes: `Order placed via ${botName} in web chat (${activeCart.length} items). Payment: ${orderPaymentMethod}${orderTrxId ? ` (TrxID: ${orderTrxId})` : ''}. Address: ${fullComputedAddress}.`,
      } as any;

      if (onAddOrder) {
        const savedChatOrder = await onAddOrder(newOrder);
        if (savedChatOrder && savedChatOrder.id) {
          orderId = savedChatOrder.id;
          newOrder.id = savedChatOrder.id;
        }
      }

      recordBotOrderLink({
        orderId: newOrder.id,
        conversationId: serverConversationId,
        botId: activeEngineMeta.brainId,
        botName: activeServerBot.name || botName,
        sourceBot: effectiveProviderKey,
        sourceBotLabel: effectiveSourceLabel,
        totalAmount,
        customerPhone: cleanPhone,
        customerName: orderCustomerName.trim(),
        customerAddress: fullComputedAddress,
        items: activeCart.map((i) => ({
          name: i.product.name,
          quantity: i.quantity,
          price: Number(i.product.price || 0),
        })),
        isTest: isPreviewEnvironment(),
      });

      captureCustomerMemoryApi({
        phone: cleanPhone,
        customerName: orderCustomerName.trim(),
        customerAddress: fullComputedAddress,
        area: orderUpazila,
        district: orderDistrict,
        orderId: newOrder.id,
        items: activeCart.map((i) => ({
          name: i.product.name,
          quantity: i.quantity,
          price: Number(i.product.price || 0),
          selectedColor: i.selectedColor,
          selectedSize: i.selectedSize,
        })),
        totalAmount,
        lastOrderDate: getCalibratedNowIso(),
        sourceBot: effectiveProviderKey,
        isTest: isPreviewEnvironment(),
      }).catch(() => {});

      try {
        await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newOrder),
        });

        if (orderCreateAccount && orderPassword.trim().length >= 6 && orderCustomerEmail.trim()) {
          await registerCustomerViaServer({
            name: orderCustomerName.trim(),
            email: orderCustomerEmail.trim(),
            mobile: normalizedChatPhone,
            password: orderPassword.trim(),
          });

          await fetch('/api/notifications', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: `notif-cust-${Date.now()}`,
              title: 'নতুন কাস্টমার অ্যাকাউন্ট তৈরি করা হয়েছে (এআই চ্যাট)',
              message: `এআই চ্যাটবোটের মাধ্যমে নতুন গ্রাহক অ্যাকাউন্ট তৈরি করা হয়েছে: ${orderCustomerName.trim()} (ইমেইল: ${orderCustomerEmail.trim()}, মোবাইল: ${cleanPhone})`,
              createdAt: new Date().toISOString(),
              type: 'customer_registered',
              read: false,
            }),
          });
        }
      } catch {}

      const confirmMsg: ChatMessage = {
        id: `ai-ord-confirm-${Date.now()}`,
        sender: 'bot',
        text: `🎉 **ধন্যবাদ ${orderCustomerName}! আপনার অর্ডারটি সফলভাবে 'Pending' (অপেক্ষমাণ) হিসেবে গ্রহণ করা হয়েছে।**\n\nঅর্ডার আইডি: **#${orderId}**।\nঅর্ডারকৃত পণ্য: **${mainProductName}**\nঠিকানা: **${fullComputedAddress}**\nমোট বিল: **৳${totalAmount.toLocaleString()}**\n${orderCreateAccount ? `🔐 **আপনার নামে নতুন কাস্টমার অ্যাকাউন্ট তৈরি সম্পন্ন হয়েছে!** (ইমেইল: ${orderCustomerEmail.trim()})\n` : ''}আমাদের প্রতিনিধি শীঘ্রই কল দিয়ে অর্ডারটি কনফার্ম করবেন।`,
        rawTimestamp: getCalibratedNowIso(),
        seq: nextMsgSeq(),
        timestamp: formatDhakaTime(),
        status: 'read',
        orderData: {
          orderId,
          productName: mainProductName,
          productId: firstProd?.id,
          productImage: firstProd?.featuredImage || firstProd?.images?.[0] || '',
          quantity: activeCart.reduce((s, i) => s + i.quantity, 0),
          unitPrice: subtotal / Math.max(1, activeCart.reduce((s, i) => s + i.quantity, 0)),
          subtotal,
          totalAmount,
          deliveryCharge,
          customerName: orderCustomerName.trim(),
          customerMobile: cleanPhone,
          deliveryAddress: fullComputedAddress,
          deliveryZone: orderDeliveryZone,
          paymentMethod: orderPaymentMethod,
          status: 'pending',
        },
        actionLinks: undefined,
      };

      setAiMessages((prev) => sortWidgetMessages([...prev, confirmMsg]));
      setOrderCartItems([]);
      setActiveOrderProduct(null);
      setIsOrderBoxMinimized(true);
      setIsOrderModalOpen(false);
      setOrderProductName('');
      setSelectedProductId(undefined);
      setOrderProductQty(1);
      setOrderSelectedColor('');
      setOrderSelectedColorImage('');
      setOrderSelectedSize('');
      setOrderAddressDetails('');
      setOrderSenderMobile('');
      setOrderTrxId('');
      setOrderCreateAccount(false);
      setOrderPassword('');
    } catch (err: any) {
      console.error('Failed to submit AI order', err);
      let realErrMsg = err?.message || String(err || 'Order failed to save.');
      try {
        const parsed = JSON.parse(realErrMsg);
        if (parsed && typeof parsed.error === 'string') {
          realErrMsg = `${parsed.error}${parsed.path ? ` (${parsed.path})` : ''}`;
        }
      } catch {}
      setOrderFormError(realErrMsg);
    } finally {
      setOrderSubmitting(false);
    }
  };

  const isCustom = customPosition !== null;
  const isNearTop = isCustom && customPosition.y < 160;
  const isNearLeft = isCustom && customPosition.side === 'left';

  if (isChatbotOff) {
    return null;
  }

  return (
    <>
      <div
        ref={chatContainerRef}
        style={
          isCustom && activeChatModal === 'none'
            ? {
                left: customPosition.side === 'left' ? '12px' : 'auto',
                right: customPosition.side === 'right' ? (typeof window !== 'undefined' && window.innerWidth < 640 ? '14px' : '24px') : 'auto',
                top: `${customPosition.y}px`,
                bottom: 'auto',
                transition: isDragging
                  ? 'none'
                  : 'top 0.35s cubic-bezier(0.25, 1, 0.5, 1), right 0.35s cubic-bezier(0.25, 1, 0.5, 1), left 0.35s cubic-bezier(0.25, 1, 0.5, 1)',
              }
            : undefined
        }
        className={
          isCustom && activeChatModal === 'none'
            ? `fixed z-[99999] flex flex-col pointer-events-none select-none font-sans ${
                widgetShowOnMobile ? '' : 'hidden sm:flex'
              } ${isNearLeft ? 'items-start' : 'items-end'}`
            : `fixed bottom-[calc(84px+var(--kenax-sticky-bar-offset,0px))] sm:bottom-[calc(96px+var(--kenax-sticky-bar-offset,0px))] md:bottom-[calc(24px+var(--kenax-sticky-bar-offset,0px))] ${
                widgetIsLeft ? 'left-3.5 sm:left-6 md:left-6 items-start' : 'right-3.5 sm:right-6 md:right-6 items-end'
              } z-[99999] ${widgetShowOnMobile ? 'flex' : 'hidden sm:flex'} flex-col pointer-events-none select-none font-sans transition-[bottom] duration-200`
        }
      >
        {/* 1. GREETING TOOLTIP (When closed - shows for 1 second on visit/reload) */}
          {showGreetingTooltip && activeChatModal === 'none' && !isSpeedDialOpen && (
            <div
              onClick={() => {
                setShowGreetingTooltip(false);
                setActiveChatModal('ai_bot');
              }}
              className={`pointer-events-auto max-w-[250px] bg-slate-900 text-white text-xs p-3 rounded-2xl shadow-xl border border-slate-700 flex items-start gap-2.5 cursor-pointer hover:border-[#0F766E] transition-all animate-in fade-in zoom-in-95 duration-200 group ${
                isNearTop ? 'order-2 mt-3' : 'order-1 mb-3'
              }`}
            >
              <div className="w-8 h-8 rounded-xl bg-white text-slate-900 flex items-center justify-center shrink-0 border border-slate-200 overflow-hidden">
                {isXadikActive && xadikWidgetState.botLogoUrl && /^https:\/\//i.test(xadikWidgetState.botLogoUrl) ? (
                  <img
                    src={xadikWidgetState.botLogoUrl}
                    alt={botName}
                    className="w-6 h-6 rounded-lg object-cover"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                ) : (
                  <IntegrationLogo id={activeEngineMeta.logoId} name={botName} size={22} />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <p data-no-translate="true" className="font-extrabold text-white text-[11px] truncate">{botName}</p>
                  <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                </div>
                <p className="text-slate-300 text-[10px] mt-0.5 leading-snug">
                  পণ্য সম্পর্কে জানতে, সরাসরি অর্ডার দিতে বা এজেন্টের সাথে কথা বলতে ক্লিক করুন!
                </p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowGreetingTooltip(false);
                }}
                className="text-slate-400 hover:text-white p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

        {/* 2. THE MAIN COMPACT AI CHATBOT MODAL (FULL PAGE ON MOBILE) */}
          {activeChatModal === 'ai_bot' && (
            <div
              className="pointer-events-auto fixed inset-0 z-[100] w-full h-[100dvh] md:static md:w-[430px] md:h-[620px] md:max-h-[640px] md:mb-2 bg-white dark:bg-slate-950 md:rounded-3xl shadow-2xl md:border md:border-slate-200 dark:md:border-slate-800 flex flex-col overflow-hidden ring-1 ring-black/5 dark:ring-white/10 animate-in fade-in zoom-in-95 duration-200"
            >
              {/* Header */}
              <div className="px-3.5 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white flex items-center justify-between shrink-0 shadow-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  {/* On Mobile: Prominent Back button */}
                  <button
                    type="button"
                    onClick={() => setActiveChatModal('none')}
                    className="md:hidden flex items-center justify-center w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 text-slate-800 dark:text-slate-200 font-bold transition-all cursor-pointer shrink-0"
                    aria-label="Back"
                    title="ফিরে যান"
                  >
                    <ArrowLeft className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                  </button>

                  {/* Brand Avatar: Active Engine logo or store logo */}
                  <div className="relative shrink-0 flex items-center">
                    {isXadikActive ? (
                      xadikWidgetState.botLogoUrl && /^https:\/\//i.test(xadikWidgetState.botLogoUrl) ? (
                        <img
                          src={xadikWidgetState.botLogoUrl}
                          alt={resolvedXadikBotName}
                          className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      ) : (
                        <IntegrationLogo id="xadik_ai" name={resolvedXadikBotName} size={32} />
                      )
                    ) : siteSettings?.customLogo && activeEngineMeta.key === 'kenax' ? (
                      <KenaXLogo size="xs" customLogoUrl={siteSettings?.customLogo} customDarkLogoUrl={siteSettings?.customDarkLogo} siteName={siteSettings?.siteName || 'KenaX BD'} />
                    ) : (
                      <IntegrationLogo id={activeEngineMeta.logoId} name={activeEngineMeta.label} size={32} />
                    )}
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white dark:border-slate-900 absolute -bottom-0.5 -right-0.5" />
                  </div>

                  <div className="min-w-0 flex flex-col justify-center">
                    <h3 data-no-translate="true" className="font-extrabold text-sm text-slate-900 dark:text-white truncate leading-tight">
                      {widgetHeaderTitle}
                    </h3>
                    <div
                      className="text-[11px] font-semibold truncate leading-tight mt-0.5 flex items-center gap-1"
                      style={{ color: isXadikActive ? '#0F766E' : widgetBubbleColor }}
                    >
                      <IntegrationLogo id={activeEngineMeta.logoId} name={activeEngineMeta.label} size={12} />
                      <span data-no-translate="true">
                        {isHumanTakeoverActive
                          ? selectedLanguage === 'en'
                            ? 'Human Active • Live Support'
                            : 'মানুষ যুক্ত আছেন • লাইভ সাপোর্ট'
                          : isXadikActive
                            ? selectedLanguage === 'en'
                              ? `${resolvedXadikBotName} • Online Support`
                              : `${resolvedXadikBotName} • অনলাইন সাপোর্ট`
                            : widgetHeaderSubtitle ||
                              (selectedLanguage === 'en'
                                ? `${effectiveSourceLabel} • Online`
                                : `${effectiveSourceLabel} • ২৪/৭ সাপোর্ট`)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {/* Customer Support Channels Dropdown (Call Icon with Border Lighting) */}
                  <div className="relative group/callbtn" ref={supportMenuRef}>
                    {/* Glowing Border Lighting Aura */}
                    <span className="absolute -inset-[2px] rounded-xl bg-gradient-to-r from-cyan-400 via-sky-500 to-blue-600 opacity-70 blur-[3px] animate-pulse pointer-events-none" />

                    <button
                      type="button"
                      onClick={() => setIsSupportMenuOpen((prev) => !prev)}
                      className="relative z-10 p-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-sky-50 dark:hover:bg-slate-800 active:scale-95 text-sky-600 dark:text-sky-300 transition-all flex items-center justify-center cursor-pointer border-2 border-sky-400 dark:border-sky-400 ring-2 ring-sky-400/20 shadow-[0_0_12px_rgba(14,165,233,0.45)]"
                      title="সরাসরি কল বা কাস্টমার সাপোর্ট"
                      aria-label="Call Customer Support"
                    >
                      <PhoneCall className="w-4 h-4 shrink-0 text-sky-500 dark:text-sky-300" />
                    </button>

                    {/* Compact Dropdown Popover */}
                    {isSupportMenuOpen && (
                      <div className="absolute right-0 mt-2 w-52 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border-2 border-sky-400/40 dark:border-sky-500/40 p-1.5 z-50 animate-in fade-in zoom-in-95 duration-150 space-y-0.5 ring-4 ring-sky-500/10">
                        {/* 1. Super Admin */}
                        <a
                          href={`https://wa.me/88${superAdminNumber.replace(/[^0-9]/g, '').replace(/^88/, '')}?text=${encodeURIComponent('হ্যালো সুপার অ্যাডমিন, KenaX BD সংক্রান্ত সহায়তার জন্য নক দিচ্ছি।')}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => setIsSupportMenuOpen(false)}
                          className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-purple-50 dark:hover:bg-purple-950/50 text-slate-800 dark:text-slate-200 hover:text-purple-950 dark:hover:text-purple-300 transition-all group cursor-pointer border border-transparent hover:border-purple-200 dark:hover:border-purple-800"
                        >
                          <div className="w-7 h-7 rounded-xl bg-purple-700 text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                            <SiWhatsapp className="w-4 h-4" />
                          </div>
                          <p className="text-xs font-black text-slate-900 dark:text-white leading-none">সুপার অ্যাডমিন</p>
                        </a>

                        {/* 2. Customer Care */}
                        <a
                          href={`https://wa.me/88${officialAgentNumber.replace(/[^0-9]/g, '').replace(/^88/, '')}?text=${encodeURIComponent('হ্যালো, KenaX BD পণ্য ও হেল্প সংক্রান্ত সহায়তার প্রয়োজন।')}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => setIsSupportMenuOpen(false)}
                          className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-slate-800 dark:text-slate-200 hover:text-emerald-950 dark:hover:text-emerald-300 transition-all group cursor-pointer border border-transparent hover:border-emerald-200 dark:hover:border-emerald-800"
                        >
                          <div className="w-7 h-7 rounded-xl bg-[#25D366] text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                            <SiWhatsapp className="w-4 h-4" />
                          </div>
                          <p className="text-xs font-black text-slate-900 dark:text-white leading-none">কাস্টমার কেয়ার</p>
                        </a>

                        {/* 3. Telegram */}
                        <a
                          href={telegramBotUsername.startsWith('http') ? telegramBotUsername : `https://t.me/${telegramBotUsername.replace('@', '')}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => setIsSupportMenuOpen(false)}
                          className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-sky-50 dark:hover:bg-sky-950/50 text-slate-800 dark:text-slate-200 hover:text-sky-950 dark:hover:text-sky-300 transition-all group cursor-pointer border border-transparent hover:border-sky-200 dark:hover:border-sky-800"
                        >
                          <div className="w-7 h-7 rounded-xl bg-[#24A1DE] text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                            <SiTelegram className="w-4 h-4" />
                          </div>
                          <p className="text-xs font-black text-slate-900 dark:text-white leading-none">Telegram</p>
                        </a>

                        {/* 4. Messenger */}
                        <a
                          href={messengerUrl.startsWith('http') ? messengerUrl : `https://m.me/${messengerUrl}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => setIsSupportMenuOpen(false)}
                          className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-blue-50 dark:hover:bg-blue-950/50 text-slate-800 dark:text-slate-200 hover:text-blue-950 dark:hover:text-blue-300 transition-all group cursor-pointer border border-transparent hover:border-blue-200 dark:hover:border-blue-800"
                        >
                          <div className="w-7 h-7 rounded-xl bg-[#0084FF] text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                            <SiMessenger className="w-4 h-4" />
                          </div>
                          <p className="text-xs font-black text-slate-900 dark:text-white leading-none">মেসেঞ্জার</p>
                        </a>
                      </div>
                    )}
                  </div>

                  {/* Close button (Desktop only - mobile uses the Back button on the left) */}
                  <button
                    type="button"
                    onClick={() => setActiveChatModal('none')}
                    className="hidden md:flex p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white transition-colors cursor-pointer items-center justify-center"
                    aria-label="Close"
                    title="বন্ধ করুন"
                  >
                    <X className="w-4.5 h-4.5" />
                  </button>
                </div>
              </div>

              {/* Chat Messages Body */}
              <div
                ref={aiScrollRef}
                data-no-translate="true"
                data-chat-content="true"
                className="flex-1 p-3 overflow-y-auto space-y-3 bg-[#F8FAFC] dark:bg-slate-950 flex flex-col"
              >
                {/* Animated Brand Logo Header */}
                <div className="flex flex-col items-center justify-center pt-2 pb-1">
                  <div
                    className="relative p-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-xs flex items-center justify-center group transition-transform duration-300 hover:scale-105"
                  >
                    <div className="absolute -inset-1 rounded-2xl bg-gradient-to-r from-emerald-500/20 via-sky-500/20 to-teal-500/20 blur-xs -z-10 animate-pulse" />
                    <KenaXLogo size="md" customLogoUrl={siteSettings?.customLogo} customDarkLogoUrl={siteSettings?.customDarkLogo} siteName="KenaX BD" />
                  </div>
                </div>

                {aiMessages.map((msg, mIdx) => {
                  if (msg.id === 'ai-welcome-lang') {
                    return null;
                  }
                  const isLatestBotMsg = msg.sender === 'bot' && mIdx === aiMessages.length - 1;

                  return (
                    <div
                      key={msg.id}
                      ref={isLatestBotMsg ? latestBotMsgRef : undefined}
                      className={`flex flex-col scroll-mt-3 ${msg.sender === 'customer' ? 'items-end' : 'items-start'}`}
                    >
                    {msg.sender === 'support' && (
                      <span
                        data-no-translate="true"
                        className="text-[10px] font-semibold text-sky-700 dark:text-sky-400 mb-1 px-1"
                      >
                        {(msg as any).staffName || String(msg.sourceBotLabel || '').replace(/^(Human|মানুষ)\s*·\s*/,'').replace(/^(Human|মানুষ)$/,'সাপোর্ট টিম')}
                      </span>
                    )}
                    <div
                      className={`max-w-[90%] p-3 rounded-2xl text-xs leading-relaxed ${
                        msg.sender === 'customer'
                          ? 'bg-emerald-600 text-white rounded-tr-none shadow-sm'
                          : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-800 shadow-sm rounded-tl-none'
                      }`}
                    >
                      {msg.sender === 'customer' ? (
                        <p data-no-translate="true" data-message-text="true" className="whitespace-pre-line text-xs font-medium">{msg.text}</p>
                      ) : (
                        <div data-no-translate="true" data-message-text="true">
                          {renderFormattedMessage(msg.text)}
                        </div>
                      )}

                      {/* 1. SUGGESTED PRODUCT CARDS (STYLISH, MODERN & COMPACT) */}
                      {msg.suggestedProducts && msg.suggestedProducts.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2">
                          <div className="flex items-center justify-between">
                            <p className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>{msg.productSectionTitle || (selectedLanguage === 'en' ? 'Featured Products:' : 'পণ্যসমূহ:')}</span>
                            </p>
                            <span className="text-[9px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/80 px-2 py-0.5 rounded-full border border-emerald-200/60 dark:border-emerald-800 font-semibold">
                              {msg.suggestedProducts.length} টি পণ্য
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-2.5">
                            {msg.suggestedProducts.map((prod: any, idx: number) => {
                              const pImg = prod.featuredImage || prod.image || (Array.isArray(prod.images) ? prod.images[0] : '');
                              const pPrice = Number(prod.price) || 0;
                              const pOldPrice = Number(prod.originalPrice) || pPrice;
                              const pName = prod.name || prod.title;

                              return (
                                <div
                                  key={prod.id || idx}
                                  className="p-3 rounded-2xl bg-white dark:bg-slate-900/90 hover:bg-emerald-50/30 dark:hover:bg-slate-850 border border-slate-200 dark:border-slate-800 shadow-xs hover:border-emerald-300 dark:hover:border-emerald-500/50 transition-all flex flex-col gap-2.5 group"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    {pImg ? (
                                      <img
                                        src={pImg}
                                        alt={pName}
                                        className="w-16 h-16 rounded-xl object-cover bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0 shadow-xs"
                                      />
                                    ) : (
                                      <div className="w-16 h-16 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0 p-1 shadow-xs">
                                        <KenaXLogo size="xs" theme="dark" customLogoUrl={siteSettings?.customLogo} siteName="KenaX BD" />
                                      </div>
                                    )}

                                    <div className="min-w-0 flex-1 space-y-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        {prod.category && (
                                          <span className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[9px] font-semibold px-1.5 py-0.5 rounded border border-slate-200/80 dark:border-slate-700">
                                            {prod.category}
                                          </span>
                                        )}
                                        <span className="bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 text-[9px] font-bold px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 flex items-center gap-0.5">
                                          <CheckCircle2 className="w-2.5 h-2.5" /> স্টকে আছে
                                        </span>
                                      </div>

                                      <p className="font-bold text-slate-900 dark:text-white text-xs leading-snug line-clamp-2">
                                        {pName}
                                      </p>

                                      {/* Variations tags preview */}
                                      {(() => {
                                        const pCols = getProductColors(prod);
                                        const pSzs = getProductSizes(prod);
                                        if (pCols.length === 0 && pSzs.length === 0) return null;
                                        return (
                                          <div className="flex flex-wrap gap-1 py-0.5">
                                            {pCols.length > 0 && (
                                              <span className="text-[9px] bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800/60 px-1.5 py-0.5 rounded font-medium">
                                                🎨 কালার: {pCols.map(c => c.name).join(', ')}
                                              </span>
                                            )}
                                            {pSzs.length > 0 && (
                                              <span className="text-[9px] bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 px-1.5 py-0.5 rounded font-medium">
                                                📏 সাইজ: {pSzs.join(', ')}
                                              </span>
                                            )}
                                          </div>
                                        );
                                      })()}

                                      {/* Clear Price Breakdown */}
                                      <div className="flex flex-col gap-0.5 text-xs bg-emerald-50/70 dark:bg-emerald-950/40 p-2 rounded-xl border border-emerald-100 dark:border-emerald-900/60">
                                        <div className="flex items-center justify-between">
                                          <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400">প্রোডাক্টের মূল্য:</span>
                                          <span className="font-black text-emerald-800 dark:text-emerald-300 text-xs">৳{pPrice.toLocaleString()}</span>
                                        </div>
                                        {pOldPrice > pPrice && (
                                          <div className="flex items-center justify-between text-[10px] pt-0.5 border-t border-emerald-200/50 dark:border-emerald-800/50">
                                            <span className="text-slate-500 dark:text-slate-400">পূর্বের মূল্য: <span className="line-through text-slate-400 dark:text-slate-500">৳{pOldPrice.toLocaleString()}</span></span>
                                            <span className="text-emerald-800 dark:text-emerald-300 font-bold bg-white/90 dark:bg-slate-800 px-1 py-0.2 rounded border border-emerald-200 dark:border-emerald-700">
                                              ৳{(pOldPrice - pPrice).toLocaleString()} ছাড়
                                            </span>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  {/* Single Product Inquiry Description View */}
                                  {msg.suggestedProducts.length === 1 && prod.description && (
                                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/90 dark:border-slate-800 text-slate-700 dark:text-slate-300 text-xs">
                                      <p className="font-extrabold text-[11px] text-slate-900 dark:text-white mb-1 flex items-center gap-1">
                                        <Info className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                                        <span>পণ্যের বিবরণ ও বিস্তারিত:</span>
                                      </p>
                                      <div className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line max-h-48 overflow-y-auto">
                                        {prod.description}
                                      </div>
                                    </div>
                                  )}

                                  {/* DYNAMIC SEQUENTIAL ACTION BUTTONS */}
                                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                    {(() => {
                                      const pId = String(prod.id || pName);
                                      const stage = productButtonStages[pId] || (inquiredProductIds.includes(pId) ? 'reviews' : 'details');

                                      if (stage === 'page') {
                                        return (
                                          <button
                                            type="button"
                                            onClick={() => handleGoToProductPage(prod)}
                                            className="w-full py-2 px-2 rounded-xl bg-purple-50 dark:bg-purple-950/60 hover:bg-purple-100 dark:hover:bg-purple-900/60 active:scale-98 text-purple-900 dark:text-purple-200 border border-purple-300 dark:border-purple-700/80 font-bold text-[11px] flex items-center justify-center gap-1 transition-all cursor-pointer"
                                            title="প্রোডাক্ট পেজে যান"
                                          >
                                            <ExternalLink className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                                            <span className="truncate">প্রোডাক্ট পেজে যান</span>
                                          </button>
                                        );
                                      }

                                      if (stage === 'reviews') {
                                        return (
                                          <button
                                            type="button"
                                            onClick={() => handleViewReviews(prod)}
                                            className="w-full py-2 px-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 active:scale-98 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700/80 font-bold text-[11px] flex items-center justify-center gap-1 transition-all cursor-pointer"
                                            title="রিভিউ দেখতে চাই"
                                          >
                                            <Star className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 fill-amber-500 shrink-0" />
                                            <span className="truncate">রিভিউ দেখতে চাই</span>
                                          </button>
                                        );
                                      }

                                      return (
                                        <button
                                          type="button"
                                          onClick={() => handleInquireProduct(prod)}
                                          className="w-full py-2 px-2 rounded-xl bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 active:scale-98 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800 font-bold text-[11px] flex items-center justify-center gap-1 transition-all cursor-pointer"
                                          title="প্রোডাক্ট সম্পর্কে জানতে চাই"
                                        >
                                          <Info className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                                          <span className="truncate">প্রোডাক্ট সম্পর্কে জানুন</span>
                                        </button>
                                      );
                                    })()}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const isCurrentlySelected =
                                          activeOrderProduct?.id === prod.id ||
                                          orderCartItems.some((i) => i.product.id === prod.id);
                                        if (isCurrentlySelected && !isOrderBoxMinimized) {
                                          handleHideOrderForm();
                                        } else {
                                          handleSelectProductForOrder(prod);
                                        }
                                      }}
                                      className="w-full py-2 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-98 text-white font-bold text-[11px] flex items-center justify-center gap-1 transition-all shadow-xs cursor-pointer"
                                      title="অর্ডার দিন"
                                    >
                                      <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                                      <span className="truncate">
                                        {orderCartItems.some((i) => i.product.id === prod.id) && !isOrderBoxMinimized
                                          ? 'অর্ডার ফর্ম হাইড করুন'
                                          : 'অর্ডার দিন'}
                                      </span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* 2. IN-CHAT ORDER CONFIRMATION CARD (STATUS: PENDING) */}
                      {msg.orderData && (
                        <div className="mt-3 p-3.5 rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-50/70 dark:from-emerald-950/40 dark:to-slate-900 border border-emerald-300 dark:border-emerald-700/60 text-slate-800 dark:text-slate-100 space-y-2.5 shadow-sm">
                          <div className="flex items-center justify-between border-b border-emerald-200/80 dark:border-emerald-800/60 pb-2">
                            <div className="flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                              <ClickableOrderId orderId={msg.orderData.orderId} className="text-emerald-950 dark:text-emerald-200 bg-white/80 dark:bg-slate-900 border-emerald-300 dark:border-emerald-700" />
                            </div>
                            <span className="bg-amber-100 dark:bg-amber-950/80 text-amber-900 dark:text-amber-200 font-black text-[10px] px-2.5 py-0.5 rounded-full border border-amber-300 dark:border-amber-700/60 flex items-center gap-1">
                              <Clock className="w-3 h-3 text-amber-700 dark:text-amber-400" />
                              <span>{selectedLanguage === 'en' ? 'Pending' : 'অপেক্ষমাণ'}</span>
                            </span>
                          </div>

                          <div className="flex items-start gap-2.5 bg-white/80 dark:bg-slate-900/90 p-2 rounded-xl border border-emerald-100 dark:border-emerald-800/60">
                            {msg.orderData.productImage ? (
                              <img
                                src={msg.orderData.productImage}
                                alt={msg.orderData.productName}
                                className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 flex items-center justify-center font-bold text-xs shrink-0">
                                KB
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="font-extrabold text-slate-900 dark:text-white text-xs line-clamp-1">
                                {msg.orderData.productName}
                              </p>
                              {(msg.orderData.selectedColor || msg.orderData.selectedSize || msg.orderData.variant) && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                  {msg.orderData.selectedColor && (
                                    <span className="text-[10px] font-bold text-purple-700 dark:text-purple-300 bg-purple-100/80 dark:bg-purple-950/80 px-1.5 py-0.5 rounded border border-purple-200 dark:border-purple-800/60">
                                      কালার: {msg.orderData.selectedColor}
                                    </span>
                                  )}
                                  {msg.orderData.selectedSize && (
                                    <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-950/80 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800/60">
                                      সাইজ: {msg.orderData.selectedSize}
                                    </span>
                                  )}
                                </div>
                              )}
                              <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium mt-0.5">
                                পরিমাণ: {msg.orderData.quantity} টি | একক মূল্য: ৳{msg.orderData.unitPrice}
                              </p>
                            </div>
                          </div>

                          <div className="text-xs space-y-1.5 bg-emerald-100/50 dark:bg-slate-950/80 p-2.5 rounded-xl border border-emerald-200/60 dark:border-emerald-800/60">
                            <div className="flex items-center justify-between text-slate-700 dark:text-slate-300 text-[11px]">
                              <span>পণ্যের মোট মূল্য:</span>
                              <span className="font-bold text-slate-900 dark:text-white">৳{msg.orderData.subtotal}</span>
                            </div>
                            <div className="flex items-center justify-between text-slate-700 dark:text-slate-300 text-[11px]">
                              <span>ডেলিভারি চার্জ:</span>
                              <span className="font-bold text-slate-900 dark:text-white">
                                {msg.orderData.deliveryCharge === 0 ? 'ফ্রি ডেলিভারি' : `৳${msg.orderData.deliveryCharge}`}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-slate-900 dark:text-white text-xs font-black pt-1 border-t border-emerald-200 dark:border-emerald-800/60">
                              <span>সর্বমোট প্রদেয় টাকা:</span>
                              <span className="text-emerald-800 dark:text-emerald-400 text-sm font-black">৳{msg.orderData.totalAmount}</span>
                            </div>
                          </div>

                          <div className="text-[11px] space-y-1 text-slate-700 dark:text-slate-300 bg-white/70 dark:bg-slate-900/90 p-2 rounded-xl border border-slate-200 dark:border-slate-800">
                            <p className="font-semibold text-slate-900 dark:text-white">
                              👤 গ্রাহক: <span className="font-normal text-slate-700 dark:text-slate-300">{msg.orderData.customerName}</span> ({msg.orderData.customerMobile})
                            </p>
                            <p className="font-semibold text-slate-900 dark:text-white truncate">
                              📍 ঠিকানা: <span className="font-normal text-slate-700 dark:text-slate-300">{msg.orderData.deliveryAddress}</span>
                            </p>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              💳 পেমেন্ট: <span className="font-normal text-slate-700 dark:text-slate-300">{msg.orderData.paymentMethod === 'cod' ? (selectedLanguage === 'en' ? 'Cash on Delivery' : 'ক্যাশ অন ডেলিভারি') : msg.orderData.paymentMethod === 'advance_delivery' ? (selectedLanguage === 'en' ? 'Advance Delivery Charge' : 'ডেলিভারি চার্জ অগ্রিম') : (selectedLanguage === 'en' ? 'Full Advance Payment' : 'সম্পূর্ণ মূল্য অগ্রিম')}</span>
                            </p>
                          </div>
                        </div>
                      )}

                      {/* INTERACTIVE ORDER TRACKING INPUTS BOX */}
                      {msg.isTrackForm && (
                        <div className="mt-3 p-3.5 rounded-2xl bg-gradient-to-br from-amber-50 to-orange-50/70 dark:from-amber-950/40 dark:to-slate-900 border border-amber-300 dark:border-amber-700/60 text-slate-800 dark:text-slate-100 space-y-3 shadow-sm">
                          <div className="flex items-center gap-2 border-b border-amber-200/80 dark:border-amber-800/60 pb-2">
                            <div className="w-7 h-7 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center font-bold shadow-xs shrink-0">
                              <Search className="w-4 h-4" />
                            </div>
                            <div>
                              <h5 className="text-xs font-black text-slate-900 dark:text-white">অর্ডার স্ট্যাটাস ট্র্যাকিং</h5>
                              <p className="text-[10px] text-slate-600 dark:text-slate-400 font-medium">আপনার অর্ডারের সঠিক বর্তমান অবস্থা দেখতে তথ্য দিন</p>
                            </div>
                          </div>

                          <div className="space-y-2.5">
                            <div>
                              <label className="text-[11px] font-extrabold text-slate-800 dark:text-slate-200 block mb-1">
                                আপনার অর্ডার আইডি লিখুন <span className="text-rose-500">*</span>
                              </label>
                              <input
                                type="text"
                                value={trackFormOrderId}
                                onChange={(e) => {
                                  setTrackFormOrderId(e.target.value);
                                  if (trackErrorMsg) setTrackErrorMsg('');
                                }}
                                placeholder="আপনার অর্ডার আইডি লিখুন"
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-mono font-extrabold focus:ring-2 focus:ring-amber-500 focus:outline-none bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 shadow-xs"
                              />
                            </div>

                            <div>
                              <label className="text-[11px] font-extrabold text-slate-800 dark:text-slate-200 block mb-1">
                                আপনার নাম্বার লিখুন <span className="text-rose-500">*</span>
                              </label>
                              <input
                                type="text"
                                value={trackFormPhone}
                                onChange={(e) => {
                                  setTrackFormPhone(e.target.value);
                                  if (trackErrorMsg) setTrackErrorMsg('');
                                }}
                                placeholder="আপনার নাম্বার লিখুন"
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-mono font-extrabold focus:ring-2 focus:ring-amber-500 focus:outline-none bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 shadow-xs"
                              />
                            </div>

                            {trackErrorMsg && (
                              <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 p-2 rounded-lg border border-rose-200 dark:border-rose-800 leading-snug">
                                ⚠️ {trackErrorMsg}
                              </p>
                            )}

                            <button
                              type="button"
                              onClick={() => handleExecuteTrackOrder(trackFormOrderId, trackFormPhone)}
                              disabled={isTrackingLoading}
                              className="w-full py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-98 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                            >
                              {isTrackingLoading ? (
                                <span className="flex items-center gap-1.5">
                                  <span className="w-3.5 h-3.5 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                                  <span>অর্ডার স্ট্যাটাস খুঁজা হচ্ছে...</span>
                                </span>
                              ) : (
                                <>
                                  <Search className="w-3.5 h-3.5 shrink-0" />
                                  <span>অর্ডার স্ট্যাটাস ট্র্যাক করুন 🔍</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* TRACKED ORDER DETAILS & STATUS DISPLAY CARD */}
                      {msg.trackedOrder && (
                        <div className="mt-3 p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/60 text-slate-800 dark:text-slate-100 space-y-3 shadow-md">
                          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                            <div className="flex items-center gap-1.5">
                              <Truck className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                              <span className="font-extrabold text-xs text-slate-900 dark:text-white font-mono">
                                #{msg.trackedOrder.id}
                              </span>
                            </div>
                            {(() => {
                              const st = getStatusBanglaDetails(msg.trackedOrder.status);
                              return (
                                <span className={`font-black text-[10px] px-2.5 py-0.5 rounded-full border ${st.color} flex items-center gap-1`}>
                                  <span>{st.badge}</span>
                                </span>
                              );
                            })()}
                          </div>

                          {/* 5-Step Visual Mini Milestone Flow */}
                          {(() => {
                            const rawSt = String(msg.trackedOrder.status || 'pending').toLowerCase();
                            const miniSteps = [
                              { key: 'pending', label: 'গ্রহণ' },
                              { key: 'confirmed', label: 'নিশ্চিত' },
                              { key: 'processing', label: 'প্যাকিং' },
                              { key: 'shipped', label: 'শিপড' },
                              { key: 'delivered', label: 'ডেলিভারি' },
                            ];
                            let currentIdx = 0;
                            if (rawSt.includes('deliver') || rawSt.includes('complete')) currentIdx = 4;
                            else if (rawSt.includes('ship') || rawSt.includes('transit')) currentIdx = 3;
                            else if (rawSt.includes('process') || rawSt.includes('pack')) currentIdx = 2;
                            else if (rawSt.includes('confirm') || rawSt.includes('approve')) currentIdx = 1;
                            else currentIdx = 0;

                            return (
                              <div className="py-1 px-0.5 border-b border-slate-100 dark:border-slate-800">
                                <div className="relative flex items-center justify-between">
                                  {/* Background Track Line */}
                                  <div className="absolute left-2 right-2 top-3 h-1 bg-slate-200 dark:bg-slate-800 z-0">
                                    <div
                                      className="h-full bg-gradient-to-r from-amber-500 to-emerald-500 rounded-full transition-all duration-300"
                                      style={{ width: `${(currentIdx / (miniSteps.length - 1)) * 100}%` }}
                                    />
                                  </div>

                                  {miniSteps.map((mStep, mIdx) => {
                                    const isDone = mIdx <= currentIdx;
                                    const isCurrent = mIdx === currentIdx;
                                    return (
                                      <div key={mStep.key} className="relative z-10 flex flex-col items-center">
                                        <div
                                          className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black transition-all ${
                                            isCurrent
                                              ? 'bg-emerald-600 text-white ring-2 ring-emerald-200 dark:ring-emerald-900 scale-110 shadow-xs'
                                              : isDone
                                              ? 'bg-emerald-500 text-white'
                                              : 'bg-white dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-700 text-slate-400'
                                          }`}
                                        >
                                          {isDone && !isCurrent ? (
                                            <Check className="w-3.5 h-3.5" />
                                          ) : (
                                            <span>{mIdx + 1}</span>
                                          )}
                                        </div>
                                        <span
                                          className={`text-[9px] mt-1 font-bold ${
                                            isCurrent
                                              ? 'text-emerald-700 dark:text-emerald-400 font-black'
                                              : isDone
                                              ? 'text-slate-800 dark:text-slate-200'
                                              : 'text-slate-400'
                                          }`}
                                        >
                                          {mStep.label}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })()}

                          {/* Order Items List */}
                          <div className="space-y-2">
                            <p className="text-[11px] font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                              <ShoppingBag className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>অর্ডারকৃত পণ্যসমূহ:</span>
                            </p>
                            {(Array.isArray(msg.trackedOrder.items) && msg.trackedOrder.items.length > 0
                              ? msg.trackedOrder.items
                              : [{
                                  name: msg.trackedOrder.productName || 'অর্ডারকৃত পণ্য',
                                  quantity: 1,
                                  price: msg.trackedOrder.totalAmount || msg.trackedOrder.total,
                                  image: msg.trackedOrder.productImage || ''
                                }]
                            ).map((item: any, iIdx: number) => {
                              const iImg = item.image || item.featuredImage || (Array.isArray(item.images) ? item.images[0] : '');
                              return (
                                <div key={iIdx} className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                                  {iImg ? (
                                    <img src={iImg} alt={item.name} className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0" />
                                  ) : (
                                    <div className="w-12 h-12 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 flex items-center justify-center font-bold text-xs shrink-0">
                                      KB
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <p className="font-extrabold text-slate-900 dark:text-white text-xs truncate">{item.name || item.productName}</p>
                                    <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium">
                                      পরিমাণ: {item.quantity || 1} টি | মূল্য: ৳{Number(item.price || 0).toLocaleString()}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Amount & Status Summary */}
                          <div className="text-xs space-y-1.5 bg-amber-50/60 dark:bg-amber-950/40 p-2.5 rounded-xl border border-amber-200/80 dark:border-amber-800/60">
                            <div className="flex items-center justify-between text-slate-700 dark:text-slate-300 text-[11px]">
                              <span>সর্বমোট মূল্য:</span>
                              <span className="font-extrabold text-slate-900 dark:text-white">৳{Number(msg.trackedOrder.totalAmount || msg.trackedOrder.total || 0).toLocaleString()}</span>
                            </div>
                            {msg.trackedOrder.deliveryFee !== undefined && (
                              <div className="flex items-center justify-between text-slate-700 dark:text-slate-300 text-[11px]">
                                <span>ডেলিভারি চার্জ:</span>
                                <span className="font-bold text-slate-900 dark:text-white">৳{Number(msg.trackedOrder.deliveryFee || msg.trackedOrder.deliveryCharge || 0).toLocaleString()}</span>
                              </div>
                            )}
                            <div className="flex items-center justify-between text-slate-900 dark:text-white text-xs font-black pt-1 border-t border-amber-200/60 dark:border-amber-800/60">
                              <span>ক্যাশ অন ডেলিভারিতে প্রদেয়:</span>
                              <span className="text-emerald-700 dark:text-emerald-400 text-sm font-black">
                                ৳{Number((msg.trackedOrder.dueAmount ?? (msg.trackedOrder.totalAmount || msg.trackedOrder.total || 0))).toLocaleString()}
                              </span>
                            </div>
                          </div>

                          {/* Delivery address & info */}
                          <div className="text-[11px] space-y-1 text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-2 rounded-xl border border-slate-200 dark:border-slate-800">
                            <p className="font-semibold text-slate-900 dark:text-white">
                              👤 গ্রাহক: <span className="font-normal text-slate-700 dark:text-slate-300">{msg.trackedOrder.customerName || msg.trackedOrder.deliveryName || 'সম্মানিত গ্রাহক'}</span> ({msg.trackedOrder.customerMobile || msg.trackedOrder.deliveryMobile})
                            </p>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              📍 ঠিকানা: <span className="font-normal text-slate-700 dark:text-slate-300">{msg.trackedOrder.deliveryAddress || msg.trackedOrder.fullAddress || 'N/A'}</span>
                            </p>
                          </div>
                        </div>
                      )}

                      {/* 3. DYNAMIC QUICK REPLIES BUTTONS (deduplicated against sticky footer bar) */}
                      {msg.quickReplies && msg.quickReplies.length > 0 && (() => {
                        const footerCovered = msg.id.startsWith('welcome-')
                          ? ['অর্ডার করতে চাই', 'ডেলিভারি চার্জ কত?', 'অর্ডার ট্র্যাক করুন']
                          : [];
                        const seen = new Set<string>();
                        const uniqueReplies = msg.quickReplies.filter((qr) => {
                          const key = (qr.text || qr.label || '').trim().toLowerCase();
                          const lbl = (qr.label || '').replace(/^\S+\s+/, '').trim();
                          if (!key || seen.has(key)) return false;
                          if (footerCovered.some((f) => lbl === f || qr.label.includes(f))) return false;
                          seen.add(key);
                          return true;
                        });
                        if (uniqueReplies.length === 0) return null;
                        return (
                          <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-1.5">
                            {uniqueReplies.map((qr, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => handleSendAiMessage(qr.text)}
                                className="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 text-slate-800 dark:text-slate-200 hover:text-emerald-900 dark:hover:text-emerald-300 text-[10px] font-bold border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                              >
                                {qr.label}
                              </button>
                            ))}
                          </div>
                        );
                      })()}

                      {/* 4. ACTION LINKS BUTTONS (হোয়াটসঅ্যাপ এজেন্ট, সুপার অ্যাডমিন, টেলিগ্রাম, মেসেঞ্জার) */}
                      {msg.actionLinks && msg.actionLinks.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                          <div className={`grid ${msg.actionLinks.length >= 2 ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                            {msg.actionLinks.map((link, idx) => (
                              <a
                                key={idx}
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`px-3 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all shadow-sm active:scale-98 cursor-pointer ${
                                  link.type === 'agent'
                                    ? 'bg-[#25D366] hover:bg-[#20bd5a] text-white shadow-[#25D366]/20'
                                    : link.type === 'super-admin'
                                    ? 'bg-purple-700 hover:bg-purple-800 text-white shadow-purple-700/20'
                                    : link.type === 'telegram'
                                    ? 'bg-[#24A1DE] hover:bg-[#1f8fc5] text-white shadow-[#24A1DE]/20'
                                    : 'bg-[#0084FF] hover:bg-[#0070da] text-white shadow-[#0084FF]/20'
                                }`}
                              >
                                {link.type === 'agent' || link.type === 'super-admin' ? (
                                  <SiWhatsapp className="w-4 h-4 shrink-0" />
                                ) : link.type === 'telegram' ? (
                                  <SiTelegram className="w-4 h-4 shrink-0" />
                                ) : (
                                  <SiMessenger className="w-4 h-4 shrink-0" />
                                )}
                                <span>{link.label}</span>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                    <div className={`flex items-center gap-1.5 mt-0.5 px-1 ${msg.sender === 'customer' ? 'justify-end' : 'justify-start'}`}>
                      {msg.sender === 'support' && (
                        <span
                          data-testid={`widget-msg-source-${msg.id}`}
                          className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700"
                        >
                          {(msg as any).staffName || String(msg.sourceBotLabel || '').replace(/^(Human|মানুষ)\s*·\s*/,'').replace(/^(Human|মানুষ)$/,'সাপোর্ট টিম')}
                        </span>
                      )}
                      <span className="text-[9px] text-slate-400">{msg.timestamp}</span>
                    </div>
                  </div>
                  );
                })}

                {/* 5. INLINE STEP-BY-STEP ORDER WIDGET WHEN PRODUCT IS SELECTED OR CART HAS ITEMS */}
                {(activeOrderProduct || orderCartItems.length > 0) && !isOrderBoxMinimized && (
                  <div
                    ref={orderFormRef}
                    className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border-2 border-emerald-500 shadow-md text-slate-800 dark:text-slate-100 space-y-3 scroll-mt-3"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 flex items-center justify-center font-bold">
                          <ShoppingBag className="w-4 h-4" />
                        </div>
                        <div>
                          <h4 className="font-extrabold text-xs text-slate-900 dark:text-white">
                            অর্ডার কনফার্মেশন ফর্ম {orderCartItems.length > 1 ? `(${orderCartItems.length} টি প্রোডাক্ট কার্টে)` : ''}
                          </h4>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">স্টেপ-বাই-স্টেপ তথ্য পূরণ করুন</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleHideOrderForm}
                        className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title="হাইড করুন"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Product Summary & Quantity List */}
                    {(() => {
                      let displayCartItems = [...orderCartItems];
                      if (displayCartItems.length === 0 && activeOrderProduct) {
                        displayCartItems = [
                          {
                            product: activeOrderProduct,
                            quantity: orderProductQty || 1,
                            selectedColor: orderSelectedColor,
                            selectedColorImage: orderSelectedColorImage,
                            selectedSize: orderSelectedSize,
                          },
                        ];
                      }

                      const firstItemProd = displayCartItems[0]?.product || activeOrderProduct;
                      const availColors = getProductColors(firstItemProd);
                      const availSizes = getProductSizes(firstItemProd);

                      return (
                        <div className="space-y-2.5">
                          <div className="space-y-2">
                            {displayCartItems.map((cItem, iIdx) => {
                              const cDisplayImg =
                                cItem.selectedColorImage ||
                                cItem.product.featuredImage ||
                                cItem.product.images?.[0];
                              const cUnitPrice = Number(cItem.product.price) || 0;

                              return (
                                <div
                                  key={iIdx}
                                  className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                                >
                                  {cDisplayImg ? (
                                    <img
                                      src={cDisplayImg}
                                      alt={cItem.product.name}
                                      className="w-12 h-12 rounded-lg object-cover bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-12 h-12 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 flex items-center justify-center font-bold text-xs shrink-0">
                                      KB
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <p className="font-bold text-xs text-slate-900 dark:text-white line-clamp-1">
                                      {cItem.product.name}
                                    </p>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">
                                        প্রোডাক্টের মূল্য:
                                      </span>
                                      <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                                        ৳{cUnitPrice}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (orderCartItems.length > 0) {
                                          setOrderCartItems((prev) =>
                                            prev.map((it, idx) =>
                                              idx === iIdx
                                                ? { ...it, quantity: Math.max(1, it.quantity - 1) }
                                                : it
                                            )
                                          );
                                        } else {
                                          setOrderProductQty((q) => Math.max(1, q - 1));
                                        }
                                      }}
                                      className="w-6 h-6 rounded flex items-center justify-center font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                    >
                                      -
                                    </button>
                                    <span className="w-5 text-center font-bold text-xs text-slate-900 dark:text-white">
                                      {cItem.quantity}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (orderCartItems.length > 0) {
                                          setOrderCartItems((prev) =>
                                            prev.map((it, idx) =>
                                              idx === iIdx ? { ...it, quantity: it.quantity + 1 } : it
                                            )
                                          );
                                        } else {
                                          setOrderProductQty((q) => q + 1);
                                        }
                                      }}
                                      className="w-6 h-6 rounded flex items-center justify-center font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                    >
                                      +
                                    </button>
                                    {orderCartItems.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOrderCartItems((prev) =>
                                            prev.filter((_, idx) => idx !== iIdx)
                                          );
                                        }}
                                        className="w-6 h-6 rounded flex items-center justify-center font-bold text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer ml-0.5"
                                        title="কার্ট থেকে রিমুভ করুন"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {orderFormError && (
                            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[11px] font-semibold flex items-center gap-1.5">
                              <span>⚠️</span>
                              <span>{orderFormError}</span>
                            </div>
                          )}

                          {/* Step 1: Customer Details */}
                          <div className="space-y-2 p-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                            <label className="text-[11px] font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                              <span>১. কাস্টমার তথ্য:</span>
                              <span className="text-rose-500">*</span>
                            </label>
                            
                            <div>
                              <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-0.5">
                                {selectedLanguage === 'en' ? 'Your Name *' : 'আপনার নাম *'}
                              </label>
                              <input
                                ref={inputNameRef}
                                type="text"
                                placeholder={selectedLanguage === 'en' ? 'Enter your name' : 'আপনার নাম লিখুন'}
                                value={orderCustomerName}
                                onChange={(e) => {
                                  setOrderCustomerName(e.target.value);
                                  if (e.target.value.trim()) setFieldErrors((prev) => ({ ...prev, name: false }));
                                }}
                                className={`w-full px-3 py-1.5 rounded-lg border text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-emerald-500 transition-all ${
                                  fieldErrors.name ? 'border-2 border-rose-500 bg-rose-50/90 dark:bg-rose-950/90 ring-2 ring-rose-300 animate-pulse' : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900'
                                }`}
                              />
                            </div>

                            <div>
                              <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-0.5">
                                {selectedLanguage === 'en' ? 'Your Mobile Number *' : 'আপনার মোবাইল নাম্বার *'}
                              </label>
                              <input
                                ref={inputMobileRef}
                                type="tel"
                                maxLength={11}
                                placeholder="01XXXXXXXXX"
                                value={orderCustomerMobile}
                                onChange={(e) => {
                                  // Accept ONLY numeric digits, no english letters or characters
                                  const digitsOnly = e.target.value.replace(/[^0-9]/g, '').slice(0, 11);
                                  setOrderCustomerMobile(digitsOnly);
                                  if (digitsOnly.length === 11 && ['013','014','015','016','017','018','019'].some(p => digitsOnly.startsWith(p))) {
                                    setFieldErrors((prev) => ({ ...prev, mobile: false }));
                                  }
                                }}
                                className={`w-full px-3 py-1.5 rounded-lg border text-xs font-mono font-medium text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-emerald-500 transition-all ${
                                  fieldErrors.mobile ? 'border-2 border-rose-500 bg-rose-50/90 dark:bg-rose-950/90 ring-2 ring-rose-300 animate-pulse' : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900'
                                }`}
                              />
                            </div>

                             <div>
                              <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-0.5">
                                {orderCreateAccount
                                  ? (selectedLanguage === 'en' ? 'Your Email Address * (Required for Account)' : 'আপনার ইমেইল অ্যাড্রেস * (অ্যাকাউন্ট খোলার জন্য আবশ্যক)')
                                  : (selectedLanguage === 'en' ? 'Your Email (Optional)' : 'আপনার ইমেইল (ঐচ্ছিক)')}
                              </label>
                              <input
                                type="email"
                                placeholder="Enter your email"
                                value={orderCustomerEmail}
                                onChange={(e) => {
                                  setOrderCustomerEmail(e.target.value);
                                  if (e.target.value.trim()) setFieldErrors((prev) => ({ ...prev, email: false }));
                                }}
                                className={`w-full px-3 py-1.5 rounded-lg border text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-emerald-500 transition-all ${
                                  fieldErrors.email ? 'border-2 border-rose-500 bg-rose-50/90 dark:bg-rose-950/90 ring-2 ring-rose-300 animate-pulse' : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900'
                                }`}
                              />
                            </div>

                            {/* Create Account Checkbox - Only shown for logged-out visitors */}
                            {!currentCustomer && (
                              <>
                                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                                  <label className="flex items-center gap-2 cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      checked={orderCreateAccount}
                                      onChange={(e) => {
                                        setOrderCreateAccount(e.target.checked);
                                        if (!e.target.checked) {
                                          setFieldErrors((prev) => ({ ...prev, email: false, password: false }));
                                        }
                                      }}
                                      className="w-4 h-4 text-emerald-600 rounded border-slate-300 dark:border-slate-600 focus:ring-emerald-500 cursor-pointer"
                                    />
                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                                      🔐 {selectedLanguage === 'en' ? 'Create Account' : 'ক্রিয়েট অ্যাকাউন্ট (অ্যাকাউন্ট খুলুন)'}
                                    </span>
                                  </label>
                                </div>

                                {orderCreateAccount && (
                                  <div className="p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 space-y-2 mt-1 animate-fadeIn">
                                    <div>
                                      <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 block mb-0.5">
                                        {selectedLanguage === 'en' ? 'Password * (min 6 characters)' : 'পাসওয়ার্ড লিখুন * (কমপক্ষে ৬ অক্ষর)'}
                                      </label>
                                      <input
                                        type="password"
                                        placeholder={selectedLanguage === 'en' ? 'Enter password' : 'পাসওয়ার্ড লিখুন'}
                                        value={orderPassword}
                                        onChange={(e) => {
                                          setOrderPassword(e.target.value);
                                          if (e.target.value.trim().length >= 6) {
                                            setFieldErrors((prev) => ({ ...prev, password: false }));
                                          }
                                        }}
                                        className={`w-full px-3 py-1.5 rounded-lg border text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-emerald-500 transition-all ${
                                          fieldErrors.password ? 'border-2 border-rose-500 bg-rose-50/90 dark:bg-rose-950/90 ring-2 ring-rose-300 animate-pulse' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                                        }`}
                                      />
                                    </div>
                                  </div>
                                )}
                              </>
                            )}
                          </div>

                          {/* Step 2: Delivery Address & Dropdowns */}
                          <div className="space-y-2 p-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                            <label className="text-[11px] font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                              <span className="flex items-center gap-1">
                                <span>২. {selectedLanguage === 'en' ? 'Delivery Address' : 'ডেলিভারি ঠিকানা'}:</span>
                                <span className="text-rose-500">*</span>
                              </span>
                            </label>

                            {/* Dhaka vs Outside Dhaka toggle */}
                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setOrderDeliveryZone('dhaka');
                                  setOrderDivision('Dhaka');
                                  setOrderDistrict('Dhaka');
                                  const upz = BANGLADESH_LOCATIONS['Dhaka']?.districts['Dhaka']?.upazilas || [];
                                  setOrderUpazila(upz[0] || 'Dhanmondi');
                                }}
                                className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                                  orderDeliveryZone === 'dhaka'
                                    ? 'border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-200 font-bold'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 text-xs'
                                }`}
                              >
                                <p className="text-[11px] font-bold text-slate-900 dark:text-white">📍 ঢাকা সিটি</p>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">চার্জ: ৳{insideDhakaFee}</p>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOrderDeliveryZone('outside');
                                  if (orderDivision === 'Dhaka' && orderDistrict === 'Dhaka') {
                                    setOrderDivision('Chattogram');
                                    setOrderDistrict('Chattogram');
                                    const upz = BANGLADESH_LOCATIONS['Chattogram']?.districts['Chattogram']?.upazilas || [];
                                    setOrderUpazila(upz[0] || 'Kotwali');
                                  }
                                }}
                                className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                                  orderDeliveryZone === 'outside'
                                    ? 'border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-200 font-bold'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 text-xs'
                                }`}
                              >
                                <p className="text-[11px] font-bold text-slate-900 dark:text-white">📍 ঢাকার বাইরে</p>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">চার্জ: ৳{outsideDhakaFee}</p>
                              </button>
                            </div>

                            {/* 3 Dropdown Selectors: Division, District, Upazila */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 pt-1">
                              <div>
                                <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-0.5">বিভাগ *</label>
                                <select
                                  value={orderDivision}
                                  onChange={(e) => {
                                    const newDiv = e.target.value;
                                    setOrderDivision(newDiv);
                                    const districts = Object.keys(BANGLADESH_LOCATIONS[newDiv]?.districts || {});
                                    const firstDist = districts[0] || '';
                                    setOrderDistrict(firstDist);
                                    const upazilas = BANGLADESH_LOCATIONS[newDiv]?.districts[firstDist]?.upazilas || [];
                                    setOrderUpazila(upazilas[0] || '');
                                    if (newDiv === 'Dhaka' && firstDist === 'Dhaka') {
                                      setOrderDeliveryZone('dhaka');
                                    } else {
                                      setOrderDeliveryZone('outside');
                                    }
                                  }}
                                  className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-emerald-500 cursor-pointer"
                                >
                                  {Object.keys(BANGLADESH_LOCATIONS).map((divKey) => (
                                    <option key={divKey} value={divKey} className="dark:bg-slate-900">
                                      {BANGLADESH_DIVISION_NAMES_BN[divKey] || divKey}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-0.5">জেলা *</label>
                                <select
                                  value={orderDistrict}
                                  onChange={(e) => {
                                    const newDist = e.target.value;
                                    setOrderDistrict(newDist);
                                    const upazilas = BANGLADESH_LOCATIONS[orderDivision]?.districts[newDist]?.upazilas || [];
                                    setOrderUpazila(upazilas[0] || '');
                                    if (orderDivision === 'Dhaka' && newDist === 'Dhaka') {
                                      setOrderDeliveryZone('dhaka');
                                    } else {
                                      setOrderDeliveryZone('outside');
                                    }
                                  }}
                                  className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-emerald-500 cursor-pointer"
                                >
                                  {Object.keys(BANGLADESH_LOCATIONS[orderDivision]?.districts || {}).map((distKey) => (
                                    <option key={distKey} value={distKey} className="dark:bg-slate-900">
                                      {BANGLADESH_DISTRICT_NAMES_BN[distKey] || distKey}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-0.5">উপজেলা / থানা *</label>
                                <select
                                  value={orderUpazila}
                                  onChange={(e) => setOrderUpazila(e.target.value)}
                                  className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-emerald-500 cursor-pointer"
                                >
                                  {(BANGLADESH_LOCATIONS[orderDivision]?.districts[orderDistrict]?.upazilas || []).map((upz) => (
                                    <option key={upz} value={upz} className="dark:bg-slate-900">
                                      {upz}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <div>
                              <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-0.5">বিস্তারিত ঠিকানা *</label>
                              <textarea
                                ref={inputAddressRef}
                                rows={2}
                                placeholder="এখানে বিস্তারিত ঠিকানা লিখুন (বাসা/রোড/গ্রাম)"
                                value={orderAddressDetails}
                                onChange={(e) => {
                                  setOrderAddressDetails(e.target.value);
                                  if (e.target.value.trim()) setFieldErrors((prev) => ({ ...prev, address: false }));
                                }}
                                className={`w-full px-3 py-1.5 rounded-lg border text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-emerald-500 resize-none transition-all ${
                                  fieldErrors.address ? 'border-2 border-rose-500 bg-rose-50/90 dark:bg-rose-950/90 ring-2 ring-rose-300 animate-pulse' : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900'
                                }`}
                              />
                            </div>
                          </div>

                          {/* Step 3: Color Selection (If Colors available) */}
                          {availColors.length > 0 && (
                            <div className="space-y-1.5 p-2.5 rounded-xl bg-purple-50/60 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/60">
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-[11px] font-bold text-purple-950 dark:text-purple-200 flex items-center gap-1">
                                  <span>৩. কালার নির্বাচন করুন:</span>
                                  <span className="text-rose-500">*</span>
                                </label>
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                                {availColors.map((colorItem, cIdx) => {
                                  const isSelected = orderSelectedColor === colorItem.name;
                                  return (
                                    <button
                                      key={cIdx}
                                      type="button"
                                      onClick={() => {
                                        setOrderSelectedColor(colorItem.name);
                                        if (colorItem.imageUrl) {
                                          setOrderSelectedColorImage(colorItem.imageUrl);
                                        }
                                      }}
                                      className={`p-1.5 rounded-lg border flex items-center gap-2 transition-all cursor-pointer text-left ${
                                        isSelected
                                          ? 'border-purple-600 bg-white dark:bg-slate-900 shadow-xs ring-2 ring-purple-400 font-bold text-purple-950 dark:text-purple-200'
                                          : 'border-purple-200/80 dark:border-purple-800/60 bg-white/70 dark:bg-slate-900/60 hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                                      }`}
                                    >
                                      <span
                                        className="w-4 h-4 rounded-full border border-black/10 shrink-0 shadow-xs"
                                        style={{ backgroundColor: colorItem.hexCode || '#10B981' }}
                                      />
                                      <span className="text-[11px] truncate flex-1">{colorItem.name}</span>
                                      {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Step 4: Size Selection (If Sizes available) */}
                          {availSizes.length > 0 && (
                            <div className="space-y-1.5 p-2.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60">
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-[11px] font-bold text-amber-950 dark:text-amber-200 flex items-center gap-1">
                                  <span>{availColors.length > 0 ? '৪' : '৩'}. সাইজ নির্বাচন করুন:</span>
                                  <span className="text-rose-500">*</span>
                                </label>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {availSizes.map((sizeName, sIdx) => {
                                  const isSelected = orderSelectedSize === sizeName;
                                  return (
                                    <button
                                      key={sIdx}
                                      type="button"
                                      onClick={() => setOrderSelectedSize(sizeName)}
                                      className={`px-3 py-1 rounded-lg border text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                                        isSelected
                                          ? 'border-amber-600 bg-amber-600 text-white shadow-xs ring-2 ring-amber-300'
                                          : 'border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 hover:bg-amber-100/60 dark:hover:bg-amber-950/60 text-amber-900 dark:text-amber-200'
                                      }`}
                                    >
                                      <span>{sizeName}</span>
                                      {isSelected && <CheckCircle2 className="w-3 h-3 text-white shrink-0" />}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Step 5: Payment Method */}
                          <div className="space-y-2 p-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                            <label className="text-[11px] font-bold text-slate-800 dark:text-slate-200 block">
                              {availColors.length > 0 && availSizes.length > 0 ? '৫' : (availColors.length > 0 || availSizes.length > 0) ? '৪' : '৩'}. পেমেন্ট পদ্ধতি:
                            </label>
                            <div className="grid grid-cols-1 gap-1.5">
                              <label className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-all ${orderPaymentMethod === 'cod' ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/50 shadow-xs' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-850'}`}>
                                <input
                                  type="radio"
                                  name="inlinePayment"
                                  checked={orderPaymentMethod === 'cod'}
                                  onChange={() => setOrderPaymentMethod('cod')}
                                  className="text-emerald-600 focus:ring-emerald-500"
                                />
                                <div className="text-left">
                                  <span className="text-xs font-bold text-slate-900 dark:text-white block">💵 Cash on Delivery</span>
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400">পণ্য হাতে পেয়ে মূল্য পরিশোধ করবেন</span>
                                </div>
                              </label>

                              <label className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-all ${orderPaymentMethod === 'advance_delivery' ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/50 shadow-xs' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-850'}`}>
                                <input
                                  type="radio"
                                  name="inlinePayment"
                                  checked={orderPaymentMethod === 'advance_delivery'}
                                  onChange={() => setOrderPaymentMethod('advance_delivery')}
                                  className="text-emerald-600 focus:ring-emerald-500"
                                />
                                <div className="text-left">
                                  <span className="text-xs font-bold text-slate-900 dark:text-white block">⚡ ডেলিভারি চার্জ অগ্রিম</span>
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400">বাকি টাকা ডেলিভারির সময় ক্যাশে পরিশোধ</span>
                                </div>
                              </label>

                              <label className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-all ${orderPaymentMethod === 'full_advance' ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/50 shadow-xs' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-850'}`}>
                                <input
                                  type="radio"
                                  name="inlinePayment"
                                  checked={orderPaymentMethod === 'full_advance'}
                                  onChange={() => setOrderPaymentMethod('full_advance')}
                                  className="text-emerald-600 focus:ring-emerald-500"
                                />
                                <div className="text-left">
                                  <span className="text-xs font-bold text-slate-900 dark:text-white block">📱 সম্পূর্ণ মূল্য পরিশোধ</span>
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400">অগ্রিম পেমেন্ট করে ফাস্ট ডেলিভারি পান</span>
                                </div>
                              </label>
                            </div>

                            {/* ADVANCE PAYMENT DETAILS & SENDER NUMBER / TRXID (ONLY WHEN NOT COD) */}
                            {(orderPaymentMethod === 'advance_delivery' || orderPaymentMethod === 'full_advance') && (
                              <div className="mt-2 p-3 rounded-xl bg-slate-900 text-white space-y-2.5 border border-slate-800">
                                <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                                  <span className="text-[11px] font-bold text-emerald-400">
                                    {orderPaymentMethod === 'advance_delivery' ? '⚡ ডেলিভারি চার্জ অগ্রিম পেমেন্ট করুন' : '📱 সম্পূর্ণ পেমেন্ট করুন'}
                                  </span>
                                  <span className="text-[11px] font-extrabold text-amber-300 bg-amber-950 px-2 py-0.5 rounded-md border border-amber-800">
                                    {orderPaymentMethod === 'advance_delivery'
                                      ? `৳${orderDeliveryZone === 'dhaka' ? insideDhakaFee : outsideDhakaFee}`
                                      : `৳${((Number(activeOrderProduct.price) || 0) * orderProductQty) + computeChatDeliveryCharge((Number(activeOrderProduct.price) || 0) * orderProductQty, orderDeliveryZone)}`
                                    }
                                  </span>
                                </div>

                                {/* Payment Gateway Selector Buttons (synced with PayVerify) */}
                                <div>
                                  <label className="text-[10px] font-bold text-slate-300 block mb-1">
                                    পেমেন্ট মেথড বেছে নিন:
                                  </label>
                                  {chatEffectiveGateways.length === 0 ? (
                                    <div className="p-2.5 rounded-xl bg-amber-950/60 border border-amber-700/50 text-[11px] text-amber-200">
                                      PayVerify-তে এখনো কোনো পেমেন্ট নম্বর সেট করা হয়নি।
                                    </div>
                                  ) : (
                                    <div className="grid grid-cols-2 gap-2">
                                      {chatEffectiveGateways.map((gw) => {
                                        const pvKey = gw.payverifyMethodKey || matchPayVerifyMethodKey(gw);
                                        const isSelected = orderPaymentProvider === gw.id;
                                        return (
                                          <button
                                            key={gw.id}
                                            type="button"
                                            onClick={() => setOrderPaymentProvider(gw.id)}
                                            className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                              isSelected
                                                ? 'bg-emerald-600 border-emerald-400 text-white shadow-md ring-2 ring-emerald-400'
                                                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-750'
                                            }`}
                                          >
                                            {pvKey && (
                                              <IntegrationLogo
                                                id={pvKey}
                                                size="sm"
                                                className="!w-5 !h-5 !rounded-md bg-white shrink-0"
                                              />
                                            )}
                                            <span className="truncate">{gw.name}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>

                                {/* Conditional Payment Info Box */}
                                {(() => {
                                  const selectedChatGw = chatEffectiveGateways.find(
                                    (g) => g.id === orderPaymentProvider
                                  );
                                  if (!selectedChatGw) return null;

                                  const gwNum = selectedChatGw.accountNumber;
                                  const gwType = selectedChatGw.accountType || 'Personal';
                                  const isMerchant = gwType.toLowerCase().includes('merchant');

                                  return (
                                    <div className="p-2.5 rounded-xl bg-slate-800/90 border border-emerald-700/60 space-y-1.5">
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                                          <p className="text-sm font-mono font-black text-white tracking-wider select-all">
                                            {gwNum}
                                          </p>
                                          {gwType && (
                                            <span className="text-[10px] font-bold text-emerald-200 bg-emerald-900/70 px-2 py-0.5 rounded-md border border-emerald-700/60">
                                              ({gwType})
                                            </span>
                                          )}
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const cleanNum = gwNum.replace(/\s*\([^)]*\)/g, '').trim();
                                            navigator.clipboard?.writeText(cleanNum || gwNum);
                                            setCopiedNumber(selectedChatGw.id);
                                            setTimeout(() => setCopiedNumber(null), 2000);
                                          }}
                                          className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center cursor-pointer transition-colors shadow-xs shrink-0"
                                          title="নম্বর কপি করুন"
                                        >
                                          {copiedNumber === selectedChatGw.id ? (
                                            <Check className="w-3.5 h-3.5 text-emerald-200" />
                                          ) : (
                                            <Copy className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                      </div>
                                      <p className="text-[11px] font-semibold text-emerald-200">
                                        {isMerchant ? 'এই নাম্বারে পেমেন্ট করুন।' : 'এই নাম্বারে সেন্ড মানি করুন।'}
                                      </p>
                                    </div>
                                  );
                                })()}

                                {/* Sender Phone & TrxID Inputs */}
                                <div className="space-y-2 pt-1">
                                  <div>
                                    <label className="text-[10px] font-bold text-slate-200 block mb-1">
                                      আপনার {chatEffectiveGateways.find((g) => g.id === orderPaymentProvider)?.name || 'মোবাইল ব্যাংকিং'} সেন্ডার নাম্বার *
                                    </label>
                                    <input
                                      ref={inputSenderMobileRef}
                                      type="tel"
                                      placeholder="যে নাম্বার থেকে টাকা পাঠাইছেন"
                                      value={orderSenderMobile}
                                      onChange={(e) => {
                                        setOrderSenderMobile(e.target.value);
                                        if (e.target.value.trim().length >= 11) setFieldErrors((prev) => ({ ...prev, senderMobile: false }));
                                      }}
                                      className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-semibold text-white placeholder:text-slate-500 focus:outline-emerald-500 transition-all ${
                                        fieldErrors.senderMobile ? 'border-2 border-rose-500 bg-rose-950/80 ring-2 ring-rose-400 animate-pulse' : 'border-slate-700 bg-slate-800'
                                      }`}
                                    />
                                  </div>

                                  <div>
                                    <label className="text-[10px] font-bold text-slate-200 block mb-1">
                                      {chatEffectiveGateways.find((g) => g.id === orderPaymentProvider)?.name || 'পেমেন্ট'} ট্রানজেকশন আইডি *
                                    </label>
                                    <input
                                      ref={inputTrxIdRef}
                                      type="text"
                                      placeholder="পেমেন্ট কনফার্মেশনের ট্রানজেকশন আইডি লিখুন"
                                      value={orderTrxId}
                                      onChange={(e) => {
                                        setOrderTrxId(e.target.value);
                                        if (e.target.value.trim().length >= 4) setFieldErrors((prev) => ({ ...prev, trxId: false }));
                                      }}
                                      className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-mono font-bold text-emerald-400 placeholder:text-slate-500 focus:outline-emerald-500 transition-all ${
                                        fieldErrors.trxId ? 'border-2 border-rose-500 bg-rose-950/80 ring-2 ring-rose-400 animate-pulse' : 'border-slate-700 bg-slate-800'
                                      }`}
                                    />
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Step 6: Summary & Calculation */}
                          {(() => {
                            let displayCartItems = [...orderCartItems];
                            if (displayCartItems.length === 0 && activeOrderProduct) {
                              displayCartItems = [
                                {
                                  product: activeOrderProduct,
                                  quantity: orderProductQty || 1,
                                  selectedColor: orderSelectedColor,
                                  selectedColorImage: orderSelectedColorImage,
                                  selectedSize: orderSelectedSize,
                                },
                              ];
                            }

                            const subtotal = displayCartItems.reduce(
                              (sum, item) => sum + (Number(item.product.price) || 0) * item.quantity,
                              0
                            );
                            const totalQty = displayCartItems.reduce((s, i) => s + i.quantity, 0);
                            const delCharge = computeChatDeliveryCharge(subtotal, orderDeliveryZone);
                            const grandTotal = subtotal + delCharge;

                            return (
                              <div className="p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 text-xs space-y-1">
                                <div className="flex justify-between text-slate-700 dark:text-slate-300 text-[11px]">
                                  <span>পণ্যের মোট মূল্য ({totalQty} টি):</span>
                                  <span className="font-bold text-slate-900 dark:text-white">৳{subtotal.toLocaleString()}</span>
                                </div>
                                {(orderSelectedColor || orderSelectedSize) && (
                                  <div className="flex justify-between text-purple-900 dark:text-purple-200 text-[11px] bg-white/60 dark:bg-purple-950/80 px-1.5 py-0.5 rounded border border-purple-200 dark:border-purple-800/60">
                                    <span>নির্বাচিত ভেরিয়েশন:</span>
                                    <span className="font-bold">
                                      {[orderSelectedColor ? `কালার: ${orderSelectedColor}` : '', orderSelectedSize ? `সাইজ: ${orderSelectedSize}` : ''].filter(Boolean).join(' | ')}
                                    </span>
                                  </div>
                                )}
                                <div className="flex justify-between text-slate-700 dark:text-slate-300 text-[11px]">
                                  <span>ডেলিভারি চার্জ:</span>
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    {delCharge === 0 ? 'ফ্রি ডেলিভারি 🎁' : `৳${delCharge}`}
                                  </span>
                                </div>
                                <div className="flex justify-between items-center text-slate-900 dark:text-white font-extrabold text-xs pt-1 border-t border-emerald-200 dark:border-emerald-800/60">
                                  <span>সর্বমোট প্রদেয় টাকা:</span>
                                  <span className="text-emerald-800 dark:text-emerald-400 text-sm font-black">
                                    ৳{grandTotal.toLocaleString()}
                                  </span>
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })()}

                    {/* Step 5: Buttons */}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={orderSubmitting}
                        onClick={() => handleConfirmAiOrder({ preventDefault: () => {} } as any)}
                        className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-98 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all disabled:opacity-50 cursor-pointer"
                      >
                        <ShoppingBag className="w-4 h-4" />
                        <span>{orderSubmitting ? 'অর্ডার সাবমিট হচ্ছে...' : '🛍️ অর্ডার কনফার্ম করুন'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleHideOrderForm}
                        className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition-colors cursor-pointer"
                      >
                        হাইড / বাতিল
                      </button>
                    </div>
                  </div>
                )}

                {isAiThinking && (
                  <div className="flex items-center gap-2 p-2.5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-fit text-xs text-slate-500 dark:text-slate-300 shadow-sm">
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" />
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce [animation-delay:0.2s]" />
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce [animation-delay:0.4s]" />
                    <span className="text-[11px] font-medium">{botName} ভাবছে...</span>
                  </div>
                )}
              </div>

              {/* QUICK SUGGESTIONS PILLS */}
              <div className="bg-white dark:bg-slate-900 px-2.5 py-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto shrink-0 scrollbar-none text-[10px]">
                  {selectedLanguage === 'en' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleSendAiMessage('I want to place an order')}
                        className="px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer shadow-xs"
                      >
                        <span>🛍️ Place an Order</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSendAiMessage('I want to track my order')}
                        className="px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/80 hover:bg-amber-200 dark:hover:bg-amber-900 text-amber-900 dark:text-amber-200 font-bold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer border border-amber-300/80 dark:border-amber-700/60"
                      >
                        <span>📦 Track Order</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSendAiMessage('Show me your popular products')}
                        className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>🔥 Popular Products</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSendAiMessage(isXadikActive ? 'Tell me about this store' : `Tell me about ${siteSettings.siteName || 'KenaX BD'}`)}
                        className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>ℹ️ About Us</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSendAiMessage('What are the delivery charges?')}
                        className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>🚚 Delivery Charges</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSendAiMessage('Give me customer support contact')}
                        className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border border-emerald-200/60 dark:border-emerald-800/60"
                      >
                        <span>📞 Customer Support</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleSendAiMessage('আমি একটি পণ্য অর্ডার করতে চাই')}
                        className="px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer shadow-xs"
                      >
                        <span>🛍️ অর্ডার করতে চাই</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSendAiMessage('আমার অর্ডার ট্র্যাক করুন')}
                        className="px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/80 hover:bg-amber-200 dark:hover:bg-amber-900 text-amber-900 dark:text-amber-200 font-bold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer border border-amber-300/80 dark:border-amber-700/60"
                      >
                        <span>📦 অর্ডার ট্র্যাক করুন</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSendAiMessage('আপনাদের সেরা ও জনপ্রিয় পণ্যগুলো দেখান')}
                        className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>🔥 জনপ্রিয় পণ্যসমূহ</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSendAiMessage(isXadikActive ? 'স্টোর সম্পর্কে জানতে চাই' : `${siteSettings.siteName || 'KenaX BD'} সম্পর্কে জানতে চাই`)}
                        className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>ℹ️ আমাদের সম্পর্কে</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSendAiMessage('ডেলিভারি চার্জ ও ডেলিভারির নিয়মগুলো বলুন')}
                        className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>🚚 ডেলিভারি চার্জ কত?</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSendAiMessage('কাস্টমার সাপোর্ট মেনু দিন')}
                        className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border border-emerald-200/60 dark:border-emerald-800/60"
                      >
                        <span>📞 কাস্টমার সাপোর্ট</span>
                      </button>
                    </>
                  )}
              </div>

              {/* Chat Input Bar */}
              <div className="p-2.5 pb-[max(env(safe-area-inset-bottom,0px),0.75rem)] md:pb-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const isCurrentlyOpen = activeOrderProduct && !isOrderBoxMinimized;

                    if (isCurrentlyOpen) {
                      // IF OPEN -> TOGGLE TO HIDE
                      handleHideOrderForm();
                    } else {
                      // IF HIDDEN -> TOGGLE TO OPEN
                      const prodToOpen = activeOrderProduct || lastActiveOrderProduct;
                      if (prodToOpen) {
                        if (!activeOrderProduct) setActiveOrderProduct(prodToOpen);
                        setIsOrderBoxMinimized(false);
                        shouldScrollToOrderFormTop.current = true;
                        setTimeout(() => {
                          orderFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 100);
                        const reopenIso = getCalibratedNowIso();
                        const promptMsg: ChatMessage = {
                          id: `ai-reopen-input-${Date.now()}`,
                          sender: 'bot',
                          text: selectedLanguage === 'en'
                            ? `Sir, the order details form for **${prodToOpen.name || prodToOpen.title}** is opened.`
                            : `স্যার, আপনার নির্বাচন করা **${prodToOpen.name || prodToOpen.title}** এর অর্ডার ফর্মটি আবার অন করা হয়েছে।`,
                          rawTimestamp: reopenIso,
                          seq: nextMsgSeq(),
                          timestamp: formatDhakaTime(reopenIso),
                        };
                        setAiMessages((prev) => sortWidgetMessages([...prev, promptMsg]));
                      } else {
                        const orderPromptIso = getCalibratedNowIso();
                        const promptMsg: ChatMessage = {
                          id: `ai-order-prompt-input-${Date.now()}`,
                          sender: 'bot',
                          text: selectedLanguage === 'en'
                            ? `Sir, please select a product or tell me which product you want to order!`
                            : `স্যার, পছন্দমতো যেকোনো প্রোডাক্ট সিলেক্ট করুন অথবা যে পণ্যটি অর্ডার করতে চান তার নাম লিখে জানান!`,
                          rawTimestamp: orderPromptIso,
                          seq: nextMsgSeq(),
                          timestamp: formatDhakaTime(orderPromptIso),
                        };
                        setAiMessages((prev) => sortWidgetMessages([...prev, promptMsg]));
                      }
                    }
                  }}
                  className={`p-2.5 rounded-xl transition-all cursor-pointer shrink-0 flex items-center justify-center ${
                    activeOrderProduct && !isOrderBoxMinimized
                      ? 'bg-rose-500 hover:bg-rose-600 text-white font-black shadow-sm ring-2 ring-rose-300 dark:ring-rose-900'
                      : (activeOrderProduct || lastActiveOrderProduct)
                      ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 font-black shadow-sm ring-2 ring-amber-300 animate-bounce'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold'
                  }`}
                  title={
                    activeOrderProduct && !isOrderBoxMinimized
                      ? 'অর্ডার ফর্ম হাইড করুন'
                      : 'অর্ডার ফর্ম অন করুন'
                  }
                >
                  <ShoppingBag className="w-4 h-4" />
                </button>

                <input
                  type="text"
                  value={aiInput}
                  onChange={(e) => setAiInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSendAiMessage()}
                  placeholder={
                    selectedLanguage === 'en'
                      ? `Ask ${botName} or type product/order ID...`
                      : 'কেনাকাটা চালিয়ে যান বা প্রোডাক্টের নাম বলুন...'
                  }
                  className="flex-1 px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 font-normal"
                />

                <button
                  type="button"
                  onClick={() => handleSendAiMessage()}
                  disabled={isAiThinking || !aiInput.trim()}
                  className="p-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white transition-all cursor-pointer shadow-md shadow-emerald-600/20 shrink-0"
                  aria-label="Send"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

        {/* 3. OPTIONAL SPEED DIAL ICONS (WhatsApp, Telegram, Messenger) */}
          {isSpeedDialOpen && activeChatModal === 'none' && (
            <div className={`flex flex-col items-center gap-2.5 pointer-events-auto animate-in fade-in zoom-in-95 duration-200 ${isNearTop ? 'order-2 mt-3' : 'order-1 mb-3'}`}>
              {/* Messenger */}
              <a
                href={messengerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-11 h-11 rounded-full bg-[#0084FF] text-white flex items-center justify-center shadow-lg shadow-blue-600/30 hover:scale-110 transition-transform cursor-pointer ring-2 ring-white"
                title="Facebook Messenger"
              >
                <SiMessenger className="w-5 h-5" />
              </a>

              {/* Telegram */}
              <a
                href={`https://t.me/${telegramBotUsername.replace('@', '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-11 h-11 rounded-full bg-[#24A1DE] text-white flex items-center justify-center shadow-lg shadow-sky-600/30 hover:scale-110 transition-transform cursor-pointer ring-2 ring-white"
                title="Telegram Bot"
              >
                <SiTelegram className="w-5 h-5" />
              </a>

              {/* WhatsApp Agent */}
              <a
                href={`https://wa.me/88${officialAgentNumber.replace(/[^0-9]/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-11 h-11 rounded-full bg-[#25D366] text-white flex items-center justify-center shadow-lg shadow-emerald-600/30 hover:scale-110 transition-transform cursor-pointer ring-2 ring-white"
                title={`WhatsApp Agent: ${officialAgentNumber}`}
              >
                <SiWhatsapp className="w-5 h-5" />
              </a>
            </div>
          )}

        {/* 4. THE MAIN FLOATING TRIGGER BUTTON - AI CHATBOT WITH KENAX BD LOGO (BORDER LIGHTING ONLY - NO SHADOW SPREAD) */}
        <div className={`relative group/chatbtn pointer-events-auto ${isNearTop ? 'order-1' : 'order-2'}`}>
          <button
            ref={triggerButtonRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            className={`pointer-events-auto relative w-13 h-13 sm:w-14 sm:h-14 rounded-full flex items-center justify-center select-none touch-none transition-transform duration-150 ${
              isDragging ? 'cursor-grabbing scale-105' : 'cursor-grab hover:scale-105 active:scale-95'
            }`}
            style={{
              boxShadow: 'none',
              filter: 'none',
            }}
            aria-label={botName}
            title={
              isDragging
                ? selectedLanguage === 'en' ? 'Release to dock' : 'ছেড়ে দিন'
                : `${botName} - কথা বলুন বা ড্র্যাগ করে স্ক্রিনের যেকোনো সাইডে রাখুন`
            }
          >
            {activeChatModal !== 'none' ? (
              <div className="w-full h-full rounded-full bg-slate-900 border-2 border-slate-700 flex items-center justify-center text-white">
                <X className="w-6 h-6 text-white relative z-10" />
              </div>
            ) : (
              <>
                {/* Border lighting: Crisp glowing circular border line ONLY, absolutely zero outer or inner shadow */}
                <svg
                  className="absolute inset-0 w-full h-full pointer-events-none rounded-full"
                  viewBox="0 0 56 56"
                  style={{ filter: 'none' }}
                >
                  <circle
                    cx="28"
                    cy="28"
                    r="26.5"
                    fill="none"
                    stroke="url(#chatBtnBorderLighting)"
                    strokeWidth="2.5"
                  />
                  <defs>
                    <linearGradient id="chatBtnBorderLighting" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#00E5FF" />
                      <stop offset="50%" stopColor="#10B981" />
                      <stop offset="100%" stopColor="#00E5FF" />
                    </linearGradient>
                  </defs>
                </svg>

                {/* Inner Logo Disc: XADIK AI logo when enabled, otherwise store/engine logo */}
                <div
                  className={`relative z-10 w-[calc(100%-5px)] h-[calc(100%-5px)] rounded-full flex items-center justify-center p-1 overflow-hidden pointer-events-none ${
                    isXadikActive ? 'bg-[#0F766E] text-white' : 'bg-white dark:bg-slate-900'
                  }`}
                  style={{ filter: 'none', boxShadow: 'none' }}
                >
                  {isXadikActive ? (
                    xadikWidgetState.botLogoUrl && /^https:\/\//i.test(xadikWidgetState.botLogoUrl) ? (
                      <img
                        src={xadikWidgetState.botLogoUrl}
                        alt={resolvedXadikBotName}
                        className="w-8 h-8 sm:w-9 sm:h-9 object-cover rounded-full pointer-events-none"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    ) : (
                      <IntegrationLogo id="xadik_ai" name={resolvedXadikBotName} size={30} />
                    )
                  ) : siteSettings?.customLogo && activeEngineMeta.key === 'kenax' ? (
                    <img
                      src={siteSettings.customLogo}
                      alt={botName}
                      className="w-8 h-8 sm:w-9 sm:h-9 object-contain rounded-full pointer-events-none"
                      style={{ filter: 'none', boxShadow: 'none' }}
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  ) : (
                    <IntegrationLogo id={activeEngineMeta.logoId} name={activeEngineMeta.label} size={30} />
                  )}
                </div>
              </>
            )}

            {hasUnread && activeChatModal === 'none' && (
              <span className="absolute -top-1 -right-1 z-20 w-4.5 h-4.5 rounded-full bg-rose-600 text-white text-[9px] font-black flex items-center justify-center border-2 border-white pointer-events-none">
                1
              </span>
            )}
          </button>
        </div>
      </div>
    </>
  );
};
