import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  RotateCcw,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AiBrainConfig,
  ChatBotAutoHandoverConfig,
  ChatBotProfileConfig,
  ChatBotProfileTemplateTabs,
  ChatBotWorkingHoursConfig,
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
  saveAiAssistantProviderKey,
  type AiProviderKeyStatus,
} from '../../../lib/chatBotApiClient';
import { readXadikHandshakeSnapshot } from '../../../lib/aiStatusSnapshot';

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
}

interface ChatBotSettingsPanelProps {
  brains: AiBrainConfig[];
  aiKeyStatuses?: Record<string, AiProviderKeyStatus>;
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
}

type InstructionTabKey = keyof ChatBotProfileTemplateTabs;

const INSTRUCTION_TABS: Array<{ key: InstructionTabKey; label: string }> = [
  { key: 'greeting', label: 'অভ্যর্থনা' },
  { key: 'delivery', label: 'ডেলিভারি' },
  { key: 'payment', label: 'পেমেন্ট' },
  { key: 'orderFlow', label: 'অর্ডার ফ্লো' },
];

const ENGINE_ROW_NAME: Record<string, string> = {
  kenax_default: 'KenaX Built-in AI',
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  xai: 'xAI Grok',
  anthropic: 'Anthropic Claude',
  custom: 'Muse AI',
  xadik_ai: 'XADIK AI',
  off: 'OFF',
};

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] || d);
}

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
  accessibleName?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}> = ({ id, label, accessibleName, checked, onChange, disabled = false }) => (
  <div className="flex items-center justify-between gap-4 py-3.5 min-h-[52px]">
    <label
      htmlFor={id}
      className="text-[14.5px] font-medium text-[#1F2937] dark:text-slate-100 leading-[1.5] cursor-pointer select-none"
    >
      {label}
    </label>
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
          : 'bg-[#D1D5DB] dark:bg-slate-700 border-[#C5CBD3] dark:border-slate-600'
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

  // SINGLE open accordion state across the entire tab — ALL closed by default!
  // Values: null | `engine:<brainId>` | 'handover' | 'store' | 'danger'
  const [openAccordion, setOpenAccordion] = useState<string | null>(null);

  // Per-engine drafts kept safely in state until Save / Cancel (never lost when switching rows)
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [endpointDrafts, setEndpointDrafts] = useState<Record<string, string>>({});
  const [modelDrafts, setModelDrafts] = useState<Record<string, string>>({});

  const [activeInstructionTab, setActiveInstructionTab] =
    useState<InstructionTabKey>('greeting');
  const [previewTemplateOpen, setPreviewTemplateOpen] = useState(false);

  const [confirmPurgeOpen, setConfirmPurgeOpen] = useState(false);
  const [confirmResetTabOpen, setConfirmResetTabOpen] = useState(false);

  const [savingUnified, setSavingUnified] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [activateError, setActivateError] = useState<string | null>(null);

  const savedTimerRef = useRef<number | null>(null);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  // Merge exact 8-engine list with live backend status + key statuses
  const allEightEngines: AiBrainConfig[] = useMemo(() => {
    const hasServerActive = brains.some((b) => b.isActive);
    const xadikSnap = readXadikHandshakeSnapshot();
    return AI_ENGINE_LIST.map((spec) => {
      const found = brains.find(
        (b) =>
          b.id === spec.brainId ||
          getEngineMeta(b.provider || b.id).key === spec.key
      );
      const ks =
        aiKeyStatuses[spec.key] ||
        aiKeyStatuses[spec.frontendKey] ||
        aiKeyStatuses[spec.brainId];

      const isActive = hasServerActive
        ? Boolean(found?.isActive)
        : draft.aiBotActiveBrainId === spec.brainId;

      if (spec.isOff) {
        return {
          id: spec.brainId,
          name: spec.labelBn,
          shortLabel: spec.shortLabel,
          provider: 'off',
          providerKey: 'off',
          connectionMethod: 'none',
          model: 'bubble_hidden',
          models: ['bubble_hidden'],
          isConnected: true,
          isOff: true,
          isActive:
            isActive ||
            (draft.aiBotEnabled === false && !brains.some((b) => b.isActive && !b.isOff)),
          canActivate: true,
          hasKey: false,
          configured: true,
          keyStatus: 'off',
          maskedKey: '',
          isBuiltIn: false,
          lastTestedAt: found?.lastTestedAt,
          lastTestOk: true,
          lastTestMessage: '',
          createdAt: found?.createdAt || '',
          updatedAt: found?.updatedAt || '',
        };
      }

      const hasKey = Boolean(found?.hasKey || ks?.configured);
      const xadikSnapConnected = Boolean(spec.isWidget && xadikSnap?.connected);
      const isConnected = spec.isWidget
        ? Boolean(found?.isConnected || xadikSnapConnected)
        : spec.isBuiltIn
          ? true
          : hasKey;

      return {
        id: spec.brainId,
        name: spec.labelBn,
        shortLabel: spec.shortLabel,
        provider: spec.key,
        providerKey: spec.frontendKey,
        connectionMethod: spec.isWidget ? 'widget' : 'api_key',
        model: String(found?.model || ks?.model || spec.defaultModel),
        models: spec.models,
        baseUrl: String(found?.baseUrl || ks?.baseUrl || ''),
        isConnected,
        isOff: false,
        isActive,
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
              : spec.isBuiltIn
                ? 'builtin'
                : 'missing'),
        maskedKey: String(found?.maskedKey || ks?.maskedKey || ''),
        widgetId: found?.widgetId,
        botOnline: found?.botOnline ?? (spec.isWidget ? Boolean(xadikSnap?.botOnline) : undefined),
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
    });
  }, [brains, aiKeyStatuses, draft.aiBotActiveBrainId, draft.aiBotEnabled]);

  const activeEngine = useMemo(
    () =>
      allEightEngines.find((e) => e.isActive) ||
      allEightEngines.find((e) => e.id === draft.aiBotActiveBrainId) ||
      allEightEngines[0],
    [allEightEngines, draft.aiBotActiveBrainId]
  );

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
          customApiEndpoint: spec.key === 'custom' ? (rawUrl ?? engine.baseUrl ?? '').trim() || undefined : undefined,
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

  // Active engine display values for the SINGLE compact status header
  const activeSpec = getEngineMeta(activeEngine?.provider || activeEngine?.id);
  const activeDisplayName = ENGINE_ROW_NAME[activeSpec.key] || activeSpec.shortLabel;
  const isActiveOff = Boolean(activeSpec.isOff || activeEngine?.isOff);
  const isActiveConnected = Boolean(activeEngine?.isConnected);
  const hasRealBrainData = brains.length > 0 || Object.keys(aiKeyStatuses).length > 0;
  const isHydratingInitial = loadingOverview && !hasRealBrainData;

  const headerDotCls = isActiveOff
    ? 'bg-slate-400'
    : isActiveConnected
      ? 'bg-emerald-500'
      : 'bg-[#F2A007]';
  const headerStatusText = isActiveOff
    ? 'বন্ধ'
    : isActiveConnected
      ? 'সক্রিয় · সংযুক্ত'
      : 'সক্রিয় · সংযুক্ত নয়';

  // Read-only live store info values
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

  // Shared typography & control styles
  const cardCls =
    'rounded-[14px] bg-white dark:bg-[#111827] border border-[#E7E2D9] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden';
  const labelCls =
    'block text-[14px] font-medium text-[#1F2937] dark:text-slate-100 leading-[1.5] mb-2';
  const inputCls =
    'w-full min-h-[44px] px-3.5 py-2.5 rounded-[10px] border border-[#DDD6C9] dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[15px] text-[#1F2937] dark:text-slate-100 leading-[1.5] placeholder:text-[#6B7280] dark:placeholder:text-slate-400 transition-colors focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-[#F3F4F6] disabled:text-[#374151] dark:disabled:bg-slate-800/70 dark:disabled:text-slate-300 disabled:cursor-default';
  const textareaCls =
    'w-full p-3.5 rounded-[10px] border border-[#DDD6C9] dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[15px] text-[#1F2937] dark:text-slate-100 leading-[1.6] placeholder:text-[#6B7280] dark:placeholder:text-slate-400 transition-colors focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 resize-y';

  const currentTabText =
    selectedProfile?.templateTabs?.[activeInstructionTab] ??
    DEFAULT_ENGINE_TEMPLATE_TABS[activeInstructionTab];

  // Safe bot name for XADIK (never blank-looking, no badges)
  const xadikDisplayBotName =
    readXadikHandshakeSnapshot()?.botName ||
    selectedProfile?.botNameOverride ||
    draft.aiBotName ||
    'KenaX AI Bot';

  const showSaveBar = isDirty || isSaving || justSaved;

  return (
    <div
      className={`kx-ai-setup-font transition-colors ${
        showSaveBar ? 'pb-24 sm:pb-6' : 'pb-2'
      }`}
    >
      <div className="space-y-4">
        {/* 1. ONE COMPACT STATUS HEADER */}
        <header
          data-testid="chatbot-settings-status-header"
          className={`${cardCls} px-4 py-4 flex flex-wrap items-center justify-between gap-3`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full shrink-0 ${isHydratingInitial ? 'bg-slate-300' : headerDotCls}`}
            />
            <span className="text-[16px] font-semibold text-[#1F2937] dark:text-white leading-[1.4] whitespace-nowrap">
              {activeDisplayName}
            </span>
            <span className="text-[13px] font-medium text-[#6B7280] dark:text-slate-400 leading-[1.4] truncate">
              {isHydratingInitial ? 'লোড হচ্ছে...' : headerStatusText}
            </span>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {onRunConnectionTest && (
              <button
                type="button"
                disabled={testingConnection || isActiveOff}
                onClick={() => void onRunConnectionTest()}
                className="text-[13.5px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:no-underline whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/35 rounded"
              >
                {testingConnection && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>কানেকশন টেস্ট</span>
              </button>
            )}
            {onNavigateToIntegration && (
              <button
                type="button"
                onClick={onNavigateToIntegration}
                className="text-[13.5px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/35 rounded"
              >
                ইন্টিগ্রেশন
              </button>
            )}
          </div>
        </header>

        {/* Inline save error (only on failed save) */}
        {saveError && (
          <div
            role="alert"
            className="rounded-[12px] bg-white dark:bg-[#111827] border border-rose-300 dark:border-rose-800 px-4 py-3 text-[13.5px] font-medium text-rose-700 dark:text-rose-300 flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="break-words">{saveError}</span>
          </div>
        )}

        {/* 2. ENGINE SELECTOR — Clean rows, no big tiles, no pill badges */}
        <section className="space-y-2.5">
          <h2 className="text-[15px] font-semibold text-[#1F2937] dark:text-white px-0.5 leading-[1.4]">
            ইঞ্জিন
          </h2>

          <div
            role="list"
            aria-label="ইঞ্জিন তালিকা"
            className={`${cardCls} grid grid-cols-1 md:grid-cols-2`}
          >
            {allEightEngines.map((engine, index) => {
              const spec = getEngineMeta(engine.provider || engine.id);
              const isRowActive = Boolean(activeEngine?.id === engine.id);
              const isRowOpen = openAccordion === `engine:${engine.id}`;
              const displayName = ENGINE_ROW_NAME[spec.key] || spec.shortLabel;

              let statusText = '';
              if (isHydratingInitial) {
                statusText = isRowActive ? 'সক্রিয়' : '—';
              } else if (isRowActive) {
                statusText = 'সক্রিয়';
              } else if (spec.isOff) {
                statusText = 'বন্ধ মোড';
              } else if (spec.isWidget) {
                statusText = engine.isConnected ? 'সংযুক্ত' : 'সংযুক্ত নয়';
              } else if (engine.hasKey) {
                statusText = 'কী সেভ করা';
              } else if (spec.isBuiltIn) {
                statusText = 'কী সেভ করা';
              } else {
                statusText = 'সংযুক্ত নয়';
              }

              // Clean hairline divider classes for 1-col mobile & 2-col desktop
              const isLastMobile = index === allEightEngines.length - 1;
              const isBottomRowDesktop = index >= allEightEngines.length - 2;
              const isLeftColDesktop = index % 2 === 0;

              return (
                <button
                  key={engine.id}
                  id={`chatbot-engine-row-${engine.id}`}
                  type="button"
                  role="listitem"
                  aria-expanded={isRowOpen}
                  aria-controls={`chatbot-engine-detail-${engine.id}`}
                  data-testid={`chatbot-engine-row-${spec.key}`}
                  onClick={() => toggleAccordion(`engine:${engine.id}`)}
                  className={`group w-full min-h-[54px] px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer bg-white dark:bg-[#111827] hover:bg-[#FAF8F4] dark:hover:bg-slate-800/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]/40 ${
                    !isLastMobile ? 'border-b border-[#E7E2D9] dark:border-slate-800' : ''
                  } ${
                    isBottomRowDesktop ? 'md:border-b-0' : 'md:border-b md:border-[#E7E2D9] md:dark:border-slate-800'
                  } ${
                    isLeftColDesktop ? 'md:border-r md:border-[#E7E2D9] md:dark:border-slate-800' : ''
                  } ${
                    isRowActive
                      ? 'border-l-[3px] border-l-[#0F766E] pl-[13px]'
                      : 'border-l-[3px] border-l-transparent pl-[13px]'
                  }`}
                >
                  <span
                    className={`text-[15px] leading-[1.4] truncate ${
                      isRowActive
                        ? 'font-semibold text-[#1F2937] dark:text-white'
                        : 'font-medium text-[#1F2937] dark:text-slate-100'
                    }`}
                  >
                    {displayName}
                  </span>

                  <span className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[13px] whitespace-nowrap ${
                        isRowActive
                          ? 'font-semibold text-[#0F766E] dark:text-teal-400'
                          : 'font-normal text-[#6B7280] dark:text-slate-400'
                      }`}
                    >
                      {statusText}
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={`w-4 h-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
                        isRowOpen
                          ? 'rotate-180 text-[#0F766E] dark:text-teal-400'
                          : 'text-[#6B7280] dark:text-slate-400 group-hover:text-[#1F2937] dark:group-hover:text-slate-200'
                      }`}
                    />
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. ENGINE DETAIL ACCORDION — CLOSED by default, opens ONLY when a row is tapped */}
        <section
          ref={(el) => {
            if (openEngineId) {
              sectionRefs.current[`engine:${openEngineId}`] = el;
            }
          }}
        >
          <CollapsiblePanel
            open={Boolean(selectedEngine && selectedSpec && selectedProfile)}
            panelId={selectedEngine ? `chatbot-engine-detail-${selectedEngine.id}` : 'chatbot-engine-detail-closed'}
            labelledBy={selectedEngine ? `chatbot-engine-row-${selectedEngine.id}` : undefined}
          >
            {selectedEngine && selectedSpec && selectedProfile && (
              <div
                data-testid="chatbot-engine-detail-card"
                className={`${cardCls} divide-y divide-[#E7E2D9] dark:divide-slate-800`}
              >
                {/* Detail title bar */}
                <div className="px-4 sm:px-5 py-3.5 min-h-[52px] flex items-center justify-between gap-3">
                  <span className="text-[15px] font-semibold text-[#1F2937] dark:text-white truncate">
                    {ENGINE_ROW_NAME[selectedSpec.key] || selectedSpec.shortLabel}
                  </span>
                  <button
                    type="button"
                    aria-label="বন্ধ করুন"
                    onClick={() => setOpenAccordion(null)}
                    className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#1F2937] dark:hover:text-white hover:bg-[#F3F0EA] dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ChevronDown className="w-4 h-4 rotate-180 transition-transform duration-200" />
                  </button>
                </div>

                {/* Detail body */}
                <div className="p-4 sm:p-5 space-y-[18px]">
                  {activateError && (
                    <div
                      role="alert"
                      className="rounded-[10px] border border-rose-300 dark:border-rose-800 px-3.5 py-2.5 text-[13.5px] font-medium text-rose-700 dark:text-rose-300 flex items-center gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{activateError}</span>
                    </div>
                  )}

                  {selectedSpec.isOff ? (
                    <div className="space-y-[18px]">
                      <div>
                        <label htmlFor="engine-model-input" className={labelCls}>
                          মডেল
                        </label>
                        <input
                          id="engine-model-input"
                          type="text"
                          disabled
                          value="bubble_hidden"
                          className={`${inputCls} font-mono`}
                        />
                      </div>

                      {!selectedEngine.isActive && (
                        <div className="pt-1">
                          <button
                            type="button"
                            disabled={activatingEngineId === selectedEngine.id}
                            onClick={() => void handleActivate(selectedEngine)}
                            className="min-h-[44px] px-5 rounded-[10px] bg-[#0F766E] hover:bg-[#0D625B] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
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
                      {/* Short fields: 2-col on desktop, 1-col on mobile */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-[18px]">
                        {/* a. Model */}
                        <div>
                          <label htmlFor="engine-model-input" className={labelCls}>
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
                                className="flex flex-wrap items-center gap-1.5 mt-2"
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
                                      className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[12px] font-mono border transition-colors cursor-pointer max-w-full break-all sm:whitespace-nowrap shrink-0 ${
                                        isSelected
                                          ? 'bg-[#0F766E] border-[#0F766E] text-white'
                                          : 'bg-[#FAF6ED] dark:bg-slate-800 border-[#DDD6C9] dark:border-slate-700 text-[#1F2937] dark:text-slate-200 hover:border-[#0F766E]/50'
                                      }`}
                                    >
                                      {chip}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                        </div>

                        {/* b. API Key — ONLY for engines that use a key (ABSENT for XADIK & OFF) */}
                        {!selectedSpec.isWidget && (
                          <div>
                            <label htmlFor="engine-api-key-input" className={labelCls}>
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
                                  showKeys[selectedEngine.id]
                                    ? 'API কী লুকান'
                                    : 'API কী দেখুন'
                                }
                                onClick={() =>
                                  setShowKeys((prev) => ({
                                    ...prev,
                                    [selectedEngine.id]: !prev[selectedEngine.id],
                                  }))
                                }
                                className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-[#6B7280] hover:text-[#1F2937] dark:hover:text-white cursor-pointer"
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

                        {/* c. Bot Display Name (real saved name shown, NO badges!) */}
                        <div>
                          <label htmlFor="engine-bot-name-input" className={labelCls}>
                            বটের নাম
                          </label>
                          {selectedSpec.isWidget ? (
                            <input
                              id="engine-bot-name-input"
                              type="text"
                              disabled
                              data-testid="engine-bot-name-input"
                              value={xadikDisplayBotName}
                              placeholder="বটের নাম"
                              className={inputCls}
                            />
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
                                updateSelectedProfile({ botNameOverride: e.target.value })
                              }
                              placeholder="বটের নাম"
                              className={inputCls}
                            />
                          )}
                        </div>

                        {/* d. Language */}
                        <div>
                          <span className={labelCls}>ভাষা</span>
                          <div
                            role="radiogroup"
                            aria-label="ভাষা"
                            className="grid grid-cols-3 rounded-[10px] border border-[#DDD6C9] dark:border-slate-700 overflow-hidden bg-white dark:bg-[#0B1120] min-h-[44px]"
                          >
                            {(
                              [
                                { id: 'bn', label: 'বাংলা' },
                                { id: 'en', label: 'English' },
                                { id: 'both', label: 'উভয়' },
                              ] as const
                            ).map((opt, idx) => {
                              const active = (selectedProfile.language || 'bn') === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={active}
                                  onClick={() => updateSelectedProfile({ language: opt.id })}
                                  className={`min-h-[42px] text-[14px] font-medium cursor-pointer transition-colors ${
                                    idx > 0 ? 'border-l border-[#DDD6C9] dark:border-slate-700' : ''
                                  } ${
                                    active
                                      ? 'bg-[#0F766E] text-white'
                                      : 'bg-white dark:bg-[#0B1120] text-[#1F2937] dark:text-slate-200 hover:bg-[#FAF8F4] dark:hover:bg-slate-800'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Custom Endpoint (Muse AI only) */}
                      {selectedSpec.key === 'custom' && (
                        <div>
                          <label htmlFor="engine-custom-endpoint-input" className={labelCls}>
                            কাস্টম Endpoint
                          </label>
                          <input
                            id="engine-custom-endpoint-input"
                            type="url"
                            value={endpointDrafts[selectedEngine.id] ?? selectedEngine.baseUrl ?? ''}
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

                      {/* e. Toggles (clean white rows, hairline divider, NO tinted row bg) */}
                      <div className="border-y border-[#E7E2D9] dark:border-slate-800 divide-y divide-[#E7E2D9] dark:divide-slate-800">
                        <CleanSwitch
                          id="engine-toggle-pending"
                          label="Pending"
                          accessibleName="চ্যাটে অর্ডার নেবে (Pending)"
                          checked={selectedProfile.allowOrdering}
                          onChange={(allowOrdering) =>
                            updateSelectedProfile({ allowOrdering })
                          }
                        />
                        <CleanSwitch
                          id="engine-toggle-exact-stock"
                          label="সঠিক স্টক সংখ্যা দেখাবে"
                          checked={Boolean(selectedProfile.showExactStock)}
                          onChange={(showExactStock) =>
                            updateSelectedProfile({ showExactStock })
                          }
                        />
                      </div>

                      {/* f. Welcome Message */}
                      <div>
                        <label htmlFor="engine-welcome-input" className={labelCls}>
                          স্বাগত মেসেজ
                        </label>
                        <textarea
                          id="engine-welcome-input"
                          rows={3}
                          value={selectedProfile.greeting ?? ''}
                          onChange={(e) => updateSelectedProfile({ greeting: e.target.value })}
                          className={textareaCls}
                        />
                      </div>

                      {/* g. Instruction Template (4 tabs, 'পেমেন্ট' not 'Payments') */}
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label htmlFor="engine-instruction-textarea" className="text-[14px] font-medium text-[#1F2937] dark:text-slate-100 leading-[1.5]">
                            নির্দেশনা
                          </label>
                          <div className="flex items-center gap-4 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewTemplateOpen((v) => !v)}
                              className="text-[13.5px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
                            >
                              {previewTemplateOpen ? 'প্রিভিউ লুকান' : 'প্রিভিউ'}
                            </button>
                            <button
                              type="button"
                              data-testid="template-reset-btn"
                              onClick={() => setConfirmResetTabOpen(true)}
                              className="text-[13.5px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
                            >
                              ডিফল্ট রিসেট
                            </button>
                          </div>
                        </div>

                        <div
                          role="tablist"
                          aria-label="নির্দেশনা ট্যাব"
                          className="grid grid-cols-2 sm:grid-cols-4 rounded-[10px] border border-[#DDD6C9] dark:border-slate-700 overflow-hidden bg-white dark:bg-[#0B1120]"
                        >
                          {INSTRUCTION_TABS.map((tab, idx) => {
                            const active = activeInstructionTab === tab.key;
                            return (
                              <button
                                key={tab.key}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                onClick={() => setActiveInstructionTab(tab.key)}
                                className={`min-h-[42px] px-2 text-[14px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                                  idx % 2 === 1 ? 'border-l border-[#DDD6C9] dark:border-slate-700' : ''
                                } ${
                                  idx >= 2
                                    ? 'border-t sm:border-t-0 sm:border-l border-[#DDD6C9] dark:border-slate-700'
                                    : ''
                                } ${
                                  active
                                    ? 'bg-[#0F766E] text-white'
                                    : 'bg-white dark:bg-[#0B1120] text-[#1F2937] dark:text-slate-200 hover:bg-[#FAF8F4] dark:hover:bg-slate-800'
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
                                ...(selectedProfile.templateTabs || DEFAULT_ENGINE_TEMPLATE_TABS),
                                [activeInstructionTab]: e.target.value,
                              },
                              customised: true,
                            })
                          }
                          className={textareaCls}
                        />

                        {previewTemplateOpen && (
                          <div className="rounded-[10px] border border-[#E7E2D9] dark:border-slate-700 bg-white dark:bg-[#0B1120] p-3.5 text-[14.5px] leading-[1.6] text-[#1F2937] dark:text-slate-200 whitespace-pre-line">
                            {currentTabText
                              .replace(
                                /\{botName\}/g,
                                selectedSpec.isWidget
                                  ? xadikDisplayBotName
                                  : selectedProfile.botNameOverride || draft.aiBotName || 'KenaX AI'
                              )
                              .replace(/\{shopName\}/g, siteSettings.siteName || 'KenaX BD')
                              .trim() || 'কোনো লেখা নেই'}
                          </div>
                        )}
                      </div>

                      {/* h. Persona Instruction (no guardrail note, no beige box) */}
                      <div>
                        <label htmlFor="engine-persona-textarea" className={labelCls}>
                          অতিরিক্ত নির্দেশনা
                        </label>
                        <textarea
                          id="engine-persona-textarea"
                          rows={5}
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

                      {/* i. XADIK only quiet bottom status line + 2 quiet links (NO wgt_ ID, NO sync sentence) */}
                      {selectedSpec.isWidget && (
                        <div className="pt-3 border-t border-[#E7E2D9] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                          <div className="inline-flex items-center gap-2 text-[14px] font-medium text-[#1F2937] dark:text-slate-100">
                            <span
                              aria-hidden="true"
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                selectedEngine.isConnected ? 'bg-emerald-500' : 'bg-[#F2A007]'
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
                              className="text-[13.5px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <span>XADIK Dashboard</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                            {onNavigateToIntegration && (
                              <button
                                type="button"
                                onClick={onNavigateToIntegration}
                                className="text-[13.5px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
                              >
                                ইন্টিগ্রেশনে ম্যানেজ করুন
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* j. Activation button — ONLY when selected engine is NOT active */}
                      {!selectedEngine.isActive && (
                        <div className="pt-3 border-t border-[#E7E2D9] dark:border-slate-800">
                          <button
                            type="button"
                            disabled={activatingEngineId === selectedEngine.id}
                            onClick={() => void handleActivate(selectedEngine)}
                            className="min-h-[44px] px-5 rounded-[10px] bg-[#0F766E] hover:bg-[#0D625B] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            {activatingEngineId === selectedEngine.id && (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            )}
                            <span>এই ইঞ্জিন সক্রিয় করুন</span>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </CollapsiblePanel>
        </section>

        {/* 4. শব্দ ও AI হ্যান্ডওভার — Collapsed by default, clean Bangla label + controls */}
        <section
          ref={(el) => {
            sectionRefs.current.handover = el;
          }}
          className={cardCls}
        >
          <button
            id="chatbot-handover-trigger"
            type="button"
            aria-expanded={openAccordion === 'handover'}
            aria-controls="chatbot-handover-panel"
            data-testid="chatbot-handover-trigger"
            onClick={() => toggleAccordion('handover')}
            className="w-full min-h-[52px] px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#FAF8F4] dark:hover:bg-slate-800/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]/40"
          >
            <span className="text-[15px] font-medium text-[#1F2937] dark:text-white leading-[1.4]">
              শব্দ ও AI হ্যান্ডওভার
            </span>
            <ChevronDown
              className={`w-4 h-4 text-[#6B7280] shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
                openAccordion === 'handover' ? 'rotate-180 text-[#0F766E]' : ''
              }`}
            />
          </button>

          <CollapsiblePanel
            open={openAccordion === 'handover'}
            panelId="chatbot-handover-panel"
            labelledBy="chatbot-handover-trigger"
          >
            {(() => {
              const handoverCfg = normalizeAutoHandoverConfig(draft.aiBotAutoHandover);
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
                <div className="border-t border-[#E7E2D9] dark:border-slate-800 px-4 sm:px-5 divide-y divide-[#E7E2D9] dark:divide-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-3 py-3.5 min-h-[52px]">
                    <label
                      htmlFor="chatbot-staff-sound-switch"
                      className="text-[14.5px] font-medium text-[#1F2937] dark:text-slate-100 leading-[1.5] cursor-pointer select-none"
                    >
                      নতুন মেসেজের শব্দ
                    </label>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        data-testid="chatbot-test-sound-btn"
                        onClick={() => playMessengerNotificationSound('admin')}
                        className="min-h-[36px] px-3 rounded-[9px] border border-[#DDD6C9] dark:border-slate-700 bg-white dark:bg-[#0B1120] hover:bg-[#FAF8F4] dark:hover:bg-slate-800 text-[13px] font-medium text-[#0F766E] dark:text-teal-400 inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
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
                            : 'bg-[#D1D5DB] dark:bg-slate-700 border-[#C5CBD3] dark:border-slate-600'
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
                      className="text-[14.5px] font-medium text-[#1F2937] dark:text-slate-100 leading-[1.5]"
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
        </section>

        {/* 5. দোকানের তথ্য — Closed accordion row, plain definition list */}
        <section
          ref={(el) => {
            sectionRefs.current.store = el;
          }}
          className={cardCls}
        >
          <button
            id="chatbot-store-info-trigger"
            type="button"
            aria-expanded={openAccordion === 'store'}
            aria-controls="chatbot-store-info-panel"
            data-testid="chatbot-store-info-trigger"
            onClick={() => toggleAccordion('store')}
            className="w-full min-h-[52px] px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#FAF8F4] dark:hover:bg-slate-800/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]/40"
          >
            <span className="text-[15px] font-medium text-[#1F2937] dark:text-white leading-[1.4]">
              দোকানের তথ্য
            </span>
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="text-[13px] text-[#6B7280] dark:text-slate-400 tabular-nums">
                {toBnDigits(liveProductsCount)}টি পণ্য
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[#6B7280] transition-transform duration-200 motion-reduce:transition-none ${
                  openAccordion === 'store' ? 'rotate-180 text-[#0F766E]' : ''
                }`}
              />
            </div>
          </button>

          <CollapsiblePanel
            open={openAccordion === 'store'}
            panelId="chatbot-store-info-panel"
            labelledBy="chatbot-store-info-trigger"
          >
            <dl className="border-t border-[#E7E2D9] dark:border-slate-800 divide-y divide-[#E7E2D9] dark:divide-slate-800 px-4 sm:px-5">
              <div className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <dt className="text-[14px] font-medium text-[#6B7280] dark:text-slate-400">
                  লাইভ পণ্য
                </dt>
                <dd className="text-[15px] text-[#1F2937] dark:text-slate-100 tabular-nums">
                  {toBnDigits(liveProductsCount)}টি
                </dd>
              </div>
              <div className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <dt className="text-[14px] font-medium text-[#6B7280] dark:text-slate-400">
                  ডেলিভারি চার্জ
                </dt>
                <dd className="text-[15px] text-[#1F2937] dark:text-slate-100 tabular-nums">
                  ঢাকা ৳{toBnDigits(insideFee)} · বাইরে ৳{toBnDigits(outsideFee)}
                </dd>
              </div>
              <div className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <dt className="text-[14px] font-medium text-[#6B7280] dark:text-slate-400">
                  ফ্রি ডেলিভারি ও COD
                </dt>
                <dd className="text-[15px] text-[#1F2937] dark:text-slate-100 tabular-nums">
                  {freeThreshold > 0 ? `৳${toBnDigits(freeThreshold)}+ ফ্রি · ` : ''}COD চালু
                </dd>
              </div>
              <div className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <dt className="text-[14px] font-medium text-[#6B7280] dark:text-slate-400">
                  সাপোর্ট
                </dt>
                <dd className="text-[15px] text-[#1F2937] dark:text-slate-100 tabular-nums break-all">
                  {storeChannels.whatsappNumber}
                </dd>
              </div>
            </dl>
          </CollapsiblePanel>
        </section>

        {/* 5. Danger Zone — Closed row at the very bottom, quiet red text, NO pink box */}
        <section
          ref={(el) => {
            sectionRefs.current.danger = el;
          }}
          className={cardCls}
        >
          <button
            id="chatbot-danger-trigger"
            type="button"
            aria-expanded={openAccordion === 'danger'}
            aria-controls="chatbot-danger-panel"
            data-testid="chatbot-danger-trigger"
            onClick={() => toggleAccordion('danger')}
            className="w-full min-h-[52px] px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#FAF8F4] dark:hover:bg-slate-800/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-500/35"
          >
            <span className="text-[15px] font-medium text-rose-700 dark:text-rose-400 leading-[1.4]">
              টেস্ট ডেটা মুছুন
            </span>
            <ChevronDown
              className={`w-4 h-4 text-[#6B7280] transition-transform duration-200 motion-reduce:transition-none ${
                openAccordion === 'danger' ? 'rotate-180 text-rose-600' : ''
              }`}
            />
          </button>

          <CollapsiblePanel
            open={openAccordion === 'danger'}
            panelId="chatbot-danger-panel"
            labelledBy="chatbot-danger-trigger"
          >
            <div className="border-t border-[#E7E2D9] dark:border-slate-800 px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-[14px] text-[#1F2937] dark:text-slate-200 tabular-nums leading-[1.5]">
                কথোপকথন {toBnDigits(testDataCounts.conversations)}টি · মেমরি{' '}
                {toBnDigits(testDataCounts.memories)}টি · উত্তর হয়নি{' '}
                {toBnDigits(testDataCounts.unanswered)}টি
              </div>
              <button
                type="button"
                disabled={totalBotTestItems === 0 || purgingTestData}
                data-testid="chatbot-purge-btn"
                onClick={() => setConfirmPurgeOpen(true)}
                className="min-h-[44px] px-4 rounded-[10px] bg-rose-600 hover:bg-rose-700 text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-45 tabular-nums"
              >
                <Trash2 className="w-4 h-4" />
                <span>সব টেস্ট ডেটা মুছুন ({toBnDigits(totalBotTestItems)})</span>
              </button>
            </div>
          </CollapsiblePanel>
        </section>
      </div>

      {/* 6. ONE STICKY SAVE BAR (only appears when dirty, saving, or brief success state) */}
      {showSaveBar && (
        <div
          data-testid="chatbot-sticky-save-bar"
          className="sticky bottom-0 z-20 mt-4 px-4 sm:px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] rounded-[12px] border border-[#E5E7EB] dark:border-slate-800 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-xs shadow-[0_-4px_16px_rgba(15,23,42,0.06)]"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 text-[13.5px] font-medium flex items-center gap-2 truncate">
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#0F766E] shrink-0" />
                  <span className="text-[#1F2937] dark:text-slate-100 truncate">সংরক্ষণ হচ্ছে...</span>
                </>
              ) : justSaved && !isDirty ? (
                <>
                  <Check className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                  <span className="text-[#0F766E] dark:text-teal-400 truncate">সংরক্ষিত</span>
                </>
              ) : (
                <>
                  <span aria-hidden="true" className="w-2 h-2 rounded-full bg-[#F2A007] shrink-0" />
                  <span className="text-[#1F2937] dark:text-slate-100 truncate">পরিবর্তন আছে</span>
                </>
              )}
            </div>

            {isDirty && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isSaving}
                  data-testid="chatbot-cancel-changes-btn"
                  onClick={handleCancelAll}
                  className="min-h-[44px] sm:min-h-[40px] px-4 rounded-[10px] border border-[#DDD6C9] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#FAF8F4] dark:hover:bg-slate-700 text-[#1F2937] dark:text-slate-100 text-[14px] font-medium cursor-pointer disabled:opacity-45 whitespace-nowrap"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  data-testid="chatbot-save-changes-btn"
                  onClick={() => void handleUnifiedSave()}
                  className="min-h-[44px] sm:min-h-[40px] px-5 rounded-[10px] bg-[#0F766E] hover:bg-[#0D625B] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                >
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>সংরক্ষণ করুন</span>
                </button>
              </div>
            )}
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
            className="w-full max-w-md rounded-[14px] bg-white dark:bg-[#111827] border border-[#E7E2D9] dark:border-slate-800 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E7E2D9] dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold text-[#1F2937] dark:text-white">
                টেস্ট ডেটা মুছবেন?
              </h3>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => setConfirmPurgeOpen(false)}
                className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#1F2937] dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-[14px] text-[#1F2937] dark:text-slate-200 leading-[1.5]">
              <dl className="divide-y divide-[#E7E2D9] dark:divide-slate-800 border-y border-[#E7E2D9] dark:border-slate-800 tabular-nums">
                <div className="py-2.5 flex items-center justify-between">
                  <dt className="text-[#6B7280] dark:text-slate-400">কথোপকথন</dt>
                  <dd className="font-medium">{toBnDigits(testDataCounts.conversations)}টি</dd>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <dt className="text-[#6B7280] dark:text-slate-400">মেমরি</dt>
                  <dd className="font-medium">{toBnDigits(testDataCounts.memories)}টি</dd>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <dt className="text-[#6B7280] dark:text-slate-400">উত্তর হয়নি</dt>
                  <dd className="font-medium">{toBnDigits(testDataCounts.unanswered)}টি</dd>
                </div>
              </dl>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmPurgeOpen(false)}
                  className="min-h-[42px] px-4 rounded-[10px] border border-[#DDD6C9] dark:border-slate-700 text-[14px] font-medium text-[#1F2937] dark:text-slate-200 cursor-pointer"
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
                  className="min-h-[42px] px-4 rounded-[10px] bg-rose-600 hover:bg-rose-700 text-white text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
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
            className="w-full max-w-md rounded-[14px] bg-white dark:bg-[#111827] border border-[#E7E2D9] dark:border-slate-800 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E7E2D9] dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold text-[#1F2937] dark:text-white">
                ডিফল্টে রিসেট করবেন?
              </h3>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => setConfirmResetTabOpen(false)}
                className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#1F2937] dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-[14px] text-[#1F2937] dark:text-slate-200 leading-[1.5]">
              <p>এই ট্যাবের লেখা ডিফল্ট টেমপ্লেটে ফিরে যাবে।</p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmResetTabOpen(false)}
                  className="min-h-[42px] px-4 rounded-[10px] border border-[#DDD6C9] dark:border-slate-700 text-[14px] font-medium text-[#1F2937] dark:text-slate-200 cursor-pointer"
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
                  className="min-h-[42px] px-4 rounded-[10px] bg-[#0F766E] hover:bg-[#0D625B] text-white text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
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
