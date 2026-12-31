import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Cpu,
  FileText,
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
  ChevronDown,
  PowerOff,
  Trash2,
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
import {
  connectIntegration,
  fetchStorefrontXadikWidgetConfig,
  INTEGRATIONS_UPDATED_EVENT,
} from '../../../lib/integrationsApiClient.ts';
import { runClientIntegrationTest } from '../../../lib/integrationHealthTester.ts';
import { IntegrationLogo } from './IntegrationLogo.tsx';
import {
  DEFAULT_GEMINI_MODEL_ID,
  LATEST_FREE_GEMINI_MODELS,
  getEngineMeta,
} from '../../../lib/aiEngineRegistry.ts';

type AiProviderKey = AiAssistantProviderKey;
type BubbleIconKey = ChatWidgetAppearanceConfig['bubbleIcon'];
type AccordionSectionId =
  | 'engine'
  | 'identity'
  | 'instructions'
  | 'widget'
  | 'handoff'
  | 'test';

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
    defaultModel: DEFAULT_GEMINI_MODEL_ID,
    chips: [...LATEST_FREE_GEMINI_MODELS],
    keyHelper: 'Uses KenaX BD existing AI & rule/catalog engine. Optional key overrides the built-in server key.',
  },
  {
    key: 'gemini',
    label: 'Google Gemini (Recommended - Free Tier Available)',
    shortLabel: 'Google Gemini',
    defaultModel: DEFAULT_GEMINI_MODEL_ID,
    chips: [...LATEST_FREE_GEMINI_MODELS],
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

const ENGINE_DISPLAY_NAME: Record<AiProviderKey, string> = {
  kenax_default: 'KenaX বিল্ট-ইন',
  gemini: 'Gemini',
  openai: 'OpenAI',
  xai_grok: 'Grok',
  anthropic: 'Claude',
  muse_custom: 'Muse AI',
  xadik_ai: 'XADIK AI',
  off: 'বন্ধ',
};

const BUBBLE_ICONS: Array<{ id: BubbleIconKey; label: string; Icon: React.FC<{ className?: string }> }> = [
  { id: 'message-circle', label: 'মেসেজ বাবল', Icon: MessageCircle },
  { id: 'message-square', label: 'চ্যাট বক্স', Icon: MessageSquare },
  { id: 'bot', label: 'AI বট', Icon: Bot },
  { id: 'sparkles', label: 'স্পার্ক', Icon: Sparkles },
  { id: 'headphones', label: 'সাপোর্ট', Icon: Headphones },
];

function normalizeHexColor(raw?: string, fallback = '#B23A55'): string {
  const cleaned = String(raw || '').trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(cleaned)) {
    return cleaned.toUpperCase();
  }
  const shortMatch = cleaned.match(/^#([0-9A-Fa-f])([0-9A-Fa-f])([0-9A-Fa-f])$/);
  if (shortMatch) {
    return `#${shortMatch[1]}${shortMatch[1]}${shortMatch[2]}${shortMatch[2]}${shortMatch[3]}${shortMatch[3]}`.toUpperCase();
  }
  return fallback;
}

function normalizeTextForDedupe(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n+/g, '\n')
    .trim();
}

function dedupeSystemPromptText(primary?: string, secondary?: string): string {
  const candidates = [String(primary || '').trim(), String(secondary || '').trim()].filter(Boolean);
  if (candidates.length === 0) return DEFAULT_SYSTEM_PROMPT;

  const seenExact = new Set<string>();
  const seenTagBodies = new Set<string>();
  const resultBlocks: string[] = [];

  for (const raw of candidates) {
    const normalizedInput = raw
      .replace(/\r\n/g, '\n')
      // Ensure tagged template blocks separated by single newlines split cleanly
      .replace(/\n(?=\[(?:অভ্যর্থনা|ডেলিভারি|পেমেন্ট|অর্ডার ফ্লো)\]\s*:)/g, '\n\n');

    const blocks = normalizedInput
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);

    for (const block of blocks) {
      const exactKey = normalizeTextForDedupe(block);
      if (!exactKey || seenExact.has(exactKey)) continue;

      const tagMatch = block.match(/^\[(অভ্যর্থনা|ডেলিভারি|পেমেন্ট|অর্ডার ফ্লো)\]\s*:\s*([\s\S]*)$/);
      if (tagMatch) {
        const tagKey = `${tagMatch[1]}::${normalizeTextForDedupe(tagMatch[2])}`;
        if (seenTagBodies.has(tagKey)) continue;
        seenTagBodies.add(tagKey);
      }

      seenExact.add(exactKey);
      resultBlocks.push(block);
    }
  }

  return resultBlocks.join('\n\n') || DEFAULT_SYSTEM_PROMPT;
}

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] || d);
}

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
    systemPrompt: dedupeSystemPromptText(existing?.systemPrompt, settings.aiBotPrompt),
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
    bubbleColor: normalizeHexColor(existing?.bubbleColor, '#B23A55'),
    bubbleIcon: existing?.bubbleIcon || 'message-circle',
    headerTitle: existing?.headerTitle || settings.siteName || 'KenaX BD',
    headerSubtitle: existing?.headerSubtitle || 'অনলাইন',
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
  disabled?: boolean;
  id?: string;
}> = ({ checked, onChange, label, disabled = false, id }) => (
  <div className="flex items-center justify-between gap-4 py-3.5 min-h-[52px]">
    <label
      htmlFor={id}
      className="text-[14px] font-medium text-[#1E293B] dark:text-slate-100 leading-[1.5] cursor-pointer select-none"
    >
      {label}
    </label>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111827] ${
        checked
          ? 'bg-[#0F766E] border-[#0F766E]'
          : 'bg-[#E2DDD2] dark:bg-slate-700 border-[#D5CEBF] dark:border-slate-600'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform duration-150 motion-reduce:transition-none ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  </div>
);

interface AccordionCardProps {
  id: AccordionSectionId;
  title: string;
  summary: React.ReactNode;
  icon: React.ReactNode;
  isOpen: boolean;
  onToggle: (id: AccordionSectionId) => void;
  registerRef: (id: AccordionSectionId, el: HTMLElement | null) => void;
  children: React.ReactNode;
}

