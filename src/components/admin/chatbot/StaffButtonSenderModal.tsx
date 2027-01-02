import React, { useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Loader2,
  MousePointerClick,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ChatButtonActionType,
  ChatMessageButtonItem,
  Product,
  SavedStaffButtonSet,
  SiteSettings,
} from '../../../types';
import {
  BUTTON_ACTION_META,
  createSavedButtonSetRecord,
  MAX_BUTTON_LABEL_LEN,
  MAX_BUTTON_MESSAGE_TEXT_LEN,
  MAX_STAFF_MESSAGE_BUTTONS,
  normalizeBangladeshCallNumber,
  sanitizeMessageButtons,
  validateStaffButtonsDraft,
} from '../../../lib/chatButtonSets';
import { ChatMessageButtons } from '../../chat/ChatMessageButtons';

export interface StaffButtonSenderModalProps {
  open: boolean;
  channel?: string;
  channelSupported: boolean;
  products?: Product[];
  siteSettings?: SiteSettings;
  savedSets: SavedStaffButtonSet[];
  currentStaffName?: string;
  sending?: boolean;
  sendError?: string | null;
  onClose: () => void;
  onSend: (payload: {
    text: string;
    buttons: ChatMessageButtonItem[];
    buttonSetId?: string;
    buttonSetName?: string;
  }) => void;
  onSaveButtonSets?: (nextSets: SavedStaffButtonSet[]) => Promise<boolean> | boolean;
}

interface DraftButtonRow {
  id: string;
  label: string;
  action: ChatButtonActionType;
  replyText: string;
  url: string;
  productId: string;
  productName: string;
  phone: string;
}

function createEmptyButtonRow(defaultPhone = ''): DraftButtonRow {
  return {
    id: `btn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: '',
    action: 'reply_text',
    replyText: '',
    url: '',
    productId: '',
    productName: '',
    phone: defaultPhone,
  };
}

function toDraftRow(item: ChatMessageButtonItem, defaultPhone = ''): DraftButtonRow {
  return {
    id: item.id || `btn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: item.label || '',
    action: item.action || 'reply_text',
    replyText: item.replyText || '',
    url: item.url || '',
    productId: item.productId || '',
    productName: item.productName || '',
    phone: item.phone || defaultPhone,
  };
}

const CHANNEL_LABEL_BN: Record<string, string> = {
  messenger: 'Messenger',
  website: 'ওয়েবসাইট',
  whatsapp: 'WhatsApp',
};

