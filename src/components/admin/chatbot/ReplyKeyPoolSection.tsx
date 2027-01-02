import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  GripVertical,
  Info,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { ReplyKeyPoolEntry, ReplyKeyPoolSlot } from '../../../types';
import {
  deleteAiEngineConnection,
  saveAiAssistantProviderKey,
  type AiProviderKeyStatus,
} from '../../../lib/chatBotApiClient';
import {
  allocateNextReplyPoolSlot,
  computeReplyKeyPoolStatuses,
  DEFAULT_REPLY_KEY_MODEL,
  defaultLabelForSlot,
  EXTRA_REPLY_KEY_POOL_SLOTS,
  isExistingEnginePoolSlot,
  isReplyPoolExtraSlot,
  movePoolEntry,
  REPLY_KEY_POOL_NOTE_BN,
  resolveReplyKeyPool,
  type ReplyKeyRuntimeStatus,
} from '../../../lib/replyKeyPool';
import { toBanglaDigits } from '../../../utils/formatters';

interface ReplyKeyPoolSectionProps {
  savedPool?: ReplyKeyPoolEntry[];
  aiKeyStatuses?: Record<string, AiProviderKeyStatus>;
  engineCooldowns?: Record<string, number | string>;
  loading?: boolean;
  onSavePool: (nextPool: ReplyKeyPoolEntry[]) => Promise<boolean>;
  onRefreshStatus?: () => Promise<void>;
}

const STATUS_DOT_CLASS: Record<ReplyKeyRuntimeStatus, string> = {
  active: 'bg-emerald-500',
  waiting: 'bg-sky-500',
  quota_exhausted: 'bg-amber-500',
  off: 'bg-slate-400',
  missing: 'bg-rose-500',
};

const STATUS_TEXT_CLASS: Record<ReplyKeyRuntimeStatus, string> = {
  active: 'text-emerald-700 dark:text-emerald-400',
  waiting: 'text-sky-700 dark:text-sky-300',
  quota_exhausted: 'text-amber-700 dark:text-amber-400',
  off: 'text-slate-500 dark:text-slate-400',
  missing: 'text-rose-700 dark:text-rose-400',
};

