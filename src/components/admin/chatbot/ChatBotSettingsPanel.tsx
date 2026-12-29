import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Phone,
  PlugZap,
  PowerOff,
  RotateCcw,
  Save,
  ShieldCheck,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiBrainConfig,
  ChatBotProfileConfig,
  ChatBotProfileTemplateTabs,
  ChatBotWorkingHoursConfig,
  Product,
  SiteSettings,
} from '../../../types';
import { resolveStoreProfileChannels } from '../../../lib/chatBotBrainEngine';
import {
  AI_ENGINE_LIST,
  DEFAULT_ENGINE_TEMPLATE_TABS,
  getEngineMeta,
} from '../../../lib/aiEngineRegistry';
import {
  saveAiAssistantProviderKey,
  testAiAssistantConnection,
  type AiProviderKeyStatus,
} from '../../../lib/chatBotApiClient';
import { IntegrationLogo } from '../integrations/IntegrationLogo';
import { readXadikHandshakeSnapshot } from '../../../lib/aiStatusSnapshot';

export interface ChatBotSettingsDraft {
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

interface ChatBotSettingsPanelProps {
  brains: AiBrainConfig[];
  aiKeyStatuses?: Record<string, AiProviderKeyStatus>;
  siteSettings: SiteSettings;
  products?: Product[];
  draft: ChatBotSettingsDraft;
  onChangeDraft: (updater: (prev: ChatBotSettingsDraft) => ChatBotSettingsDraft) => void;
  hasUnsavedChanges: boolean;
  saving: boolean;
  lastSavedAt?: string;
  onSaveAll: () => Promise<void>;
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

function formatBnDateTime(iso?: string | null): string {
  if (!iso) return 'এখনো নয়';
  try {
    return new Date(iso).toLocaleString('bn-BD', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const ChatBotSettingsPanel: React.FC<ChatBotSettingsPanelProps> = ({
  brains,
  aiKeyStatuses = {},
  siteSettings,
  products = [],
  draft,
  onChangeDraft,
  hasUnsavedChanges,
  saving,
  lastSavedAt,
  onSaveAll,
  onNavigateToIntegration,
  onRefreshOverview,
  testDataCounts,
  purgingTestData,
  onPurgeAllTestData,
  onActivateEngine,
  activatingEngineId,
}) => {
  const storeChannels = useMemo(() => resolveStoreProfileChannels(siteSettings), [siteSettings]);
  const [confirmPurgeOpen, setConfirmPurgeOpen] = useState(false);
  const [confirmResetTabOpen, setConfirmResetTabOpen] = useState(false);

  // Merge exact 8-engine list with live backend status + key statuses
  const allEightEngines: AiBrainConfig[] = useMemo(() => {
    const hasServerActive = brains.some((b) => b.isActive);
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
          model: 'off',
          models: ['off'],
          isConnected: true,
          isOff: true,
          isActive: isActive || draft.aiBotEnabled === false && !brains.some((b) => b.isActive && !b.isOff),
          canActivate: true,
          hasKey: false,
          configured: true,
          keyStatus: 'off',
          maskedKey: '',
          isBuiltIn: false,
          lastTestedAt: found?.lastTestedAt,
          lastTestOk: true,
          lastTestMessage: 'চ্যাটবট বন্ধ মোড (স্টোরফ্রন্ট বাবল লুকানো থাকবে)',
          createdAt: found?.createdAt || '',
          updatedAt: found?.updatedAt || '',
        };
      }

      const hasKey = Boolean(found?.hasKey || ks?.configured);
      const isConnected = spec.isWidget
        ? Boolean(found?.isConnected)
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
        botOnline: found?.botOnline,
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

  const [selectedBrainId, setSelectedBrainId] = useState<string>(
    activeEngine?.id || 'brain-kenax-default'
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  // Per-engine API key / endpoint / model draft inputs (stored locally until Save & Test)
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [endpointDrafts, setEndpointDrafts] = useState<Record<string, string>>({});
  const [modelDrafts, setModelDrafts] = useState<Record<string, string>>({});
  const [testingBrainId, setTestingBrainId] = useState<string | null>(null);
  const [inlineFeedback, setInlineFeedback] = useState<
    Record<string, { ok: boolean; text: string; testedAt?: string }>
  >({});
  const [activeInstructionTab, setActiveInstructionTab] =
    useState<InstructionTabKey>('greeting');
  const [previewTemplateOpen, setPreviewTemplateOpen] = useState(false);

  useEffect(() => {
    if (!allEightEngines.some((e) => e.id === selectedBrainId) && activeEngine?.id) {
      setSelectedBrainId(activeEngine.id);
    }
  }, [allEightEngines, selectedBrainId, activeEngine?.id]);

  const selectedEngine =
    allEightEngines.find((e) => e.id === selectedBrainId) || activeEngine || allEightEngines[0];
  const selectedSpec = getEngineMeta(selectedEngine?.provider || selectedEngine?.id);

  const selectedProfile: ChatBotProfileConfig = useMemo(() => {
    const existing = selectedEngine ? draft.aiBotProfiles[selectedEngine.id] : undefined;
    const isSelectedActive = selectedEngine?.id === activeEngine?.id;
    return {
      brainId: selectedEngine?.id || '',
      model:
        existing?.model ||
        modelDrafts[selectedEngine?.id || ''] ||
        selectedEngine?.model ||
        selectedSpec.defaultModel,
      botNameOverride:
        existing?.botNameOverride ??
        (isSelectedActive ? draft.aiBotName : ''),
      greeting:
        existing?.greeting ??
        (isSelectedActive
          ? draft.aiBotWelcomeMessage
          : 'আসসালামু আলাইকুম! কীভাবে সাহায্য করতে পারি?'),
      personaPrompt:
        existing?.personaPrompt ??
        (isSelectedActive ? draft.aiBotPrompt : ''),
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
        ...DEFAULT_ENGINE_TEMPLATE_TABS,
        ...(existing?.templateTabs || {}),
      },
      customised: existing?.customised,
      updatedAt: existing?.updatedAt,
    };
  }, [
    selectedEngine,
    selectedSpec.defaultModel,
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
    if (!selectedEngine) return;
    const isEditingActive = selectedEngine.id === activeEngine?.id;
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
          ? { aiBotName: patch.botNameOverride || prev.aiBotName }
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

  const handleSaveAndTestEngineKey = async () => {
    if (!selectedEngine || selectedSpec.isOff || selectedSpec.isWidget) return;
    const brainId = selectedEngine.id;
    const chosenModel =
      modelDrafts[brainId] || selectedProfile.model || selectedEngine.model || selectedSpec.defaultModel;
    const rawKey = (keyInputs[brainId] || '').trim();
    const customUrl = (endpointDrafts[brainId] ?? selectedEngine.baseUrl ?? '').trim();

    if (!rawKey && !selectedEngine.hasKey && selectedSpec.requiresKey) {
      setInlineFeedback((prev) => ({
        ...prev,
        [brainId]: { ok: false, text: 'আগে API Key দিন, তারপর সেভ ও টেস্ট করুন।' },
      }));
      return;
    }

    setTestingBrainId(brainId);
    setInlineFeedback((prev) => {
      const next = { ...prev };
      delete next[brainId];
      return next;
    });

    try {
      if (rawKey || customUrl || chosenModel !== selectedEngine.model) {
        if (rawKey || selectedEngine.hasKey || !selectedSpec.requiresKey) {
          const saveRes = await saveAiAssistantProviderKey({
            provider: selectedSpec.frontendKey,
            model: chosenModel,
            apiKey: rawKey || undefined,
            customApiEndpoint: selectedSpec.key === 'custom' ? customUrl || undefined : undefined,
          });
          if (!saveRes.ok) {
            setInlineFeedback((prev) => ({
              ...prev,
              [brainId]: {
                ok: false,
                text: saveRes.error || 'API কী সংরক্ষণ ব্যর্থ হয়েছে',
              },
            }));
            return;
          }
          if (rawKey) {
            setKeyInputs((prev) => ({ ...prev, [brainId]: '' }));
            setShowKeys((prev) => ({ ...prev, [brainId]: false }));
          }
        }
      }

      const testRes = await testAiAssistantConnection({
        provider: selectedSpec.frontendKey,
        model: chosenModel,
        customApiEndpoint: selectedSpec.key === 'custom' ? customUrl || undefined : undefined,
      });

      setInlineFeedback((prev) => ({
        ...prev,
        [brainId]: {
          ok: testRes.ok,
          text: testRes.message,
          testedAt: testRes.lastTestedAt || new Date().toISOString(),
        },
      }));
      if (onRefreshOverview) {
        await onRefreshOverview();
      }
    } catch (err: any) {
      setInlineFeedback((prev) => ({
        ...prev,
        [brainId]: {
          ok: false,
          text: err?.message || 'কানেকশন টেস্ট ব্যর্থ হয়েছে',
        },
      }));
    } finally {
      setTestingBrainId(null);
    }
  };

  const handleActivateClick = async (engine: AiBrainConfig) => {
    const spec = getEngineMeta(engine.provider || engine.id);
    const chosenModel =
      modelDrafts[engine.id] ||
      draft.aiBotProfiles[engine.id]?.model ||
      engine.model ||
      spec.defaultModel;

    if (spec.requiresKey && !engine.hasKey) {
      setSelectedBrainId(engine.id);
      setInlineFeedback((prev) => ({
        ...prev,
        [engine.id]: {
          ok: false,
          text: 'আগে API Key দিন। কী সংরক্ষণ না করে এই ইঞ্জিন সক্রিয় করা যাবে না।',
        },
      }));
      if (window.innerWidth < 1024) setMobileDetailOpen(true);
      return;
    }

    if (spec.isWidget && !engine.isConnected) {
      setSelectedBrainId(engine.id);
      setInlineFeedback((prev) => ({
        ...prev,
        [engine.id]: {
          ok: false,
          text: 'আগে XADIK connect করুন। Integrations → XADIK AI থেকে কানেক্ট করার পর এটি সক্রিয় করুন।',
        },
      }));
      if (window.innerWidth < 1024) setMobileDetailOpen(true);
      return;
    }

    if (onActivateEngine) {
      const outcome = await onActivateEngine(spec.key, chosenModel);
      if (outcome && !outcome.ok && outcome.message) {
        setSelectedBrainId(engine.id);
        setInlineFeedback((prev) => ({
          ...prev,
          [engine.id]: { ok: false, text: outcome.message || 'সক্রিয় করা যায়নি' },
        }));
      }
    }
  };

  const activeSpec = getEngineMeta(activeEngine?.provider || activeEngine?.id);
  const isActiveOff = Boolean(activeSpec.isOff || activeEngine?.isOff);
  const isActiveXadik = activeSpec.key === 'xadik_ai';
  const totalBotTestItems =
    testDataCounts.conversations + testDataCounts.unanswered + testDataCounts.memories;

  const insideFee = Number(siteSettings.deliveryCharges?.insideDhaka ?? 60);
  const outsideFee = Number(siteSettings.deliveryCharges?.outsideDhaka ?? 120);
  const freeThreshold = siteSettings.deliverySettings?.isFreeDeliveryEnabled
    ? Number(siteSettings.deliverySettings?.freeDeliveryThreshold || 0)
    : 0;

  // Compute current selected tab template text
  const currentTabText =
    selectedProfile.templateTabs?.[activeInstructionTab] ??
    DEFAULT_ENGINE_TEMPLATE_TABS[activeInstructionTab];

  const renderDetailEditorContent = (isModalView: boolean) => {
    if (!selectedEngine) return null;
    const brainId = selectedEngine.id;
    const isSelectedActive = Boolean(activeEngine?.id === brainId);
    const isActivating = activatingEngineId === brainId;
    const isTesting = testingBrainId === brainId;
    const feedback = inlineFeedback[brainId];
    const chosenModel =
      modelDrafts[brainId] || selectedProfile.model || selectedEngine.model || selectedSpec.defaultModel;
    const lastTestOk =
      feedback !== undefined ? feedback.ok : selectedEngine.lastTestOk;
    const lastTestedAt = feedback?.testedAt || selectedEngine.lastTestedAt;
    const lastTestMessage = feedback?.text || selectedEngine.lastTestMessage;

    return (
      <div className="space-y-4">
        {/* Engine Identity Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <IntegrationLogo id={selectedSpec.logoId} name={selectedSpec.label} size={40} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-[16px] font-bold text-slate-900 dark:text-white truncate">
                  {selectedSpec.labelBn}
                </h3>
                {isSelectedActive && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-[12px] font-semibold border ${
                      selectedSpec.isOff
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                    }`}
                  >
                    {selectedSpec.isOff ? 'বন্ধ চালু আছে' : 'বর্তমানে সক্রিয়'}
                  </span>
                )}
              </div>
              <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
                {selectedSpec.isOff
                  ? 'স্টোরফ্রন্ট চ্যাট বাবল ও AI উত্তর বন্ধ রাখার মোড'
                  : selectedSpec.isWidget
                    ? 'টু-ওয়ে কানেক্টেড স্টোরফ্রন্ট চ্যাটবট'
                    : selectedSpec.isBuiltIn
                      ? 'স্টোর রুলস ও ক্যাটালগ ভিত্তিক ইঞ্জিন'
                      : `API Key ভিত্তিক মডেল ইঞ্জিন · ${chosenModel}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSelectedActive || isActivating}
            onClick={() => void handleActivateClick(selectedEngine)}
            className={`min-h-[40px] px-4 rounded-lg text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-default transition-colors shrink-0 ${
              isSelectedActive
                ? 'bg-emerald-600 text-white'
                : selectedSpec.isOff
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-[#0F766E] hover:bg-[#0D625B] text-white'
            }`}
          >
            {isActivating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : selectedSpec.isOff ? (
              <PowerOff className="w-3.5 h-3.5" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>
              {isActivating
                ? 'সক্রিয় হচ্ছে...'
                : isSelectedActive
                  ? 'সক্রিয় (Active)'
                  : selectedSpec.isOff
                    ? 'চ্যাটবট বন্ধ (OFF) করুন'
                    : `${selectedSpec.shortLabel} সক্রিয় করুন`}
            </span>
          </button>
        </div>

        {/* Inline Feedback / Validation Error */}
        {feedback && (
          <div
            role="status"
            className={`px-3.5 py-2.5 rounded-2xl border text-[13px] font-medium flex items-start gap-2 ${
              feedback.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {feedback.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="break-words">{feedback.text}</span>
          </div>
        )}

        {/* Case A: OFF Engine */}
        {selectedSpec.isOff ? (
          <div className="p-4 rounded-2xl bg-[#FFF9EC] dark:bg-slate-800/70 border border-[#F2A007]/40 space-y-2.5 text-[13.5px] text-slate-800 dark:text-slate-200">
            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <PowerOff className="w-4 h-4 text-rose-600" />
              <span>চ্যাটবট সম্পূর্ণ বন্ধ মোড (OFF)</span>
            </div>
            <ul className="space-y-1.5 text-slate-700 dark:text-slate-300 text-[13px] list-disc pl-4">
              <li>স্টোরফ্রন্টের চ্যাট বাবল ও XADIK উইজেট সম্পূর্ণ লুকানো থাকবে।</li>
              <li>ক্রেতা কোনো স্বয়ংক্রিয় AI উত্তর পাবে না এবং কোনো বট অর্ডার তৈরি হবে না।</li>
              <li>XADIK সার্ভারে কোনো মেসেজ বা অর্ডার সিঙ্ক যাবে না।</li>
              <li>আগের কথোপকথন ও অর্ডার ইতিহাস অক্ষত থাকবে এবং অ্যাডমিন ইনবক্স ব্যবহার করা যাবে।</li>
            </ul>
          </div>
        ) : selectedSpec.isWidget ? (
          /* Case B: XADIK AI Engine */
          <div className="space-y-4">
            <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[13.5px] font-bold text-slate-900 dark:text-white">
                  XADIK AI স্টোর সংযোগ স্ট্যাটাস
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md border text-[12px] font-semibold ${
                    selectedEngine.isConnected
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {selectedEngine.isConnected
                    ? `সংযুক্ত (${selectedEngine.widgetId || 'Store'}) · ${
                        selectedEngine.botOnline ? 'Bot Online' : 'Offline'
                      }`
                    : 'সংযুক্ত নয়'}
                </span>
              </div>
              <p className="text-[13px] text-slate-600 dark:text-slate-400">
                XADIK AI সক্রিয় থাকলে ক্রেতার নতুন চ্যাট, মেমরি, সেটিংস ও বট অর্ডার KenaX ↔ XADIK দুই দিকেই সিঙ্ক হয়।
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {onNavigateToIntegration && (
                  <button
                    type="button"
                    onClick={onNavigateToIntegration}
                    className="min-h-[38px] px-3 rounded-lg border border-[#0F766E]/35 bg-white dark:bg-slate-900 text-[#0F766E] text-[13px] font-semibold cursor-pointer hover:bg-[#0F766E]/5"
                  >
                    Integrations → XADIK AI ম্যানেজ করুন
                  </button>
                )}
                <a
                  href="https://xadik-ai.web.app"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[13px] font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50"
                >
                  <span>XADIK Dashboard খুলুন</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        ) : (
          /* Case C: API-key or Built-in AI Engine */
          <div className="space-y-4 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
            {/* Latest 2 Model Chips */}
            <div>
              <label className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                মডেল নির্বাচন (সর্বশেষ ২টি)
              </label>
              <div className="grid grid-cols-2 gap-2">
                {selectedSpec.models.map((m) => {
                  const selected = chosenModel === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setModelDrafts((prev) => ({ ...prev, [brainId]: m }));
                        updateSelectedProfile({ model: m });
                      }}
                      className={`min-h-[40px] px-3 rounded-lg border text-[13px] font-mono font-semibold text-left truncate cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#0F766E] border-[#0F766E] text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-[#0F766E]/50'
                      }`}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Base URL (Muse AI / Custom Provider only) */}
            {selectedSpec.key === 'custom' && (
              <div>
                <label className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Custom API Base Endpoint (HTTPS)
                </label>
                <input
                  type="url"
                  value={endpointDrafts[brainId] ?? selectedEngine.baseUrl ?? ''}
                  onChange={(e) =>
                    setEndpointDrafts((prev) => ({ ...prev, [brainId]: e.target.value }))
                  }
                  placeholder="যেমন: https://api.example.com/v1"
                  className="w-full h-11 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[14px] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                />
              </div>
            )}

            {/* Masked API Key Input & inline Save + Test Connection */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-300">
                  API Key {selectedSpec.isBuiltIn ? '(ঐচ্ছিক ওভাররাইড)' : '*'}
                </label>
                {selectedEngine.hasKey ? (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[12px] font-mono font-semibold">
                    Key Saved · {selectedEngine.maskedKey || '••••'}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[12px] font-semibold">
                    {selectedSpec.isBuiltIn ? 'বিল্ট-ইন প্রস্তুত' : 'কী দেওয়া হয়নি'}
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showKeys[brainId] ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={keyInputs[brainId] || ''}
                    onChange={(e) =>
                      setKeyInputs((prev) => ({ ...prev, [brainId]: e.target.value }))
                    }
                    placeholder={
                      selectedEngine.hasKey
                        ? 'যেমন: আগের সংরক্ষিত কী রাখতে ঘরটি খালি রাখুন'
                        : 'যেমন: এখানে আপনার API Key পেস্ট করুন'
                    }
                    className="w-full h-11 pl-9 pr-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[14px] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setShowKeys((prev) => ({ ...prev, [brainId]: !prev[brainId] }))
                    }
                    aria-label="API Key দেখুন বা লুকান"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showKeys[brainId] ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  disabled={isTesting}
                  onClick={() => void handleSaveAndTestEngineKey()}
                  className="min-h-[44px] px-4 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {isTesting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <PlugZap className="w-4 h-4" />
                  )}
                  <span>সেভ ও কানেকশন টেস্ট</span>
                </button>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-slate-500 dark:text-slate-400">
                <span className="truncate">{selectedSpec.keyHint}</span>
                <span className="tabular-nums font-medium shrink-0">
                  শেষ টেস্ট: {formatBnDateTime(lastTestedAt)}{' '}
                  {lastTestOk === true
                    ? '(সফল)'
                    : lastTestOk === false
                      ? '(ব্যর্থ)'
                      : ''}
                </span>
              </div>
              {lastTestMessage && (
                <p className="mt-1 text-[12px] text-slate-600 dark:text-slate-400 break-words">
                  {lastTestMessage}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Unified Per-Engine Persona, Order Permission & 4 Tappable Default Instruction Tabs */}
        {!selectedSpec.isOff && (
          <div className="space-y-4 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="flex items-center justify-between gap-2 text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  <span>বটের ডিসপ্লে নাম</span>
                  {selectedSpec.key === 'xadik_ai' && (
                    <span className="text-[10.5px] font-semibold text-[#0F766E]">
                      XADIK থেকে আসছে
                    </span>
                  )}
                </label>
                {selectedSpec.key === 'xadik_ai' ? (
                  <div className="w-full h-11 px-3 rounded-lg border border-[#0F766E]/25 bg-[#0F766E]/5 text-[14px] text-slate-900 dark:text-white flex items-center gap-2">
                    <IntegrationLogo id="xadik_ai" name={selectedEngine?.name || 'XADIK AI'} size={20} />
                    <span className="font-semibold truncate">
                      {readXadikHandshakeSnapshot()?.botName || 'XADIK AI'}
                    </span>
                    <span className="ml-auto text-[10.5px] text-slate-500 shrink-0">Read-only</span>
                  </div>
                ) : (
                  <input
                    type="text"
                    value={selectedProfile.botNameOverride ?? ''}
                    onChange={(e) =>
                      updateSelectedProfile({ botNameOverride: e.target.value })
                    }
                    placeholder="যেমন: সাদিয়া — শপিং অ্যাসিস্ট্যান্ট"
                    className="w-full h-11 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[14px] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                  />
                )}
              </div>

              <div>
                <label className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  বটের ভাষা
                </label>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                  {[
                    { id: 'bn' as const, label: 'বাংলা' },
                    { id: 'en' as const, label: 'English' },
                    { id: 'both' as const, label: 'উভয়' },
                  ].map((opt) => {
                    const active = (selectedProfile.language || 'bn') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateSelectedProfile({ language: opt.id })}
                        className={`min-h-[34px] rounded-md text-[13px] font-semibold cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#0F766E] text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="min-h-[44px] flex items-center justify-between gap-2 px-3 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#FFF9EC]/70 dark:bg-slate-800/40 cursor-pointer">
                <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">
                  চ্যাটে অর্ডার নেবে (Pending)
                </span>
                <input
                  type="checkbox"
                  checked={selectedProfile.allowOrdering}
                  onChange={(e) =>
                    updateSelectedProfile({ allowOrdering: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer shrink-0"
                />
              </label>

              <label className="min-h-[44px] flex items-center justify-between gap-2 px-3 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 cursor-pointer">
                <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">
                  সঠিক স্টক সংখ্যা দেখাবে
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(selectedProfile.showExactStock)}
                  onChange={(e) =>
                    updateSelectedProfile({ showExactStock: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer shrink-0"
                />
              </label>
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                স্বাগত মেসেজ
              </label>
              <input
                type="text"
                value={selectedProfile.greeting ?? ''}
                onChange={(e) => updateSelectedProfile({ greeting: e.target.value })}
                placeholder="যেমন: আসসালামু আলাইকুম! কীভাবে সাহায্য করতে পারি?"
                className="w-full h-11 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[14px] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
              />
            </div>

            {/* 4 Tappable Bangla Instruction Tabs ("ট্যাব দিলে লেখা যায়") */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-2.5 bg-white dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[13.5px] font-bold text-slate-900 dark:text-white">
                  <FileText className="w-4 h-4 text-[#0F766E]" />
                  <span>বটের নির্দেশনা টেমপ্লেট (ট্যাব দিলে লেখা যায়)</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewTemplateOpen((v) => !v)}
                    className="h-7 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 inline-flex items-center gap-1 text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#0F766E] hover:text-[#0F766E] cursor-pointer transition-colors"
                  >
                    {previewTemplateOpen ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{previewTemplateOpen ? 'প্রিভিউ লুকান' : 'প্রিভিউ'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="template-reset-btn"
                    onClick={() => setConfirmResetTabOpen(true)}
                    className="h-7 px-2.5 rounded-md border border-[#0F766E]/35 bg-[#0F766E]/5 text-[#0F766E] hover:bg-[#0F766E]/10 inline-flex items-center gap-1 text-[11.5px] font-semibold cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>ডিফল্ট রিসেট</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {INSTRUCTION_TABS.map((tab) => {
                  const isCurrent = activeInstructionTab === tab.key;
                  const tabCustomised =
                    (
                      selectedProfile.templateTabs?.[tab.key] ??
                      DEFAULT_ENGINE_TEMPLATE_TABS[tab.key]
                    ).trim() !== DEFAULT_ENGINE_TEMPLATE_TABS[tab.key].trim();
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveInstructionTab(tab.key)}
                      className={`min-h-[36px] px-3 rounded-lg border text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        isCurrent
                          ? 'bg-[#0F766E] border-[#0F766E] text-white'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-[#0F766E]/40'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {tabCustomised && (
                        <span
                          className={`text-[11px] px-1.5 py-0.5 rounded ${
                            isCurrent
                              ? 'bg-white/20 text-white'
                              : 'bg-[#FFF9EC] text-amber-800 border border-[#F2A007]/40'
                          }`}
                        >
                          কাস্টমাইজড
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <textarea
                rows={3}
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
                placeholder="যেমন: ক্রেতাকে ধন্যবাদ দিয়ে সহজ ভাষায় উত্তর দিন..."
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[14px] text-slate-900 dark:text-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
              />
              {previewTemplateOpen && (
                <div className="rounded-lg bg-[#FFF9EC] border border-[#F2A007]/40 p-3 space-y-1">
                  <div className="text-[12px] font-bold text-amber-900">
                    ক্রেতার কাছে যেভাবে দেখাবে (প্রিভিউ)
                  </div>
                  <p className="text-xs text-slate-800 whitespace-pre-line leading-relaxed">
                    {currentTabText
                      .replace(/\{botName\}/g, selectedProfile.botNameOverride || draft.aiBotName || 'KenaX AI')
                      .replace(/\{shopName\}/g, siteSettings.siteName || 'KenaX BD')
                      .trim() || 'কোনো লেখা নেই'}
                  </p>
                </div>
              )}
              <p className="text-[12px] text-slate-500">
                পরিবর্তন সংরক্ষণ করতে নিচের &ldquo;সব সেটিংস সংরক্ষণ করুন&rdquo; বাটনে ক্লিক করুন।
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-300">
                  এই ইঞ্জিনের অতিরিক্ত পার্সোনা নির্দেশনা
                </label>
                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#0F766E]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>সিস্টেম গার্ডরেইল চালু</span>
                </span>
              </div>
              <textarea
                rows={4}
                value={selectedProfile.personaPrompt ?? ''}
                onChange={(e) =>
                  updateSelectedProfile({ personaPrompt: e.target.value, customised: true })
                }
                placeholder="যেমন: আমাদের দোকানের নিজস্ব সুর, পণ্যের বিশেষ গুরুত্ব বা ছাড়ের নিয়ম লিখুন..."
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[14px] text-slate-900 dark:text-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
              />
            </div>
          </div>
        )}

        {isModalView && (
          <div className="sticky bottom-0 pt-3 pb-1 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setMobileDetailOpen(false)}
              className="min-h-[44px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-[14px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              বন্ধ করুন
            </button>
            <button
              type="button"
              disabled={!hasUnsavedChanges || saving}
              onClick={async () => {
                await onSaveAll();
                setMobileDetailOpen(false);
              }}
              className="min-h-[44px] px-5 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>সংরক্ষণ করুন</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Active Engine Summary + Truthful Single Save Bar */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <IntegrationLogo id={activeSpec.logoId} name={activeSpec.label} size={38} />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[13.5px] font-bold text-slate-900 dark:text-white">
                এখন active: {activeSpec.labelBn}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md border text-[12px] font-semibold ${
                  isActiveOff
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : isActiveXadik
                      ? activeEngine?.isConnected
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                }`}
              >
                {isActiveOff
                  ? 'স্টোরফ্রন্ট বন্ধ (OFF)'
                  : isActiveXadik
                    ? activeEngine?.botOnline
                      ? 'XADIK অনলাইন · টু-ওয়ে সিঙ্ক'
                      : 'XADIK সক্রিয়'
                    : 'সক্রিয় · KenaX লোকাল'}
              </span>
            </div>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5">
              {isActiveOff
                ? 'ক্রেতার স্ক্রিনে কোনো চ্যাট বাবল বা বট দেখাবে না; ইনবক্স মানব সহায়তার জন্য চালু আছে।'
                : isActiveXadik
                  ? 'নতুন মেসেজ, মেমরি, সেটিংস ও বট অর্ডার KenaX ↔ XADIK দুই দিকেই সিঙ্ক হবে।'
                  : 'মেসেজ ও অর্ডার শুধু KenaX-এ সংরক্ষিত থাকবে (XADIK-এ যাবে না)।'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {saving ? (
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#0F766E] bg-[#0F766E]/10 px-2.5 py-1.5 rounded-lg">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>সংরক্ষণ হচ্ছে...</span>
            </span>
          ) : hasUnsavedChanges ? (
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-amber-800 bg-[#FFF9EC] border border-[#F2A007]/40 px-2.5 py-1.5 rounded-lg">
              <AlertTriangle className="w-3.5 h-3.5 text-[#F2A007]" />
              <span>অসংরক্ষিত পরিবর্তন আছে</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#0F766E] bg-[#0F766E]/10 px-2.5 py-1.5 rounded-lg tabular-nums">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {lastSavedAt
                  ? `সংরক্ষিত · ${formatBnDateTime(lastSavedAt)}`
                  : 'সংরক্ষিত · প্রস্তুত'}
              </span>
            </span>
          )}

          <button
            type="button"
            disabled={!hasUnsavedChanges || saving}
            onClick={onSaveAll}
            className="min-h-[42px] px-4 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 transition-colors"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>সেটিংস সংরক্ষণ করুন</span>
          </button>
        </div>
      </div>

      {/* Unified 8-Engine Selector + Integrated Detail Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] gap-5 items-start">
        {/* Left: All 8 Engines Grid (in exact required order) */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[14.5px] font-bold text-slate-900 dark:text-white">
                চ্যাটবট ইঞ্জিন নির্বাচন (৮টি মোড — একটিই সক্রিয় থাকে)
              </h2>
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                যেকোনো ইঞ্জিনে ক্লিক করে কী, মডেল ও নির্দেশনা সম্পাদনা করুন (সক্রিয় না করেও এডিট করা যায়)।
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {allEightEngines.map((engine) => {
              const spec = getEngineMeta(engine.provider || engine.id);
              const isSelected = selectedEngine?.id === engine.id;
              const isCurrentActive = Boolean(activeEngine?.id === engine.id);
              const isActivating = activatingEngineId === engine.id;
              const chosenModel =
                modelDrafts[engine.id] ||
                draft.aiBotProfiles[engine.id]?.model ||
                engine.model ||
                spec.defaultModel;

              const keyStatusLabel = spec.isOff
                ? 'বন্ধ মোড'
                : spec.isWidget
                  ? engine.isConnected
                    ? `সংযুক্ত · ${engine.botOnline ? 'Online' : 'Offline'}`
                    : 'সংযুক্ত নয়'
                  : engine.hasKey
                    ? `Saved ${engine.maskedKey || '••••'}`
                    : spec.isBuiltIn
                      ? 'বিল্ট-ইন প্রস্তুত'
                      : 'কী নেই';

              const statusBadgeCls = spec.isOff
                ? 'bg-slate-100 text-slate-700 border-slate-200'
                : engine.isConnected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200';

              return (
                <div
                  key={engine.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setSelectedBrainId(engine.id);
                    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                      setMobileDetailOpen(true);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedBrainId(engine.id);
                      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                        setMobileDetailOpen(true);
                      }
                    }
                  }}
                  className={`p-4 sm:p-5 rounded-2xl border text-left cursor-pointer transition-colors space-y-2.5 ${
                    isSelected
                      ? 'border-[#0F766E] ring-1 ring-[#0F766E]/25 bg-[#FFF9EC]/45 dark:bg-slate-800/70'
                      : spec.isOff
                        ? 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 hover:border-slate-300'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <IntegrationLogo id={spec.logoId} name={spec.label} size={32} />
                      <div className="min-w-0">
                        <div className="text-[14px] font-bold text-slate-900 dark:text-white truncate">
                          {spec.labelBn}
                        </div>
                        <div className="text-[12px] text-slate-500 font-mono truncate">
                          {spec.isOff ? 'bubble_hidden' : chosenModel}
                        </div>
                      </div>
                    </div>

                    {isCurrentActive ? (
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10.5px] font-bold shrink-0 ${
                          spec.isOff
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-[#0F766E] text-white border-[#0F766E]'
                        }`}
                      >
                        Active
                      </span>
                    ) : (
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10.5px] font-semibold shrink-0 ${statusBadgeCls}`}
                      >
                        {keyStatusLabel}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[12px] text-slate-500 dark:text-slate-400 truncate">
                      {isCurrentActive
                        ? spec.isOff
                          ? 'স্টোরফ্রন্ট বন্ধ আছে'
                          : 'এখন উত্তর দিচ্ছে'
                        : keyStatusLabel}
                    </span>

                    <button
                      type="button"
                      disabled={isCurrentActive || isActivating}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleActivateClick(engine);
                      }}
                      className={`min-h-[34px] px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer disabled:cursor-default transition-colors shrink-0 ${
                        isCurrentActive
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : spec.isOff
                            ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
                            : engine.isConnected
                              ? 'bg-[#0F766E] hover:bg-[#0D625B] text-white'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                      }`}
                    >
                      {isActivating
                        ? 'চালু হচ্ছে...'
                        : isCurrentActive
                          ? 'সক্রিয়'
                          : spec.isOff
                            ? 'বন্ধ করুন'
                            : 'সক্রিয় করুন'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right (Desktop): Integrated Detail Panel */}
        <div className="hidden lg:block rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          {renderDetailEditorContent(false)}
        </div>
      </div>

      {/* Shared Live Shop Facts + Working Hours */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Read-Only Shared Live Shop Facts Card */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4 text-[#0F766E]" />
              <h2 className="text-[14px] font-bold text-slate-900 dark:text-white">
                দোকানের লাইভ তথ্য (সব ইঞ্জিন এক সাথে পড়ে)
              </h2>
            </div>
            <span className="px-2 py-0.5 rounded-md bg-[#FFF9EC] border border-[#F2A007]/40 text-[12px] font-semibold text-amber-800">
              শুধু দেখার জন্য
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-[13px]">
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 text-[12px]">লাইভ পণ্য</div>
              <div className="font-bold text-slate-900 dark:text-white text-[14px] tabular-nums mt-0.5">
                {products.length}টি পণ্য
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 text-[12px]">ডেলিভারি চার্জ</div>
              <div className="font-bold text-slate-900 dark:text-white text-[13.5px] tabular-nums mt-0.5">
                ঢাকা ৳{insideFee} · বাইরে ৳{outsideFee}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 text-[12px]">ফ্রি ডেলিভারি ও COD</div>
              <div className="font-semibold text-slate-800 dark:text-slate-200 text-[13px] mt-0.5">
                {freeThreshold > 0 ? `৳${freeThreshold}+ অর্ডারে ফ্রি · ` : ''}COD চালু আছে
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 text-[12px]">সাপোর্ট চ্যানেল</div>
              <div className="font-semibold text-slate-800 dark:text-slate-200 text-[13px] truncate mt-0.5 flex items-center gap-1">
                <Phone className="w-3 h-3 text-[#0F766E] shrink-0" />
                <span className="truncate">{storeChannels.whatsappNumber}</span>
              </div>
            </div>
          </div>

          <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
            দাম, স্টক, ডেলিভারি চার্জ ও কাস্টমার মেমরি (ফোন নম্বর ভিত্তিক) স্টোর সেটিংস থেকে সরাসরি পড়া হয় — প্রতিটি বটে আলাদা করে লিখতে হয় না।
          </p>
        </div>

        {/* Working Hours Card */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#0F766E]" />
              <h2 className="text-[14px] font-bold text-slate-900 dark:text-white">কাজের সময়</h2>
            </div>

            <label className="min-h-[36px] inline-flex items-center gap-2 cursor-pointer">
              <span className="text-[13px] font-semibold text-slate-700 dark:text-slate-300">
                {draft.aiBotWorkingHours.enabled ? 'সময়সীমা চালু' : '২৪/৭ চালু'}
              </span>
              <input
                type="checkbox"
                checked={draft.aiBotWorkingHours.enabled}
                onChange={(e) =>
                  onChangeDraft((prev) => ({
                    ...prev,
                    aiBotWorkingHours: {
                      ...prev.aiBotWorkingHours,
                      enabled: e.target.checked,
                    },
                  }))
                }
                className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                শুরুর সময় (ঢাকা)
              </label>
              <input
                type="time"
                value={draft.aiBotWorkingHours.startTime}
                onChange={(e) =>
                  onChangeDraft((prev) => ({
                    ...prev,
                    aiBotWorkingHours: {
                      ...prev.aiBotWorkingHours,
                      startTime: e.target.value,
                    },
                  }))
                }
                className="w-full h-11 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[14px] text-slate-900 dark:text-white tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                শেষ সময় (ঢাকা)
              </label>
              <input
                type="time"
                value={draft.aiBotWorkingHours.endTime}
                onChange={(e) =>
                  onChangeDraft((prev) => ({
                    ...prev,
                    aiBotWorkingHours: {
                      ...prev.aiBotWorkingHours,
                      endTime: e.target.value,
                    },
                  }))
                }
                className="w-full h-11 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[14px] text-slate-900 dark:text-white tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              অফ-আওয়ার্স মেসেজ (WhatsApp: {storeChannels.whatsappNumber})
            </label>
            <textarea
              rows={2}
              value={draft.aiBotWorkingHours.offHoursMessage}
              onChange={(e) =>
                onChangeDraft((prev) => ({
                  ...prev,
                  aiBotWorkingHours: {
                    ...prev.aiBotWorkingHours,
                    offHoursMessage: e.target.value,
                  },
                }))
              }
              placeholder="যেমন: অফিস সময়ের পর আপনার নম্বর দিন, সকালেই যোগাযোগ করা হবে।"
              className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[14px] text-slate-900 dark:text-white"
            />
          </div>
        </div>
      </div>

      {/* Bottom Danger Zone — Purges ONLY ChatBot test records; NEVER deletes orders */}
      <div className="rounded-2xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-[14px] font-bold text-rose-900 dark:text-rose-200">
            Danger Zone — চ্যাটবট টেস্ট ডেটা মুছুন
          </h2>
          <p className="text-[13px] text-rose-700 dark:text-rose-300 tabular-nums">
            শুধু চ্যাটবটের টেস্ট কথোপকথন ({testDataCounts.conversations}টি), মেমরি ({testDataCounts.memories}টি) ও উত্তর না পাওয়া প্রশ্ন ({testDataCounts.unanswered}টি) মুছবে — কোনো অর্ডার কখনোই মুছবে না।
          </p>
        </div>

        <button
          type="button"
          disabled={totalBotTestItems === 0 || purgingTestData}
          onClick={() => setConfirmPurgeOpen(true)}
          className="min-h-[42px] px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[13.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-45 tabular-nums"
        >
          <Trash2 className="w-4 h-4" />
          <span>সব টেস্ট ডেটা মুছুন ({totalBotTestItems})</span>
        </button>
      </div>

      {/* Mobile Bottom Sheet Engine Detail Modal */}
      {mobileDetailOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-950/60 flex items-end justify-center">
          <div className="w-full max-h-[90dvh] rounded-t-2xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 overflow-y-auto p-4 pb-6">
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
              <span className="text-[13.5px] font-bold text-slate-900 dark:text-white">
                ইঞ্জিন সেটিংস ও কী কনফিগারেশন
              </span>
              <button
                type="button"
                onClick={() => setMobileDetailOpen(false)}
                className="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderDetailEditorContent(true)}
          </div>
        </div>
      )}

      {/* Confirm Purge Modal */}
      {confirmPurgeOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-[14px] font-bold text-slate-900 dark:text-white">
                চ্যাটবট টেস্ট ডেটা মুছবেন?
              </h3>
              <button
                type="button"
                onClick={() => setConfirmPurgeOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-[13.5px] text-slate-700 dark:text-slate-300">
              <div className="p-4 sm:p-5 rounded-2xl bg-rose-50 border border-rose-200 space-y-1 text-rose-900 tabular-nums">
                <div>• চ্যাটবট কথোপকথন: <strong>{testDataCounts.conversations}টি</strong></div>
                <div>• টেস্ট কাস্টমার মেমরি: <strong>{testDataCounts.memories}টি</strong></div>
                <div>• উত্তর না পাওয়া প্রশ্ন তালিকা: <strong>{testDataCounts.unanswered}টি</strong></div>
              </div>
              <p className="font-semibold text-[#0F766E]">
                গ্যারান্টি: স্টোরের কোনো অর্ডার, কাস্টমার বা হিসাব মোছা হবে না।
              </p>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmPurgeOpen(false)}
                  className="min-h-[40px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-[13.5px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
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
                  className="min-h-[40px] px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {purgingTestData && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>হ্যাঁ, {totalBotTestItems}টি চ্যাটবট ডেটা মুছুন</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {confirmResetTabOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setConfirmResetTabOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-[14.5px] font-bold text-slate-900 dark:text-white">
                টেমপ্লেট ডিফল্টে রিসেট করবেন?
              </h3>
              <button
                type="button"
                onClick={() => setConfirmResetTabOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-[13.5px] text-slate-700 dark:text-slate-300">
              <p>
                এই ট্যাবের নির্দেশনা KenaX-এর নিরাপদ ডিফল্ট টেমপ্লেটে ফিরিয়ে আনা হবে। সংরক্ষণ করতে পরে Save বাটনে ক্লিক করুন।
              </p>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmResetTabOpen(false)}
                  className="min-h-[40px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-[13.5px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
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
                  className="min-h-[40px] px-4 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>হ্যাঁ, রিসেট করুন</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