export const StaffButtonSenderModal: React.FC<StaffButtonSenderModalProps> = ({
  open,
  channel = 'website',
  channelSupported,
  products = [],
  siteSettings,
  savedSets,
  currentStaffName,
  sending = false,
  sendError = null,
  onClose,
  onSend,
  onSaveButtonSets,
}) => {
  const defaultStorePhone = useMemo(
    () =>
      normalizeBangladeshCallNumber(
        siteSettings?.phone || siteSettings?.helplines?.[0] || siteSettings?.whatsappNumber
      ),
    [siteSettings?.phone, siteSettings?.helplines, siteSettings?.whatsappNumber]
  );

  const [messageText, setMessageText] = useState('');
  const [draftButtons, setDraftButtons] = useState<DraftButtonRow[]>(() => [
    createEmptyButtonRow(defaultStorePhone),
  ]);
  const [selectedSetId, setSelectedSetId] = useState<string>('');
  const [saveSetOpen, setSaveSetOpen] = useState(false);
  const [newSetName, setNewSetName] = useState('');
  const [savingSet, setSavingSet] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [setNotice, setSetNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    setSetNotice(null);
    setSaveSetOpen(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, sending, onClose]);

  const activeCatalogProducts = useMemo(
    () =>
      (products || [])
        .filter((p) => p && p.id && p.name && (p as any).status !== 'draft')
        .slice(0, 60),
    [products]
  );

  const previewButtons = useMemo(() => {
    const out: ChatMessageButtonItem[] = [];
    for (const row of draftButtons.slice(0, MAX_STAFF_MESSAGE_BUTTONS)) {
      const label = row.label.trim();
      if (!label) continue;
      out.push({
        id: row.id,
        label,
        action: row.action,
        ...(row.action === 'reply_text' ? { replyText: row.replyText.trim() || label } : {}),
        ...(row.action === 'open_link' || row.action === 'order_form'
          ? { url: row.url.trim() || '/shop' }
          : {}),
        ...(row.action === 'order_form' && row.productId
          ? { productId: row.productId, productName: row.productName }
          : {}),
        ...(row.action === 'call' ? { phone: row.phone.trim() || defaultStorePhone || '01700000000' } : {}),
      });
    }
    return out;
  }, [draftButtons, defaultStorePhone]);

  if (!open) return null;

  const updateRow = (idx: number, patch: Partial<DraftButtonRow>) => {
    setLocalError(null);
    setSelectedSetId('');
    setDraftButtons((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const handleApplySavedSet = (setItem: SavedStaffButtonSet) => {
    setLocalError(null);
    setSetNotice(null);
    setSelectedSetId(setItem.id);
    if (setItem.messageText) {
      setMessageText(setItem.messageText);
    }
    const rows = setItem.buttons.slice(0, MAX_STAFF_MESSAGE_BUTTONS).map((b) =>
      toDraftRow(b, defaultStorePhone)
    );
    setDraftButtons(rows.length > 0 ? rows : [createEmptyButtonRow(defaultStorePhone)]);
  };

  const handleSaveAsSet = async () => {
    setLocalError(null);
    setSetNotice(null);
    const name = newSetName.trim();
    if (!name) {
      setLocalError('সেভ করার জন্য সেটের একটি নাম লিখুন');
      return;
    }
    const sanitized = sanitizeMessageButtons(
      draftButtons.map((d) => ({
        id: d.id,
        label: d.label,
        action: d.action,
        replyText: d.replyText || d.label,
        url: d.action === 'order_form' && !d.url && d.productId ? `/?product=${encodeURIComponent(d.productId)}` : d.url,
        productId: d.productId || undefined,
        productName: d.productName || undefined,
        phone: d.phone,
      }))
    );
    if (sanitized.length === 0) {
      setLocalError('সেভ করার আগে কমপক্ষে ১টি সঠিক বাটন পূরণ করুন');
      return;
    }
    const record = createSavedButtonSetRecord({
      name,
      messageText: messageText.trim() || undefined,
      buttons: sanitized,
      updatedBy: currentStaffName,
    });
    if (!record) {
      setLocalError('বাটন সেট তৈরি করা যায়নি');
      return;
    }
    setSavingSet(true);
    try {
      const nextSets = [record, ...savedSets.filter((s) => s.id !== record.id)];
      if (onSaveButtonSets) {
        const ok = await onSaveButtonSets(nextSets);
        if (ok === false) {
          setLocalError('সেট সংরক্ষণ করা যায়নি');
          return;
        }
      }
      setSelectedSetId(record.id);
      setNewSetName('');
      setSaveSetOpen(false);
      setSetNotice(`"${record.name}" সেট সংরক্ষিত হয়েছে`);
    } finally {
      setSavingSet(false);
    }
  };

  const handleDeleteSavedSet = async (id: string) => {
    if (!onSaveButtonSets) return;
    const nextSets = savedSets.filter((s) => s.id !== id);
    await onSaveButtonSets(nextSets);
    if (selectedSetId === id) setSelectedSetId('');
  };

  const handleSubmitSend = () => {
    setLocalError(null);
    if (!channelSupported) {
      setLocalError('এই চ্যানেলে বাটন পাঠানো যাবে না');
      return;
    }
    const prepared = draftButtons.map((d) => ({
      id: d.id,
      label: d.label,
      action: d.action,
      replyText: d.action === 'reply_text' ? d.replyText.trim() || d.label.trim() : undefined,
      url:
        d.action === 'order_form' && !d.url.trim()
          ? d.productId
            ? `/?product=${encodeURIComponent(d.productId)}`
            : '/shop'
          : d.url.trim() || undefined,
      productId: d.action === 'order_form' && d.productId ? d.productId : undefined,
      productName: d.action === 'order_form' && d.productName ? d.productName : undefined,
      phone: d.action === 'call' ? d.phone : undefined,
    }));

    const validated = validateStaffButtonsDraft(messageText, prepared);
    if (!validated.ok) {
      setLocalError('error' in validated ? validated.error : 'বাটনের তথ্য যাচাই করা যায়নি');
      return;
    }

    const matchedSet = selectedSetId ? savedSets.find((s) => s.id === selectedSetId) : undefined;
    onSend({
      text: validated.text,
      buttons: validated.buttons,
      ...(matchedSet ? { buttonSetId: matchedSet.id, buttonSetName: matchedSet.name } : {}),
    });
  };

  const displayError = localError || sendError;
  const channelLabel = CHANNEL_LABEL_BN[channel] || channel;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => !sending && onClose()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-button-sender-title"
      data-testid="staff-button-sender-modal"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[90dvh] sm:max-h-[86dvh] rounded-t-2xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#0F766E]/10 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0">
              <MousePointerClick className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3
                id="staff-button-sender-title"
                className="text-[14.5px] font-bold text-slate-900 dark:text-white truncate"
              >
                বাটন পাঠান
              </h3>
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate">
                {channelLabel} · সর্বোচ্চ ৩টি বাটন
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            aria-label="বন্ধ করুন"
            data-testid="staff-button-modal-close"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-4">
          {!channelSupported && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-3 py-2 text-[12px] font-medium text-amber-800 dark:text-amber-200">
              এই চ্যানেলে ইন্টার‍্যাক্টিভ বাটন পাঠানো সমর্থিত নয়।
            </div>
          )}

          {/* Saved Button Sets Bar */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-slate-700 dark:text-slate-200">
                সংরক্ষিত বাটন সেট
              </span>
              <button
                type="button"
                data-testid="staff-button-toggle-save-set"
                onClick={() => setSaveSetOpen((p) => !p)}
                className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>বর্তমান সেট সেভ করুন</span>
              </button>
            </div>

            {savedSets.length > 0 ? (
              <div className="flex flex-wrap gap-1.5" data-testid="staff-saved-button-sets-list">
                {savedSets.map((s) => {
                  const isActive = selectedSetId === s.id;
                  return (
                    <div
                      key={s.id}
                      className={`inline-flex items-center rounded-lg border text-[12px] transition-colors ${
                        isActive
                          ? 'bg-[#0F766E] border-[#0F766E] text-white'
                          : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid={`staff-saved-set-chip-${s.id}`}
                        onClick={() => handleApplySavedSet(s)}
                        className="px-2.5 py-1 font-medium cursor-pointer"
                      >
                        {s.name}
                      </button>
                      {onSaveButtonSets && (
                        <button
                          type="button"
                          aria-label={`${s.name} মুছুন`}
                          onClick={() => void handleDeleteSavedSet(s.id)}
                          className={`pr-2 pl-0.5 py-1 opacity-75 hover:opacity-100 cursor-pointer ${
                            isActive ? 'text-white' : 'text-slate-400 hover:text-rose-600'
                          }`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                কোনো সেভ করা বাটন সেট নেই — নিচে বাটন তৈরি করে সেভ করতে পারেন।
              </p>
            )}

            {saveSetOpen && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  data-testid="staff-button-set-name-input"
                  value={newSetName}
                  onChange={(e) => setNewSetName(e.target.value)}
                  placeholder="সেটের নাম (যেমন: অর্ডার সহায়তা)"
                  className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[12.5px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                />
                <button
                  type="button"
                  data-testid="staff-button-save-set-confirm"
                  disabled={savingSet}
                  onClick={() => void handleSaveAsSet()}
                  className="h-9 px-3 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {savingSet ? 'সেভ হচ্ছে...' : 'সেট সেভ করুন'}
                </button>
              </div>
            )}

            {setNotice && (
              <p className="text-[11.5px] font-medium text-emerald-700 dark:text-emerald-400">
                {setNotice}
              </p>
            )}
          </div>

          {/* Message Text */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="staff-button-message-text"
                className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100"
              >
                মেসেজ টেক্সট <span className="text-rose-500">*</span>
              </label>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {messageText.length}/{MAX_BUTTON_MESSAGE_TEXT_LEN}
              </span>
            </div>
            <textarea
              id="staff-button-message-text"
              data-testid="staff-button-message-input"
              rows={2}
              maxLength={MAX_BUTTON_MESSAGE_TEXT_LEN}
              value={messageText}
              onChange={(e) => {
                setLocalError(null);
                setMessageText(e.target.value);
              }}
              placeholder="ক্রেতাকে যে মেসেজ পাঠাবেন (যেমন: নিচের যেকোনো একটি বাটনে চাপুন)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/70 text-[13px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-950 focus:border-[#0F766E]"
            />
          </div>

          {/* Buttons List (1..3) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100">
                বাটন সমূহ ({draftButtons.length}/{MAX_STAFF_MESSAGE_BUTTONS})
              </span>
              {draftButtons.length < MAX_STAFF_MESSAGE_BUTTONS && (
                <button
                  type="button"
                  data-testid="staff-button-add-row"
                  onClick={() =>
                    setDraftButtons((prev) => [
                      ...prev,
                      createEmptyButtonRow(defaultStorePhone),
                    ])
                  }
                  className="h-8 px-2.5 rounded-lg border border-[#0F766E]/35 bg-[#0F766E]/8 hover:bg-[#0F766E]/15 text-[#0F766E] dark:text-teal-300 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>বাটন যোগ করুন</span>
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {draftButtons.map((btn, idx) => (
                <div
                  key={btn.id}
                  data-testid={`staff-button-row-${idx}`}
                  className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-950/50 p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-semibold text-slate-500 dark:text-slate-400">
                      বাটন {idx + 1}
                    </span>
                    {draftButtons.length > 1 && (
                      <button
                        type="button"
                        aria-label={`বাটন ${idx + 1} সরান`}
                        onClick={() =>
                          setDraftButtons((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-slate-400 hover:text-rose-600 p-1 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        বাটনের নাম *
                      </label>
                      <input
                        type="text"
                        maxLength={MAX_BUTTON_LABEL_LEN}
                        data-testid={`staff-button-label-${idx}`}
                        value={btn.label}
                        onChange={(e) => updateRow(idx, { label: e.target.value })}
                        placeholder="যেমন: অর্ডার করুন"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        অ্যাকশন ধরন
                      </label>
                      <select
                        data-testid={`staff-button-action-${idx}`}
                        value={btn.action}
                        onChange={(e) =>
                          updateRow(idx, {
                            action: e.target.value as ChatButtonActionType,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                      >
                        {(Object.keys(BUTTON_ACTION_META) as ChatButtonActionType[]).map((k) => (
                          <option key={k} value={k}>
                            {BUTTON_ACTION_META[k].labelBn}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {btn.action === 'reply_text' && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        ক্রেতা চাপলে যে মেসেজ যাবে
                      </label>
                      <input
                        type="text"
                        data-testid={`staff-button-replytext-${idx}`}
                        value={btn.replyText}
                        onChange={(e) => updateRow(idx, { replyText: e.target.value })}
                        placeholder={BUTTON_ACTION_META.reply_text.placeholderBn}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>
                  )}

                  {btn.action === 'open_link' && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        লিংক (URL) *
                      </label>
                      <input
                        type="text"
                        data-testid={`staff-button-url-${idx}`}
                        value={btn.url}
                        onChange={(e) => updateRow(idx, { url: e.target.value })}
                        placeholder={BUTTON_ACTION_META.open_link.placeholderBn}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>
                  )}

                  {btn.action === 'order_form' && (
                    <div className="space-y-2">
                      {activeCatalogProducts.length > 0 && (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                            পণ্য বেছে নিন (ঐচ্ছিক)
                          </label>
                          <select
                            data-testid={`staff-button-product-${idx}`}
                            value={btn.productId}
                            onChange={(e) => {
                              const pid = e.target.value;
                              const prod = activeCatalogProducts.find((p) => p.id === pid);
                              updateRow(idx, {
                                productId: pid,
                                productName: prod?.name || '',
                                url: pid ? `/?product=${encodeURIComponent(pid)}` : btn.url,
                              });
                            }}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                          >
                            <option value="">যেকোনো অর্ডার ফর্ম</option>
                            {activeCatalogProducts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          ফর্ম লিংক (ঐচ্ছিক)
                        </label>
                        <input
                          type="text"
                          data-testid={`staff-button-order-url-${idx}`}
                          value={btn.url}
                          onChange={(e) => updateRow(idx, { url: e.target.value })}
                          placeholder="/shop"
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                        />
                      </div>
                    </div>
                  )}

                  {btn.action === 'call' && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        ফোন নম্বর *
                      </label>
                      <input
                        type="tel"
                        data-testid={`staff-button-phone-${idx}`}
                        value={btn.phone}
                        onChange={(e) => updateRow(idx, { phone: e.target.value })}
                        placeholder={BUTTON_ACTION_META.call.placeholderBn}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Messenger-style Live Preview */}
          <div className="space-y-1.5">
            <span className="text-[12px] font-semibold text-slate-700 dark:text-slate-200">
              লাইভ প্রিভিউ
            </span>
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 flex justify-center">
              <ChatMessageButtons
                mode="preview"
                previewText={messageText.trim() || 'আপনার মেসেজ এখানে দেখা যাবে...'}
                buttons={previewButtons}
              />
            </div>
          </div>

          {displayError && (
            <div
              role="alert"
              data-testid="staff-button-modal-error"
              className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/35 px-3 py-2 text-[12px] font-medium text-rose-700 dark:text-rose-300"
            >
              {displayError}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-4 py-3 border-t border-[#EEF2F7] dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            data-testid="staff-button-modal-cancel"
            className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[13px] font-semibold cursor-pointer disabled:opacity-50"
          >
            বাতিল
          </button>
          <button
            type="button"
            disabled={sending || !channelSupported}
            onClick={handleSubmitSend}
            data-testid="staff-button-modal-send"
            className="min-h-[40px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] disabled:opacity-50 disabled:cursor-not-allowed text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            {sending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>পাঠানো হচ্ছে...</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>পাঠান</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
