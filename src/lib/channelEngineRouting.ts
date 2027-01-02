import type {
  AiBrainConfig,
  AiChannelAssignmentMode,
  AiChannelRoutingConfig,
  AiCustomEngineProviderType,
  AiGlobalRoutingMode,
  AiRoutingChannelKey,
  ChannelEngineAssignment,
  CustomAiEngineConfig,
  EngineEnabledMap,
} from '../types';
import type { AiProviderKeyStatus } from './chatBotApiClient';
import {
  formatCooldownRemainingBn,
  getRotationKeyForEngine,
  isEngineTruthfullyConnected,
  normalizeEngineEnabled,
  resolveEngineCooldownRemainingMs,
} from './aiEngineRotation';

export const CORE_ROUTING_ENGINE_IDS = ['xadik_ai', 'gemini', 'kenax'] as const;
export type CoreRoutingEngineId = (typeof CORE_ROUTING_ENGINE_IDS)[number];

export interface RoutingChannelMeta {
  key: AiRoutingChannelKey;
  labelBn: string;
  shortLabelBn: string;
  subtitleBn: string;
  gradientCls: string;
  borderCls: string;
  badgeCls: string;
  iconBgCls: string;
}

export const AI_ROUTING_CHANNELS: readonly RoutingChannelMeta[] = [
  {
    key: 'storefront',
    labelBn: 'স্টোরফ্রন্ট চ্যাট',
    shortLabelBn: 'ওয়েবসাইট',
    subtitleBn: 'ওয়েবসাইটের লাইভ চ্যাট বাবল ও অর্ডার সাহায্য',
    gradientCls:
      'from-teal-50/90 via-white/85 to-emerald-50/60 dark:from-teal-950/35 dark:via-[#111827]/90 dark:to-emerald-950/25',
    borderCls: 'border-teal-200/80 dark:border-teal-800/60',
    badgeCls:
      'bg-teal-500/12 text-teal-800 dark:bg-teal-500/20 dark:text-teal-200 border-teal-300/60 dark:border-teal-700/60',
    iconBgCls: 'bg-[#0F766E] text-white',
  },
  {
    key: 'messenger',
    labelBn: 'মেসেঞ্জার',
    shortLabelBn: 'মেসেঞ্জার',
    subtitleBn: 'ফেসবুক পেজ ইনবক্স ও মেসেঞ্জার ডায়ালগ',
    gradientCls:
      'from-sky-50/90 via-white/85 to-blue-50/60 dark:from-sky-950/35 dark:via-[#111827]/90 dark:to-blue-950/25',
    borderCls: 'border-sky-200/80 dark:border-sky-800/60',
    badgeCls:
      'bg-sky-500/12 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200 border-sky-300/60 dark:border-sky-700/60',
    iconBgCls: 'bg-[#0084FF] text-white',
  },
  {
    key: 'comments',
    labelBn: 'কমেন্ট রিপ্লাই',
    shortLabelBn: 'কমেন্ট',
    subtitleBn: 'ফেসবুক পোস্ট ও অ্যাড কমেন্টে স্বয়ংক্রিয় উত্তর',
    gradientCls:
      'from-amber-50/85 via-white/85 to-orange-50/55 dark:from-amber-950/30 dark:via-[#111827]/90 dark:to-orange-950/20',
    borderCls: 'border-amber-200/80 dark:border-amber-800/60',
    badgeCls:
      'bg-amber-500/12 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200 border-amber-300/60 dark:border-amber-700/60',
    iconBgCls: 'bg-[#D97706] text-white',
  },
  {
    key: 'whatsapp',
    labelBn: 'হোয়াটসঅ্যাপ',
    shortLabelBn: 'হোয়াটসঅ্যাপ',
    subtitleBn: 'অফিশিয়াল হোয়াটসঅ্যাপ চ্যাট ও ক্যাটালগ রিপ্লাই',
    gradientCls:
      'from-emerald-50/90 via-white/85 to-green-50/60 dark:from-emerald-950/35 dark:via-[#111827]/90 dark:to-green-950/25',
    borderCls: 'border-emerald-200/80 dark:border-emerald-800/60',
    badgeCls:
      'bg-emerald-500/12 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200 border-emerald-300/60 dark:border-emerald-700/60',
    iconBgCls: 'bg-[#16A34A] text-white',
  },
  {
    key: 'instagram',
    labelBn: 'ইনস্টাগ্রাম',
    shortLabelBn: 'ইনস্টাগ্রাম',
    subtitleBn: 'ইনস্টাগ্রাম ডিএম ও স্টোরি মেসেজ উত্তর',
    gradientCls:
      'from-rose-50/85 via-white/85 to-fuchsia-50/60 dark:from-rose-950/30 dark:via-[#111827]/90 dark:to-fuchsia-950/25',
    borderCls: 'border-rose-200/80 dark:border-rose-800/60',
    badgeCls:
      'bg-rose-500/12 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200 border-rose-300/60 dark:border-rose-700/60',
    iconBgCls: 'bg-gradient-to-br from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white',
  },
] as const;

