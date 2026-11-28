import React, { useId, useMemo, useRef, useState } from 'react';
import {
  Receipt,
  Plus,
  Search,
  Edit3,
  Trash2,
  X,
  Check,
  BarChart2,
  FolderKanban,
  AlertTriangle,
  Camera,
  Image as ImageIcon,
  Repeat,
  Target,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  AccountingPartner,
  AccountingSpend,
  ExpenseCategory,
} from '../../../types/index.ts';
import { compressImage } from '../../../lib/firebase.ts';
import {
  formatBanglaDate,
  formatBanglaMonthShort,
  formatTakaBn,
  getTodayDhakaYmd,
  isDateInPeriod,
  toBanglaNum,
  toDhakaYmd,
  type AccountingPeriodRange,
} from '../../../utils/accountingEngine.ts';
import {
  ACCOUNTING_PAYMENT_METHODS,
  ACCOUNTING_RECIPIENT_PRESETS,
  MERGED_SPEND_CATEGORIES,
  computeAccountingMonthlyBudgets,
  formatAccountingPaymentMethodBn,
  loadAccountingCategoryBudgets,
  normalizeAccountingPaymentMethod,
  normalizeSpendCategory,
  saveAccountingCategoryBudgets,
} from '../../../utils/accountingMerge.ts';
import { EXPENSE_CATEGORY_KEYS, EXPENSE_CATEGORY_META } from '../../../utils/costsAnalytics.ts';
import { createAccountingId } from '../../../lib/accountingService.ts';
import {
  HorizontalSpendBarChart,
  SPEND_PARTNER_PALETTE,
  type HorizontalBarItem,
} from './AccountingCharts.tsx';

interface AccountingSpendsSectionProps {
  spends: AccountingSpend[];
  partners: AccountingPartner[];
  range: AccountingPeriodRange;
  staffName: string;
  staffEmail?: string;
  canManage?: boolean;
  onSaveSpend: (spend: AccountingSpend, isEdit: boolean) => Promise<void>;
  onDeleteSpend: (spend: AccountingSpend) => Promise<void>;
}