export const ReplyKeyPoolSection: React.FC<ReplyKeyPoolSectionProps> = ({
  savedPool,
  aiKeyStatuses = {},
  engineCooldowns,
  loading = false,
  onSavePool,
  onRefreshStatus,
}) => {
  // Optimistic local overrides for newly added/deleted server slots until parent refresh settles
  const [localSlotStatus, setLocalSlotStatus] = useState<
    Record<string, AiProviderKeyStatus | null>
  >({});

  const mergedKeyStatuses = useMemo(() => {
    const out: Record<string, AiProviderKeyStatus> = { ...aiKeyStatuses };
    for (const [slot, val] of Object.entries(localSlotStatus)) {
      if (val === null) {
        delete out[slot];
      } else {
        out[slot] = val;
      }
    }
    return out;
  }, [aiKeyStatuses, localSlotStatus]);

  const pool = useMemo(
    () => resolveReplyKeyPool(savedPool, mergedKeyStatuses),
    [savedPool, mergedKeyStatuses]
  );

  const itemStatuses = useMemo(
    () => computeReplyKeyPoolStatuses(pool, mergedKeyStatuses, engineCooldowns),
    [pool, mergedKeyStatuses, engineCooldowns]
  );

  const enabledCount = useMemo(() => pool.filter((e) => e.enabled).length, [pool]);
  const nextFreeSlot = useMemo(
    () => allocateNextReplyPoolSlot(pool, mergedKeyStatuses),
    [pool, mergedKeyStatuses]
  );

  // Detect if existing Gemini / Built-in keys are saved on server but removed from the pool
  const missingExistingSlots = useMemo(() => {
    const inPool = new Set(pool.map((e) => e.slot));
    const slots: ReplyKeyPoolSlot[] = [];
    for (const s of ['gemini', 'kenax_default'] as const) {
      const ks = mergedKeyStatuses[s];
      if (!inPool.has(s) && Boolean(ks?.configured || ks?.hasKey)) {
        slots.push(s);
      }
    }
    return slots;
  }, [pool, mergedKeyStatuses]);

  const geminiMasked = String(mergedKeyStatuses.gemini?.maskedKey || '').trim();

  // Add form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newKeyInput, setNewKeyInput] = useState('');
  const [showNewKey, setShowNewKey] = useState(false);
  const [adding, setAdding] = useState(false);

  // Inline label editing
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');

  // Busy / feedback / confirm delete
  const [busyId, setBusyId] = useState<string | null>(null);
  const [savingPool, setSavingPool] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ReplyKeyPoolEntry | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const trimmedNewKey = newKeyInput.trim();
  const isBusy = adding || savingPool || busyId !== null;

  const persistPool = async (
    nextPool: ReplyKeyPoolEntry[],
    okMsg?: string
  ): Promise<boolean> => {
    setSavingPool(true);
    setNotice(null);
    try {
      const ok = await onSavePool(nextPool);
      if (!ok) {
        setNotice({ type: 'err', text: 'রিপ্লাই কী পুল সংরক্ষণ করা যায়নি' });
        return false;
      }
      if (okMsg) setNotice({ type: 'ok', text: okMsg });
      return true;
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'রিপ্লাই কী পুল সংরক্ষণ করা যায়নি' });
      return false;
    } finally {
      setSavingPool(false);
    }
  };

  const handleToggleEnabled = async (entry: ReplyKeyPoolEntry) => {
    if (isBusy) return;
    setBusyId(entry.id);
    const nowIso = new Date().toISOString();
    const nextPool = pool.map((item) =>
      item.id === entry.id ? { ...item, enabled: !item.enabled, updatedAt: nowIso } : item
    );
    await persistPool(
      nextPool,
      !entry.enabled ? `${entry.label} চালু করা হয়েছে` : `${entry.label} বন্ধ করা হয়েছে`
    );
    setBusyId(null);
  };

  const handleMove = async (fromIndex: number, toIndex: number) => {
    if (isBusy || fromIndex === toIndex) return;
    const nextPool = movePoolEntry(pool, fromIndex, toIndex);
    if (nextPool === pool) return;
    await persistPool(nextPool, 'কী ক্রম সংরক্ষণ করা হয়েছে');
  };

  const startEditLabel = (entry: ReplyKeyPoolEntry) => {
    setEditingId(entry.id);
    setEditingLabel(entry.label);
    setNotice(null);
  };

  const saveEditLabel = async (entry: ReplyKeyPoolEntry) => {
    const clean = editingLabel.trim().slice(0, 60);
    if (!clean) {
      setNotice({ type: 'err', text: 'কী-এর একটি নাম লিখুন' });
      return;
    }
    if (clean === entry.label) {
      setEditingId(null);
      return;
    }
    setBusyId(entry.id);
    const nowIso = new Date().toISOString();
    const nextPool = pool.map((item) =>
      item.id === entry.id ? { ...item, label: clean, updatedAt: nowIso } : item
    );
    const ok = await persistPool(nextPool, 'কী-এর নাম হালনাগাদ করা হয়েছে');
    if (ok) setEditingId(null);
    setBusyId(null);
  };

  const handleRestoreExistingKeys = async () => {
    if (isBusy || missingExistingSlots.length === 0) return;
    const nowIso = new Date().toISOString();
    const additions: ReplyKeyPoolEntry[] = missingExistingSlots.map((slot) => ({
      id: slot,
      slot,
      label: defaultLabelForSlot(slot),
      enabled: true,
      model: DEFAULT_REPLY_KEY_MODEL,
      updatedAt: nowIso,
    }));
    await persistPool([...additions, ...pool], 'ইঞ্জিন কী পুলে যুক্ত করা হয়েছে');
  };

  const handleAddKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    if (!nextFreeSlot) {
      setNotice({
        type: 'err',
        text: `সর্বোচ্চ ${toBanglaDigits(EXTRA_REPLY_KEY_POOL_SLOTS.length)}টি অতিরিক্ত কী যোগ করা হয়েছে`,
      });
      return;
    }
    if (trimmedNewKey.length < 8) {
      setNotice({ type: 'err', text: 'সঠিক API কী লিখুন (কমপক্ষে ৮ অক্ষর)' });
      return;
    }

    const slot = nextFreeSlot;
    const label =
      newLabel.trim().slice(0, 60) || `Key ${toBanglaDigits(pool.length + 1)}`;

    setAdding(true);
    setNotice(null);
    try {
      const saveRes = await saveAiAssistantProviderKey({
        provider: slot,
        model: DEFAULT_REPLY_KEY_MODEL,
        apiKey: trimmedNewKey,
      });

      if (!saveRes.ok || !saveRes.configured) {
        setNotice({
          type: 'err',
          text: saveRes.error || 'নতুন API কী সংরক্ষণ করা যায়নি',
        });
        return;
      }

      const safeMasked = String(saveRes.maskedKey || '').trim() || '••••';
      const nowIso = saveRes.updatedAt || new Date().toISOString();

      setLocalSlotStatus((prev) => ({
        ...prev,
        [slot]: {
          provider: slot,
          configured: true,
          hasKey: true,
          maskedKey: safeMasked,
          updatedAt: nowIso,
        },
      }));

      const nextEntry: ReplyKeyPoolEntry = {
        id: slot,
        slot,
        label,
        enabled: true,
        model: DEFAULT_REPLY_KEY_MODEL,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const nextPool = [...pool.filter((item) => item.slot !== slot), nextEntry];
      const poolOk = await onSavePool(nextPool);

      setNewKeyInput('');
      setNewLabel('');
      setShowNewKey(false);
      setShowAddForm(false);

      if (poolOk) {
        setNotice({
          type: 'ok',
          text: `"${label}" নিরাপদে পুলে যুক্ত হয়েছে (${safeMasked})।`,
        });
      } else {
        setNotice({
          type: 'err',
          text: 'কী সার্ভারে সংরক্ষিত হয়েছে, কিন্তু পুল তালিকা আপডেট করা যায়নি — রিলোড করে দেখুন।',
        });
      }

      if (onRefreshStatus) {
        await onRefreshStatus().catch(() => {});
      }
    } catch (err: any) {
      setNotice({
        type: 'err',
        text: err?.message || 'নতুন API কী সংরক্ষণ করা যায়নি',
      });
    } finally {
      setAdding(false);
    }
  };

  const executeDelete = async () => {
    if (!confirmDelete || isBusy) return;
    const target = confirmDelete;
    setBusyId(target.id);
    setNotice(null);
    try {
      // Extra pool slots own their dedicated server secret slot — delete server key too.
      // Existing engine slots (gemini, kenax_default) keep their engine card key untouched.
      if (isReplyPoolExtraSlot(target.slot)) {
        const res = await deleteAiEngineConnection(target.slot);
        if (!res.ok) {
          setNotice({
            type: 'err',
            text: res.error || 'কী মুছে ফেলা যায়নি',
          });
          setBusyId(null);
          setConfirmDelete(null);
          return;
        }
        setLocalSlotStatus((prev) => ({
          ...prev,
          [target.slot]: null,
        }));
      }

      const nextPool = pool.filter((item) => item.id !== target.id);
      const ok = await onSavePool(nextPool);
      if (ok) {
        setNotice({
          type: 'ok',
          text: isExistingEnginePoolSlot(target.slot)
            ? `"${target.label}" রিপ্লাই পুল থেকে সরানো হয়েছে (ইঞ্জিন কার্ডের কী অপরিবর্তিত)।`
            : `"${target.label}" নিরাপদে মুছে ফেলা হয়েছে।`,
        });
      } else {
        setNotice({ type: 'err', text: 'পুল তালিকা হালনাগাদ করা যায়নি' });
      }
      if (onRefreshStatus && isReplyPoolExtraSlot(target.slot)) {
        await onRefreshStatus().catch(() => {});
      }
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'কী মুছে ফেলা যায়নি' });
    } finally {
      setBusyId(null);
      setConfirmDelete(null);
    }
  };

  return (
    <section
      aria-label="রিপ্লাই কী পুল"
      data-testid="reply-key-pool-section"
      className="space-y-2.5"
    >
      <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[15.5px] font-semibold text-slate-900 dark:text-white leading-[1.35]">
                  রিপ্লাই কী পুল
                </h2>
                {pool.length > 0 && (
                  <span
                    data-testid="reply-key-pool-count"
                    className="text-[12px] font-medium text-slate-500 dark:text-slate-400 tabular-nums"
                  >
                    {toBanglaDigits(pool.length)}টি কী · {toBanglaDigits(enabledCount)}টি চালু
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[13px] text-slate-600 dark:text-slate-400 leading-[1.45]">
                একটি কী-এর কোটা শেষ হলে পরের কী নিজে থেকেই চালু হবে। XADIK AI ও ছবি চেনার কী এই পুল থেকে আলাদা থাকে।
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="reply-key-pool-toggle-add-btn"
            disabled={isBusy || (!showAddForm && !nextFreeSlot)}
            onClick={() => {
              setShowAddForm((prev) => !prev);
              setNotice(null);
            }}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            {showAddForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{showAddForm ? 'বন্ধ করুন' : 'নতুন কী যোগ করুন'}</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4">
          {/* Mandatory Quota & Reset Note */}
          <div
            data-testid="reply-key-pool-note"
            className="rounded-xl bg-amber-50/75 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/60 px-3.5 py-2.5 flex items-start gap-2.5"
          >
            <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="text-[12.5px] text-amber-900 dark:text-amber-200 leading-[1.55]">
              {REPLY_KEY_POOL_NOTE_BN}
            </p>
          </div>

          {/* Feedback Notice */}
          {notice && (
            <div
              role="status"
              data-testid="reply-key-pool-notice"
              className={`rounded-xl border px-3.5 py-2.5 text-[13px] font-medium flex items-start gap-2 ${
                notice.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800/70 dark:text-emerald-300'
                  : 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/40 dark:border-rose-800/70 dark:text-rose-300'
              }`}
            >
              {notice.type === 'ok' ? (
                <Check className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-[1.45]">{notice.text}</span>
            </div>
          )}

          {/* Add New Key Form */}
          {showAddForm && (
            <form
              onSubmit={(e) => void handleAddKey(e)}
              data-testid="reply-key-pool-add-form"
              className="rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700/80 p-3.5 sm:p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[14px] font-semibold text-slate-900 dark:text-white">
                  নতুন কী যোগ করুন
                </h3>
                {nextFreeSlot && (
                  <span className="text-[11.5px] font-mono text-slate-500 dark:text-slate-400">
                    স্লট: {nextFreeSlot}
                  </span>
                )}
              </div>

              {!nextFreeSlot ? (
                <p className="text-[13px] text-rose-700 dark:text-rose-400">
                  সর্বোচ্চ {toBanglaDigits(EXTRA_REPLY_KEY_POOL_SLOTS.length)}টি অতিরিক্ত কী যোগ করা হয়েছে। নতুন কী যোগ করতে একটি পুরোনো কী মুছে ফেলুন।
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.4fr)] gap-3">
                  <div>
                    <label
                      htmlFor="reply-pool-new-label"
                      className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      কী-এর নাম
                    </label>
                    <input
                      id="reply-pool-new-label"
                      type="text"
                      data-testid="reply-key-pool-new-label-input"
                      value={newLabel}
                      onChange={(e) => setNewLabel(e.target.value)}
                      placeholder={`যেমন: Key ${toBanglaDigits(pool.length + 1)}`}
                      maxLength={60}
                      disabled={adding}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-[13.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 disabled:opacity-60"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="reply-pool-new-key"
                      className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      API কী
                    </label>
                    <div className="relative">
                      <input
                        id="reply-pool-new-key"
                        type={showNewKey ? 'text' : 'password'}
                        autoComplete="new-password"
                        spellCheck={false}
                        data-testid="reply-key-pool-new-key-input"
                        value={newKeyInput}
                        onChange={(e) => {
                          setNewKeyInput(e.target.value);
                          if (notice) setNotice(null);
                        }}
                        placeholder="নতুন Gemini API কী পেস্ট করুন"
                        disabled={adding}
                        className="w-full min-h-[42px] pl-3 pr-10 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-[13.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 disabled:opacity-60"
                      />
                      <button
                        type="button"
                        aria-label={showNewKey ? 'API কী লুকান' : 'API কী দেখুন'}
                        data-testid="reply-key-pool-new-key-eye-toggle"
                        onClick={() => setShowNewKey((prev) => !prev)}
                        className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        {showNewKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <p className="text-[12px] text-slate-500 dark:text-slate-400">
                  কী সার্ভারে নিরাপদে সংরক্ষিত থাকে — রিলোডের পর শুধু masked আকারে দেখাবে।
                </p>
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    disabled={adding}
                    onClick={() => {
                      setShowAddForm(false);
                      setNewKeyInput('');
                      setNewLabel('');
                      setShowNewKey(false);
                    }}
                    className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[13px] font-medium cursor-pointer disabled:opacity-45"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    data-testid="reply-key-pool-save-new-btn"
                    disabled={adding || !nextFreeSlot || !trimmedNewKey}
                    className="min-h-[38px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {adding && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>সংরক্ষণ করুন</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Ordered Pool List or Honest Empty State */}
          {loading && pool.length === 0 ? (
            <div className="py-8 flex items-center justify-center gap-2 text-[13px] text-slate-500 dark:text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>রিপ্লাই কী পুল লোড হচ্ছে...</span>
            </div>
          ) : pool.length === 0 ? (
            <div
              data-testid="reply-key-pool-empty"
              className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-[#0B1120]/60 px-4 py-8 text-center space-y-3"
            >
              <p className="text-[14px] font-semibold text-slate-800 dark:text-slate-200">
                পুলে কোনো রিপ্লাই কী নেই
              </p>
              <p className="text-[12.5px] text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-[1.5]">
                স্বয়ংক্রিয় কোটা রোটেশনের জন্য নতুন API কী যোগ করুন।
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddForm(true)}
                  className="min-h-[38px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>নতুন কী যোগ করুন</span>
                </button>
                {missingExistingSlots.length > 0 && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleRestoreExistingKeys()}
                    className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[13px] font-medium cursor-pointer disabled:opacity-45"
                  >
                    ইঞ্জিন কী পুনরায় যুক্ত করুন
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div
              role="list"
              aria-label="রিপ্লাই কী তালিকা"
              data-testid="reply-key-pool-list"
              className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200/80 dark:divide-slate-800 overflow-hidden"
            >
              {pool.map((entry, idx) => {
                const st = itemStatuses[entry.id] || {
                  status: 'missing' as const,
                  labelBn: 'কী নেই',
                  cooldownRemainingMs: 0,
                  hasKey: false,
                  maskedKey: '',
                };
                const isEditing = editingId === entry.id;
                const isSameAsGemini =
                  entry.slot === 'kenax_default' &&
                  Boolean(geminiMasked) &&
                  st.maskedKey === geminiMasked;
                const isDragOver = dragOverIndex === idx && dragIndex !== idx;

                return (
                  <div
                    key={entry.id}
                    role="listitem"
                    data-testid={`reply-key-pool-row-${entry.slot}`}
                    draggable={!isEditing && !isBusy}
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverIndex !== idx) setDragOverIndex(idx);
                    }}
                    onDragLeave={() => {
                      if (dragOverIndex === idx) setDragOverIndex(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragIndex !== null && dragIndex !== idx) {
                        void handleMove(dragIndex, idx);
                      }
                      setDragIndex(null);
                      setDragOverIndex(null);
                    }}
                    onDragEnd={() => {
                      setDragIndex(null);
                      setDragOverIndex(null);
                    }}
                    className={`px-3 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 transition-colors ${
                      isDragOver
                        ? 'bg-teal-50/70 dark:bg-teal-950/30'
                        : entry.enabled
                          ? 'bg-white dark:bg-[#111827]'
                          : 'bg-slate-50/80 dark:bg-[#0B1120]/70'
                    }`}
                  >
                    {/* Left: grip + position + name + masked key */}
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                      <span
                        title="টেনে ক্রম বদলান"
                        className="hidden sm:inline-flex text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing shrink-0"
                      >
                        <GripVertical className="w-4 h-4" />
                      </span>

                      <span
                        data-testid={`reply-key-pool-pos-${entry.slot}`}
                        className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[12px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center tabular-nums shrink-0 mt-0.5 sm:mt-0"
                      >
                        {toBanglaDigits(idx + 1)}
                      </span>

                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              autoFocus
                              data-testid={`reply-key-pool-label-input-${entry.slot}`}
                              value={editingLabel}
                              maxLength={60}
                              onChange={(e) => setEditingLabel(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void saveEditLabel(entry);
                                } else if (e.key === 'Escape') {
                                  setEditingId(null);
                                }
                              }}
                              className="min-w-0 flex-1 max-w-[220px] h-8 px-2.5 rounded-lg border border-[#0F766E] bg-white dark:bg-[#0B1120] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                            />
                            <button
                              type="button"
                              aria-label="নাম সংরক্ষণ করুন"
                              data-testid={`reply-key-pool-label-save-${entry.slot}`}
                              onClick={() => void saveEditLabel(entry)}
                              className="w-8 h-8 rounded-lg bg-[#0F766E] text-white inline-flex items-center justify-center cursor-pointer shrink-0"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="বাতিল"
                              onClick={() => setEditingId(null)}
                              className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 inline-flex items-center justify-center cursor-pointer shrink-0"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <button
                              type="button"
                              data-testid={`reply-key-pool-label-${entry.slot}`}
                              onClick={() => startEditLabel(entry)}
                              title="নাম পরিবর্তন করতে ক্লিক করুন"
                              className="text-[14px] font-semibold text-slate-900 dark:text-white hover:text-[#0F766E] dark:hover:text-teal-300 truncate max-w-full cursor-pointer text-left"
                            >
                              {entry.label}
                            </button>
                            <button
                              type="button"
                              aria-label={`${entry.label} নাম পরিবর্তন`}
                              onClick={() => startEditLabel(entry)}
                              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            {isExistingEnginePoolSlot(entry.slot) && (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                                ({entry.slot === 'gemini' ? 'ইঞ্জিন কী' : 'Built-in'})
                              </span>
                            )}
                          </div>
                        )}

                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px]">
                          <span
                            data-testid={`reply-key-pool-masked-${entry.slot}`}
                            className="font-mono text-slate-600 dark:text-slate-400"
                          >
                            {st.hasKey ? st.maskedKey || '••••' : 'কী সংরক্ষিত নেই'}
                          </span>
                          <span
                            data-testid={`reply-key-pool-status-${entry.slot}`}
                            className={`inline-flex items-center gap-1 font-medium ${STATUS_TEXT_CLASS[st.status]}`}
                          >
                            <span
                              aria-hidden="true"
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT_CLASS[st.status]}`}
                            />
                            <span>{st.labelBn}</span>
                          </span>
                          {isSameAsGemini && (
                            <span className="text-[11px] text-amber-700 dark:text-amber-400">
                              (Gemini-এর একই কী)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: reorder buttons + ON/OFF switch + delete */}
                    <div className="flex items-center justify-end gap-1.5 pl-8 sm:pl-0 shrink-0">
                      <button
                        type="button"
                        aria-label={`${entry.label} উপরে তুলুন`}
                        title="উপরে তুলুন"
                        data-testid={`reply-key-pool-up-${entry.slot}`}
                        disabled={isBusy || idx === 0}
                        onClick={() => void handleMove(idx, idx - 1)}
                        className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`${entry.label} নিচে নামান`}
                        title="নিচে নামান"
                        data-testid={`reply-key-pool-down-${entry.slot}`}
                        disabled={isBusy || idx === pool.length - 1}
                        onClick={() => void handleMove(idx, idx + 1)}
                        className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={entry.enabled}
                        aria-label={
                          entry.enabled
                            ? `${entry.label} বন্ধ করুন`
                            : `${entry.label} চালু করুন`
                        }
                        data-testid={`reply-key-pool-toggle-${entry.slot}`}
                        disabled={isBusy}
                        onClick={() => void handleToggleEnabled(entry)}
                        className={`relative ml-1 w-10 h-6 rounded-full transition-colors cursor-pointer disabled:opacity-50 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${
                          entry.enabled ? 'bg-[#0F766E]' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                            entry.enabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>

                      <button
                        type="button"
                        aria-label={`${entry.label} মুছে ফেলুন`}
                        title="মুছে ফেলুন"
                        data-testid={`reply-key-pool-delete-${entry.slot}`}
                        disabled={isBusy}
                        onClick={() => setConfirmDelete(entry)}
                        className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:border-rose-200 dark:hover:border-rose-800 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors ml-0.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {pool.length > 0 && missingExistingSlots.length > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleRestoreExistingKeys()}
                className="text-[12.5px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer disabled:opacity-45"
              >
                + বাদ পড়া ইঞ্জিন কী আবার পুলে যুক্ত করুন
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="reply-key-pool-confirm-delete"
          className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4"
          onClick={() => {
            if (!isBusy) setConfirmDelete(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">
                {isExistingEnginePoolSlot(confirmDelete.slot)
                  ? 'পুল থেকে কী সরাবেন?'
                  : 'রিপ্লাই কী মুছবেন?'}
              </h3>
              <button
                type="button"
                disabled={isBusy}
                aria-label="বন্ধ করুন"
                onClick={() => setConfirmDelete(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-[13.5px] text-slate-600 dark:text-slate-300 leading-[1.55]">
                {isExistingEnginePoolSlot(confirmDelete.slot)
                  ? `"${confirmDelete.label}" শুধু রিপ্লাই কী পুল তালিকা থেকে সরানো হবে। মূল ইঞ্জিন কার্ডের সংরক্ষিত কী অপরিবর্তিত থাকবে।`
                  : `"${confirmDelete.label}" (${confirmDelete.slot}) রিপ্লাই পুল ও সার্ভার থেকে স্থায়ীভাবে মুছে ফেলা হবে। ছবি চেনার কী ও অন্যান্য ইঞ্জিন অপরিবর্তিত থাকবে।`}
              </p>
              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmDelete(null)}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[13.5px] font-medium cursor-pointer disabled:opacity-45"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  data-testid="reply-key-pool-confirm-delete-btn"
                  disabled={isBusy}
                  onClick={() => void executeDelete()}
                  className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[13.5px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
                >
                  {busyId === confirmDelete.id && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {isExistingEnginePoolSlot(confirmDelete.slot) ? 'পুল থেকে সরান' : 'মুছে ফেলুন'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
