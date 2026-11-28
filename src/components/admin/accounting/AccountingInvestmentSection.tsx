import React, { useMemo, useState } from 'react';
import {
  PiggyBank,
  Plus,
  ArrowDownCircle,
  Edit3,
  Trash2,
  X,
  Check,
  PieChart,
  AlertTriangle,
  Filter,
} from 'lucide-react';
import type {
  AccountingInvestment,
  AccountingInvestmentType,
  AccountingPartner,
} from '../../../types/index.ts';
import {
  formatBanglaDate,
  formatPercentBn,
  formatTakaBn,
  getTodayDhakaYmd,
  toBanglaNum,
  type PartnerSummaryRow,
} from '../../../utils/accountingEngine.ts';
import { createAccountingId } from '../../../lib/accountingService.ts';
import {
  AccountingDonutChart,
  INVESTMENT_OCEAN_PALETTE,
  type DonutSlice,
} from './AccountingCharts.tsx';

interface AccountingInvestmentSectionProps {
  investments: AccountingInvestment[];
  partners: AccountingPartner[];
  partnerRows: PartnerSummaryRow[];
  totalNetInvestment: number;
  staffName: string;
  staffEmail?: string;
  onSaveInvestment: (investment: AccountingInvestment, isEdit: boolean) => Promise<void>;
  onDeleteInvestment: (investment: AccountingInvestment) => Promise<void>;
}

