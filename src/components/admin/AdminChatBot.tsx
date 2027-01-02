import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquare,
  Sliders,
  ListChecks,
  Brain,
  BookOpen,
  HelpCircle,
  ShoppingBag,
  AlertTriangle,
  CheckCircle2,
  BadgePercent,
  ArrowLeft,
} from 'lucide-react';
import type {
  AiBrainConfig,
  AiChannelRoutingConfig,
  AiRotationEngineKey,
  ChatBotAutoHandoverConfig,
  ChatBotCommentRule,
  ChatBotHumanConversationConfig,
  ChatBotNegotiationConfig,
  ChatBotOrderFlowConfig,
  ChatBotProfileConfig,
  ChatBotQuickReply,
  ChatBotRetentionConfig,
  ChatBotRule,
  ChatBotToneConfig,
  ChatBotWorkingHoursConfig,
  Coupon,
  CustomAiEngineConfig,
  EngineEnabledMap,
  MessengerButtonsConfig,
  Order,
  OrderStatus,
  Product,
  ReplyKeyPoolEntry,
  SiteSettings,
  StaffUser,
} from '../../types';
import {
  normalizeAiChannelRouting,
  normalizeCustomAiEngines,
} from '../../lib/channelEngineRouting';
import { normalizeReplyKeyPool } from '../../lib/replyKeyPool';
import { sanitizeMessengerButtonsForSave } from '../../lib/messengerButtons';
import {
  normalizeChatBotTone,
  normalizeCommentRules,
} from '../../lib/chatKnowledgeHelpers';
import {
  fetchSharedQuickRepliesFromDB,
  resolveQuickRepliesWithOneTimeSeed,
  saveQuickRepliesShared,
  subscribeSharedQuickReplies,
} from '../../lib/chatQuickReplies';
import { normalizeAutoHandoverConfig } from '../../lib/chatAutoHandover';
import {
  DEFAULT_FALLBACK_MESSAGE,
  DEFAULT_ORDER_FLOW_CONFIG,
  DEFAULT_RETENTION_CONFIG,
  DEFAULT_WORKING_HOURS_CONFIG,
  isTestOrderRecord,
  resolveStoreProfileChannels,
} from '../../lib/chatBotBrainEngine';
import {
  AI_BRAINS_UPDATED_EVENT,
  activateAiEngineApi,
  deleteAiEngineConnection,
  fetchAiAssistantKeyStatus,
  fetchChatBotOverview,
  purgeAllChatBotTestDataApi,
  saveChatBotRulesApi,
  saveChatBotSettingsApi,
  testAdminAiBrain,
  type AiProviderKeyStatus,
  type ChatBotOverviewResponse,
} from '../../lib/chatBotApiClient';
import {
  AI_ENGINE_LIST,
  DEFAULT_ENGINE_TEMPLATE_TABS,
  getEngineMeta,
} from '../../lib/aiEngineRegistry';
import {
  canToggleEngineEnabled,
  getRotationKeyForEngine,
  isEngineTruthfullyConnected,
  normalizeEngineEnabled,
  resolveEffectiveActiveEngineKey,
  resolveEngineCooldownRemainingMs,
  ROTATION_ENGINE_META,
} from '../../lib/aiEngineRotation';
import {
  readAiKeyStatusSnapshot,
  readXadikHandshakeSnapshot,
  writeAiKeyStatusSnapshot,
} from '../../lib/aiStatusSnapshot';
import {
  buildUnifiedBotOverviewFallback,
  CHATBOT_UNIFIED_UPDATED_EVENT,
  loadChatBotRuntimeSnapshot,
  runClientStorefrontBotProbe,
  saveChatBotRuntimeSnapshot,
} from '../../lib/chatBotUnifiedSync';
import { fetchIntegrationsSummary } from '../../lib/integrationsApiClient';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { AdminSectionSkeleton } from './AdminSectionSkeleton';

const ChatBotSettingsPanel = lazyWithRetry(() =>
  import('./chatbot/ChatBotSettingsPanel').then((m) => ({ default: m.ChatBotSettingsPanel }))
);
const ChatBotRuleMatrixPanel = lazyWithRetry(() =>
  import('./chatbot/ChatBotRuleMatrixPanel').then((m) => ({ default: m.ChatBotRuleMatrixPanel }))
);
const ChatBotConversationsPanel = lazyWithRetry(() =>
  import('./chatbot/ChatBotConversationsPanel').then((m) => ({ default: m.ChatBotConversationsPanel }))
);
const ChatBotMemoryPanel = lazyWithRetry(() =>
  import('./chatbot/ChatBotMemoryPanel').then((m) => ({ default: m.ChatBotMemoryPanel }))
);
const ChatBotKnowledgePanel = lazyWithRetry(() =>
  import('./chatbot/ChatBotKnowledgePanel').then((m) => ({ default: m.ChatBotKnowledgePanel }))
);
const ChatBotUnansweredPanel = lazyWithRetry(() =>
  import('./chatbot/ChatBotUnansweredPanel').then((m) => ({ default: m.ChatBotUnansweredPanel }))
);
const ChatBotOrdersAnalyticsPanel = lazyWithRetry(() =>
  import('./chatbot/ChatBotOrdersAnalyticsPanel').then((m) => ({ default: m.ChatBotOrdersAnalyticsPanel }))
);
const ChatBotNegotiationPanel = lazyWithRetry(() =>
  import('./chatbot/ChatBotNegotiationPanel').then((m) => ({ default: m.ChatBotNegotiationPanel }))
);
import {
  fetchActiveUnansweredTruth,
  UNANSWERED_TRUTH_UPDATED_EVENT,
} from '../../lib/chatBotUnansweredTruth';

const BN_BADGE_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBnBadgeDigits(value: number): string {
  return String(value).replace(/\d/g, (d) => BN_BADGE_DIGITS[Number(d)] ?? d);
}

export type BotManagementTabKey =
  | 'orders'
  | 'unanswered'
  | 'knowledge'
  | 'memory'
  | 'settings';

export type SettingsSubSectionKey = 'engine' | 'negotiation' | 'rules';

export interface BotManagementTarget {
  tab?: BotManagementTabKey;
  settingsSection?: SettingsSubSectionKey;
  rulesSection?: 'quickReplies' | null;
  nonce?: number;
}

export interface AdminChatBotProps {
  mode?: 'inbox' | 'management';
  initialManagementTarget?: BotManagementTarget | null;
  onManagementTargetHandled?: () => void;
  initialOpenConversationId?: string | null;
  onInitialOpenConversationHandled?: () => void;
  onNavigateToBotManagement?: (target?: BotManagementTarget) => void;
  onBackToInbox?: (conversationId?: string | null) => void;
  currentRole?: string;
  currentStaff?: StaffUser | null;
  staffList?: StaffUser[];
  initialChannel?: string | null;
  siteSettings: SiteSettings;
  onUpdateSettings: (next: SiteSettings) => Promise<void> | void;
  orders: Order[];
  products: Product[];
  coupons?: Coupon[];
  onUpdateProduct?: (product: Product) => Promise<void> | void;
  onAddCoupon?: (coupon: Coupon) => Promise<void> | void;
  onUpdateCoupon?: (coupon: Coupon) => Promise<void> | void;
  onDeleteCoupon?: (couponId: string) => Promise<void> | void;
  onUpdateOrderStatus?: (orderId: string, status: OrderStatus) => Promise<void> | void;
  onAddOrder?: (order: Order) => Order | void | Promise<Order | void>;
  onDeleteTestOrders?: (orderIds: string[]) => Promise<void>;
  onPrintInvoice?: (order: Order) => void;
  onNavigateToConfirmedOrders?: () => void;
  onNavigateToOrders?: () => void;
  onNavigateToCustomers?: () => void;
  onNavigateToIntegration?: () => void;
  onNavigateToStoreSettings?: () => void;
  onBlockIp?: (ip: string, reason: string) => Promise<void>;
  onViewOrder?: (orderId: string) => void;
  onCreateOrderFromChat?: (customer: {
    name?: string;
    phone?: string;
    conversationId: string;
    commentId?: string;
    source?: 'comment' | 'chat';
    postTitle?: string;
    commentText?: string;
    commentUrl?: string;
    linkedProductId?: string;
    note?: string;
  }) => void;
}

type PendingNavigationTarget =
  | { kind: 'tab'; tab: BotManagementTabKey }
  | { kind: 'settings-section'; section: SettingsSubSectionKey }
  | { kind: 'inbox' };

interface SettingsDraft {
  aiBotEnabled: boolean;
  aiBotAllowOrdering: boolean;
  aiBotShowExactStock: boolean;
  aiBotName: string;
  aiBotWelcomeMessage: string;
  aiBotPrompt: string;
  aiBotWorkingHours: ChatBotWorkingHoursConfig;
  aiBotAutoHandover: ChatBotAutoHandoverConfig;
  aiBotActiveBrainId: string;
  aiBotProfiles: Record<string, ChatBotProfileConfig>;
  engineEnabled: EngineEnabledMap;
  customAiEngines: CustomAiEngineConfig[];
  aiChannelRouting: AiChannelRoutingConfig;
}

