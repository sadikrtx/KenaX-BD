import React, { useMemo, useState } from 'react';
import { X, RefreshCw, AlertTriangle } from 'lucide-react';
import {
  INTEGRATION_ACTION_CATALOGUE,
  INTEGRATION_CATALOGUE,
} from '../../../lib/integrationCatalogue.ts';
import {
  CUSTOM_SECTION_ICON_OPTIONS,
  IntegrationLogo,
} from '../integrations/IntegrationLogo.tsx';
import type { UnifiedPermissionFolder } from './FolderPermissionSection.tsx';

const NEW_FOLDER_SENTINEL = '__NEW_FOLDER__';

// ---------------------------------------------------------------------------
// 1. New Permission Modal (mobile bottom-sheet / desktop popup)
// ---------------------------------------------------------------------------
interface NewPermissionModalProps {
  sectionTitle: string;
  iconKey: string;
  folders: UnifiedPermissionFolder[];
  defaultFolderId?: string;
  defaultIntegrationId?: string;
  onClose: () => void;
  onSave: (payload: {
    labelBn: string;
    folderId?: string;
    newFolderNameBn?: string;
    targetIntegrationId: string;
    targetActionKey: string;
  }) => Promise<void>;
}

export const NewPermissionModal: React.FC<NewPermissionModalProps> = ({
  sectionTitle,
  iconKey,
  folders,
  defaultFolderId,
  defaultIntegrationId,
  onClose,
  onSave,
}) => {
  const [labelBn, setLabelBn] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState<string>(
    defaultFolderId || folders[0]?.id || NEW_FOLDER_SENTINEL
  );
  const [newFolderNameBn, setNewFolderNameBn] = useState('');

  const defaultActionIndex = useMemo(() => {
    if (!defaultIntegrationId) return 0;
    const idx = INTEGRATION_ACTION_CATALOGUE.findIndex(
      (a) => a.integrationId === defaultIntegrationId
    );
    return idx >= 0 ? idx : 0;
  }, [defaultIntegrationId]);

  const [selectedActionIdx, setSelectedActionIdx] = useState<number>(defaultActionIndex);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const groupedActions = useMemo(() => {
    const groups: Record<string, Array<{ idx: number; item: (typeof INTEGRATION_ACTION_CATALOGUE)[number] }>> = {};
    INTEGRATION_ACTION_CATALOGUE.forEach((item, idx) => {
      if (!groups[item.integrationNameBn]) groups[item.integrationNameBn] = [];
      groups[item.integrationNameBn].push({ idx, item });
    });
    return Object.entries(groups);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!labelBn.trim()) {
      setErrorMsg('পারমিশনের নাম লিখুন।');
      return;
    }
    if (selectedFolderId === NEW_FOLDER_SENTINEL && !newFolderNameBn.trim()) {
      setErrorMsg('নতুন ফোল্ডারের নাম লিখুন।');
      return;
    }

    const chosen = INTEGRATION_ACTION_CATALOGUE[selectedActionIdx] || INTEGRATION_ACTION_CATALOGUE[0];
    setSaving(true);
    setErrorMsg(null);
    try {
      await onSave({
        labelBn: labelBn.trim(),
        folderId: selectedFolderId === NEW_FOLDER_SENTINEL ? undefined : selectedFolderId,
        newFolderNameBn:
          selectedFolderId === NEW_FOLDER_SENTINEL ? newFolderNameBn.trim() : undefined,
        targetIntegrationId: chosen.integrationId,
        targetActionKey: chosen.actionKey,
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'পারমিশন সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[140] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={saving ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[90vh] overflow-y-auto bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl"
      >
        <div className="sm:hidden pt-2.5 flex justify-center bg-white rounded-t-3xl">
          <span className="w-10 h-1.5 rounded-full bg-[#D9CCA8]" />
        </div>
        <div className="px-4 sm:px-5 pt-3.5 pb-3.5 border-b border-[#EAE0C8] bg-white sm:rounded-t-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <IntegrationLogo id={iconKey} size="sm" />
            <h3 className="text-base font-extrabold text-slate-900 truncate">
              {sectionTitle} — নতুন পারমিশন
            </h3>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-9 h-9 rounded-xl bg-[#FFF9EC] text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
          <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 space-y-3.5">
            <div>
              <label className="block text-xs font-extrabold text-slate-800 mb-1.5">
                পারমিশনের নাম <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={labelBn}
                onChange={(e) => setLabelBn(e.target.value)}
                placeholder="যেমন: পার্সেল বুক অনুমোদন"
                className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-800 mb-1.5">
                ফোল্ডার <span className="text-rose-600">*</span>
              </label>
              <select
                value={selectedFolderId}
                onChange={(e) => setSelectedFolderId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E] font-semibold"
              >
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.labelBn}
                  </option>
                ))}
                <option value={NEW_FOLDER_SENTINEL}>+ নতুন ফোল্ডার তৈরি করুন</option>
              </select>

              {selectedFolderId === NEW_FOLDER_SENTINEL && (
                <input
                  type="text"
                  required
                  value={newFolderNameBn}
                  onChange={(e) => setNewFolderNameBn(e.target.value)}
                  placeholder="নতুন ফোল্ডারের নাম"
                  className="mt-2 w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-800 mb-1.5">
                কী নিয়ন্ত্রণ করবে <span className="text-rose-600">*</span>
              </label>
              <select
                value={selectedActionIdx}
                onChange={(e) => setSelectedActionIdx(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E] font-semibold"
              >
                {groupedActions.map(([groupName, entries]) => (
                  <optgroup key={groupName} label={groupName}>
                    {entries.map(({ idx, item }) => (
                      <option key={`${item.integrationId}.${item.actionKey}`} value={idx}>
                        {item.integrationNameBn} → {item.actionLabelBn}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[44px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {saving && <RefreshCw className="w-4 h-4 animate-spin" />}
            <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. New Folder Modal (mobile bottom-sheet / desktop popup)
// ---------------------------------------------------------------------------
interface NewFolderModalProps {
  sectionTitle: string;
  iconKey: string;
  onClose: () => void;
  onSave: (labelBn: string) => Promise<void>;
}

export const NewFolderModal: React.FC<NewFolderModalProps> = ({
  sectionTitle,
  iconKey,
  onClose,
  onSave,
}) => {
  const [labelBn, setLabelBn] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!labelBn.trim()) {
      setErrorMsg('ফোল্ডারের নাম লিখুন।');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await onSave(labelBn.trim());
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'ফোল্ডার তৈরি করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[140] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={saving ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl"
      >
        <div className="sm:hidden pt-2.5 flex justify-center bg-white rounded-t-3xl">
          <span className="w-10 h-1.5 rounded-full bg-[#D9CCA8]" />
        </div>
        <div className="px-4 sm:px-5 pt-3.5 pb-3.5 border-b border-[#EAE0C8] bg-white sm:rounded-t-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <IntegrationLogo id={iconKey} size="sm" />
            <h3 className="text-base font-extrabold text-slate-900 truncate">
              {sectionTitle} — নতুন ফোল্ডার
            </h3>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-9 h-9 rounded-xl bg-[#FFF9EC] text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
          <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4">
            <label className="block text-xs font-extrabold text-slate-800 mb-1.5">
              ফোল্ডারের নাম <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              required
              value={labelBn}
              onChange={(e) => setLabelBn(e.target.value)}
              placeholder="যেমন: জরুরি অনুমোদন"
              className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-900">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[44px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {saving && <RefreshCw className="w-4 h-4 animate-spin" />}
            <span>{saving ? 'তৈরি হচ্ছে...' : 'ফোল্ডার তৈরি করুন'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. New Section Modal (mobile bottom-sheet / desktop popup)
// ---------------------------------------------------------------------------
interface NewSectionModalProps {
  onClose: () => void;
  onSave: (payload: {
    nameBn: string;
    iconKey: string;
    linkedIntegrationId?: string;
  }) => Promise<void>;
}

const POPULAR_BRAND_ICONS = [
  'steadfast',
  'whatsapp',
  'telegram',
  'bkash',
  'gemini',
  'meta_ads',
];

export const NewSectionModal: React.FC<NewSectionModalProps> = ({ onClose, onSave }) => {
  const [nameBn, setNameBn] = useState('');
  const [iconKey, setIconKey] = useState('plug');
  const [linkedIntegrationId, setLinkedIntegrationId] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const iconOptions = useMemo(() => {
    const customIcons = CUSTOM_SECTION_ICON_OPTIONS.map((o) => ({ key: o.key, label: o.labelBn }));
    const brandIcons = POPULAR_BRAND_ICONS.map((k) => ({ key: k, label: k }));
    return [...customIcons, ...brandIcons];
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!nameBn.trim()) {
      setErrorMsg('সেকশনের নাম লিখুন।');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await onSave({
        nameBn: nameBn.trim(),
        iconKey,
        linkedIntegrationId: linkedIntegrationId || undefined,
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'নতুন সেকশন তৈরি করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[140] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={saving ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[90vh] overflow-y-auto bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl"
      >
        <div className="sm:hidden pt-2.5 flex justify-center bg-white rounded-t-3xl">
          <span className="w-10 h-1.5 rounded-full bg-[#D9CCA8]" />
        </div>
        <div className="px-4 sm:px-5 pt-3.5 pb-3.5 border-b border-[#EAE0C8] bg-white sm:rounded-t-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <IntegrationLogo id={iconKey} size="sm" />
            <h3 className="text-base font-extrabold text-slate-900 truncate">নতুন সেকশন</h3>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-9 h-9 rounded-xl bg-[#FFF9EC] text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
          <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 space-y-4">
            <div>
              <label className="block text-xs font-extrabold text-slate-800 mb-1.5">
                সেকশনের নাম <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={nameBn}
                onChange={(e) => setNameBn(e.target.value)}
                placeholder="যেমন: কাস্টম অপারেশন"
                className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-800 mb-2">
                আইকন বাছাই করুন
              </label>
              <div className="grid grid-cols-5 sm:grid-cols-6 gap-2">
                {iconOptions.map((opt) => {
                  const selected = iconKey === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setIconKey(opt.key)}
                      aria-label={opt.label}
                      className={`p-1.5 rounded-xl border flex items-center justify-center cursor-pointer transition-all ${
                        selected
                          ? 'border-[#0F766E] bg-teal-50 ring-2 ring-[#0F766E]/20'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <IntegrationLogo id={opt.key} size="sm" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-800 mb-1.5">
                সংশ্লিষ্ট ইন্টিগ্রেশন (ঐচ্ছিক)
              </label>
              <select
                value={linkedIntegrationId}
                onChange={(e) => setLinkedIntegrationId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E] font-semibold"
              >
                <option value="">সাধারণ (সব ইন্টিগ্রেশন)</option>
                {INTEGRATION_CATALOGUE.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-900">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[44px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {saving && <RefreshCw className="w-4 h-4 animate-spin" />}
            <span>{saving ? 'তৈরি হচ্ছে...' : 'সেকশন তৈরি করুন'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