export const AccountingSpendsSection: React.FC<AccountingSpendsSectionProps> = ({
  spends,
  partners,
  range,
  staffName,
  staffEmail,
  canManage = true,
  onSaveSpend,
  onDeleteSpend,
}) => {
  const recipientListId = useId();
  const receiptFileInputRef = useRef<HTMLInputElement | null>(null);

  const [filterPartner, setFilterPartner] = useState<string>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [searchText, setSearchText] = useState<string>('');

  // Monthly Category Budgets (persisted in kenax_expense_category_budgets_v1)
  const [categoryBudgets, setCategoryBudgets] = useState<Partial<Record<ExpenseCategory, number>>>(
    () => loadAccountingCategoryBudgets()
  );
  const [budgetEditorOpen, setBudgetEditorOpen] = useState<boolean>(false);
  const [budgetDrafts, setBudgetDrafts] = useState<Record<string, string>>({});

  // Receipt lightbox preview
  const [previewReceiptUrl, setPreviewReceiptUrl] = useState<string | null>(null);

  // Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingSpend, setEditingSpend] = useState<AccountingSpend | null>(null);
  const [spenderKey, setSpenderKey] = useState<string>('business');
  const [amountInput, setAmountInput] = useState<string>('');
  const [categoryInput, setCategoryInput] = useState<string>(MERGED_SPEND_CATEGORIES[0]);
  const [purposeInput, setPurposeInput] = useState<string>('');
  const [dateInput, setDateInput] = useState<string>(getTodayDhakaYmd());
  const [recipientInput, setRecipientInput] = useState<string>('');
  const [paymentMethodInput, setPaymentMethodInput] = useState<string>('Cash');
  const [referenceInput, setReferenceInput] = useState<string>('');
  const [isRecurringInput, setIsRecurringInput] = useState<boolean>(false);
  const [recurringPeriodInput, setRecurringPeriodInput] = useState<'monthly' | 'weekly'>('monthly');
  const [receiptPhotoUrl, setReceiptPhotoUrl] = useState<string>('');
  const [uploadingPhoto, setUploadingPhoto] = useState<boolean>(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [noteInput, setNoteInput] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Bangla delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<AccountingSpend | null>(null);
  const [deleting, setDeleting] = useState(false);

  const periodSpends = useMemo(
    () => spends.filter((s) => isDateInPeriod(toDhakaYmd(s.date), range)),
    [spends, range]
  );

  const filteredSpends = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return periodSpends.filter((s) => {
      const normalizedCat = normalizeSpendCategory(s.category);
      if (filterPartner !== 'all') {
        if (filterPartner === 'business' && s.spenderType !== 'business') return false;
        if (filterPartner !== 'business' && s.partnerId !== filterPartner) return false;
      }
      if (filterCategory !== 'all' && normalizedCat !== filterCategory) return false;
      if (q) {
        const hay = `${s.purpose} ${normalizedCat} ${s.spenderName} ${s.recipient || ''} ${
          s.reference || ''
        } ${s.createdBy || ''} ${s.note || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [periodSpends, filterPartner, filterCategory, searchText]);

  const totalSpend = useMemo(
    () => filteredSpends.reduce((sum, s) => sum + (Number(s.amount) || 0), 0),
    [filteredSpends]
  );

  const spendBySpender = useMemo<HorizontalBarItem[]>(() => {
    const map = new Map<string, { label: string; value: number }>();
    for (const s of filteredSpends) {
      const key = s.spenderType === 'business' ? 'business' : s.partnerId;
      const prev = map.get(key) || { label: s.spenderName, value: 0 };
      prev.value += Number(s.amount) || 0;
      map.set(key, prev);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1].value - a[1].value)
      .map(([id, item], idx) => ({
        id,
        label: item.label,
        value: item.value,
        color: SPEND_PARTNER_PALETTE[idx % SPEND_PARTNER_PALETTE.length],
      }));
  }, [filteredSpends]);

  const spendByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of filteredSpends) {
      const cat = normalizeSpendCategory(s.category);
      map.set(cat, (map.get(cat) || 0) + (Number(s.amount) || 0));
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [filteredSpends]);

  const allCategories = useMemo(() => {
    const set = new Set<string>(MERGED_SPEND_CATEGORIES);
    for (const s of spends) {
      const normalized = normalizeSpendCategory(s.category);
      if (normalized) set.add(normalized);
    }
    return Array.from(set);
  }, [spends]);

  const recipientSuggestions = useMemo(() => {
    const set = new Set<string>(ACCOUNTING_RECIPIENT_PRESETS);
    for (const s of spends) {
      if (s.recipient?.trim()) set.add(s.recipient.trim());
    }
    return Array.from(set);
  }, [spends]);

  const monthlyBudgetReport = useMemo(
    () => computeAccountingMonthlyBudgets(spends, categoryBudgets),
    [spends, categoryBudgets]
  );

  const openBudgetEditor = () => {
    const drafts: Record<string, string> = {};
    for (const key of EXPENSE_CATEGORY_KEYS) {
      const existing = categoryBudgets[key];
      drafts[key] = existing && existing > 0 ? String(existing) : '';
    }
    setBudgetDrafts(drafts);
    setBudgetEditorOpen(true);
  };

  const handleSaveBudgets = (e: React.FormEvent) => {
    e.preventDefault();
    const next: Partial<Record<ExpenseCategory, number>> = {};
    for (const key of EXPENSE_CATEGORY_KEYS) {
      const val = Number(budgetDrafts[key]);
      if (Number.isFinite(val) && val > 0) {
        next[key] = Math.round(val);
      }
    }
    setCategoryBudgets(next);
    saveAccountingCategoryBudgets(next);
    setBudgetEditorOpen(false);
  };

  const openCreateDrawer = () => {
    setEditingSpend(null);
    setSpenderKey(partners[0]?.id || 'business');
    setAmountInput('');
    setCategoryInput(MERGED_SPEND_CATEGORIES[0]);
    setPurposeInput('');
    setDateInput(getTodayDhakaYmd());
    setRecipientInput('');
    setPaymentMethodInput('Cash');
    setReferenceInput('');
    setIsRecurringInput(false);
    setRecurringPeriodInput('monthly');
    setReceiptPhotoUrl('');
    setPhotoError(null);
    setNoteInput('');
    setFormError(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (spend: AccountingSpend) => {
    setEditingSpend(spend);
    setSpenderKey(spend.spenderType === 'business' ? 'business' : spend.partnerId);
    setAmountInput(String(spend.amount));
    setCategoryInput(normalizeSpendCategory(spend.category));
    setPurposeInput(spend.purpose);
    setDateInput(toDhakaYmd(spend.date) || getTodayDhakaYmd());
    setRecipientInput(spend.recipient || '');
    setPaymentMethodInput(normalizeAccountingPaymentMethod(spend.paymentMethod));
    setReferenceInput(spend.reference || '');
    setIsRecurringInput(Boolean(spend.isRecurring));
    setRecurringPeriodInput(spend.recurringPeriod === 'weekly' ? 'weekly' : 'monthly');
    setReceiptPhotoUrl(spend.receiptPhotoUrl || '');
    setPhotoError(null);
    setNoteInput(spend.note || '');
    setFormError(null);
    setDrawerOpen(true);
  };

  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setPhotoError('শুধুমাত্র ছবির ফাইল আপলোড করুন।');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setPhotoError('ছবির সাইজ ৮ এমবি-এর কম হতে হবে।');
      return;
    }
    setUploadingPhoto(true);
    setPhotoError(null);
    try {
      const rawDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read_failed'));
        reader.readAsDataURL(file);
      });
      const compressed = await compressImage(rawDataUrl, 960, 960, 0.72);
      setReceiptPhotoUrl(compressed);
    } catch {
      setPhotoError('ছবি প্রসেস করতে সমস্যা হয়েছে। অন্য ছবি চেষ্টা করুন।');
    } finally {
      setUploadingPhoto(false);
      if (receiptFileInputRef.current) receiptFileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(amountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      setFormError('সঠিক ধনাত্মক টাকার পরিমাণ লিখুন।');
      return;
    }
    if (!purposeInput.trim()) {
      setFormError('খরচের উদ্দেশ্য লিখুন।');
      return;
    }
    if (!dateInput) {
      setFormError('তারিখ নির্বাচন করুন।');
      return;
    }

    const isBusiness = spenderKey === 'business';
    const matchedPartner = isBusiness ? null : partners.find((p) => p.id === spenderKey) || null;
    const nowISO = new Date().toISOString();

    const record: AccountingSpend = {
      id: editingSpend ? editingSpend.id : createAccountingId('spd'),
      spenderType: isBusiness || !matchedPartner ? 'business' : 'partner',
      partnerId: isBusiness || !matchedPartner ? 'business' : matchedPartner.id,
      spenderName: isBusiness || !matchedPartner ? 'অন্যান্য / ব্যবসা' : matchedPartner.name,
      amount: Math.round(amt * 100) / 100,
      category: normalizeSpendCategory(categoryInput),
      purpose: purposeInput.trim(),
      date: dateInput,
      recipient: recipientInput.trim() || undefined,
      paymentMethod: paymentMethodInput || 'Cash',
      reference: referenceInput.trim() || undefined,
      isRecurring: isRecurringInput ? true : undefined,
      recurringPeriod: isRecurringInput ? recurringPeriodInput : undefined,
      receiptPhotoUrl: receiptPhotoUrl.trim() || undefined,
      migratedFromExpenseId: editingSpend?.migratedFromExpenseId,
      note: noteInput.trim() || undefined,
      createdBy: editingSpend ? editingSpend.createdBy : staffName,
      createdByEmail: editingSpend ? editingSpend.createdByEmail : staffEmail,
      createdAt: editingSpend ? editingSpend.createdAt : nowISO,
      updatedAt: nowISO,
      updatedBy: staffName,
    };

    setSaving(true);
    setFormError(null);
    try {
      await onSaveSpend(record, Boolean(editingSpend));
      setDrawerOpen(false);
    } catch {
      setFormError('সংরক্ষণ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await onDeleteSpend(deleteTarget);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Action & Filter Bar */}
      <div className="bg-white rounded-2xl border border-[#EAE0C8] p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
              <Receipt className="w-4 h-4" />
            </span>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">স্পেন্ড তালিকা</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="text-xs font-bold text-slate-700 tabular-nums">
              মোট স্পেন্ড: <span className="text-rose-700 text-sm">{formatTakaBn(totalSpend)}</span>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={openCreateDrawer}
                className="px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>নতুন স্পেন্ড যোগ</span>
              </button>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="উদ্দেশ্য, প্রাপক, রেফারেন্স খুঁজুন..."
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <select
            value={filterPartner}
            onChange={(e) => setFilterPartner(e.target.value)}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#0F766E]"
          >
            <option value="all">সবাই (সকল পার্টনার ও ব্যবসা)</option>
            <option value="business">অন্যান্য / ব্যবসা</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#0F766E]"
          >
            <option value="all">সকল ক্যাটাগরি</option>
            {allCategories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Monthly Category Budgets Card */}
      <section className="bg-white rounded-2xl border border-[#EAE0C8] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <Target className="w-4 h-4" />
            </span>
            <h3 className="text-sm font-bold text-slate-900">
              মাসিক ক্যাটাগরি বাজেট ({formatBanglaMonthShort(monthlyBudgetReport.currentMonthYm)})
            </h3>
          </div>

          {canManage && (
            <button
              type="button"
              onClick={() => (budgetEditorOpen ? setBudgetEditorOpen(false) : openBudgetEditor())}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#0F766E]" />
              <span>{budgetEditorOpen ? 'সম্পাদনা বন্ধ করুন' : 'বাজেট সেট করুন'}</span>
            </button>
          )}
        </div>

        {budgetEditorOpen && canManage ? (
          <form onSubmit={handleSaveBudgets} className="space-y-3.5 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {EXPENSE_CATEGORY_KEYS.map((key) => (
                <label
                  key={key}
                  className="flex flex-col gap-1 p-2.5 rounded-xl border border-slate-200 bg-[#FFFDF8]"
                >
                  <span className="text-xs font-bold text-slate-700 truncate">
                    {EXPENSE_CATEGORY_META[key].bn}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={budgetDrafts[key] ?? ''}
                    onChange={(e) =>
                      setBudgetDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                    }
                    placeholder="মাসিক বাজেট (৳)"
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-bold tabular-nums text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                </label>
              ))}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBudgetEditorOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>বাজেট সংরক্ষণ</span>
              </button>
            </div>
          </form>
        ) : monthlyBudgetReport.items.length === 0 ? (
          <div className="py-5 px-3 text-center rounded-xl bg-[#FFFDF8] border border-dashed border-slate-200 text-xs font-semibold text-slate-500">
            কোনো ক্যাটাগরির মাসিক বাজেট সেট করা হয়নি
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {monthlyBudgetReport.items.map((item) => {
              const barWidth = Math.min(100, Math.max(0, item.percent));
              const barColor =
                item.state === 'over'
                  ? 'bg-rose-600'
                  : item.state === 'warning'
                  ? 'bg-amber-500'
                  : 'bg-[#0F766E]';
              const textColor =
                item.state === 'over'
                  ? 'text-rose-700'
                  : item.state === 'warning'
                  ? 'text-amber-700'
                  : 'text-[#0F766E]';

              return (
                <div
                  key={item.key}
                  className="p-3 rounded-xl border border-slate-200 bg-[#FFFDF8] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-800 truncate">
                      {item.categoryLabelBn}
                    </span>
                    <span className={`font-extrabold tabular-nums shrink-0 ${textColor}`}>
                      {toBanglaNum(item.percent)}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200/80 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 tabular-nums">
                    <span>ব্যয়: {formatTakaBn(item.spent)}</span>
                    <span>বাজেট: {formatTakaBn(item.budget)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Analytics Row: Spend per Partner Chart + Spend per Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 bg-white rounded-2xl border border-[#EAE0C8] p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-orange-50 text-orange-700 flex items-center justify-center shrink-0">
              <BarChart2 className="w-4 h-4" />
            </span>
            <h3 className="text-sm font-bold text-slate-900">কে কত খরচ করেছেন</h3>
          </div>
          <HorizontalSpendBarChart
            items={spendBySpender}
            emptyText="এই সময়কালে কোনো স্পেন্ড নেই"
          />
        </section>

        <section className="lg:col-span-5 bg-white rounded-2xl border border-[#EAE0C8] p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <FolderKanban className="w-4 h-4" />
            </span>
            <h3 className="text-sm font-bold text-slate-900">ক্যাটাগরি অনুযায়ী স্পেন্ড</h3>
          </div>
          {spendByCategory.length === 0 ? (
            <div className="py-8 text-center text-xs font-semibold text-slate-400">
              কোনো তথ্য নেই
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {spendByCategory.map(([cat, amt]) => (
                <div key={cat} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-700 truncate">{cat}</span>
                  <span className="font-bold text-slate-900 tabular-nums shrink-0">
                    {formatTakaBn(amt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Spends Table (Desktop) & Stacked Cards (Mobile) */}
      <div className="bg-white rounded-2xl border border-[#EAE0C8] overflow-hidden">
        {filteredSpends.length === 0 ? (
          <div className="py-12 px-4 text-center text-xs font-semibold text-slate-500">
            নির্বাচিত সময়কাল বা ফিল্টারে কোনো স্পেন্ড পাওয়া যায়নি।
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FFF9EC] border-b border-[#EAE0C8] text-xs font-bold text-slate-600">
                    <th className="py-3 px-4">তারিখ</th>
                    <th className="py-3 px-4">কে খরচ করেছেন</th>
                    <th className="py-3 px-4">উদ্দেশ্য ও ক্যাটাগরি</th>
                    <th className="py-3 px-4">প্রাপক ও মাধ্যম</th>
                    <th className="py-3 px-4">লগ করেছেন</th>
                    <th className="py-3 px-4 text-right">পরিমাণ</th>
                    <th className="py-3 px-4 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredSpends.map((s) => {
                    const catLabel = normalizeSpendCategory(s.category);
                    return (
                      <tr key={s.id} className="hover:bg-[#FFFDF8]">
                        <td className="py-3 px-4 whitespace-nowrap font-semibold text-slate-700">
                          {formatBanglaDate(s.date)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{s.spenderName}</div>
                          <div className="text-[11px] text-slate-500">
                            {s.spenderType === 'partner' ? 'পার্টনার' : 'ব্যবসা'}
                          </div>
                        </td>
                        <td className="py-3 px-4 max-w-xs">
                          <div className="font-bold text-slate-900 break-words flex flex-wrap items-center gap-1.5">
                            <span>{s.purpose}</span>
                            {s.isRecurring && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                                <Repeat className="w-2.5 h-2.5" />
                                {s.recurringPeriod === 'weekly' ? 'সাপ্তাহিক' : 'মাসিক'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {catLabel}
                            {s.note ? ` · ${s.note}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-800">
                            {s.recipient || '—'}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {s.paymentMethod ? formatAccountingPaymentMethodBn(s.paymentMethod) : 'নগদ'}
                            {s.reference ? ` · ${s.reference}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-600 whitespace-nowrap font-medium">
                          {s.createdBy}
                        </td>
                        <td className="py-3 px-4 text-right font-extrabold text-rose-700 tabular-nums whitespace-nowrap">
                          {formatTakaBn(s.amount)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {s.receiptPhotoUrl && (
                              <button
                                type="button"
                                onClick={() => setPreviewReceiptUrl(s.receiptPhotoUrl || null)}
                                className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:border-[#0F766E] hover:text-[#0F766E] cursor-pointer"
                                title="রসিদের ছবি"
                              >
                                <ImageIcon className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditDrawer(s)}
                                  className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:border-[#0F766E] hover:text-[#0F766E] cursor-pointer"
                                  title="সম্পাদনা"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(s)}
                                  className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:border-rose-300 hover:text-rose-600 cursor-pointer"
                                  title="মুছে ফেলুন"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked List */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredSpends.map((s) => {
                const catLabel = normalizeSpendCategory(s.category);
                return (
                  <div key={s.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 break-words flex flex-wrap items-center gap-1.5">
                          <span>{s.purpose}</span>
                          {s.isRecurring && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                              <Repeat className="w-2.5 h-2.5" />
                              {s.recurringPeriod === 'weekly' ? 'সাপ্তাহিক' : 'মাসিক'}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {s.spenderName} · {catLabel}
                        </div>
                      </div>
                      <div className="text-sm font-extrabold text-rose-700 tabular-nums shrink-0">
                        {formatTakaBn(s.amount)}
                      </div>
                    </div>

                    {(s.recipient || s.paymentMethod || s.reference) && (
                      <div className="text-xs text-slate-600 flex flex-wrap gap-x-2 gap-y-0.5">
                        {s.recipient && <span>প্রাপক: {s.recipient}</span>}
                        {s.paymentMethod && (
                          <span>মাধ্যম: {formatAccountingPaymentMethodBn(s.paymentMethod)}</span>
                        )}
                        {s.reference && <span>রেফ: {s.reference}</span>}
                      </div>
                    )}

                    {s.note && <div className="text-xs text-slate-600 break-words">{s.note}</div>}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                      <span>
                        {formatBanglaDate(s.date)} · লগ করেছেন: {s.createdBy}
                      </span>
                      <div className="inline-flex items-center gap-1.5">
                        {s.receiptPhotoUrl && (
                          <button
                            type="button"
                            onClick={() => setPreviewReceiptUrl(s.receiptPhotoUrl || null)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ImageIcon className="w-3 h-3" />
                            রসিদ
                          </button>
                        )}
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditDrawer(s)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              এডিট
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(s)}
                              className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              মুছুন
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Spend Slide-Over Drawer */}
      {drawerOpen && canManage && (
        <div className="fixed inset-0 z-[150] bg-slate-950/50 backdrop-blur-xs flex justify-end">
          <div className="w-full sm:max-w-md bg-white h-full overflow-y-auto p-5 flex flex-col justify-between shadow-2xl">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <h3 className="text-base font-bold text-slate-900">
                  {editingSpend ? 'স্পেন্ড সম্পাদনা' : 'নতুন স্পেন্ড যোগ'}
                </h3>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {formError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-700">
                  {formError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">কে খরচ করেছেন</label>
                <select
                  value={spenderKey}
                  onChange={(e) => setSpenderKey(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                >
                  <option value="business">অন্যান্য / ব্যবসা</option>
                  {partners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">পরিমাণ (৳)</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="০"
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-bold tabular-nums focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">তারিখ</label>
                  <input
                    type="date"
                    required
                    value={dateInput}
                    onChange={(e) => setDateInput(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">ক্যাটাগরি</label>
                <select
                  value={categoryInput}
                  onChange={(e) => setCategoryInput(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                >
                  {MERGED_SPEND_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">উদ্দেশ্য</label>
                <input
                  type="text"
                  required
                  maxLength={220}
                  value={purposeInput}
                  onChange={(e) => setPurposeInput(e.target.value)}
                  placeholder="যেমন: কুরিয়ার বিল বা ফেসবুক বুস্ট"
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-medium focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">
                    প্রাপক / কুরিয়ার
                  </label>
                  <input
                    type="text"
                    list={recipientListId}
                    maxLength={140}
                    value={recipientInput}
                    onChange={(e) => setRecipientInput(e.target.value)}
                    placeholder="যেমন: Steadfast Courier"
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-medium focus:outline-none focus:border-[#0F766E]"
                  />
                  <datalist id={recipientListId}>
                    {recipientSuggestions.map((opt) => (
                      <option key={opt} value={opt} />
                    ))}
                  </datalist>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">পেমেন্ট মাধ্যম</label>
                  <select
                    value={paymentMethodInput}
                    onChange={(e) => setPaymentMethodInput(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  >
                    {ACCOUNTING_PAYMENT_METHODS.map((pm) => (
                      <option key={pm.value} value={pm.value}>
                        {pm.bn}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">
                  রেফারেন্স (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={referenceInput}
                  onChange={(e) => setReferenceInput(e.target.value)}
                  placeholder="ভাউচার / ইনভয়েস / ট্রানজেকশন নং"
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-medium focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              {/* Recurring Expense Toggle */}
              <div className="rounded-xl border border-slate-200 bg-[#FFFDF8] p-3 space-y-2.5">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Repeat className="w-4 h-4 text-[#0F766E]" />
                    নিয়মিত খরচ
                  </span>
                  <input
                    type="checkbox"
                    checked={isRecurringInput}
                    onChange={(e) => setIsRecurringInput(e.target.checked)}
                    className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                  />
                </label>

                {isRecurringInput && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setRecurringPeriodInput('monthly')}
                      className={`h-9 rounded-lg border text-xs font-bold cursor-pointer ${
                        recurringPeriodInput === 'monthly'
                          ? 'bg-[#0F766E] text-white border-[#0F766E]'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      মাসিক
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecurringPeriodInput('weekly')}
                      className={`h-9 rounded-lg border text-xs font-bold cursor-pointer ${
                        recurringPeriodInput === 'weekly'
                          ? 'bg-[#0F766E] text-white border-[#0F766E]'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      সাপ্তাহিক
                    </button>
                  </div>
                )}
              </div>

              {/* Receipt Photo Upload */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">
                  রসিদের ছবি (ঐচ্ছিক)
                </label>
                <input
                  ref={receiptFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleReceiptUpload}
                  className="hidden"
                />
                {receiptPhotoUrl ? (
                  <div className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 bg-[#FFFDF8]">
                    <img
                      src={receiptPhotoUrl}
                      alt="রসিদের ছবি"
                      className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                    <div className="flex-1 min-w-0 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => receiptFileInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer"
                      >
                        ছবি পরিবর্তন
                      </button>
                      <button
                        type="button"
                        onClick={() => setReceiptPhotoUrl('')}
                        className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 cursor-pointer"
                      >
                        সরান
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => receiptFileInputRef.current?.click()}
                    className="w-full h-11 px-3 rounded-xl border border-dashed border-slate-300 bg-[#FFFDF8] hover:border-[#0F766E] text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4 text-[#0F766E]" />
                    <span>{uploadingPhoto ? 'ছবি আপলোড হচ্ছে...' : 'রসিদের ছবি যুক্ত করুন'}</span>
                  </button>
                )}
                {photoError && <p className="text-xs font-semibold text-rose-600">{photoError}</p>}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">নোট (ঐচ্ছিক)</label>
                <textarea
                  rows={3}
                  maxLength={900}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="অতিরিক্ত তথ্য..."
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm font-medium focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div className="flex items-center gap-2.5 pt-3">
                <button
                  type="submit"
                  disabled={saving || uploadingPhoto}
                  className="flex-1 h-11 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="h-11 px-4 rounded-xl border border-slate-200 text-slate-700 text-sm font-bold cursor-pointer"
                >
                  বাতিল
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receipt Photo Lightbox */}
      {previewReceiptUrl && (
        <div
          className="fixed inset-0 z-[170] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewReceiptUrl(null)}
        >
          <div
            className="relative max-w-2xl w-full bg-white rounded-2xl p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-800">রসিদের ছবি</span>
              <button
                type="button"
                onClick={() => setPreviewReceiptUrl(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewReceiptUrl}
              alt="রসিদের ছবি"
              className="w-full max-h-[75vh] object-contain rounded-xl bg-slate-50"
            />
          </div>
        </div>
      )}

      {/* Bangla Delete Confirmation */}
      {deleteTarget && canManage && (
        <div className="fixed inset-0 z-[160] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5 text-rose-700">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold text-slate-900">স্পেন্ড মুছে ফেলবেন?</h3>
            </div>
            <div className="text-xs text-slate-600 leading-relaxed">
              “<strong>{deleteTarget.purpose}</strong>” ({formatTakaBn(deleteTarget.amount)})
              স্থায়ীভাবে মুছে ফেলা হবে। এটি নিশ্চিত করতে চান?
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'মুছে ফেলা হচ্ছে...' : 'হ্যাঁ, মুছে ফেলুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
