import type { AiAssistantProviderKey, ChatBotProfileTemplateTabs } from '../types';

export interface AiEngineRegistryItem {
  key: 'kenax' | 'gemini' | 'openai' | 'grok' | 'claude' | 'custom' | 'xadik_ai' | 'off';
  frontendKey: AiAssistantProviderKey;
  brainId: string;
  label: string;
  labelBn: string;
  shortLabel: string;
  logoId: string;
  models: string[];
  defaultModel: string;
  requiresKey: boolean;
  isBuiltIn: boolean;
  isWidget: boolean;
  isOff?: boolean;
  keyHint?: string;
}

export const DEFAULT_GEMINI_MODEL_ID = 'gemini-helium';

export const LATEST_FREE_GEMINI_MODELS: string[] = [
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
];

export const DEFAULT_ENGINE_TEMPLATE_TABS: Required<ChatBotProfileTemplateTabs> = {
  greeting:
    'আসসালামু আলাইকুম! স্বাগতম। ক্রেতা যে ভাষায় (বাংলা, Banglish বা English) লিখবেন, ঠিক সেই ভাষায় সংক্ষিপ্ত, ভদ্র ও আন্তরিক উত্তর দিন। শুরুতেই অযথা লম্বা অনুচ্ছেদ লিখবেন না।',
  delivery:
    'ঢাকার ভিতরে ও বাইরে ডেলিভারি চার্জ এবং ফ্রি-ডেলিভারি অফার লাইভ স্টোর সেটিংস থেকে পড়ে সঠিক সংখ্যা বলুন। সাধারণত ঢাকায় ২৪–৪৮ ঘণ্টা ও ঢাকার বাইরে ২–৪ কর্মদিবসে ডেলিভারি হয়।',
  payment:
    'সারা বাংলাদেশে Cash on Delivery (COD) চালু আছে — পণ্য হাতে পেয়ে দেখে টাকা পরিশোধ করা যাবে। কেউ অগ্রিম পেমেন্ট (bKash/Nagad/Card) করতে চাইলে তা নিশ্চিতভাবে গ্রহণ করুন।',
  orderFlow:
    '৫ ধাপে অর্ডার নিন: (১) পণ্যের নাম/রং/সাইজ ও পরিমাণ নিশ্চিত করুন, (২) ক্রেতার পুরো নাম নিন, (৩) ১১ সংখ্যার মোবাইল নম্বর নিন (আগে সেভ করা থাকলে নিশ্চিত করুন), (৪) সম্পূর্ণ ডেলিভারি ঠিকানা নিন, (৫) মোট বিল ও ডেলিভারি চার্জসহ সারাংশ দেখিয়ে ক্রেতার চূড়ান্ত সম্মতি নিয়ে Pending অর্ডার জমা দিন।',
};

export const AI_ENGINE_LIST: AiEngineRegistryItem[] = [
  {
    key: 'kenax',
    frontendKey: 'kenax_default',
    brainId: 'brain-kenax-default',
    label: 'KenaX Built-in AI',
    labelBn: 'KenaX Built-in AI',
    shortLabel: 'KenaX Built-in',
    logoId: 'kenax_ai',
    models: [...LATEST_FREE_GEMINI_MODELS],
    defaultModel: DEFAULT_GEMINI_MODEL_ID,
    requiresKey: false,
    isBuiltIn: true,
    isWidget: false,
    isOff: false,
    keyHint: 'কোনো কী ছাড়াই রুলস ও লাইভ ক্যাটালগে চলে; চাইলে Gemini কী সংরক্ষণ করতে পারেন',
  },
  {
    key: 'gemini',
    frontendKey: 'gemini',
    brainId: 'brain-gemini',
    label: 'Google Gemini',
    labelBn: 'Google Gemini',
    shortLabel: 'Gemini',
    logoId: 'gemini_ai',
    models: [...LATEST_FREE_GEMINI_MODELS],
    defaultModel: DEFAULT_GEMINI_MODEL_ID,
    requiresKey: true,
    isBuiltIn: false,
    isWidget: false,
    isOff: false,
    keyHint: 'Google AI Studio API Key (AIza...)',
  },
  {
    key: 'openai',
    frontendKey: 'openai',
    brainId: 'brain-openai',
    label: 'OpenAI',
    labelBn: 'OpenAI',
    shortLabel: 'OpenAI',
    logoId: 'openai',
    models: ['gpt-4o-mini', 'gpt-4o'],
    defaultModel: 'gpt-4o-mini',
    requiresKey: true,
    isBuiltIn: false,
    isWidget: false,
    isOff: false,
    keyHint: 'OpenAI API Key (sk-...)',
  },
  {
    key: 'grok',
    frontendKey: 'xai_grok',
    brainId: 'brain-grok',
    label: 'xAI Grok',
    labelBn: 'xAI Grok',
    shortLabel: 'Grok',
    logoId: 'xai_grok',
    models: ['grok-4.7', 'grok-420-reasoning'],
    defaultModel: 'grok-4.7',
    requiresKey: true,
    isBuiltIn: false,
    isWidget: false,
    isOff: false,
    keyHint: 'xAI Console API Key (xai-...)',
  },
  {
    key: 'claude',
    frontendKey: 'anthropic',
    brainId: 'brain-claude',
    label: 'Anthropic Claude',
    labelBn: 'Anthropic Claude',
    shortLabel: 'Claude',
    logoId: 'claude',
    models: ['claude-sonnet-5-6', 'claude-opus-5-6'],
    defaultModel: 'claude-sonnet-5-6',
    requiresKey: true,
    isBuiltIn: false,
    isWidget: false,
    isOff: false,
    keyHint: 'Anthropic API Key (sk-ant-...)',
  },
  {
    key: 'custom',
    frontendKey: 'muse_custom',
    brainId: 'brain-custom',
    label: 'Muse AI / Custom Provider',
    labelBn: 'Muse AI / Custom',
    shortLabel: 'Muse AI',
    logoId: 'muse_ai',
    models: ['muse-pro', 'muse-mini'],
    defaultModel: 'muse-pro',
    requiresKey: true,
    isBuiltIn: false,
    isWidget: false,
    isOff: false,
    keyHint: 'OpenAI-compatible HTTPS endpoint + API Key',
  },
  {
    key: 'xadik_ai',
    frontendKey: 'xadik_ai',
    brainId: 'brain-xadik-ai',
    label: 'XADIK AI',
    labelBn: 'XADIK AI',
    shortLabel: 'XADIK',
    logoId: 'xadik_ai',
    models: ['xadik-bot-v2', 'xadik-widget'],
    defaultModel: 'xadik-bot-v2',
    requiresKey: false,
    isBuiltIn: false,
    isWidget: true,
    isOff: false,
    keyHint: 'Integrations → XADIK AI থেকে ওয়ান-সাইড কানেক্ট করুন',
  },
  {
    key: 'off',
    frontendKey: 'off',
    brainId: 'brain-off',
    label: 'No Chatbot (OFF)',
    labelBn: 'কোনো Chatbot নয় (OFF)',
    shortLabel: 'OFF (বন্ধ)',
    logoId: 'off',
    models: ['off'],
    defaultModel: 'off',
    requiresKey: false,
    isBuiltIn: false,
    isWidget: false,
    isOff: true,
    keyHint: 'স্টোরফ্রন্ট চ্যাট বাবল ও স্বয়ংক্রিয় AI উত্তর সম্পূর্ণ বন্ধ থাকবে',
  },
];