export interface CustomProviderOptionMeta {
  type: AiCustomEngineProviderType;
  label: string;
  labelBn: string;
  shortCode: string;
  defaultModel: string;
  models: string[];
  keyHintBn: string;
  needsEndpoint: boolean;
  defaultEndpoint?: string;
  accentBgCls: string;
  accentTextCls: string;
}

export const CUSTOM_PROVIDER_OPTIONS: readonly CustomProviderOptionMeta[] = [
  {
    type: 'gemini',
    label: 'Google Gemini',
    labelBn: 'Google Gemini',
    shortCode: 'GM',
    defaultModel: 'gemini-helium',
    models: ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    keyHintBn: 'AIza... (Google AI Studio API Key)',
    needsEndpoint: false,
    accentBgCls: 'bg-blue-600/12 dark:bg-blue-500/20',
    accentTextCls: 'text-blue-700 dark:text-blue-300',
  },
  {
    type: 'openai',
    label: 'OpenAI',
    labelBn: 'OpenAI (ChatGPT)',
    shortCode: 'OA',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
    keyHintBn: 'sk-... (OpenAI API Key)',
    needsEndpoint: false,
    defaultEndpoint: 'https://api.openai.com/v1',
    accentBgCls: 'bg-emerald-600/12 dark:bg-emerald-500/20',
    accentTextCls: 'text-emerald-700 dark:text-emerald-300',
  },
  {
    type: 'grok',
    label: 'xAI Grok',
    labelBn: 'xAI Grok',
    shortCode: 'GK',
    defaultModel: 'grok-4.7',
    models: ['grok-4.7', 'grok-420-reasoning'],
    keyHintBn: 'xai-... (xAI API Key)',
    needsEndpoint: false,
    defaultEndpoint: 'https://api.x.ai/v1',
    accentBgCls: 'bg-slate-900/10 dark:bg-slate-100/15',
    accentTextCls: 'text-slate-900 dark:text-slate-100',
  },
  {
    type: 'claude',
    label: 'Anthropic Claude',
    labelBn: 'Anthropic Claude',
    shortCode: 'CL',
    defaultModel: 'claude-sonnet-5-6',
    models: ['claude-sonnet-5-6', 'claude-opus-5-6'],
    keyHintBn: 'sk-ant-... (Anthropic API Key)',
    needsEndpoint: false,
    defaultEndpoint: 'https://api.anthropic.com/v1',
    accentBgCls: 'bg-amber-600/12 dark:bg-amber-500/20',
    accentTextCls: 'text-amber-800 dark:text-amber-300',
  },
  {
    type: 'custom',
    label: 'Custom OpenAI-Compatible',
    labelBn: 'কাস্টম Endpoint (OpenAI সামঞ্জস্যপূর্ণ)',
    shortCode: 'CS',
    defaultModel: 'default',
    models: ['default', 'deepseek-chat', 'llama-3.3-70b'],
    keyHintBn: 'HTTPS Endpoint URL ও API Key দিন',
    needsEndpoint: true,
    accentBgCls: 'bg-violet-600/12 dark:bg-violet-500/20',
    accentTextCls: 'text-violet-700 dark:text-violet-300',
  },
] as const;

