import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Menu,
  MessageCircle,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  MessengerButtonsConfig,
  MessengerIceBreakerItem,
  MessengerPersistentMenuItem,
  MessengerQuickReplyChip,
  SiteSettings,
} from '../../../types';
import {
  buildSafePayload,
  computeMessengerButtonsConfigHash,
  isValidMessengerMenuUrl,
  MAX_CUSTOM_QUICK_REPLIES,
  MAX_ICE_BREAKER_FIXED_REPLY_LEN,
  MAX_ICE_BREAKER_QUESTION_LEN,
  MAX_ICE_BREAKERS,
  MAX_PERSISTENT_MENU_ITEMS,
  MAX_PERSISTENT_MENU_TITLE_LEN,
  MAX_PERSISTENT_MENU_URL_LEN,
  MAX_QUICK_REPLY_LABEL_LEN,
  normalizeMessengerButtonsConfig,
  resolveDefaultStoreBaseUrl,
  resolveMessengerSyncDisplay,
  sanitizeMessengerButtonsForSave,
} from '../../../lib/messengerButtons';
import { toBanglaDigits } from '../../../utils/formatters';

interface MessengerButtonsSectionProps {
  savedConfig?: MessengerButtonsConfig | null;
  siteSettings?: Partial<SiteSettings>;
  currentStaffName?: string;
  onSave: (nextConfig: MessengerButtonsConfig) => Promise<boolean>;
}

type EditorTabKey = 'iceBreakers' | 'quickReplies' | 'persistentMenu';
type PreviewModeKey = 'start' | 'chat' | 'menu';