function buildSettingsDraft(siteSettings: SiteSettings): SettingsDraft {
  const cleanCustomEngines = normalizeCustomAiEngines(siteSettings.customAiEngines);
  const cleanRouting = normalizeAiChannelRouting(siteSettings.aiChannelRouting, [
    { id: 'xadik_ai' },
    { id: 'gemini' },
    { id: 'kenax' },
    ...cleanCustomEngines.map((e) => ({ id: e.id })),
  ]);
  return {
    aiBotEnabled: siteSettings.aiBotEnabled !== false,
    aiBotAllowOrdering: siteSettings.aiBotAllowOrdering !== false,
    // §5C: exact stock hidden by default
    aiBotShowExactStock: siteSettings.aiBotShowExactStock === true,
    aiBotName: siteSettings.aiBotName || 'KenaX AI Assistant',
    aiBotWelcomeMessage:
      siteSettings.aiBotWelcomeMessage ||
      'আসসালামু আলাইকুম! KenaX BD-তে স্বাগতম। আজকে কীভাবে সাহায্য করতে পারি?',
    // §0/§3: preserve owner's exact instructions verbatim — never rewrite
    aiBotPrompt: siteSettings.aiBotPrompt ?? '',
    aiBotWorkingHours: {
      ...DEFAULT_WORKING_HOURS_CONFIG,
      ...(siteSettings.aiBotWorkingHours || {}),
    },
    aiBotAutoHandover: normalizeAutoHandoverConfig(siteSettings.aiBotAutoHandover),
    aiBotActiveBrainId:
      siteSettings.aiBotActiveBrainId ||
      (siteSettings.aiBotEnabled === false ? 'brain-off' : 'brain-kenax-default'),
    aiBotProfiles: { ...(siteSettings.aiBotProfiles || {}) },
    engineEnabled: normalizeEngineEnabled(siteSettings.engineEnabled),
    customAiEngines: cleanCustomEngines,
    aiChannelRouting: cleanRouting,
  };
}

const CHATBOT_OVERVIEW_SNAPSHOT_KEY = 'kenax_chatbot_overview_snapshot_v1';

function readChatBotOverviewSnapshot(): ChatBotOverviewResponse | null {
  try {
    const raw = localStorage.getItem(CHATBOT_OVERVIEW_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ChatBotOverviewResponse) : null;
  } catch {
    return null;
  }
}

function writeChatBotOverviewSnapshot(data: ChatBotOverviewResponse): void {
  try {
    localStorage.setItem(CHATBOT_OVERVIEW_SNAPSHOT_KEY, JSON.stringify(data));
  } catch {}
}

function defaultDateRange(): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const past = new Date(now.getTime() - 29 * 86_400_000);
  const from = past.toISOString().slice(0, 10);
  return { from, to };
}