export function getCustomProviderMeta(
  providerType?: AiCustomEngineProviderType | string | null
): CustomProviderOptionMeta {
  const found = CUSTOM_PROVIDER_OPTIONS.find((p) => p.type === providerType);
  return found || CUSTOM_PROVIDER_OPTIONS[0];
}

/**
 * Strictly masks an API key showing ONLY the last 4 characters (e.g., "••••1234").
 * Never reveals prefix characters like "AIza" or "sk-" after save.
 */
export function maskApiKeyLast4Only(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (clean === 'Built-in KenaX engine') return '';
  // If already partially masked like "AIza••••1234", strip prefix and keep last 4 only
  const bulletSplit = clean.split('••••');
  const tailCandidate =
    bulletSplit.length > 1 ? bulletSplit[bulletSplit.length - 1] : clean;
  const tail = tailCandidate.replace(/[^a-zA-Z0-9_-]/g, '').slice(-4);
  if (tail.length >= 2) {
    return `••••${tail}`;
  }
  if (clean.length >= 4) {
    return `••••${clean.slice(-4)}`;
  }
  return '••••';
}

export function isCustomEngineId(id?: string | null): boolean {
  return /^customEngine_[a-zA-Z0-9_-]{3,48}$/.test(String(id || '').trim());
}

export function createCustomEngineId(nameHint?: string): string {
  const slug = String(nameHint || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 14);
  const rand = Math.random().toString(36).slice(2, 7);
  const ts = Date.now().toString(36).slice(-4);
  const body = [slug || 'eng', ts, rand].filter(Boolean).join('_').slice(0, 32);
  return `customEngine_${body}`;
}

export function normalizeCustomAiEngines(
  raw: unknown
): CustomAiEngineConfig[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CustomAiEngineConfig[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = String(obj.id || '').trim();
    if (!isCustomEngineId(id) || seen.has(id)) continue;
    seen.add(id);

    const providerRaw = String(obj.providerType || 'gemini').trim().toLowerCase();
    const providerType: AiCustomEngineProviderType =
      providerRaw === 'openai' ||
      providerRaw === 'grok' ||
      providerRaw === 'claude' ||
      providerRaw === 'custom'
        ? (providerRaw as AiCustomEngineProviderType)
        : 'gemini';

    const meta = getCustomProviderMeta(providerType);
    const name = String(obj.name || '').trim().slice(0, 60) || meta.label;
    const model =
      typeof obj.model === 'string' && obj.model.trim()
        ? obj.model.trim().slice(0, 80)
        : meta.defaultModel;
    const customApiEndpoint =
      typeof obj.customApiEndpoint === 'string' && obj.customApiEndpoint.trim()
        ? obj.customApiEndpoint.trim().slice(0, 260)
        : undefined;
    const maskedKey = maskApiKeyLast4Only(
      typeof obj.maskedKey === 'string' ? obj.maskedKey : ''
    );
    const hasKey = Boolean(obj.hasKey || maskedKey);

    out.push({
      id,
      name,
      providerType,
      model,
      ...(customApiEndpoint ? { customApiEndpoint } : {}),
      enabled: obj.enabled !== false,
      hasKey,
      ...(maskedKey ? { maskedKey } : {}),
      ...(typeof obj.lastTestedAt === 'string' ? { lastTestedAt: obj.lastTestedAt } : {}),
      ...(typeof obj.lastTestOk === 'boolean' ? { lastTestOk: obj.lastTestOk } : {}),
      ...(typeof obj.lastTestMessage === 'string'
        ? { lastTestMessage: obj.lastTestMessage.slice(0, 240) }
        : {}),
      ...(typeof obj.createdAt === 'string' ? { createdAt: obj.createdAt } : {}),
      ...(typeof obj.updatedAt === 'string' ? { updatedAt: obj.updatedAt } : {}),
    });
  }

  return out;
}