const AccordionCard: React.FC<AccordionCardProps> = ({
  id,
  title,
  summary,
  icon,
  isOpen,
  onToggle,
  registerRef,
  children,
}) => {
  const panelId = `ai-setup-section-panel-${id}`;
  const triggerId = `ai-setup-section-trigger-${id}`;

  return (
    <section
      ref={(el) => registerRef(id, el)}
      className={`rounded-2xl bg-white dark:bg-[#111827] border transition-colors ${
        isOpen
          ? 'border-[#0F766E]/45 dark:border-teal-500/45 shadow-[0_2px_10px_rgba(15,118,110,0.06)]'
          : 'border-[#E7E0D0] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-[#D7CEBC] dark:hover:border-slate-700'
      }`}
    >
      <button
        id={triggerId}
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        data-testid={`ai-accordion-trigger-${id}`}
        onClick={() => onToggle(id)}
        className="w-full px-4 sm:px-5 py-4 min-h-[60px] flex items-center justify-between gap-3 text-left rounded-2xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/35"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
              isOpen
                ? 'bg-[#0F766E] text-white'
                : 'bg-[#FFF3DA] dark:bg-slate-800 text-[#0F766E] dark:text-teal-300'
            }`}
          >
            {icon}
          </span>
          <span className="text-[15px] font-semibold text-[#0F172A] dark:text-white leading-snug truncate">
            {title}
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 max-w-[52%] sm:max-w-[56%]">
          <span className="text-[12.5px] sm:text-[13px] font-medium text-[#475569] dark:text-slate-300 truncate tabular-nums">
            {summary}
          </span>
          <ChevronDown
            className={`w-4 h-4 shrink-0 text-[#475569] dark:text-slate-400 transition-transform duration-200 motion-reduce:transition-none ${
              isOpen ? 'rotate-180 text-[#0F766E] dark:text-teal-400' : ''
            }`}
          />
        </div>
      </button>

      <div
        id={panelId}
        role="region"
        aria-labelledby={triggerId}
        aria-hidden={!isOpen}
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
          isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden">
          <div
            className={`border-t border-[#EFE9DC] dark:border-slate-800 ${
              isOpen ? '' : 'invisible pointer-events-none'
            }`}
          >
            {children}
          </div>
        </div>
      </div>
    </section>
  );
};

const SettingsSkeleton: React.FC = () => (
  <div
    className="kx-ai-setup-font rounded-2xl bg-[#FFF9EC] dark:bg-[#0B1120] p-4 sm:p-6 pb-24"
    aria-busy="true"
    aria-label="লোড হচ্ছে"
  >
    <div className="max-w-3xl mx-auto space-y-3 animate-pulse">
      <div className="pb-3 space-y-2">
        <div className="h-7 w-52 rounded-lg bg-[#E9E1CE] dark:bg-slate-800" />
        <div className="h-4 w-36 rounded bg-[#E9E1CE]/80 dark:bg-slate-800/70" />
      </div>
      {Array.from({ length: 5 }).map((_, idx) => (
        <div
          key={idx}
          className="h-[64px] rounded-2xl bg-white dark:bg-[#111827] border border-[#E7E0D0] dark:border-slate-800 px-5 flex items-center justify-between"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#F4ECE0] dark:bg-slate-800" />
            <div className="h-4 w-28 rounded bg-[#EAE3D5] dark:bg-slate-800" />
          </div>
          <div className="h-3.5 w-20 rounded bg-[#EFE9DC] dark:bg-slate-800" />
        </div>
      ))}
    </div>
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
  const [initialLoading, setInitialLoading] = useState(true);
  // ALL sections collapsed by default; only ONE open at a time
  const [openSection, setOpenSection] = useState<AccordionSectionId | null>(null);
  const [showAdvancedParams, setShowAdvancedParams] = useState(false);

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

  const [savingAll, setSavingAll] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [syncingProducts, setSyncingProducts] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string; latencyMs?: number } | null>(null);

  // Live AI Chat Test state
  const [simInput, setSimInput] = useState('');
  const [simRunning, setSimRunning] = useState(false);
  const [simMessages, setSimMessages] = useState<
    Array<{ id: string; role: 'user' | 'ai'; text: string; meta?: string }>
  >([]);
  const simInputRef = useRef<HTMLInputElement | null>(null);

  const [activeEngine, setActiveEngine] = useState<ActiveEngineInfo | null>(null);
  const [xadikConnected, setXadikConnected] = useState<boolean>(false);
  const [xadikBotOnline, setXadikBotOnline] = useState<boolean>(false);
  const [xadikWidgetId, setXadikWidgetId] = useState<string>('');

  const hasLoadedOnceRef = useRef(false);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const feedbackTimerRef = useRef<number | null>(null);

  const registerSectionRef = (id: AccordionSectionId, el: HTMLElement | null) => {
    sectionRefs.current[id] = el;
  };

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setAssistant(resolveDefaultAiAssistantSettings(settings));
  }, [
    settings.aiAssistantSettings,
    settings.aiBotEnabled,
    settings.aiBotName,
    settings.aiBotWelcomeMessage,
    settings.aiBotPrompt,
  ]);

  useEffect(() => {
    setAppearance(resolveDefaultWidgetAppearance(settings));
  }, [settings.chatWidgetAppearance]);

  useEffect(() => {
    setHandoff(resolveDefaultHandoffSettings(settings));
  }, [settings.chatHandoffSettings]);

  const refreshLiveAiState = React.useCallback(async (isInitial = false) => {
    const tasks = await Promise.allSettled([
      fetchAiAssistantKeyStatus(),
      fetchActiveAiEngineApi(),
      fetchStorefrontXadikWidgetConfig(),
    ]);

    const keyRes = tasks[0];
    if (keyRes.status === 'fulfilled' && keyRes.value) {
      setKeyStatusMap(keyRes.value);
    }

    const activeRes = tasks[1];
    if (activeRes.status === 'fulfilled' && activeRes.value?.activeEngine) {
      setActiveEngine(activeRes.value.activeEngine);
    }

    const xadikRes = tasks[2];
    if (xadikRes.status === 'fulfilled' && xadikRes.value) {
      setXadikConnected(Boolean(xadikRes.value.connected && xadikRes.value.widgetId));
      setXadikBotOnline(Boolean(xadikRes.value.botOnline));
      setXadikWidgetId(String(xadikRes.value.widgetId || ''));
      if (xadikRes.value.activeEngine) {
        setActiveEngine((prev) => prev || (xadikRes.value.activeEngine as ActiveEngineInfo));
      }
    }

    if (isInitial) {
      hasLoadedOnceRef.current = true;
      setInitialLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshLiveAiState(!hasLoadedOnceRef.current);
    const onSync = () => void refreshLiveAiState(false);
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
  const isOffProvider = assistant.provider === 'off';
  const activeEngineFrontendKey: AiProviderKey | null = activeEngine
    ? getEngineMeta(activeEngine.activeProvider).frontendKey
    : null;
  const effectiveEngineKey: AiProviderKey = activeEngineFrontendKey || assistant.provider;
  const effectiveEngineName = ENGINE_DISPLAY_NAME[effectiveEngineKey] || 'XADIK AI';
  const productCount = products.length;

  // Saved baselines so dirty state + Cancel work accurately
  const savedAssistantBaseline = useMemo(
    () => resolveDefaultAiAssistantSettings(settings),
    [settings]
  );
  const savedAppearanceBaseline = useMemo(
    () => resolveDefaultWidgetAppearance(settings),
    [settings]
  );
  const savedHandoffBaseline = useMemo(
    () => resolveDefaultHandoffSettings(settings),
    [settings]
  );

  const isAssistantDirty =
    Boolean(apiKeyDraft.trim()) ||
    assistant.enabled !== savedAssistantBaseline.enabled ||
    assistant.provider !== savedAssistantBaseline.provider ||
    assistant.model !== savedAssistantBaseline.model ||
    (assistant.customApiEndpoint || '') !== (savedAssistantBaseline.customApiEndpoint || '') ||
    assistant.assistantName !== savedAssistantBaseline.assistantName ||
    assistant.welcomeMessage !== savedAssistantBaseline.welcomeMessage ||
    assistant.systemPrompt !== savedAssistantBaseline.systemPrompt ||
    (assistant.knowledgeBase || '') !== (savedAssistantBaseline.knowledgeBase || '') ||
    assistant.temperature !== savedAssistantBaseline.temperature ||
    assistant.maxTokens !== savedAssistantBaseline.maxTokens ||
    assistant.imageUnderstanding !== savedAssistantBaseline.imageUnderstanding ||
    assistant.productRecommendations !== savedAssistantBaseline.productRecommendations ||
    assistant.autoEscalateHuman !== savedAssistantBaseline.autoEscalateHuman ||
    assistant.typingIndicator !== savedAssistantBaseline.typingIndicator;

  const isAppearanceDirty =
    appearance.position !== savedAppearanceBaseline.position ||
    appearance.bubbleColor !== savedAppearanceBaseline.bubbleColor ||
    appearance.bubbleIcon !== savedAppearanceBaseline.bubbleIcon ||
    appearance.headerTitle !== savedAppearanceBaseline.headerTitle ||
    appearance.headerSubtitle !== savedAppearanceBaseline.headerSubtitle ||
    appearance.showOnMobile !== savedAppearanceBaseline.showOnMobile ||
    appearance.unreadBadge !== savedAppearanceBaseline.unreadBadge ||
    appearance.autoOpenEnabled !== savedAppearanceBaseline.autoOpenEnabled ||
    appearance.autoOpenDelaySec !== savedAppearanceBaseline.autoOpenDelaySec ||
    appearance.soundEnabled !== savedAppearanceBaseline.soundEnabled;

  const isHandoffDirty =
    handoff.enableHumanHandoff !== savedHandoffBaseline.enableHumanHandoff ||
    handoff.notifyStaffOnHumanRequest !== savedHandoffBaseline.notifyStaffOnHumanRequest;

  const isDirty = isAssistantDirty || isAppearanceDirty || isHandoffDirty;

  const handleToggleSection = (id: AccordionSectionId) => {
    setOpenSection((prev) => {
      const next = prev === id ? null : id;
      if (next) {
        window.setTimeout(() => {
          if (next === 'test') {
            simInputRef.current?.focus({ preventScroll: true });
          }
          if (window.innerWidth < 768) {
            sectionRefs.current[next]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        }, 120);
      }
      return next;
    });
  };

  const handleCancelChanges = () => {
    setAssistant(savedAssistantBaseline);
    setAppearance(savedAppearanceBaseline);
    setHandoff(savedHandoffBaseline);
    setApiKeyDraft('');
    setShowApiKeyDraft(false);
    setTestResult(null);
    setSaveFeedback(null);
  };

  const handleProviderChange = (nextProvider: AiProviderKey) => {
    const meta = PROVIDER_META_MAP[nextProvider] || PROVIDER_META_MAP.kenax_default;
    const ks =
      keyStatusMap[nextProvider] ||
      keyStatusMap[getEngineMeta(nextProvider).key] ||
      keyStatusMap[getEngineMeta(nextProvider).frontendKey];
    setAssistant((prev) => ({
      ...prev,
      provider: nextProvider,
      model:
        nextProvider === savedAssistantBaseline.provider
          ? savedAssistantBaseline.model
          : ks?.model || meta.defaultModel,
      customApiEndpoint:
        nextProvider === 'muse_custom'
          ? prev.customApiEndpoint || ks?.baseUrl || ''
          : '',
    }));
    setApiKeyDraft('');
    setShowApiKeyDraft(false);
    setTestResult(null);
    setSaveFeedback(null);
  };

  const handleTestConnection = async () => {
    if (isOffProvider) return;
    setTestingKey(true);
    setTestResult(null);
    try {
      if (isXadikProvider) {
        const [xadikRes, activeRes] = await Promise.all([
          fetchStorefrontXadikWidgetConfig(),
          fetchActiveAiEngineApi().catch(() => null),
        ]);
        const connected = Boolean(xadikRes?.connected && xadikRes?.widgetId);
        setXadikConnected(connected);
        setXadikBotOnline(Boolean(xadikRes?.botOnline));
        setXadikWidgetId(String(xadikRes?.widgetId || ''));
        if (activeRes?.activeEngine) {
          setActiveEngine(activeRes.activeEngine);
        }
        setTestResult({
          ok: connected,
          text: connected
            ? `XADIK AI সংযুক্ত${xadikRes.botOnline ? ' · বট অনলাইন' : ''}`
            : 'XADIK AI সংযুক্ত নয়',
        });
        return;
      }

      const res = await testAiAssistantConnection({
        provider: assistant.provider,
        model: assistant.model.trim() || currentProviderMeta.defaultModel,
        apiKey: apiKeyDraft.trim() || undefined,
        customApiEndpoint: isCustomProvider ? assistant.customApiEndpoint?.trim() : undefined,
      });
      setTestResult({ ok: res.ok, text: res.message, latencyMs: res.latencyMs });
    } catch (err: any) {
      setTestResult({ ok: false, text: err?.message || 'সংযোগ পরীক্ষা ব্যর্থ হয়েছে।' });
    } finally {
      setTestingKey(false);
    }
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (initialLoading || savingAll || !isDirty) return;

    const cleanModel = assistant.model.trim() || currentProviderMeta.defaultModel;
    if (!cleanModel && !isCustomProvider && !isOffProvider) {
      const msg = 'মডেল নাম দিন।';
      setSaveFeedback({ ok: false, text: msg });
      onFeedback({ ok: false, text: msg });
      return;
    }

    setSavingAll(true);
    setSaveFeedback(null);
    if (feedbackTimerRef.current) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }

    try {
      // 1. Save new API key securely on backend first (never stored in Firestore)
      const trimmedDraft = apiKeyDraft.trim();
      if (trimmedDraft && !isXadikProvider && !isOffProvider) {
        const keyRes = await saveAiAssistantProviderKey({
          provider: assistant.provider,
          model: cleanModel,
          apiKey: trimmedDraft,
          customApiEndpoint: isCustomProvider ? assistant.customApiEndpoint?.trim() : undefined,
        });
        if (!keyRes.ok) {
          const msg = keyRes.error || 'API কী সংরক্ষণ ব্যর্থ হয়েছে।';
          setSaveFeedback({ ok: false, text: msg });
          onFeedback({ ok: false, text: msg });
          return;
        }
        setKeyStatusMap((prev) => ({
          ...prev,
          [assistant.provider]: {
            provider: assistant.provider,
            configured: keyRes.configured,
            maskedKey: keyRes.maskedKey,
            model: cleanModel,
            updatedAt: keyRes.updatedAt,
          },
        }));
        setApiKeyDraft('');
        setShowApiKeyDraft(false);
      }

      // 2. Only activate engine when provider actually changed (preserve active state untouched otherwise)
      let nextBrainId = settings.aiBotActiveBrainId;
      let resolvedModel = cleanModel;
      let resolvedEnabled = isOffProvider ? false : assistant.enabled;
      const engineChanged =
        assistant.provider !== savedAssistantBaseline.provider ||
        (activeEngineFrontendKey !== null &&
          assistant.provider !== activeEngineFrontendKey &&
          assistant.provider !== savedAssistantBaseline.provider);

      if (engineChanged) {
        const actRes = await activateAiEngineApi({
          provider: assistant.provider,
          model: cleanModel,
        });
        if (actRes?.activeEngine) {
          setActiveEngine(actRes.activeEngine);
          nextBrainId = actRes.activeEngine.activeBrainId;
          resolvedModel = actRes.activeEngine.activeModel || cleanModel;
          if (actRes.activeEngine.activeProvider === 'off') {
            resolvedEnabled = false;
          }
        }
      }

      // 3. Persist settings payload (preserving stored office schedule fields intact)
      const nowIso = new Date().toISOString();
      const assistantPayload: AiAssistantSetupConfig = {
        ...assistant,
        enabled: resolvedEnabled,
        assistantName: assistant.assistantName.trim() || 'KenaX AI Assistant',
        model: resolvedModel,
        customApiEndpoint: isCustomProvider ? (assistant.customApiEndpoint || '').trim() : '',
        maxTokens: Math.max(64, Math.min(4096, Number(assistant.maxTokens) || 512)),
        temperature: Math.max(0, Math.min(1, Number(assistant.temperature) || 0)),
        updatedAt: nowIso,
      };

      const cleanHex = normalizeHexColor(
        appearance.bubbleColor,
        savedAppearanceBaseline.bubbleColor || '#B23A55'
      );
      const appearancePayload: ChatWidgetAppearanceConfig = {
        ...appearance,
        bubbleColor: cleanHex,
        autoOpenDelaySec: Math.max(1, Math.min(120, Number(appearance.autoOpenDelaySec) || 8)),
        updatedAt: nowIso,
      };

      const handoffPayload: ChatHandoffConfig = {
        ...savedHandoffBaseline,
        enableHumanHandoff: handoff.enableHumanHandoff,
        notifyStaffOnHumanRequest: handoff.notifyStaffOnHumanRequest,
        updatedAt: nowIso,
      };

      await onUpdateSettings({
        aiBotEnabled: assistantPayload.enabled,
        ...(nextBrainId ? { aiBotActiveBrainId: nextBrainId } : {}),
        aiBotName: assistantPayload.assistantName,
        aiBotWelcomeMessage: assistantPayload.welcomeMessage,
        aiBotPrompt: assistantPayload.systemPrompt,
        aiAssistantSettings: assistantPayload,
        chatWidgetAppearance: appearancePayload,
        chatHandoffSettings: handoffPayload,
      });

      setAssistant(assistantPayload);
      setAppearance(appearancePayload);
      setHandoff(handoffPayload);

      const okText = 'সংরক্ষিত হয়েছে';
      setSaveFeedback({ ok: true, text: okText });
      onFeedback({ ok: true, text: 'সব সেটিংস সংরক্ষিত হয়েছে।' });
      feedbackTimerRef.current = window.setTimeout(() => {
        setSaveFeedback((prev) => (prev?.ok ? null : prev));
      }, 3500);
    } catch (err: any) {
      const msg = err?.message || 'সংরক্ষণ ব্যর্থ হয়েছে।';
      setSaveFeedback({ ok: false, text: msg });
      onFeedback({ ok: false, text: msg });
    } finally {
      setSavingAll(false);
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
      onFeedback({
        ok: res.ok,
        text: res.ok
          ? `${toBnDigits(res.syncedCount)} টি প্রোডাক্ট সিঙ্ক হয়েছে।`
          : res.message || 'প্রোডাক্ট সিঙ্ক ব্যর্থ হয়েছে।',
      });
    } catch (err: any) {
      onFeedback({ ok: false, text: err?.message || 'প্রোডাক্ট সিঙ্ক ব্যর্থ হয়েছে।' });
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
        { id: `a-${Date.now()}`, role: 'ai', text: err?.message || 'উত্তর পাওয়া যায়নি।' },
      ]);
    } finally {
      setSimRunning(false);
    }
  };

  if (initialLoading) {
    return <SettingsSkeleton />;
  }

  const labelCls =
    'block text-[13.5px] font-medium text-[#1E293B] dark:text-slate-100 mb-1.5 leading-[1.5]';
  const inputCls =
    'w-full h-11 sm:h-10 px-3.5 rounded-xl border border-[#DDD5C4] dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[14px] sm:text-[13.5px] text-[#0F172A] dark:text-slate-100 placeholder:text-[#64748B] dark:placeholder:text-slate-400 transition-colors focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-[#F5F1E8] disabled:text-[#64748B] dark:disabled:bg-slate-800/60 dark:disabled:text-slate-500 disabled:cursor-not-allowed';
  const textareaCls =
    'w-full p-3.5 rounded-xl border border-[#DDD5C4] dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[14px] sm:text-[13.5px] leading-[1.65] text-[#0F172A] dark:text-slate-100 placeholder:text-[#64748B] dark:placeholder:text-slate-400 transition-colors focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 resize-y';

  const safeBubbleColor = normalizeHexColor(
    appearance.bubbleColor,
    savedAppearanceBaseline.bubbleColor || '#B23A55'
  );

  // Header status line (truthful, single line, zero clutter)
  const isHeaderConnected =
    effectiveEngineKey === 'xadik_ai'
      ? xadikConnected && assistant.enabled
      : effectiveEngineKey !== 'off' && assistant.enabled;
  const headerStatusText =
    effectiveEngineKey === 'off' || !assistant.enabled
      ? `বন্ধ · ${effectiveEngineName}`
      : effectiveEngineKey === 'xadik_ai'
        ? xadikConnected
          ? `সংযুক্ত · XADIK AI${xadikBotOnline ? ' · অনলাইন' : ''}`
          : 'সংযুক্ত নয় · XADIK AI'
        : `সংযুক্ত · ${effectiveEngineName}`;

  const lastSyncCount =
    typeof assistant.lastSyncedProductCount === 'number'
      ? assistant.lastSyncedProductCount
      : null;

  const widgetPositionBn = appearance.position === 'bottom-left' ? 'নিচে বামে' : 'নিচে ডানে';
  const promptCharCount = assistant.systemPrompt.length;
  const knowledgeCharCount = (assistant.knowledgeBase || '').length;

  return (
    <form
      onSubmit={handleSaveAll}
      className="kx-ai-setup-font rounded-2xl bg-[#FFF9EC] dark:bg-[#0B1120] transition-colors"
    >
      <div className="max-w-3xl mx-auto space-y-3 p-3.5 sm:p-6 pb-8">
        {/* Clean Minimal Page Header */}
        <header className="px-1 pt-1 pb-3">
          <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.01em] text-[#0F172A] dark:text-white leading-[1.35]">
            AI অ্যাসিস্ট্যান্ট সেটআপ
          </h1>
          <div
            data-testid="ai-header-status"
            className="mt-1.5 inline-flex items-center gap-2 text-[13.5px] font-medium text-[#334155] dark:text-slate-300"
          >
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full shrink-0 ${
                isHeaderConnected
                  ? 'bg-emerald-500'
                  : effectiveEngineKey === 'xadik_ai' && !xadikConnected
                    ? 'bg-[#F2A007]'
                    : 'bg-slate-400'
              }`}
            />
            <span>{headerStatusText}</span>
          </div>
        </header>

        {/* Inline save error banner if save failed */}
        {saveFeedback && !saveFeedback.ok && (
          <div
            role="status"
            data-testid="ai-save-feedback"
            className="rounded-xl border px-4 py-3 text-[13.5px] font-medium flex items-center gap-2.5 bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span className="min-w-0 break-words">{saveFeedback.text}</span>
          </div>
        )}

        {/* Compact Auto-Shift Order Info (once) */}
        <div
          data-testid="ai-autoshift-order-card"
          className="rounded-xl bg-white dark:bg-[#111827] border border-[#E7E0D0] dark:border-slate-800 px-4 py-3 flex items-start gap-2.5"
        >
          <span
            aria-hidden="true"
            className="w-2 h-2 rounded-full bg-[#0F766E] mt-[7px] shrink-0"
          />
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-[#0F172A] dark:text-white leading-[1.45] break-words">
              অটো-শিফট: XADIK AI → Gemini (latest models) → KenaX Built-in
            </div>
            <div className="text-[12px] text-[#475569] dark:text-slate-400 leading-[1.45] mt-0.5 break-words">
              কোটা শেষ হলে পরেরটায় যাবে, reset হলে আগেরটায় ফিরবে
            </div>
          </div>
        </div>

        {/* 1. ইঞ্জিন (Engine) */}
        <AccordionCard
          id="engine"
          title="ইঞ্জিন"
          icon={<Cpu className="w-[18px] h-[18px]" />}
          isOpen={openSection === 'engine'}
          onToggle={handleToggleSection}
          registerRef={registerSectionRef}
          summary={
            !assistant.enabled || isOffProvider
              ? 'বন্ধ'
              : `${ENGINE_DISPLAY_NAME[assistant.provider]}${assistant.model ? ` · ${assistant.model}` : ''}`
          }
        >
          <div className="divide-y divide-[#EFE9DC] dark:divide-slate-800">
            <div className="px-4 sm:px-5">
              <SwitchToggle
                id="ai-master-enabled"
                label="AI অ্যাসিস্ট্যান্ট চালু"
                checked={assistant.enabled && !isOffProvider}
                disabled={isOffProvider}
                onChange={(enabled) => setAssistant((p) => ({ ...p, enabled }))}
              />
            </div>

            {/* Provider Selector */}
            <div className="p-4 sm:p-5 space-y-4">
              <div
                role="radiogroup"
                aria-label="AI ইঞ্জিন নির্বাচন"
                data-testid="ai-provider-select"
                className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
              >
                {AI_PROVIDER_OPTIONS.map((opt) => {
                  const meta = getEngineMeta(opt.key);
                  const selected = assistant.provider === opt.key;
                  const isEngineActive = activeEngineFrontendKey === opt.key;
                  const ks =
                    keyStatusMap[opt.key] ||
                    keyStatusMap[meta.key] ||
                    keyStatusMap[meta.frontendKey];

                  let statusText = '';
                  let statusColor = 'text-[#475569] dark:text-slate-400';
                  let dotColor = '';
                  if (opt.key === 'xadik_ai') {
                    statusText = xadikConnected ? 'সংযুক্ত' : 'সংযুক্ত নয়';
                    statusColor = xadikConnected
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400';
                    dotColor = xadikConnected ? 'bg-emerald-500' : 'bg-[#F2A007]';
                  } else if (opt.key === 'off') {
                    statusText = isEngineActive ? 'সক্রিয়' : 'নিষ্ক্রিয়';
                  } else if (opt.key === 'kenax_default') {
                    statusText = ks?.configured
                      ? 'কী সংরক্ষিত'
                      : isEngineActive
                        ? 'সক্রিয়'
                        : 'বিল্ট-ইন';
                    statusColor =
                      ks?.configured || isEngineActive
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-[#475569] dark:text-slate-400';
                    dotColor = ks?.configured || isEngineActive ? 'bg-emerald-500' : '';
                  } else if (ks?.configured) {
                    statusText = 'কী সংরক্ষিত';
                    statusColor = 'text-emerald-700 dark:text-emerald-400';
                    dotColor = 'bg-emerald-500';
                  } else if (isEngineActive) {
                    statusText = 'সক্রিয়';
                    statusColor = 'text-emerald-700 dark:text-emerald-400';
                    dotColor = 'bg-emerald-500';
                  }

                  return (
                    <button
                      key={opt.key}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`ai-engine-option-${opt.key}`}
                      onClick={() => handleProviderChange(opt.key)}
                      className={`min-h-[72px] p-3 rounded-xl border text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/35 ${
                        selected
                          ? 'border-[#0F766E] ring-1 ring-[#0F766E]/25 bg-[#F0FDFA] dark:bg-teal-950/30'
                          : 'border-[#E7E0D0] dark:border-slate-700 bg-white dark:bg-[#0B1120] hover:border-[#C9BEA8] dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        {opt.key === 'off' ? (
                          <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                            <PowerOff className="w-4 h-4" />
                          </span>
                        ) : (
                          <IntegrationLogo id={meta.logoId} name={meta.label} size={28} />
                        )}
                        {isEngineActive && (
                          <span className="text-[11px] font-semibold text-[#0F766E] dark:text-teal-400 shrink-0">
                            সক্রিয়
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-[#0F172A] dark:text-slate-100 truncate leading-tight">
                          {ENGINE_DISPLAY_NAME[opt.key]}
                        </div>
                        {statusText && (
                          <div className={`text-[11.5px] font-medium mt-0.5 flex items-center gap-1.5 truncate ${statusColor}`}>
                            {dotColor && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />}
                            <span className="truncate">{statusText}</span>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {!isOffProvider && (
                <div className="space-y-4 pt-1">
                  {/* Model Name / ID */}
                  <div>
                    <label htmlFor="ai-model-input" className={labelCls}>
                      মডেল নাম
                    </label>
                    <input
                      id="ai-model-input"
                      type="text"
                      required={!isCustomProvider}
                      data-testid="ai-model-input"
                      value={assistant.model}
                      onChange={(e) => setAssistant((p) => ({ ...p, model: e.target.value }))}
                      className={`${inputCls} font-mono`}
                    />
                    {currentProviderMeta.chips.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mt-2.5" data-testid="ai-model-chips">
                        {currentProviderMeta.chips.map((chip) => {
                          const selected = assistant.model === chip;
                          return (
                            <button
                              key={chip}
                              type="button"
                              data-testid={`ai-model-chip-${chip}`}
                              onClick={() => setAssistant((p) => ({ ...p, model: chip }))}
                              className={`min-h-[32px] px-3 py-1 rounded-lg text-[12px] font-mono border transition-colors cursor-pointer max-w-full break-all sm:whitespace-nowrap shrink-0 ${
                                selected
                                  ? 'bg-[#0F766E] border-[#0F766E] text-white'
                                  : 'bg-[#FAF6ED] dark:bg-slate-800 border-[#E2D9C7] dark:border-slate-700 text-[#1E293B] dark:text-slate-200 hover:border-[#0F766E]/50'
                              }`}
                            >
                              {chip}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* XADIK connection status + verify action (NO API Key block) */}
                  {isXadikProvider && (
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[13.5px] font-medium text-[#1E293B] dark:text-slate-100">
                          সংযোগ অবস্থা:
                        </span>
                        <span
                          data-testid="ai-assistant-provider-status"
                          className={`inline-flex items-center gap-1.5 text-[13.5px] font-medium truncate ${
                            xadikConnected
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              xadikConnected ? 'bg-emerald-500' : 'bg-[#F2A007]'
                            }`}
                          />
                          <span className="truncate">
                            {xadikConnected
                              ? `সংযুক্ত${xadikWidgetId ? ` · ${xadikWidgetId}` : ''}${xadikBotOnline ? ' · অনলাইন' : ''}`
                              : 'সংযুক্ত নয়'}
                          </span>
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={testingKey}
                        onClick={() => void handleTestConnection()}
                        className="h-10 px-4 rounded-xl border border-[#0F766E]/35 bg-[#F0FDFA] dark:bg-teal-950/30 hover:bg-[#CCFBF1] dark:hover:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {testingKey ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>সংযোগ পরীক্ষা করুন</span>
                      </button>
                    </div>
                  )}

                  {/* Custom Endpoint (Muse AI / Custom only) */}
                  {isCustomProvider && (
                    <div data-testid="ai-custom-endpoint-wrap">
                      <label htmlFor="ai-custom-endpoint" className={labelCls}>
                        কাস্টম API Endpoint
                      </label>
                      <input
                        id="ai-custom-endpoint"
                        type="url"
                        value={assistant.customApiEndpoint || ''}
                        onChange={(e) =>
                          setAssistant((p) => ({ ...p, customApiEndpoint: e.target.value }))
                        }
                        placeholder="https://api.example.com/v1"
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                  )}

                  {/* API Key input ONLY for non-XADIK providers */}
                  {!isXadikProvider && (
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="ai-api-key-input"
                          className="text-[13.5px] font-medium text-[#1E293B] dark:text-slate-100"
                        >
                          API কী
                        </label>
                        <span
                          data-testid="ai-assistant-provider-status"
                          className={`text-[12.5px] font-medium tabular-nums ${
                            currentKeyStatus?.configured
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : assistant.provider === 'kenax_default'
                                ? 'text-[#475569] dark:text-slate-400'
                                : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {currentKeyStatus?.configured
                            ? `সংরক্ষিত · ${currentKeyStatus.maskedKey || '••••'}`
                            : assistant.provider === 'kenax_default'
                              ? 'বিল্ট-ইন প্রস্তুত'
                              : 'কী দেওয়া হয়নি'}
                        </span>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="relative flex-1 min-w-0">
                          <KeyRound className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="ai-api-key-input"
                            type={showApiKeyDraft ? 'text' : 'password'}
                            autoComplete="new-password"
                            data-testid="ai-api-key-input"
                            value={apiKeyDraft}
                            onChange={(e) => setApiKeyDraft(e.target.value)}
                            placeholder={
                              currentKeyStatus?.configured
                                ? 'পরিবর্তন করতে নতুন কী দিন'
                                : 'API কী দিন'
                            }
                            className={`${inputCls} pl-9 pr-11`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowApiKeyDraft((prev) => !prev)}
                            aria-label={showApiKeyDraft ? 'API কী লুকান' : 'API কী দেখুন'}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-[#475569] hover:text-[#0F172A] dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            {showApiKeyDraft ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={testingKey}
                          onClick={() => void handleTestConnection()}
                          className="h-11 sm:h-10 px-4 rounded-xl border border-[#0F766E]/35 bg-[#F0FDFA] dark:bg-teal-950/30 hover:bg-[#CCFBF1] dark:hover:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 text-[13px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {testingKey && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>সংযোগ পরীক্ষা করুন</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {testResult && (
                    <div
                      role="status"
                      data-testid="ai-connection-test-result"
                      className={`text-[13px] font-medium flex items-center gap-2 ${
                        testResult.ok
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {testResult.ok ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      <span className="break-words">
                        {testResult.text}
                        {typeof testResult.latencyMs === 'number' && (
                          <span className="ml-1.5 tabular-nums opacity-80">
                            · {testResult.latencyMs}ms
                          </span>
                        )}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Collapsed Advanced Parameters */}
            {!isOffProvider && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedParams((prev) => !prev)}
                  aria-expanded={showAdvancedParams}
                  className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 text-left text-[13.5px] font-medium text-[#334155] dark:text-slate-300 hover:bg-[#FAF6ED] dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <span>উন্নত সেটিংস</span>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-150 ${
                      showAdvancedParams ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {showAdvancedParams && (
                  <div className="px-4 sm:px-5 pb-5 pt-1 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label
                          htmlFor="ai-temp-range"
                          className="text-[13.5px] font-medium text-[#1E293B] dark:text-slate-100"
                        >
                          তাপমাত্রা (Temperature)
                        </label>
                        <span className="text-[13px] font-semibold text-[#0F172A] dark:text-white tabular-nums">
                          {Number(assistant.temperature).toFixed(1)}
                        </span>
                      </div>
                      <input
                        id="ai-temp-range"
                        type="range"
                        min={0}
                        max={1}
                        step={0.1}
                        value={assistant.temperature}
                        onChange={(e) =>
                          setAssistant((p) => ({ ...p, temperature: parseFloat(e.target.value) }))
                        }
                        className="w-full accent-[#0F766E] cursor-pointer"
                      />
                    </div>
                    <div>
                      <label htmlFor="ai-max-tokens" className={labelCls}>
                        সর্বোচ্চ টোকেন
                      </label>
                      <input
                        id="ai-max-tokens"
                        type="number"
                        min={64}
                        max={4096}
                        step={32}
                        value={assistant.maxTokens}
                        onChange={(e) =>
                          setAssistant((p) => ({ ...p, maxTokens: Number(e.target.value) }))
                        }
                        className={`${inputCls} tabular-nums`}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </AccordionCard>

        {/* 2. বট পরিচিতি (Bot identity) */}
        <AccordionCard
          id="identity"
          title="বট পরিচিতি"
          icon={<Bot className="w-[18px] h-[18px]" />}
          isOpen={openSection === 'identity'}
          onToggle={handleToggleSection}
          registerRef={registerSectionRef}
          summary={assistant.assistantName || 'KenaX AI Bot'}
        >
          <div className="divide-y divide-[#EFE9DC] dark:divide-slate-800">
            <div className="p-4 sm:p-5 space-y-4">
              <div>
                <label htmlFor="ai-bot-name" className={labelCls}>
                  বটের নাম
                </label>
                <input
                  id="ai-bot-name"
                  type="text"
                  data-testid="ai-bot-name-input"
                  value={assistant.assistantName}
                  onChange={(e) => setAssistant((p) => ({ ...p, assistantName: e.target.value }))}
                  className={inputCls}
                />
              </div>

              <div>
                <label htmlFor="ai-welcome-msg" className={labelCls}>
                  স্বাগতম বার্তা
                </label>
                <textarea
                  id="ai-welcome-msg"
                  rows={3}
                  data-testid="ai-welcome-message-input"
                  value={assistant.welcomeMessage}
                  onChange={(e) => setAssistant((p) => ({ ...p, welcomeMessage: e.target.value }))}
                  className={textareaCls}
                />
              </div>

              {/* Properly spaced product sync row */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="text-[13px] font-medium text-[#334155] dark:text-slate-300 tabular-nums">
                  {lastSyncCount !== null
                    ? `সর্বশেষ প্রোডাক্ট সিঙ্ক: ${toBnDigits(lastSyncCount)} টি প্রোডাক্ট`
                    : `মোট প্রোডাক্ট: ${toBnDigits(productCount)} টি`}
                </div>
                <button
                  type="button"
                  disabled={syncingProducts}
                  data-testid="sync-products-ai-btn"
                  onClick={handleSyncProducts}
                  className="h-10 px-4 rounded-xl border border-[#DDD5C4] dark:border-slate-700 bg-[#FAF6ED] dark:bg-slate-800 hover:bg-[#F2EBDC] dark:hover:bg-slate-700 text-[#0F172A] dark:text-slate-100 text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingProducts ? 'animate-spin' : ''}`} />
                  <span>প্রোডাক্ট সিঙ্ক</span>
                </button>
              </div>
            </div>

            <div className="px-4 sm:px-5 divide-y divide-[#EFE9DC] dark:divide-slate-800">
              <SwitchToggle
                id="ai-image-understanding"
                label="ছবি বোঝার সুবিধা"
                checked={assistant.imageUnderstanding}
                onChange={(imageUnderstanding) =>
                  setAssistant((p) => ({ ...p, imageUnderstanding }))
                }
              />
              <SwitchToggle
                id="ai-product-recommendations"
                label="প্রোডাক্ট সাজেশন"
                checked={assistant.productRecommendations}
                onChange={(productRecommendations) =>
                  setAssistant((p) => ({ ...p, productRecommendations }))
                }
              />
              <SwitchToggle
                id="ai-typing-indicator"
                label="টাইপিং ইন্ডিকেটর"
                checked={assistant.typingIndicator}
                onChange={(typingIndicator) => setAssistant((p) => ({ ...p, typingIndicator }))}
              />
            </div>
          </div>
        </AccordionCard>

        {/* 3. নির্দেশনা (Instructions) */}
        <AccordionCard
          id="instructions"
          title="নির্দেশনা"
          icon={<FileText className="w-[18px] h-[18px]" />}
          isOpen={openSection === 'instructions'}
          onToggle={handleToggleSection}
          registerRef={registerSectionRef}
          summary={`${toBnDigits(promptCharCount)} অক্ষর`}
        >
          <div className="p-4 sm:p-5 space-y-5">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="ai-system-prompt"
                  className="text-[13.5px] font-medium text-[#1E293B] dark:text-slate-100 leading-[1.5]"
                >
                  সিস্টেম নির্দেশনা
                </label>
                <span className="text-[12px] font-medium text-[#64748B] dark:text-slate-400 tabular-nums">
                  {toBnDigits(promptCharCount)} অক্ষর
                </span>
              </div>
              <textarea
                id="ai-system-prompt"
                rows={7}
                data-testid="ai-system-prompt-input"
                value={assistant.systemPrompt}
                onChange={(e) => setAssistant((p) => ({ ...p, systemPrompt: e.target.value }))}
                className={textareaCls}
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="ai-knowledge-base"
                  className="text-[13.5px] font-medium text-[#1E293B] dark:text-slate-100 leading-[1.5]"
                >
                  কাস্টম বার্তা ও স্টোরের তথ্য
                </label>
                <span className="text-[12px] font-medium text-[#64748B] dark:text-slate-400 tabular-nums">
                  {toBnDigits(knowledgeCharCount)} অক্ষর
                </span>
              </div>
              <textarea
                id="ai-knowledge-base"
                rows={4}
                value={assistant.knowledgeBase || ''}
                onChange={(e) => setAssistant((p) => ({ ...p, knowledgeBase: e.target.value }))}
                className={textareaCls}
              />
            </div>
          </div>
        </AccordionCard>

        {/* 4. চ্যাট উইজেট (Widget appearance) */}
        <AccordionCard
          id="widget"
          title="চ্যাট উইজেট"
          icon={<MessageSquare className="w-[18px] h-[18px]" />}
          isOpen={openSection === 'widget'}
          onToggle={handleToggleSection}
          registerRef={registerSectionRef}
          summary={
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                style={{ backgroundColor: safeBubbleColor }}
              />
              <span className="truncate">
                {widgetPositionBn} · {appearance.headerTitle || 'KenaX BD'}
              </span>
            </span>
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-12">
            <div className="md:col-span-7 divide-y divide-[#EFE9DC] dark:divide-slate-800">
              <div className="p-4 sm:p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="widget-position" className={labelCls}>
                      অবস্থান
                    </label>
                    <select
                      id="widget-position"
                      value={appearance.position}
                      onChange={(e) =>
                        setAppearance((p) => ({
                          ...p,
                          position: e.target.value as 'bottom-right' | 'bottom-left',
                        }))
                      }
                      className={inputCls}
                    >
                      <option value="bottom-right">নিচে ডানে</option>
                      <option value="bottom-left">নিচে বামে</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="widget-color-hex" className={labelCls}>
                      বাবলের রঙ
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        aria-label="বাবলের রঙ নির্বাচন করুন"
                        value={safeBubbleColor}
                        onChange={(e) =>
                          setAppearance((p) => ({
                            ...p,
                            bubbleColor: e.target.value.toUpperCase(),
                          }))
                        }
                        className="w-11 h-11 sm:h-10 rounded-xl border border-[#DDD5C4] dark:border-slate-700 p-1 bg-white dark:bg-[#0B1120] cursor-pointer shrink-0"
                      />
                      <input
                        id="widget-color-hex"
                        type="text"
                        data-testid="widget-color-hex-input"
                        value={appearance.bubbleColor}
                        onChange={(e) =>
                          setAppearance((p) => ({ ...p, bubbleColor: e.target.value }))
                        }
                        className={`${inputCls} font-mono uppercase`}
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <span className={labelCls}>বাবল আইকন</span>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {BUBBLE_ICONS.map(({ id, label, Icon }) => {
                      const active = appearance.bubbleIcon === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setAppearance((p) => ({ ...p, bubbleIcon: id }))}
                          aria-label={label}
                          aria-pressed={active}
                          className={`flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-xl border transition-colors cursor-pointer ${
                            active
                              ? 'border-[#0F766E] bg-[#F0FDFA] dark:bg-teal-950/35 text-[#0F766E] dark:text-teal-300'
                              : 'border-[#E7E0D0] dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[#334155] dark:text-slate-300 hover:border-[#C9BEA8] dark:hover:border-slate-600'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                          <span className="text-[11.5px] font-medium truncate max-w-full">
                            {label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="widget-header-title" className={labelCls}>
                      হেডার শিরোনাম
                    </label>
                    <input
                      id="widget-header-title"
                      type="text"
                      value={appearance.headerTitle}
                      onChange={(e) =>
                        setAppearance((p) => ({ ...p, headerTitle: e.target.value }))
                      }
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="widget-header-subtitle" className={labelCls}>
                      হেডার সাবটাইটেল
                    </label>
                    <input
                      id="widget-header-subtitle"
                      type="text"
                      value={appearance.headerSubtitle}
                      onChange={(e) =>
                        setAppearance((p) => ({ ...p, headerSubtitle: e.target.value }))
                      }
                      className={inputCls}
                    />
                  </div>
                </div>
              </div>

              <div className="px-4 sm:px-5 divide-y divide-[#EFE9DC] dark:divide-slate-800">
                <SwitchToggle
                  id="widget-show-mobile"
                  label="মোবাইলে দেখান"
                  checked={appearance.showOnMobile}
                  onChange={(showOnMobile) => setAppearance((p) => ({ ...p, showOnMobile }))}
                />
                <SwitchToggle
                  id="widget-unread-badge"
                  label="অপঠিত ব্যাজ"
                  checked={appearance.unreadBadge}
                  onChange={(unreadBadge) => setAppearance((p) => ({ ...p, unreadBadge }))}
                />
                <SwitchToggle
                  id="widget-sound"
                  label="সাউন্ড"
                  checked={appearance.soundEnabled}
                  onChange={(soundEnabled) => setAppearance((p) => ({ ...p, soundEnabled }))}
                />
                <div className="py-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-4 min-h-[28px]">
                    <label
                      htmlFor="widget-auto-open-switch"
                      className="text-[14px] font-medium text-[#1E293B] dark:text-slate-100 leading-[1.5] cursor-pointer select-none"
                    >
                      স্বয়ংক্রিয়ভাবে খুলুন (অটো-ওপেন)
                    </label>
                    <button
                      id="widget-auto-open-switch"
                      type="button"
                      role="switch"
                      aria-checked={appearance.autoOpenEnabled}
                      aria-label="স্বয়ংক্রিয়ভাবে খুলুন"
                      onClick={() =>
                        setAppearance((p) => ({ ...p, autoOpenEnabled: !p.autoOpenEnabled }))
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111827] ${
                        appearance.autoOpenEnabled
                          ? 'bg-[#0F766E] border-[#0F766E]'
                          : 'bg-[#E2DDD2] dark:bg-slate-700 border-[#D5CEBF] dark:border-slate-600'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform duration-150 motion-reduce:transition-none ${
                          appearance.autoOpenEnabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <label
                      htmlFor="widget-auto-open-delay"
                      className={`text-[13px] font-medium ${
                        appearance.autoOpenEnabled
                          ? 'text-[#334155] dark:text-slate-200'
                          : 'text-[#64748B] dark:text-slate-500'
                      }`}
                    >
                      খোলার সময় (সেকেন্ড)
                    </label>
                    <input
                      id="widget-auto-open-delay"
                      type="number"
                      min={1}
                      max={120}
                      disabled={!appearance.autoOpenEnabled}
                      value={appearance.autoOpenDelaySec}
                      onChange={(e) =>
                        setAppearance((p) => ({ ...p, autoOpenDelaySec: Number(e.target.value) }))
                      }
                      className="w-24 h-10 px-3 rounded-xl border border-[#DDD5C4] dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[13.5px] text-[#0F172A] dark:text-slate-100 text-center tabular-nums focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-[#F5F1E8] disabled:text-[#64748B] dark:disabled:bg-slate-800/60 dark:disabled:text-slate-500 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Live Preview */}
            <div className="md:col-span-5 bg-[#FAF5E9] dark:bg-[#0B1120] border-t md:border-t-0 md:border-l border-[#EFE9DC] dark:border-slate-800 p-5 flex flex-col justify-between gap-6">
              <div className="rounded-2xl bg-white dark:bg-[#111827] border border-[#E7E0D0] dark:border-slate-800 shadow-xs overflow-hidden">
                <div
                  style={{ backgroundColor: safeBubbleColor }}
                  className="px-3.5 py-3 text-white flex items-center gap-2.5"
                >
                  <span className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                    <PreviewIcon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold truncate">
                      {appearance.headerTitle || assistant.assistantName || 'KenaX BD'}
                    </div>
                    <div className="text-[11.5px] opacity-95 truncate">
                      {appearance.headerSubtitle || 'অনলাইন'}
                    </div>
                  </div>
                </div>
                <div className="p-3.5 min-h-[82px] bg-[#FAF6ED]/70 dark:bg-slate-950/50">
                  <div className="inline-block rounded-xl bg-white dark:bg-[#111827] border border-[#E7E0D0] dark:border-slate-800 px-3 py-2 text-[12.5px] leading-[1.6] text-[#1E293B] dark:text-slate-200 max-w-full break-words">
                    {assistant.welcomeMessage || 'আসসালামু আলাইকুম!'}
                  </div>
                </div>
              </div>

              <div
                className={`flex ${
                  appearance.position === 'bottom-left' ? 'justify-start' : 'justify-end'
                }`}
              >
                <div className="relative">
                  <div
                    data-testid="widget-preview-bubble"
                    style={{ backgroundColor: safeBubbleColor }}
                    className="w-12 h-12 rounded-full text-white shadow-md flex items-center justify-center"
                  >
                    <PreviewIcon className="w-5 h-5" />
                  </div>
                  {appearance.unreadBadge && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#F2A007] text-[#0F172A] text-[10px] font-bold flex items-center justify-center ring-2 ring-[#FAF5E9] dark:ring-[#0B1120] tabular-nums">
                      1
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </AccordionCard>

        {/* 5. হিউম্যান হ্যান্ডঅফ (Human handoff — NO office start/end fields) */}
        <AccordionCard
          id="handoff"
          title="হিউম্যান হ্যান্ডঅফ"
          icon={<Headphones className="w-[18px] h-[18px]" />}
          isOpen={openSection === 'handoff'}
          onToggle={handleToggleSection}
          registerRef={registerSectionRef}
          summary={handoff.enableHumanHandoff ? 'চালু' : 'বন্ধ'}
        >
          <div className="px-4 sm:px-5 divide-y divide-[#EFE9DC] dark:divide-slate-800">
            <SwitchToggle
              id="handoff-enable"
              label="মানব প্রতিনিধির কাছে হস্তান্তর"
              checked={handoff.enableHumanHandoff}
              onChange={(enableHumanHandoff) =>
                setHandoff((p) => ({ ...p, enableHumanHandoff }))
              }
            />
            <SwitchToggle
              id="handoff-notify-staff"
              label="হ্যান্ডঅফ হলে স্টাফকে জানান"
              checked={handoff.notifyStaffOnHumanRequest}
              onChange={(notifyStaffOnHumanRequest) =>
                setHandoff((p) => ({ ...p, notifyStaffOnHumanRequest }))
              }
            />
            <SwitchToggle
              id="handoff-auto-escalate"
              label="অভিযোগ বা এজেন্ট চাইলে অটো-হ্যান্ডঅফ"
              checked={assistant.autoEscalateHuman}
              onChange={(autoEscalateHuman) =>
                setAssistant((p) => ({ ...p, autoEscalateHuman }))
              }
            />
          </div>
        </AccordionCard>

        {/* Optional collapsed live chat test */}
        <AccordionCard
          id="test"
          title="চ্যাট পরীক্ষা করুন"
          icon={<Send className="w-[17px] h-[17px]" />}
          isOpen={openSection === 'test'}
          onToggle={handleToggleSection}
          registerRef={registerSectionRef}
          summary={simMessages.length > 0 ? `${toBnDigits(simMessages.length)} টি বার্তা` : 'লাইভ টেস্ট'}
        >
          <div>
            <div className="p-4 bg-[#FAF5E9] dark:bg-[#0B1120] min-h-[160px] max-h-[300px] overflow-y-auto space-y-2.5 admin-sidebar-scroll">
              {simMessages.length === 0 ? (
                <p className="text-[13px] text-[#475569] dark:text-slate-400 text-center py-8">
                  প্রশ্ন লিখে টেস্ট করুন
                </p>
              ) : (
                simMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-xl px-3.5 py-2 text-[13.5px] leading-[1.6] whitespace-pre-wrap break-words ${
                        m.role === 'user'
                          ? 'bg-[#0F766E] text-white'
                          : 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-slate-100 border border-[#E7E0D0] dark:border-slate-800'
                      }`}
                    >
                      {m.text}
                    </div>
                    {m.meta && (
                      <span className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5 tabular-nums">
                        {m.meta}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="p-3 bg-white dark:bg-[#111827] border-t border-[#EFE9DC] dark:border-slate-800 flex items-center gap-2">
              <input
                ref={simInputRef}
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
                placeholder="প্রশ্ন লিখুন..."
                className="flex-1 min-w-0 h-11 sm:h-10 px-3.5 rounded-xl border border-[#DDD5C4] dark:border-slate-700 bg-[#FAF6ED] dark:bg-[#0B1120] text-[13.5px] text-[#0F172A] dark:text-slate-100 placeholder:text-[#64748B] focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
              {simMessages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSimMessages([])}
                  aria-label="মুছুন"
                  className="h-11 sm:h-10 w-11 sm:w-10 rounded-xl border border-[#DDD5C4] dark:border-slate-700 text-[#475569] hover:text-rose-600 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                disabled={!simInput.trim() || simRunning}
                data-testid="ai-simulator-send"
                onClick={() => void handleRunSimulator()}
                className="h-11 sm:h-10 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-45"
              >
                {simRunning ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>পাঠান</span>
              </button>
            </div>
          </div>
        </AccordionCard>
      </div>

      {/* SINGLE STICKY SAVE BAR (only Save action on the entire page) */}
      <div className="sticky bottom-0 z-20 px-3.5 sm:px-6 py-3 rounded-b-2xl bg-[#FFF9EC]/95 dark:bg-[#0B1120]/95 backdrop-blur-xs border-t border-[#E7E0D0] dark:border-slate-800">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0 text-[13px] font-medium flex items-center gap-2 truncate">
            {isDirty ? (
              <>
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full bg-[#F2A007] shrink-0"
                />
                <span
                  data-testid="ai-unsaved-indicator"
                  className="text-[#92400E] dark:text-amber-300 truncate"
                >
                  পরিবর্তন সংরক্ষণ করা হয়নি
                </span>
              </>
            ) : saveFeedback?.ok ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span
                  data-testid="ai-save-feedback"
                  className="text-emerald-700 dark:text-emerald-300 truncate"
                >
                  {saveFeedback.text}
                </span>
              </>
            ) : (
              <span className="text-[#475569] dark:text-slate-400 truncate">সব সংরক্ষিত</span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isDirty && (
              <button
                type="button"
                disabled={savingAll}
                data-testid="ai-cancel-changes-btn"
                onClick={handleCancelChanges}
                className="h-11 sm:h-10 px-4 rounded-xl border border-[#D8CEBC] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F5EFE2] dark:hover:bg-slate-700 text-[#334155] dark:text-slate-200 text-[13.5px] sm:text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                বাতিল
              </button>
            )}

            <button
              type="submit"
              disabled={!isDirty || savingAll || initialLoading}
              data-testid="save-ai-assistant-card"
              className="h-11 sm:h-10 px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] active:bg-[#0B534D] text-white text-[13.5px] sm:text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              {savingAll ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>{savingAll ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
            </button>
          </div>
        </div>
      </div>
    </form>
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