export const AdminChatBot: React.FC<AdminChatBotProps> = ({
  mode = 'inbox',
  initialManagementTarget = null,
  onManagementTargetHandled,
  initialOpenConversationId = null,
  onInitialOpenConversationHandled,
  onNavigateToBotManagement,
  onBackToInbox,
  currentRole,
  currentStaff,
  staffList = [],
  initialChannel = null,
  siteSettings,
  onUpdateSettings,
  orders,
  products,
  coupons = [],
  onUpdateProduct,
  onAddCoupon,
  onUpdateCoupon,
  onDeleteCoupon,
  onAddOrder,
  onPrintInvoice,
  onNavigateToCustomers,
  onNavigateToIntegration,
  onNavigateToStoreSettings,
  onBlockIp,
  onViewOrder,
  onCreateOrderFromChat,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<BotManagementTabKey>(
    () => initialManagementTarget?.tab || 'orders'
  );
  const [settingsSubSection, setSettingsSubSection] = useState<SettingsSubSectionKey>(
    () => initialManagementTarget?.settingsSection || 'engine'
  );
  const [pendingTabSwitch, setPendingTabSwitch] = useState<PendingNavigationTarget | null>(null);
  const [openConversationId, setOpenConversationId] = useState<string | null>(
    () => initialOpenConversationId || null
  );
  const [requestedRulesSection, setRequestedRulesSection] = useState<'quickReplies' | null>(
    () => initialManagementTarget?.rulesSection || null
  );

  useEffect(() => {
    if (!initialManagementTarget) return;
    if (initialManagementTarget.tab) {
      setActiveSubTab(initialManagementTarget.tab);
    }
    if (initialManagementTarget.settingsSection) {
      setSettingsSubSection(initialManagementTarget.settingsSection);
    }
    if (initialManagementTarget.rulesSection) {
      setRequestedRulesSection(initialManagementTarget.rulesSection);
    }
    onManagementTargetHandled?.();
  }, [initialManagementTarget, onManagementTargetHandled]);

  useEffect(() => {
    if (!initialOpenConversationId) return;
    setOpenConversationId(initialOpenConversationId);
    onInitialOpenConversationHandled?.();
  }, [initialOpenConversationId, onInitialOpenConversationHandled]);

  const initialRange = useMemo(() => defaultDateRange(), []);
  const [dateFrom, setDateFrom] = useState(initialRange.from);
  const [dateTo, setDateTo] = useState(initialRange.to);

  const initialOverview = useMemo(
    () =>
      readChatBotOverviewSnapshot() ||
      buildUnifiedBotOverviewFallback({
        siteSettings,
        orders,
        runtimeSnapshot: null,
        geminiConnectedFromHub: siteSettings.aiBotEnabled !== false,
      }),
    []
  );

  const [overview, setOverview] = useState<ChatBotOverviewResponse | null>(initialOverview);
  const [aiKeyStatuses, setAiKeyStatuses] = useState<Record<string, AiProviderKeyStatus>>(
    () => readAiKeyStatusSnapshot() || {}
  );
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [unansweredTruthCount, setUnansweredTruthCount] = useState<number | null>(null);
  const [testingConnection, setTestingConnection] = useState(false);
  const [purgingTestData, setPurgingTestData] = useState(false);
  const [activatingEngineId, setActivatingEngineId] = useState<string | null>(null);
  const [togglingEngineKey, setTogglingEngineKey] = useState<AiRotationEngineKey | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const activeTabBtnRef = useRef<HTMLButtonElement | null>(null);

  // Settings single-save draft (preserves exact migrated owner values)
  const [draft, setDraft] = useState<SettingsDraft>(() => buildSettingsDraft(siteSettings));
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() =>
    JSON.stringify(buildSettingsDraft(siteSettings))
  );
  const [savingSettings, setSavingSettings] = useState(false);

  // Rules & Order Flow & Fallback message (default rules lazy-loaded only in management mode)
  const [rules, setRules] = useState<ChatBotRule[]>(() =>
    Array.isArray(siteSettings.chatBotRules) && siteSettings.chatBotRules.length > 0
      ? siteSettings.chatBotRules
      : []
  );
  useEffect(() => {
    if (mode === 'inbox') return;
    if (Array.isArray(siteSettings.chatBotRules) && siteSettings.chatBotRules.length > 0) return;
    if (rules.length > 0) return;
    let active = true;
    void import('../../data/defaultChatBotRules')
      .then((m) => {
        if (active && Array.isArray(m.DEFAULT_CHATBOT_RULES)) {
          setRules((prev) => (prev.length > 0 ? prev : m.DEFAULT_CHATBOT_RULES));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mode, siteSettings.chatBotRules, rules.length]);
  const [orderFlow, setOrderFlow] = useState<ChatBotOrderFlowConfig>(() => ({
    ...DEFAULT_ORDER_FLOW_CONFIG,
    ...(siteSettings.aiBotOrderFlow || {}),
  }));
  const [fallbackMessage, setFallbackMessage] = useState<string>(
    () => siteSettings.aiBotFallbackMessage || DEFAULT_FALLBACK_MESSAGE
  );
  const [savingFallback, setSavingFallback] = useState(false);
  const [savingOrderFlow, setSavingOrderFlow] = useState(false);
  const [toneConfig, setToneConfig] = useState<ChatBotToneConfig>(() =>
    normalizeChatBotTone(siteSettings.aiBotTone)
  );
  const [commentRules, setCommentRules] = useState<ChatBotCommentRule[]>(() =>
    normalizeCommentRules(siteSettings.aiBotCommentRules)
  );

  // Shared Quick Replies (/slash replies) — one-time seed, never re-seeds once initialized
  const initialQrState = useMemo(() => resolveQuickRepliesWithOneTimeSeed(siteSettings), []);
  const [quickReplies, setQuickReplies] = useState<ChatBotQuickReply[]>(initialQrState.replies);
  const quickRepliesSeededRef = useRef<boolean>(false);

  useEffect(() => {
    if (initialQrState.wasSeededNow && !quickRepliesSeededRef.current) {
      quickRepliesSeededRef.current = true;
      void saveQuickRepliesShared(initialQrState.replies, {
        siteSettings,
        onUpdateSettings,
        updatedBy: currentStaff?.name || currentStaff?.email,
      });
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetchSharedQuickRepliesFromDB().then((remote) => {
      if (!active || !remote) return;
      if (remote.initialized || remote.replies.length > 0) {
        setQuickReplies(remote.replies);
      }
    });
    const unsub = subscribeSharedQuickReplies((nextReplies) => {
      if (active) setQuickReplies(nextReplies);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Sync from incoming Firestore siteSettings only when user is NOT currently editing unsaved draft
  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(draft) !== savedSnapshot,
    [draft, savedSnapshot]
  );
  const dirtyRef = useRef(false);
  dirtyRef.current = hasUnsavedChanges;

  useEffect(() => {
    if (!dirtyRef.current) {
      const next = buildSettingsDraft(siteSettings);
      setDraft(next);
      setSavedSnapshot(JSON.stringify(next));
    }
    if (Array.isArray(siteSettings.chatBotRules) && siteSettings.chatBotRules.length > 0) {
      setRules(siteSettings.chatBotRules);
    }
    if (siteSettings.aiBotOrderFlow) {
      setOrderFlow({ ...DEFAULT_ORDER_FLOW_CONFIG, ...siteSettings.aiBotOrderFlow });
    }
    if (typeof siteSettings.aiBotFallbackMessage === 'string' && siteSettings.aiBotFallbackMessage) {
      setFallbackMessage(siteSettings.aiBotFallbackMessage);
    }
    if (
      Array.isArray(siteSettings.chatBotQuickReplies) &&
      (siteSettings.chatBotQuickReplies.length > 0 || siteSettings.chatBotQuickRepliesInitialized)
    ) {
      const resolved = resolveQuickRepliesWithOneTimeSeed(siteSettings);
      setQuickReplies(resolved.replies);
    }
    if (siteSettings.aiBotTone) {
      setToneConfig(normalizeChatBotTone(siteSettings.aiBotTone));
    }
    if (Array.isArray(siteSettings.aiBotCommentRules)) {
      setCommentRules(normalizeCommentRules(siteSettings.aiBotCommentRules));
    }
  }, [siteSettings]);

  // §3 Unsaved-leave browser warning
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  const flashBanner = useCallback((type: 'ok' | 'err', text: string) => {
    setBanner({ type, text });
    window.setTimeout(() => {
      setBanner((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  }, []);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const [data, keyMap] = await Promise.all([
        Promise.race([
          fetchChatBotOverview({ from: dateFrom, to: dateTo }),
          new Promise<never>((_resolve, reject) =>
            window.setTimeout(() => reject(new Error('chatbot_overview_timeout')), 3500)
          ),
        ]),
        fetchAiAssistantKeyStatus().catch(() => ({} as Record<string, AiProviderKeyStatus>)),
      ]);
      if (keyMap && Object.keys(keyMap).length > 0) {
        setAiKeyStatuses(keyMap);
        writeAiKeyStatusSnapshot(keyMap);
      }
      let resolvedData = data;
      const incomingBrains = Array.isArray(data.brains) ? data.brains : [];
      if (incomingBrains.length < AI_ENGINE_LIST.length) {
        const activeEngineProvider =
          data.activeEngine?.activeProvider ||
          getEngineMeta(siteSettings.aiBotActiveBrainId || siteSettings.aiAssistantSettings?.provider).key;
        const normalizedBrains: AiBrainConfig[] = AI_ENGINE_LIST.map((spec) => {
          const existing = incomingBrains.find(
            (b) => b.id === spec.brainId || getEngineMeta(b.provider || b.id).key === spec.key
          );
          if (existing) return existing;
          const st: any =
            (keyMap as Record<string, any>)[spec.key] ||
            (keyMap as Record<string, any>)[spec.frontendKey] ||
            {};
          const isBuiltIn = spec.isBuiltIn;
          const isOff = Boolean(spec.isOff);
          const hasKey = Boolean(
            (st.hasKey || st.configured) &&
              String(st.maskedKey || '').trim() !== 'Built-in KenaX engine'
          );
          const isConnected = isOff ? true : spec.isWidget ? Boolean(st.connected) : hasKey;
          const isActive = activeEngineProvider === spec.key;
          return {
            id: spec.brainId,
            providerKey: spec.frontendKey,
            name: spec.labelBn,
            shortLabel: spec.shortLabel,
            provider: spec.key,
            connectionMethod: isOff ? 'none' : spec.isWidget ? 'widget' : 'api_key',
            model: String(st.model || spec.defaultModel),
            models: spec.models,
            baseUrl: String(st.baseUrl || ''),
            isConnected,
            isOff,
            isActive,
            canActivate: isConnected,
            hasKey,
            keyStatus: st.keyStatus || (isOff ? 'off' : hasKey ? 'saved' : isBuiltIn ? 'builtin' : spec.isWidget ? 'not_connected' : 'missing'),
            maskedKey: String(st.maskedKey || ''),
            lastTestedAt: st.lastTestedAt || st.updatedAt || undefined,
            lastTestOk: typeof st.lastTestOk === 'boolean' ? st.lastTestOk : isConnected,
            lastTestMessage: st.lastTestMessage || (isConnected ? `${spec.labelBn} সংযুক্ত` : `${spec.labelBn} প্রস্তুত নয়`),
            isBuiltIn,
            createdAt: st.updatedAt || '',
            updatedAt: st.updatedAt || '',
          };
        });
        resolvedData = {
          ...data,
          brains: normalizedBrains,
          connectedCount: normalizedBrains.filter((b) => !b.isOff && b.isConnected).length,
        };
      }
      setOverview(resolvedData);
      writeChatBotOverviewSnapshot(resolvedData);
      const chosen =
        resolvedData.brains.find((b) => b.isActive) ||
        resolvedData.brains.find((b) => b.id === siteSettings.aiBotActiveBrainId) ||
        resolvedData.brains.find((b) => b.isConnected) ||
        resolvedData.brains[0];
      if (chosen?.id && !dirtyRef.current) {
        setDraft((prev) => {
          if (prev.aiBotActiveBrainId === chosen.id) return prev;
          const synced = { ...prev, aiBotActiveBrainId: chosen.id };
          setSavedSnapshot(JSON.stringify(synced));
          return synced;
        });
      }
      saveChatBotRuntimeSnapshot({
        brains: resolvedData.brains,
        connectedCount: resolvedData.connectedCount,
        activeBrainId: chosen?.id,
        lastTestedAt: chosen?.lastTestedAt,
        lastTestOk: chosen?.lastTestOk,
        lastTestMessage: chosen?.lastTestMessage,
      }).catch(() => {});
    } catch {
      const [runtimeSnapshot, intSummary, keyMap] = await Promise.all([
        loadChatBotRuntimeSnapshot().catch(() => null),
        fetchIntegrationsSummary().catch(() => null),
        fetchAiAssistantKeyStatus().catch(() => ({})),
      ]);
      if (keyMap && Object.keys(keyMap).length > 0) {
        setAiKeyStatuses(keyMap as Record<string, AiProviderKeyStatus>);
        writeAiKeyStatusSnapshot(keyMap as Record<string, AiProviderKeyStatus>);
      }
      const geminiItem = intSummary?.integrations?.find((i) => i.id === 'gemini');
      const geminiKeySaved = Boolean((keyMap as Record<string, any>)?.gemini?.configured);
      const geminiConnectedFromHub =
        geminiKeySaved ||
        Boolean(
          geminiItem &&
            !geminiItem.disconnected &&
            (geminiItem.status === 'connected' || geminiItem.secretMeta?.apiKey?.configured)
        );
      const fallback = buildUnifiedBotOverviewFallback({
        siteSettings,
        orders,
        runtimeSnapshot,
        geminiConnectedFromHub,
      });
      setOverview(fallback);
      writeChatBotOverviewSnapshot(fallback);
    } finally {
      setLoadingOverview(false);
    }
  }, [dateFrom, dateTo, siteSettings, orders]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  // Single source of truth for unanswered count (subtab badge = Unanswered = Knowledge = Bot Orders)
  useEffect(() => {
    let active = true;
    const refreshTruth = async () => {
      try {
        const list = await fetchActiveUnansweredTruth();
        if (!active) return;
        setUnansweredTruthCount(list.length);
      } catch {
        // Keep null if initial fetch failed — never flash a stale/wrong count
      }
    };
    void refreshTruth();

    const onTruthUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ count?: number }>).detail;
      if (typeof detail?.count === 'number' && Number.isFinite(detail.count)) {
        setUnansweredTruthCount(Math.max(0, detail.count));
      } else {
        void refreshTruth();
      }
    };
    const onUnified = () => {
      void refreshTruth();
    };
    window.addEventListener(UNANSWERED_TRUTH_UPDATED_EVENT, onTruthUpdated);
    window.addEventListener(CHATBOT_UNIFIED_UPDATED_EVENT, onUnified);
    return () => {
      active = false;
      window.removeEventListener(UNANSWERED_TRUTH_UPDATED_EVENT, onTruthUpdated);
      window.removeEventListener(CHATBOT_UNIFIED_UPDATED_EVENT, onUnified);
    };
  }, []);

  // Auto-scroll active subtab pill into view on mobile
  useEffect(() => {
    activeTabBtnRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'nearest',
      block: 'nearest',
    });
  }, [activeSubTab]);

  useEffect(() => {
    const onUpdated = () => {
      loadOverview();
    };
    window.addEventListener(AI_BRAINS_UPDATED_EVENT, onUpdated);
    window.addEventListener(CHATBOT_UNIFIED_UPDATED_EVENT, onUpdated);
    return () => {
      window.removeEventListener(AI_BRAINS_UPDATED_EVENT, onUpdated);
      window.removeEventListener(CHATBOT_UNIFIED_UPDATED_EVENT, onUpdated);
    };
  }, [loadOverview]);

  const brains: AiBrainConfig[] = overview?.brains || [];
  const connectedBrains = useMemo(() => brains.filter((b) => b.isConnected), [brains]);
  const activeBrain: AiBrainConfig | null = useMemo(() => {
    const activeFromServer = brains.find((b) => b.isActive);
    if (activeFromServer) return activeFromServer;
    const chosen = brains.find((b) => b.id === draft.aiBotActiveBrainId);
    if (chosen) return chosen;
    return connectedBrains[0] || brains[0] || null;
  }, [brains, connectedBrains, draft.aiBotActiveBrainId]);

  const retention: ChatBotRetentionConfig = overview?.retention || DEFAULT_RETENTION_CONFIG;
  const storeChannels = useMemo(() => resolveStoreProfileChannels(siteSettings), [siteSettings]);

  const clientTestOrders = useMemo(
    () => (orders || []).filter((o) => isTestOrderRecord(o)),
    [orders]
  );

  const testDataCounts = useMemo(() => {
    const serverOrderIds = overview?.testSummary?.testOrderIds || [];
    const uniqueOrderIds = new Set<string>([
      ...serverOrderIds,
      ...clientTestOrders.map((o) => o.id),
    ]);
    return {
      conversations: overview?.testSummary?.testConversations || 0,
      orders: uniqueOrderIds.size,
      unanswered: overview?.testSummary?.testUnanswered || 0,
      memories:
        overview?.memoryCount ??
        overview?.testSummary?.memoryCount ??
        overview?.testSummary?.testMemories ??
        0,
    };
  }, [overview, clientTestOrders]);

  // §2 Real live connection test (server AI brain + storefront client rule/catalog fallback probe)
  const handleRunConnectionTest = async () => {
    if (!activeBrain) return;
    setTestingConnection(true);
    try {
      const res = await testAdminAiBrain(activeBrain.id, true);
      if (!res.unavailable) {
        await loadOverview();
        if (res.ok) {
          flashBanner('ok', `${activeBrain.name}: ${res.message}`);
        } else {
          flashBanner('err', `${activeBrain.name}: ${res.message}`);
        }
        return;
      }

      const probeRes = await runClientStorefrontBotProbe({
        siteSettings,
        products,
        activeBrain,
      });
      await loadOverview();
      if (probeRes.ok) {
        flashBanner('ok', `${activeBrain.name}: ${probeRes.message}`);
      } else {
        flashBanner('err', `${activeBrain.name}: ${probeRes.message}`);
      }
    } catch (err: any) {
      flashBanner('err', err?.message || 'কানেকশন টেস্ট ব্যর্থ হয়েছে');
    } finally {
      setTestingConnection(false);
    }
  };

  const handleActivateEngine = async (
    provider: string,
    model: string
  ): Promise<{ ok: boolean; message?: string }> => {
    const spec = getEngineMeta(provider);
    setActivatingEngineId(spec.brainId);
    try {
      const res = await activateAiEngineApi({
        provider: spec.key,
        model,
      });
      if (!res.ok) {
        const msg = res.message || `${spec.labelBn} সক্রিয় করা যায়নি`;
        flashBanner('err', msg);
        return { ok: false, message: msg };
      }
      const nextBrainId = res.activeEngine?.activeBrainId || spec.brainId;
      const nextEnabled = spec.key !== 'off';
      const rotKey = getRotationKeyForEngine(spec.key);
      const nextEngineEnabled: EngineEnabledMap = rotKey
        ? { ...normalizeEngineEnabled(draft.engineEnabled), [rotKey]: true }
        : normalizeEngineEnabled(draft.engineEnabled);
      setDraft((prev) => {
        const synced = {
          ...prev,
          aiBotEnabled: nextEnabled,
          aiBotActiveBrainId: nextBrainId,
          engineEnabled: nextEngineEnabled,
        };
        setSavedSnapshot(JSON.stringify(synced));
        return synced;
      });
      await onUpdateSettings({
        ...siteSettings,
        aiBotEnabled: nextEnabled,
        aiBotActiveBrainId: nextBrainId,
        engineEnabled: nextEngineEnabled,
        aiAssistantSettings: {
          enabled: nextEnabled,
          provider: spec.frontendKey,
          model: res.activeEngine?.activeModel || model,
          assistantName: siteSettings.aiAssistantSettings?.assistantName || draft.aiBotName,
          welcomeMessage:
            siteSettings.aiAssistantSettings?.welcomeMessage || draft.aiBotWelcomeMessage || '',
          systemPrompt: siteSettings.aiAssistantSettings?.systemPrompt ?? draft.aiBotPrompt,
          knowledgeBase: siteSettings.aiAssistantSettings?.knowledgeBase || '',
          temperature: siteSettings.aiAssistantSettings?.temperature ?? 0.4,
          maxTokens: siteSettings.aiAssistantSettings?.maxTokens ?? 700,
          imageUnderstanding: siteSettings.aiAssistantSettings?.imageUnderstanding ?? false,
          productRecommendations: siteSettings.aiAssistantSettings?.productRecommendations ?? true,
          autoEscalateHuman: siteSettings.aiAssistantSettings?.autoEscalateHuman ?? true,
          typingIndicator: siteSettings.aiAssistantSettings?.typingIndicator ?? true,
          autoReplyOnStorefront: nextEnabled && siteSettings.aiAssistantSettings?.autoReplyOnStorefront !== false,
          customApiEndpoint: siteSettings.aiAssistantSettings?.customApiEndpoint,
        },
      });
      await saveChatBotSettingsApi({
        aiBotEnabled: nextEnabled,
        aiBotActiveBrainId: nextBrainId,
        engineEnabled: nextEngineEnabled,
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
      await loadOverview();
      const okMsg = res.message || `${spec.labelBn} এখন সক্রিয় ইঞ্জিন`;
      flashBanner('ok', okMsg);
      return { ok: true, message: okMsg };
    } catch (err: any) {
      const errMsg = err?.message || 'ইঞ্জিন পরিবর্তন ব্যর্থ হয়েছে';
      flashBanner('err', errMsg);
      return { ok: false, message: errMsg };
    } finally {
      setActivatingEngineId(null);
    }
  };

  const handleToggleEngineEnabled = async (
    targetKey: AiRotationEngineKey,
    nextEnabled: boolean
  ): Promise<{ ok: boolean; error?: string }> => {
    const currentEnabled = normalizeEngineEnabled(draft.engineEnabled);
    const isGlobalOffMode =
      draft.aiBotEnabled === false ||
      draft.aiBotActiveBrainId === 'brain-off' ||
      Boolean(overview?.activeEngine?.isOff);

    const guard = canToggleEngineEnabled(currentEnabled, targetKey, nextEnabled, {
      isGlobalOffMode,
    });
    if (!guard.allowed) {
      const msg = guard.message || 'কমপক্ষে একটি ইঞ্জিন চালু রাখুন';
      flashBanner('err', msg);
      return { ok: false, error: msg };
    }

    const prevDraft = draft;
    const prevSavedSnapshot = savedSnapshot;
    const nextEngineEnabled: EngineEnabledMap = {
      ...currentEnabled,
      [targetKey]: nextEnabled,
    };

    const xadikSnap = readXadikHandshakeSnapshot();
    const candidateEngines = AI_ENGINE_LIST.map((spec) => {
      const found = brains.find(
        (b) => b.id === spec.brainId || getEngineMeta(b.provider || b.id).key === spec.key
      );
      const ks =
        aiKeyStatuses[spec.key] ||
        aiKeyStatuses[spec.frontendKey] ||
        aiKeyStatuses[spec.brainId];
      const isConnected = isEngineTruthfullyConnected(spec.key, {
        brain: found,
        keyStatus: ks,
        xadikSnapConnected: Boolean(spec.isWidget && xadikSnap?.connected),
      });
      const cooldownRemainingMs = resolveEngineCooldownRemainingMs(spec.key, {
        brain: found,
        keyStatus: ks,
        cooldownsMap: overview?.cooldowns,
      });
      return {
        registryKey: spec.key,
        brainId: spec.brainId,
        isConnected,
        isOff: Boolean(spec.isOff),
        cooldownRemainingMs,
        quotaExhausted: Boolean(found?.quotaExhausted || ks?.quotaExhausted),
      };
    });

    const currentEffectiveKey = resolveEffectiveActiveEngineKey({
      engines: candidateEngines,
      engineEnabled: currentEnabled,
      isGlobalOffMode,
      preferredActiveKey: getEngineMeta(
        overview?.activeEngine?.activeProvider ||
          activeBrain?.provider ||
          draft.aiBotActiveBrainId
      ).key,
    });

    const nextEffectiveKey = !isGlobalOffMode
      ? resolveEffectiveActiveEngineKey({
          engines: candidateEngines,
          engineEnabled: nextEngineEnabled,
          isGlobalOffMode: false,
          preferredActiveKey:
            currentEffectiveKey && !getRotationKeyForEngine(currentEffectiveKey)
              ? currentEffectiveKey
              : undefined,
        })
      : 'off';

    const nextActiveSpec =
      nextEffectiveKey && nextEffectiveKey !== 'off'
        ? getEngineMeta(nextEffectiveKey)
        : null;
    const activeNeedsMove =
      !isGlobalOffMode &&
      nextActiveSpec &&
      nextActiveSpec.key !== currentEffectiveKey;
    const nextActiveBrainId = activeNeedsMove
      ? nextActiveSpec.brainId
      : draft.aiBotActiveBrainId;

    setTogglingEngineKey(targetKey);
    const optimisticDraft: SettingsDraft = {
      ...draft,
      engineEnabled: nextEngineEnabled,
      aiBotActiveBrainId: nextActiveBrainId,
    };
    setDraft(optimisticDraft);
    setSavedSnapshot((prevSnap) => {
      try {
        const parsed = JSON.parse(prevSnap);
        return JSON.stringify({
          ...parsed,
          engineEnabled: nextEngineEnabled,
          ...(activeNeedsMove ? { aiBotActiveBrainId: nextActiveBrainId } : {}),
        });
      } catch {
        return JSON.stringify(optimisticDraft);
      }
    });

    try {
      const nowIso = new Date().toISOString();
      const nextSettings: SiteSettings = {
        ...siteSettings,
        engineEnabled: nextEngineEnabled,
        aiBotActiveBrainId: nextActiveBrainId,
        ...(activeNeedsMove && nextActiveSpec
          ? {
              aiAssistantSettings: {
                enabled: siteSettings.aiAssistantSettings?.enabled ?? true,
                provider: nextActiveSpec.frontendKey,
                model:
                  draft.aiBotProfiles[nextActiveSpec.brainId]?.model ||
                  nextActiveSpec.defaultModel,
                assistantName:
                  siteSettings.aiAssistantSettings?.assistantName || draft.aiBotName,
                welcomeMessage:
                  siteSettings.aiAssistantSettings?.welcomeMessage ||
                  draft.aiBotWelcomeMessage ||
                  '',
                systemPrompt:
                  siteSettings.aiAssistantSettings?.systemPrompt ?? draft.aiBotPrompt,
                knowledgeBase: siteSettings.aiAssistantSettings?.knowledgeBase || '',
                temperature: siteSettings.aiAssistantSettings?.temperature ?? 0.4,
                maxTokens: siteSettings.aiAssistantSettings?.maxTokens ?? 700,
                imageUnderstanding:
                  siteSettings.aiAssistantSettings?.imageUnderstanding ?? false,
                productRecommendations:
                  siteSettings.aiAssistantSettings?.productRecommendations ?? true,
                autoEscalateHuman:
                  siteSettings.aiAssistantSettings?.autoEscalateHuman ?? true,
                typingIndicator:
                  siteSettings.aiAssistantSettings?.typingIndicator ?? true,
                autoReplyOnStorefront:
                  siteSettings.aiAssistantSettings?.autoReplyOnStorefront !== false,
                customApiEndpoint:
                  siteSettings.aiAssistantSettings?.customApiEndpoint,
              },
            }
          : {}),
      };

      await onUpdateSettings(nextSettings);
      await saveChatBotSettingsApi({
        engineEnabled: nextEngineEnabled,
        aiBotActiveBrainId: nextActiveBrainId,
        updatedAt: nowIso,
      }).catch(() => {});

      if (activeNeedsMove && nextActiveSpec) {
        const nextModel =
          draft.aiBotProfiles[nextActiveSpec.brainId]?.model ||
          nextActiveSpec.defaultModel;
        await activateAiEngineApi({
          provider: nextActiveSpec.key,
          model: nextModel,
        }).catch(() => {});
        await loadOverview().catch(() => {});
      }

      const engineLabel = ROTATION_ENGINE_META[targetKey].displayName;
      flashBanner(
        'ok',
        nextEnabled
          ? `${engineLabel} চালু করা হয়েছে`
          : activeNeedsMove && nextActiveSpec
            ? `${engineLabel} বন্ধ করা হয়েছে · সক্রিয় এখন ${nextActiveSpec.labelBn}`
            : `${engineLabel} বন্ধ করা হয়েছে`
      );
      return { ok: true };
    } catch (err: any) {
      setDraft(prevDraft);
      setSavedSnapshot(prevSavedSnapshot);
      const errMsg = err?.message || 'ইঞ্জিন টগল সংরক্ষণ করা যায়নি';
      flashBanner('err', errMsg);
      return { ok: false, error: errMsg };
    } finally {
      setTogglingEngineKey(null);
    }
  };

  const handleDeleteEngineConnection = async (
    providerKey: string
  ): Promise<{ ok: boolean; error?: string; message?: string }> => {
    try {
      const res = await deleteAiEngineConnection(providerKey);
      if (!res.ok) {
        const msg = res.error || 'সংযোগ মুছে ফেলা যায়নি';
        flashBanner('err', msg);
        return { ok: false, error: msg };
      }
      await loadOverview().catch(() => {});
      const okMsg = res.message || 'সংযোগ মুছে ফেলা হয়েছে';
      flashBanner('ok', okMsg);
      return { ok: true, message: okMsg };
    } catch (err: any) {
      const msg = err?.message || 'সংযোগ মুছে ফেলা যায়নি';
      flashBanner('err', msg);
      return { ok: false, error: msg };
    }
  };

  // §3 Single Save for Settings (persists to Firestore AND Worker + XADIK sync when active)
  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const nowIso = new Date().toISOString();
      const activeSpec = getEngineMeta(activeBrain?.provider || draft.aiBotActiveBrainId);
      const activeProfile = draft.aiBotProfiles[activeSpec.brainId];
      const nextName =
        activeProfile?.botNameOverride?.trim() ||
        draft.aiBotName.trim() ||
        'KenaX AI Assistant';
      const nextWelcome =
        activeProfile?.greeting !== undefined
          ? activeProfile.greeting
          : draft.aiBotWelcomeMessage;
      const nextPersona =
        activeProfile?.personaPrompt !== undefined
          ? activeProfile.personaPrompt
          : draft.aiBotPrompt;
      const nextAllowOrdering =
        typeof activeProfile?.allowOrdering === 'boolean'
          ? activeProfile.allowOrdering
          : draft.aiBotAllowOrdering;
      const nextShowExactStock =
        typeof activeProfile?.showExactStock === 'boolean'
          ? activeProfile.showExactStock
          : draft.aiBotShowExactStock;
      const nextLanguage = activeProfile?.language || 'bn';
      const nextTemplates = {
        ...DEFAULT_ENGINE_TEMPLATE_TABS,
        ...(activeProfile?.templateTabs || {}),
      };
      const compiledSystemPrompt = [
        nextPersona.trim(),
        `[অভ্যর্থনা]: ${nextTemplates.greeting}`,
        `[ডেলিভারি]: ${nextTemplates.delivery}`,
        `[পেমেন্ট]: ${nextTemplates.payment}`,
        `[অর্ডার ফ্লো]: ${nextTemplates.orderFlow}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const nextEnabled = activeSpec.key === 'off' ? false : draft.aiBotEnabled;
      const nextEngineEnabled = normalizeEngineEnabled(draft.engineEnabled);
      const nextCustomEngines = normalizeCustomAiEngines(draft.customAiEngines);
      const nextChannelRouting = normalizeAiChannelRouting(draft.aiChannelRouting, [
        { id: 'xadik_ai' },
        { id: 'gemini' },
        { id: 'kenax' },
        ...nextCustomEngines.map((e) => ({ id: e.id })),
      ]);
      const nextSettings: SiteSettings = {
        ...siteSettings,
        aiBotEnabled: nextEnabled,
        aiBotAllowOrdering: nextAllowOrdering,
        aiBotShowExactStock: nextShowExactStock,
        aiBotName: nextName,
        aiBotWelcomeMessage: nextWelcome,
        aiBotPrompt: nextPersona,
        aiBotWorkingHours: draft.aiBotWorkingHours,
        aiBotAutoHandover: normalizeAutoHandoverConfig(draft.aiBotAutoHandover),
        aiBotActiveBrainId: draft.aiBotActiveBrainId,
        aiBotProfiles: draft.aiBotProfiles,
        engineEnabled: nextEngineEnabled,
        customAiEngines: nextCustomEngines,
        aiChannelRouting: nextChannelRouting,
        aiBotPromptLastSavedAt: nowIso,
        aiAssistantSettings: {
          enabled: nextEnabled,
          provider: activeSpec.frontendKey,
          model: activeProfile?.model || activeBrain?.model || activeSpec.defaultModel,
          assistantName: nextName,
          welcomeMessage: nextWelcome,
          systemPrompt: compiledSystemPrompt,
          knowledgeBase: siteSettings.aiAssistantSettings?.knowledgeBase || '',
          temperature: siteSettings.aiAssistantSettings?.temperature ?? 0.4,
          maxTokens: siteSettings.aiAssistantSettings?.maxTokens ?? 700,
          imageUnderstanding: siteSettings.aiAssistantSettings?.imageUnderstanding ?? false,
          productRecommendations: siteSettings.aiAssistantSettings?.productRecommendations ?? true,
          autoEscalateHuman: siteSettings.aiAssistantSettings?.autoEscalateHuman ?? true,
          typingIndicator: siteSettings.aiAssistantSettings?.typingIndicator ?? true,
          autoReplyOnStorefront: nextEnabled && siteSettings.aiAssistantSettings?.autoReplyOnStorefront !== false,
          customApiEndpoint: siteSettings.aiAssistantSettings?.customApiEndpoint,
        },
      };
      await onUpdateSettings(nextSettings);
      await saveChatBotSettingsApi({
        aiBotEnabled: nextEnabled,
        aiBotAllowOrdering: nextAllowOrdering,
        aiBotShowExactStock: nextShowExactStock,
        aiBotName: nextName,
        aiBotWelcomeMessage: nextWelcome,
        aiBotPrompt: compiledSystemPrompt,
        systemPrompt: compiledSystemPrompt,
        language: nextLanguage,
        aiBotWorkingHours: draft.aiBotWorkingHours,
        aiBotAutoHandover: normalizeAutoHandoverConfig(draft.aiBotAutoHandover),
        aiBotActiveBrainId: draft.aiBotActiveBrainId,
        aiBotProfiles: draft.aiBotProfiles,
        engineEnabled: nextEngineEnabled,
        customAiEngines: nextCustomEngines,
        aiChannelRouting: nextChannelRouting,
        profileTemplates: nextTemplates,
        knowledgeBase: siteSettings.aiAssistantSettings?.knowledgeBase || '',
        updatedAt: nowIso,
      }).catch(() => {});
      setSavedSnapshot(JSON.stringify(draft));
      flashBanner('ok', 'চ্যাট বট সেটিংস সংরক্ষিত ও সিঙ্ক হয়েছে');
      return true;
    } catch (err: any) {
      flashBanner('err', err?.message || 'সেটিংস সংরক্ষণ ব্যর্থ হয়েছে');
      return false;
    } finally {
      setSavingSettings(false);
    }
  };

  // §4 Save Rules immediately to Firestore + Worker (+ XADIK sync when active)
  const handleUpdateRules = async (nextRules: ChatBotRule[]): Promise<boolean> => {
    setRules(nextRules);
    try {
      const nowIso = new Date().toISOString();
      await onUpdateSettings({
        ...siteSettings,
        chatBotRules: nextRules,
        aiBotOrderFlow: orderFlow,
      });
      await saveChatBotRulesApi({
        rules: nextRules,
        orderFlow,
        fallbackMessage,
        updatedAt: nowIso,
      }).catch(() => {});
      flashBanner('ok', 'রুল তালিকা সংরক্ষিত হয়েছে');
      return true;
    } catch {
      flashBanner('err', 'রুল সংরক্ষণ ব্যর্থ হয়েছে');
      return false;
    }
  };

  // §4 Save Order Flow edits
  const orderFlowSaveTimer = useRef<number | null>(null);
  const handleUpdateOrderFlow = (nextFlow: ChatBotOrderFlowConfig) => {
    setOrderFlow(nextFlow);
    if (orderFlowSaveTimer.current) {
      window.clearTimeout(orderFlowSaveTimer.current);
    }
    orderFlowSaveTimer.current = window.setTimeout(() => {
      Promise.all([
        Promise.resolve(
          onUpdateSettings({
            ...siteSettings,
            chatBotRules: rules,
            aiBotOrderFlow: nextFlow,
          })
        ),
        saveChatBotRulesApi({
          rules,
          orderFlow: nextFlow,
          fallbackMessage,
          updatedAt: new Date().toISOString(),
        }).catch(() => {}),
      ]).catch(() => {});
    }, 600);
  };

  const handleSaveOrderFlow = async (flowToSave?: ChatBotOrderFlowConfig): Promise<boolean> => {
    const nextFlow = flowToSave || orderFlow;
    setOrderFlow(nextFlow);
    setSavingOrderFlow(true);
    if (orderFlowSaveTimer.current) {
      window.clearTimeout(orderFlowSaveTimer.current);
      orderFlowSaveTimer.current = null;
    }
    try {
      const nowIso = new Date().toISOString();
      await onUpdateSettings({
        ...siteSettings,
        chatBotRules: rules,
        aiBotOrderFlow: nextFlow,
      });
      await saveChatBotRulesApi({
        rules,
        orderFlow: nextFlow,
        fallbackMessage,
        updatedAt: nowIso,
      }).catch(() => {});
      flashBanner('ok', 'অর্ডার ফ্লো টেমপ্লেট সংরক্ষিত হয়েছে');
      return true;
    } catch {
      flashBanner('err', 'অর্ডার ফ্লো সংরক্ষণ ব্যর্থ হয়েছে');
      return false;
    } finally {
      setSavingOrderFlow(false);
    }
  };

  // §7 Save Editable Generic Fallback Message
  const handleSaveFallbackMessage = async () => {
    setSavingFallback(true);
    try {
      const nowIso = new Date().toISOString();
      await onUpdateSettings({
        ...siteSettings,
        aiBotFallbackMessage: fallbackMessage,
      });
      await saveChatBotRulesApi({
        rules,
        orderFlow,
        fallbackMessage,
        updatedAt: nowIso,
      }).catch(() => {});
      flashBanner('ok', 'ফলব্যাক মেসেজ সংরক্ষিত হয়েছে');
    } catch {
      flashBanner('err', 'ফলব্যাক মেসেজ সংরক্ষণ ব্যর্থ হয়েছে');
    } finally {
      setSavingFallback(false);
    }
  };

  // §1A Purge ALL Bot Test Data (conversations, memories, unanswered) — NEVER deletes any store orders
  const handlePurgeAllTestData = async () => {
    setPurgingTestData(true);
    try {
      const serverRes = await purgeAllChatBotTestDataApi();
      await loadOverview();
      flashBanner(
        'ok',
        `চ্যাটবট টেস্ট ডেটা মুছে ফেলা হয়েছে (${serverRes.removedConversations} চ্যাট, ${serverRes.removedMemories} মেমরি, ${serverRes.removedUnanswered} উত্তর হয়নি — কোনো অর্ডার মোছা হয়নি)`
      );
    } catch (err: any) {
      flashBanner('err', err?.message || 'টেস্ট ডেটা মুছতে ব্যর্থ');
    } finally {
      setPurgingTestData(false);
    }
  };

  const handleSaveQuickReplies = useCallback(
    async (nextList: ChatBotQuickReply[]): Promise<boolean> => {
      try {
        const saved = await saveQuickRepliesShared(nextList, {
          siteSettings,
          onUpdateSettings,
          updatedBy: currentStaff?.name || currentStaff?.email,
        });
        setQuickReplies(saved);
        flashBanner('ok', 'কুইক রিপ্লাই তালিকা সংরক্ষিত হয়েছে');
        return true;
      } catch {
        flashBanner('err', 'কুইক রিপ্লাই সংরক্ষণ ব্যর্থ হয়েছে');
        return false;
      }
    },
    [siteSettings, onUpdateSettings, currentStaff, flashBanner]
  );

  const handleSaveToneConfig = useCallback(
    async (nextTone: ChatBotToneConfig): Promise<boolean> => {
      const normalized = normalizeChatBotTone(nextTone);
      setToneConfig(normalized);
      try {
        const nowIso = new Date().toISOString();
        await onUpdateSettings({
          ...siteSettings,
          aiBotTone: normalized,
        });
        await Promise.allSettled([
          saveChatBotSettingsApi({
            aiBotTone: normalized,
            updatedAt: nowIso,
          }),
          saveChatBotRulesApi({
            rules,
            orderFlow,
            fallbackMessage,
            commentRules,
            aiBotTone: normalized,
            updatedAt: nowIso,
          }),
        ]);
        flashBanner('ok', 'কথা বলার ধরন সংরক্ষিত হয়েছে');
        return true;
      } catch {
        flashBanner('err', 'কথা বলার ধরন সংরক্ষণ ব্যর্থ হয়েছে');
        return false;
      }
    },
    [siteSettings, onUpdateSettings, rules, orderFlow, fallbackMessage, commentRules, flashBanner]
  );

  const handleSaveCommentRules = useCallback(
    async (nextCommentRules: ChatBotCommentRule[]): Promise<boolean> => {
      const cleaned = normalizeCommentRules(nextCommentRules);
      setCommentRules(cleaned);
      try {
        const nowIso = new Date().toISOString();
        await onUpdateSettings({
          ...siteSettings,
          aiBotCommentRules: cleaned,
        });
        await Promise.allSettled([
          saveChatBotRulesApi({
            rules,
            orderFlow,
            fallbackMessage,
            commentRules: cleaned,
            aiBotTone: toneConfig,
            updatedAt: nowIso,
          }),
          saveChatBotSettingsApi({
            aiBotCommentRules: cleaned,
            updatedAt: nowIso,
          }),
        ]);
        flashBanner('ok', 'কমেন্ট রুল সংরক্ষিত হয়েছে');
        return true;
      } catch {
        flashBanner('err', 'কমেন্ট রুল সংরক্ষণ ব্যর্থ হয়েছে');
        return false;
      }
    },
    [siteSettings, onUpdateSettings, rules, orderFlow, fallbackMessage, toneConfig, flashBanner]
  );

  const openQuickReplySettings = useCallback(() => {
    if (mode === 'inbox' && onNavigateToBotManagement) {
      onNavigateToBotManagement({
        tab: 'settings',
        settingsSection: 'rules',
        rulesSection: 'quickReplies',
      });
      return;
    }
    setRequestedRulesSection('quickReplies');
    if (activeSubTab === 'settings' && settingsSubSection === 'engine' && hasUnsavedChanges) {
      setPendingTabSwitch({ kind: 'settings-section', section: 'rules' });
      return;
    }
    setActiveSubTab('settings');
    setSettingsSubSection('rules');
  }, [mode, onNavigateToBotManagement, activeSubTab, settingsSubSection, hasUnsavedChanges]);

  const requestTabChange = (nextTab: BotManagementTabKey) => {
    if (nextTab === activeSubTab) return;
    if (activeSubTab === 'settings' && settingsSubSection === 'engine' && hasUnsavedChanges) {
      setPendingTabSwitch({ kind: 'tab', tab: nextTab });
      return;
    }
    setActiveSubTab(nextTab);
  };

  const requestSettingsSectionChange = (nextSection: SettingsSubSectionKey) => {
    if (nextSection === settingsSubSection) return;
    if (settingsSubSection === 'engine' && hasUnsavedChanges) {
      setPendingTabSwitch({ kind: 'settings-section', section: nextSection });
      return;
    }
    setSettingsSubSection(nextSection);
  };

  const requestBackToInbox = () => {
    if (activeSubTab === 'settings' && settingsSubSection === 'engine' && hasUnsavedChanges) {
      setPendingTabSwitch({ kind: 'inbox' });
      return;
    }
    onBackToInbox?.(null);
  };

  const applyPendingNavigation = (target: PendingNavigationTarget) => {
    if (target.kind === 'tab') {
      setActiveSubTab(target.tab);
    } else if (target.kind === 'settings-section') {
      setActiveSubTab('settings');
      setSettingsSubSection(target.section);
    } else {
      onBackToInbox?.(null);
    }
  };

  const handleOpenConversation = (convId: string) => {
    setOpenConversationId(convId);
    if (mode === 'management' && onBackToInbox) {
      onBackToInbox(convId);
    }
  };

  const liveProductsCount = useMemo(
    () => (products || []).filter((p) => p && (p as any).status !== 'draft').length,
    [products]
  );

  const handleSaveReplyKeyPool = useCallback(
    async (nextPool: ReplyKeyPoolEntry[]): Promise<boolean> => {
      try {
        const sanitized = normalizeReplyKeyPool(nextPool);
        const nowIso = new Date().toISOString();
        await onUpdateSettings({
          ...siteSettings,
          replyKeyPool: sanitized,
        });
        await Promise.allSettled([
          saveChatBotSettingsApi({
            replyKeyPool: sanitized,
            updatedAt: nowIso,
          } as any),
        ]);
        return true;
      } catch {
        flashBanner('err', 'রিপ্লাই কী পুল সংরক্ষণ ব্যর্থ হয়েছে');
        return false;
      }
    },
    [siteSettings, onUpdateSettings, flashBanner]
  );

  const handleSaveMessengerButtons = useCallback(
    async (nextConfig: MessengerButtonsConfig): Promise<boolean> => {
      try {
        const nowIso = new Date().toISOString();
        const sanitized = sanitizeMessengerButtonsForSave(
          nextConfig,
          siteSettings.messengerButtons,
          {
            updatedBy: currentStaff?.name || currentStaff?.email || 'Admin',
            nowIso,
          }
        );
        await onUpdateSettings({
          ...siteSettings,
          messengerButtons: sanitized,
        });
        await Promise.allSettled([
          saveChatBotSettingsApi({
            messengerButtons: sanitized,
            updatedAt: nowIso,
          } as any),
        ]);
        return true;
      } catch {
        flashBanner('err', 'Messenger বাটন সেটিংস সংরক্ষণ ব্যর্থ হয়েছে');
        return false;
      }
    },
    [siteSettings, onUpdateSettings, currentStaff, flashBanner]
  );

  const handleSaveButtonSets = useCallback(
    async (nextSets: import('../../types').SavedStaffButtonSet[]): Promise<boolean> => {
      try {
        const nowIso = new Date().toISOString();
        await onUpdateSettings({
          ...siteSettings,
          staffSavedButtonSets: nextSets,
        });
        await Promise.allSettled([
          saveChatBotSettingsApi({
            staffSavedButtonSets: nextSets,
            updatedAt: nowIso,
          } as any),
        ]);
        return true;
      } catch {
        flashBanner('err', 'বাটন সেট সংরক্ষণ ব্যর্থ হয়েছে');
        return false;
      }
    },
    [siteSettings, onUpdateSettings, flashBanner]
  );

  const handleSaveAutoButtonRules = useCallback(
    async (
      nextRules: Record<
        import('../../types').AutoButtonRuleCategory,
        import('../../types').AutoButtonRuleConfig
      >
    ): Promise<boolean> => {
      try {
        const nowIso = new Date().toISOString();
        await onUpdateSettings({
          ...siteSettings,
          autoButtonRules: nextRules,
        });
        await Promise.allSettled([
          saveChatBotSettingsApi({
            autoButtonRules: nextRules,
            updatedAt: nowIso,
          } as any),
        ]);
        flashBanner('ok', 'অটো-বাটন রুলস সংরক্ষিত হয়েছে');
        return true;
      } catch {
        flashBanner('err', 'অটো-বাটন রুলস সংরক্ষণ ব্যর্থ হয়েছে');
        return false;
      }
    },
    [siteSettings, onUpdateSettings, flashBanner]
  );

  const handleSaveNegotiationSettings = useCallback(
    async (
      nextNegotiation: ChatBotNegotiationConfig,
      nextConversationRules: ChatBotHumanConversationConfig
    ): Promise<boolean> => {
      try {
        const nowIso = new Date().toISOString();
        await onUpdateSettings({
          ...siteSettings,
          aiBotNegotiation: { ...nextNegotiation, updatedAt: nowIso },
          aiBotConversationRules: {
            ...nextConversationRules,
            naturalHumanTone: true,
            updatedAt: nowIso,
          },
        });
        await Promise.allSettled([
          saveChatBotSettingsApi({
            aiBotNegotiation: { ...nextNegotiation, updatedAt: nowIso },
            aiBotConversationRules: {
              ...nextConversationRules,
              naturalHumanTone: true,
              updatedAt: nowIso,
            },
            updatedAt: nowIso,
          } as any),
        ]);
        flashBanner('ok', 'দরদাম ও কথোপকথন সেটিংস সংরক্ষিত হয়েছে');
        return true;
      } catch {
        flashBanner('err', 'দরদাম সেটিংস সংরক্ষণ ব্যর্থ হয়েছে');
        return false;
      }
    },
    [siteSettings, onUpdateSettings, flashBanner]
  );

  const managementSubTabs: Array<{
    key: BotManagementTabKey;
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: number | null;
  }> = [
    { key: 'orders', label: 'বটের অর্ডার', icon: ShoppingBag },
    {
      key: 'unanswered',
      label: 'উত্তর হয়নি',
      icon: HelpCircle,
      badge: unansweredTruthCount,
    },
    { key: 'knowledge', label: 'জ্ঞান ভান্ডার', icon: BookOpen },
    { key: 'memory', label: 'মেমরি', icon: Brain },
    { key: 'settings', label: 'সেটিংস ও বট', icon: Sliders },
  ];

  const settingsSubSections: Array<{
    key: SettingsSubSectionKey;
    label: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { key: 'engine', label: 'বট ও ইঞ্জিন', icon: Sliders },
    { key: 'negotiation', label: 'দরদাম', icon: BadgePercent },
    { key: 'rules', label: 'রুল ও টেস্টার', icon: ListChecks },
  ];

  const feedbackBanner = banner && (
    <div
      className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
        banner.type === 'ok'
          ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-200'
          : 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-200'
      }`}
    >
      {banner.type === 'ok' ? (
        <CheckCircle2 className="w-4 h-4 shrink-0" />
      ) : (
        <AlertTriangle className="w-4 h-4 shrink-0" />
      )}
      <span>{banner.text}</span>
    </div>
  );

  // Prompt 134: Standalone Inbox — conversations + thread only, full height, NO 8-tab bar
  if (mode === 'inbox') {
    return (
      <div className="space-y-2 pb-1" data-no-translate="true">
        {feedbackBanner}
        <Suspense fallback={<AdminSectionSkeleton />}>
          <ChatBotConversationsPanel
            brains={brains}
            activeBrain={activeBrain}
            retention={retention}
            siteSettings={siteSettings}
            initialChannel={initialChannel}
            initialOpenConversationId={openConversationId}
            currentStaffName={currentStaff?.name || currentStaff?.email || 'Admin'}
            currentStaffId={currentStaff?.id}
            currentStaffEmail={currentStaff?.email}
            currentStaff={currentStaff}
            currentRole={currentRole}
            staffList={staffList}
            products={products}
            coupons={coupons}
            orders={orders}
            quickReplies={quickReplies}
            fullHeightMode
            unansweredTruthCount={unansweredTruthCount}
            onOpenBotManagement={
              onNavigateToBotManagement ? () => onNavigateToBotManagement() : undefined
            }
            onOpenQuickReplySettings={openQuickReplySettings}
            onRetentionUpdated={(nextRet) =>
              setOverview((prev) => (prev ? { ...prev, retention: nextRet } : prev))
            }
            onBlockIp={onBlockIp}
            onNavigateToCustomers={onNavigateToCustomers}
            onRefreshOverview={loadOverview}
            onSaveButtonSets={handleSaveButtonSets}
            onViewOrder={onViewOrder}
            onCreateOrderFromChat={onCreateOrderFromChat}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="space-y-3 sm:space-y-4 pb-6" data-no-translate="true">
      {feedbackBanner}

      {/* Management Header with clear Back to Inbox link */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-0.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            data-testid="bot-management-back-to-inbox-btn"
            onClick={requestBackToInbox}
            className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>ইনবক্সে ফিরুন</span>
          </button>
          <div className="min-w-0">
            <h1 className="text-[17px] sm:text-[18px] font-bold text-slate-900 dark:text-white leading-tight truncate">
              বট ব্যবস্থাপনা
            </h1>
            <p className="text-[12px] text-slate-500 dark:text-slate-400 truncate hidden sm:block">
              বটের অর্ডার, উত্তর হয়নি, জ্ঞান ভান্ডার, মেমরি ও সব সেটিংস এক জায়গায়
            </p>
          </div>
        </div>
      </div>

      {/* Sub-Navigation: 5 tabs in exact owner order, evenly distributed on desktop & scrollable on mobile */}
      <nav aria-label="বট ব্যবস্থাপনা বিভাগ" className="relative pt-0.5 pb-0.5">
        <div className="overflow-x-auto lg:overflow-visible scrollbar-none py-1 px-0.5 snap-x snap-proximity">
          <div className="inline-flex lg:flex lg:flex-wrap lg:w-full items-center gap-1.5 p-1.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] min-w-max lg:min-w-0">
            {managementSubTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeSubTab === tab.key;
              const showBadge = typeof tab.badge === 'number' && tab.badge > 0;
              return (
                <button
                  key={tab.key}
                  ref={isActive ? activeTabBtnRef : undefined}
                  type="button"
                  data-testid={`bot-mgmt-tab-${tab.key}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => requestTabChange(tab.key)}
                  className={`snap-start lg:flex-1 lg:justify-center min-h-[42px] lg:min-h-[40px] px-3.5 rounded-xl text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${
                    isActive
                      ? 'bg-[#0F766E] text-white font-semibold shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-white' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  />
                  <span>{tab.label}</span>
                  {showBadge && (
                    <span
                      className={`ml-0.5 inline-flex items-center justify-center min-w-[20px] h-[20px] px-1.5 rounded-full text-[11px] font-semibold leading-none tabular-nums shrink-0 ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-[#EA580C] text-white'
                      }`}
                    >
                      {toBnBadgeDigits(tab.badge as number)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        {/* Subtle scroll-edge fade hint on narrow screens only */}
        <div
          aria-hidden="true"
          className="lg:hidden pointer-events-none absolute top-1 bottom-1 right-0 w-7 bg-gradient-to-l from-[#F4F6FA] dark:from-slate-950 to-transparent"
        />
      </nav>

      {/* Main Content */}
      <Suspense fallback={<AdminSectionSkeleton />}>
        {activeSubTab === 'settings' && (
          <div className="w-full pt-1 pb-8 space-y-4">
            {/* Nested sub-section switcher inside সেটিংস ও বট: বট ও ইঞ্জিন | দরদাম | রুল ও টেস্টার */}
            <div
              role="tablist"
              aria-label="সেটিংস ও বট বিভাগ"
              className="overflow-x-auto scrollbar-none px-0.5"
            >
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-max">
                {settingsSubSections.map((sec) => {
                  const Icon = sec.icon;
                  const isActive = settingsSubSection === sec.key;
                  return (
                    <button
                      key={sec.key}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-testid={`bot-settings-section-${sec.key}`}
                      onClick={() => requestSettingsSectionChange(sec.key)}
                      className={`min-h-[36px] px-3.5 rounded-lg text-[13px] inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${
                        isActive
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 font-medium hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? 'text-[#0F766E] dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      />
                      <span>{sec.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {settingsSubSection === 'engine' && (
              <ChatBotSettingsPanel
                brains={brains}
                aiKeyStatuses={aiKeyStatuses}
                engineCooldowns={overview?.cooldowns}
                siteSettings={siteSettings}
                products={products}
                currentStaff={currentStaff}
                draft={draft}
                onChangeDraft={(updater) => setDraft((prev) => updater(prev))}
                hasUnsavedChanges={hasUnsavedChanges}
                saving={savingSettings}
                lastSavedAt={siteSettings.aiBotPromptLastSavedAt}
                onSaveAll={handleSaveSettings}
                onCancelChanges={() => {
                  const next = buildSettingsDraft(siteSettings);
                  setDraft(next);
                  setSavedSnapshot(JSON.stringify(next));
                }}
                onRunConnectionTest={handleRunConnectionTest}
                testingConnection={testingConnection}
                loadingOverview={loadingOverview}
                onNavigateToIntegration={onNavigateToIntegration}
                onRefreshOverview={loadOverview}
                testDataCounts={testDataCounts}
                purgingTestData={purgingTestData}
                onPurgeAllTestData={handlePurgeAllTestData}
                onActivateEngine={handleActivateEngine}
                activatingEngineId={activatingEngineId}
                onToggleEngineEnabled={handleToggleEngineEnabled}
                togglingEngineKey={togglingEngineKey}
                onDeleteEngineConnection={handleDeleteEngineConnection}
                onSaveReplyKeyPool={handleSaveReplyKeyPool}
                onSaveMessengerButtons={handleSaveMessengerButtons}
                onSaveAutoButtonRules={handleSaveAutoButtonRules}
              />
            )}

            {settingsSubSection === 'negotiation' && (
              <ChatBotNegotiationPanel
                siteSettings={siteSettings}
                products={products}
                coupons={coupons}
                orders={orders}
                onSaveNegotiationSettings={handleSaveNegotiationSettings}
                onUpdateProduct={onUpdateProduct}
                onAddCoupon={onAddCoupon}
                onUpdateCoupon={onUpdateCoupon}
                onDeleteCoupon={onDeleteCoupon}
              />
            )}

            {settingsSubSection === 'rules' && (
              <ChatBotRuleMatrixPanel
                rules={rules}
                ruleStats={overview?.ruleStats || {}}
                orderFlow={orderFlow}
                siteSettings={siteSettings}
                products={products}
                orders={orders}
                currentStaff={currentStaff}
                currentRole={currentRole}
                activeBrain={activeBrain}
                quickReplies={quickReplies}
                onSaveQuickReplies={handleSaveQuickReplies}
                toneConfig={toneConfig}
                onSaveToneConfig={handleSaveToneConfig}
                commentRules={commentRules}
                onSaveCommentRules={handleSaveCommentRules}
                focusSection={requestedRulesSection}
                onFocusSectionHandled={() => setRequestedRulesSection(null)}
                onUpdateRules={handleUpdateRules}
                onUpdateOrderFlow={handleUpdateOrderFlow}
                onSaveOrderFlow={handleSaveOrderFlow}
                savingOrderFlow={savingOrderFlow}
                onCreateTestOrder={
                  onAddOrder
                    ? async (ord) => {
                        const res = await onAddOrder(ord);
                        return res;
                      }
                    : undefined
                }
                onRefreshOverview={loadOverview}
              />
            )}
          </div>
        )}

        {(activeSubTab === 'memory' ||
          activeSubTab === 'knowledge' ||
          activeSubTab === 'unanswered' ||
          activeSubTab === 'orders') && (
          <div className="w-full max-w-[960px] mx-auto pt-1 pb-6">
            {activeSubTab === 'memory' && (
              <ChatBotMemoryPanel
                retention={retention}
                orders={orders}
                siteSettings={siteSettings}
                activeBrain={activeBrain}
                loadingOverview={loadingOverview}
                onNavigateToStoreSettings={onNavigateToStoreSettings}
                onRetentionUpdated={(nextRet) =>
                  setOverview((prev) => (prev ? { ...prev, retention: nextRet } : prev))
                }
              />
            )}

            {activeSubTab === 'knowledge' && (
              <ChatBotKnowledgePanel
                activeBrain={activeBrain}
                loadingOverview={loadingOverview}
                currentStaff={currentStaff}
                onOpenConversation={handleOpenConversation}
              />
            )}

            {activeSubTab === 'unanswered' && (
              <ChatBotUnansweredPanel
                fallbackMessage={fallbackMessage}
                whatsappNumber={storeChannels.whatsappNumber}
                onChangeFallbackMessage={setFallbackMessage}
                onSaveFallbackMessage={handleSaveFallbackMessage}
                savingFallback={savingFallback}
                onOpenConversation={handleOpenConversation}
                activeBrain={activeBrain}
                storeName={siteSettings.storeName || 'KenaX BD'}
                loadingOverview={loadingOverview}
                onUnansweredCountChange={(count) => {
                  setUnansweredTruthCount(count);
                  setOverview((prev) =>
                    prev && prev.unansweredOpen !== count
                      ? { ...prev, unansweredOpen: count }
                      : prev
                  );
                }}
              />
            )}

            {activeSubTab === 'orders' && (
              <ChatBotOrdersAnalyticsPanel
                orders={orders}
                activeBrain={activeBrain}
                loadingOverview={loadingOverview}
                unansweredCount={unansweredTruthCount}
                analytics={
                  overview?.analytics || {
                    daily: [],
                    byBot: [],
                    totals: {
                      conversations: 0,
                      orders: 0,
                      unanswered: 0,
                      agentHandoffs: 0,
                      conversionRate: 0,
                    },
                    deletedConversationIds: [],
                  }
                }
                dateFrom={dateFrom}
                dateTo={dateTo}
                onChangeDateRange={(from, to) => {
                  setDateFrom(from);
                  setDateTo(to);
                }}
                onOpenConversation={handleOpenConversation}
                onPrintInvoice={onPrintInvoice}
              />
            )}
          </div>
        )}
      </Suspense>

      {/* Unsaved Settings Leave Confirmation Modal (§3) */}
      {pendingTabSwitch && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#F2A007]" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                অসংরক্ষিত পরিবর্তন আছে
              </h3>
            </div>
            <div className="p-5 space-y-4 text-xs text-slate-700 dark:text-slate-300">
              <p>সেটিংস সংরক্ষণ না করে অন্য ট্যাবে গেলে আপনার পরিবর্তনগুলো হারিয়ে যেতে পারে।</p>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingTabSwitch(null)}
                  className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                >
                  থাকুন
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = buildSettingsDraft(siteSettings);
                    setDraft(next);
                    setSavedSnapshot(JSON.stringify(next));
                    const target = pendingTabSwitch;
                    setPendingTabSwitch(null);
                    applyPendingNavigation(target);
                  }}
                  className="h-9 px-3.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold cursor-pointer"
                >
                  পরিবর্তন বাদ দিন
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const target = pendingTabSwitch;
                    await handleSaveSettings();
                    setPendingTabSwitch(null);
                    applyPendingNavigation(target);
                  }}
                  className="h-9 px-3.5 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold cursor-pointer"
                >
                  সংরক্ষণ করে যান
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