export function normalizeAiChannelRouting(
  raw: unknown,
  engines: Array<{ id: string }>
): AiChannelRoutingConfig {
  const validEngineIds = engines.map((e) => e.id).filter(Boolean);
  const validSet = new Set(validEngineIds);
  const fallbackEngineList =
    validEngineIds.length > 0 ? validEngineIds : [...CORE_ROUTING_ENGINE_IDS];

  const obj =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const rawMode = String(obj.mode || 'global').trim();
  const mode: AiGlobalRoutingMode =
    rawMode === 'per_channel_single' || rawMode === 'per_channel_pool'
      ? rawMode
      : 'global';

  const rawOrder = Array.isArray(obj.globalOrder)
    ? obj.globalOrder.map((x) => String(x || '').trim()).filter((id) => validSet.has(id))
    : [];
  const orderSeen = new Set<string>();
  const globalOrder: string[] = [];
  for (const id of [...rawOrder, ...fallbackEngineList]) {
    if (!id || orderSeen.has(id)) continue;
    orderSeen.add(id);
    globalOrder.push(id);
  }

  const rawChannels =
    obj.channels && typeof obj.channels === 'object'
      ? (obj.channels as Record<string, unknown>)
      : {};

  const channels = {} as Record<AiRoutingChannelKey, ChannelEngineAssignment>;
  for (const ch of AI_ROUTING_CHANNELS) {
    const rawCh =
      rawChannels[ch.key] && typeof rawChannels[ch.key] === 'object'
        ? (rawChannels[ch.key] as Record<string, unknown>)
        : {};
    const chMode: AiChannelAssignmentMode =
      rawCh.mode === 'pool'
        ? 'pool'
        : rawCh.mode === 'single'
          ? 'single'
          : mode === 'per_channel_pool'
            ? 'pool'
            : 'single';
    const chEngineSeen = new Set<string>();
    const rawList = Array.isArray(rawCh.engineIds)
      ? rawCh.engineIds
          .map((x) => String(x || '').trim())
          .filter((id) => validSet.has(id) && !chEngineSeen.has(id) && chEngineSeen.add(id))
      : [];

    const seededIds =
      rawList.length > 0
        ? rawList
        : chMode === 'pool'
          ? globalOrder.slice(0, Math.min(2, globalOrder.length))
          : globalOrder.slice(0, 1);

    channels[ch.key] = {
      mode: chMode,
      engineIds: seededIds,
    };
  }

  return {
    mode,
    globalOrder,
    channels,
    ...(typeof obj.updatedAt === 'string' ? { updatedAt: obj.updatedAt } : {}),
  };
}

export type UnifiedEngineLiveStatus = 'ready' | 'cooldown' | 'unconfigured' | 'off';

export interface UnifiedEngineItem {
  id: string;
  isCore: boolean;
  name: string;
  shortLabel: string;
  providerType: AiCustomEngineProviderType | 'xadik_ai' | 'kenax';
  logoId: string;
  model: string;
  customApiEndpoint?: string;
  enabled: boolean;
  isConnected: boolean;
  hasKey: boolean;
  maskedKey: string;
  cooldownRemainingMs: number;
  cooldownLabelBn: string;
  status: UnifiedEngineLiveStatus;
  statusLabelBn: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
}

