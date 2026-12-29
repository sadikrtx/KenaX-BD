import React, { useEffect, useState } from 'react';
import {
  Bot,
  Palette,
  Headphones,
  Save,
  KeyRound,
  CheckCircle2,
  AlertTriangle,
  MessageCircle,
  MessageSquare,
  Sparkles,
  Loader2,
  Send,
  ShieldCheck,
  ExternalLink,
  Eye,
  EyeOff,
  RefreshCw,
  FlaskConical,
  PlugZap,
} from 'lucide-react';
import type {
  AiAssistantProviderKey,
  AiAssistantSetupConfig,
  ChatHandoffConfig,
  ChatWidgetAppearanceConfig,
  Product,
  SiteSettings,
  TelegramStaffAlertsConfig,
} from '../../../types/index.ts';
import {
  AI_BRAINS_UPDATED_EVENT,
  activateAiEngineApi,
  fetchActiveAiEngineApi,
  fetchAiAssistantKeyStatus,
  saveAiAssistantProviderKey,
  simulateAiAssistantChat,
  syncProductsToAi,
  testAiAssistantConnection,
  type ActiveEngineInfo,
  type AiProviderKeyStatus,
} from '../../../lib/chatBotApiClient.ts';
import type { IntegrationPublicState } from '../../../lib/integrationCatalogue.ts';
import { connectIntegration, fetchStorefrontXadikWidgetConfig } from '../../../lib/integrationsApiClient.ts';
import { runClientIntegrationTest } from '../../../lib/integrationHealthTester.ts';
import { IntegrationLogo } from './IntegrationLogo.tsx';
import { getEngineMeta } from '../../../lib/aiEngineRegistry.ts';
import { INTEGRATIONS_UPDATED_EVENT } from '../../../lib/integrationsApiClient.ts';

type AiProviderKey = AiAssistantProviderKey;
type BubbleIconKey = ChatWidgetAppearanceConfig['bubbleIcon'];

const DEFAULT_SYSTEM_PROMPT = `আপনি KenaX BD-এর আন্তরিক সেলস অ্যাসিস্ট্যান্ট।
- কাস্টমার যে ভাষায় লিখবেন (বাংলা, Banglish বা English), সেই ভাষাতেই সংক্ষিপ্ত ও পরিষ্কার উত্তর দিন।
- শুধুমাত্র স্টোরের বাস্তব প্রোডাক্টের নাম, দাম, সাইজ/কালার ও লিংক দিন। কখনো কাল্পনিক প্রোডাক্ট বা দাম তৈরি করবেন না।
- ডেলিভারি চার্জ, সময় ও ক্যাশ অন ডেলিভারি (COD) সম্পর্কে সঠিক তথ্য দিন।
- কাস্টমার যদি মানব প্রতিনিধি / এজেন্ট / সাপোর্টে কথা বলতে চান বা অভিযোগ করেন, সাথে সাথে মানব সহায়তায় হ্যান্ডঅফ করুন।`;

interface ProviderOptionMeta {
  key: AiProviderKey;
  label: string;
  shortLabel: string;
  defaultModel: string;
  chips: string[];
  keyHelper: string;
  keyUrl?: string;
  requiresCustomEndpoint?: boolean;
}

