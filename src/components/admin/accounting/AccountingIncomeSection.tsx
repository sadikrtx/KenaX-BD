import React, { useId, useMemo, useState } from 'react';
import {
  TrendingUp,
  Plus,
  Edit3,
  Trash2,
  X,
  Check,
  ShoppingBag,
  Lock,
  Wrench,
  PieChart,
  Layers,
  AlertTriangle,
} from 'lucide-react';
import type { AccountingIncome } from '../../../types/index.ts';
import {
  formatBanglaDate,
  formatTakaBn,
  getTodayDhakaYmd,
  isDateInPeriod,
  toBanglaNum,
  toDhakaYmd,
  type AccountingPeriodRange,
  type AutomaticOrderIncomeRow,
} from '../../../utils/accountingEngine.ts';
import {
  ACCOUNTING_PAYMENT_METHODS,
  ACCOUNTING_SOURCE_ORIGIN_PRESETS,
  MERGED_INCOME_SOURCES,
  formatAccountingPaymentMethodBn,
  normalizeAccountingPaymentMethod,
  normalizeIncomeSource,
} from '../../../utils/accountingMerge.ts';
import { createAccountingId } from '../../../lib/accountingService.ts';
import {
  AccountingDonutChart,
  INCOME_SPLIT_PALETTE,
  type DonutSlice,
} from './AccountingCharts.tsx';

interface AccountingIncomeSectionProps {
  orderIncomeRows: AutomaticOrderIncomeRow[];
  originalOrderIncomeTotal: number;
  orderAdjustmentsTotal: number;
  effectiveOrderIncomeTotal: number;
  collectedOrderIncomeTotal?: number;
  codPendingIncomeTotal?: number;
  incomes: AccountingIncome[];
  range: AccountingPeriodRange;
  staffName: string;
  staffEmail?: string;
  canManage?: boolean;
  canAdjustOrderIncome?: boolean;
  onSaveIncome: (income: AccountingIncome, isEdit: boolean) => Promise<void>;
  onDeleteIncome: (income: AccountingIncome) => Promise<void>;
}