export function buildUnifiedEnginesList(params: {
  brains: AiBrainConfig[];
  aiKeyStatuses?: Record<string, AiProviderKeyStatus>;
  engineCooldowns?: Record<string, number | string>;
  engineEnabled: EngineEnabledMap;
  customAiEngines: CustomAiEngineConfig[];
  globalOrder?: string[];
  xadikSnapConnected?: boolean;
  nowMs?: number;
}): UnifiedEngineItem[] {
  const {
    brains,
    aiKeyStatuses = {},
    engineCooldowns,
    engineEnabled,
    customAiEngines,
    globalOrder = [],
    xadikSnapConnected = false,
    nowMs = Date.now(),
  } = params;

  const normalizedEnabled = normalizeEngineEnabled(engineEnabled);
  const coreSpecs: Array<{
    id: CoreRoutingEngineId;
    name: string;
    shortLabel: string;
    providerType: 'xadik_ai' | 'gemini' | 'kenax';
    logoId: string;
    brainId: string;
    frontendKey: string;
    defaultModel: string;
  }> = [
    {
      id: 'xadik_ai',
      name: 'XADIK AI',
      shortLabel: 'XADIK',
      providerType: 'xadik_ai',
      logoId: 'xadik_ai',
      brainId: 'brain-xadik-ai',
      frontendKey: 'xadik_ai',
      defaultModel: 'xadik-bot-v2',
    },
    {
      id: 'gemini',
      name: 'Google Gemini',
      shortLabel: 'Gemini',
      providerType: 'gemini',
      logoId: 'gemini_ai',
      brainId: 'brain-gemini',
      frontendKey: 'gemini',
      defaultModel: 'gemini-helium',
    },
    {
      id: 'kenax',
      name: 'KenaX Built-in',
      shortLabel: 'KenaX',
      providerType: 'kenax',
      logoId: 'kenax_ai',
      brainId: 'brain-kenax-default',
      frontendKey: 'kenax_default',
      defaultModel: 'gemini-helium',
    },
  ];

  const itemsMap = new Map<string, UnifiedEngineItem>();

  for (const spec of coreSpecs) {
    const found = brains.find(
      (b) => b.id === spec.brainId || b.provider === spec.id
    );
    const ks =
      aiKeyStatuses[spec.id] ||
      aiKeyStatuses[spec.frontendKey] ||
      aiKeyStatuses[spec.brainId];
    const rotKey = getRotationKeyForEngine(spec.id);
    const enabled = rotKey ? normalizedEnabled[rotKey] : true;

    const isConnected = isEngineTruthfullyConnected(spec.id, {
      brain: found,
      keyStatus: ks,
      xadikSnapConnected: spec.id === 'xadik_ai' ? xadikSnapConnected : false,
    });
    const cooldownRemainingMs = resolveEngineCooldownRemainingMs(spec.id, {
      brain: found,
      keyStatus: ks,
      cooldownsMap: engineCooldowns,
      nowMs,
    });
    const isCooldown = cooldownRemainingMs > 0 || Boolean(found?.quotaExhausted || ks?.quotaExhausted);
    const cooldownLabelBn = formatCooldownRemainingBn(cooldownRemainingMs);
    const maskedKey =
      spec.id === 'xadik_ai'
        ? ''
        : maskApiKeyLast4Only(found?.maskedKey || ks?.maskedKey || '');
    const hasKey = spec.id === 'xadik_ai' ? isConnected : Boolean(isConnected || maskedKey);

    const status: UnifiedEngineLiveStatus = !enabled
      ? 'off'
      : isCooldown
        ? 'cooldown'
        : isConnected
          ? 'ready'
          : 'unconfigured';

    const statusLabelBn =
      status === 'off'
        ? 'বন্ধ'
        : status === 'cooldown'
          ? `কোটা শেষ${cooldownLabelBn ? ` · ${cooldownLabelBn}` : ''}`
          : status === 'ready'
            ? 'চালু ও প্রস্তুত'
            : 'সংযুক্ত নয়';

    itemsMap.set(spec.id, {
      id: spec.id,
      isCore: true,
      name: spec.name,
      shortLabel: spec.shortLabel,
      providerType: spec.providerType,
      logoId: spec.logoId,
      model: String(found?.model || ks?.model || spec.defaultModel),
      enabled,
      isConnected,
      hasKey,
      maskedKey,
      cooldownRemainingMs,
      cooldownLabelBn,
      status,
      statusLabelBn,
      lastTestedAt: found?.lastTestedAt || ks?.lastTestedAt || undefined,
      lastTestOk: found?.lastTestOk ?? ks?.lastTestOk,
      lastTestMessage: found?.lastTestMessage || ks?.lastTestMessage || undefined,
    });
  }

  for (const ce of customAiEngines) {
    const ks = aiKeyStatuses[ce.id];
    const providerMeta = getCustomProviderMeta(ce.providerType);
    const maskedKey = maskApiKeyLast4Only(ks?.maskedKey || ce.maskedKey || '');
    const hasKey = Boolean(ks?.hasKey || ks?.configured || ce.hasKey || maskedKey);
    const cooldownRemainingMs = resolveEngineCooldownRemainingMs(ce.id, {
      keyStatus: ks,
      cooldownsMap: engineCooldowns,
      nowMs,
    });
    const isCooldown = cooldownRemainingMs > 0 || Boolean(ks?.quotaExhausted);
    const cooldownLabelBn = formatCooldownRemainingBn(cooldownRemainingMs);
    const enabled = ce.enabled !== false;
    const isConnected = hasKey;

    const status: UnifiedEngineLiveStatus = !enabled
      ? 'off'
      : isCooldown
        ? 'cooldown'
        : isConnected
          ? 'ready'
          : 'unconfigured';

    const statusLabelBn =
      status === 'off'
        ? 'বন্ধ'
        : status === 'cooldown'
          ? `কোটা শেষ${cooldownLabelBn ? ` · ${cooldownLabelBn}` : ''}`
          : status === 'ready'
            ? 'চালু ও প্রস্তুত'
            : 'কী নেই';

    itemsMap.set(ce.id, {
      id: ce.id,
      isCore: false,
      name: ce.name,
      shortLabel: ce.name.slice(0, 14),
      providerType: ce.providerType,
      logoId:
        ce.providerType === 'gemini'
          ? 'gemini_ai'
          : ce.providerType === 'openai'
            ? 'openai'
            : ce.providerType === 'grok'
              ? 'xai_grok'
              : ce.providerType === 'claude'
                ? 'claude'
                : 'muse_ai',
      model: ce.model || providerMeta.defaultModel,
      customApiEndpoint: ce.customApiEndpoint,
      enabled,
      isConnected,
      hasKey,
      maskedKey,
      cooldownRemainingMs,
      cooldownLabelBn,
      status,
      statusLabelBn,
      lastTestedAt: ce.lastTestedAt || ks?.lastTestedAt || undefined,
      lastTestOk: ce.lastTestOk ?? ks?.lastTestOk,
      lastTestMessage: ce.lastTestMessage || ks?.lastTestMessage || undefined,
    });
  }

  const ordered: UnifiedEngineItem[] = [];
  const seen = new Set<string>();
  for (const id of [...globalOrder, ...Array.from(itemsMap.keys())]) {
    const item = itemsMap.get(id);
    if (!item || seen.has(id)) continue;
    seen.add(id);
    ordered.push(item);
  }
  return ordered;
}

