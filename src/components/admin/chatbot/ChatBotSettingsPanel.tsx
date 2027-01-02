import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  RotateCcw,
  SlidersHorizontal,
  Store,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AiBrainConfig,
  AiChannelRoutingConfig,
  AiRotationEngineKey,
  AutoButtonRuleCategory,
  AutoButtonRuleConfig,
  ChatBotAutoHandoverConfig,
  ChatBotProfileConfig,
  ChatBotProfileTemplateTabs,
  ChatBotWorkingHoursConfig,
  CustomAiEngineConfig,
  EngineEnabledMap,
  Product,
  SiteSettings,
} from '../../../types';
import { resolveStoreProfileChannels } from '../../../lib/chatBotBrainEngine';
import { normalizeAutoHandoverConfig } from '../../../lib/chatAutoHandover';
import {
  getStaffChatSoundEnabled,
  installChatAudioUnlock,
  playMessengerNotificationSound,
  setStaffChatSoundEnabled,
  subscribeStaffChatSoundPref,
} from '../../../lib/chatNotificationSound';
import {
  getStaffChatSoundPrefFromDB,
  saveStaffChatSoundPrefToDB,
} from '../../../lib/firebase';
import {
  AI_ENGINE_LIST,
  DEFAULT_ENGINE_TEMPLATE_TABS,
  getEngineMeta,
} from '../../../lib/aiEngineRegistry';
import {
  formatCooldownRemainingBn,
  getRotationKeyForEngine,
  isEngineTruthfullyConnected,
  normalizeEngineEnabled,
  QUOTA_ROTATION_HELPER_BN,
  resolveEffectiveActiveEngineKey,
  resolveEngineCooldownRemainingMs,
  ROTATION_ENGINE_META,
  ROTATION_ENGINE_ORDER,
  toBnDigits,
} from '../../../lib/aiEngineRotation';
import {
  PHOTO_VISION_KEY_SLOT,
  saveAiAssistantProviderKey,
  type AiProviderKeyStatus,
} from '../../../lib/chatBotApiClient';
import { readXadikHandshakeSnapshot } from '../../../lib/aiStatusSnapshot';
import { IntegrationLogo } from '../integrations/IntegrationLogo';
import { EngineRoutingStudioSection } from './EngineRoutingStudioSection';
import { PhotoVisionKeySection } from './PhotoVisionKeySection';
import { ReplyKeyPoolSection } from './ReplyKeyPoolSection';
import { MessengerButtonsSection } from './MessengerButtonsSection';
import { AutoButtonRulesSection } from './AutoButtonRulesSection';
import { WhatsAppCatalogStatusCard } from './WhatsAppCatalogStatusCard';

