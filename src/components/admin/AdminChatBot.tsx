import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquare,
  Sliders,
  ListChecks,
  Brain,
  HelpCircle,
  ShoppingBag,
  Plug,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import type {
  AiBrainConfig,
  ChatBotOrderFlowConfig,
  ChatBotProfileConfig,
  ChatBotRetentionConfig,
  ChatBotRule,
  ChatBotWorkingHoursConfig,
  Order,
  OrderStatus,
  Product,
  SiteSettings,
} from '../../types';
import { DEFAULT_CHATBOT_RULES } from '../../data/defaultChatBotRules';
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
  fetchAiAssistantKeyStatus,
  fetchChatBotOverview,
  purgeAllChatBotTestDataApi,
  testAdminAiBrain,
  type ChatBotOverviewResponse,
} from '../../lib/chatBotApiClient';
import {
  buildUnifiedBotOverviewFallback,
  CHATBOT_UNIFIED_UPDATED_EVENT,
  loadChatBotRuntimeSnapshot,
  runClientStorefrontBotProbe,
  saveChatBotRuntimeSnapshot,
} from '../../lib/chatBotUnifiedSync';
import { fetchIntegrationsSummary } from '../../lib/integrationsApiClient';
import { ChatBotHeaderCard } from './chatbot/ChatBotHeaderCard';
import { ChatBotSettingsPanel } from './chatbot/ChatBotSettingsPanel';
import { ChatBotRuleMatrixPanel } from './chatbot/ChatBotRuleMatrixPanel';
import { ChatBotConversationsPanel } from './chatbot/ChatBotConversationsPanel';
import { ChatBotMemoryPanel } from './chatbot/ChatBotMemoryPanel';
import { ChatBotUnansweredPanel } from './chatbot/ChatBotUnansweredPanel';
import { ChatBotOrdersAnalyticsPanel } from './chatbot/ChatBotOrdersAnalyticsPanel';

export interface AdminChatBotProps {
  currentRole?: string;
  currentStaff?: { id?: string; name?: string; email?: string; role?: string } | null;
  siteSettings: SiteSettings;
  onUpdateSettings: (next: SiteSettings) => Promise<void> | void;
  orders: Order[];
  products: Product[];
  onUpdateOrderStatus?: (orderId: string, status: OrderStatus) => Promise<void> | void;
  onAddOrder?: (order: Order) => Order | void | Promise<Order | void>;
  onDeleteTestOrders?: (orderIds: string[]) => Promise<void>;
  onPrintInvoice?: (order: Order) => void;
  onNavigateToConfirmedOrders?: () => void;
  onNavigateToOrders?: () => void;
  onNavigateToCustomers?: () => void;
  onNavigateToIntegration?: () => void;
  onBlockIp?: (ip: string, reason: string) => Promise<void>;
  onCreateOrderFromChat?: (customer: { name?: string; phone?: string; conversationId: string }) => void;
}

type SubTabKey =
  | 'conversations'
  | 'settings'
  | 'rules'
  | 'memory'
  | 'unanswered'
  | 'orders';

interface SettingsDraft {
  aiBotEnabled: boolean;
  aiBotAllowOrdering: boolean;
  aiBotShowExactStock: boolean;
  aiBotName: string;
  aiBotWelcomeMessage: string;
  aiBotPrompt: string;
  aiBotWorkingHours: ChatBotWorkingHoursConfig;
  aiBotActiveBrainId: string;
  aiBotProfiles: Record<string, ChatBotProfileConfig>;
}