export function moveOrderItem<T>(list: T[], fromIdx: number, toIdx: number): T[] {
  if (
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= list.length ||
    toIdx >= list.length ||
    fromIdx === toIdx
  ) {
    return list;
  }
  const copy = [...list];
  const [moved] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, moved);
  return copy;
}

export function switchGlobalRoutingMode(
  routing: AiChannelRoutingConfig,
  nextMode: AiGlobalRoutingMode
): AiChannelRoutingConfig {
  const nextChannels = { ...routing.channels };
  if (nextMode === 'per_channel_single') {
    for (const ch of AI_ROUTING_CHANNELS) {
      const existing = nextChannels[ch.key];
      const fallback = existing?.engineIds?.[0] || routing.globalOrder[0];
      nextChannels[ch.key] = {
        mode: 'single',
        engineIds: existing?.engineIds?.length
          ? existing.engineIds
          : fallback
            ? [fallback]
            : [],
      };
    }
  } else if (nextMode === 'per_channel_pool') {
    for (const ch of AI_ROUTING_CHANNELS) {
      const existing = nextChannels[ch.key];
      const seeded =
        existing?.engineIds?.length >= 2
          ? existing.engineIds
          : Array.from(
              new Set([
                ...(existing?.engineIds || []),
                ...routing.globalOrder.slice(0, 2),
              ])
            );
      nextChannels[ch.key] = {
        mode: 'pool',
        engineIds: seeded,
      };
    }
  }

  return {
    ...routing,
    mode: nextMode,
    channels: nextChannels,
    updatedAt: new Date().toISOString(),
  };
}