export const AccountingIncomeSection: React.FC<AccountingIncomeSectionProps> = ({
  orderIncomeRows,
  originalOrderIncomeTotal,
  orderAdjustmentsTotal,
  effectiveOrderIncomeTotal,
  collectedOrderIncomeTotal,
  codPendingIncomeTotal,
  incomes,
  range,
  staffName,
  staffEmail,
  canManage = true,
  canAdjustOrderIncome = true,
  onSaveIncome,
  onDeleteIncome,
}) => {
  const originListId = useId();
  const resolvedCollectedOrderTotal =
    collectedOrderIncomeTotal !== undefined
      ? collectedOrderIncomeTotal
      : orderIncomeRows.reduce((s, r) => s + (Number(r.collectedAmount) || 0), 0);
  const resolvedCodPendingTotal =
    codPendingIncomeTotal !== undefined
      ? codPendingIncomeTotal
      : orderIncomeRows.reduce((s, r) => s + (Number(r.codPendingAmount) || 0), 0);

  const manualPeriodIncomes = useMemo(
    () =>
      incomes.filter(
        (inc) => inc.entryKind === 'manual' && isDateInPeriod(toDhakaYmd(inc.date), range)
      ),
    [incomes, range]
  );

  const manualIncomeTotal = useMemo(
    () => manualPeriodIncomes.reduce((s, i) => s + (Number(i.amount) || 0), 0),
    [manualPeriodIncomes]
  );

  const totalIncome = effectiveOrderIncomeTotal + manualIncomeTotal;

  // Income per source summary
  const incomeBySource = useMemo(() => {
    const map = new Map<string, number>();
    if (effectiveOrderIncomeTotal !== 0 || orderIncomeRows.length > 0) {
      map.set('অর্ডার থেকে আয় (স্বয়ংক্রিয়)', effectiveOrderIncomeTotal);
    }
    for (const inc of manualPeriodIncomes) {
      const normalized = normalizeIncomeSource(inc.sourceName);
      map.set(normalized, (map.get(normalized) || 0) + (Number(inc.amount) || 0));
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [effectiveOrderIncomeTotal, orderIncomeRows.length, manualPeriodIncomes]);

  const sourceOriginSuggestions = useMemo(() => {
    const set = new Set<string>(ACCOUNTING_SOURCE_ORIGIN_PRESETS);
    for (const inc of incomes) {
      if (inc.sourceOrigin?.trim()) set.add(inc.sourceOrigin.trim());
    }
    return Array.from(set);
  }, [incomes]);

  // Split Chart Slices (Order vs Manual Income)
  const splitSlices: DonutSlice[] = [
    {
      id: 'order_income',
      label: 'অর্ডার থেকে আয়',
      value: Math.max(0, effectiveOrderIncomeTotal),
      color: INCOME_SPLIT_PALETTE.order,
    },
    {
      id: 'manual_income',
      label: 'ম্যানুয়াল আয়',
      value: Math.max(0, manualIncomeTotal),
      color: INCOME_SPLIT_PALETTE.manual,
    },
  ];

  // Manual Income Add/Edit Drawer
  const [manualDrawerOpen, setManualDrawerOpen] = useState(false);
  const [editingManual, setEditingManual] = useState<AccountingIncome | null>(null);
  const [titleInput, setTitleInput] = useState<string>('');
  const [sourcePreset, setSourcePreset] = useState<string>(MERGED_INCOME_SOURCES[0]);
  const [customSourceName, setCustomSourceName] = useState<string>('');
  const [sourceOriginInput, setSourceOriginInput] = useState<string>('');
  const [paymentMethodInput, setPaymentMethodInput] = useState<string>('Cash');
  const [referenceInput, setReferenceInput] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('');
  const [dateInput, setDateInput] = useState<string>(getTodayDhakaYmd());
  const [noteInput, setNoteInput] = useState<string>('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [savingManual, setSavingManual] = useState(false);

  // Order-Income Linked Adjustment Drawer (CORRECTION RIGHT)
  const [adjustOrderRow, setAdjustOrderRow] = useState<AutomaticOrderIncomeRow | null>(null);
  const [adjDirection, setAdjDirection] = useState<'plus' | 'minus'>('minus');
  const [adjAmountInput, setAdjAmountInput] = useState<string>('');
  const [adjNoteInput, setAdjNoteInput] = useState<string>('');
  const [adjError, setAdjError] = useState<string | null>(null);
  const [savingAdj, setSavingAdj] = useState(false);

  // Bangla Delete confirmation (for manual incomes OR linked order adjustments)
  const [deleteTarget, setDeleteTarget] = useState<AccountingIncome | null>(null);
  const [deleting, setDeleting] = useState(false);

  const openCreateManual = () => {
    setEditingManual(null);
    setTitleInput('');
    setSourcePreset(MERGED_INCOME_SOURCES[0]);
    setCustomSourceName('');
    setSourceOriginInput('');
    setPaymentMethodInput('Cash');
    setReferenceInput('');
    setAmountInput('');
    setDateInput(getTodayDhakaYmd());
    setNoteInput('');
    setManualError(null);
    setManualDrawerOpen(true);
  };

  const openEditManual = (inc: AccountingIncome) => {
    setEditingManual(inc);
    setTitleInput(inc.title || '');
    const normalized = normalizeIncomeSource(inc.sourceName);
    if (MERGED_INCOME_SOURCES.includes(normalized)) {
      setSourcePreset(normalized);
      setCustomSourceName('');
    } else {
      setSourcePreset('__custom__');
      setCustomSourceName(normalized);
    }
    setSourceOriginInput(inc.sourceOrigin || '');
    setPaymentMethodInput(normalizeAccountingPaymentMethod(inc.paymentMethod));
    setReferenceInput(inc.reference || '');
    setAmountInput(String(inc.amount));
    setDateInput(toDhakaYmd(inc.date) || getTodayDhakaYmd());
    setNoteInput(inc.note || '');
    setManualError(null);
    setManualDrawerOpen(true);
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalSource =
      sourcePreset === '__custom__' ? customSourceName.trim() : sourcePreset.trim();
    if (!finalSource) {
      setManualError('আয়ের উৎসের নাম লিখুন।');
      return;
    }
    const amt = Number(amountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      setManualError('সঠিক ধনাত্মক টাকার পরিমাণ লিখুন।');
      return;
    }
    if (!dateInput) {
      setManualError('তারিখ নির্বাচন করুন।');
      return;
    }

    const nowISO = new Date().toISOString();
    const record: AccountingIncome = {
      id: editingManual ? editingManual.id : createAccountingId('inc'),
      entryKind: 'manual',
      sourceName: finalSource,
      title: titleInput.trim() || undefined,
      sourceOrigin: sourceOriginInput.trim() || undefined,
      paymentMethod: paymentMethodInput || 'Cash',
      reference: referenceInput.trim() || undefined,
      migratedFromProfitId: editingManual?.migratedFromProfitId,
      amount: Math.round(amt * 100) / 100,
      date: dateInput,
      note: noteInput.trim() || undefined,
      createdBy: editingManual ? editingManual.createdBy : staffName,
      createdByEmail: editingManual ? editingManual.createdByEmail : staffEmail,
      createdAt: editingManual ? editingManual.createdAt : nowISO,
      updatedAt: nowISO,
      updatedBy: staffName,
    };

    setSavingManual(true);
    setManualError(null);
    try {
      await onSaveIncome(record, Boolean(editingManual));
      setManualDrawerOpen(false);
    } catch {
      setManualError('সংরক্ষণ করতে সমস্যা হয়েছে।');
    } finally {
      setSavingManual(false);
    }
  };

  const openAdjustDrawer = (row: AutomaticOrderIncomeRow) => {
    setAdjustOrderRow(row);
    setAdjDirection('minus');
    setAdjAmountInput('');
    setAdjNoteInput('');
    setAdjError(null);
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustOrderRow) return;
    const rawAmt = Math.abs(Number(adjAmountInput));
    if (!Number.isFinite(rawAmt) || rawAmt <= 0) {
      setAdjError('সংশোধনের সঠিক পরিমাণ লিখুন।');
      return;
    }
    if (!adjNoteInput.trim()) {
      setAdjError('ভুলের কারণ ব্যাখ্যা করে একটি বাংলা নোট লেখা আবশ্যক।');
      return;
    }

    const signedAmt = adjDirection === 'plus' ? rawAmt : -rawAmt;
    const nowISO = new Date().toISOString();
    const record: AccountingIncome = {
      id: createAccountingId('oadj'),
      entryKind: 'order_adjustment',
      sourceName: `অর্ডার #${adjustOrderRow.orderId} সংশোধন`,
      amount: Math.round(signedAmt * 100) / 100,
      date: adjustOrderRow.deliveredDate || getTodayDhakaYmd(),
      note: adjNoteInput.trim(),
      linkedOrderId: adjustOrderRow.orderId,
      linkedOrderOriginalTotal: adjustOrderRow.originalFinalTotal,
      createdBy: staffName,
      createdByEmail: staffEmail,
      createdAt: nowISO,
      updatedAt: nowISO,
      updatedBy: staffName,
    };

    setSavingAdj(true);
    setAdjError(null);
    try {
      await onSaveIncome(record, false);
      setAdjustOrderRow(null);
    } catch {
      setAdjError('সংশোধন সংরক্ষণ করতে সমস্যা হয়েছে।');
    } finally {
      setSavingAdj(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await onDeleteIncome(deleteTarget);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Bar + Summary Strip */}
      <div className="bg-white rounded-2xl border border-[#EAE0C8] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </span>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">ইনকাম ও অর্ডার আয়</h2>
          </div>

          {canManage && (
            <button
              type="button"
              onClick={openCreateManual}
              className="px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>নতুন ম্যানুয়াল আয়</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl bg-[#FFFDF8] border border-slate-200 p-3.5">
            <div className="text-xs font-semibold text-slate-500">মোট ইনকাম</div>
            <div className="text-lg font-extrabold text-emerald-700 tabular-nums mt-0.5">
              {formatTakaBn(totalIncome)}
            </div>
          </div>
          <div className="rounded-xl bg-[#FFFDF8] border border-slate-200 p-3.5">
            <div className="text-xs font-semibold text-slate-500">
              অর্ডার থেকে আয় ({toBanglaNum(orderIncomeRows.length)}টি অর্ডার)
            </div>
            <div className="text-lg font-extrabold text-[#0F766E] tabular-nums mt-0.5">
              {formatTakaBn(effectiveOrderIncomeTotal)}
            </div>
            {(resolvedCollectedOrderTotal > 0 || resolvedCodPendingTotal > 0) && (
              <div className="text-[11px] font-semibold text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                <span className="text-emerald-700">
                  আদায়: {formatTakaBn(resolvedCollectedOrderTotal)}
                </span>
                {resolvedCodPendingTotal > 0 && (
                  <span className="text-amber-700">
                    · COD আদায় বাকি: {formatTakaBn(resolvedCodPendingTotal)}
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="rounded-xl bg-[#FFFDF8] border border-slate-200 p-3.5">
            <div className="text-xs font-semibold text-slate-500">
              ম্যানুয়াল আয় ({toBanglaNum(manualPeriodIncomes.length)}টি এন্ট্রি)
            </div>
            <div className="text-lg font-extrabold text-violet-700 tabular-nums mt-0.5">
              {formatTakaBn(manualIncomeTotal)}
            </div>
          </div>
        </div>
      </div>

      {/* Charts Row: Order vs Other Income Split + Income per Source */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 bg-white rounded-2xl border border-[#EAE0C8] p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <PieChart className="w-4 h-4" />
            </span>
            <h3 className="text-sm font-bold text-slate-900">অর্ডার আয় বনাম অন্যান্য আয়</h3>
          </div>
          <AccountingDonutChart
            slices={splitSlices}
            centerLabel="মোট ইনকাম"
            centerValue={formatTakaBn(totalIncome)}
            emptyText="এই সময়কালে কোনো আয় নেই"
          />
        </section>

        <section className="lg:col-span-5 bg-white rounded-2xl border border-[#EAE0C8] p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-violet-50 text-violet-700 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </span>
            <h3 className="text-sm font-bold text-slate-900">উৎস অনুযায়ী আয়</h3>
          </div>
          {incomeBySource.length === 0 ? (
            <div className="py-8 text-center text-xs font-semibold text-slate-400">
              কোনো তথ্য নেই
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {incomeBySource.map(([src, amt]) => (
                <div key={src} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-700 truncate">{src}</span>
                  <span className="font-bold text-slate-900 tabular-nums shrink-0">
                    {formatTakaBn(amt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Automatic Delivered Order Income (Read-Only + Linked Correction Adjustment) */}
      <section className="bg-white rounded-2xl border border-[#EAE0C8] overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#EAE0C8] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <ShoppingBag className="w-4 h-4" />
            </span>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              অর্ডার থেকে আয় (স্বয়ংক্রিয় · শুধু পাঠযোগ্য)
            </h3>
          </div>
          <div className="flex items-center gap-3 text-xs font-bold tabular-nums text-slate-700">
            <span className="inline-flex items-center gap-1 text-slate-500">
              <Lock className="w-3.5 h-3.5" />
              মূল: {formatTakaBn(originalOrderIncomeTotal)}
            </span>
            {orderAdjustmentsTotal !== 0 && (
              <span className="text-amber-700">
                সংশোধন: {formatTakaBn(orderAdjustmentsTotal, true)}
              </span>
            )}
            <span className="text-[#0F766E]">নিট: {formatTakaBn(effectiveOrderIncomeTotal)}</span>
          </div>
        </div>

        {orderIncomeRows.length === 0 ? (
          <div className="py-10 text-center text-xs font-semibold text-slate-400">
            এই সময়কালে কোনো কনফার্মড বা ডেলিভার্ড অর্ডার নেই
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {orderIncomeRows.map((row) => (
              <div key={row.orderId} className="p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                      <span className="font-mono font-extrabold text-[#0F766E]">
                        #{row.orderId}
                      </span>
                      <span className="font-bold text-slate-900 truncate">{row.customerName}</span>
                      {row.ledgerStatusLabelBn && (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${
                            row.ledgerStage === 'cod_pending'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : row.ledgerStage === 'cod_partial'
                              ? 'bg-sky-50 text-sky-800 border-sky-200'
                              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          }`}
                        >
                          {row.ledgerStatusLabelBn}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      তারিখ: {formatBanglaDate(row.deliveredDate)} · অর্ডার ফাইনাল টোটাল:{' '}
                      <strong className="text-slate-700 tabular-nums">
                        {formatTakaBn(row.originalFinalTotal)}
                      </strong>
                      {row.ledgerStage === 'cod_partial' && (
                        <>
                          {' '}
                          · আদায়:{' '}
                          <strong className="text-emerald-700 tabular-nums">
                            {formatTakaBn(row.collectedAmount)}
                          </strong>
                          {' '}· বাকি:{' '}
                          <strong className="text-amber-700 tabular-nums">
                            {formatTakaBn(row.codPendingAmount)}
                          </strong>
                        </>
                      )}
                      {row.adjustmentTotal !== 0 && (
                        <>
                          {' '}
                          · সংশোধন:{' '}
                          <strong
                            className={`tabular-nums ${
                              row.adjustmentTotal >= 0 ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {formatTakaBn(row.adjustmentTotal, true)}
                          </strong>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                      {formatTakaBn(row.effectiveTotal)}
                    </span>
                    {canAdjustOrderIncome && (
                      <button
                        type="button"
                        onClick={() => openAdjustDrawer(row)}
                        className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        <span>সংশোধন যোগ</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Transparent adjustment history preserving original order figure */}
                {row.adjustments.length > 0 && (
                  <div className="pl-3 space-y-1.5 border-t border-slate-100 pt-2">
                    {row.adjustments.map((adj) => (
                      <div
                        key={adj.id}
                        className="flex flex-wrap items-center justify-between gap-2 text-xs bg-[#FFF9EC] rounded-lg px-3 py-2"
                      >
                        <div className="min-w-0">
                          <span
                            className={`font-extrabold tabular-nums mr-2 ${
                              adj.amount >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatTakaBn(adj.amount, true)}
                          </span>
                          <span className="font-semibold text-slate-800 break-words">
                            {adj.note}
                          </span>
                          <span className="text-[11px] text-slate-500 ml-2">
                            ({adj.createdBy} · {formatBanglaDate(adj.date)})
                          </span>
                        </div>
                        {canAdjustOrderIncome && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(adj)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 cursor-pointer shrink-0"
                            title="সংশোধন মুছুন"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Manual Income Entries Table/Cards */}
      <section className="bg-white rounded-2xl border border-[#EAE0C8] overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#EAE0C8] flex items-center justify-between gap-2">
          <h3 className="text-sm sm:text-base font-bold text-slate-900">ম্যানুয়াল আয় তালিকা</h3>
          <span className="text-xs font-bold text-violet-700 tabular-nums">
            {formatTakaBn(manualIncomeTotal)}
          </span>
        </div>

        {manualPeriodIncomes.length === 0 ? (
          <div className="py-10 text-center text-xs font-semibold text-slate-400">
            এই সময়কালে কোনো ম্যানুয়াল আয় যোগ করা হয়নি
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FFF9EC] border-b border-[#EAE0C8] text-xs font-bold text-slate-600">
                    <th className="py-3 px-4">তারিখ</th>
                    <th className="py-3 px-4">শিরোনাম ও উৎস</th>
                    <th className="py-3 px-4">উৎস / কে দিল ও মাধ্যম</th>
                    <th className="py-3 px-4">লগ করেছেন</th>
                    <th className="py-3 px-4 text-right">পরিমাণ</th>
                    {canManage && <th className="py-3 px-4 text-right">অ্যাকশন</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {manualPeriodIncomes.map((inc) => {
                    const normalizedSource = normalizeIncomeSource(inc.sourceName);
                    return (
                      <tr key={inc.id} className="hover:bg-[#FFFDF8]">
                        <td className="py-3 px-4 whitespace-nowrap font-semibold text-slate-700">
                          {formatBanglaDate(inc.date)}
                        </td>
                        <td className="py-3 px-4 max-w-xs">
                          <div className="font-bold text-slate-900 break-words">
                            {inc.title || normalizedSource}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {inc.title ? normalizedSource : ''}
                            {inc.note ? `${inc.title ? ' · ' : ''}${inc.note}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-800">
                            {inc.sourceOrigin || '—'}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {inc.paymentMethod
                              ? formatAccountingPaymentMethodBn(inc.paymentMethod)
                              : 'নগদ'}
                            {inc.reference ? ` · ${inc.reference}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-600 whitespace-nowrap font-medium">
                          {inc.createdBy}
                        </td>
                        <td className="py-3 px-4 text-right font-extrabold text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatTakaBn(inc.amount)}
                        </td>
                        {canManage && (
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditManual(inc)}
                                className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:border-[#0F766E] hover:text-[#0F766E] cursor-pointer"
                                title="সম্পাদনা"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(inc)}
                                className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:border-rose-300 hover:text-rose-600 cursor-pointer"
                                title="মুছে ফেলুন"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-slate-100">
              {manualPeriodIncomes.map((inc) => {
                const normalizedSource = normalizeIncomeSource(inc.sourceName);
                return (
                  <div key={inc.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900 break-words">
                          {inc.title || normalizedSource}
                        </div>
                        {inc.title && (
                          <div className="text-xs text-slate-500 mt-0.5">{normalizedSource}</div>
                        )}
                      </div>
                      <div className="text-sm font-extrabold text-emerald-700 tabular-nums shrink-0">
                        {formatTakaBn(inc.amount)}
                      </div>
                    </div>
                    {(inc.sourceOrigin || inc.paymentMethod || inc.reference) && (
                      <div className="text-xs text-slate-600 flex flex-wrap gap-x-2 gap-y-0.5">
                        {inc.sourceOrigin && <span>উৎস: {inc.sourceOrigin}</span>}
                        {inc.paymentMethod && (
                          <span>মাধ্যম: {formatAccountingPaymentMethodBn(inc.paymentMethod)}</span>
                        )}
                        {inc.reference && <span>রেফ: {inc.reference}</span>}
                      </div>
                    )}
                    {inc.note && <div className="text-xs text-slate-600">{inc.note}</div>}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1">
                      <span>
                        {formatBanglaDate(inc.date)} · লগ করেছেন: {inc.createdBy}
                      </span>
                      {canManage && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditManual(inc)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            এডিট
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(inc)}
                            className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            মুছুন
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Manual Income Add/Edit Drawer */}
      {manualDrawerOpen && canManage && (
        <div className="fixed inset-0 z-[150] bg-slate-950/50 backdrop-blur-xs flex justify-end">
          <div className="w-full sm:max-w-md bg-white h-full overflow-y-auto p-5 shadow-2xl">
            <form onSubmit={handleManualSubmit} className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <h3 className="text-base font-bold text-slate-900">
                  {editingManual ? 'ম্যানুয়াল আয় সম্পাদনা' : 'নতুন ম্যানুয়াল আয় যোগ'}
                </h3>
                <button
                  type="button"
                  onClick={() => setManualDrawerOpen(false)}
                  className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {manualError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-700">
                  {manualError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">শিরোনাম</label>
                <input
                  type="text"
                  maxLength={180}
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="যেমন: মাসিক কুরিয়ার ক্যাশব্যাক বা বাল্ক বিক্রয়"
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-medium focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">আয়ের উৎস</label>
                <select
                  value={sourcePreset}
                  onChange={(e) => setSourcePreset(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                >
                  {MERGED_INCOME_SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                  <option value="__custom__">কাস্টম উৎস লিখুন...</option>
                </select>
                {sourcePreset === '__custom__' && (
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={customSourceName}
                    onChange={(e) => setCustomSourceName(e.target.value)}
                    placeholder="উৎসের নাম লিখুন"
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-medium mt-2 focus:outline-none focus:border-[#0F766E]"
                  />
                )}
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">উৎস / কে দিল</label>
                  <input
                    type="text"
                    list={originListId}
                    maxLength={160}
                    value={sourceOriginInput}
                    onChange={(e) => setSourceOriginInput(e.target.value)}
                    placeholder="যেমন: Steadfast Courier"
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-medium focus:outline-none focus:border-[#0F766E]"
                  />
                  <datalist id={originListId}>
                    {sourceOriginSuggestions.map((opt) => (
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

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">নোট (ঐচ্ছিক)</label>
                <textarea
                  rows={3}
                  maxLength={900}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="বিস্তারিত তথ্য..."
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm font-medium focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div className="flex items-center gap-2.5 pt-3">
                <button
                  type="submit"
                  disabled={savingManual}
                  className="flex-1 h-11 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>{savingManual ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setManualDrawerOpen(false)}
                  className="h-11 px-4 rounded-xl border border-slate-200 text-slate-700 text-sm font-bold cursor-pointer"
                >
                  বাতিল
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Order-Income Correction Adjustment Drawer (CORRECTION RIGHT) */}
      {adjustOrderRow && canAdjustOrderIncome && (
        <div className="fixed inset-0 z-[150] bg-slate-950/50 backdrop-blur-xs flex justify-end">
          <div className="w-full sm:max-w-md bg-white h-full overflow-y-auto p-5 shadow-2xl">
            <form onSubmit={handleAdjustSubmit} className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <h3 className="text-base font-bold text-slate-900">
                  অর্ডার #{adjustOrderRow.orderId} আয় সংশোধন
                </h3>
                <button
                  type="button"
                  onClick={() => setAdjustOrderRow(null)}
                  className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] p-3.5 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-600 font-semibold">অর্ডারের মূল টোটাল</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {formatTakaBn(adjustOrderRow.originalFinalTotal)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 font-semibold">পূর্বের সংশোধন</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {formatTakaBn(adjustOrderRow.adjustmentTotal, true)}
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-[#EAE0C8]">
                  <span className="text-slate-700 font-bold">বর্তমান নিট আয়</span>
                  <span className="font-extrabold text-[#0F766E] tabular-nums">
                    {formatTakaBn(adjustOrderRow.effectiveTotal)}
                  </span>
                </div>
              </div>

              {adjError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-700">
                  {adjError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">সংশোধনের ধরন</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjDirection('plus')}
                    className={`h-10 rounded-xl border text-xs font-bold cursor-pointer ${
                      adjDirection === 'plus'
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    + আয় যোগ করুন
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjDirection('minus')}
                    className={`h-10 rounded-xl border text-xs font-bold cursor-pointer ${
                      adjDirection === 'minus'
                        ? 'bg-rose-50 border-rose-500 text-rose-800'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    − আয় কমান
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">সংশোধনের পরিমাণ (৳)</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={adjAmountInput}
                  onChange={(e) => setAdjAmountInput(e.target.value)}
                  placeholder="০"
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-bold tabular-nums focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 block">
                  সংশোধনের কারণ (আবশ্যক বাংলা নোট)
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={900}
                  value={adjNoteInput}
                  onChange={(e) => setAdjNoteInput(e.target.value)}
                  placeholder="যেমন: কুরিয়ার থেকে ৫০ টাকা কম ক্যাশ পাওয়া গেছে"
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm font-medium focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div className="flex items-center gap-2.5 pt-3">
                <button
                  type="submit"
                  disabled={savingAdj}
                  className="flex-1 h-11 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>{savingAdj ? 'সংরক্ষণ হচ্ছে...' : 'সংশোধন সংরক্ষণ'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustOrderRow(null)}
                  className="h-11 px-4 rounded-xl border border-slate-200 text-slate-700 text-sm font-bold cursor-pointer"
                >
                  বাতিল
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bangla Delete Confirmation */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[160] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5 text-rose-700">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold text-slate-900">
                {deleteTarget.entryKind === 'order_adjustment'
                  ? 'সংশোধন এন্ট্রি মুছে ফেলবেন?'
                  : 'ম্যানুয়াল আয় মুছে ফেলবেন?'}
              </h3>
            </div>
            <div className="text-xs text-slate-600 leading-relaxed">
              “<strong>{deleteTarget.title || deleteTarget.sourceName}</strong>” (
              {formatTakaBn(deleteTarget.amount, true)}) স্থায়ীভাবে মুছে ফেলা হবে। এটি নিশ্চিত করতে
              চান?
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