function buildSettingsDraft(siteSettings: SiteSettings): SettingsDraft {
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
    aiBotActiveBrainId: siteSettings.aiBotActiveBrainId || 'brain-gemini-default',
    aiBotProfiles: { ...(siteSettings.aiBotProfiles || {}) },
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
  currentStaff,
  siteSettings,
  onUpdateSettings,
  orders,
  products,
  onAddOrder,
  onPrintInvoice,
  onNavigateToCustomers,
  onNavigateToIntegration,
  onBlockIp,
  onCreateOrderFromChat,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<SubTabKey>('conversations');
  const [pendingTabSwitch, setPendingTabSwitch] = useState<SubTabKey | null>(null);
  const [openConversationId, setOpenConversationId] = useState<string | null>(null);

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
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [testingConnection, setTestingConnection] = useState(false);
  const [purgingTestData, setPurgingTestData] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Settings single-save draft (preserves exact migrated owner values)
  const [draft, setDraft] = useState<SettingsDraft>(() => buildSettingsDraft(siteSettings));
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() =>
    JSON.stringify(buildSettingsDraft(siteSettings))
  );
  const [savingSettings, setSavingSettings] = useState(false);

  // Rules & Order Flow & Fallback message
  const [rules, setRules] = useState<ChatBotRule[]>(() =>
    Array.isArray(siteSettings.chatBotRules) && siteSettings.chatBotRules.length > 0
      ? siteSettings.chatBotRules
      : DEFAULT_CHATBOT_RULES
  );
  const [orderFlow, setOrderFlow] = useState<ChatBotOrderFlowConfig>(() => ({
    ...DEFAULT_ORDER_FLOW_CONFIG,
    ...(siteSettings.aiBotOrderFlow || {}),
  }));
  const [fallbackMessage, setFallbackMessage] = useState<string>(
    () => siteSettings.aiBotFallbackMessage || DEFAULT_FALLBACK_MESSAGE
  );
  const [savingFallback, setSavingFallback] = useState(false);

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
      const data = await Promise.race([
        fetchChatBotOverview({ from: dateFrom, to: dateTo }),
        new Promise<never>((_resolve, reject) =>
          window.setTimeout(() => reject(new Error('chatbot_overview_timeout')), 3500)
        ),
      ]);
      let resolvedData = data;
      if (!data.connectedCount || data.connectedCount === 0) {
        const keyMap = await fetchAiAssistantKeyStatus().catch(() => ({}));
        const extraBrains: AiBrainConfig[] = [];
        const providerEntries: Array<{ key: string; id: string; name: string; provider: 'gemini_builtin' | 'gemini_api' | 'openai' | 'openai_compatible'; defaultModel: string }> = [
          { key: 'gemini', id: 'brain-gemini', name: 'Google Gemini', provider: 'gemini_api', defaultModel: 'gemini-4-hydrogen' },
          { key: 'openai', id: 'brain-openai', name: 'OpenAI', provider: 'openai', defaultModel: 'gpt-5-mini' },
          { key: 'grok', id: 'brain-grok', name: 'xAI Grok', provider: 'openai_compatible', defaultModel: 'grok-4.7' },
          { key: 'claude', id: 'brain-claude', name: 'Anthropic Claude', provider: 'openai_compatible', defaultModel: 'claude-sonnet-5-6' },
          { key: 'custom', id: 'brain-custom', name: 'Custom AI', provider: 'openai_compatible', defaultModel: 'gpt-5-mini' },
          { key: 'kenax', id: 'brain-kenax-default', name: 'KenaX Built-in AI', provider: 'gemini_builtin', defaultModel: 'gemini-4-hydrogen' },
        ];
        for (const pe of providerEntries) {
          const st: any = (keyMap as Record<string, any>)[pe.key];
          if (st && st.configured) {
            const stamp = typeof st.updatedAt === 'string' && st.updatedAt ? st.updatedAt : new Date().toISOString();
            extraBrains.push({
              id: pe.id,
              name: pe.name,
              provider: pe.provider,
              connectionMethod: 'api_key',
              model: String(st.model || pe.defaultModel),
              baseUrl: String(st.baseUrl || ''),
              isConnected: true,
              hasKey: true,
              maskedKey: String(st.maskedKey || ''),
              lastTestedAt: stamp,
              lastTestOk: true,
              lastTestMessage: `${pe.name} সংযুক্ত (${st.model || pe.defaultModel})`,
              createdAt: stamp,
              updatedAt: stamp,
            });
          }
        }
        if (extraBrains.length > 0) {
          const mergedBrains = [...(data.brains || []), ...extraBrains];
          resolvedData = {
            ...data,
            brains: mergedBrains,
            connectedCount: mergedBrains.filter((b) => b.isConnected).length,
          };
        }
      }
      setOverview(resolvedData);
      writeChatBotOverviewSnapshot(resolvedData);
      const chosen =
        resolvedData.brains.find((b) => b.id === siteSettings.aiBotActiveBrainId) ||
        resolvedData.brains.find((b) => b.isConnected) ||
        resolvedData.brains[0];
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
      memories: overview?.testSummary?.testMemories || 0,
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

  // §3 Single Save for Settings
  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const nowIso = new Date().toISOString();
      const nextSettings: SiteSettings = {
        ...siteSettings,
        aiBotEnabled: draft.aiBotEnabled,
        aiBotAllowOrdering: draft.aiBotAllowOrdering,
        aiBotShowExactStock: draft.aiBotShowExactStock,
        aiBotName: draft.aiBotName.trim() || 'KenaX AI Assistant',
        aiBotWelcomeMessage: draft.aiBotWelcomeMessage,
        aiBotPrompt: draft.aiBotPrompt,
        aiBotWorkingHours: draft.aiBotWorkingHours,
        aiBotActiveBrainId: draft.aiBotActiveBrainId,
        aiBotProfiles: draft.aiBotProfiles,
        aiBotPromptLastSavedAt: nowIso,
      };
      await onUpdateSettings(nextSettings);
      setSavedSnapshot(JSON.stringify(draft));
      flashBanner('ok', 'চ্যাট বট সেটিংস সংরক্ষিত হয়েছে');
    } catch (err: any) {
      flashBanner('err', err?.message || 'সেটিংস সংরক্ষণ ব্যর্থ হয়েছে');
    } finally {
      setSavingSettings(false);
    }
  };

  // §4 Save Rules immediately to Firestore settings so rules never go stale
  const handleUpdateRules = async (nextRules: ChatBotRule[]) => {
    setRules(nextRules);
    try {
      await onUpdateSettings({
        ...siteSettings,
        chatBotRules: nextRules,
      });
      flashBanner('ok', 'রুল তালিকা হালনাগাদ হয়েছে');
    } catch {
      flashBanner('err', 'রুল সংরক্ষণ ব্যর্থ হয়েছে');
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
      Promise.resolve(
        onUpdateSettings({
          ...siteSettings,
          aiBotOrderFlow: nextFlow,
        })
      ).catch(() => {});
    }, 600);
  };

  // §7 Save Editable Generic Fallback Message
  const handleSaveFallbackMessage = async () => {
    setSavingFallback(true);
    try {
      await onUpdateSettings({
        ...siteSettings,
        aiBotFallbackMessage: fallbackMessage,
      });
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

  const requestTabChange = (nextTab: SubTabKey) => {
    if (nextTab === activeSubTab) return;
    if (activeSubTab === 'settings' && hasUnsavedChanges) {
      setPendingTabSwitch(nextTab);
      return;
    }
    setActiveSubTab(nextTab);
  };

  const handleOpenConversation = (convId: string) => {
    setOpenConversationId(convId);
    setActiveSubTab('conversations');
  };

  const liveProductsCount = useMemo(
    () => (products || []).filter((p) => p && (p as any).status !== 'draft').length,
    [products]
  );

  const subTabs: Array<{
    key: SubTabKey;
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
  }> = [
    { key: 'conversations', label: 'কথোপকথন', icon: MessageSquare },
    { key: 'settings', label: 'সেটিংস ও বট', icon: Sliders },
    { key: 'rules', label: 'রুল ও টেস্টার', icon: ListChecks },
    { key: 'memory', label: 'মেমরি', icon: Brain },
    {
      key: 'unanswered',
      label: 'উত্তর হয়নি',
      icon: HelpCircle,
      badge: overview?.unansweredOpen || 0,
    },
    { key: 'orders', label: 'বটের অর্ডার', icon: ShoppingBag },
  ];

  // §0A If Integration has zero connected AI brains, show clean gated empty screen (data kept!)
  if (!loadingOverview && overview && overview.connectedCount === 0) {
    return (
      <div className="max-w-3xl mx-auto py-8 px-3 sm:px-4">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/40 text-[#0F766E] flex items-center justify-center mx-auto">
            <Plug className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            কোনো AI ব্রেইন সংযুক্ত নেই
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            চ্যাট বট ব্যবহার করতে ইন্টিগ্রেশন ট্যাব থেকে অন্তত একটি AI ব্রেইন সংযুক্ত করুন। আপনার
            পূর্বের সব সেটিংস, রুল ও কথোপকথন নিরাপদে সংরক্ষিত আছে।
          </p>
          {onNavigateToIntegration && (
            <button
              type="button"
              onClick={onNavigateToIntegration}
              className="h-10 px-5 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Plug className="w-4 h-4" />
              <span>ইন্টিগ্রেশন ট্যাবে যান</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 sm:space-y-4 pb-6">
      {/* Feedback Banner */}
      {banner && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {banner.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Clean Compact Sub-Navigation (defaults directly to full-height Inbox) */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto scrollbar-none">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 min-w-max">
          {subTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSubTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => requestTabChange(tab.key)}
                className={`h-8 px-3 rounded-lg text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#FFF1F4] dark:bg-[#B23A55]/20 text-[#B23A55] dark:text-[#F48AA4] font-semibold'
                    : 'text-[#475569] dark:text-slate-300 hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.key === 'conversations' ? 'ইনবক্স' : tab.label}</span>
                {typeof tab.badge === 'number' && tab.badge > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#B23A55] text-white text-[10px] font-semibold leading-none tabular-nums">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Show diagnostic header card only on secondary sub-tabs so the Inbox stays spacious */}
      {activeSubTab !== 'conversations' && (
        <ChatBotHeaderCard
          activeBrain={activeBrain}
          connectedCount={overview?.connectedCount ?? connectedBrains.length}
          liveProductsCount={liveProductsCount}
          testingConnection={testingConnection}
          onRunConnectionTest={handleRunConnectionTest}
          refreshingOverview={loadingOverview}
          onNavigateToIntegration={onNavigateToIntegration}
        />
      )}

      {/* Main Content */}
      <>
        {activeSubTab === 'conversations' && (
          <ChatBotConversationsPanel
            brains={brains}
            retention={retention}
            initialOpenConversationId={openConversationId}
            currentStaffName={currentStaff?.name || currentStaff?.email || 'Admin'}
            onRetentionUpdated={(nextRet) =>
              setOverview((prev) => (prev ? { ...prev, retention: nextRet } : prev))
            }
            onBlockIp={onBlockIp}
            onNavigateToCustomers={onNavigateToCustomers}
            onRefreshOverview={loadOverview}
            onCreateOrderFromChat={onCreateOrderFromChat}
          />
        )}

          {activeSubTab === 'settings' && (
            <ChatBotSettingsPanel
              brains={brains}
              siteSettings={siteSettings}
              draft={draft}
              onChangeDraft={(updater) => setDraft((prev) => updater(prev))}
              hasUnsavedChanges={hasUnsavedChanges}
              saving={savingSettings}
              lastSavedAt={siteSettings.aiBotPromptLastSavedAt}
              onSaveAll={handleSaveSettings}
              onNavigateToIntegration={onNavigateToIntegration}
              testDataCounts={testDataCounts}
              purgingTestData={purgingTestData}
              onPurgeAllTestData={handlePurgeAllTestData}
            />
          )}

          {activeSubTab === 'rules' && (
            <ChatBotRuleMatrixPanel
              rules={rules}
              ruleStats={overview?.ruleStats || {}}
              orderFlow={orderFlow}
              siteSettings={siteSettings}
              products={products}
              activeBrain={activeBrain}
              onUpdateRules={handleUpdateRules}
              onUpdateOrderFlow={handleUpdateOrderFlow}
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

          {activeSubTab === 'memory' && (
            <ChatBotMemoryPanel
              retention={retention}
              onRetentionUpdated={(nextRet) =>
                setOverview((prev) => (prev ? { ...prev, retention: nextRet } : prev))
              }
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
            />
          )}

          {activeSubTab === 'orders' && (
            <ChatBotOrdersAnalyticsPanel
              orders={orders}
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
      </>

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
                  className="h-9 px-3.5 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer"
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
                    setActiveSubTab(target);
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
                    setActiveSubTab(target);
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