export function setChannelAssignmentMode(
  routing: AiChannelRoutingConfig,
  channel: AiRoutingChannelKey,
  nextChannelMode: AiChannelAssignmentMode
): AiChannelRoutingConfig {
  const cur = routing.channels[channel] || { mode: 'single', engineIds: [] };
  let engineIds = [...cur.engineIds];
  if (nextChannelMode === 'pool' && engineIds.length < 2) {
    for (const cand of routing.globalOrder) {
      if (!engineIds.includes(cand)) {
        engineIds.push(cand);
        if (engineIds.length >= 2) break;
      }
    }
  } else if (nextChannelMode === 'single' && engineIds.length === 0 && routing.globalOrder[0]) {
    engineIds = [routing.globalOrder[0]];
  }

  // If currently in global mode and user edits a specific channel card, transition global mode to match
  const nextTopMode: AiGlobalRoutingMode =
    routing.mode === 'global'
      ? nextChannelMode === 'pool'
        ? 'per_channel_pool'
        : 'per_channel_single'
      : routing.mode;

  return {
    ...routing,
    mode: nextTopMode,
    channels: {
      ...routing.channels,
      [channel]: {
        mode: nextChannelMode,
        engineIds,
      },
    },
    updatedAt: new Date().toISOString(),
  };
}

export function assignSingleEngineToChannel(
  routing: AiChannelRoutingConfig,
  channel: AiRoutingChannelKey,
  engineId: string
): AiChannelRoutingConfig {
  const cur = routing.channels[channel] || { mode: 'single', engineIds: [] };
  const rest = cur.engineIds.filter((id) => id !== engineId);
  return {
    ...routing,
    channels: {
      ...routing.channels,
      [channel]: {
        mode: 'single',
        engineIds: [engineId, ...rest],
      },
    },
    updatedAt: new Date().toISOString(),
  };
}

export function addEngineToChannelPool(
  routing: AiChannelRoutingConfig,
  channel: AiRoutingChannelKey,
  engineId: string
): AiChannelRoutingConfig {
  const cur = routing.channels[channel] || { mode: 'pool', engineIds: [] };
  if (cur.engineIds.includes(engineId)) return routing;
  return {
    ...routing,
    channels: {
      ...routing.channels,
      [channel]: {
        mode: 'pool',
        engineIds: [...cur.engineIds, engineId],
      },
    },
    updatedAt: new Date().toISOString(),
  };
}

export function removeEngineFromChannelPool(
  routing: AiChannelRoutingConfig,
  channel: AiRoutingChannelKey,
  engineId: string
): AiChannelRoutingConfig {
  const cur = routing.channels[channel] || { mode: 'pool', engineIds: [] };
  return {
    ...routing,
    channels: {
      ...routing.channels,
      [channel]: {
        ...cur,
        engineIds: cur.engineIds.filter((id) => id !== engineId),
      },
    },
    updatedAt: new Date().toISOString(),
  };
}