export const AI_PROVIDER_OPTIONS: ProviderOptionMeta[] = [
  {
    key: 'kenax_default',
    label: 'KenaX Built-in AI (Default - Existing Engine)',
    shortLabel: 'KenaX Built-in AI',
    defaultModel: 'gemini-4-hydrogen',
    chips: ['gemini-4-hydrogen', 'gemini-4-helium'],
    keyHelper: 'Uses KenaX BD existing AI & rule/catalog engine. Optional key overrides the built-in server key.',
  },
  {
    key: 'gemini',
    label: 'Google Gemini (Recommended - Free Tier Available)',
    shortLabel: 'Google Gemini',
    defaultModel: 'gemini-4-hydrogen',
    chips: ['gemini-4-hydrogen', 'gemini-4-helium'],
    keyHelper: 'Get a free API key from Google AI Studio (aistudio.google.com/apikey).',
    keyUrl: 'https://aistudio.google.com/apikey',
  },
  {
    key: 'openai',
    label: 'OpenAI (GPT-5 Mini / GPT-5)',
    shortLabel: 'OpenAI',
    defaultModel: 'gpt-5-mini',
    chips: ['gpt-5-mini', 'gpt-5'],
    keyHelper: 'Get your API key from OpenAI Platform (platform.openai.com/api-keys).',
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  {
    key: 'xai_grok',
    label: 'xAI Grok (Grok 4.7 / Grok 4.20 Reasoning)',
    shortLabel: 'xAI Grok',
    defaultModel: 'grok-4.7',
    chips: ['grok-4.7', 'grok-420-reasoning'],
    keyHelper: 'Get your API key from xAI Console (console.x.ai).',
    keyUrl: 'https://console.x.ai',
  },
  {
    key: 'anthropic',
    label: 'Anthropic Claude (Sonnet 5.6 / Opus 5.6)',
    shortLabel: 'Anthropic Claude',
    defaultModel: 'claude-sonnet-5-6',
    chips: ['claude-sonnet-5-6', 'claude-opus-5-6'],
    keyHelper: 'Get your API key from Anthropic Console (console.anthropic.com).',
    keyUrl: 'https://console.anthropic.com',
  },
  {
    key: 'muse_custom',
    label: 'Muse AI / Custom Provider',
    shortLabel: 'Muse AI',
    defaultModel: 'muse-pro',
    chips: ['muse-pro', 'muse-mini'],
    keyHelper: 'Enter your OpenAI-compatible provider API key and Custom API Base Endpoint below.',
    requiresCustomEndpoint: true,
  },
  {
    key: 'xadik_ai',
    label: 'XADIK AI (Two-Way Connected Bot)',
    shortLabel: 'XADIK AI',
    defaultModel: 'xadik-bot-v2',
    chips: ['xadik-bot-v2', 'xadik-widget'],
    keyHelper: 'XADIK AI connects via Integrations → XADIK AI two-way handshake (no API key needed here). Activating it routes new storefront chats & orders to XADIK and mirrors them in KenaX.',
  },
  {
    key: 'off',
    label: 'No Chatbot (OFF) — বন্ধ রাখুন',
    shortLabel: 'OFF (বন্ধ)',
    defaultModel: 'off',
    chips: [],
    keyHelper: 'স্টোরফ্রন্ট চ্যাট বাবল ও AI উত্তর সম্পূর্ণ বন্ধ থাকবে।',
  },
];

const PROVIDER_META_MAP: Record<string, ProviderOptionMeta> = AI_PROVIDER_OPTIONS.reduce(
  (acc, item) => {
    acc[item.key] = item;
    return acc;
  },
  {} as Record<string, ProviderOptionMeta>
);

const BUBBLE_ICONS: Array<{ id: BubbleIconKey; label: string; Icon: React.FC<{ className?: string }> }> = [
  { id: 'message-circle', label: 'মেসেজ বাবল', Icon: MessageCircle },
  { id: 'message-square', label: 'চ্যাট বক্স', Icon: MessageSquare },
  { id: 'bot', label: 'AI বট', Icon: Bot },
  { id: 'sparkles', label: 'স্পার্ক', Icon: Sparkles },
  { id: 'headphones', label: 'সাপোর্ট', Icon: Headphones },
];

export function resolveDefaultAiAssistantSettings(settings: SiteSettings): AiAssistantSetupConfig {
  const existing = settings.aiAssistantSettings;
  const rawProvider = existing?.provider;
  const provider: AiProviderKey =
    rawProvider && PROVIDER_META_MAP[rawProvider] ? rawProvider : 'kenax_default';
  const meta = PROVIDER_META_MAP[provider];
  return {
    enabled: existing?.enabled ?? (settings.aiBotEnabled !== false),
    assistantName: existing?.assistantName || settings.aiBotName || 'KenaX AI Assistant',
    welcomeMessage:
      existing?.welcomeMessage ||
      settings.aiBotWelcomeMessage ||
      'আসসালামু আলাইকুম! KenaX BD-তে স্বাগতম। আজকে কীভাবে সাহায্য করতে পারি?',
    systemPrompt: existing?.systemPrompt || settings.aiBotPrompt || DEFAULT_SYSTEM_PROMPT,
    knowledgeBase:
      existing?.knowledgeBase ||
      'Delivery: Inside Dhaka 60 TK (24-48h), Outside Dhaka 120 TK (2-4 days). Cash on Delivery available across Bangladesh.',
    provider,
    model: existing?.model ?? meta.defaultModel,
    customApiEndpoint: existing?.customApiEndpoint || '',
    temperature: typeof existing?.temperature === 'number' ? existing.temperature : 0.4,
    maxTokens: typeof existing?.maxTokens === 'number' ? existing.maxTokens : 512,
    imageUnderstanding: existing?.imageUnderstanding ?? true,
    productRecommendations: existing?.productRecommendations ?? true,
    autoEscalateHuman: existing?.autoEscalateHuman ?? true,
    typingIndicator: existing?.typingIndicator ?? true,
    lastSyncedProductCount: existing?.lastSyncedProductCount,
    lastSyncedAt: existing?.lastSyncedAt,
    lastTestStatus: existing?.lastTestStatus || 'untested',
    lastTestMessage: existing?.lastTestMessage || '',
    lastTestedAt: existing?.lastTestedAt,
    updatedAt: existing?.updatedAt,
  };
}

export function resolveDefaultWidgetAppearance(settings: SiteSettings): ChatWidgetAppearanceConfig {
  const existing = settings.chatWidgetAppearance;
  return {
    position: existing?.position || 'bottom-right',
    bubbleColor: existing?.bubbleColor || '#B23A55',
    bubbleIcon: existing?.bubbleIcon || 'message-circle',
    headerTitle: existing?.headerTitle || settings.siteName || 'KenaX BD',
    headerSubtitle: existing?.headerSubtitle || 'অনলাইন • সাধারণত সাথে সাথেই উত্তর দেয়',
    showOnMobile: existing?.showOnMobile ?? true,
    unreadBadge: existing?.unreadBadge ?? true,
    autoOpenEnabled: existing?.autoOpenEnabled ?? false,
    autoOpenDelaySec: typeof existing?.autoOpenDelaySec === 'number' ? existing.autoOpenDelaySec : 8,
    soundEnabled: existing?.soundEnabled ?? true,
    updatedAt: existing?.updatedAt,
  };
}

export function resolveDefaultHandoffSettings(settings: SiteSettings): ChatHandoffConfig {
  const existing = settings.chatHandoffSettings;
  return {
    enableHumanHandoff: existing?.enableHumanHandoff ?? true,
    notifyStaffOnHumanRequest: existing?.notifyStaffOnHumanRequest ?? true,
    offlineMessage:
      existing?.offlineMessage ||
      'এই মুহূর্তে আমাদের লাইভ সাপোর্ট টিম অফলাইনে আছেন। আপনার মেসেজ ও মোবাইল নম্বর রেখে দিন, অফিস খোলার সাথে সাথেই আমরা যোগাযোগ করব।',
    businessHoursStart: existing?.businessHoursStart || '09:00',
    businessHoursEnd: existing?.businessHoursEnd || '22:00',
    aiRepliesOutsideHours: existing?.aiRepliesOutsideHours ?? true,
    updatedAt: existing?.updatedAt,
  };
}

const SwitchToggle: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
}> = ({ checked, onChange, label, description }) => (
  <div className="flex items-center justify-between gap-4 py-2">
    <div className="min-w-0">
      <div className="text-[13px] font-semibold text-[#1E293B] dark:text-slate-100">{label}</div>
      {description && (
        <div className="text-[11.5px] text-[#64748B] dark:text-slate-400 mt-0.5">{description}</div>
      )}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
        checked
          ? 'bg-[#B23A55] border-[#B23A55]'
          : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  </div>
);

interface AiAssistantSetupPanelProps {
  settings: SiteSettings;
  products?: Product[];
  onUpdateSettings: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  onFeedback: (msg: { ok: boolean; text: string }) => void;
}