export const AccountingInvestmentSection: React.FC<AccountingInvestmentSectionProps> = ({
  investments,
  partners,
  partnerRows,
  totalNetInvestment,
  staffName,
  staffEmail,
  onSaveInvestment,
  onDeleteInvestment,
}) => {
  const [filterPartnerId, setFilterPartnerId] = useState<string>('all');
  const [filterType, setFilterType] = useState<'all' | AccountingInvestmentType>('all');

  // Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<AccountingInvestment | null>(null);
  const [entryType, setEntryType] = useState<AccountingInvestmentType>('deposit');
  const [partnerId, setPartnerId] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('');
  const [date, setDate] = useState<string>(getTodayDhakaYmd());
  const [note, setNote] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [saving, setSaving] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<AccountingInvestment | null>(null);
  const [deleting, setDeleting] = useState(false);

  const totalDeposits = useMemo(
    () =>
      investments.reduce((s, i) => (Number(i.amount) > 0 ? s + Number(i.amount) : s), 0),
    [investments]
  );

  const totalWithdrawals = useMemo(
    () =>
      investments.reduce(
        (s, i) => (Number(i.amount) < 0 ? s + Math.abs(Number(i.amount)) : s),
        0
      ),
    [investments]
  );

  const filteredInvestments = useMemo(() => {
    return investments.filter((inv) => {
      if (filterPartnerId !== 'all' && inv.partnerId !== filterPartnerId) return false;
      const effectiveType: AccountingInvestmentType =
        inv.entryType === 'withdrawal' || inv.amount < 0 ? 'withdrawal' : 'deposit';
      if (filterType !== 'all' && effectiveType !== filterType) return false;
      return true;
    });
  }, [investments, filterPartnerId, filterType]);

  const donutSlices: DonutSlice[] = useMemo(() => {
    return partnerRows
      .filter((r) => r.netInvested > 0)
      .map((r, idx) => ({
        id: r.partner.id,
        label: r.partner.name,
        value: r.netInvested,
        color: INVESTMENT_OCEAN_PALETTE[idx % INVESTMENT_OCEAN_PALETTE.length],
      }));
  }, [partnerRows]);

  const totalPositivePartnerCapital = useMemo(
    () => partnerRows.reduce((s, r) => s + Math.max(0, r.netInvested), 0),
    [partnerRows]
  );

  const openDrawer = (mode: AccountingInvestmentType, existing?: AccountingInvestment) => {
    if (existing) {
      const existingType: AccountingInvestmentType =
        existing.entryType === 'withdrawal' || existing.amount < 0 ? 'withdrawal' : 'deposit';
      setEditingEntry(existing);
      setEntryType(existingType);
      setPartnerId(existing.partnerId);
      setAmountInput(String(Math.abs(Number(existing.amount) || 0)));
      setDate(existing.date || getTodayDhakaYmd());
      setNote(existing.note || '');
    } else {
      setEditingEntry(null);
      setEntryType(mode);
      setPartnerId(partners[0]?.id || '');
      setAmountInput('');
      setDate(getTodayDhakaYmd());
      setNote('');
    }
    setFormError('');
    setDrawerOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const selectedPartner = partners.find((p) => p.id === partnerId);
    if (!selectedPartner) {
      setFormError('পার্টনার নির্বাচন করুন');
      return;
    }
    const rawNum = Number(amountInput);
    if (!Number.isFinite(rawNum) || rawNum <= 0) {
      setFormError('সঠিক ধনাত্মক টাকার পরিমাণ লিখুন');
      return;
    }
    if (!date) {
      setFormError('তারিখ নির্বাচন করুন');
      return;
    }

    const signedAmount = entryType === 'withdrawal' ? -Math.abs(rawNum) : Math.abs(rawNum);

    setSaving(true);
    setFormError('');
    try {
      const nowISO = new Date().toISOString();
      const payload: AccountingInvestment = {
        id: editingEntry?.id || createAccountingId('inv'),
        partnerId: selectedPartner.id,
        partnerName: selectedPartner.name,
        entryType,
        amount: signedAmount,
        date,
        note: note.trim() || undefined,
        createdBy: editingEntry?.createdBy || staffName,
        createdByEmail: editingEntry?.createdByEmail || staffEmail,
        createdAt: editingEntry?.createdAt || nowISO,
        updatedAt: nowISO,
        updatedBy: staffName,
      };
      await onSaveInvestment(payload, Boolean(editingEntry));
      setDrawerOpen(false);
    } catch {
      setFormError('সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await onDeleteInvestment(deleteTarget);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="text-xs font-bold text-slate-500">নিট মোট ইনভেস্টমেন্ট</div>
          <div className="text-xl sm:text-2xl font-extrabold text-[#0F766E] tabular-nums mt-1">
            {formatTakaBn(totalNetInvestment)}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="text-xs font-bold text-slate-500">মোট জমা মূলধন</div>
          <div className="text-xl sm:text-2xl font-extrabold text-sky-700 tabular-nums mt-1">
            {formatTakaBn(totalDeposits)}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="text-xs font-bold text-slate-500">মূলধন উত্তোলন / ফেরত</div>
          <div className="text-xl sm:text-2xl font-extrabold text-amber-700 tabular-nums mt-1">
            {formatTakaBn(totalWithdrawals)}
          </div>
        </div>
      </div>

      {/* Chart + Per-Partner Totals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-8 h-8 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
              <PieChart className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-extrabold text-slate-900">
              পার্টনারভিত্তিক ইনভেস্টমেন্ট অংশ (%)
            </h3>
          </div>
          <AccountingDonutChart
            slices={donutSlices}
            centerLabel="মোট মূলধন"
            centerValue={formatTakaBn(totalNetInvestment)}
            emptyText="কোনো ইনভেস্টমেন্ট যুক্ত হয়নি"
          />
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center">
                <PiggyBank className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-extrabold text-slate-900">পার্টনারভিত্তিক সারসংক্ষেপ</h3>
            </div>
          </div>

          {partnerRows.length === 0 ? (
            <div className="py-10 text-center text-xs font-semibold text-slate-400">
              আগে পার্টনার্স ট্যাবে পার্টনার যোগ করুন
            </div>
          ) : (
            <div className="space-y-2.5">
              {partnerRows.map((row) => {
                const pctOfTotal =
                  totalPositivePartnerCapital > 0
                    ? (Math.max(0, row.netInvested) / totalPositivePartnerCapital) * 100
                    : 0;
                return (
                  <div
                    key={row.partner.id}
                    className="rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 truncate">
                        {row.partner.name}
                      </div>
                      <div className="text-[11px] font-medium text-slate-500 mt-0.5 tabular-nums">
                        জমা {formatTakaBn(row.totalDeposits)}
                        {row.totalWithdrawals > 0 && (
                          <> · উত্তোলন {formatTakaBn(row.totalWithdrawals)}</>
                        )}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-sm font-extrabold text-slate-900">
                        {formatTakaBn(row.netInvested)}
                      </div>
                      <div className="text-[11px] font-bold text-sky-700">
                        {formatPercentBn(pctOfTotal)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Investment Ledger */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              ইনভেস্টমেন্ট ও উত্তোলন তালিকা ({toBanglaNum(filteredInvestments.length)})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={partners.length === 0}
              onClick={() => openDrawer('withdrawal')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold transition-colors disabled:opacity-45 cursor-pointer"
            >
              <ArrowDownCircle className="w-4 h-4" />
              মূলধন উত্তোলন / ফেরত
            </button>
            <button
              type="button"
              disabled={partners.length === 0}
              onClick={() => openDrawer('deposit')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-teal-800 text-white text-xs font-bold transition-colors disabled:opacity-45 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              ইনভেস্টমেন্ট যোগ
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50/60 border-b border-slate-100 flex flex-wrap items-center gap-2.5">
          <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <select
            value={filterPartnerId}
            onChange={(e) => setFilterPartnerId(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:border-[#0F766E]"
          >
            <option value="all">সব পার্টনার</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as 'all' | AccountingInvestmentType)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:border-[#0F766E]"
          >
            <option value="all">সব ধরন</option>
            <option value="deposit">ইনভেস্টমেন্ট</option>
            <option value="withdrawal">মূলধন উত্তোলন / ফেরত</option>
          </select>
        </div>

        {filteredInvestments.length === 0 ? (
          <div className="p-10 text-center text-xs font-semibold text-slate-400">
            কোনো ইনভেস্টমেন্ট এন্ট্রি পাওয়া যায়নি
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-100 text-[11px] font-bold text-slate-500">
                    <th className="py-3 px-4">তারিখ</th>
                    <th className="py-3 px-3">পার্টনার</th>
                    <th className="py-3 px-3">ধরন</th>
                    <th className="py-3 px-3">নোট</th>
                    <th className="py-3 px-3">রেকর্ড করেছেন</th>
                    <th className="py-3 px-3 text-right">পরিমাণ</th>
                    <th className="py-3 px-4 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredInvestments.map((inv) => {
                    const isWithdrawal = inv.entryType === 'withdrawal' || inv.amount < 0;
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4 font-semibold text-slate-600 whitespace-nowrap">
                          {formatBanglaDate(inv.date)}
                        </td>
                        <td className="py-3.5 px-3 font-extrabold text-slate-900">
                          {inv.partnerName}
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                              isWithdrawal
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-teal-50 text-teal-800 border border-teal-200'
                            }`}
                          >
                            {isWithdrawal ? 'মূলধন উত্তোলন' : 'ইনভেস্টমেন্ট'}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-slate-600 max-w-xs truncate">
                          {inv.note || '—'}
                        </td>
                        <td className="py-3.5 px-3 text-slate-500 font-medium">{inv.createdBy}</td>
                        <td
                          className={`py-3.5 px-3 text-right font-extrabold tabular-nums whitespace-nowrap ${
                            isWithdrawal ? 'text-amber-700' : 'text-teal-700'
                          }`}
                        >
                          {formatTakaBn(inv.amount, true)}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openDrawer(inv.entryType, inv)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-[#0F766E] hover:bg-teal-50 cursor-pointer"
                              title="সম্পাদনা"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(inv)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="মুছুন"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredInvestments.map((inv) => {
                const isWithdrawal = inv.entryType === 'withdrawal' || inv.amount < 0;
                return (
                  <div key={inv.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-extrabold text-sm text-slate-900 truncate">
                          {inv.partnerName}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              isWithdrawal
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-teal-50 text-teal-800 border border-teal-200'
                            }`}
                          >
                            {isWithdrawal ? 'মূলধন উত্তোলন' : 'ইনভেস্টমেন্ট'}
                          </span>
                          <span className="text-[11px] font-medium text-slate-500">
                            {formatBanglaDate(inv.date)}
                          </span>
                        </div>
                      </div>
                      <div
                        className={`text-sm font-extrabold tabular-nums shrink-0 ${
                          isWithdrawal ? 'text-amber-700' : 'text-teal-700'
                        }`}
                      >
                        {formatTakaBn(inv.amount, true)}
                      </div>
                    </div>

                    {inv.note && <p className="text-xs text-slate-600">{inv.note}</p>}

                    <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
                      <span>রেকর্ড: {inv.createdBy}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openDrawer(inv.entryType, inv)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                          aria-label="সম্পাদনা"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(inv)}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                          aria-label="মুছুন"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Add/Edit Investment or Withdrawal Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
          <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {editingEntry
                  ? entryType === 'withdrawal'
                    ? 'মূলধন উত্তোলন সম্পাদনা'
                    : 'ইনভেস্টমেন্ট সম্পাদনা'
                  : entryType === 'withdrawal'
                  ? 'মূলধন উত্তোলন / ফেরত'
                  : 'নতুন ইনভেস্টমেন্ট যোগ'}
              </h3>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
                  {formError}
                </div>
              )}

              {/* Entry type toggle */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100">
                <button
                  type="button"
                  onClick={() => setEntryType('deposit')}
                  className={`py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    entryType === 'deposit'
                      ? 'bg-[#0F766E] text-white shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  ইনভেস্টমেন্ট (+)
                </button>
                <button
                  type="button"
                  onClick={() => setEntryType('withdrawal')}
                  className={`py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    entryType === 'withdrawal'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  মূলধন উত্তোলন (−)
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  পার্টনার নির্বাচন *
                </label>
                <select
                  value={partnerId}
                  onChange={(e) => setPartnerId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                  required
                >
                  <option value="">নির্বাচন করুন...</option>
                  {partners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.status === 'inactive' ? '(নিষ্ক্রিয়)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    পরিমাণ (৳) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="যেমন: 50000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    তারিখ *
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  নোট {entryType === 'withdrawal' ? '(উত্তোলনের কারণ)' : '(ঐচ্ছিক)'}
                </label>
                <textarea
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={
                    entryType === 'withdrawal'
                      ? 'যেমন: ব্যাংক ট্রান্সফারে আংশিক মূলধন ফেরত'
                      : 'যেমন: ব্যাংক ট্রান্সফার / নগদ জমা'
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E] resize-none"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-white text-xs font-bold disabled:opacity-50 cursor-pointer ${
                    entryType === 'withdrawal'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-[#0F766E] hover:bg-teal-800'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  {saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[1px]">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-extrabold text-slate-900">
                  এই এন্ট্রি মুছে ফেলতে চান?
                </h4>
                <p className="text-xs text-slate-600 mt-1">
                  <strong>{deleteTarget.partnerName}</strong> —{' '}
                  {formatTakaBn(deleteTarget.amount, true)} ({formatBanglaDate(deleteTarget.date)})
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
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
