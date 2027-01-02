import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  GripVertical,
  Instagram,
  Layers,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Route,
  SlidersHorizontal,
  Store,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { SiMessenger, SiWhatsapp } from 'react-icons/si';
import type {
  AiBrainConfig,
  AiChannelRoutingConfig,
  AiGlobalRoutingMode,
  AiRotationEngineKey,
  AiRoutingChannelKey,
  CustomAiEngineConfig,
  EngineEnabledMap,
} from '../../../types';
import type { AiProviderKeyStatus } from '../../../lib/chatBotApiClient';
import {
  deleteAiEngineConnection,
  testAiAssistantConnection,
  type AiAssistantProviderParam,
} from '../../../lib/chatBotApiClient';
import {
  AI_ROUTING_CHANNELS,
  addEngineToChannelPool,
  assignSingleEngineToChannel,
  buildUnifiedEnginesList,
  getCustomProviderMeta,
  moveOrderItem,
  normalizeAiChannelRouting,
  removeEngineFromChannelPool,
  removeEngineFromRouting,
  reorderChannelPoolEngine,
  setChannelAssignmentMode,
  switchGlobalRoutingMode,
  validateChannelEngineRouting,
  type UnifiedEngineItem,
} from '../../../lib/channelEngineRouting';
import {
  getRotationKeyForEngine,
  toBnDigits,
} from '../../../lib/aiEngineRotation';
import { readXadikHandshakeSnapshot } from '../../../lib/aiStatusSnapshot';
import { IntegrationLogo } from '../integrations/IntegrationLogo';
import { AddEditCustomEngineModal } from './AddEditCustomEngineModal';

interface EngineRoutingStudioSectionProps {
  brains: AiBrainConfig[];
  aiKeyStatuses?: Record<string, AiProviderKeyStatus>;
  engineCooldowns?: Record<string, number | string>;
  engineEnabled: EngineEnabledMap;
  customAiEngines: CustomAiEngineConfig[];
  aiChannelRouting?: AiChannelRoutingConfig;
  onUpdateCustomEnginesAndRouting: (next: {
    customAiEngines?: CustomAiEngineConfig[];
    aiChannelRouting?: AiChannelRoutingConfig;
  }) => void;
  onToggleCoreEngine?: (
    targetKey: AiRotationEngineKey,
    nextEnabled: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  togglingCoreKey?: AiRotationEngineKey | null;
  onDeleteCoreEngineConnection?: (
    providerKey: string
  ) => Promise<{ ok: boolean; error?: string; message?: string }>;
  onFocusCoreEngine?: (coreEngineId: string) => void;
  onRefreshOverview?: () => Promise<void>;
}

const CHANNEL_ICONS: Record<AiRoutingChannelKey, React.ReactNode> = {
  storefront: <Store className="w-4 h-4" />,
  messenger: <SiMessenger className="w-4 h-4" />,
  comments: <MessageSquare className="w-4 h-4" />,
  whatsapp: <SiWhatsapp className="w-4 h-4" />,
  instagram: <Instagram className="w-4 h-4" />,
};

const MODE_OPTIONS: Array<{
  value: AiGlobalRoutingMode;
  labelBn: string;
  descBn: string;
  icon: React.ReactNode;
}> = [
  {
    value: 'global',
    labelBn: 'গ্লোবাল রোটেশন',
    descBn: 'এক ক্রমে সব চ্যানেল · কোটা শেষ হলে পরেরটি',
    icon: <Route className="w-4 h-4" />,
  },
  {
    value: 'per_channel_single',
    labelBn: 'প্রতি চ্যানেলে ১টি',
    descBn: 'প্রতিটি চ্যানেলে আলাদা একক ইঞ্জিন',
    icon: <SlidersHorizontal className="w-4 h-4" />,
  },
  {
    value: 'per_channel_pool',
    labelBn: 'প্রতি চ্যানেলে পুল',
    descBn: 'চ্যানেলপ্রতি একাধিক ইঞ্জিন ও ব্যাকআপ ক্রম',
    icon: <Layers className="w-4 h-4" />,
  },
];

function statusDotClass(status: UnifiedEngineItem['status']): string {
  if (status === 'ready') return 'bg-emerald-500';
  if (status === 'cooldown') return 'bg-[#EA580C]';
  if (status === 'unconfigured') return 'bg-amber-500';
  return 'bg-slate-400';
}

function resolveProbePayload(engine: UnifiedEngineItem): {
  provider: AiAssistantProviderParam;
  model: string;
  providerType?: string;
  engineName?: string;
  customApiEndpoint?: string;
} {
  if (!engine.isCore) {
    return {
      provider: engine.id as AiAssistantProviderParam,
      model: engine.model,
      providerType: engine.providerType,
      engineName: engine.name,
      ...(engine.customApiEndpoint ? { customApiEndpoint: engine.customApiEndpoint } : {}),
    };
  }
  const coreProvider: AiAssistantProviderParam =
    engine.id === 'xadik_ai'
      ? 'xadik_ai'
      : engine.id === 'gemini'
        ? 'gemini'
        : 'kenax_default';
  return {
    provider: coreProvider,
    model: engine.model,
    engineName: engine.name,
  };
}

export const EngineRoutingStudioSection: React.FC<EngineRoutingStudioSectionProps> = ({
  brains,
  aiKeyStatuses = {},
  engineCooldowns,
  engineEnabled,
  customAiEngines,
  aiChannelRouting,
  onUpdateCustomEnginesAndRouting,
  onToggleCoreEngine,
  togglingCoreKey,
  onDeleteCoreEngineConnection,
  onFocusCoreEngine,
  onRefreshOverview,
}) => {
  const xadikSnapConnected = Boolean(readXadikHandshakeSnapshot()?.connected);

  const normalizedRouting = useMemo(
    () =>
      normalizeAiChannelRouting(aiChannelRouting, [
        { id: 'xadik_ai' },
        { id: 'gemini' },
        { id: 'kenax' },
        ...customAiEngines.map((e) => ({ id: e.id })),
      ]),
    [aiChannelRouting, customAiEngines]
  );

  const unifiedEngines = useMemo(
    () =>
      buildUnifiedEnginesList({
        brains,
        aiKeyStatuses,
        engineCooldowns,
        engineEnabled,
        customAiEngines,
        globalOrder: normalizedRouting.globalOrder,
        xadikSnapConnected,
      }),
    [
      brains,
      aiKeyStatuses,
      engineCooldowns,
      engineEnabled,
      customAiEngines,
      normalizedRouting.globalOrder,
      xadikSnapConnected,
    ]
  );

  const engineById = useMemo(
    () => new Map(unifiedEngines.map((e) => [e.id, e])),
    [unifiedEngines]
  );

  const validation = useMemo(
    () => validateChannelEngineRouting(normalizedRouting, unifiedEngines),
    [normalizedRouting, unifiedEngines]
  );

  // Modal & Action states
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomEngine, setEditingCustomEngine] =
    useState<CustomAiEngineConfig | null>(null);
  const [confirmDeleteEngine, setConfirmDeleteEngine] =
    useState<UnifiedEngineItem | null>(null);
  const [deletingEngine, setDeletingEngine] = useState(false);