const ToggleBtn: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
  testId?: string;
}> = ({ checked, onChange, ariaLabel, disabled = false, testId }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    data-testid={testId}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${
      checked ? 'bg-[#0F766E]' : 'bg-slate-300 dark:bg-slate-700'
    } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
  >
    <span
      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-150 ${
        checked ? 'translate-x-5' : 'translate-x-0'
      }`}
    />
  </button>
);

function formatBnDateTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleString('bn-BD', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const MessengerButtonsSection: React.FC<MessengerButtonsSectionProps> = ({
  savedConfig,
  siteSettings,
  currentStaffName,
  onSave,
}) => {
  const normalizedSaved = useMemo(
    () => normalizeMessengerButtonsConfig(savedConfig, siteSettings),
    [savedConfig, siteSettings]
  );

  const [draft, setDraft] = useState<MessengerButtonsConfig>(normalizedSaved);
  const [activeTab, setActiveTab] = useState<EditorTabKey>('iceBreakers');
  const [previewMode, setPreviewMode] = useState<PreviewModeKey>('start');
  const [previewSelectedIbId, setPreviewSelectedIbId] = useState<string | null>(null);
  const [newCustomQrLabel, setNewCustomQrLabel] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const savedHash = useMemo(
    () => computeMessengerButtonsConfigHash(normalizedSaved),
    [normalizedSaved]
  );
  const draftHash = useMemo(
    () => computeMessengerButtonsConfigHash(draft),
    [draft]
  );
  const isDirty = savedHash !== draftHash;
  const hasEverBeenSaved = Boolean(savedConfig?.updatedAt);

  // Sync draft when savedConfig changes externally (unless user has unsaved edits)
  useEffect(() => {
    if (!isDirty) {
      setDraft(normalizedSaved);
    }
  }, [savedHash, savedConfig?.updatedAt, savedConfig?.messengerSyncStatus, savedConfig?.messengerSyncedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const syncDisplay = useMemo(
    () => resolveMessengerSyncDisplay(savedConfig),
    [savedConfig]
  );

  const customQuickReplies = useMemo(
    () => draft.quickReplies.filter((q) => !q.isDefault),
    [draft.quickReplies]
  );

  const enabledIceBreakers = useMemo(
    () =>
      draft.iceBreakersEnabled
        ? draft.iceBreakers.filter((i) => i.enabled && i.question.trim())
        : [],
    [draft.iceBreakersEnabled, draft.iceBreakers]
  );

  const enabledQuickReplies = useMemo(
    () =>
      draft.quickRepliesEnabled
        ? draft.quickReplies.filter((q) => q.enabled && q.label.trim())
        : [],
    [draft.quickRepliesEnabled, draft.quickReplies]
  );

  const enabledMenuItems = useMemo(
    () =>
      draft.persistentMenuEnabled
        ? draft.persistentMenu.filter((m) => m.enabled && m.title.trim())
        : [],
    [draft.persistentMenuEnabled, draft.persistentMenu]
  );

  const previewSelectedIb = useMemo(
    () =>
      enabledIceBreakers.find((ib) => ib.id === previewSelectedIbId) || null,
    [enabledIceBreakers, previewSelectedIbId]
  );

  const validationError = useMemo(() => {
    for (const ib of draft.iceBreakers) {
      if (ib.enabled && !ib.question.trim()) {
        return 'চালু থাকা প্রতিটি শুরুর প্রশ্নে লেখা দিতে হবে।';
      }
      if (ib.enabled && ib.replyMode === 'fixed' && !ib.fixedReply.trim()) {
        return `"${ib.question || 'প্রশ্ন'}" বাটনের জন্য নিজের সেট করা উত্তর লিখুন অথবা "AI উত্তর দেবে" নির্বাচন করুন।`;
      }
    }
    for (const pm of draft.persistentMenu) {
      if (pm.enabled) {
        if (!pm.title.trim()) return 'স্থায়ী মেনুর প্রতিটি চালু আইটেমে নাম দিতে হবে।';
        if (!isValidMessengerMenuUrl(pm.url)) {
          return `"${pm.title}" মেনু আইটেমের লিংক সঠিক নয় (https://... অথবা /path দিন)।`;
        }
      }
    }
    return null;
  }, [draft]);

  const switchTab = (next: EditorTabKey) => {
    setActiveTab(next);
    setConfirmDeleteId(null);
    setPreviewMode(
      next === 'iceBreakers' ? 'start' : next === 'quickReplies' ? 'chat' : 'menu'
    );
  };

  // --- Ice Breaker Handlers ---
  const updateIceBreaker = (
    id: string,
    patch: Partial<MessengerIceBreakerItem>
  ) => {
    setNotice(null);
    setDraft((prev) => ({
      ...prev,
      iceBreakers: prev.iceBreakers.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }));
  };

  const addIceBreaker = () => {
    if (draft.iceBreakers.length >= MAX_ICE_BREAKERS) return;
    setNotice(null);
    const id = `ib-${Date.now()}`;
    setDraft((prev) => ({
      ...prev,
      iceBreakers: [
        ...prev.iceBreakers,
        {
          id,
          question: '',
          enabled: true,
          replyMode: 'fixed',
          fixedReply: '',
          payload: buildSafePayload('IB', id, prev.iceBreakers.length),
        },
      ],
    }));
  };

  const moveIceBreaker = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= draft.iceBreakers.length) return;
    setNotice(null);
    setDraft((prev) => {
      const next = [...prev.iceBreakers];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return { ...prev, iceBreakers: next };
    });
  };

  const removeIceBreaker = (id: string) => {
    setNotice(null);
    setConfirmDeleteId(null);
    setDraft((prev) => ({
      ...prev,
      iceBreakers: prev.iceBreakers.filter((item) => item.id !== id),
    }));
    if (previewSelectedIbId === id) setPreviewSelectedIbId(null);
  };

  // --- Quick Reply Handlers ---
  const updateQuickReply = (
    id: string,
    patch: Partial<MessengerQuickReplyChip>
  ) => {
    setNotice(null);
    setDraft((prev) => ({
      ...prev,
      quickReplies: prev.quickReplies.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }));
  };

  const addCustomQuickReply = () => {
    const label = newCustomQrLabel.trim().slice(0, MAX_QUICK_REPLY_LABEL_LEN);
    if (!label) return;
    if (customQuickReplies.length >= MAX_CUSTOM_QUICK_REPLIES) return;
    setNotice(null);
    const id = `qr-custom-${Date.now()}`;
    setDraft((prev) => ({
      ...prev,
      quickReplies: [
        ...prev.quickReplies,
        {
          id,
          label,
          enabled: true,
          payload: buildSafePayload('QR', id, prev.quickReplies.length),
          isDefault: false,
        },
      ],
    }));
    setNewCustomQrLabel('');
  };

  const moveCustomQuickReply = (id: string, dir: -1 | 1) => {
    setNotice(null);
    setDraft((prev) => {
      const defaults = prev.quickReplies.filter((q) => q.isDefault);
      const customs = prev.quickReplies.filter((q) => !q.isDefault);
      const idx = customs.findIndex((q) => q.id === id);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= customs.length) return prev;
      const [moved] = customs.splice(idx, 1);
      customs.splice(target, 0, moved);
      return { ...prev, quickReplies: [...defaults, ...customs] };
    });
  };

  const removeCustomQuickReply = (id: string) => {
    setNotice(null);
    setConfirmDeleteId(null);
    setDraft((prev) => ({
      ...prev,
      quickReplies: prev.quickReplies.filter((q) => q.id !== id),
    }));
  };

  // --- Persistent Menu Handlers ---
  const updateMenuItem = (
    id: string,
    patch: Partial<MessengerPersistentMenuItem>
  ) => {
    setNotice(null);
    setDraft((prev) => ({
      ...prev,
      persistentMenu: prev.persistentMenu.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }));
  };

  const addMenuItem = () => {
    if (draft.persistentMenu.length >= MAX_PERSISTENT_MENU_ITEMS) return;
    setNotice(null);
    const base = resolveDefaultStoreBaseUrl(siteSettings);
    const id = `pm-${Date.now()}`;
    setDraft((prev) => ({
      ...prev,
      persistentMenu: [
        ...prev.persistentMenu,
        {
          id,
          title: '',
          url: base,
          enabled: true,
        },
      ],
    }));
  };

  const moveMenuItem = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= draft.persistentMenu.length) return;
    setNotice(null);
    setDraft((prev) => {
      const next = [...prev.persistentMenu];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return { ...prev, persistentMenu: next };
    });
  };

  const removeMenuItem = (id: string) => {
    setNotice(null);
    setConfirmDeleteId(null);
    setDraft((prev) => ({
      ...prev,
      persistentMenu: prev.persistentMenu.filter((item) => item.id !== id),
    }));
  };

  const handleSave = async () => {
    if (saving || validationError) {
      if (validationError) setNotice({ type: 'err', text: validationError });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const payload = sanitizeMessengerButtonsForSave(draft, savedConfig, {
        updatedBy: currentStaffName || 'Admin',
        nowIso: new Date().toISOString(),
      });
      const ok = await onSave(payload);
      if (ok) {
        setDraft(payload);
        const nextSync = resolveMessengerSyncDisplay(payload);
        setNotice({
          type: 'ok',
          text:
            nextSync.status === 'synced'
              ? 'সংরক্ষিত হয়েছে এবং Messenger-এ সেট রয়েছে।'
              : 'ড্যাশবোর্ডে সংরক্ষিত হয়েছে — তবে Messenger-এ এখনো সেট হয়নি (Worker Sync বাকি)।',
        });
      } else {
        setNotice({
          type: 'err',
          text: 'Messenger বাটন সেটিংস সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।',
        });
      }
    } catch (err: any) {
      setNotice({
        type: 'err',
        text: err?.message || 'সংরক্ষণ ব্যর্থ হয়েছে।',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    setDraft(normalizedSaved);
    setConfirmDeleteId(null);
    setNotice(null);
  };

  const storeName = String(siteSettings?.storeName || 'KenaX BD').trim() || 'KenaX BD';

  const syncToneClasses =
    syncDisplay.tone === 'success'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70'
      : syncDisplay.tone === 'danger'
        ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/70'
        : syncDisplay.tone === 'warning'
          ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70'
          : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

  return (
    <section
      data-testid="messenger-buttons-section"
      aria-label="Messenger বাটন সেটিংস"
      className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#1877F2]/10 dark:bg-[#1877F2]/20 border border-[#1877F2]/20 text-[#1877F2] dark:text-sky-400 flex items-center justify-center shrink-0">
              <MessageCircle className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold text-slate-900 dark:text-white leading-snug">
                Messenger বাটন
              </h2>
              <p className="text-[12.5px] text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                শুরুর প্রশ্ন, উত্তরের নিচের বাটন এবং স্থায়ী মেনু সাজান — ড্যাশবোর্ডে সংরক্ষণ ও Messenger-এ সেট অবস্থা আলাদাভাবে দেখায়।
              </p>
            </div>
          </div>
        </div>

        {/* Honest Dual Status Strip */}
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span
            data-testid="messenger-buttons-save-status"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-medium ${
              isDirty
                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70'
                : hasEverBeenSaved
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70'
                  : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            {isDirty ? (
              <>
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>অসংরক্ষিত পরিবর্তন আছে</span>
              </>
            ) : hasEverBeenSaved ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  ড্যাশবোর্ডে সংরক্ষিত
                  {savedConfig?.updatedAt
                    ? ` · ${formatBnDateTime(savedConfig.updatedAt)}`
                    : ''}
                </span>
              </>
            ) : (
              <span>ড্যাশবোর্ডে এখনো সংরক্ষিত হয়নি</span>
            )}
          </span>

          <span
            data-testid="messenger-buttons-sync-status"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-medium ${syncToneClasses}`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                syncDisplay.tone === 'success'
                  ? 'bg-emerald-600'
                  : syncDisplay.tone === 'danger'
                    ? 'bg-rose-600'
                    : syncDisplay.tone === 'warning'
                      ? 'bg-amber-500'
                      : 'bg-slate-400'
              }`}
            />
            <span>
              {syncDisplay.labelBn}
              {syncDisplay.status === 'synced' && savedConfig?.messengerSyncedAt
                ? ` · ${formatBnDateTime(savedConfig.messengerSyncedAt)}`
                : ''}
            </span>
          </span>
        </div>
        <p className="text-[11.5px] text-slate-500 dark:text-slate-400 leading-relaxed">
          {syncDisplay.detailBn}
        </p>
      </div>

      {/* Section Tabs */}
      <div className="px-4 sm:px-5 pt-3 pb-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 overflow-x-auto scrollbar-none">
        <div
          role="tablist"
          aria-label="Messenger বাটন বিভাগ"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80 min-w-max"
        >
          {(
            [
              {
                key: 'iceBreakers' as EditorTabKey,
                label: 'শুরুর প্রশ্ন',
                count: enabledIceBreakers.length,
              },
              {
                key: 'quickReplies' as EditorTabKey,
                label: 'উত্তরের বাটন',
                count: enabledQuickReplies.length,
              },
              {
                key: 'persistentMenu' as EditorTabKey,
                label: 'স্থায়ী মেনু',
                count: enabledMenuItems.length,
              },
            ]
          ).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`messenger-tab-${tab.key}`}
                onClick={() => switchTab(tab.key)}
                className={`min-h-[36px] px-3 rounded-lg text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-semibold shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 font-medium hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold tabular-nums leading-none ${
                    active
                      ? 'bg-[#0F766E]/10 text-[#0F766E] dark:bg-teal-900/40 dark:text-teal-300'
                      : 'bg-slate-300/60 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {toBanglaDigits(tab.count)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content: Editor + Phone Preview */}
      <div className="p-4 sm:p-5 grid grid-cols-1 min-[1280px]:grid-cols-[minmax(0,1fr)_292px] gap-5 items-start">
        {/* LEFT: EDITOR */}
        <div className="space-y-4 min-w-0">
          {activeTab === 'iceBreakers' && (
            <div className="space-y-3.5" data-testid="messenger-ice-breakers-editor">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-slate-900 dark:text-white">
                    শুরুর প্রশ্ন (Ice Breakers)
                  </p>
                  <p className="text-[12px] text-slate-600 dark:text-slate-400 mt-0.5">
                    গ্রাহক প্রথমবার চ্যাটে ঢুকলে সর্বোচ্চ {toBanglaDigits(MAX_ICE_BREAKERS)}টি প্রশ্ন বাটন দেখাবে।
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[12px] font-medium text-slate-600 dark:text-slate-400 tabular-nums">
                    {toBanglaDigits(draft.iceBreakers.length)}/{toBanglaDigits(MAX_ICE_BREAKERS)}
                  </span>
                  <ToggleBtn
                    checked={draft.iceBreakersEnabled}
                    ariaLabel="শুরুর প্রশ্ন চালু বা বন্ধ"
                    testId="messenger-ib-master-toggle"
                    onChange={(next) => {
                      setNotice(null);
                      setDraft((prev) => ({ ...prev, iceBreakersEnabled: next }));
                    }}
                  />
                </div>
              </div>

              <div className="space-y-3">
                {draft.iceBreakers.map((item, idx) => (
                  <div
                    key={item.id}
                    data-testid={`messenger-ib-row-${idx}`}
                    className={`p-3.5 rounded-xl border transition-colors space-y-3 ${
                      item.enabled && draft.iceBreakersEnabled
                        ? 'bg-white dark:bg-slate-900/70 border-slate-200 dark:border-slate-700'
                        : 'bg-slate-50/70 dark:bg-slate-900/30 border-slate-200/80 dark:border-slate-800 opacity-80'
                    }`}
                  >
                    {/* Row Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-800 text-[12px] font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center tabular-nums">
                          {toBanglaDigits(idx + 1)}
                        </span>
                        <span className="text-[12.5px] font-semibold text-slate-700 dark:text-slate-200">
                          {item.enabled ? 'চালু' : 'বন্ধ'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <ToggleBtn
                          checked={item.enabled}
                          ariaLabel={`প্রশ্ন ${toBanglaDigits(idx + 1)} চালু বা বন্ধ`}
                          testId={`messenger-ib-toggle-${idx}`}
                          onChange={(next) => updateIceBreaker(item.id, { enabled: next })}
                        />
                        <button
                          type="button"
                          disabled={idx === 0}
                          aria-label="উপরে তুলুন"
                          data-testid={`messenger-ib-up-${idx}`}
                          onClick={() => moveIceBreaker(idx, -1)}
                          className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draft.iceBreakers.length - 1}
                          aria-label="নিচে নামান"
                          data-testid={`messenger-ib-down-${idx}`}
                          onClick={() => moveIceBreaker(idx, 1)}
                          className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        {confirmDeleteId === item.id ? (
                          <div className="inline-flex items-center gap-1 ml-1">
                            <button
                              type="button"
                              onClick={() => removeIceBreaker(item.id)}
                              className="h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11.5px] font-semibold cursor-pointer"
                            >
                              মুছুন
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[11.5px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              না
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label="প্রশ্ন মুছুন"
                            data-testid={`messenger-ib-del-${idx}`}
                            onClick={() => setConfirmDeleteId(item.id)}
                            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:text-rose-600 hover:border-rose-200 dark:hover:border-rose-800 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Question text */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`ib-q-${item.id}`}
                          className="text-[12px] font-semibold text-slate-700 dark:text-slate-300"
                        >
                          বাটনের প্রশ্ন
                        </label>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {toBanglaDigits(item.question.length)}/{toBanglaDigits(MAX_ICE_BREAKER_QUESTION_LEN)}
                        </span>
                      </div>
                      <input
                        id={`ib-q-${item.id}`}
                        type="text"
                        maxLength={MAX_ICE_BREAKER_QUESTION_LEN}
                        value={item.question}
                        data-testid={`messenger-ib-question-${idx}`}
                        onChange={(e) => updateIceBreaker(item.id, { question: e.target.value })}
                        placeholder="যেমন: ডেলিভারি চার্জ কত?"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/70 text-[13.5px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>

                    {/* Reply mode segmented choice */}
                    <div className="space-y-1.5">
                      <span className="block text-[12px] font-semibold text-slate-700 dark:text-slate-300">
                        ট্যাপ করলে কী উত্তর যাবে?
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          data-testid={`messenger-ib-mode-fixed-${idx}`}
                          aria-pressed={item.replyMode === 'fixed'}
                          onClick={() => updateIceBreaker(item.id, { replyMode: 'fixed' })}
                          className={`min-h-[42px] px-3 py-2 rounded-xl border text-left flex items-center gap-2 transition-colors cursor-pointer ${
                            item.replyMode === 'fixed'
                              ? 'border-[#0F766E] bg-[#0F766E]/[0.06] dark:bg-teal-950/40 text-slate-900 dark:text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Check
                            className={`w-4 h-4 shrink-0 ${
                              item.replyMode === 'fixed' ? 'text-[#0F766E] dark:text-teal-400' : 'text-slate-300 dark:text-slate-600'
                            }`}
                          />
                          <div className="min-w-0">
                            <span className="block text-[12.5px] font-semibold leading-tight">
                              সেট করা উত্তর যাবে
                            </span>
                            <span className="block text-[10.5px] text-slate-500 dark:text-slate-400">
                              AI চলবে না · কোনো ক্রেডিট খরচ নেই
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          data-testid={`messenger-ib-mode-ai-${idx}`}
                          aria-pressed={item.replyMode === 'ai'}
                          onClick={() => updateIceBreaker(item.id, { replyMode: 'ai' })}
                          className={`min-h-[42px] px-3 py-2 rounded-xl border text-left flex items-center gap-2 transition-colors cursor-pointer ${
                            item.replyMode === 'ai'
                              ? 'border-[#0F766E] bg-[#0F766E]/[0.06] dark:bg-teal-950/40 text-slate-900 dark:text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Sparkles
                            className={`w-4 h-4 shrink-0 ${
                              item.replyMode === 'ai' ? 'text-[#0F766E] dark:text-teal-400' : 'text-slate-400 dark:text-slate-500'
                            }`}
                          />
                          <div className="min-w-0">
                            <span className="block text-[12.5px] font-semibold leading-tight">
                              AI উত্তর দেবে
                            </span>
                            <span className="block text-[10.5px] text-slate-500 dark:text-slate-400">
                              বট নিজে পরিস্থিতি বুঝে উত্তর দেবে
                            </span>
                          </div>
                        </button>
                      </div>
                    </div>

                    {/* Fixed reply textarea */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`ib-reply-${item.id}`}
                          className="text-[12px] font-semibold text-slate-700 dark:text-slate-300"
                        >
                          নিজের সেট করা উত্তর
                        </label>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {toBanglaDigits(item.fixedReply.length)}/{toBanglaDigits(MAX_ICE_BREAKER_FIXED_REPLY_LEN)}
                        </span>
                      </div>
                      <textarea
                        id={`ib-reply-${item.id}`}
                        rows={2}
                        maxLength={MAX_ICE_BREAKER_FIXED_REPLY_LEN}
                        value={item.fixedReply}
                        disabled={item.replyMode === 'ai'}
                        data-testid={`messenger-ib-reply-${idx}`}
                        onChange={(e) => updateIceBreaker(item.id, { fixedReply: e.target.value })}
                        placeholder="গ্রাহক এই বাটনে ট্যাপ করলে যে উত্তর যাবে তা এখানে লিখুন..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/70 text-[13px] text-slate-900 dark:text-white placeholder:text-slate-400 leading-relaxed focus:outline-none focus:border-[#0F766E] disabled:opacity-55 disabled:bg-slate-100 dark:disabled:bg-slate-900 resize-y"
                      />
                      {item.replyMode === 'ai' && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          এখন &ldquo;AI উত্তর দেবে&rdquo; চালু আছে — তবে আপনার লেখা সংরক্ষিত থাকবে।
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                data-testid="messenger-ib-add-btn"
                disabled={draft.iceBreakers.length >= MAX_ICE_BREAKERS}
                onClick={addIceBreaker}
                className="w-full min-h-[42px] px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 hover:bg-slate-100 dark:hover:bg-slate-800/70 text-[13px] font-semibold text-[#0F766E] dark:text-teal-400 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {draft.iceBreakers.length >= MAX_ICE_BREAKERS
                    ? `সর্বোচ্চ ${toBanglaDigits(MAX_ICE_BREAKERS)}টি প্রশ্ন যোগ হয়েছে`
                    : 'নতুন প্রশ্ন যোগ করুন'}
                </span>
              </button>
            </div>
          )}

          {activeTab === 'quickReplies' && (
            <div className="space-y-4" data-testid="messenger-quick-replies-editor">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-slate-900 dark:text-white">
                    উত্তরের নিচের বাটন (Quick Replies)
                  </p>
                  <p className="text-[12px] text-slate-600 dark:text-slate-400 mt-0.5">
                    AI উত্তরের নিচে ছোট বাটন চিপ হিসেবে দেখাবে যাতে গ্রাহক এক ট্যাপেই পরের প্রশ্ন করতে পারেন।
                  </p>
                </div>
                <ToggleBtn
                  checked={draft.quickRepliesEnabled}
                  ariaLabel="উত্তরের নিচের বাটন চালু বা বন্ধ"
                  testId="messenger-qr-master-toggle"
                  onChange={(next) => {
                    setNotice(null);
                    setDraft((prev) => ({ ...prev, quickRepliesEnabled: next }));
                  }}
                />
              </div>

              {/* Default toggleable chips */}
              <div className="space-y-2">
                <p className="text-[12.5px] font-semibold text-slate-700 dark:text-slate-300">
                  প্রস্তাবিত বাটন
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {draft.quickReplies
                    .filter((q) => q.isDefault)
                    .map((chip) => (
                      <div
                        key={chip.id}
                        className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2.5 ${
                          chip.enabled && draft.quickRepliesEnabled
                            ? 'bg-white dark:bg-slate-900/80 border-slate-200 dark:border-slate-700'
                            : 'bg-slate-50 dark:bg-slate-900/30 border-slate-200/80 dark:border-slate-800 opacity-75'
                        }`}
                      >
                        <span className="text-[13px] font-medium text-slate-900 dark:text-white truncate">
                          {chip.label}
                        </span>
                        <ToggleBtn
                          checked={chip.enabled}
                          ariaLabel={`${chip.label} চালু বা বন্ধ`}
                          testId={`messenger-qr-toggle-${chip.id}`}
                          onChange={(next) => updateQuickReply(chip.id, { enabled: next })}
                        />
                      </div>
                    ))}
                </div>
              </div>

              {/* Custom chips (max 6) */}
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12.5px] font-semibold text-slate-700 dark:text-slate-300">
                    কাস্টম বাটন
                  </p>
                  <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                    {toBanglaDigits(customQuickReplies.length)}/{toBanglaDigits(MAX_CUSTOM_QUICK_REPLIES)}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    maxLength={MAX_QUICK_REPLY_LABEL_LEN}
                    value={newCustomQrLabel}
                    data-testid="messenger-qr-custom-input"
                    onChange={(e) => setNewCustomQrLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustomQuickReply();
                      }
                    }}
                    placeholder="যেমন: রিটার্ন পলিসি"
                    className="flex-1 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/70 text-[13px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E]"
                  />
                  <button
                    type="button"
                    data-testid="messenger-qr-add-btn"
                    disabled={
                      !newCustomQrLabel.trim() ||
                      customQuickReplies.length >= MAX_CUSTOM_QUICK_REPLIES
                    }
                    onClick={addCustomQuickReply}
                    className="h-10 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0 transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>যোগ করুন</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Messenger-এ ছোট ও স্পষ্ট লেখা (২০ অক্ষরের ভেতরে) সবচেয়ে ভালো দেখায়।
                </p>

                {customQuickReplies.length > 0 && (
                  <div className="space-y-2">
                    {customQuickReplies.map((chip, idx) => (
                      <div
                        key={chip.id}
                        data-testid={`messenger-qr-custom-row-${idx}`}
                        className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 flex flex-wrap sm:flex-nowrap items-center gap-2"
                      >
                        <input
                          type="text"
                          maxLength={MAX_QUICK_REPLY_LABEL_LEN}
                          value={chip.label}
                          onChange={(e) => updateQuickReply(chip.id, { label: e.target.value })}
                          className="flex-1 min-w-[140px] h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                        />
                        <div className="flex items-center gap-1 shrink-0">
                          <ToggleBtn
                            checked={chip.enabled}
                            ariaLabel={`${chip.label} চালু বা বন্ধ`}
                            onChange={(next) => updateQuickReply(chip.id, { enabled: next })}
                          />
                          <button
                            type="button"
                            disabled={idx === 0}
                            aria-label="উপরে তুলুন"
                            onClick={() => moveCustomQuickReply(chip.id, -1)}
                            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer disabled:opacity-35"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === customQuickReplies.length - 1}
                            aria-label="নিচে নামান"
                            onClick={() => moveCustomQuickReply(chip.id, 1)}
                            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer disabled:opacity-35"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          {confirmDeleteId === chip.id ? (
                            <button
                              type="button"
                              onClick={() => removeCustomQuickReply(chip.id)}
                              className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-[11.5px] font-semibold cursor-pointer"
                            >
                              মুছুন
                            </button>
                          ) : (
                            <button
                              type="button"
                              aria-label="কাস্টম বাটন মুছুন"
                              onClick={() => setConfirmDeleteId(chip.id)}
                              className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'persistentMenu' && (
            <div className="space-y-3.5" data-testid="messenger-persistent-menu-editor">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-slate-900 dark:text-white">
                    স্থায়ী মেনু (Persistent Menu)
                  </p>
                  <p className="text-[12px] text-slate-600 dark:text-slate-400 mt-0.5">
                    চ্যাট বক্সের পাশে থাকা মেনু বাটনে ক্লিক করলে এই লিংকগুলো দেখাবে।
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[12px] font-medium text-slate-600 dark:text-slate-400 tabular-nums">
                    {toBanglaDigits(draft.persistentMenu.length)}/{toBanglaDigits(MAX_PERSISTENT_MENU_ITEMS)}
                  </span>
                  <ToggleBtn
                    checked={draft.persistentMenuEnabled}
                    ariaLabel="স্থায়ী মেনু চালু বা বন্ধ"
                    testId="messenger-pm-master-toggle"
                    onChange={(next) => {
                      setNotice(null);
                      setDraft((prev) => ({ ...prev, persistentMenuEnabled: next }));
                    }}
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                {draft.persistentMenu.map((item, idx) => {
                  const urlInvalid = Boolean(
                    item.enabled && item.url.trim() && !isValidMessengerMenuUrl(item.url)
                  );
                  return (
                    <div
                      key={item.id}
                      data-testid={`messenger-pm-row-${idx}`}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                          মেনু #{toBanglaDigits(idx + 1)}
                        </span>
                        <div className="flex items-center gap-1">
                          <ToggleBtn
                            checked={item.enabled}
                            ariaLabel={`মেনু ${toBanglaDigits(idx + 1)} চালু বা বন্ধ`}
                            onChange={(next) => updateMenuItem(item.id, { enabled: next })}
                          />
                          <button
                            type="button"
                            disabled={idx === 0}
                            aria-label="উপরে তুলুন"
                            onClick={() => moveMenuItem(idx, -1)}
                            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer disabled:opacity-35"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === draft.persistentMenu.length - 1}
                            aria-label="নিচে নামান"
                            onClick={() => moveMenuItem(idx, 1)}
                            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer disabled:opacity-35"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          {confirmDeleteId === item.id ? (
                            <button
                              type="button"
                              onClick={() => removeMenuItem(item.id)}
                              className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-[11.5px] font-semibold cursor-pointer"
                            >
                              মুছুন
                            </button>
                          ) : (
                            <button
                              type="button"
                              aria-label="মেনু আইটেম মুছুন"
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-[150px_minmax(0,1fr)] gap-2.5">
                        <div className="space-y-1">
                          <label
                            htmlFor={`pm-title-${item.id}`}
                            className="text-[11.5px] font-semibold text-slate-600 dark:text-slate-400"
                          >
                            নাম
                          </label>
                          <input
                            id={`pm-title-${item.id}`}
                            type="text"
                            maxLength={MAX_PERSISTENT_MENU_TITLE_LEN}
                            value={item.title}
                            data-testid={`messenger-pm-title-${idx}`}
                            onChange={(e) => updateMenuItem(item.id, { title: e.target.value })}
                            placeholder="ওয়েবসাইট"
                            className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/70 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label
                            htmlFor={`pm-url-${item.id}`}
                            className="text-[11.5px] font-semibold text-slate-600 dark:text-slate-400"
                          >
                            লিংক (URL)
                          </label>
                          <input
                            id={`pm-url-${item.id}`}
                            type="url"
                            maxLength={MAX_PERSISTENT_MENU_URL_LEN}
                            value={item.url}
                            data-testid={`messenger-pm-url-${idx}`}
                            onChange={(e) => updateMenuItem(item.id, { url: e.target.value })}
                            placeholder="https://kenaxbd.com"
                            className={`w-full h-9 px-3 rounded-lg border bg-white dark:bg-slate-950/70 text-[13px] text-slate-900 dark:text-white focus:outline-none ${
                              urlInvalid
                                ? 'border-rose-400 focus:border-rose-500'
                                : 'border-slate-200 dark:border-slate-700 focus:border-[#0F766E]'
                            }`}
                          />
                          {urlInvalid && (
                            <p className="text-[11px] text-rose-600 dark:text-rose-400">
                              সঠিক লিংক দিন (যেমন: https://kenaxbd.com অথবা /shop)
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                data-testid="messenger-pm-add-btn"
                disabled={draft.persistentMenu.length >= MAX_PERSISTENT_MENU_ITEMS}
                onClick={addMenuItem}
                className="w-full min-h-[40px] px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 hover:bg-slate-100 dark:hover:bg-slate-800/70 text-[13px] font-semibold text-[#0F766E] dark:text-teal-400 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>মেনু আইটেম যোগ করুন</span>
              </button>
            </div>
          )}

          {/* Save Notice */}
          {notice && (
            <div
              role={notice.type === 'err' ? 'alert' : 'status'}
              data-testid="messenger-buttons-notice"
              className={`px-3.5 py-2.5 rounded-xl border text-[12.5px] font-medium flex items-start gap-2 ${
                notice.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-200'
              }`}
            >
              {notice.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="flex-1">{notice.text}</span>
              <button
                type="button"
                aria-label="বার্তা বন্ধ করুন"
                onClick={() => setNotice(null)}
                className="text-current opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Footer Save Bar */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
              {validationError ||
                'সংরক্ষণ করলে ড্যাশবোর্ডে সেভ হবে; Messenger-এ পাঠাতে Worker Sync প্রয়োজন।'}
            </p>
            <div className="flex items-center gap-2 ml-auto">
              {isDirty && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDiscard}
                  className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[12.5px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>বাতিল</span>
                </button>
              )}
              <button
                type="button"
                data-testid="messenger-buttons-save-btn"
                disabled={saving || Boolean(validationError)}
                onClick={() => void handleSave()}
                className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>সংরক্ষণ হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>সংরক্ষণ করুন</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT: MOCK MESSENGER PHONE PREVIEW */}
        <div
          data-testid="messenger-phone-preview"
          className="w-full max-w-[300px] mx-auto min-[1280px]:mx-0 min-[1280px]:sticky min-[1280px]:top-4 space-y-2"
        >
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-[12px] font-semibold text-slate-700 dark:text-slate-300">
              Messenger প্রিভিউ
            </span>
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              {(
                [
                  { key: 'start' as PreviewModeKey, label: 'শুরু' },
                  { key: 'chat' as PreviewModeKey, label: 'বাটন' },
                  { key: 'menu' as PreviewModeKey, label: 'মেনু' },
                ]
              ).map((pm) => (
                <button
                  key={pm.key}
                  type="button"
                  onClick={() => {
                    setPreviewMode(pm.key);
                    if (pm.key !== 'start') setPreviewSelectedIbId(null);
                  }}
                  className={`px-2 py-1 rounded-md text-[10.5px] font-semibold cursor-pointer transition-colors ${
                    previewMode === pm.key
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                  }`}
                >
                  {pm.label}
                </button>
              ))}
            </div>
          </div>

          {/* Phone shell */}
          <div className="rounded-[26px] border-[3px] border-slate-800 dark:border-slate-700 bg-white dark:bg-slate-950 shadow-lg overflow-hidden flex flex-col h-[460px]">
            {/* Messenger Header */}
            <div className="px-3.5 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5 shrink-0">
              <div className="w-8 h-8 rounded-full bg-[#1877F2] text-white text-[12px] font-bold flex items-center justify-center shrink-0">
                {storeName.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-bold text-slate-900 dark:text-white truncate leading-tight">
                  {storeName}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                  সাধারণত সাথে সাথেই উত্তর দেয়
                </p>
              </div>
            </div>

            {/* Phone Body */}
            <div className="flex-1 p-3 bg-slate-50 dark:bg-slate-950 overflow-y-auto flex flex-col justify-end gap-2.5">
              {previewMode === 'start' && (
                <>
                  {!previewSelectedIb ? (
                    <div className="my-auto text-center space-y-1.5 px-2">
                      <div className="w-12 h-12 rounded-full bg-[#1877F2]/10 text-[#1877F2] flex items-center justify-center mx-auto">
                        <Bot className="w-6 h-6" />
                      </div>
                      <p className="text-[13px] font-bold text-slate-900 dark:text-white">
                        {storeName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        ট্যাপ করে দেখুন কোন প্রশ্ন গেলে কী উত্তর দেখাবে
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2 mt-auto">
                      <div className="flex justify-end">
                        <div className="max-w-[85%] px-3 py-2 rounded-2xl rounded-br-md bg-[#1877F2] text-white text-[12px] leading-snug">
                          {previewSelectedIb.question}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <div className="max-w-[90%] px-3 py-2 rounded-2xl rounded-bl-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11.5px] text-slate-800 dark:text-slate-100 leading-relaxed">
                          {previewSelectedIb.replyMode === 'fixed'
                            ? previewSelectedIb.fixedReply || 'এখনো উত্তর লেখা হয়নি।'
                            : 'এই প্রশ্নের উত্তর AI নিজে তৈরি করে পাঠাবে।'}
                        </div>
                        <span className="inline-block px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-[9.5px] font-semibold text-slate-600 dark:text-slate-400">
                          {previewSelectedIb.replyMode === 'fixed'
                            ? 'সেট করা উত্তর · AI খরচ নেই'
                            : 'AI উত্তর'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewSelectedIbId(null)}
                        className="text-[10.5px] font-semibold text-[#1877F2] hover:underline cursor-pointer"
                      >
                        শুরুর প্রশ্নগুলো আবার দেখুন
                      </button>
                    </div>
                  )}

                  {!previewSelectedIb && (
                    <div className="space-y-1.5" data-testid="preview-ice-breakers">
                      {enabledIceBreakers.length === 0 ? (
                        <p className="text-[11px] text-center text-slate-400 py-2">
                          কোনো শুরুর প্রশ্ন চালু নেই
                        </p>
                      ) : (
                        enabledIceBreakers.map((ib) => (
                          <button
                            key={ib.id}
                            type="button"
                            onClick={() => setPreviewSelectedIbId(ib.id)}
                            className="w-full px-3 py-2 rounded-xl border border-[#1877F2]/30 bg-white dark:bg-slate-900 hover:bg-[#1877F2]/5 text-left text-[11.5px] font-semibold text-[#1877F2] dark:text-sky-400 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                          >
                            <span className="truncate">{ib.question}</span>
                            <span className="text-[9.5px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                              {ib.replyMode === 'fixed' ? 'ফিক্সড' : 'AI'}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </>
              )}

              {previewMode === 'chat' && (
                <div className="space-y-2.5 mt-auto">
                  <div className="flex justify-end">
                    <div className="max-w-[82%] px-3 py-1.5 rounded-2xl rounded-br-md bg-[#1877F2] text-white text-[12px]">
                      আসসালামু আলাইকুম
                    </div>
                  </div>
                  <div className="max-w-[88%] px-3 py-2 rounded-2xl rounded-bl-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11.5px] text-slate-800 dark:text-slate-100 leading-relaxed">
                    ওয়ালাইকুম আসসালাম! আপনাকে কীভাবে সাহায্য করতে পারি? নিচের বাটন থেকে বেছে নিতে পারেন।
                  </div>
                  <div
                    className="flex flex-wrap gap-1.5 pt-0.5"
                    data-testid="preview-quick-replies"
                  >
                    {enabledQuickReplies.length === 0 ? (
                      <p className="text-[11px] text-slate-400">
                        কোনো উত্তরের বাটন চালু নেই
                      </p>
                    ) : (
                      enabledQuickReplies.map((qr) => (
                        <span
                          key={qr.id}
                          className="px-2.5 py-1 rounded-full border border-[#1877F2]/40 bg-white dark:bg-slate-900 text-[11px] font-semibold text-[#1877F2] dark:text-sky-400"
                        >
                          {qr.label}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              )}

              {previewMode === 'menu' && (
                <div className="space-y-2 mt-auto">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
                    <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Menu className="w-3.5 h-3.5" />
                      <span>স্থায়ী মেনু</span>
                    </div>
                    <div
                      className="divide-y divide-slate-100 dark:divide-slate-800"
                      data-testid="preview-persistent-menu"
                    >
                      {enabledMenuItems.length === 0 ? (
                        <p className="px-3 py-4 text-[11px] text-center text-slate-400">
                          স্থায়ী মেনু বন্ধ আছে
                        </p>
                      ) : (
                        enabledMenuItems.map((pm) => (
                          <div
                            key={pm.id}
                            className="px-3 py-2.5 flex items-center justify-between gap-2 text-[12px] font-medium text-slate-800 dark:text-slate-100"
                          >
                            <span className="truncate">{pm.title}</span>
                            <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Messenger Composer Mock */}
            <div className="px-2.5 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0">
              <button
                type="button"
                aria-label="স্থায়ী মেনু প্রিভিউ"
                onClick={() => setPreviewMode((m) => (m === 'menu' ? 'chat' : 'menu'))}
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                  previewMode === 'menu'
                    ? 'bg-[#1877F2]/15 text-[#1877F2]'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="flex-1 h-7 px-3 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-400 flex items-center">
                মেসেজ লিখুন...
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