export function reorderChannelPoolEngine(
  routing: AiChannelRoutingConfig,
  channel: AiRoutingChannelKey,
  fromIdx: number,
  toIdx: number
): AiChannelRoutingConfig {
  const cur = routing.channels[channel] || { mode: 'pool', engineIds: [] };
  return {
    ...routing,
    channels: {
      ...routing.channels,
      [channel]: {
        ...cur,
        engineIds: moveOrderItem(cur.engineIds, fromIdx, toIdx),
      },
    },
    updatedAt: new Date().toISOString(),
  };
}

export function removeEngineFromRouting(
  routing: AiChannelRoutingConfig,
  engineId: string
): AiChannelRoutingConfig {
  const nextGlobal = routing.globalOrder.filter((id) => id !== engineId);
  const nextChannels = { ...routing.channels };
  for (const ch of AI_ROUTING_CHANNELS) {
    const cur = nextChannels[ch.key];
    if (!cur) continue;
    nextChannels[ch.key] = {
      ...cur,
      engineIds: cur.engineIds.filter((id) => id !== engineId),
    };
  }
  return {
    ...routing,
    globalOrder: nextGlobal,
    channels: nextChannels,
    updatedAt: new Date().toISOString(),
  };
}

export interface ChannelRoutingValidationIssue {
  channel: AiRoutingChannelKey;
  channelLabelBn: string;
  severity: 'error' | 'warning';
  messageBn: string;
}

export function validateChannelEngineRouting(
  routing: AiChannelRoutingConfig,
  engines: UnifiedEngineItem[]
): {
  valid: boolean;
  hasErrors: boolean;
  issues: ChannelRoutingValidationIssue[];
  byChannel: Partial<Record<AiRoutingChannelKey, ChannelRoutingValidationIssue>>;
} {
  const engineMap = new Map(engines.map((e) => [e.id, e]));
  const issues: ChannelRoutingValidationIssue[] = [];
  const byChannel: Partial<Record<AiRoutingChannelKey, ChannelRoutingValidationIssue>> = {};

  for (const ch of AI_ROUTING_CHANNELS) {
    const effectiveIds =
      routing.mode === 'global'
        ? routing.globalOrder
        : (() => {
            const assign = routing.channels[ch.key];
            if (!assign) return [];
            return assign.mode === 'single'
              ? assign.engineIds.slice(0, 1)
              : assign.engineIds;
          })();

    const assignedEngines = effectiveIds
      .map((id) => engineMap.get(id))
      .filter((e): e is UnifiedEngineItem => Boolean(e));

    const enabledEngines = assignedEngines.filter((e) => e.enabled);
    const readyEngines = enabledEngines.filter((e) => e.isConnected);

    if (enabledEngines.length === 0) {
      const issue: ChannelRoutingValidationIssue = {
        channel: ch.key,
        channelLabelBn: ch.labelBn,
        severity: 'error',
        messageBn: `${ch.labelBn}: কোনো চালু (ON) ইঞ্জিন নেই — এই চ্যানেলে বট উত্তর দিতে পারবে না।`,
      };
      issues.push(issue);
      byChannel[ch.key] = issue;
    } else if (readyEngines.length === 0) {
      const issue: ChannelRoutingValidationIssue = {
        channel: ch.key,
        channelLabelBn: ch.labelBn,
        severity: 'warning',
        messageBn: `${ch.labelBn}: চালু ইঞ্জিনের সংযোগ বা API কী এখনো সেট করা নেই।`,
      };
      issues.push(issue);
      byChannel[ch.key] = issue;
    }
  }

  const hasErrors = issues.some((i) => i.severity === 'error');
  return {
    valid: !hasErrors,
    hasErrors,
    issues,
    byChannel,
  };
}