export const AiAssistantSetupPanel: React.FC<AiAssistantSetupPanelProps> = ({
  settings,
  products = [],
  onUpdateSettings,
  onFeedback,
}) => {
  const [assistant, setAssistant] = useState<AiAssistantSetupConfig>(() =>
    resolveDefaultAiAssistantSettings(settings)
  );
  const [appearance, setAppearance] = useState<ChatWidgetAppearanceConfig>(() =>
    resolveDefaultWidgetAppearance(settings)
  );
  const [handoff, setHandoff] = useState<ChatHandoffConfig>(() =>
    resolveDefaultHandoffSettings(settings)
  );

  const [keyStatusMap, setKeyStatusMap] = useState<Record<string, AiProviderKeyStatus>>({});
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [showApiKeyDraft, setShowApiKeyDraft] = useState(false);

  const [savingAssistant, setSavingAssistant] = useState(false);
  const [syncingProducts, setSyncingProducts] = useState(false);
  const [savingAppearance, setSavingAppearance] = useState(false);
  const [savingHandoff, setSavingHandoff] = useState(false);
  const [testBanner, setTestBanner] = useState<{ ok: boolean; text: string; latencyMs?: number } | null>(null);

  // Live AI Chat Simulator state
  const [simInput, setSimInput] = useState('');
  const [simRunning, setSimRunning] = useState(false);
  const [simMessages, setSimMessages] = useState<Array<{ id: string; role: 'user' | 'ai'; text: string; meta?: string }>>([]);

  useEffect(() => {
    setAssistant(resolveDefaultAiAssistantSettings(settings));
  }, [settings.aiAssistantSettings, settings.aiBotEnabled, settings.aiBotName, settings.aiBotWelcomeMessage, settings.aiBotPrompt]);

  useEffect(() => {
    setAppearance(resolveDefaultWidgetAppearance(settings));
  }, [settings.chatWidgetAppearance]);

  useEffect(() => {
    setHandoff(resolveDefaultHandoffSettings(settings));
  }, [settings.chatHandoffSettings]);

  const [activeEngine, setActiveEngine] = useState<ActiveEngineInfo | null>(null);
  const [xadikConnected, setXadikConnected] = useState<boolean>(false);
  const [xadikBotOnline, setXadikBotOnline] = useState<boolean>(false);
  const [xadikWidgetId, setXadikWidgetId] = useState<string>('');
  const [activatingEngine, setActivatingEngine] = useState<boolean>(false);

  const refreshLiveAiState = React.useCallback(() => {
    void fetchAiAssistantKeyStatus()
      .then((map) => setKeyStatusMap(map || {}))
      .catch(() => {});
    void fetchActiveAiEngineApi()
      .then((res) => {
        if (res?.activeEngine) setActiveEngine(res.activeEngine);
      })
      .catch(() => {});
    void fetchStorefrontXadikWidgetConfig()
      .then((res) => {
        setXadikConnected(Boolean(res?.connected && res?.widgetId));
        setXadikBotOnline(Boolean(res?.botOnline));
        setXadikWidgetId(String(res?.widgetId || ''));
        if (res?.activeEngine) setActiveEngine((prev) => prev || (res.activeEngine as ActiveEngineInfo));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshLiveAiState();
    const onSync = () => refreshLiveAiState();
    window.addEventListener(AI_BRAINS_UPDATED_EVENT, onSync);
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, onSync);
    return () => {
      window.removeEventListener(AI_BRAINS_UPDATED_EVENT, onSync);
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, onSync);
    };
  }, [refreshLiveAiState]);

  const currentProviderMeta =
    PROVIDER_META_MAP[assistant.provider] || PROVIDER_META_MAP.kenax_default;
  const currentEngineMeta = getEngineMeta(assistant.provider);
  const currentKeyStatus =
    keyStatusMap[assistant.provider] ||
    keyStatusMap[currentEngineMeta.key] ||
    keyStatusMap[currentEngineMeta.frontendKey];
  const PreviewIcon =
    BUBBLE_ICONS.find((i) => i.id === appearance.bubbleIcon)?.Icon || MessageCircle;
  const isCustomProvider = assistant.provider === 'muse_custom';
  const isXadikProvider = assistant.provider === 'xadik_ai';
  const isCurrentEngineActive = activeEngine
    ? getEngineMeta(activeEngine.activeProvider).frontendKey === assistant.provider
    : false;
  const productCount = products.length;

  const handleActivateSelectedEngine = async () => {
    setActivatingEngine(true);
    setTestBanner(null);
    try {
      const res = await activateAiEngineApi({
        provider: assistant.provider,
        model: assistant.model.trim() || currentProviderMeta.defaultModel,
      });
      setActiveEngine(res.activeEngine);
      const nextAssistant: AiAssistantSetupConfig = {
        ...assistant,
        model: res.activeEngine.activeModel,
        updatedAt: new Date().toISOString(),
      };
      setAssistant(nextAssistant);
      await onUpdateSettings({
        aiBotEnabled: res.activeEngine.activeProvider !== 'off',
        aiBotActiveBrainId: res.activeEngine.activeBrainId,
        aiBotName: assistant.assistantName || res.activeEngine.activeLabel,
        aiAssistantSettings: nextAssistant,
      });
      setTestBanner({ ok: true, text: res.message });
      onFeedback({ ok: true, text: res.message });
    } catch (err: any) {
      const msg = err?.message || 'Failed to activate engine.';
      setTestBanner({ ok: false, text: msg });
      onFeedback({ ok: false, text: msg });
    } finally {
      setActivatingEngine(false);
    }
  };

  const handleProviderChange = (nextProvider: AiProviderKey) => {
    const meta = PROVIDER_META_MAP[nextProvider] || PROVIDER_META_MAP.kenax_default;
    setAssistant((prev) => ({
      ...prev,
      provider: nextProvider,
      model: meta.defaultModel,
      customApiEndpoint: nextProvider === 'muse_custom' ? prev.customApiEndpoint || '' : '',
    }));
    setApiKeyDraft('');
    setShowApiKeyDraft(false);
    setTestBanner(null);
  };

  const handleSaveAndTestAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assistant.model.trim() && !isCustomProvider) {
      onFeedback({ ok: false, text: 'Model Name / ID is required.' });
      return;
    }
    setSavingAssistant(true);
    setTestBanner(null);
    try {
      // 1. If a new API key draft was entered, save it securely on the server first (never stored in Firestore!)
      const trimmedDraft = apiKeyDraft.trim();
      if (trimmedDraft) {
        const keyRes = await saveAiAssistantProviderKey({
          provider: assistant.provider,
          model: assistant.model.trim(),
          apiKey: trimmedDraft,
          customApiEndpoint: isCustomProvider ? assistant.customApiEndpoint?.trim() : undefined,
        });
        if (!keyRes.ok) {
          setTestBanner({ ok: false, text: keyRes.error || 'Failed to save API key.' });
          onFeedback({ ok: false, text: keyRes.error || 'Failed to save API key.' });
          return;
        }
        setKeyStatusMap((prev) => ({
          ...prev,
          [assistant.provider]: {
            provider: assistant.provider,
            configured: keyRes.configured,
            maskedKey: keyRes.maskedKey,
            updatedAt: keyRes.updatedAt,
          },
        }));
        setApiKeyDraft('');
        setShowApiKeyDraft(false);
      }

      // 2. Run honest connection test against the selected engine
      const testRes = await testAiAssistantConnection({
        provider: assistant.provider,
        model: assistant.model.trim(),
        apiKey: trimmedDraft || undefined,
        customApiEndpoint: isCustomProvider ? assistant.customApiEndpoint?.trim() : undefined,
      });

      const nowIso = new Date().toISOString();
      const payload: AiAssistantSetupConfig = {
        ...assistant,
        assistantName: assistant.assistantName.trim() || 'KenaX AI Assistant',
        model: assistant.model.trim(),
        customApiEndpoint: isCustomProvider ? (assistant.customApiEndpoint || '').trim() : '',
        maxTokens: Math.max(64, Math.min(4096, Number(assistant.maxTokens) || 512)),
        temperature: Math.max(0, Math.min(1, Number(assistant.temperature) || 0)),
        lastTestStatus: testRes.ok ? 'ok' : 'error',
        lastTestMessage: testRes.message,
        lastTestedAt: nowIso,
        updatedAt: nowIso,
      };
      setAssistant(payload);

      await onUpdateSettings({
        aiBotEnabled: payload.enabled,
        aiBotName: payload.assistantName,
        aiBotWelcomeMessage: payload.welcomeMessage,
        aiBotPrompt: payload.systemPrompt,
        aiAssistantSettings: payload,
      });

      setTestBanner({ ok: testRes.ok, text: testRes.message, latencyMs: testRes.latencyMs });
      onFeedback({
        ok: testRes.ok,
        text: testRes.ok
          ? `Saved & connected: ${testRes.message}`
          : `Settings saved, connection test failed: ${testRes.message}`,
      });
    } catch (err: any) {
      const msg = err?.message || 'Save & Test failed.';
      setTestBanner({ ok: false, text: msg });
      onFeedback({ ok: false, text: msg });
    } finally {
      setSavingAssistant(false);
    }
  };

  const handleSyncProducts = async () => {
    setSyncingProducts(true);
    try {
      const res = await syncProductsToAi(productCount);
      const nextAssistant: AiAssistantSetupConfig = {
        ...assistant,
        lastSyncedProductCount: res.syncedCount,
        lastSyncedAt: res.syncedAt,
        updatedAt: res.syncedAt,
      };
      setAssistant(nextAssistant);
      await onUpdateSettings({ aiAssistantSettings: nextAssistant });
      onFeedback({ ok: res.ok, text: res.message || `Synced ${res.syncedCount} products to AI.` });
    } catch (err: any) {
      onFeedback({ ok: false, text: err?.message || 'Product sync failed.' });
    } finally {
      setSyncingProducts(false);
    }
  };

  const handleRunSimulator = async () => {
    const q = simInput.trim();
    if (!q || simRunning) return;
    setSimMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: q }]);
    setSimInput('');
    setSimRunning(true);
    try {
      const sampleProducts = products.slice(0, 30).map((p) => ({
        id: p.id,
        name: p.name,
        price: p.price,
        category: p.category,
        stock: p.stock,
      }));
      const res = await simulateAiAssistantChat({
        question: q,
        provider: assistant.provider,
        model: assistant.model.trim(),
        systemPrompt: assistant.systemPrompt,
        knowledgeBase: assistant.knowledgeBase,
        customApiEndpoint: isCustomProvider ? assistant.customApiEndpoint?.trim() : undefined,
        productsList: sampleProducts,
      });
      const meta = [res.engineLabel, typeof res.latencyMs === 'number' ? `${res.latencyMs}ms` : '']
        .filter(Boolean)
        .join(' · ');
      setSimMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'ai', text: res.reply, meta },
      ]);
    } catch (err: any) {
      setSimMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'ai', text: err?.message || 'Simulator error.' },
      ]);
    } finally {
      setSimRunning(false);
    }
  };

  const handleSaveAppearanceCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAppearance(true);
    try {
      const cleanHex = /^#[0-9A-Fa-f]{6}$/.test(appearance.bubbleColor.trim())
        ? appearance.bubbleColor.trim()
        : '#B23A55';
      const payload: ChatWidgetAppearanceConfig = {
        ...appearance,
        bubbleColor: cleanHex,
        autoOpenDelaySec: Math.max(1, Math.min(120, Number(appearance.autoOpenDelaySec) || 8)),
        updatedAt: new Date().toISOString(),
      };
      await onUpdateSettings({ chatWidgetAppearance: payload });
      onFeedback({ ok: true, text: 'চ্যাট উইজেট অ্যাপিয়ারেন্স সংরক্ষিত হয়েছে।' });
    } catch (err: any) {
      onFeedback({ ok: false, text: err?.message || 'সংরক্ষণ ব্যর্থ হয়েছে।' });
    } finally {
      setSavingAppearance(false);
    }
  };

  const handleSaveHandoffCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingHandoff(true);
    try {
      const payload: ChatHandoffConfig = {
        ...handoff,
        updatedAt: new Date().toISOString(),
      };
      await onUpdateSettings({ chatHandoffSettings: payload });
      onFeedback({ ok: true, text: 'Human Handoff ও সময়সূচি সংরক্ষিত হয়েছে।' });
    } catch (err: any) {
      onFeedback({ ok: false, text: err?.message || 'সংরক্ষণ ব্যর্থ হয়েছে।' });
    } finally {
      setSavingHandoff(false);
    }
  };

  const inputCls =
    'w-full h-10 px-3 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-950 text-[13px] text-[#0F172A] dark:text-white focus:outline-none focus:border-[#B23A55]/60 focus:ring-2 focus:ring-[#B23A55]/10';
  const labelCls = 'block text-[12.5px] font-semibold text-[#334155] dark:text-slate-200 mb-1.5';

  return (
    <div className="space-y-5 max-w-4xl">
      {/* CARD 1: AI Sales Assistant (RAG + Auto Reply) */}
      <form
        onSubmit={handleSaveAndTestAssistant}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#EEF2F7] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#FFF1F4] text-[#B23A55] flex items-center justify-center shrink-0">
              <Bot className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-[#0F172A] dark:text-white leading-tight">
                AI Sales Assistant (RAG + Auto Reply)
              </h2>
              <p className="text-[12px] text-[#64748B] dark:text-slate-400 mt-0.5">
                {activeEngine ? (
                  <>
                    Active: <span className="font-semibold text-[#0F766E]">{activeEngine.activeShortLabel}</span>
                    {activeEngine.activeModel && activeEngine.activeProvider !== 'off' ? ` (${activeEngine.activeModel})` : ''}
                    {' · '}Editing: {currentProviderMeta.shortLabel}
                    {assistant.model && assistant.provider !== 'off' ? ` (${assistant.model})` : ''}
                  </>
                ) : (
                  <>
                    Editing: {currentProviderMeta.shortLabel}
                    {assistant.model && assistant.provider !== 'off' ? ` (${assistant.model})` : ''}
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              data-testid="ai-assistant-provider-status"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] font-semibold border ${
                assistant.provider === 'off'
                  ? 'bg-slate-100 border-slate-200 text-slate-700'
                  : isXadikProvider
                    ? xadikConnected
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                    : assistant.provider === 'kenax_default' || currentKeyStatus?.configured
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              {isXadikProvider
                ? xadikConnected
                  ? <CheckCircle2 className="w-3.5 h-3.5" />
                  : <AlertTriangle className="w-3.5 h-3.5" />
                : assistant.provider === 'kenax_default' || currentKeyStatus?.configured
                  ? <CheckCircle2 className="w-3.5 h-3.5" />
                  : <AlertTriangle className="w-3.5 h-3.5" />}
              <span>
                {assistant.provider === 'off'
                  ? 'চ্যাটবট বন্ধ (OFF)'
                  : isXadikProvider
                    ? xadikConnected
                      ? 'Connected'
                      : 'Not Connected'
                    : assistant.provider === 'kenax_default'
                      ? isCurrentEngineActive
                        ? 'Active (Built-in)'
                        : 'Built-in Ready'
                      : currentKeyStatus?.configured
                        ? 'Key Saved'
                        : 'API Key Required'}
              </span>
            </span>

            <button
              type="button"
              role="switch"
              aria-checked={assistant.enabled}
              aria-label="Enable AI Sales Assistant"
              onClick={() => setAssistant((p) => ({ ...p, enabled: !p.enabled }))}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                assistant.enabled
                  ? 'bg-[#B23A55] border-[#B23A55]'
                  : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                  assistant.enabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {/* Status Summary Banner */}
          {testBanner && (
            <div
              role="status"
              data-testid="ai-connection-test-result"
              className={`px-3.5 py-2.5 rounded-xl border text-[12.5px] font-medium flex items-center gap-2 ${
                testBanner.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              {testBanner.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span className="flex-1 min-w-0 break-words">
                {testBanner.text}
                {typeof testBanner.latencyMs === 'number' ? ` (${testBanner.latencyMs}ms)` : ''}
              </span>
            </div>
          )}

          {/* Active Brain Status Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-[#E5EAF1] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60">
            <div className="flex items-center gap-3 min-w-0">
              <IntegrationLogo id={currentEngineMeta.logoId} name={currentEngineMeta.label} size={34} />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[13px] font-bold text-[#0F172A] dark:text-white">
                    {currentProviderMeta.shortLabel}
                  </span>
                  {isCurrentEngineActive ? (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Active Brain
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                      Inactive
                    </span>
                  )}
                  {assistant.provider === 'off' ? (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                      স্টোরফ্রন্ট বন্ধ থাকবে
                    </span>
                  ) : isXadikProvider ? (
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${xadikConnected ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                      {xadikConnected ? `Connected (${xadikWidgetId}) · ${xadikBotOnline ? 'Bot Online' : 'Offline'}` : 'Not Connected'}
                    </span>
                  ) : assistant.provider === 'kenax_default' ? (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                      {currentKeyStatus?.configured ? 'Key Saved' : 'Built-in Ready'}
                    </span>
                  ) : (
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${currentKeyStatus?.configured ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'}`}>
                      {currentKeyStatus?.configured ? `Key Saved (${currentKeyStatus.maskedKey || '••••'})` : 'Key Missing'}
                    </span>
                  )}
                </div>
                <p className="text-[11.5px] text-[#64748B] truncate mt-0.5">
                  {activeEngine
                    ? `Current active engine: ${activeEngine.activeLabel} (${activeEngine.activeModel})`
                    : 'Only one engine can be active at a time.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              data-testid="ai-activate-engine-btn"
              disabled={activatingEngine || isCurrentEngineActive || (isXadikProvider && !xadikConnected)}
              onClick={() => void handleActivateSelectedEngine()}
              className={`h-9 px-3.5 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-default ${
                isCurrentEngineActive
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#B23A55] hover:bg-[#992F47] text-white'
              }`}
            >
              {activatingEngine ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>{isCurrentEngineActive ? 'Active' : `Activate ${currentProviderMeta.shortLabel}`}</span>
            </button>
          </div>

          {/* Engine / Provider + Model Name / ID */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>
                AI Engine / Provider <span className="text-rose-600">*</span>
              </label>
              <select
                required
                data-testid="ai-provider-select"
                value={assistant.provider}
                onChange={(e) => handleProviderChange(e.target.value as AiProviderKey)}
                className={inputCls}
              >
                {AI_PROVIDER_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelCls}>
                Model Name / ID <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required={!isCustomProvider}
                data-testid="ai-model-input"
                value={assistant.model}
                onChange={(e) => setAssistant((p) => ({ ...p, model: e.target.value }))}
                placeholder="e.g. gemini-4-hydrogen, gpt-5-mini, grok-4.7"
                className={inputCls}
              />
            </div>
          </div>

          {/* Model Preset Chips (hidden for Muse AI / Custom Provider) */}
          {currentProviderMeta.chips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 -mt-2" data-testid="ai-model-chips">
              <span className="text-[11px] font-medium text-[#64748B] mr-1">Presets:</span>
              {currentProviderMeta.chips.map((chip) => {
                const selected = assistant.model === chip;
                return (
                  <button
                    key={chip}
                    type="button"
                    data-testid={`ai-model-chip-${chip}`}
                    onClick={() => setAssistant((p) => ({ ...p, model: chip }))}
                    className={`px-2.5 py-1 rounded-full text-[11.5px] font-mono border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#B23A55] border-[#B23A55] text-white'
                        : 'bg-[#F8FAFC] dark:bg-slate-800 border-[#E5EAF1] dark:border-slate-700 text-[#334155] dark:text-slate-200 hover:border-[#B23A55]/50'
                    }`}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>
          )}

          {/* Custom API Base Endpoint (only for Muse AI / Custom Provider) */}
          {isCustomProvider && (
            <div data-testid="ai-custom-endpoint-wrap">
              <label className={labelCls}>Custom API Base Endpoint (Optional)</label>
              <input
                type="url"
                value={assistant.customApiEndpoint || ''}
                onChange={(e) =>
                  setAssistant((p) => ({ ...p, customApiEndpoint: e.target.value }))
                }
                placeholder="https://api.example.com/v1"
                className={inputCls}
              />
              <p className="text-[11px] text-[#64748B] mt-1">
                Public HTTPS OpenAI-compatible base URL (without /chat/completions).
              </p>
            </div>
          )}

          {/* API Key (Saved) + Bot Name */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>
                API Key {!isXadikProvider && currentKeyStatus?.configured ? '(Saved)' : ''}
              </label>
              {assistant.provider === 'off' ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-[12px] text-[#475569] dark:text-slate-300 space-y-1">
                  <div className="font-semibold text-[#0F172A] dark:text-white">
                    কোনো Chatbot নয় (OFF)
                  </div>
                  <p className="text-[11.5px] text-[#64748B]">
                    {currentProviderMeta.keyHelper}
                  </p>
                </div>
              ) : isXadikProvider ? (
                <div className="rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 p-3 text-[12px] text-[#475569] dark:text-slate-300 space-y-1">
                  <div className="font-semibold text-[#0F172A] dark:text-white">
                    {xadikConnected ? `XADIK AI সংযুক্ত (${xadikWidgetId})` : 'XADIK AI এখনো সংযুক্ত হয়নি'}
                  </div>
                  <p className="text-[11.5px] text-[#64748B]">
                    {currentProviderMeta.keyHelper}
                  </p>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showApiKeyDraft ? 'text' : 'password'}
                      autoComplete="new-password"
                      data-testid="ai-api-key-input"
                      value={apiKeyDraft}
                      onChange={(e) => setApiKeyDraft(e.target.value)}
                      placeholder="•••••••••••• (leave blank to keep saved)"
                      className={`${inputCls} pl-9 pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKeyDraft((prev) => !prev)}
                      aria-label={showApiKeyDraft ? 'Hide API key input' : 'Show API key input'}
                      title={showApiKeyDraft ? 'Hide' : 'Show'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                    >
                      {showApiKeyDraft ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-[#64748B] mt-1 flex flex-wrap items-center gap-1">
                    <span>{currentProviderMeta.keyHelper}</span>
                    {currentProviderMeta.keyUrl && (
                      <a
                        href={currentProviderMeta.keyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 text-[#B23A55] hover:underline font-medium"
                      >
                        <span>Get key</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </p>
                  {currentKeyStatus?.configured && currentKeyStatus.maskedKey && (
                    <p className="text-[11px] text-emerald-700 font-medium mt-0.5">
                      Saved: {currentKeyStatus.maskedKey}
                    </p>
                  )}
                </>
              )}
            </div>

            <div>
              <label className={labelCls}>Bot Name</label>
              <input
                type="text"
                value={assistant.assistantName}
                onChange={(e) => setAssistant((p) => ({ ...p, assistantName: e.target.value }))}
                placeholder="KenaX AI Assistant"
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className={labelCls}>Welcome Message</label>
            <input
              type="text"
              value={assistant.welcomeMessage}
              onChange={(e) => setAssistant((p) => ({ ...p, welcomeMessage: e.target.value }))}
              className={inputCls}
            />
          </div>

          <div>
            <label className={labelCls}>
              System Prompt / Custom Instructions (Bangla &amp; English Sales Rules)
            </label>
            <textarea
              rows={5}
              value={assistant.systemPrompt}
              onChange={(e) => setAssistant((p) => ({ ...p, systemPrompt: e.target.value }))}
              className="w-full p-3 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-950 text-[13px] leading-relaxed text-[#0F172A] dark:text-white focus:outline-none focus:border-[#B23A55]/60 focus:ring-2 focus:ring-[#B23A55]/10"
            />
          </div>

          <div>
            <label className={labelCls}>
              Knowledge Base / FAQ (Store Policies, Delivery, Payment, etc.)
            </label>
            <textarea
              rows={4}
              value={assistant.knowledgeBase || ''}
              onChange={(e) => setAssistant((p) => ({ ...p, knowledgeBase: e.target.value }))}
              placeholder="Delivery charges, COD policy, return window, showroom hours..."
              className="w-full p-3 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-950 text-[13px] leading-relaxed text-[#0F172A] dark:text-white focus:outline-none focus:border-[#B23A55]/60 focus:ring-2 focus:ring-[#B23A55]/10"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[12.5px] font-semibold text-[#334155] dark:text-slate-200">
                  Temperature
                </label>
                <span className="text-[12px] font-semibold text-[#B23A55] tabular-nums">
                  {Number(assistant.temperature).toFixed(1)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={assistant.temperature}
                onChange={(e) =>
                  setAssistant((p) => ({ ...p, temperature: parseFloat(e.target.value) }))
                }
                className="w-full accent-[#B23A55] cursor-pointer"
              />
            </div>

            <div>
              <label className={labelCls}>Max Tokens</label>
              <input
                type="number"
                min={64}
                max={4096}
                step={32}
                value={assistant.maxTokens}
                onChange={(e) =>
                  setAssistant((p) => ({ ...p, maxTokens: Number(e.target.value) }))
                }
                className={inputCls}
              />
            </div>
          </div>

          <div className="divide-y divide-[#F1F5F9] dark:divide-slate-800 pt-2 border-t border-[#EEF2F7] dark:border-slate-800">
            <SwitchToggle
              label="Image Understanding"
              checked={assistant.imageUnderstanding}
              onChange={(imageUnderstanding) => setAssistant((p) => ({ ...p, imageUnderstanding }))}
            />
            <SwitchToggle
              label="Product Recommendations"
              checked={assistant.productRecommendations}
              onChange={(productRecommendations) =>
                setAssistant((p) => ({ ...p, productRecommendations }))
              }
            />
            <SwitchToggle
              label="Auto-escalate on Human Request"
              checked={assistant.autoEscalateHuman}
              onChange={(autoEscalateHuman) => setAssistant((p) => ({ ...p, autoEscalateHuman }))}
            />
            <SwitchToggle
              label="Typing Indicator"
              checked={assistant.typingIndicator}
              onChange={(typingIndicator) => setAssistant((p) => ({ ...p, typingIndicator }))}
            />
          </div>

          {/* Primary Actions: Sync Products + Save & Test Connection */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#EEF2F7] dark:border-slate-800">
            <button
              type="button"
              disabled={syncingProducts}
              data-testid="sync-products-ai-btn"
              onClick={handleSyncProducts}
              className="h-10 px-4 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 hover:bg-[#EEF2F7] text-[#1E293B] dark:text-slate-100 text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${syncingProducts ? 'animate-spin' : ''}`} />
              <span>Sync Products to AI ({productCount})</span>
            </button>

            <button
              type="submit"
              disabled={savingAssistant}
              data-testid="save-ai-assistant-card"
              className="h-10 px-5 rounded-xl bg-[#B23A55] hover:bg-[#992F47] text-white text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {savingAssistant ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <PlugZap className="w-4 h-4" />
              )}
              <span>Save &amp; Test Connection</span>
            </button>
          </div>

          {typeof assistant.lastSyncedProductCount === 'number' && assistant.lastSyncedAt && (
            <p className="text-[11px] text-[#64748B] -mt-2">
              Last product sync: {assistant.lastSyncedProductCount} products ·{' '}
              {new Date(assistant.lastSyncedAt).toLocaleString()}
            </p>
          )}

          {/* Live AI Chat Simulator */}
          <div className="rounded-xl border border-[#E5EAF1] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#E5EAF1] dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[12.5px] font-bold text-[#0F172A] dark:text-white">
                <FlaskConical className="w-4 h-4 text-[#B23A55]" />
                <span>Live AI Chat Simulator</span>
              </div>
              {simMessages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSimMessages([])}
                  className="text-[11px] font-medium text-[#64748B] hover:text-[#B23A55] cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="p-3 space-y-2.5 max-h-56 overflow-y-auto admin-sidebar-scroll">
              {simMessages.length === 0 ? (
                <p className="text-[12px] text-[#64748B] py-4 text-center">
                  Ask a Bangla or English question below to test this engine before going live.
                </p>
              ) : (
                simMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[12.5px] leading-relaxed whitespace-pre-wrap break-words border ${
                        m.role === 'user'
                          ? 'bg-[#B23A55] text-white border-[#B23A55]'
                          : 'bg-white dark:bg-slate-900 text-[#1E293B] dark:text-slate-100 border-[#E5EAF1] dark:border-slate-800'
                      }`}
                    >
                      {m.text}
                    </div>
                    {m.meta && (
                      <span className="text-[10px] text-[#94A3B8] mt-0.5 px-1">{m.meta}</span>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="p-2.5 border-t border-[#E5EAF1] dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2">
              <input
                type="text"
                data-testid="ai-simulator-input"
                value={simInput}
                onChange={(e) => setSimInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleRunSimulator();
                  }
                }}
                placeholder="e.g. ডেলিভারি চার্জ কত? / What is your COD policy?"
                className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[12.5px] focus:outline-none focus:border-[#B23A55]/60"
              />
              <button
                type="button"
                disabled={!simInput.trim() || simRunning}
                data-testid="ai-simulator-send"
                onClick={() => void handleRunSimulator()}
                className="h-9 px-3.5 rounded-lg bg-[#1E293B] hover:bg-[#0F172A] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
              >
                {simRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>Test</span>
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* CARD 2: Chat Widget Appearance */}
      <form
        onSubmit={handleSaveAppearanceCard}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#FFF1F4] text-[#B23A55] flex items-center justify-center">
            <Palette className="w-[18px] h-[18px]" />
          </div>
          <div>
            <h2 className="text-[15px] font-bold text-[#0F172A] dark:text-white">
              চ্যাট উইজেট অ্যাপিয়ারেন্স
            </h2>
            <p className="text-[12px] text-[#64748B] dark:text-slate-400">
              স্টোরফ্রন্টের ফ্লোটিং বাবল ও হেডার ডিজাইন
            </p>
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>অবস্থান (Position)</label>
                <select
                  value={appearance.position}
                  onChange={(e) =>
                    setAppearance((p) => ({
                      ...p,
                      position: e.target.value as 'bottom-right' | 'bottom-left',
                    }))
                  }
                  className={inputCls}
                >
                  <option value="bottom-right">নিচে ডানে (Bottom Right)</option>
                  <option value="bottom-left">নিচে বামে (Bottom Left)</option>
                </select>
              </div>

              <div>
                <label className={labelCls}>বাবল আইকন</label>
                <select
                  value={appearance.bubbleIcon}
                  onChange={(e) =>
                    setAppearance((p) => ({ ...p, bubbleIcon: e.target.value as BubbleIconKey }))
                  }
                  className={inputCls}
                >
                  {BUBBLE_ICONS.map((ic) => (
                    <option key={ic.id} value={ic.id}>
                      {ic.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className={labelCls}>বাবল রঙ (Bubble Color)</label>
              <div className="flex items-center gap-2.5">
                <input
                  type="color"
                  value={/^#[0-9A-Fa-f]{6}$/.test(appearance.bubbleColor) ? appearance.bubbleColor : '#B23A55'}
                  onChange={(e) => setAppearance((p) => ({ ...p, bubbleColor: e.target.value }))}
                  className="w-11 h-10 rounded-xl border border-[#E5EAF1] p-1 bg-white cursor-pointer"
                />
                <input
                  type="text"
                  value={appearance.bubbleColor}
                  onChange={(e) => setAppearance((p) => ({ ...p, bubbleColor: e.target.value }))}
                  placeholder="#B23A55"
                  className={`${inputCls} font-mono uppercase`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>হেডার শিরোনাম</label>
                <input
                  type="text"
                  value={appearance.headerTitle}
                  onChange={(e) => setAppearance((p) => ({ ...p, headerTitle: e.target.value }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>সাবটাইটেল / অনলাইন টেক্সট</label>
                <input
                  type="text"
                  value={appearance.headerSubtitle}
                  onChange={(e) => setAppearance((p) => ({ ...p, headerSubtitle: e.target.value }))}
                  className={inputCls}
                />
              </div>
            </div>

            <div className="divide-y divide-[#F1F5F9] dark:divide-slate-800 border-t border-[#EEF2F7] dark:border-slate-800 pt-2">
              <SwitchToggle
                label="মোবাইলে দেখান"
                checked={appearance.showOnMobile}
                onChange={(showOnMobile) => setAppearance((p) => ({ ...p, showOnMobile }))}
              />
              <SwitchToggle
                label="অপঠিত ব্যাজ"
                checked={appearance.unreadBadge}
                onChange={(unreadBadge) => setAppearance((p) => ({ ...p, unreadBadge }))}
              />
              <SwitchToggle
                label="সাউন্ড নোটিফিকেশন"
                checked={appearance.soundEnabled}
                onChange={(soundEnabled) => setAppearance((p) => ({ ...p, soundEnabled }))}
              />
              <div className="flex items-center justify-between gap-4 py-2">
                <span className="text-[13px] font-semibold text-[#1E293B] dark:text-slate-100">
                  অটো-ওপেন (বিলম্ব পর)
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={120}
                    disabled={!appearance.autoOpenEnabled}
                    value={appearance.autoOpenDelaySec}
                    onChange={(e) =>
                      setAppearance((p) => ({ ...p, autoOpenDelaySec: Number(e.target.value) }))
                    }
                    className="w-16 h-8 px-2 rounded-lg border border-[#E5EAF1] text-xs text-center disabled:opacity-40"
                  />
                  <span className="text-xs text-[#64748B]">সেকেন্ড</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={appearance.autoOpenEnabled}
                    onClick={() =>
                      setAppearance((p) => ({ ...p, autoOpenEnabled: !p.autoOpenEnabled }))
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                      appearance.autoOpenEnabled
                        ? 'bg-[#B23A55] border-[#B23A55]'
                        : 'bg-slate-200 border-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                        appearance.autoOpenEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Live Mini Preview */}
          <div className="lg:col-span-5 flex flex-col justify-between">
            <div className="rounded-2xl bg-[#F4F6FA] dark:bg-slate-950 border border-[#E5EAF1] dark:border-slate-800 p-4 flex flex-col justify-between min-h-[260px]">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#7C8DA6] mb-3">
                লাইভ প্রিভিউ
              </div>

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-sm overflow-hidden">
                <div
                  style={{ backgroundColor: appearance.bubbleColor || '#B23A55' }}
                  className="px-3.5 py-3 text-white flex items-center gap-2.5"
                >
                  <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                    <PreviewIcon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold truncate">
                      {appearance.headerTitle || 'KenaX BD'}
                    </div>
                    <div className="text-[10.5px] opacity-90 truncate">
                      {appearance.headerSubtitle || 'অনলাইন'}
                    </div>
                  </div>
                </div>
                <div className="p-3 bg-[#F8FAFC] dark:bg-slate-950">
                  <div className="inline-block rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] px-3 py-2 text-[11.5px] text-[#334155] dark:text-slate-200 max-w-[90%]">
                    {assistant.welcomeMessage || 'আসসালামু আলাইকুম! কীভাবে সাহায্য করতে পারি?'}
                  </div>
                </div>
              </div>

              <div
                className={`mt-4 flex ${
                  appearance.position === 'bottom-left' ? 'justify-start' : 'justify-end'
                }`}
              >
                <div className="relative">
                  <div
                    style={{ backgroundColor: appearance.bubbleColor || '#B23A55' }}
                    className="w-12 h-12 rounded-full text-white shadow-md flex items-center justify-center"
                  >
                    <PreviewIcon className="w-5 h-5" />
                  </div>
                  {appearance.unreadBadge && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                      1
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[#EEF2F7] dark:border-slate-800 flex justify-end">
          <button
            type="submit"
            disabled={savingAppearance}
            data-testid="save-widget-appearance-card"
            className="h-10 px-5 rounded-xl bg-[#B23A55] hover:bg-[#992F47] text-white text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {savingAppearance ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>সংরক্ষণ করুন</span>
          </button>
        </div>
      </form>

      {/* CARD 3: Human Handoff & Availability */}
      <form
        onSubmit={handleSaveHandoffCard}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#FFF1F4] text-[#B23A55] flex items-center justify-center">
            <Headphones className="w-[18px] h-[18px]" />
          </div>
          <div>
            <h2 className="text-[15px] font-bold text-[#0F172A] dark:text-white">
              হিউম্যান হ্যান্ডঅফ ও সময়সূচি
            </h2>
            <p className="text-[12px] text-[#64748B] dark:text-slate-400">
                কখন মানব প্রতিনিধির কাছে চ্যাট যাবে ও অফলাইন বার্তা
            </p>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="divide-y divide-[#F1F5F9] dark:divide-slate-800">
            <SwitchToggle
              label="হিউম্যান হ্যান্ডঅফ চালু রাখুন"
              checked={handoff.enableHumanHandoff}
              onChange={(enableHumanHandoff) =>
                setHandoff((p) => ({ ...p, enableHumanHandoff }))
              }
            />
            <SwitchToggle
              label="মানব সহায়তার অনুরোধে স্টাফকে নোটিফাই করুন"
              checked={handoff.notifyStaffOnHumanRequest}
              onChange={(notifyStaffOnHumanRequest) =>
                setHandoff((p) => ({ ...p, notifyStaffOnHumanRequest }))
              }
            />
            <SwitchToggle
              label="অফিস সময়ের বাইরে AI উত্তর দেবে"
              checked={handoff.aiRepliesOutsideHours}
              onChange={(aiRepliesOutsideHours) =>
                setHandoff((p) => ({ ...p, aiRepliesOutsideHours }))
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>অফিস শুরু</label>
              <input
                type="time"
                value={handoff.businessHoursStart}
                onChange={(e) =>
                  setHandoff((p) => ({ ...p, businessHoursStart: e.target.value }))
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>অফিস শেষ</label>
              <input
                type="time"
                value={handoff.businessHoursEnd}
                onChange={(e) =>
                  setHandoff((p) => ({ ...p, businessHoursEnd: e.target.value }))
                }
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className={labelCls}>অফলাইন বার্তা</label>
            <textarea
              rows={3}
              value={handoff.offlineMessage}
              onChange={(e) => setHandoff((p) => ({ ...p, offlineMessage: e.target.value }))}
              className="w-full p-3 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-950 text-[13px] leading-relaxed text-[#0F172A] dark:text-white focus:outline-none focus:border-[#B23A55]/60 focus:ring-2 focus:ring-[#B23A55]/10"
            />
          </div>

          <div className="flex justify-end pt-2 border-t border-[#EEF2F7] dark:border-slate-800">
            <button
              type="submit"
              disabled={savingHandoff}
              data-testid="save-handoff-card"
              className="h-10 px-5 rounded-xl bg-[#B23A55] hover:bg-[#992F47] text-white text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {savingHandoff ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>সংরক্ষণ করুন</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

interface TelegramStaffAlertsCardProps {
  settings: SiteSettings;
  telegramIntegration?: IntegrationPublicState;
  onUpdateSettings: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  onFeedback: (msg: { ok: boolean; text: string }) => void;
  onRefreshHub: () => Promise<void> | void;
  onOpenFullTelegramTab?: () => void;
}

export const TelegramStaffAlertsCard: React.FC<TelegramStaffAlertsCardProps> = ({
  settings,
  telegramIntegration,
  onUpdateSettings,
  onFeedback,
  onRefreshHub,
  onOpenFullTelegramTab,
}) => {
  const existing = settings.telegramStaffAlerts;
  const isConnected = Boolean(
    telegramIntegration &&
      !telegramIntegration.disconnected &&
      telegramIntegration.status === 'connected'
  );

  const [form, setForm] = useState<TelegramStaffAlertsConfig>({
    enabled: existing?.enabled ?? isConnected,
    chatId: existing?.chatId || String(telegramIntegration?.publicConfig?.superAdminChatId || ''),
    alertNewOrder: existing?.alertNewOrder ?? true,
    alertHumanChatRequest: existing?.alertHumanChatRequest ?? true,
    alertLowStock: existing?.alertLowStock ?? true,
    alertNewReview: existing?.alertNewReview ?? false,
  });
  const [botTokenDraft, setBotTokenDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const inputCls =
    'w-full h-10 px-3 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-950 text-[13px] text-[#0F172A] dark:text-white focus:outline-none focus:border-[#B23A55]/60 focus:ring-2 focus:ring-[#B23A55]/10';
  const labelCls = 'block text-[12.5px] font-semibold text-[#334155] dark:text-slate-200 mb-1.5';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (botTokenDraft.trim() || form.chatId.trim()) {
        await connectIntegration(
          'telegram',
          { superAdminChatId: form.chatId.trim() },
          botTokenDraft.trim() ? { botToken: botTokenDraft.trim() } : {}
        ).catch(() => {});
        setBotTokenDraft('');
        await onRefreshHub();
      }
      await onUpdateSettings({
        telegramStaffAlerts: {
          ...form,
          chatId: form.chatId.trim(),
          updatedAt: new Date().toISOString(),
        },
      });
      onFeedback({ ok: true, text: 'Telegram স্টাফ অ্যালার্ট সেটিংস সংরক্ষিত হয়েছে।' });
    } catch (err: any) {
      onFeedback({ ok: false, text: err?.message || 'সংরক্ষণ ব্যর্থ হয়েছে।' });
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async () => {
    setTesting(true);
    try {
      const outcome = await runClientIntegrationTest(telegramIntegration || 'telegram', settings);
      onFeedback({ ok: outcome.ok, text: outcome.messageBn });
    } catch (err: any) {
      onFeedback({ ok: false, text: err?.message || 'টেস্ট পাঠানো যায়নি।' });
    } finally {
      setTesting(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[#EEF2F7] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
            <Send className="w-[18px] h-[18px]" />
          </div>
          <div>
            <h2 className="text-[15px] font-bold text-[#0F172A] dark:text-white">
              Telegram স্টাফ অ্যালার্ট
            </h2>
            <p className="text-[12px] text-[#64748B] dark:text-slate-400">
              নতুন অর্ডার, মানব সহায়তা অনুরোধ ও স্টক সতর্কতা
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-semibold border ${
            isConnected
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-slate-50 border-slate-200 text-slate-600'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{isConnected ? 'সংযুক্ত' : 'সংযুক্ত নয়'}</span>
        </span>
      </div>

      <div className="p-5 space-y-4">
        <SwitchToggle
          label="Telegram স্টাফ অ্যালার্ট চালু রাখুন"
          checked={form.enabled}
          onChange={(enabled) => setForm((p) => ({ ...p, enabled }))}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Bot Token (মাস্কড)</label>
            <input
              type="password"
              autoComplete="new-password"
              value={botTokenDraft}
              onChange={(e) => setBotTokenDraft(e.target.value)}
              placeholder={
                telegramIntegration?.secretMeta?.botToken?.configured
                  ? 'সংরক্ষিত (নিরাপত্তার জন্য লুকানো)'
                  : 'নতুন Bot Token দিন...'
              }
              className={inputCls}
            />
          </div>

          <div>
            <label className={labelCls}>Chat ID</label>
            <input
              type="text"
              value={form.chatId}
              onChange={(e) => setForm((p) => ({ ...p, chatId: e.target.value }))}
              placeholder="-1001234567890"
              className={`${inputCls} font-mono`}
            />
          </div>
        </div>

        <div className="pt-2 border-t border-[#EEF2F7] dark:border-slate-800 space-y-2">
          <p className="text-[12.5px] font-semibold text-[#334155] dark:text-slate-200">
            কোন ইভেন্টে অ্যালার্ট যাবে
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(
              [
                ['alertNewOrder', 'নতুন অর্ডার'],
                ['alertHumanChatRequest', 'মানব চ্যাট অনুরোধ'],
                ['alertLowStock', 'লো স্টক সতর্কতা'],
                ['alertNewReview', 'নতুন রিভিউ'],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-[#FAFBFD] dark:bg-slate-950 text-[13px] text-[#1E293B] dark:text-slate-200 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={form[key]}
                  onChange={(e) => setForm((p) => ({ ...p, [key]: e.target.checked }))}
                  className="w-4 h-4 accent-[#B23A55] rounded cursor-pointer"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#EEF2F7] dark:border-slate-800">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={testing}
              onClick={handleSendTest}
              className="h-9 px-3.5 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] text-[12.5px] font-semibold text-[#334155] dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>টেস্ট পাঠান</span>
            </button>
            {onOpenFullTelegramTab && (
              <button
                type="button"
                onClick={onOpenFullTelegramTab}
                className="h-9 px-3 rounded-xl text-[12.5px] font-semibold text-[#475569] hover:text-[#0F172A] inline-flex items-center gap-1 cursor-pointer"
              >
                <span>পূর্ণ Telegram বট</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={saving}
            data-testid="save-telegram-alerts-card"
            className="h-10 px-5 rounded-xl bg-[#B23A55] hover:bg-[#992F47] text-white text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>সংরক্ষণ করুন</span>
          </button>
        </div>
      </div>
    </form>
  );
};