export function normalizeEngineKey(raw?: string | null): AiEngineRegistryItem['key'] {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return 'kenax';
  if (
    s === 'off' ||
    s === 'none' ||
    s === 'disabled' ||
    s === 'brain-off' ||
    s === 'no_chatbot' ||
    s === 'no-chatbot'
  ) {
    return 'off';
  }
  if (s.includes('xadik')) return 'xadik_ai';
  if (s.includes('openai') || s.includes('gpt')) return 'openai';
  if (s.includes('claude') || s.includes('anthropic')) return 'claude';
  if (s.includes('grok') || s.includes('xai')) return 'grok';
  if (s.includes('muse') || s.includes('custom')) return 'custom';
  if (s.includes('kenax') || s.includes('builtin') || s.includes('built-in')) return 'kenax';
  if (s.includes('gemini') || s.includes('google')) return 'gemini';
  return 'kenax';
}

export function getEngineMeta(raw?: string | null): AiEngineRegistryItem {
  const key = normalizeEngineKey(raw);
  return AI_ENGINE_LIST.find((e) => e.key === key) || AI_ENGINE_LIST[0];
}

export function getSourceBotBadgeLabel(raw?: string | null, preferredLabel?: string | null): string {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'human' || s === 'staff' || s === 'agent') return 'Human';
  if (s === 'customer' || s === 'user') return 'Customer';
  if (s === 'rule' || s === 'rules') return 'Rule';
  if (s === 'off' || s === 'none' || s === 'disabled' || s === 'brain-off') return 'OFF (বন্ধ)';
  const cleanPref = String(preferredLabel || '').trim();
  if (cleanPref) return cleanPref;
  if (!s) return 'KenaX Built-in';
  return getEngineMeta(s).shortLabel;
}

/**
 * Single source of truth for the "ready modes" count shown across Header, Settings, and Setup.
 * Counts out of 8 total options (excluding OFF, which is always selectable as disable mode):
 * - kenax built-in is always ready
 * - xadik_ai is ready only when confirmed connected
 * - API-key providers are ready only when a saved key exists
 */
export function countReadyEngines(
  brains: Array<{
    id?: string;
    provider?: string;
    isOff?: boolean;
    isConnected?: boolean;
    hasKey?: boolean;
    isBuiltIn?: boolean;
  }>,
  aiKeyStatuses?: Record<string, { configured?: boolean; hasKey?: boolean }>
): number {
  let count = 0;
  for (const spec of AI_ENGINE_LIST) {
    if (spec.isOff) continue;
    const found = brains.find(
      (b) => b.id === spec.brainId || normalizeEngineKey(b.provider || b.id) === spec.key
    );
    const ks =
      aiKeyStatuses?.[spec.key] ||
      aiKeyStatuses?.[spec.frontendKey] ||
      aiKeyStatuses?.[spec.brainId];
    if (spec.isBuiltIn) {
      count += 1;
      continue;
    }
    if (spec.isWidget) {
      if (found?.isConnected) count += 1;
      continue;
    }
    if (Boolean(found?.hasKey || ks?.configured || ks?.hasKey)) {
      count += 1;
    }
  }
  return count;
}

