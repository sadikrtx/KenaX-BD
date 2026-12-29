import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Edit3,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  AlertTriangle,
  X,
  Save,
} from 'lucide-react';
import type { AiBrainConfig } from '../../../types';
import {
  deleteChatBotKnowledgeItem,
  fetchChatBotKnowledge,
  saveChatBotKnowledgeItem,
  type ChatBotKnowledgeItem,
} from '../../../lib/chatBotApiClient';

interface ChatBotKnowledgePanelProps {
  activeBrain?: AiBrainConfig | null;
}

const CATEGORIES = [
  { key: 'all', label: 'সব' },
  { key: 'general', label: 'সাধারণ' },
  { key: 'delivery', label: 'ডেলিভারি' },
  { key: 'payment', label: 'পেমেন্ট' },
  { key: 'return', label: 'রিটার্ন/এক্সচেঞ্জ' },
  { key: 'product', label: 'পণ্য ও সাইজ' },
  { key: 'offer', label: 'অফার' },
];

const CATEGORY_LABEL_MAP: Record<string, string> = Object.fromEntries(
  CATEGORIES.map((c) => [c.key, c.label])
);

export const ChatBotKnowledgePanel: React.FC<ChatBotKnowledgePanelProps> = ({ activeBrain }) => {
  const [items, setItems] = useState<ChatBotKnowledgeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [xadikActive, setXadikActive] = useState(activeBrain?.provider === 'xadik_ai');
  const [sourceLabel, setSourceLabel] = useState<string>(
    activeBrain?.provider === 'xadik_ai' ? 'XADIK AI merchant থেকে' : ''
  );
  const [isStale, setIsStale] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<ChatBotKnowledgeItem | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [contentDraft, setContentDraft] = useState('');
  const [categoryDraft, setCategoryDraft] = useState('general');
  const [tagsDraft, setTagsDraft] = useState('');
  const [enabledDraft, setEnabledDraft] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const flashNotice = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((cur) => (cur?.text === text ? null : cur));
    }, 4000);
  }, []);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchChatBotKnowledge();
      setItems(Array.isArray(res.items) ? res.items : []);
      setXadikActive(Boolean(res.xadikActive));
      setSourceLabel(typeof res.sourceLabel === 'string' ? res.sourceLabel : '');
      setIsStale(Boolean(res.isStale));
      setLastSyncedAt(typeof res.lastSyncedAt === 'string' ? res.lastSyncedAt : null);
    } catch (err: any) {
      const msg = err?.message || 'জ্ঞান ভান্ডার লোড করা যায়নি। নেটওয়ার্ক বা সার্ভার সংযোগ পরীক্ষা করুন।';
      setLoadError(msg);
      flashNotice('err', msg);
    } finally {
      setLoading(false);
    }
  }, [flashNotice]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      const hay = [item.title, item.content, item.category, ...(item.tags || [])]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [items, search, categoryFilter]);

  const openCreateForm = () => {
    setEditingId(null);
    setTitleDraft('');
    setContentDraft('');
    setCategoryDraft('general');
    setTagsDraft('');
    setEnabledDraft(true);
    setShowForm(true);
  };

  const openEditForm = (item: ChatBotKnowledgeItem) => {
    setEditingId(item.id);
    setTitleDraft(item.title);
    setContentDraft(item.content);
    setCategoryDraft(item.category || 'general');
    setTagsDraft((item.tags || []).join(', '));
    setEnabledDraft(item.enabled !== false);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = titleDraft.trim();
    const content = contentDraft.trim();
    if (!title || !content) {
      flashNotice('err', 'শিরোনাম এবং বিস্তারিত উত্তর উভয়ই লিখুন।');
      return;
    }
    setSaving(true);
    try {
      const res = await saveChatBotKnowledgeItem({
        id: editingId || undefined,
        title,
        content,
        category: categoryDraft,
        tags: tagsDraft,
        enabled: enabledDraft,
      });
      await loadItems();
      setShowForm(false);
      setEditingId(null);
      flashNotice(
        res.xadikSync && !res.xadikSync.skipped && !res.xadikSync.synced ? 'err' : 'ok',
        res.xadikSync?.synced
          ? 'সংরক্ষিত হয়েছে এবং XADIK AI-তে সিঙ্ক হয়েছে।'
          : res.xadikSync && !res.xadikSync.skipped && !res.xadikSync.synced
            ? `KenaX-এ সংরক্ষিত হয়েছে, কিন্তু XADIK সিঙ্ক ব্যর্থ হয়েছে (${res.xadikSync.error || res.xadikSync.reason || 'আবার চেষ্টা করুন'})।`
            : editingId
              ? 'জ্ঞান আপডেট হয়েছে।'
              : 'নতুন জ্ঞান যোগ হয়েছে।'
      );
    } catch (err: any) {
      flashNotice('err', err?.message || 'সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (item: ChatBotKnowledgeItem) => {
    try {
      await saveChatBotKnowledgeItem({
        id: item.id,
        title: item.title,
        content: item.content,
        category: item.category,
        tags: item.tags,
        enabled: item.enabled === false,
      });
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, enabled: item.enabled === false } : x))
      );
    } catch (err: any) {
      flashNotice('err', err?.message || 'আপডেট করা যায়নি।');
    }
  };

  const handleDelete = async (item: ChatBotKnowledgeItem) => {
    setDeletingId(item.id);
    try {
      await deleteChatBotKnowledgeItem(item.id);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      setConfirmDeleteItem(null);
      flashNotice('ok', 'জ্ঞান এন্ট্রি মুছে ফেলা হয়েছে।');
    } catch (err: any) {
      flashNotice('err', err?.message || 'মুছে ফেলা যায়নি।');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {notice && (
        <div
          className={`p-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="p-4 sm:p-5 rounded-2xl border border-rose-200 bg-rose-50 text-rose-800 text-xs flex flex-wrap items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadItems()}
            className="h-7 px-3 rounded-lg bg-white border border-rose-300 text-rose-700 font-semibold hover:bg-rose-100 cursor-pointer inline-flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" />
            আবার চেষ্টা করুন
          </button>
        </div>
      )}

      {/* Header & Controls */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  জ্ঞান ভান্ডার (Knowledge Base)
                </h2>
                {sourceLabel && (
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-semibold border ${
                      xadikActive
                        ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                        : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {sourceLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                দোকানের নীতিমালা, ডেলিভারি, পেমেন্ট ও পণ্যের বিশেষ তথ্য এখানে শেখান।{' '}
                {xadikActive
                  ? 'XADIK AI সক্রিয় থাকায় এই তথ্য সরাসরি XADIK merchant অ্যাকাউন্ট থেকে পড়া ও লেখা হয়।'
                  : 'বর্তমানে তথ্যগুলো শুধুমাত্র এই সক্রিয় ইঞ্জিনের জন্য KenaX-এ আলাদাভাবে সংরক্ষিত থাকবে।'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadItems()}
              disabled={loading}
              className="h-10 px-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#0F766E] ${loading ? 'animate-spin' : ''}`} />
              রিফ্রেশ
            </button>
            <button
              type="button"
              onClick={openCreateForm}
              className="h-10 px-4 rounded-2xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              নতুন তথ্য যোগ করুন
            </button>
          </div>
        </div>

        {isStale && (
          <div
            role="status"
            className="rounded-2xl border border-[#F2A007]/40 bg-[#FFF9EC] px-3.5 py-2.5 text-xs text-amber-900 flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0" />
            <span>
              সর্বশেষ সিঙ্ক করা XADIK ডেটা দেখানো হচ্ছে — সংযোগ অফলাইন বা পুরোনো।
              {lastSyncedAt ? ` (শেষ সিঙ্ক: ${new Date(lastSyncedAt).toLocaleString('bn-BD')})` : ''}
            </span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="শিরোনাম, তথ্য বা ট্যাগ দিয়ে খুঁজুন..."
              className="w-full h-10 pl-10 pr-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 focus:bg-white text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
            />
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.key}
                type="button"
                onClick={() => setCategoryFilter(cat.key)}
                className={`h-8 px-3 rounded-lg text-[11.5px] font-semibold border shrink-0 cursor-pointer transition-colors ${
                  categoryFilter === cat.key
                    ? 'bg-[#0F766E] text-white border-[#0F766E]'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#0F766E]/40'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl bg-[#FFF9EC]/70 dark:bg-slate-900 border border-[#F2A007]/40 p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {editingId ? 'তথ্য সম্পাদনা করুন' : 'নতুন জ্ঞান শেখান'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="w-8 h-8 rounded-lg hover:bg-white/80 flex items-center justify-center text-slate-500 cursor-pointer"
              aria-label="বন্ধ করুন"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                প্রশ্ন / শিরোনাম *
              </label>
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                placeholder="যেমন: ঢাকার বাইরে ডেলিভারি সময় কতদিন?"
                className="w-full h-10 px-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm focus:outline-none focus:border-[#0F766E]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                বিভাগ
              </label>
              <select
                value={categoryDraft}
                onChange={(e) => setCategoryDraft(e.target.value)}
                className="w-full h-10 px-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm focus:outline-none focus:border-[#0F766E]"
              >
                {CATEGORIES.filter((c) => c.key !== 'all').map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              সঠিক উত্তর / বিস্তারিত তথ্য *
            </label>
            <textarea
              rows={3}
              value={contentDraft}
              onChange={(e) => setContentDraft(e.target.value)}
              placeholder="যেমন: ঢাকার বাইরে সারা বাংলাদেশে ২ থেকে ৪ কার্যদিবসের মধ্যে ক্যাশ অন ডেলিভারিতে পৌঁছানো হয়।"
              className="w-full p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm leading-relaxed focus:outline-none focus:border-[#0F766E]"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                ট্যাগ (কমা দিয়ে আলাদা করুন)
              </label>
              <input
                type="text"
                value={tagsDraft}
                onChange={(e) => setTagsDraft(e.target.value)}
                placeholder="delivery, outside dhaka, time"
                className="w-full h-10 px-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs focus:outline-none focus:border-[#0F766E]"
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabledDraft}
                  onChange={(e) => setEnabledDraft(e.target.checked)}
                  className="w-4 h-4 accent-[#0F766E]"
                />
                সক্রিয় রাখুন
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="h-9 px-3 rounded-2xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 rounded-2xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  সংরক্ষণ
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* List */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#0F766E]" />
            <span>জ্ঞান ভান্ডার লোড হচ্ছে...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              {items.length === 0 ? 'এখনো কোনো জ্ঞান যোগ করা হয়নি' : 'খোঁজার সাথে মিলে এমন কোনো তথ্য নেই'}
            </p>
            <p className="text-xs text-slate-500">
              {items.length === 0
                ? 'ডেলিভারি, পেমেন্ট, রিটার্ন বা পণ্যের সাধারণ তথ্য যোগ করুন যাতে চ্যাটবট আরও নির্ভুল উত্তর দেয়।'
                : 'অন্য কিওয়ার্ড বা বিভাগ দিয়ে চেষ্টা করুন।'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      {item.title}
                    </h4>
                    <span className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {CATEGORY_LABEL_MAP[item.category] || item.category}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold border ${
                        item.syncStatus === 'synced'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-[#FFF9EC] text-amber-800 border-[#F2A007]/40'
                      }`}
                    >
                      {item.syncStatus === 'synced' ? 'সিঙ্কড' : 'লোকাল'}
                    </span>
                    {item.enabled === false && (
                      <span className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                        বন্ধ
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {item.content}
                  </p>
                  {Array.isArray(item.tags) && item.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {item.tags.map((tag) => (
                        <span
                          key={tag}
                          className="text-[11px] px-1.5 py-0.5 rounded bg-slate-50 dark:bg-slate-800 text-slate-500 border border-slate-200/70 dark:border-slate-700"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleEnabled(item)}
                    className={`h-8 px-2.5 rounded-lg text-[12px] font-semibold border cursor-pointer ${
                      item.enabled !== false
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-slate-100 border-slate-200 text-slate-600'
                    }`}
                  >
                    {item.enabled !== false ? 'চালু' : 'বন্ধ'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditForm(item)}
                    className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-[#0F766E] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
                    aria-label="সম্পাদনা করুন"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteItem(item)}
                    className="w-8 h-8 rounded-lg border border-rose-200 bg-rose-50/60 hover:bg-rose-50 flex items-center justify-center text-rose-600 cursor-pointer"
                    aria-label="মুছে ফেলুন"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDeleteItem && (
        <div className="fixed inset-0 z-[160] bg-slate-900/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              জ্ঞান এন্ট্রি মুছে ফেলবেন?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              &ldquo;{confirmDeleteItem.title}&rdquo; মুছে ফেললে চ্যাটবট আর এই তথ্যটি উত্তর দেওয়ার সময় ব্যবহার করবে না।
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteItem(null)}
                disabled={Boolean(deletingId)}
                className="h-9 px-3.5 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(confirmDeleteItem)}
                disabled={Boolean(deletingId)}
                className="h-9 px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {deletingId ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                মুছে ফেলুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