export interface ChatBotSettingsDraft {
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

interface ChatBotSettingsPanelProps {
  brains: AiBrainConfig[];
  aiKeyStatuses?: Record<string, AiProviderKeyStatus>;
  engineCooldowns?: Record<string, number | string>;
  siteSettings: SiteSettings;
  products?: Product[];
  currentStaff?: { id?: string; name?: string; email?: string; role?: string } | null;
  draft: ChatBotSettingsDraft;
  onChangeDraft: (updater: (prev: ChatBotSettingsDraft) => ChatBotSettingsDraft) => void;
  hasUnsavedChanges: boolean;
  saving: boolean;
  lastSavedAt?: string;
  onSaveAll: () => Promise<boolean | void>;
  onCancelChanges?: () => void;
  onRunConnectionTest?: () => Promise<void> | void;
  testingConnection?: boolean;
  loadingOverview?: boolean;
  onNavigateToIntegration?: () => void;
  onRefreshOverview?: () => Promise<void>;
  testDataCounts: {
    conversations: number;
    unanswered: number;
    memories: number;
  };
  purgingTestData: boolean;
  onPurgeAllTestData: () => Promise<void>;
  onActivateEngine?: (
    provider: string,
    model: string
  ) => Promise<{ ok: boolean; message?: string } | void>;
  activatingEngineId?: string | null;
  onToggleEngineEnabled?: (
    targetKey: AiRotationEngineKey,
    nextEnabled: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  togglingEngineKey?: AiRotationEngineKey | null;
  onDeleteEngineConnection?: (
    providerKey: string
  ) => Promise<{ ok: boolean; error?: string; message?: string }>;
  onSaveReplyKeyPool?: (nextPool: import('../../../types').ReplyKeyPoolEntry[]) => Promise<boolean>;
  onSaveMessengerButtons?: (
    nextConfig: import('../../../types').MessengerButtonsConfig
  ) => Promise<boolean>;
  onSaveAutoButtonRules?: (
    nextRules: Record<AutoButtonRuleCategory, AutoButtonRuleConfig>
  ) => Promise<boolean>;
}

type InstructionTabKey = keyof ChatBotProfileTemplateTabs;

const INSTRUCTION_TABS: Array<{ key: InstructionTabKey; label: string }> = [
  { key: 'greeting', label: 'অভ্যর্থনা' },
  { key: 'delivery', label: 'ডেলিভারি' },
  { key: 'payment', label: 'পেমেন্ট' },
  { key: 'orderFlow', label: 'অর্ডার ফ্লো' },
];

const ENGINE_ROW_NAME: Record<string, string> = {
  kenax: 'KenaX Built-in',
  kenax_default: 'KenaX Built-in',
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  grok: 'xAI Grok',
  xai: 'xAI Grok',
  claude: 'Anthropic Claude',
  anthropic: 'Anthropic Claude',
  custom: 'Muse AI',
  xadik_ai: 'XADIK AI',
  off: 'বন্ধ মোড',
};

const DISPLAY_ENGINE_ORDER = [
  'xadik_ai',
  'gemini',
  'kenax',
  'openai',
  'grok',
  'claude',
  'custom',
  'off',
];

function normalizeForDedupe(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n+/g, '\n')
    .trim();
}

function dedupeRepeatedBlocks(raw: string): string {
  const input = String(raw || '').trim();
  if (!input) return '';

  const normalizedInput = input
    .replace(/\r\n/g, '\n')
    .replace(/\n(?=\[(?:অভ্যর্থনা|ডেলিভারি|পেমেন্ট|অর্ডার ফ্লো)\]\s*:)/g, '\n\n');

  const blocks = normalizedInput
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const seenExact = new Set<string>();
  const seenTagBodies = new Set<string>();
  const kept: string[] = [];

  for (const block of blocks) {
    const exactKey = normalizeForDedupe(block);
    if (!exactKey || seenExact.has(exactKey)) continue;

    const tagMatch = block.match(/^\[(অভ্যর্থনা|ডেলিভারি|পেমেন্ট|অর্ডার ফ্লো)\]\s*:\s*([\s\S]*)$/);
    if (tagMatch) {
      const tagKey = `${tagMatch[1]}::${normalizeForDedupe(tagMatch[2])}`;
      if (seenTagBodies.has(tagKey)) continue;
      seenTagBodies.add(tagKey);
    }

    seenExact.add(exactKey);
    kept.push(block);
  }

  return kept.join('\n\n');
}

const CleanSwitch: React.FC<{
  id: string;
  label: string;
  description?: string;
  accessibleName?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}> = ({
  id,
  label,
  description,
  accessibleName,
  checked,
  onChange,
  disabled = false,
}) => (
  <div className="flex items-center justify-between gap-4 py-3.5 min-h-[56px]">
    <div className="min-w-0">
      <label
        htmlFor={id}
        className="block text-[14px] font-medium text-slate-900 dark:text-slate-100 leading-[1.45] cursor-pointer select-none"
      >
        {label}
      </label>
      {description && (
        <p className="mt-0.5 text-[13px] text-slate-600 dark:text-slate-400 leading-[1.45]">
          {description}
        </p>
      )}
    </div>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={accessibleName || label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111827] ${
        checked
          ? 'bg-[#0F766E] border-[#0F766E]'
          : 'bg-slate-300 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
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

interface EngineOnOffSwitchProps {
  id: string;
  testId?: string;
  ariaLabel: string;
  checked: boolean;
  busy?: boolean;
  onToggle: (next: boolean) => void;
}

const EngineOnOffSwitch: React.FC<EngineOnOffSwitchProps> = ({
  id,
  testId,
  ariaLabel,
  checked,
  busy = false,
  onToggle,
}) => (
  <div className="inline-flex items-center gap-2 shrink-0 min-h-[44px]">
    <span className="text-[13px] font-medium text-slate-700 dark:text-slate-300 select-none">
      চালু
    </span>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      data-testid={testId}
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation();
        onToggle(!checked);
      }}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150 cursor-pointer disabled:opacity-55 disabled:cursor-wait focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111827] ${
        checked
          ? 'bg-[#0F766E] border-[#0F766E]'
          : 'bg-slate-300 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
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

interface CollapsiblePanelProps {
  open: boolean;
  panelId: string;
  labelledBy?: string;
  children: React.ReactNode;
}

const CollapsiblePanel: React.FC<CollapsiblePanelProps> = ({
  open,
  panelId,
  labelledBy,
  children,
}) => (
  <div
    id={panelId}
    role="region"
    aria-labelledby={labelledBy}
    aria-hidden={!open}
    className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
      open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
    }`}
  >
    <div className="overflow-hidden">
      <div className={open ? '' : 'invisible pointer-events-none'}>{children}</div>
    </div>
  </div>
);

export const ChatBotSettingsPanel: React.FC<ChatBotSettingsPanelProps> = ({
  brains,
  aiKeyStatuses = {},
  engineCooldowns,
  siteSettings,
  products = [],
  currentStaff,
  draft,
  onChangeDraft,
  hasUnsavedChanges,
  saving,
  onSaveAll,
  onCancelChanges,
  onRunConnectionTest,
  testingConnection = false,
  loadingOverview = false,
  onNavigateToIntegration,
  onRefreshOverview,
  testDataCounts,
  purgingTestData,
  onPurgeAllTestData,
  onActivateEngine,
  activatingEngineId,
  onToggleEngineEnabled,
  togglingEngineKey = null,
  onDeleteEngineConnection,
  onSaveReplyKeyPool,
  onSaveMessengerButtons,
  onSaveAutoButtonRules,
}) => {
  const storeChannels = useMemo(() => resolveStoreProfileChannels(siteSettings), [siteSettings]);

  const staffSoundPrefKey = useMemo(
    () => currentStaff?.id || currentStaff?.email || currentStaff?.name || 'default',
    [currentStaff?.id, currentStaff?.email, currentStaff?.name]
  );
  const [staffSoundEnabled, setStaffSoundEnabled] = useState<boolean>(() =>
    getStaffChatSoundEnabled(staffSoundPrefKey)
  );

  useEffect(() => {
    installChatAudioUnlock();
  }, []);

  useEffect(() => {
    const localVal = getStaffChatSoundEnabled(staffSoundPrefKey);
    setStaffSoundEnabled(localVal);
    const unsub = subscribeStaffChatSoundPref(staffSoundPrefKey, setStaffSoundEnabled);
    if (!currentStaff?.id) return unsub;
    let cancelled = false;
    void getStaffChatSoundPrefFromDB(currentStaff.id).then((dbVal) => {
      if (cancelled || dbVal === null) return;
      setStaffSoundEnabled(dbVal);
      setStaffChatSoundEnabled(staffSoundPrefKey, dbVal);
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [staffSoundPrefKey, currentStaff?.id]);

  const handleToggleStaffSound = (next: boolean) => {
    setStaffSoundEnabled(next);
    setStaffChatSoundEnabled(staffSoundPrefKey, next);
    if (currentStaff?.id) {
      void saveStaffChatSoundPrefToDB(currentStaff.id, next);
    }
    if (next) {
      playMessengerNotificationSound('admin');
    }
  };

  const engineEnabled = useMemo(
    () => normalizeEngineEnabled(draft.engineEnabled),
    [draft.engineEnabled]
  );

  // Per-engine drafts kept safely in state until Save / Cancel
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [endpointDrafts, setEndpointDrafts] = useState<Record<string, string>>({});
  const [modelDrafts, setModelDrafts] = useState<Record<string, string>>({});

  const [activeInstructionTab, setActiveInstructionTab] =
    useState<InstructionTabKey>('greeting');
  const [previewTemplateOpen, setPreviewTemplateOpen] = useState(false);
  const [advancedOpenMap, setAdvancedOpenMap] = useState<Record<string, boolean>>({});

  const [confirmPurgeOpen, setConfirmPurgeOpen] = useState(false);
  const [confirmResetTabOpen, setConfirmResetTabOpen] = useState(false);
  const [confirmDisconnectEngine, setConfirmDisconnectEngine] =
    useState<AiBrainConfig | null>(null);
  const [disconnectingConnection, setDisconnectingConnection] = useState(false);

  const [savingUnified, setSavingUnified] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [activateError, setActivateError] = useState<string | null>(null);
  const [toggleNotice, setToggleNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const savedTimerRef = useRef<number | null>(null);
  const toggleNoticeTimerRef = useRef<number | null>(null);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      if (toggleNoticeTimerRef.current) window.clearTimeout(toggleNoticeTimerRef.current);
    };
  }, []);

  const flashToggleNotice = (type: 'ok' | 'err', text: string) => {
    setToggleNotice({ type, text });
    if (toggleNoticeTimerRef.current) {
      window.clearTimeout(toggleNoticeTimerRef.current);
    }
    toggleNoticeTimerRef.current = window.setTimeout(() => {
      setToggleNotice((cur) => (cur?.text === text ? null : cur));
    }, 3500);
  };

  // Merge 8 engines with live backend status + key statuses + cooldowns
  const baseEightEngines = useMemo(() => {
    const xadikSnap = readXadikHandshakeSnapshot();
    const nowMs = Date.now();
    return AI_ENGINE_LIST.map((spec) => {
      const found = brains.find(
        (b) => b.id === spec.brainId || getEngineMeta(b.provider || b.id).key === spec.key
      );
      const ks =
        aiKeyStatuses[spec.key] ||
        aiKeyStatuses[spec.frontendKey] ||
        aiKeyStatuses[spec.brainId];

      if (spec.isOff) {
        return {
          spec,
          rotationKey: null as AiRotationEngineKey | null,
          cooldownRemainingMs: 0,
          brain: {
            id: spec.brainId,
            name: ENGINE_ROW_NAME.off,
            shortLabel: 'বন্ধ মোড',
            provider: 'off' as const,
            providerKey: 'off' as const,
            connectionMethod: 'none' as const,
            model: 'bubble_hidden',
            models: ['bubble_hidden'],
            isConnected: true,
            isOff: true,
            isActive: false,
            canActivate: true,
            hasKey: false,
            configured: true,
            keyStatus: 'off' as const,
            maskedKey: '',
            isBuiltIn: false,
            lastTestedAt: found?.lastTestedAt,
            lastTestOk: true,
            lastTestMessage: '',
            createdAt: found?.createdAt || '',
            updatedAt: found?.updatedAt || '',
          } satisfies AiBrainConfig,
        };
      }

      const isConnected = isEngineTruthfullyConnected(spec.key, {
        brain: found,
        keyStatus: ks,
        xadikSnapConnected: Boolean(spec.isWidget && xadikSnap?.connected),
      });
      const masked = String(found?.maskedKey || ks?.maskedKey || '').trim();
      const hasKey = spec.isWidget
        ? false
        : isConnected || Boolean(found?.hasKey || (ks?.hasKey ?? false));
      const cooldownRemainingMs = resolveEngineCooldownRemainingMs(spec.key, {
        brain: found,
        keyStatus: ks,
        cooldownsMap: engineCooldowns,
        nowMs,
      });

      const brain: AiBrainConfig = {
        id: spec.brainId,
        name: ENGINE_ROW_NAME[spec.key] || spec.labelBn,
        shortLabel: spec.shortLabel,
        provider: spec.key,
        providerKey: spec.frontendKey,
        connectionMethod: spec.isWidget ? 'widget' : 'api_key',
        model: String(found?.model || ks?.model || spec.defaultModel),
        models: spec.models,
        baseUrl: String(found?.baseUrl || ks?.baseUrl || ''),
        isConnected,
        isOff: false,
        isActive: false,
        canActivate: isConnected,
        hasKey,
        configured: isConnected,
        keyStatus:
          found?.keyStatus ||
          (spec.isWidget
            ? isConnected
              ? 'connected'
              : 'not_connected'
            : hasKey
              ? 'saved'
              : 'missing'),
        maskedKey: masked === 'Built-in KenaX engine' ? '' : masked,
        widgetId: found?.widgetId,
        botOnline: found?.botOnline ?? (spec.isWidget ? Boolean(xadikSnap?.botOnline) : undefined),
        cooldownUntil: found?.cooldownUntil ?? ks?.cooldownUntil,
        quotaCooldownUntil: found?.quotaCooldownUntil ?? ks?.quotaCooldownUntil,
        quotaExhausted: Boolean(
          found?.quotaExhausted || ks?.quotaExhausted || cooldownRemainingMs > 0
        ),
        isBuiltIn: spec.isBuiltIn,
        lastTestedAt: found?.lastTestedAt || ks?.lastTestedAt || undefined,
        lastTestOk:
          typeof found?.lastTestOk === 'boolean'
            ? found.lastTestOk
            : typeof ks?.lastTestOk === 'boolean'
              ? ks.lastTestOk
              : undefined,
        lastTestMessage: found?.lastTestMessage || ks?.lastTestMessage || undefined,
        createdAt: found?.createdAt || '',
        updatedAt: found?.updatedAt || ks?.updatedAt || '',
      };

      return {
        spec,
        rotationKey: getRotationKeyForEngine(spec.key),
        cooldownRemainingMs,
        brain,
      };
    });
  }, [brains, aiKeyStatuses, engineCooldowns]);

  const isGlobalOffMode = useMemo(() => {
    const serverOff = brains.some((b) => b.isOff && b.isActive);
    return (
      serverOff ||
      draft.aiBotEnabled === false ||
      draft.aiBotActiveBrainId === 'brain-off'
    );
  }, [brains, draft.aiBotEnabled, draft.aiBotActiveBrainId]);

  const preferredActiveKey = useMemo(() => {
    const serverActive = brains.find((b) => b.isActive);
    if (serverActive) {
      return getEngineMeta(serverActive.provider || serverActive.id).key;
    }
    if (draft.aiBotActiveBrainId) {
      return getEngineMeta(draft.aiBotActiveBrainId).key;
    }
    return null;
  }, [brains, draft.aiBotActiveBrainId]);

  const effectiveActiveKey = useMemo(
    () =>
      resolveEffectiveActiveEngineKey({
        engines: baseEightEngines.map((item) => ({
          registryKey: item.spec.key,
          brainId: item.brain.id,
          isConnected: item.brain.isConnected,
          isOff: item.brain.isOff,
          cooldownRemainingMs: item.cooldownRemainingMs,
          quotaExhausted: item.brain.quotaExhausted,
        })),
        engineEnabled,
        isGlobalOffMode,
        preferredActiveKey,
      }),
    [baseEightEngines, engineEnabled, isGlobalOffMode, preferredActiveKey]
  );

  const allEightEngines: AiBrainConfig[] = useMemo(
    () =>
      [...baseEightEngines]
        .sort((a, b) => {
          const ia = DISPLAY_ENGINE_ORDER.indexOf(a.spec.key);
          const ib = DISPLAY_ENGINE_ORDER.indexOf(b.spec.key);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        })
        .map((item) => ({
          ...item.brain,
          isActive: effectiveActiveKey === item.spec.key,
        })),
    [baseEightEngines, effectiveActiveKey]
  );

  const primaryRotationEngines = useMemo(
    () => allEightEngines.slice(0, 3),
    [allEightEngines]
  );
  const secondaryEngines = useMemo(
    () => allEightEngines.slice(3),
    [allEightEngines]
  );

  const activeEngine = useMemo(
    () =>
      allEightEngines.find((e) => e.isActive) ||
      allEightEngines.find((e) => e.id === draft.aiBotActiveBrainId) ||
      null,
    [allEightEngines, draft.aiBotActiveBrainId]
  );

  // Accordion state: collapsed by default EXCEPT the active engine (one open at a time)
  const userToggledAccordionRef = useRef(false);
  const [openAccordion, setOpenAccordion] = useState<string | null>(() =>
    activeEngine && !activeEngine.isOff ? `engine:${activeEngine.id}` : null
  );

  useEffect(() => {
    if (userToggledAccordionRef.current) return;
    if (activeEngine && !activeEngine.isOff) {
      setOpenAccordion(`engine:${activeEngine.id}`);
    } else if (isGlobalOffMode) {
      setOpenAccordion('engine:brain-off');
    }
  }, [activeEngine?.id, activeEngine?.isOff, isGlobalOffMode]);

  const openEngineId = openAccordion?.startsWith('engine:')
    ? openAccordion.slice('engine:'.length)
    : null;
  const selectedEngine = openEngineId
    ? allEightEngines.find((e) => e.id === openEngineId) || null
    : null;
  const selectedSpec = selectedEngine
    ? getEngineMeta(selectedEngine.provider || selectedEngine.id)
    : null;

  const selectedProfile: ChatBotProfileConfig | null = useMemo(() => {
    if (!selectedEngine || !selectedSpec) return null;
    const existing = draft.aiBotProfiles[selectedEngine.id];
    const isSelectedActive = selectedEngine.id === activeEngine?.id;
    const rawPersona =
      existing?.personaPrompt ?? (isSelectedActive ? draft.aiBotPrompt : '');
    const rawTemplates = {
      ...DEFAULT_ENGINE_TEMPLATE_TABS,
      ...(existing?.templateTabs || {}),
    };
    return {
      brainId: selectedEngine.id,
      model:
        modelDrafts[selectedEngine.id] ??
        existing?.model ??
        selectedEngine.model ??
        selectedSpec.defaultModel,
      botNameOverride:
        existing?.botNameOverride ?? (isSelectedActive ? draft.aiBotName : ''),
      greeting:
        existing?.greeting ??
        (isSelectedActive
          ? draft.aiBotWelcomeMessage
          : 'আসসালামু আলাইকুম! কীভাবে সাহায্য করতে পারি?'),
      personaPrompt: dedupeRepeatedBlocks(rawPersona),
      allowOrdering:
        typeof existing?.allowOrdering === 'boolean'
          ? existing.allowOrdering
          : draft.aiBotAllowOrdering,
      showExactStock:
        typeof existing?.showExactStock === 'boolean'
          ? existing.showExactStock
          : draft.aiBotShowExactStock,
      language: existing?.language || 'bn',
      templateTabs: {
        greeting: dedupeRepeatedBlocks(rawTemplates.greeting),
        delivery: dedupeRepeatedBlocks(rawTemplates.delivery),
        payment: dedupeRepeatedBlocks(rawTemplates.payment),
        orderFlow: dedupeRepeatedBlocks(rawTemplates.orderFlow),
      },
      customised: existing?.customised,
      updatedAt: existing?.updatedAt,
    };
  }, [
    selectedEngine,
    selectedSpec,
    draft.aiBotProfiles,
    draft.aiBotName,
    draft.aiBotWelcomeMessage,
    draft.aiBotPrompt,
    draft.aiBotAllowOrdering,
    draft.aiBotShowExactStock,
    activeEngine?.id,
    modelDrafts,
  ]);

  const updateSelectedProfile = (patch: Partial<ChatBotProfileConfig>) => {
    if (!selectedEngine || !selectedProfile) return;
    const isEditingActive = selectedEngine.id === activeEngine?.id;
    setJustSaved(false);
    setSaveError(null);
    onChangeDraft((prev) => {
      const mergedProfile: ChatBotProfileConfig = {
        ...selectedProfile,
        ...patch,
        brainId: selectedEngine.id,
        updatedAt: new Date().toISOString(),
      };
      return {
        ...prev,
        ...(isEditingActive && patch.botNameOverride !== undefined
          ? { aiBotName: patch.botNameOverride }
          : {}),
        ...(isEditingActive && patch.greeting !== undefined
          ? { aiBotWelcomeMessage: patch.greeting }
          : {}),
        ...(isEditingActive && patch.personaPrompt !== undefined
          ? { aiBotPrompt: patch.personaPrompt }
          : {}),
        ...(isEditingActive && patch.allowOrdering !== undefined
          ? { aiBotAllowOrdering: patch.allowOrdering }
          : {}),
        ...(isEditingActive && patch.showExactStock !== undefined
          ? { aiBotShowExactStock: patch.showExactStock }
          : {}),
        aiBotProfiles: {
          ...prev.aiBotProfiles,
          [selectedEngine.id]: mergedProfile,
        },
      };
    });
  };

  const hasPendingKeyOrEndpointDraft = useMemo(() => {
    const anyKey = Object.values(keyInputs).some((v) => v.trim().length > 0);
    const anyEndpoint = Object.entries(endpointDrafts).some(([brainId, url]) => {
      const found = allEightEngines.find((e) => e.id === brainId);
      return found && url.trim() !== String(found.baseUrl || '').trim();
    });
    const anyModel = Object.entries(modelDrafts).some(([brainId, modelVal]) => {
      const found = allEightEngines.find((e) => e.id === brainId);
      const savedModel = draft.aiBotProfiles[brainId]?.model || found?.model || '';
      return Boolean(found && modelVal.trim() !== String(savedModel).trim());
    });
    return anyKey || anyEndpoint || anyModel;
  }, [keyInputs, endpointDrafts, modelDrafts, allEightEngines, draft.aiBotProfiles]);

  const isDirty = hasUnsavedChanges || hasPendingKeyOrEndpointDraft;
  const isSaving = saving || savingUnified;

  const toggleAccordion = (key: string) => {
    userToggledAccordionRef.current = true;
    setActivateError(null);
    setOpenAccordion((prev) => {
      const next = prev === key ? null : key;
      if (next && typeof window !== 'undefined' && window.innerWidth < 768) {
        window.setTimeout(() => {
          sectionRefs.current[next]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 140);
      }
      return next;
    });
  };

  const handleCancelAll = () => {
    setKeyInputs({});
    setShowKeys({});
    setEndpointDrafts({});
    setModelDrafts({});
    setSaveError(null);
    setActivateError(null);
    setJustSaved(false);
    if (onCancelChanges) {
      onCancelChanges();
    }
  };

  const handleUnifiedSave = async () => {
    if (!isDirty || isSaving) return;
    setSavingUnified(true);
    setSaveError(null);
    setJustSaved(false);
    if (savedTimerRef.current) {
      window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = null;
    }

    try {
      let updatedAnyProviderKey = false;
      const dirtyEngineIds = new Set<string>([
        ...Object.keys(keyInputs).filter((id) => keyInputs[id]?.trim()),
        ...Object.keys(endpointDrafts),
      ]);

      for (const brainId of dirtyEngineIds) {
        const engine = allEightEngines.find((e) => e.id === brainId);
        if (!engine) continue;
        const spec = getEngineMeta(engine.provider || engine.id);
        if (spec.isOff || spec.isWidget) continue;

        const rawKey = (keyInputs[brainId] || '').trim();
        const rawUrl = endpointDrafts[brainId];
        const urlChanged =
          rawUrl !== undefined && rawUrl.trim() !== String(engine.baseUrl || '').trim();
        if (!rawKey && !urlChanged) continue;

        const chosenModel =
          (modelDrafts[brainId] ||
            draft.aiBotProfiles[brainId]?.model ||
            engine.model ||
            spec.defaultModel).trim();

        const keyRes = await saveAiAssistantProviderKey({
          provider: spec.frontendKey,
          model: chosenModel,
          apiKey: rawKey || undefined,
          customApiEndpoint:
            spec.key === 'custom'
              ? (rawUrl ?? engine.baseUrl ?? '').trim() || undefined
              : undefined,
        });
        if (!keyRes.ok) {
          throw new Error(keyRes.error || 'API কী সংরক্ষণ ব্যর্থ হয়েছে।');
        }
        updatedAnyProviderKey = true;
      }

      const saveResult = await onSaveAll();
      if (saveResult === false) {
        setSaveError('সংরক্ষণ ব্যর্থ হয়েছে।');
        return;
      }

      if (updatedAnyProviderKey && onRefreshOverview) {
        await onRefreshOverview().catch(() => {});
      }

      setKeyInputs({});
      setShowKeys({});
      setEndpointDrafts({});
      setModelDrafts({});
      setJustSaved(true);
      savedTimerRef.current = window.setTimeout(() => {
        setJustSaved(false);
      }, 2200);
    } catch (err: any) {
      setSaveError(err?.message || 'সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingUnified(false);
    }
  };

  const handleActivate = async (engine: AiBrainConfig) => {
    const spec = getEngineMeta(engine.provider || engine.id);
    setActivateError(null);
    const chosenModel =
      (modelDrafts[engine.id] ||
        draft.aiBotProfiles[engine.id]?.model ||
        engine.model ||
        spec.defaultModel).trim();

    if (spec.requiresKey && !engine.hasKey) {
      setActivateError('আগে API কী দিয়ে সংরক্ষণ করুন।');
      return;
    }
    if (spec.isWidget && !engine.isConnected) {
      setActivateError('আগে ইন্টিগ্রেশন থেকে XADIK AI সংযুক্ত করুন।');
      return;
    }
    if (onActivateEngine) {
      const res = await onActivateEngine(spec.key, chosenModel);
      if (res && !res.ok && res.message) {
        setActivateError(res.message);
      }
    }
  };

  const handleToggleRotation = async (
    targetKey: AiRotationEngineKey,
    nextEnabled: boolean
  ) => {
    if (!onToggleEngineEnabled) return;
    const res = await onToggleEngineEnabled(targetKey, nextEnabled);
    if (!res.ok) {
      flashToggleNotice('err', res.error || 'ইঞ্জিন পরিবর্তন করা যায়নি');
    } else {
      flashToggleNotice(
        'ok',
        `${ROTATION_ENGINE_META[targetKey].displayName} ${nextEnabled ? 'চালু করা হয়েছে' : 'বন্ধ করা হয়েছে'}`
      );
    }
  };

  const handleConfirmDisconnect = async () => {
    if (!confirmDisconnectEngine || !onDeleteEngineConnection) return;
    setDisconnectingConnection(true);
    try {
      const spec = getEngineMeta(confirmDisconnectEngine.provider || confirmDisconnectEngine.id);
      const res = await onDeleteEngineConnection(spec.key);
      if (!res.ok) {
        setSaveError(res.error || 'সংযোগ মুছে ফেলা যায়নি');
      } else {
        setKeyInputs((prev) => {
          const next = { ...prev };
          delete next[confirmDisconnectEngine.id];
          return next;
        });
        flashToggleNotice('ok', res.message || 'সংযোগ মুছে ফেলা হয়েছে');
      }
      setConfirmDisconnectEngine(null);
    } finally {
      setDisconnectingConnection(false);
    }
  };

  // Three rotation engine summaries for the unified Status & Rotation sidebar
  const rotationSummaries = useMemo(
    () =>
      ROTATION_ENGINE_ORDER.map((rotKey) => {
        const meta = ROTATION_ENGINE_META[rotKey];
        const row = baseEightEngines.find((item) => item.spec.key === meta.registryKey);
        const isConnected = Boolean(row?.brain.isConnected);
        const isEnabled = engineEnabled[rotKey];
        const cooldownRemainingMs = row?.cooldownRemainingMs ?? 0;
        const isActiveNow = effectiveActiveKey === meta.registryKey;
        return {
          rotKey,
          meta,
          isConnected,
          isEnabled,
          cooldownRemainingMs,
          isActiveNow,
          brain: row?.brain,
        };
      }),
    [baseEightEngines, engineEnabled, effectiveActiveKey]
  );

  const hasRealBrainData = brains.length > 0 || Object.keys(aiKeyStatuses).length > 0;
  const isHydratingInitial = loadingOverview && !hasRealBrainData;
  const customStoreBotName =
    draft.aiBotName?.trim() ||
    readXadikHandshakeSnapshot()?.botName ||
    '';

  const activeSpec = effectiveActiveKey ? getEngineMeta(effectiveActiveKey) : null;
  const activeDisplayName = activeSpec
    ? ENGINE_ROW_NAME[activeSpec.key] || activeSpec.shortLabel
    : null;
  const isActiveOff = effectiveActiveKey === 'off' || isGlobalOffMode;

  const liveProductsCount = useMemo(
    () => (products || []).filter((p) => p && (p as any).status !== 'draft').length,
    [products]
  );
  const insideFee = Number(siteSettings.deliveryCharges?.insideDhaka ?? 60);
  const outsideFee = Number(siteSettings.deliveryCharges?.outsideDhaka ?? 120);
  const freeThreshold = siteSettings.deliverySettings?.isFreeDeliveryEnabled
    ? Number(siteSettings.deliverySettings?.freeDeliveryThreshold || 0)
    : 0;

  const totalBotTestItems =
    testDataCounts.conversations + testDataCounts.memories + testDataCounts.unanswered;

  const handoverCfg = useMemo(
    () => normalizeAutoHandoverConfig(draft.aiBotAutoHandover),
    [draft.aiBotAutoHandover]
  );

  // Clean SaaS tokens — KenaX teal + warm orange sparingly, zero beige/mint wash
  const mainSurfaceCls =
    'rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden';
  const secondarySurfaceCls =
    'rounded-xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden';
  const fieldLabelCls =
    'block text-[13px] font-medium text-slate-700 dark:text-slate-200 leading-[1.45] mb-1.5';
  const inputCls =
    'w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[14px] text-slate-900 dark:text-slate-100 leading-[1.5] placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-slate-100 disabled:text-slate-600 dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400 disabled:cursor-default';
  const textareaCls =
    'w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[14px] text-slate-900 dark:text-slate-100 leading-[1.6] placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 resize-y';

  const currentTabText =
    selectedProfile?.templateTabs?.[activeInstructionTab] ??
    DEFAULT_ENGINE_TEMPLATE_TABS[activeInstructionTab];

  const xadikDisplayBotName =
    readXadikHandshakeSnapshot()?.botName ||
    selectedProfile?.botNameOverride ||
    draft.aiBotName ||
    'KenaX AI Bot';

  const showSaveBar = isDirty || isSaving || justSaved;

  const renderExpandedEngineDetail = (engine: AiBrainConfig) => {
    if (!selectedEngine || selectedEngine.id !== engine.id || !selectedSpec || !selectedProfile) {
      return null;
    }

    const isAdvancedOpen = Boolean(advancedOpenMap[engine.id]);
    const welcomeLength = (selectedProfile.greeting ?? '').length;
    const instructionLength = currentTabText.length;
    const extraInstructionLength = (selectedProfile.personaPrompt ?? '').length;

    return (
      <div
        data-testid="chatbot-engine-detail-card"
        className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-[#0B1120]/70 p-4 sm:p-6 space-y-6"
      >
        {activateError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/35 px-4 py-3 text-[13.5px] font-medium text-rose-700 dark:text-rose-300 flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{activateError}</span>
          </div>
        )}

        {selectedSpec.isOff ? (
          <div className="space-y-4">
            <p className="text-[14px] text-slate-700 dark:text-slate-300 leading-[1.55]">
              এই মোড সক্রিয় থাকলে ওয়েবসাইট চ্যাট বাবল ও স্বয়ংক্রিয় AI উত্তর সম্পূর্ণ বন্ধ থাকবে।
            </p>
            <div>
              <label htmlFor="engine-model-input" className={fieldLabelCls}>
                অবস্থা কোড
              </label>
              <input
                id="engine-model-input"
                type="text"
                disabled
                value="bubble_hidden"
                className={`${inputCls} font-mono sm:max-w-xs`}
              />
            </div>

            {!selectedEngine.isActive && (
              <div className="pt-1">
                <button
                  type="button"
                  disabled={activatingEngineId === selectedEngine.id}
                  onClick={() => void handleActivate(selectedEngine)}
                  className="min-h-[44px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {activatingEngineId === selectedEngine.id && (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  )}
                  <span>এই ইঞ্জিন সক্রিয় করুন</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* (a) মডেল ও পরিচয় */}
            <div className="space-y-3.5">
              <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white leading-[1.4]">
                মডেল ও পরিচয়
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* মডেল */}
                <div>
                  <label htmlFor="engine-model-input" className={fieldLabelCls}>
                    মডেল
                  </label>
                  <input
                    id="engine-model-input"
                    type="text"
                    data-testid="engine-model-input"
                    value={
                      modelDrafts[selectedEngine.id] ??
                      selectedProfile.model ??
                      selectedEngine.model ??
                      selectedSpec.defaultModel
                    }
                    onChange={(e) => {
                      const nextModel = e.target.value;
                      setModelDrafts((prev) => ({
                        ...prev,
                        [selectedEngine.id]: nextModel,
                      }));
                      updateSelectedProfile({ model: nextModel });
                    }}
                    className={`${inputCls} font-mono`}
                  />
                  {(selectedSpec.key === 'kenax' || selectedSpec.key === 'gemini') &&
                    selectedSpec.models.length > 0 && (
                      <div
                        className="flex flex-wrap items-center gap-1.5 mt-2.5"
                        data-testid="chatbot-engine-model-chips"
                      >
                        {selectedSpec.models.map((chip) => {
                          const activeModel =
                            modelDrafts[selectedEngine.id] ??
                            selectedProfile.model ??
                            selectedEngine.model ??
                            selectedSpec.defaultModel;
                          const isSelected = activeModel === chip;
                          return (
                            <button
                              key={chip}
                              type="button"
                              data-testid={`chatbot-model-chip-${chip}`}
                              onClick={() => {
                                setModelDrafts((prev) => ({
                                  ...prev,
                                  [selectedEngine.id]: chip,
                                }));
                                updateSelectedProfile({ model: chip });
                              }}
                              className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[12px] font-mono border transition-colors cursor-pointer max-w-full break-all sm:whitespace-nowrap shrink-0 ${
                                isSelected
                                  ? 'bg-[#0F766E] border-[#0F766E] text-white font-medium'
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0F766E]/60'
                              }`}
                            >
                              {chip}
                            </button>
                          );
                        })}
                      </div>
                    )}
                </div>

                {/* API কী (masked) */}
                {!selectedSpec.isWidget && (
                  <div>
                    <label htmlFor="engine-api-key-input" className={fieldLabelCls}>
                      API কী
                    </label>
                    <div className="relative">
                      <input
                        id="engine-api-key-input"
                        type={showKeys[selectedEngine.id] ? 'text' : 'password'}
                        autoComplete="new-password"
                        data-testid="engine-api-key-input"
                        value={keyInputs[selectedEngine.id] || ''}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setKeyInputs((prev) => ({
                            ...prev,
                            [selectedEngine.id]: nextVal,
                          }));
                          setJustSaved(false);
                          setSaveError(null);
                        }}
                        placeholder={
                          selectedEngine.hasKey
                            ? `সংরক্ষিত ${selectedEngine.maskedKey || '••••'}`
                            : 'API কী দিন'
                        }
                        className={`${inputCls} pr-11`}
                      />
                      <button
                        type="button"
                        aria-label={
                          showKeys[selectedEngine.id] ? 'API কী লুকান' : 'API কী দেখুন'
                        }
                        onClick={() =>
                          setShowKeys((prev) => ({
                            ...prev,
                            [selectedEngine.id]: !prev[selectedEngine.id],
                          }))
                        }
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        {showKeys[selectedEngine.id] ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {/* বটের নাম */}
                <div className={!selectedSpec.isWidget ? 'sm:col-span-2' : ''}>
                  <label htmlFor="engine-bot-name-input" className={fieldLabelCls}>
                    বটের নাম
                  </label>
                  {selectedSpec.isWidget ? (
                    <div className="space-y-1.5">
                      <input
                        id="engine-bot-name-input"
                        type="text"
                        disabled
                        data-testid="engine-bot-name-input"
                        value={xadikDisplayBotName}
                        placeholder="বটের নাম"
                        className={inputCls}
                      />
                      <p className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-slate-600 dark:text-slate-400">
                        <Lock className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
                        <span>XADIK থেকে বদলান</span>
                      </p>
                    </div>
                  ) : (
                    <input
                      id="engine-bot-name-input"
                      type="text"
                      data-testid="engine-bot-name-input"
                      value={
                        selectedProfile.botNameOverride ||
                        (selectedEngine.id === activeEngine?.id ? draft.aiBotName : '')
                      }
                      onChange={(e) =>
                        updateSelectedProfile({
                          botNameOverride: e.target.value,
                        })
                      }
                      placeholder="বটের নাম"
                      className={inputCls}
                    />
                  )}
                </div>

                {/* Custom Endpoint (Muse AI only) */}
                {selectedSpec.key === 'custom' && (
                  <div className="sm:col-span-2">
                    <label htmlFor="engine-custom-endpoint-input" className={fieldLabelCls}>
                      কাস্টম Endpoint
                    </label>
                    <input
                      id="engine-custom-endpoint-input"
                      type="url"
                      value={
                        endpointDrafts[selectedEngine.id] ?? selectedEngine.baseUrl ?? ''
                      }
                      onChange={(e) => {
                        const nextUrl = e.target.value;
                        setEndpointDrafts((prev) => ({
                          ...prev,
                          [selectedEngine.id]: nextUrl,
                        }));
                        setJustSaved(false);
                        setSaveError(null);
                      }}
                      placeholder="https://api.example.com/v1"
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* (b) ভাষা — full-width segmented grid */}
            <div className="pt-5 border-t border-slate-200/90 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white leading-[1.4]">
                  ভাষা
                </h3>
                <span className="text-[13px] text-slate-600 dark:text-slate-400">
                  উত্তরের ভাষা নির্ধারণ
                </span>
              </div>
              <div
                role="radiogroup"
                aria-label="ভাষা"
                className="grid grid-cols-3 w-full rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-[#0B1120] p-1 gap-1"
              >
                {(
                  [
                    { id: 'bn', label: 'বাংলা' },
                    { id: 'en', label: 'ইংরেজি' },
                    { id: 'both', label: 'উভয়' },
                  ] as const
                ).map((opt) => {
                  const active = (selectedProfile.language || 'bn') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updateSelectedProfile({ language: opt.id })}
                      className={`min-h-[40px] rounded-lg text-[13.5px] font-medium cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#0F766E] text-white font-semibold shadow-2xs'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* (c) আচরণ */}
            <div className="pt-5 border-t border-slate-200/90 dark:border-slate-800 space-y-2">
              <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white leading-[1.4]">
                আচরণ
              </h3>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-4 divide-y divide-slate-200/80 dark:divide-slate-800">
                <CleanSwitch
                  id="engine-toggle-pending"
                  label="চ্যাটে পেন্ডিং অর্ডার নেবে"
                  description="ক্রেতা নিশ্চিত করলে সরাসরি পেন্ডিং অর্ডার তৈরি হবে; বন্ধ থাকলে শুধু উত্তর দেবে"
                  checked={selectedProfile.allowOrdering}
                  onChange={(allowOrdering) => updateSelectedProfile({ allowOrdering })}
                />
                <CleanSwitch
                  id="engine-toggle-exact-stock"
                  label="সঠিক স্টক সংখ্যা দেখাবে"
                  description="চালু থাকলে পণ্যের সঠিক পরিমাণ জানাবে; বন্ধ থাকলে শুধু ইন স্টক বা স্টক শেষ বলবে"
                  checked={Boolean(selectedProfile.showExactStock)}
                  onChange={(showExactStock) => updateSelectedProfile({ showExactStock })}
                />
              </div>
            </div>

            {/* (d) স্বাগত মেসেজ */}
            <div className="pt-5 border-t border-slate-200/90 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="engine-welcome-input"
                  className="text-[15px] font-semibold text-slate-900 dark:text-white leading-[1.4]"
                >
                  স্বাগত মেসেজ
                </label>
                <span className="text-[12.5px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  {toBnDigits(welcomeLength)} অক্ষর
                </span>
              </div>
              <textarea
                id="engine-welcome-input"
                rows={3}
                value={selectedProfile.greeting ?? ''}
                onChange={(e) => updateSelectedProfile({ greeting: e.target.value })}
                className={textareaCls}
              />
            </div>

            {/* (e) & (f) অ্যাডভান্সড — collapsed by default */}
            <div className="pt-5 border-t border-slate-200/90 dark:border-slate-800">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
                <button
                  type="button"
                  aria-expanded={isAdvancedOpen}
                  data-testid={`engine-advanced-toggle-${specKeySafe(selectedSpec.key)}`}
                  onClick={() =>
                    setAdvancedOpenMap((prev) => ({
                      ...prev,
                      [engine.id]: !prev[engine.id],
                    }))
                  }
                  className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]/40"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <SlidersHorizontal className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                    <div className="min-w-0">
                      <span className="block text-[15px] font-semibold text-slate-900 dark:text-white leading-[1.35]">
                        অ্যাডভান্সড
                      </span>
                      <span className="block text-[12.5px] text-slate-600 dark:text-slate-400 truncate">
                        নির্দেশনা (৪টি ট্যাব) ও অতিরিক্ত নির্দেশনা
                      </span>
                    </div>
                  </div>
                  <ChevronDown
                    aria-hidden="true"
                    className={`w-4 h-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
                      isAdvancedOpen
                        ? 'rotate-180 text-[#0F766E] dark:text-teal-400'
                        : 'text-slate-400'
                    }`}
                  />
                </button>

                <CollapsiblePanel
                  open={isAdvancedOpen}
                  panelId={`chatbot-engine-advanced-${engine.id}`}
                >
                  <div className="border-t border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-6 bg-slate-50/40 dark:bg-[#0B1120]/40">
                    {/* (e) নির্দেশনা (4 tabs + প্রিভিউ/ডিফল্ট রিসেট + অক্ষর গণনা) */}
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="engine-instruction-textarea"
                          className="text-[14px] font-semibold text-slate-900 dark:text-white leading-[1.4]"
                        >
                          নির্দেশনা
                        </label>
                        <div className="flex items-center gap-3 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewTemplateOpen((v) => !v)}
                            className="min-h-[34px] px-2.5 rounded-lg text-[13px] font-medium text-[#0F766E] dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer whitespace-nowrap transition-colors"
                          >
                            {previewTemplateOpen ? 'প্রিভিউ লুকান' : 'প্রিভিউ'}
                          </button>
                          <button
                            type="button"
                            data-testid="template-reset-btn"
                            onClick={() => setConfirmResetTabOpen(true)}
                            className="min-h-[34px] px-2.5 rounded-lg text-[13px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap transition-colors"
                          >
                            ডিফল্ট রিসেট
                          </button>
                        </div>
                      </div>

                      <div
                        role="tablist"
                        aria-label="নির্দেশনা ট্যাব"
                        className="grid grid-cols-2 sm:grid-cols-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] p-1 gap-1"
                      >
                        {INSTRUCTION_TABS.map((tab) => {
                          const active = activeInstructionTab === tab.key;
                          return (
                            <button
                              key={tab.key}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              onClick={() => setActiveInstructionTab(tab.key)}
                              className={`min-h-[40px] px-2 rounded-lg text-[13px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                                active
                                  ? 'bg-[#0F766E] text-white font-semibold shadow-2xs'
                                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {tab.label}
                            </button>
                          );
                        })}
                      </div>

                      <textarea
                        id="engine-instruction-textarea"
                        rows={4}
                        value={currentTabText}
                        onChange={(e) =>
                          updateSelectedProfile({
                            templateTabs: {
                              ...(selectedProfile.templateTabs ||
                                DEFAULT_ENGINE_TEMPLATE_TABS),
                              [activeInstructionTab]: e.target.value,
                            },
                            customised: true,
                          })
                        }
                        className={textareaCls}
                      />

                      <div className="flex items-center justify-between gap-2 text-[12.5px] text-slate-600 dark:text-slate-400">
                        <span>সক্রিয় ট্যাব: {INSTRUCTION_TABS.find((t) => t.key === activeInstructionTab)?.label}</span>
                        <span className="tabular-nums font-medium">
                          {toBnDigits(instructionLength)} অক্ষর
                        </span>
                      </div>

                      {previewTemplateOpen && (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] p-3.5 text-[14px] leading-[1.6] text-slate-800 dark:text-slate-200 whitespace-pre-line">
                          {currentTabText
                            .replace(
                              /\{botName\}/g,
                              selectedSpec.isWidget
                                ? xadikDisplayBotName
                                : selectedProfile.botNameOverride ||
                                    draft.aiBotName ||
                                    'KenaX AI'
                            )
                            .replace(
                              /\{shopName\}/g,
                              siteSettings.siteName || 'KenaX BD'
                            )
                            .trim() || 'কোনো লেখা নেই'}
                        </div>
                      )}
                    </div>

                    {/* (f) অতিরিক্ত নির্দেশনা inside same Advanced group */}
                    <div className="pt-5 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="engine-persona-textarea"
                          className="text-[14px] font-semibold text-slate-900 dark:text-white leading-[1.4]"
                        >
                          অতিরিক্ত নির্দেশনা
                        </label>
                        <span className="text-[12.5px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                          {toBnDigits(extraInstructionLength)} অক্ষর
                        </span>
                      </div>
                      <textarea
                        id="engine-persona-textarea"
                        rows={4}
                        value={selectedProfile.personaPrompt ?? ''}
                        onChange={(e) =>
                          updateSelectedProfile({
                            personaPrompt: e.target.value,
                            customised: true,
                          })
                        }
                        className={textareaCls}
                      />
                    </div>
                  </div>
                </CollapsiblePanel>
              </div>
            </div>

            {/* XADIK external links if widget */}
            {selectedSpec.isWidget && (
              <div className="pt-4 border-t border-slate-200/90 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-2 text-[13.5px] font-medium text-slate-800 dark:text-slate-100">
                  <span
                    aria-hidden="true"
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      selectedEngine.isConnected ? 'bg-emerald-600' : 'bg-[#EA580C]'
                    }`}
                  />
                  <span>
                    {selectedEngine.isConnected
                      ? selectedEngine.botOnline
                        ? 'সংযুক্ত · অনলাইন'
                        : 'সংযুক্ত'
                      : 'সংযুক্ত নয়'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <a
                    href="https://xadik-ai.web.app"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[13px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <span>XADIK ড্যাশবোর্ড</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  {onNavigateToIntegration && (
                    <button
                      type="button"
                      onClick={onNavigateToIntegration}
                      className="text-[13px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
                    >
                      ইন্টিগ্রেশনে ম্যানেজ করুন
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Primary Save + Activate Action Row */}
            <div className="pt-4 border-t border-slate-200/90 dark:border-slate-800 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!isDirty || isSaving}
                data-testid="engine-inline-save-btn"
                onClick={() => void handleUnifiedSave()}
                className="min-h-[44px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 whitespace-nowrap transition-colors"
              >
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>সেভ করুন</span>
              </button>

              {!selectedEngine.isActive && (
                <button
                  type="button"
                  disabled={activatingEngineId === selectedEngine.id}
                  data-testid="engine-activate-btn"
                  onClick={() => void handleActivate(selectedEngine)}
                  className="min-h-[44px] px-5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
                >
                  {activatingEngineId === selectedEngine.id && (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  )}
                  <span>এই ইঞ্জিন সক্রিয় করুন</span>
                </button>
              )}
            </div>

            {/* Separated Danger Zone at panel bottom — never beside Save */}
            {(selectedEngine.isConnected || selectedEngine.hasKey) &&
              onDeleteEngineConnection && (
                <div className="mt-2 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/55 dark:bg-rose-950/25 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-rose-800 dark:text-rose-300">
                      সংযোগ বিচ্ছিন্ন করুন
                    </p>
                    <p className="text-[12.5px] text-rose-700/85 dark:text-rose-400/90 mt-0.5">
                      সংরক্ষিত কী ও এই ইঞ্জিনের সংযোগ মুছে যাবে
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid={`engine-disconnect-btn-${selectedSpec.key}`}
                    onClick={() => setConfirmDisconnectEngine(selectedEngine)}
                    className="min-h-[44px] px-4 rounded-xl border border-rose-300 dark:border-rose-700 bg-white dark:bg-[#111827] hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>সংযোগ মুছুন</span>
                  </button>
                </div>
              )}
          </>
        )}
      </div>
    );
  };

  return (
    <div
      className={`kx-ai-setup-font w-full min-w-0 transition-colors ${
        showSaveBar ? 'pb-24 sm:pb-8' : 'pb-4'
      }`}
    >
      {/* Inline Alerts (toggle guard / save error / toggle confirmation) */}
      {(toggleNotice || saveError) && (
        <div className="space-y-3 mb-5">
          {toggleNotice && (
            <div
              role={toggleNotice.type === 'err' ? 'alert' : 'status'}
              data-testid="chatbot-toggle-notice"
              className={`rounded-xl border px-4 py-3 text-[13.5px] font-medium flex items-center gap-2.5 ${
                toggleNotice.type === 'err'
                  ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {toggleNotice.type === 'err' ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <Check className="w-4 h-4 shrink-0" />
              )}
              <span className="break-words">{toggleNotice.text}</span>
            </div>
          )}

          {saveError && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800 px-4 py-3 text-[13.5px] font-medium text-rose-800 dark:text-rose-300 flex items-center gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="break-words">{saveError}</span>
            </div>
          )}
        </div>
      )}

      {/* Two-Column Desktop Layout (>=1100px: Main 62% left, Sticky Summary 38% right); Mobile (<1100px): Summary first compact */}
      <div className="grid grid-cols-1 min-[1100px]:grid-cols-[minmax(0,1.62fr)_minmax(340px,1fr)] gap-5 xl:gap-6 items-start">
        {/* RIGHT STICKY SUMMARY COLUMN (~38% on desktop >=1100px, FIRST on mobile) */}
        <aside
          aria-label="বট স্ট্যাটাস ও রোটেশন সারসংক্ষেপ"
          className="order-1 min-[1100px]:order-2 min-[1100px]:sticky min-[1100px]:top-4 min-w-0"
        >
          <div
            data-testid="chatbot-settings-status-header"
            className={mainSurfaceCls}
          >
            {/* ONE Status Header: Bot avatar/logo, "KenaX AI Bot", সক্রিয় engine chip */}
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#0F766E] to-[#115E59] text-white flex items-center justify-center shadow-xs shrink-0">
                  <Bot className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-[17px] font-semibold text-slate-900 dark:text-white tracking-tight truncate">
                    KenaX AI Bot
                  </h2>
                  {customStoreBotName &&
                    customStoreBotName !== 'KenaX AI Bot' &&
                    customStoreBotName !== 'KenaX AI Assistant' && (
                      <p className="text-[12.5px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                        {customStoreBotName}
                      </p>
                    )}
                </div>
              </div>

              <span
                data-testid="chatbot-header-active-engine"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12.5px] font-semibold border whitespace-nowrap shrink-0 ${
                  isHydratingInitial
                    ? 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                    : isActiveOff
                      ? 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                      : activeDisplayName
                        ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800'
                        : 'bg-orange-50 text-[#C2410C] border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isHydratingInitial
                      ? 'bg-slate-400'
                      : isActiveOff
                        ? 'bg-slate-400'
                        : activeDisplayName
                          ? 'bg-emerald-600'
                          : 'bg-[#EA580C]'
                  }`}
                />
                <span>
                  {isHydratingInitial
                    ? 'লোড হচ্ছে...'
                    : isActiveOff
                      ? 'বন্ধ মোড'
                      : activeDisplayName
                        ? `সক্রিয় · ${activeDisplayName}`
                        : 'প্রস্তুত নয়'}
                </span>
              </span>
            </div>

            {/* ONE Quota Rotation Line (lives ONLY here — duplicate card removed) */}
            <div
              data-testid="chatbot-quota-rotation-strip"
              className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[14.5px] font-semibold text-slate-900 dark:text-white">
                  কোটা রোটেশন
                </h3>
                {isActiveOff && (
                  <span className="text-[12.5px] font-medium text-slate-500 dark:text-slate-400">
                    বন্ধ মোডে আছে
                  </span>
                )}
              </div>

              <div
                data-testid="chatbot-header-three-status"
                className="flex flex-wrap items-center gap-x-2 gap-y-2 text-[13px]"
              >
                {rotationSummaries.map((item, idx) => {
                  const cooldownText = formatCooldownRemainingBn(item.cooldownRemainingMs);
                  const isCooldown = item.cooldownRemainingMs > 0;
                  const isOff = !item.isEnabled;

                  return (
                    <React.Fragment key={item.rotKey}>
                      {idx > 0 && (
                        <ArrowRight
                          aria-hidden="true"
                          className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0"
                        />
                      )}
                      <div
                        data-testid={`chatbot-rotation-chip-${item.rotKey}`}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors ${
                          isOff
                            ? 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                            : isCooldown
                              ? 'bg-orange-50/80 dark:bg-orange-950/35 border-orange-200 dark:border-orange-800/80 text-orange-900 dark:text-orange-200'
                              : item.isActiveNow
                                ? 'bg-slate-50 dark:bg-[#0B1120] border-[#0F766E]/40 text-slate-900 dark:text-white'
                                : 'bg-slate-50/70 dark:bg-[#0B1120] border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isHydratingInitial
                              ? 'bg-slate-300 dark:bg-slate-700'
                              : isOff
                                ? 'bg-slate-400'
                                : isCooldown
                                  ? 'bg-[#EA580C]'
                                  : item.isConnected
                                    ? 'bg-emerald-600'
                                    : 'bg-amber-500'
                          }`}
                        />
                        <span
                          className={`font-medium ${
                            isOff ? 'line-through decoration-slate-400/70' : ''
                          }`}
                        >
                          {item.meta.displayName}
                        </span>
                        <span
                          className={`text-[12px] font-medium tabular-nums ${
                            isHydratingInitial
                              ? 'text-slate-400'
                              : isOff
                                ? 'text-slate-500 dark:text-slate-400'
                                : isCooldown
                                  ? 'text-[#C2410C] dark:text-orange-300'
                                  : item.isConnected
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {isHydratingInitial
                            ? '—'
                            : isOff
                              ? 'বন্ধ'
                              : isCooldown
                                ? `কোটা শেষ${cooldownText ? ` · ${cooldownText}` : ''}`
                                : item.isConnected
                                  ? 'সংযুক্ত'
                                  : 'সংযুক্ত নয়'}
                        </span>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>

              <p className="text-[13px] text-slate-600 dark:text-slate-400 leading-[1.55]">
                {QUOTA_ROTATION_HELPER_BN}
              </p>
            </div>

            {/* Quick Actions: Primary + Secondary, exact same visual weight family */}
            {(onRunConnectionTest || onNavigateToIntegration) && (
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {onRunConnectionTest && (
                  <button
                    type="button"
                    disabled={testingConnection || isActiveOff}
                    onClick={() => void onRunConnectionTest()}
                    className="min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
                  >
                    {testingConnection && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>কানেকশন টেস্ট</span>
                  </button>
                )}
                {onNavigateToIntegration && (
                  <button
                    type="button"
                    onClick={onNavigateToIntegration}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-[13.5px] font-semibold inline-flex items-center justify-center cursor-pointer whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
                  >
                    ইন্টিগ্রেশন
                  </button>
                )}
              </div>
            )}

            {/* Channels Summary */}
            <div className="px-5 py-4 space-y-2.5">
              <h3 className="text-[14px] font-semibold text-slate-900 dark:text-white">
                চ্যানেল
              </h3>
              <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13.5px]">
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-600 dark:text-slate-400 font-medium">
                    স্টোরফ্রন্ট চ্যাট
                  </dt>
                  <dd className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-full ${
                        isActiveOff ? 'bg-slate-400' : 'bg-emerald-600'
                      }`}
                    />
                    <span>{isActiveOff ? 'বন্ধ' : 'চালু'}</span>
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-600 dark:text-slate-400 font-medium">
                    হোয়াটসঅ্যাপ
                  </dt>
                  <dd className="font-medium text-slate-900 dark:text-slate-100 tabular-nums truncate">
                    {storeChannels.whatsappNumber}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-600 dark:text-slate-400 font-medium">
                    হ্যান্ডওভার সময়
                  </dt>
                  <dd className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                    {handoverCfg.enabled
                      ? `${toBnDigits(handoverCfg.timeoutMinutes)} মিনিট`
                      : 'বন্ধ'}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-600 dark:text-slate-400 font-medium">
                    রাউটিং মোড
                  </dt>
                  <dd
                    data-testid="summary-routing-mode-value"
                    className="font-semibold text-[#0F766E] dark:text-teal-300 text-right"
                  >
                    {draft.aiChannelRouting?.mode === 'per_channel_single'
                      ? 'প্রতি চ্যানেলে ১টি'
                      : draft.aiChannelRouting?.mode === 'per_channel_pool'
                        ? 'প্রতি চ্যানেলে পুল'
                        : 'গ্লোবাল রোটেশন'}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </aside>

        {/* LEFT MAIN COLUMN (~62% on desktop >=1100px, SECOND on mobile) */}
        <div className="order-2 min-[1100px]:order-1 min-w-0 space-y-6">
          {/* 0. UNLIMITED ENGINES & PER-CHANNEL ROUTING STUDIO (Prompt 148) */}
          <EngineRoutingStudioSection
            brains={brains}
            aiKeyStatuses={aiKeyStatuses}
            engineCooldowns={engineCooldowns}
            engineEnabled={engineEnabled}
            customAiEngines={draft.customAiEngines || []}
            aiChannelRouting={draft.aiChannelRouting}
            onUpdateCustomEnginesAndRouting={(next) => {
              setJustSaved(false);
              setSaveError(null);
              onChangeDraft((prev) => ({
                ...prev,
                ...(next.customAiEngines !== undefined
                  ? { customAiEngines: next.customAiEngines }
                  : {}),
                ...(next.aiChannelRouting !== undefined
                  ? { aiChannelRouting: next.aiChannelRouting }
                  : {}),
              }));
            }}
            onToggleCoreEngine={onToggleEngineEnabled}
            togglingCoreKey={togglingEngineKey}
            onDeleteCoreEngineConnection={onDeleteEngineConnection}
            onFocusCoreEngine={(coreId) => {
              const targetBrainId =
                coreId === 'xadik_ai'
                  ? 'brain-xadik-ai'
                  : coreId === 'gemini'
                    ? 'brain-gemini'
                    : 'brain-kenax-default';
              userToggledAccordionRef.current = true;
              setOpenAccordion(`engine:${targetBrainId}`);
              window.setTimeout(() => {
                sectionRefs.current[`engine:${targetBrainId}`]?.scrollIntoView({
                  behavior: 'smooth',
                  block: 'center',
                });
              }, 80);
            }}
            onRefreshOverview={onRefreshOverview}
          />

          {/* 1. PRIMARY ENGINES (3 Rich Rows: XADIK AI, Google Gemini, KenaX Built-in) */}
          <section className="space-y-3" aria-label="প্রধান ইঞ্জিন">
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
              <h2 className="text-[16px] font-semibold text-slate-900 dark:text-white leading-[1.4]">
                প্রধান ইঞ্জিন
              </h2>
              <span className="text-[13px] text-slate-600 dark:text-slate-400">
                সারি সুইচ দিয়েই রোটেশন চালু বা বন্ধ করুন
              </span>
            </div>

            <div
              role="list"
              aria-label="প্রধান ইঞ্জিন তালিকা"
              className={`${mainSurfaceCls} divide-y divide-slate-200 dark:divide-slate-800`}
            >
              {primaryRotationEngines.map((engine) => {
                const spec = getEngineMeta(engine.provider || engine.id);
                const rotKey = getRotationKeyForEngine(spec.key);
                const isRowOn = rotKey ? engineEnabled[rotKey] : true;
                const isRowActive = Boolean(engine.isActive);
                const isRowOpen = openAccordion === `engine:${engine.id}`;
                const displayName = ENGINE_ROW_NAME[spec.key] || spec.shortLabel;
                const cooldownRemainingMs =
                  rotKey
                    ? rotationSummaries.find((r) => r.rotKey === rotKey)?.cooldownRemainingMs ?? 0
                    : 0;
                const cooldownLabel = formatCooldownRemainingBn(cooldownRemainingMs);

                return (
                  <div
                    key={engine.id}
                    id={`chatbot-engine-row-${engine.id}`}
                    role="listitem"
                    ref={(el) => {
                      sectionRefs.current[`engine:${engine.id}`] = el;
                    }}
                    className={
                      isRowActive
                        ? 'bg-slate-50/70 dark:bg-slate-900/80'
                        : 'bg-white dark:bg-[#111827]'
                    }
                  >
                    <div className="flex items-center justify-between gap-2 px-4 sm:px-5 min-h-[70px]">
                      <button
                        id={`chatbot-engine-trigger-${engine.id}`}
                        type="button"
                        aria-expanded={isRowOpen}
                        aria-controls={`chatbot-engine-detail-${engine.id}`}
                        data-testid={`chatbot-engine-row-${spec.key}`}
                        onClick={() => toggleAccordion(`engine:${engine.id}`)}
                        className="flex-1 min-w-0 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 rounded-lg"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <IntegrationLogo
                            id={spec.logoId}
                            name={displayName}
                            size="sm"
                            className="shrink-0"
                          />
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`text-[15px] leading-[1.35] truncate ${
                                  isRowActive
                                    ? 'font-semibold text-slate-900 dark:text-white'
                                    : 'font-semibold text-slate-800 dark:text-slate-100'
                                } ${!isRowOn ? 'text-slate-500 dark:text-slate-400' : ''}`}
                              >
                                {displayName}
                              </span>

                              {isRowActive && (
                                <span
                                  data-testid={`chatbot-engine-active-${spec.key}`}
                                  className="inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-semibold bg-[#0F766E] text-white whitespace-nowrap"
                                >
                                  সক্রিয়
                                </span>
                              )}

                              {!isRowOn && (
                                <span
                                  data-testid={`chatbot-engine-offbadge-${spec.key}`}
                                  className="inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-medium bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 whitespace-nowrap"
                                >
                                  বন্ধ
                                </span>
                              )}

                              {cooldownRemainingMs > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-medium bg-orange-50 text-[#C2410C] border border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800 whitespace-nowrap tabular-nums">
                                  কোটা শেষ{cooldownLabel ? ` · ${cooldownLabel}` : ''}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 text-[13px]">
                              {isHydratingInitial ? (
                                <span className="text-slate-400">—</span>
                              ) : (
                                <span
                                  data-testid={`chatbot-engine-conn-${spec.key}`}
                                  className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap ${
                                    engine.isConnected
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-amber-700 dark:text-amber-400'
                                  }`}
                                >
                                  <span
                                    aria-hidden="true"
                                    className={`w-2 h-2 rounded-full shrink-0 ${
                                      engine.isConnected ? 'bg-emerald-600' : 'bg-amber-500'
                                    }`}
                                  />
                                  <span>{engine.isConnected ? 'সংযুক্ত' : 'সংযুক্ত নয়'}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <ChevronDown
                          aria-hidden="true"
                          className={`w-4 h-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
                            isRowOpen
                              ? 'rotate-180 text-[#0F766E] dark:text-teal-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        />
                      </button>

                      {/* ONE switch per rotation engine (no duplicate inside expanded panel) */}
                      {rotKey && (
                        <div className="pl-3 border-l border-slate-200/80 dark:border-slate-800 flex items-center min-h-[44px]">
                          <EngineOnOffSwitch
                            id={`chatbot-engine-switch-${spec.key}`}
                            testId={`chatbot-engine-switch-${spec.key}`}
                            ariaLabel={`${displayName} চালু`}
                            checked={isRowOn}
                            busy={togglingEngineKey === rotKey}
                            onToggle={(next) => void handleToggleRotation(rotKey, next)}
                          />
                        </div>
                      )}
                    </div>

                    <CollapsiblePanel
                      open={Boolean(
                        isRowOpen &&
                          selectedEngine?.id === engine.id &&
                          selectedSpec &&
                          selectedProfile
                      )}
                      panelId={`chatbot-engine-detail-${engine.id}`}
                      labelledBy={`chatbot-engine-trigger-${engine.id}`}
                    >
                      {isRowOpen && renderExpandedEngineDetail(engine)}
                    </CollapsiblePanel>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 2. OTHER ENGINES — Quieter Group (OpenAI, xAI Grok, Anthropic Claude, Muse AI, বন্ধ মোড) */}
          <section className="space-y-2.5" aria-label="অন্যান্য ইঞ্জিন">
            <h2 className="text-[15px] font-semibold text-slate-800 dark:text-slate-200 px-0.5 leading-[1.4]">
              অন্যান্য ইঞ্জিন
            </h2>

            <div
              role="list"
              aria-label="অন্যান্য ইঞ্জিন তালিকা"
              className={`${secondarySurfaceCls} divide-y divide-slate-200/80 dark:divide-slate-800`}
            >
              {secondaryEngines.map((engine) => {
                const spec = getEngineMeta(engine.provider || engine.id);
                const isRowActive = Boolean(engine.isActive);
                const isRowOpen = openAccordion === `engine:${engine.id}`;
                const displayName = ENGINE_ROW_NAME[spec.key] || spec.shortLabel;

                return (
                  <div
                    key={engine.id}
                    id={`chatbot-engine-row-${engine.id}`}
                    role="listitem"
                    ref={(el) => {
                      sectionRefs.current[`engine:${engine.id}`] = el;
                    }}
                    className={
                      isRowActive
                        ? 'bg-slate-50/70 dark:bg-slate-900/75'
                        : 'bg-white dark:bg-[#111827]'
                    }
                  >
                    <button
                      id={`chatbot-engine-trigger-${engine.id}`}
                      type="button"
                      aria-expanded={isRowOpen}
                      aria-controls={`chatbot-engine-detail-${engine.id}`}
                      data-testid={`chatbot-engine-row-${spec.key}`}
                      onClick={() => toggleAccordion(`engine:${engine.id}`)}
                      className="w-full min-h-[54px] px-4 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]/40"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <IntegrationLogo
                          id={spec.logoId}
                          name={displayName}
                          size="xs"
                          className="shrink-0"
                        />
                        <span className="text-[14px] font-medium text-slate-900 dark:text-slate-100 truncate">
                          {displayName}
                        </span>

                        {spec.isOff ? (
                          <span className="text-[12.5px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            সম্পূর্ণ বন্ধ
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1.5 text-[12.5px] font-medium whitespace-nowrap ${
                              engine.hasKey
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                engine.hasKey ? 'bg-emerald-600' : 'bg-slate-400'
                              }`}
                            />
                            <span>{engine.hasKey ? 'সংযুক্ত' : 'সংযুক্ত নয়'}</span>
                          </span>
                        )}

                        {isRowActive && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11.5px] font-semibold bg-[#0F766E] text-white whitespace-nowrap">
                            সক্রিয়
                          </span>
                        )}
                      </div>

                      <ChevronDown
                        aria-hidden="true"
                        className={`w-4 h-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
                          isRowOpen
                            ? 'rotate-180 text-[#0F766E] dark:text-teal-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      />
                    </button>

                    <CollapsiblePanel
                      open={Boolean(
                        isRowOpen &&
                          selectedEngine?.id === engine.id &&
                          selectedSpec &&
                          selectedProfile
                      )}
                      panelId={`chatbot-engine-detail-${engine.id}`}
                      labelledBy={`chatbot-engine-trigger-${engine.id}`}
                    >
                      {isRowOpen && renderExpandedEngineDetail(engine)}
                    </CollapsiblePanel>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 2A. REPLY KEY POOL — Ordered multi-key quota rotation (excludes XADIK AI & photoVision) */}
          {onSaveReplyKeyPool && (
            <ReplyKeyPoolSection
              savedPool={siteSettings.replyKeyPool}
              aiKeyStatuses={aiKeyStatuses}
              engineCooldowns={engineCooldowns}
              loading={isHydratingInitial}
              onSavePool={onSaveReplyKeyPool}
              onRefreshStatus={onRefreshOverview}
            />
          )}

          {/* 2B. PHOTO RECOGNITION KEY — Isolated vision-only slot (never used for text reply) */}
          <PhotoVisionKeySection
            keyStatus={aiKeyStatuses[PHOTO_VISION_KEY_SLOT]}
            loading={isHydratingInitial}
            onRefreshStatus={onRefreshOverview}
          />

          {/* 2C. MESSENGER BUTTONS — Ice Breakers, Quick Replies & Persistent Menu */}
          {onSaveMessengerButtons && (
            <MessengerButtonsSection
              savedConfig={siteSettings.messengerButtons}
              siteSettings={siteSettings}
              currentStaffName={currentStaff?.name || currentStaff?.email || 'Admin'}
              onSave={onSaveMessengerButtons}
            />
          )}

          {/* 2C-2. AUTO-BUTTON RULES — Category-triggered automatic buttons */}
          {onSaveAutoButtonRules && (
            <AutoButtonRulesSection
              siteSettings={siteSettings}
              onSaveAutoButtonRules={onSaveAutoButtonRules}
            />
          )}

          {/* 2D. WHATSAPP CATALOG STATUS — Honest connection status + one-step guidance */}
          <WhatsAppCatalogStatusCard onNavigateToIntegration={onNavigateToIntegration} />

          {/* 3. BOTTOM SECTIONS — Visually distinct from Engines (Sound/Handover, Store Info, Danger Purge) */}
          <section className="space-y-3 pt-1" aria-label="অতিরিক্ত বট সেটিংস">
            <h2 className="text-[15.5px] font-semibold text-slate-900 dark:text-white px-0.5 leading-[1.4]">
              সাপোর্ট ও স্টোর সেটিংস
            </h2>

            {/* শব্দ ও AI হ্যান্ডওভার */}
            <div
              ref={(el) => {
                sectionRefs.current.handover = el;
              }}
              className={secondarySurfaceCls}
            >
              <button
                id="chatbot-handover-trigger"
                type="button"
                aria-expanded={openAccordion === 'handover'}
                aria-controls="chatbot-handover-panel"
                data-testid="chatbot-handover-trigger"
                onClick={() => toggleAccordion('handover')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]/40"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-orange-50 dark:bg-orange-950/50 border border-orange-200/80 dark:border-orange-800/60 text-[#EA580C] dark:text-orange-400 flex items-center justify-center shrink-0">
                    <Volume2 className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-[14.5px] font-semibold text-slate-900 dark:text-white leading-[1.35]">
                      শব্দ ও AI হ্যান্ডওভার
                    </span>
                    <span className="block text-[12.5px] text-slate-600 dark:text-slate-400 mt-0.5">
                      মেসেজ সতর্কতা ও মানব-সহায়তা থেকে স্বয়ংক্রিয় ফেরত
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[12.5px] font-semibold text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                    {handoverCfg.enabled
                      ? `${toBnDigits(handoverCfg.timeoutMinutes)} মিনিট`
                      : 'বন্ধ'}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
                      openAccordion === 'handover'
                        ? 'rotate-180 text-[#0F766E] dark:text-teal-400'
                        : ''
                    }`}
                  />
                </div>
              </button>

              <CollapsiblePanel
                open={openAccordion === 'handover'}
                panelId="chatbot-handover-panel"
                labelledBy="chatbot-handover-trigger"
              >
                {(() => {
                  const updateHandover = (patch: Partial<ChatBotAutoHandoverConfig>) => {
                    setJustSaved(false);
                    setSaveError(null);
                    onChangeDraft((prev) => ({
                      ...prev,
                      aiBotAutoHandover: normalizeAutoHandoverConfig({
                        ...normalizeAutoHandoverConfig(prev.aiBotAutoHandover),
                        ...patch,
                      }),
                    }));
                  };
                  return (
                    <div className="border-t border-slate-200 dark:border-slate-800 px-4 sm:px-5 divide-y divide-slate-200/80 dark:divide-slate-800">
                      <div className="flex flex-wrap items-center justify-between gap-3 py-3.5 min-h-[56px]">
                        <label
                          htmlFor="chatbot-staff-sound-switch"
                          className="text-[14px] font-medium text-slate-900 dark:text-slate-100 leading-[1.5] cursor-pointer select-none"
                        >
                          নতুন মেসেজের শব্দ
                        </label>
                        <div className="flex items-center gap-3 shrink-0">
                          <button
                            type="button"
                            data-testid="chatbot-test-sound-btn"
                            onClick={() => playMessengerNotificationSound('admin')}
                            className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-slate-800 text-[13px] font-medium text-[#0F766E] dark:text-teal-400 inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                          >
                            <Volume2 className="w-3.5 h-3.5 shrink-0" />
                            <span>শব্দ পরীক্ষা</span>
                          </button>
                          <button
                            id="chatbot-staff-sound-switch"
                            type="button"
                            role="switch"
                            aria-checked={staffSoundEnabled}
                            aria-label="নতুন মেসেজের শব্দ"
                            data-testid="chatbot-staff-sound-switch"
                            onClick={() => handleToggleStaffSound(!staffSoundEnabled)}
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111827] ${
                              staffSoundEnabled
                                ? 'bg-[#0F766E] border-[#0F766E]'
                                : 'bg-slate-300 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform duration-150 motion-reduce:transition-none ${
                                staffSoundEnabled ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>
                      </div>

                      <CleanSwitch
                        id="chatbot-auto-handover-switch"
                        label="অটো AI হ্যান্ডওভার"
                        checked={handoverCfg.enabled}
                        onChange={(enabled) => updateHandover({ enabled })}
                      />

                      <div className="py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <label
                          htmlFor="chatbot-handover-minutes"
                          className="text-[14px] font-medium text-slate-900 dark:text-slate-100 leading-[1.5]"
                        >
                          AI-তে ফেরত যাওয়ার সময় (মিনিট)
                        </label>
                        <input
                          id="chatbot-handover-minutes"
                          type="number"
                          min={1}
                          max={60}
                          step={1}
                          disabled={!handoverCfg.enabled}
                          data-testid="chatbot-handover-minutes-input"
                          value={handoverCfg.timeoutMinutes}
                          onChange={(e) => {
                            const num = Number(e.target.value);
                            if (!Number.isFinite(num)) return;
                            updateHandover({
                              timeoutMinutes: Math.max(1, Math.min(60, Math.round(num))),
                            });
                          }}
                          className={`${inputCls} sm:w-28 tabular-nums`}
                        />
                      </div>
                    </div>
                  );
                })()}
              </CollapsiblePanel>
            </div>

            {/* দোকানের তথ্য */}
            <div
              ref={(el) => {
                sectionRefs.current.store = el;
              }}
              className={secondarySurfaceCls}
            >
              <button
                id="chatbot-store-info-trigger"
                type="button"
                aria-expanded={openAccordion === 'store'}
                aria-controls="chatbot-store-info-panel"
                data-testid="chatbot-store-info-trigger"
                onClick={() => toggleAccordion('store')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]/40"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/75 dark:border-teal-800/70 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0">
                    <Store className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-[14.5px] font-semibold text-slate-900 dark:text-white leading-[1.35]">
                      দোকানের তথ্য
                    </span>
                    <span className="block text-[12.5px] text-slate-600 dark:text-slate-400 mt-0.5">
                      বট উত্তর দেওয়ার সময় এই লাইভ তথ্য ব্যবহার করে
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="px-2.5 py-1 rounded-lg bg-[#0F766E]/10 dark:bg-teal-950/60 text-[12.5px] font-semibold text-[#0F766E] dark:text-teal-300 tabular-nums whitespace-nowrap">
                    {toBnDigits(liveProductsCount)}টি পণ্য
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform duration-200 motion-reduce:transition-none ${
                      openAccordion === 'store'
                        ? 'rotate-180 text-[#0F766E] dark:text-teal-400'
                        : ''
                    }`}
                  />
                </div>
              </button>

              <CollapsiblePanel
                open={openAccordion === 'store'}
                panelId="chatbot-store-info-panel"
                labelledBy="chatbot-store-info-trigger"
              >
                <dl className="border-t border-slate-200 dark:border-slate-800 divide-y divide-slate-200/80 dark:divide-slate-800 px-4 sm:px-5">
                  <div className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                    <dt className="text-[13.5px] font-medium text-slate-600 dark:text-slate-400">
                      লাইভ পণ্য
                    </dt>
                    <dd className="text-[14px] font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {toBnDigits(liveProductsCount)}টি
                    </dd>
                  </div>
                  <div className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                    <dt className="text-[13.5px] font-medium text-slate-600 dark:text-slate-400">
                      ডেলিভারি চার্জ
                    </dt>
                    <dd className="text-[14px] font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      ঢাকা ৳{toBnDigits(insideFee)} · বাইরে ৳{toBnDigits(outsideFee)}
                    </dd>
                  </div>
                  <div className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                    <dt className="text-[13.5px] font-medium text-slate-600 dark:text-slate-400">
                      ফ্রি ডেলিভারি ও পেমেন্ট
                    </dt>
                    <dd className="text-[14px] font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {freeThreshold > 0 ? `৳${toBnDigits(freeThreshold)}+ ফ্রি · ` : ''}
                      ক্যাশ অন ডেলিভারি চালু
                    </dd>
                  </div>
                  <div className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                    <dt className="text-[13.5px] font-medium text-slate-600 dark:text-slate-400">
                      সাপোর্ট নম্বর
                    </dt>
                    <dd className="text-[14px] font-semibold text-slate-900 dark:text-slate-100 tabular-nums break-all">
                      {storeChannels.whatsappNumber}
                    </dd>
                  </div>
                </dl>
              </CollapsiblePanel>
            </div>

            {/* টেস্ট ডেটা মুছুন — distinct danger-styled row */}
            <div
              ref={(el) => {
                sectionRefs.current.danger = el;
              }}
              className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/45 dark:bg-rose-950/20 overflow-hidden"
            >
              <button
                id="chatbot-danger-trigger"
                type="button"
                aria-expanded={openAccordion === 'danger'}
                aria-controls="chatbot-danger-panel"
                data-testid="chatbot-danger-trigger"
                onClick={() => toggleAccordion('danger')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-rose-50/80 dark:hover:bg-rose-950/35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-500/35"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-900/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-[14.5px] font-semibold text-rose-800 dark:text-rose-300 leading-[1.35]">
                      টেস্ট ডেটা মুছুন
                    </span>
                    <span className="block text-[12.5px] text-rose-700/80 dark:text-rose-400/90 mt-0.5">
                      শুধু বটের টেস্ট চ্যাট ও মেমরি মুছবে (অর্ডার নয়)
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-rose-950/60 border border-rose-200/80 dark:border-rose-800/70 text-[12.5px] font-semibold text-rose-700 dark:text-rose-300 tabular-nums whitespace-nowrap">
                    {toBnDigits(totalBotTestItems)}টি
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-rose-500 transition-transform duration-200 motion-reduce:transition-none ${
                      openAccordion === 'danger' ? 'rotate-180 text-rose-700' : ''
                    }`}
                  />
                </div>
              </button>

              <CollapsiblePanel
                open={openAccordion === 'danger'}
                panelId="chatbot-danger-panel"
                labelledBy="chatbot-danger-trigger"
              >
                <div className="border-t border-rose-200/80 dark:border-rose-900/60 bg-white/85 dark:bg-[#111827]/90 px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-[13.5px] text-slate-700 dark:text-slate-200 tabular-nums leading-[1.5]">
                    কথোপকথন {toBnDigits(testDataCounts.conversations)}টি · মেমরি{' '}
                    {toBnDigits(testDataCounts.memories)}টি · উত্তর হয়নি{' '}
                    {toBnDigits(testDataCounts.unanswered)}টি
                  </div>
                  <button
                    type="button"
                    disabled={totalBotTestItems === 0 || purgingTestData}
                    data-testid="chatbot-purge-btn"
                    onClick={() => setConfirmPurgeOpen(true)}
                    className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-45 tabular-nums transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>সব টেস্ট ডেটা মুছুন ({toBnDigits(totalBotTestItems)})</span>
                  </button>
                </div>
              </CollapsiblePanel>
            </div>
          </section>
        </div>
      </div>

      {/* STICKY SAVE BAR (appears when dirty, saving, or just saved) */}
      {showSaveBar && (
        <div
          data-testid="chatbot-sticky-save-bar"
          className="sticky bottom-3 z-30 mt-6 px-4 sm:px-5 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md shadow-[0_8px_28px_rgba(15,23,42,0.12)]"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 text-[13.5px] font-medium flex items-center gap-2 truncate">
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#0F766E] shrink-0" />
                  <span className="text-slate-900 dark:text-slate-100 truncate">
                    সংরক্ষণ হচ্ছে...
                  </span>
                </>
              ) : justSaved && !isDirty ? (
                <>
                  <Check className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                  <span className="text-[#0F766E] dark:text-teal-400 truncate font-semibold">
                    সংরক্ষিত হয়েছে
                  </span>
                </>
              ) : (
                <>
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full bg-[#EA580C] shrink-0"
                  />
                  <span className="text-slate-900 dark:text-slate-100 truncate font-semibold">
                    অসংরক্ষিত পরিবর্তন আছে
                  </span>
                </>
              )}
            </div>

            {isDirty && (
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={isSaving}
                  data-testid="chatbot-cancel-changes-btn"
                  onClick={handleCancelAll}
                  className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-[13.5px] font-semibold cursor-pointer disabled:opacity-45 whitespace-nowrap transition-colors"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  data-testid="chatbot-save-changes-btn"
                  onClick={() => void handleUnifiedSave()}
                  className="min-h-[44px] sm:min-h-[40px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 whitespace-nowrap transition-colors"
                >
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>সেভ করুন</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Confirm Disconnect / Delete Connection Modal */}
      {confirmDisconnectEngine && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4"
          onClick={() => !disconnectingConnection && setConfirmDisconnectEngine(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-[15.5px] font-semibold text-slate-900 dark:text-white">
                সংযোগ মুছবেন?
              </h3>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                disabled={disconnectingConnection}
                onClick={() => setConfirmDisconnectEngine(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-[14px] text-slate-700 dark:text-slate-200 leading-[1.55]">
              <p>
                <strong>{confirmDisconnectEngine.name}</strong> এর সংযোগ ও সংরক্ষিত কী মুছে
                যাবে। পরে আবার নতুন কী বা ইন্টিগ্রেশন থেকে সংযোগ করতে পারবেন।
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={disconnectingConnection}
                  onClick={() => setConfirmDisconnectEngine(null)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-[14px] font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={disconnectingConnection}
                  data-testid="confirm-disconnect-engine-btn"
                  onClick={() => void handleConfirmDisconnect()}
                  className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {disconnectingConnection && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>সংযোগ মুছুন</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Purge Modal */}
      {confirmPurgeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4"
          onClick={() => setConfirmPurgeOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-[15.5px] font-semibold text-slate-900 dark:text-white">
                টেস্ট ডেটা মুছবেন?
              </h3>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => setConfirmPurgeOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-[14px] text-slate-800 dark:text-slate-200 leading-[1.5]">
              <dl className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800 tabular-nums">
                <div className="py-2.5 flex items-center justify-between">
                  <dt className="text-slate-600 dark:text-slate-400">কথোপকথন</dt>
                  <dd className="font-semibold">{toBnDigits(testDataCounts.conversations)}টি</dd>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <dt className="text-slate-600 dark:text-slate-400">মেমরি</dt>
                  <dd className="font-semibold">{toBnDigits(testDataCounts.memories)}টি</dd>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <dt className="text-slate-600 dark:text-slate-400">উত্তর হয়নি</dt>
                  <dd className="font-semibold">{toBnDigits(testDataCounts.unanswered)}টি</dd>
                </div>
              </dl>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmPurgeOpen(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-[14px] font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={purgingTestData}
                  onClick={async () => {
                    await onPurgeAllTestData();
                    setConfirmPurgeOpen(false);
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {purgingTestData && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>মুছে ফেলুন ({toBnDigits(totalBotTestItems)})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Template Reset Modal */}
      {confirmResetTabOpen && selectedProfile && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4"
          onClick={() => setConfirmResetTabOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-[15.5px] font-semibold text-slate-900 dark:text-white">
                ডিফল্টে রিসেট করবেন?
              </h3>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => setConfirmResetTabOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-[14px] text-slate-800 dark:text-slate-200 leading-[1.5]">
              <p>এই ট্যাবের লেখা ডিফল্ট টেমপ্লেটে ফিরে যাবে।</p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmResetTabOpen(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-[14px] font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateSelectedProfile({
                      templateTabs: {
                        ...(selectedProfile.templateTabs || {}),
                        [activeInstructionTab]:
                          DEFAULT_ENGINE_TEMPLATE_TABS[activeInstructionTab],
                      },
                    });
                    setConfirmResetTabOpen(false);
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>রিসেট করুন</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function specKeySafe(key: string): string {
  return String(key || '').replace(/[^a-z0-9_-]/gi, '_');
}