  const [testingEngineId, setTestingEngineId] = useState<string | null>(null);
  const [testFeedbackMap, setTestFeedbackMap] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});
  const [studioNotice, setStudioNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Drag & drop state for global list and channel pools
  const [draggingGlobalIdx, setDraggingGlobalIdx] = useState<number | null>(null);
  const [draggingPoolItem, setDraggingPoolItem] = useState<{
    channel: AiRoutingChannelKey;
    index: number;
  } | null>(null);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setStudioNotice({ type, text });
    window.setTimeout(() => {
      setStudioNotice((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  };

  const handleSaveCustomEngine = (
    savedEngine: CustomAiEngineConfig,
    infoNotice?: string
  ) => {
    const exists = customAiEngines.some((e) => e.id === savedEngine.id);
    const nextCustomList = exists
      ? customAiEngines.map((e) => (e.id === savedEngine.id ? savedEngine : e))
      : [...customAiEngines, savedEngine];

    const nextRouting = normalizeAiChannelRouting(
      {
        ...normalizedRouting,
        globalOrder: exists
          ? normalizedRouting.globalOrder
          : [...normalizedRouting.globalOrder, savedEngine.id],
        updatedAt: new Date().toISOString(),
      },
      [
        { id: 'xadik_ai' },
        { id: 'gemini' },
        { id: 'kenax' },
        ...nextCustomList.map((e) => ({ id: e.id })),
      ]
    );

    onUpdateCustomEnginesAndRouting({
      customAiEngines: nextCustomList,
      aiChannelRouting: nextRouting,
    });

    if (infoNotice) {
      showNotice('err', infoNotice);
    } else {
      showNotice(
        'ok',
        exists
          ? `${savedEngine.name} আপডেট হয়েছে · পরিবর্তন স্থায়ী করতে "সেভ করুন" চাপুন`
          : `${savedEngine.name} যোগ হয়েছে · পরিবর্তন স্থায়ী করতে "সেভ করুন" চাপুন`
      );
    }
    if (onRefreshOverview) {
      void onRefreshOverview().catch(() => {});
    }
  };

  const handleToggleEngineSwitch = async (engine: UnifiedEngineItem) => {
    if (engine.isCore) {
      const rotKey = getRotationKeyForEngine(engine.id);
      if (rotKey && onToggleCoreEngine) {
        await onToggleCoreEngine(rotKey, !engine.enabled);
      }
      return;
    }

    const nextCustom = customAiEngines.map((ce) =>
      ce.id === engine.id
        ? { ...ce, enabled: !engine.enabled, updatedAt: new Date().toISOString() }
        : ce
    );
    onUpdateCustomEnginesAndRouting({ customAiEngines: nextCustom });
    showNotice(
      'ok',
      `${engine.name} ${!engine.enabled ? 'চালু' : 'বন্ধ'} করা হয়েছে`
    );
  };

  const handleMoveGlobalOrder = (fromIdx: number, toIdx: number) => {
    const nextOrder = moveOrderItem(normalizedRouting.globalOrder, fromIdx, toIdx);
    onUpdateCustomEnginesAndRouting({
      aiChannelRouting: {
        ...normalizedRouting,
        globalOrder: nextOrder,
        updatedAt: new Date().toISOString(),
      },
    });
  };

  const handleTestEngine = async (engine: UnifiedEngineItem) => {
    setTestingEngineId(engine.id);
    try {
      const res = await testAiAssistantConnection(resolveProbePayload(engine));
      setTestFeedbackMap((prev) => ({
        ...prev,
        [engine.id]: {
          ok: res.ok,
          text: `${res.message}${
            typeof res.latencyMs === 'number' && res.latencyMs > 0
              ? ` (${toBnDigits(res.latencyMs)}ms)`
              : ''
          }`,
        },
      }));
      if (!engine.isCore) {
        const nextCustom = customAiEngines.map((ce) =>
          ce.id === engine.id
            ? {
                ...ce,
                lastTestedAt: new Date().toISOString(),
                lastTestOk: res.ok,
                lastTestMessage: res.message,
              }
            : ce
        );
        onUpdateCustomEnginesAndRouting({ customAiEngines: nextCustom });
      }
    } catch (err: any) {
      setTestFeedbackMap((prev) => ({
        ...prev,
        [engine.id]: {
          ok: false,
          text: err?.message || 'কানেকশন টেস্ট ব্যর্থ হয়েছে',
        },
      }));
    } finally {
      setTestingEngineId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteEngine) return;
    setDeletingEngine(true);
    try {
      if (confirmDeleteEngine.isCore) {
        if (onDeleteCoreEngineConnection) {
          const coreProviderKey =
            confirmDeleteEngine.id === 'kenax' ? 'kenax_default' : confirmDeleteEngine.id;
          await onDeleteCoreEngineConnection(coreProviderKey);
        }
        setConfirmDeleteEngine(null);
        return;
      }

      await deleteAiEngineConnection(confirmDeleteEngine.id).catch(() => ({ ok: false }));
      const nextCustom = customAiEngines.filter((ce) => ce.id !== confirmDeleteEngine.id);
      const nextRouting = removeEngineFromRouting(normalizedRouting, confirmDeleteEngine.id);
      onUpdateCustomEnginesAndRouting({
        customAiEngines: nextCustom,
        aiChannelRouting: nextRouting,
      });
      showNotice('ok', `${confirmDeleteEngine.name} মুছে ফেলা হয়েছে`);
      setConfirmDeleteEngine(null);
      if (onRefreshOverview) {
        void onRefreshOverview().catch(() => {});
      }
    } finally {
      setDeletingEngine(false);
    }
  };

  const readyCount = unifiedEngines.filter((e) => e.enabled && e.isConnected).length;

  return (
    <section
      aria-label="AI ইঞ্জিন ও চ্যানেল রাউটিং"
      data-testid="engine-routing-studio"
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-[0_1px_4px_rgba(15,23,42,0.05)] overflow-hidden"
    >
      {/* 1. Soft Gradient Studio Header */}
      <div className="px-4 sm:px-6 py-5 border-b border-slate-200/80 dark:border-slate-800 bg-gradient-to-br from-slate-50 via-teal-50/45 to-sky-50/35 dark:from-slate-900 dark:via-teal-950/30 dark:to-slate-900">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[17px] font-bold text-slate-900 dark:text-white tracking-tight">
                AI ইঞ্জিন ও চ্যানেল রাউটিং
              </h2>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#0F766E]/10 text-[#0F766E] dark:bg-teal-950/70 dark:text-teal-300 border border-[#0F766E]/20 tabular-nums">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                {toBnDigits(readyCount)}টি প্রস্তুত / মোট {toBnDigits(unifiedEngines.length)}টি
              </span>
            </div>
            <p className="text-[13px] text-slate-600 dark:text-slate-400 mt-1 leading-[1.5]">
              সীমাহীন নামযুক্ত AI ইঞ্জিন যোগ করুন এবং গ্লোবাল বা প্রতিটি চ্যানেলের জন্য আলাদা ইঞ্জিন ও ব্যাকআপ পুল ঠিক করুন
            </p>
          </div>

          <button
            type="button"
            data-testid="add-custom-engine-btn"
            onClick={() => {
              setEditingCustomEngine(null);
              setModalOpen(true);
            }}
            className="min-h-[42px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>নতুন ইঞ্জিন</span>
          </button>
        </div>

        {/* Mode Segmented Switcher */}
        <div
          role="radiogroup"
          aria-label="রাউটিং মোড"
          data-testid="routing-mode-selector"
          className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2"
        >
          {MODE_OPTIONS.map((opt) => {
            const active = normalizedRouting.mode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`routing-mode-${opt.value}`}
                onClick={() =>
                  onUpdateCustomEnginesAndRouting({
                    aiChannelRouting: switchGlobalRoutingMode(normalizedRouting, opt.value),
                  })
                }
                className={`p-3 rounded-xl border text-left flex items-start gap-2.5 transition-all cursor-pointer backdrop-blur-sm ${
                  active
                    ? 'bg-white dark:bg-[#0B1120] border-[#0F766E] ring-2 ring-[#0F766E]/20 shadow-xs'
                    : 'bg-white/65 dark:bg-[#0B1120]/50 border-slate-200/80 dark:border-slate-700/70 hover:bg-white dark:hover:bg-[#0B1120]'
                }`}
              >
                <span
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    active
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {opt.icon}
                </span>
                <div className="min-w-0">
                  <span className="block text-[13.5px] font-semibold text-slate-900 dark:text-white leading-tight">
                    {opt.labelBn}
                  </span>
                  <span className="block text-[11.5px] text-slate-600 dark:text-slate-400 mt-1 leading-[1.4]">
                    {opt.descBn}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Body Content */}
      <div className="p-4 sm:p-6 space-y-6">
        {/* Feedback notice */}
        {studioNotice && (
          <div
            role={studioNotice.type === 'err' ? 'alert' : 'status'}
            className={`rounded-xl border px-3.5 py-2.5 text-[13px] font-medium flex items-center justify-between gap-2 ${
              studioNotice.type === 'err'
                ? 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                : 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {studioNotice.type === 'err' ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <Check className="w-4 h-4 shrink-0" />
              )}
              <span className="break-words">{studioNotice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setStudioNotice(null)}
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
              aria-label="বন্ধ করুন"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Validation Banner (when any channel lacks an ON or ready engine) */}
        {validation.issues.length > 0 && (
          <div
            role="alert"
            data-testid="routing-validation-banner"
            className={`rounded-xl border px-4 py-3 space-y-1.5 ${
              validation.hasErrors
                ? 'bg-rose-50/90 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
            }`}
          >
            <div className="flex items-center gap-2 text-[13.5px] font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {validation.hasErrors
                  ? 'চ্যানেল সতর্কতা: নিচের চ্যানেলগুলোতে কোনো চালু ইঞ্জিন নেই'
                  : 'সংযোগ পরামর্শ: কিছু চ্যানেলের ইঞ্জিনে API কী বাকি আছে'}
              </span>
            </div>
            <ul className="space-y-0.5 pl-6 list-disc text-[12.5px]">
              {validation.issues.map((issue) => (
                <li key={issue.channel}>{issue.messageBn}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 2. Unified Ordered Engine Pool (Drag/Drop + Up/Down + Actions) */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14.5px] font-semibold text-slate-900 dark:text-white">
                {normalizedRouting.mode === 'global'
                  ? 'গ্লোবাল রোটেশন ক্রম (সব চ্যানেলের জন্য)'
                  : 'উপলব্ধ AI ইঞ্জিন তালিকা'}
              </h3>
              <p className="text-[12px] text-slate-500 dark:text-slate-400">
                ড্র্যাগ করে বা তীর চিহ্ন দিয়ে ক্রম সাজান · কোটা শেষ হলে পরের চালু ইঞ্জিনে যাবে
              </p>
            </div>
          </div>

          <div
            role="list"
            data-testid="unified-engines-list"
            className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden bg-slate-50/40 dark:bg-[#0B1120]/50"
          >
            {unifiedEngines.map((engine, idx) => {
              const coreRotKey = engine.isCore ? getRotationKeyForEngine(engine.id) : null;
              const isToggling =
                Boolean(coreRotKey && togglingCoreKey === coreRotKey);
              const isTesting = testingEngineId === engine.id;
              const testFeedback = testFeedbackMap[engine.id];
              const providerLabel = engine.isCore
                ? engine.id === 'xadik_ai'
                  ? 'বিল্ট-ইন উইজেট'
                  : engine.id === 'gemini'
                    ? 'Google Gemini API'
                    : 'KenaX সিস্টেম'
                : getCustomProviderMeta(engine.providerType).labelBn;
              const matchingCustom = !engine.isCore
                ? customAiEngines.find((c) => c.id === engine.id) || null
                : null;

              return (
                <div
                  key={engine.id}
                  role="listitem"
                  data-testid={`unified-engine-row-${engine.id}`}
                  draggable
                  onDragStart={() => setDraggingGlobalIdx(idx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (draggingGlobalIdx !== null && draggingGlobalIdx !== idx) {
                      handleMoveGlobalOrder(draggingGlobalIdx, idx);
                    }
                    setDraggingGlobalIdx(null);
                  }}
                  onDragEnd={() => setDraggingGlobalIdx(null)}
                  className={`px-3.5 sm:px-4 py-3 bg-white dark:bg-[#111827] hover:bg-slate-50/75 dark:hover:bg-slate-800/35 transition-colors ${
                    draggingGlobalIdx === idx ? 'opacity-50' : ''
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    {/* Left: Drag Handle + Rank + Avatar + Details */}
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                      <span
                        title="টেনে ক্রম পরিবর্তন করুন"
                        className="hidden sm:inline-flex text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-grab active:cursor-grabbing shrink-0"
                      >
                        <GripVertical className="w-4 h-4" />
                      </span>

                      <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[12px] font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center tabular-nums shrink-0">
                        {toBnDigits(idx + 1)}
                      </span>

                      <div className="relative shrink-0">
                        <IntegrationLogo id={engine.logoId} size="sm" />
                        <span
                          aria-label={engine.statusLabelBn}
                          className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ring-2 ring-white dark:ring-[#111827] ${statusDotClass(
                            engine.status
                          )}`}
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-[14px] font-semibold text-slate-900 dark:text-white truncate">
                            {engine.name}
                          </span>
                          <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400 truncate">
                            {providerLabel}
                          </span>
                          {!engine.isCore && (
                            <span className="px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300 text-[10.5px] font-semibold">
                              কাস্টম
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[12px]">
                          <span
                            className={`font-medium ${
                              engine.status === 'ready'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : engine.status === 'cooldown'
                                  ? 'text-[#C2410C] dark:text-orange-300'
                                  : engine.status === 'unconfigured'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {engine.statusLabelBn}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="font-mono text-slate-600 dark:text-slate-400 truncate max-w-[150px]">
                            {engine.model}
                          </span>
                          {engine.maskedKey && (
                            <>
                              <span className="text-slate-300 dark:text-slate-700">·</span>
                              <span
                                data-testid={`engine-masked-key-${engine.id}`}
                                className="font-mono text-[11.5px] font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded"
                              >
                                {engine.maskedKey}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Up/Down + Test + Edit + ON/OFF + Delete */}
                    <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                      <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 overflow-hidden">
                        <button
                          type="button"
                          disabled={idx === 0}
                          aria-label={`${engine.name} উপরে তুলুন`}
                          data-testid={`engine-move-up-${engine.id}`}
                          onClick={() => handleMoveGlobalOrder(idx, idx - 1)}
                          className="w-8 h-8 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === unifiedEngines.length - 1}
                          aria-label={`${engine.name} নিচে নামান`}
                          data-testid={`engine-move-down-${engine.id}`}
                          onClick={() => handleMoveGlobalOrder(idx, idx + 1)}
                          className="w-8 h-8 border-l border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={isTesting}
                        data-testid={`engine-test-btn-${engine.id}`}
                        onClick={() => void handleTestEngine(engine)}
                        title="কানেকশন টেস্ট"
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        {isTesting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F766E]" />
                        ) : (
                          <Wifi className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                        )}
                        <span className="hidden md:inline">টেস্ট</span>
                      </button>

                      <button
                        type="button"
                        data-testid={`engine-edit-btn-${engine.id}`}
                        onClick={() => {
                          if (matchingCustom) {
                            setEditingCustomEngine(matchingCustom);
                            setModalOpen(true);
                          } else if (onFocusCoreEngine) {
                            onFocusCoreEngine(engine.id);
                          }
                        }}
                        title="সম্পাদনা করুন"
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span className="hidden md:inline">সম্পাদনা</span>
                      </button>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={engine.enabled}
                        aria-label={`${engine.name} চালু বা বন্ধ`}
                        disabled={isToggling}
                        data-testid={`engine-switch-${engine.id}`}
                        onClick={() => void handleToggleEngineSwitch(engine)}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                          engine.enabled
                            ? 'bg-[#0F766E]'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                            engine.enabled ? 'translate-x-5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>

                      {(!engine.isCore || engine.hasKey) && (
                        <button
                          type="button"
                          aria-label={`${engine.name} মুছুন`}
                          data-testid={`engine-delete-btn-${engine.id}`}
                          onClick={() => setConfirmDeleteEngine(engine)}
                          className="w-8 h-8 rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Inline Probe Feedback */}
                  {testFeedback && (
                    <div
                      className={`mt-2 rounded-lg px-2.5 py-1.5 text-[12px] font-medium flex items-center gap-1.5 ${
                        testFeedback.ok
                          ? 'bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-300'
                          : 'bg-rose-50 dark:bg-rose-950/35 text-rose-800 dark:text-rose-300'
                      }`}
                    >
                      {testFeedback.ok ? (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="break-words">{testFeedback.text}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 3. Glassy Per-Channel Cards Grid */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14.5px] font-semibold text-slate-900 dark:text-white">
                চ্যানেল অনুযায়ী ইঞ্জিন বণ্টন (৫টি চ্যানেল)
              </h3>
              <p className="text-[12px] text-slate-500 dark:text-slate-400">
                {normalizedRouting.mode === 'global'
                  ? 'সব চ্যানেল উপরের গ্লোবাল ক্রম মেনে চলছে — যেকোনো চ্যানেলে "আলাদা সেট করুন" চাপলে সাথে সাথে কাস্টম করা যাবে'
                  : 'প্রতিটি চ্যানেলে একক ইঞ্জিন বা ২+ ইঞ্জিনের ব্যাকআপ পুল মিক্স করে ব্যবহার করতে পারেন'}
              </p>
            </div>
          </div>

          <div
            data-testid="channel-cards-grid"
            className="grid grid-cols-1 md:grid-cols-2 gap-3.5"
          >
            {AI_ROUTING_CHANNELS.map((ch) => {
              const assign = normalizedRouting.channels[ch.key];
              const issue = validation.byChannel[ch.key];
              const isGlobalMode = normalizedRouting.mode === 'global';
              const isPoolMode = !isGlobalMode && assign.mode === 'pool';

              const effectivePreviewIds = isGlobalMode
                ? normalizedRouting.globalOrder
                : isPoolMode
                  ? assign.engineIds
                  : assign.engineIds.slice(0, 1);

              const poolEngines = assign.engineIds
                .map((id) => engineById.get(id))
                .filter((e): e is UnifiedEngineItem => Boolean(e));

              const unassignedEngines = unifiedEngines.filter(
                (e) => !assign.engineIds.includes(e.id)
              );

              return (
                <div
                  key={ch.key}
                  data-testid={`channel-card-${ch.key}`}
                  className={`rounded-2xl border backdrop-blur-md bg-gradient-to-br ${ch.gradientCls} ${ch.borderCls} p-4 flex flex-col justify-between gap-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]`}
                >
                  {/* Card Top: Brand Icon + Title + Channel Mix Toggle */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-xl ${ch.iconBgCls} flex items-center justify-center shadow-xs shrink-0`}
                      >
                        {CHANNEL_ICONS[ch.key]}
                      </span>
                      <div className="min-w-0">
                        <h4 className="text-[14.5px] font-bold text-slate-900 dark:text-white leading-tight truncate">
                          {ch.labelBn}
                        </h4>
                        <p className="text-[11.5px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                          {ch.subtitleBn}
                        </p>
                      </div>
                    </div>

                    {isGlobalMode ? (
                      <button
                        type="button"
                        data-testid={`channel-customize-btn-${ch.key}`}
                        onClick={() =>
                          onUpdateCustomEnginesAndRouting({
                            aiChannelRouting: setChannelAssignmentMode(
                              normalizedRouting,
                              ch.key,
                              'single'
                            ),
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-700 text-[11.5px] font-semibold text-[#0F766E] dark:text-teal-300 hover:bg-white cursor-pointer whitespace-nowrap shrink-0"
                      >
                        আলাদা সেট করুন
                      </button>
                    ) : (
                      <div
                        role="group"
                        aria-label={`${ch.labelBn} মোড`}
                        className="inline-flex rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 p-0.5 shrink-0"
                      >
                        <button
                          type="button"
                          data-testid={`channel-mode-single-${ch.key}`}
                          onClick={() =>
                            onUpdateCustomEnginesAndRouting({
                              aiChannelRouting: setChannelAssignmentMode(
                                normalizedRouting,
                                ch.key,
                                'single'
                              ),
                            })
                          }
                          className={`px-2 py-1 rounded-md text-[11.5px] font-semibold cursor-pointer transition-colors ${
                            !isPoolMode
                              ? 'bg-[#0F766E] text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                          }`}
                        >
                          একক
                        </button>
                        <button
                          type="button"
                          data-testid={`channel-mode-pool-${ch.key}`}
                          onClick={() =>
                            onUpdateCustomEnginesAndRouting({
                              aiChannelRouting: setChannelAssignmentMode(
                                normalizedRouting,
                                ch.key,
                                'pool'
                              ),
                            })
                          }
                          className={`px-2 py-1 rounded-md text-[11.5px] font-semibold cursor-pointer transition-colors ${
                            isPoolMode
                              ? 'bg-[#0F766E] text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                          }`}
                        >
                          পুল
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Card Middle: Engine Assignment View */}
                  {isGlobalMode ? (
                    <div className="space-y-2">
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-slate-600 dark:text-slate-300">
                        <Route className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                        গ্লোবাল ক্রম অনুসরণ করছে:
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {effectivePreviewIds.slice(0, 4).map((id, i) => {
                          const eng = engineById.get(id);
                          if (!eng) return null;
                          return (
                            <React.Fragment key={id}>
                              {i > 0 && (
                                <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                              )}
                              <span
                                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/85 dark:bg-slate-900/75 border border-slate-200/80 dark:border-slate-700/80 text-[12px] font-medium ${
                                  !eng.enabled ? 'opacity-50 line-through' : 'text-slate-800 dark:text-slate-100'
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${statusDotClass(
                                    eng.status
                                  )}`}
                                />
                                <span>{eng.name}</span>
                              </span>
                            </React.Fragment>
                          );
                        })}
                        {effectivePreviewIds.length > 4 && (
                          <span className="text-[11.5px] text-slate-500 dark:text-slate-400 font-medium">
                            +{toBnDigits(effectivePreviewIds.length - 4)} আরও
                          </span>
                        )}
                      </div>
                    </div>
                  ) : !isPoolMode ? (
                    /* Single Engine Selector Chips */
                    <div className="space-y-2">
                      <span className="block text-[11.5px] font-semibold text-slate-600 dark:text-slate-300">
                        এই চ্যানেলের জন্য ১টি ইঞ্জিন বেছে নিন:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {unifiedEngines.map((eng) => {
                          const selected = assign.engineIds[0] === eng.id;
                          return (
                            <button
                              key={eng.id}
                              type="button"
                              data-testid={`channel-single-chip-${ch.key}-${eng.id}`}
                              onClick={() =>
                                onUpdateCustomEnginesAndRouting({
                                  aiChannelRouting: assignSingleEngineToChannel(
                                    normalizedRouting,
                                    ch.key,
                                    eng.id
                                  ),
                                })
                              }
                              className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                                selected
                                  ? 'bg-[#0F766E] border-[#0F766E] text-white shadow-xs'
                                  : 'bg-white/85 dark:bg-slate-900/75 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:border-[#0F766E]/60'
                              }`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  selected
                                    ? eng.enabled && eng.isConnected
                                      ? 'bg-emerald-300'
                                      : 'bg-amber-300'
                                    : statusDotClass(eng.status)
                                }`}
                              />
                              <span className="truncate max-w-[140px]">{eng.name}</span>
                              {!eng.enabled && (
                                <span className="text-[10px] opacity-80">(বন্ধ)</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    /* Pool Mode: Ordered Chain + Add/Remove/Reorder */
                    <div className="space-y-2.5">
                      <span className="block text-[11.5px] font-semibold text-slate-600 dark:text-slate-300">
                        ইঞ্জিন পুল (প্রথমটির কোটা শেষ হলে পরেরটিতে যাবে):
                      </span>

                      {poolEngines.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-rose-300 dark:border-rose-800 bg-rose-50/60 dark:bg-rose-950/25 px-3 py-2.5 text-[12px] text-rose-700 dark:text-rose-300 font-medium">
                          পুলেও কোনো ইঞ্জিন যোগ করা হয়নি — নিচ থেকে ইঞ্জিন যোগ করুন।
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {poolEngines.map((eng, pIdx) => (
                            <div
                              key={eng.id}
                              draggable
                              onDragStart={() =>
                                setDraggingPoolItem({ channel: ch.key, index: pIdx })
                              }
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={(e) => {
                                e.preventDefault();
                                if (
                                  draggingPoolItem &&
                                  draggingPoolItem.channel === ch.key &&
                                  draggingPoolItem.index !== pIdx
                                ) {
                                  onUpdateCustomEnginesAndRouting({
                                    aiChannelRouting: reorderChannelPoolEngine(
                                      normalizedRouting,
                                      ch.key,
                                      draggingPoolItem.index,
                                      pIdx
                                    ),
                                  });
                                }
                                setDraggingPoolItem(null);
                              }}
                              onDragEnd={() => setDraggingPoolItem(null)}
                              data-testid={`channel-pool-row-${ch.key}-${eng.id}`}
                              className="px-2.5 py-1.5 rounded-xl bg-white/90 dark:bg-slate-900/85 border border-slate-200/90 dark:border-slate-700 flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center tabular-nums shrink-0">
                                  {toBnDigits(pIdx + 1)}
                                </span>
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass(
                                    eng.status
                                  )}`}
                                />
                                <span
                                  className={`text-[12.5px] font-semibold truncate ${
                                    eng.enabled
                                      ? 'text-slate-900 dark:text-white'
                                      : 'text-slate-400 line-through'
                                  }`}
                                >
                                  {eng.name}
                                </span>
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                                  {eng.enabled
                                    ? eng.isConnected
                                      ? ''
                                      : '(কী নেই)'
                                    : '(বন্ধ)'}
                                </span>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={pIdx === 0}
                                  aria-label={`${eng.name} উপরে`}
                                  onClick={() =>
                                    onUpdateCustomEnginesAndRouting({
                                      aiChannelRouting: reorderChannelPoolEngine(
                                        normalizedRouting,
                                        ch.key,
                                        pIdx,
                                        pIdx - 1
                                      ),
                                    })
                                  }
                                  className="w-6 h-6 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={pIdx === poolEngines.length - 1}
                                  aria-label={`${eng.name} নিচে`}
                                  onClick={() =>
                                    onUpdateCustomEnginesAndRouting({
                                      aiChannelRouting: reorderChannelPoolEngine(
                                        normalizedRouting,
                                        ch.key,
                                        pIdx,
                                        pIdx + 1
                                      ),
                                    })
                                  }
                                  className="w-6 h-6 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`${eng.name} সরান`}
                                  data-testid={`channel-pool-remove-${ch.key}-${eng.id}`}
                                  onClick={() =>
                                    onUpdateCustomEnginesAndRouting({
                                      aiChannelRouting: removeEngineFromChannelPool(
                                        normalizedRouting,
                                        ch.key,
                                        eng.id
                                      ),
                                    })
                                  }
                                  className="w-6 h-6 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {unassignedEngines.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            যোগ করুন:
                          </span>
                          {unassignedEngines.map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              data-testid={`channel-pool-add-${ch.key}-${cand.id}`}
                              onClick={() =>
                                onUpdateCustomEnginesAndRouting({
                                  aiChannelRouting: addEngineToChannelPool(
                                    normalizedRouting,
                                    ch.key,
                                    cand.id
                                  ),
                                })
                              }
                              className="px-2 py-1 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white/75 dark:bg-slate-900/60 hover:border-[#0F766E] text-[11.5px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Plus className="w-3 h-3 text-[#0F766E]" />
                              <span>{cand.name}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Channel Validation Footer */}
                  {issue && (
                    <div
                      data-testid={`channel-issue-${ch.key}`}
                      className={`rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium flex items-center gap-1.5 ${
                        issue.severity === 'error'
                          ? 'bg-rose-100/90 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200'
                          : 'bg-amber-100/90 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{issue.messageBn}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Add / Edit Custom Named Engine Modal */}
      <AddEditCustomEngineModal
        open={modalOpen}
        editingEngine={editingCustomEngine}
        onClose={() => {
          setModalOpen(false);
          setEditingCustomEngine(null);
        }}
        onSaveEngine={handleSaveCustomEngine}
      />

      {/* Confirm Delete Custom Engine / Clear Key Dialog */}
      {confirmDeleteEngine && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="confirm-delete-custom-engine-dialog"
          className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4"
          onClick={() => !deletingEngine && setConfirmDeleteEngine(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-[15.5px] font-semibold text-slate-900 dark:text-white">
                {confirmDeleteEngine.isCore ? 'সংযোগ মুছবেন?' : 'ইঞ্জিন মুছবেন?'}
              </h3>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                disabled={deletingEngine}
                onClick={() => setConfirmDeleteEngine(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-[13.5px] text-slate-700 dark:text-slate-200 leading-[1.55]">
              <p>
                <strong>{confirmDeleteEngine.name}</strong>{' '}
                {confirmDeleteEngine.isCore
                  ? 'এর সংরক্ষিত API কী ও সংযোগ মুছে যাবে।'
                  : 'সম্পূর্ণভাবে ইঞ্জিন তালিকা, সব চ্যানেলের অ্যাসাইনমেন্ট এবং সংরক্ষিত API কী থেকে মুছে যাবে।'}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={deletingEngine}
                  onClick={() => setConfirmDeleteEngine(null)}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-[13.5px] font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={deletingEngine}
                  data-testid="confirm-delete-custom-engine-btn"
                  onClick={() => void handleConfirmDelete()}
                  className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[13.5px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {deletingEngine && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{confirmDeleteEngine.isCore ? 'সংযোগ মুছুন' : 'মুছে ফেলুন'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
