import React, { useEffect, useMemo, useState } from 'react';
import {
  Users,
  UserPlus,
  Edit3,
  Trash2,
  X,
  Check,
  Phone,
  Calendar,
  ChevronRight,
  PiggyBank,
  Receipt,
  Award,
  ArrowLeft,
  AlertTriangle,
  Percent,
} from 'lucide-react';
import type {
  AccountingDistribution,
  AccountingInvestment,
  AccountingPartner,
  AccountingSpend,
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

interface AccountingPartnersSectionProps {
  partnerRows: PartnerSummaryRow[];
  investments: AccountingInvestment[];
  spends: AccountingSpend[];
  distributions: AccountingDistribution[];
  activeRuleName: string;
  selectedPartnerId: string | null;
  onSelectPartner: (partnerId: string | null) => void;
  staffName: string;
  staffEmail?: string;
  onSavePartner: (partner: AccountingPartner, isEdit: boolean) => Promise<void>;
  onDeletePartner: (partner: AccountingPartner) => Promise<void>;
}

const AVATAR_TONES = [
  'bg-teal-100 text-teal-800',
  'bg-indigo-100 text-indigo-800',
  'bg-amber-100 text-amber-800',
  'bg-sky-100 text-sky-800',
  'bg-rose-100 text-rose-800',
  'bg-violet-100 text-violet-800',
];

function getPartnerInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'প';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const AccountingPartnersSection: React.FC<AccountingPartnersSectionProps> = ({
  partnerRows,
  investments,
  spends,
  distributions,
  activeRuleName,
  selectedPartnerId,
  onSelectPartner,
  staffName,
  staffEmail,
  onSavePartner,
  onDeletePartner,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingPartner, setEditingPartner] = useState<AccountingPartner | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [joinedDate, setJoinedDate] = useState(getTodayDhakaYmd());
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<AccountingPartner | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Detail sub-tab
  const [detailTab, setDetailTab] = useState<'investments' | 'spends' | 'distributions'>(
    'investments'
  );

  useEffect(() => {
    setDetailTab('investments');
  }, [selectedPartnerId]);

  const selectedRow = useMemo(
    () => partnerRows.find((r) => r.partner.id === selectedPartnerId) || null,
    [partnerRows, selectedPartnerId]
  );

  const selectedPartnerInvestments = useMemo(() => {
    if (!selectedPartnerId) return [];
    return investments.filter((i) => i.partnerId === selectedPartnerId);
  }, [investments, selectedPartnerId]);

  const selectedPartnerSpends = useMemo(() => {
    if (!selectedPartnerId) return [];
    return spends.filter((s) => s.spenderType === 'partner' && s.partnerId === selectedPartnerId);
  }, [spends, selectedPartnerId]);

  const selectedPartnerDistributions = useMemo(() => {
    if (!selectedPartnerId) return [];
    return distributions
      .map((d) => {
        const alloc = (d.allocations || []).find((a) => a.partnerId === selectedPartnerId);
        if (!alloc) return null;
        return { distribution: d, allocation: alloc };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [distributions, selectedPartnerId]);

  const activeCount = partnerRows.filter((r) => r.partner.status === 'active').length;
  const totalPartnerInvested = partnerRows.reduce((s, r) => s + r.netInvested, 0);
  const totalPartnerDistributed = partnerRows.reduce((s, r) => s + r.totalDistributedReceived, 0);

  const openCreateDrawer = () => {
    setEditingPartner(null);
    setName('');
    setPhone('');
    setPhotoUrl('');
    setJoinedDate(getTodayDhakaYmd());
    setStatus('active');
    setNote('');
    setFormError('');
    setDrawerOpen(true);
  };

  const openEditDrawer = (partner: AccountingPartner) => {
    setEditingPartner(partner);
    setName(partner.name);
    setPhone(partner.phone || '');
    setPhotoUrl(partner.photoUrl || '');
    setJoinedDate(partner.joinedDate || getTodayDhakaYmd());
    setStatus(partner.status);
    setNote(partner.note || '');
    setFormError('');
    setDrawerOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setFormError('পার্টনারের নাম লিখুন');
      return;
    }
    if (!joinedDate) {
      setFormError('যোগদানের তারিখ নির্বাচন করুন');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const nowISO = new Date().toISOString();
      const payload: AccountingPartner = {
        id: editingPartner?.id || createAccountingId('prt'),
        name: cleanName,
        phone: phone.trim(),
        photoUrl: photoUrl.trim() || undefined,
        joinedDate,
        status,
        note: note.trim() || undefined,
        createdBy: editingPartner?.createdBy || staffName,
        createdByEmail: editingPartner?.createdByEmail || staffEmail,
        createdAt: editingPartner?.createdAt || nowISO,
        updatedAt: nowISO,
        updatedBy: staffName,
      };
      await onSavePartner(payload, Boolean(editingPartner));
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
      const deletedId = deleteTarget.id;
      await onDeletePartner(deleteTarget);
      if (selectedPartnerId === deletedId) {
        onSelectPartner(null);
      }
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  // ============================================================================
  // PARTNER DETAIL VIEW (When a partner is clicked)
  // ============================================================================
  if (selectedRow) {
    const p = selectedRow.partner;
    const toneClass = AVATAR_TONES[Math.abs(p.name.length) % AVATAR_TONES.length];

    return (
      <div className="space-y-5">
        {/* Back + Header */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <button
              type="button"
              onClick={() => onSelectPartner(null)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F766E] hover:text-teal-800 px-2.5 py-1.5 rounded-lg bg-teal-50/70 hover:bg-teal-50 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              সব পার্টনার্স
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openEditDrawer(p)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                সম্পাদনা
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(p)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 text-xs font-bold text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                মুছুন
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            {p.photoUrl ? (
              <img
                src={p.photoUrl}
                alt={p.name}
                className="w-16 h-16 rounded-2xl object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div
                className={`w-16 h-16 rounded-2xl flex items-center justify-center text-lg font-extrabold shrink-0 ${toneClass}`}
              >
                {getPartnerInitials(p.name)}
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-extrabold text-slate-900 truncate">{p.name}</h3>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                    p.status === 'active'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                  }`}
                >
                  {p.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-slate-600">
                {p.phone && (
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    {toBanglaNum(p.phone)}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  যোগদান: {formatBanglaDate(p.joinedDate)}
                </span>
              </div>

              {p.note && (
                <p className="text-xs text-slate-600 bg-slate-50 px-3 py-1.5 rounded-lg inline-block">
                  {p.note}
                </p>
              )}
            </div>
          </div>

          {/* Partner KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5 pt-4 border-t border-slate-100">
            <div className="rounded-xl bg-teal-50/70 border border-teal-100 p-3">
              <div className="text-[11px] font-bold text-teal-700">মোট ইনভেস্টমেন্ট</div>
              <div className="text-base sm:text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
                {formatTakaBn(selectedRow.netInvested)}
              </div>
            </div>
            <div className="rounded-xl bg-rose-50/70 border border-rose-100 p-3">
              <div className="text-[11px] font-bold text-rose-700">মোট স্পেন্ড (সব সময়)</div>
              <div className="text-base sm:text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
                {formatTakaBn(selectedRow.totalSpentAllTime)}
              </div>
            </div>
            <div className="rounded-xl bg-indigo-50/70 border border-indigo-100 p-3">
              <div className="text-[11px] font-bold text-indigo-700 truncate">
                শেয়ার ({activeRuleName})
              </div>
              <div className="text-base sm:text-lg font-extrabold text-indigo-900 tabular-nums mt-0.5">
                {formatPercentBn(selectedRow.activeSharePercent)}
              </div>
            </div>
            <div className="rounded-xl bg-amber-50/70 border border-amber-100 p-3">
              <div className="text-[11px] font-bold text-amber-800">গৃহীত লাভ বণ্টন</div>
              <div className="text-base sm:text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
                {formatTakaBn(selectedRow.totalDistributedReceived)}
              </div>
            </div>
          </div>
        </div>

        {/* Sub-tabs for Partner Detail History */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="flex items-center gap-1 p-2 border-b border-slate-100 overflow-x-auto">
            <button
              type="button"
              onClick={() => setDetailTab('investments')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                detailTab === 'investments'
                  ? 'bg-[#0F766E] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <PiggyBank className="w-3.5 h-3.5" />
              ইনভেস্টমেন্ট ({toBanglaNum(selectedPartnerInvestments.length)})
            </button>
            <button
              type="button"
              onClick={() => setDetailTab('spends')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                detailTab === 'spends'
                  ? 'bg-[#0F766E] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              স্পেন্ড ({toBanglaNum(selectedPartnerSpends.length)})
            </button>
            <button
              type="button"
              onClick={() => setDetailTab('distributions')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                detailTab === 'distributions'
                  ? 'bg-[#0F766E] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              লাভ বণ্টন ইতিহাস ({toBanglaNum(selectedPartnerDistributions.length)})
            </button>
          </div>

          <div className="p-4">
            {detailTab === 'investments' && (
              <>
                {selectedPartnerInvestments.length === 0 ? (
                  <div className="py-10 text-center text-xs font-semibold text-slate-400">
                    এই পার্টনারের কোনো ইনভেস্টমেন্ট রেকর্ড নেই
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {selectedPartnerInvestments.map((inv) => {
                      const isWithdrawal = inv.entryType === 'withdrawal' || inv.amount < 0;
                      return (
                        <div
                          key={inv.id}
                          className="py-3 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                                  isWithdrawal
                                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                    : 'bg-teal-50 text-teal-800 border border-teal-200'
                                }`}
                              >
                                {isWithdrawal ? 'মূলধন উত্তোলন' : 'ইনভেস্টমেন্ট'}
                              </span>
                              <span className="text-xs font-semibold text-slate-500">
                                {formatBanglaDate(inv.date)}
                              </span>
                            </div>
                            {inv.note && (
                              <p className="text-xs text-slate-600 mt-1">{inv.note}</p>
                            )}
                          </div>
                          <div
                            className={`text-sm font-extrabold tabular-nums ${
                              isWithdrawal ? 'text-amber-700' : 'text-teal-700'
                            }`}
                          >
                            {formatTakaBn(inv.amount, true)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {detailTab === 'spends' && (
              <>
                {selectedPartnerSpends.length === 0 ? (
                  <div className="py-10 text-center text-xs font-semibold text-slate-400">
                    এই পার্টনারের কোনো স্পেন্ড রেকর্ড নেই
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {selectedPartnerSpends.map((sp) => (
                      <div
                        key={sp.id}
                        className="py-3 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900">{sp.purpose}</div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                            <span className="font-semibold text-slate-700">{sp.category}</span>
                            <span>•</span>
                            <span>{formatBanglaDate(sp.date)}</span>
                          </div>
                          {sp.note && <p className="text-xs text-slate-500 mt-1">{sp.note}</p>}
                        </div>
                        <div className="text-sm font-extrabold text-rose-600 tabular-nums">
                          {formatTakaBn(sp.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {detailTab === 'distributions' && (
              <>
                {selectedPartnerDistributions.length === 0 ? (
                  <div className="py-10 text-center text-xs font-semibold text-slate-400">
                    এই পার্টনারের কোনো লাভ বণ্টন রেকর্ড নেই
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {selectedPartnerDistributions.map(({ distribution, allocation }) => (
                      <div
                        key={distribution.id}
                        className="py-3 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900">
                            {distribution.periodLabel} · {distribution.ruleName}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {formatBanglaDate(distribution.date)} · শেয়ার{' '}
                            {formatPercentBn(allocation.sharePercent)}
                          </div>
                          {distribution.note && (
                            <p className="text-xs text-slate-500 mt-1">{distribution.note}</p>
                          )}
                        </div>
                        <div className="text-sm font-extrabold text-emerald-700 tabular-nums">
                          {formatTakaBn(allocation.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Partner Edit Drawer & Delete Modal still rendered below */}
        {renderDrawer()}
        {renderDeleteModal()}
      </div>
    );
  }

  function renderDrawer() {
    if (!drawerOpen) return null;
    return (
      <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
        <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-base font-extrabold text-slate-900">
              {editingPartner ? 'পার্টনার সম্পাদনা' : 'নতুন পার্টনার যোগ করুন'}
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

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                পার্টনারের নাম *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="যেমন: তানভীর আহমেদ"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ফোন নম্বর
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ছবির লিংক (ঐচ্ছিক)
              </label>
              <input
                type="url"
                value={photoUrl}
                onChange={(e) => setPhotoUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  যোগদানের তারিখ *
                </label>
                <input
                  type="date"
                  value={joinedDate}
                  onChange={(e) => setJoinedDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  অবস্থা
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                >
                  <option value="active">সক্রিয়</option>
                  <option value="inactive">নিষ্ক্রিয়</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                নোট (ঐচ্ছিক)
              </label>
              <textarea
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="দায়িত্ব বা অতিরিক্ত তথ্য..."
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
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-teal-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                {saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  function renderDeleteModal() {
    if (!deleteTarget) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[1px]">
        <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 p-5 shadow-2xl space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-extrabold text-slate-900">
                পার্টনার মুছে ফেলতে চান?
              </h4>
              <p className="text-xs text-slate-600 mt-1">
                <strong>{deleteTarget.name}</strong> তালিকা থেকে মুছে যাবে। আগের ইনভেস্টমেন্ট ও স্পেন্ড
                রেকর্ড নিরাপদ থাকবে।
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
    );
  }

  // ============================================================================
  // PARTNERS LIST VIEW
  // ============================================================================
  return (
    <div className="space-y-5">
      {/* Top Action & KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">সক্রিয় পার্টনার</span>
            <Users className="w-4 h-4 text-[#0F766E]" />
          </div>
          <div className="text-xl font-extrabold text-slate-900 tabular-nums mt-1.5">
            {toBanglaNum(activeCount)} / {toBanglaNum(partnerRows.length)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">মোট ইনভেস্টমেন্ট</span>
            <PiggyBank className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-xl font-extrabold text-slate-900 tabular-nums mt-1.5">
            {formatTakaBn(totalPartnerInvested)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">গৃহীত মোট বণ্টন</span>
            <Award className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-xl font-extrabold text-slate-900 tabular-nums mt-1.5">
            {formatTakaBn(totalPartnerDistributed)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">সক্রিয় নিয়ম</span>
            <Percent className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-sm font-extrabold text-indigo-700 truncate mt-1.5">
            {activeRuleName}
          </div>
        </div>
      </div>

      {/* Header bar + Add Partner button */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              পার্টনার্স তালিকা ({toBanglaNum(partnerRows.length)})
            </h3>
          </div>

          <button
            type="button"
            onClick={openCreateDrawer}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-teal-800 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            নতুন পার্টনার
          </button>
        </div>

        {partnerRows.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-teal-50 text-[#0F766E] flex items-center justify-center mx-auto">
              <Users className="w-6 h-6" />
            </div>
            <div className="text-sm font-bold text-slate-700">এখনো কোনো পার্টনার যোগ করা হয়নি</div>
            <button
              type="button"
              onClick={openCreateDrawer}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              প্রথম পার্টনার যোগ করুন
            </button>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-100 text-[11px] font-bold text-slate-500">
                    <th className="py-3 px-4">পার্টনার</th>
                    <th className="py-3 px-3">অবস্থা</th>
                    <th className="py-3 px-3 text-right">মোট ইনভেস্টমেন্ট</th>
                    <th className="py-3 px-3 text-right">মোট স্পেন্ড</th>
                    <th className="py-3 px-3 text-right">বর্তমান শেয়ার %</th>
                    <th className="py-3 px-3 text-right">সময়কালের লাভ</th>
                    <th className="py-3 px-3 text-right">গৃহীত বণ্টন</th>
                    <th className="py-3 px-4 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {partnerRows.map((row, idx) => {
                    const p = row.partner;
                    const tone = AVATAR_TONES[idx % AVATAR_TONES.length];
                    return (
                      <tr
                        key={p.id}
                        className="hover:bg-slate-50/70 transition-colors group"
                      >
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => onSelectPartner(p.id)}
                            className="flex items-center gap-3 text-left cursor-pointer"
                          >
                            {p.photoUrl ? (
                              <img
                                src={p.photoUrl}
                                alt={p.name}
                                className="w-9 h-9 rounded-xl object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div
                                className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-extrabold shrink-0 ${tone}`}
                              >
                                {getPartnerInitials(p.name)}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-extrabold text-slate-900 group-hover:text-[#0F766E] transition-colors flex items-center gap-1">
                                <span className="truncate">{p.name}</span>
                                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              </div>
                              <div className="text-[11px] font-medium text-slate-500">
                                {p.phone ? toBanglaNum(p.phone) : formatBanglaDate(p.joinedDate)}
                              </div>
                            </div>
                          </button>
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                              p.status === 'active'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {p.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right font-extrabold text-slate-900 tabular-nums">
                          {formatTakaBn(row.netInvested)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-bold text-rose-600 tabular-nums">
                          {formatTakaBn(row.totalSpentAllTime)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-extrabold text-indigo-700 tabular-nums">
                          {formatPercentBn(row.activeSharePercent)}
                        </td>
                        <td
                          className={`py-3.5 px-3 text-right font-extrabold tabular-nums ${
                            row.periodProfitShare >= 0 ? 'text-teal-700' : 'text-rose-600'
                          }`}
                        >
                          {formatTakaBn(row.periodProfitShare)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-bold text-amber-700 tabular-nums">
                          {formatTakaBn(row.totalDistributedReceived)}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditDrawer(p)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-[#0F766E] hover:bg-teal-50 cursor-pointer"
                              title="সম্পাদনা"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(p)}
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
              {partnerRows.map((row, idx) => {
                const p = row.partner;
                const tone = AVATAR_TONES[idx % AVATAR_TONES.length];
                return (
                  <div key={p.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectPartner(p.id)}
                        className="flex items-center gap-3 text-left min-w-0 flex-1 cursor-pointer"
                      >
                        {p.photoUrl ? (
                          <img
                            src={p.photoUrl}
                            alt={p.name}
                            className="w-10 h-10 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center text-xs font-extrabold shrink-0 ${tone}`}
                          >
                            {getPartnerInitials(p.name)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-extrabold text-sm text-slate-900 truncate flex items-center gap-1">
                            {p.name}
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          </div>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                p.status === 'active'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {p.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                            </span>
                            {p.phone && (
                              <span className="text-[11px] text-slate-500">
                                {toBanglaNum(p.phone)}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditDrawer(p)}
                          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                          aria-label="সম্পাদনা"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                          aria-label="মুছুন"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl bg-slate-50 px-3 py-2">
                        <div className="text-[10px] font-semibold text-slate-500">ইনভেস্টমেন্ট</div>
                        <div className="font-extrabold text-slate-900 tabular-nums mt-0.5">
                          {formatTakaBn(row.netInvested)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-50 px-3 py-2">
                        <div className="text-[10px] font-semibold text-slate-500">মোট স্পেন্ড</div>
                        <div className="font-extrabold text-rose-600 tabular-nums mt-0.5">
                          {formatTakaBn(row.totalSpentAllTime)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-indigo-50/60 px-3 py-2">
                        <div className="text-[10px] font-semibold text-indigo-700">শেয়ার %</div>
                        <div className="font-extrabold text-indigo-900 tabular-nums mt-0.5">
                          {formatPercentBn(row.activeSharePercent)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-teal-50/60 px-3 py-2">
                        <div className="text-[10px] font-semibold text-teal-700">
                          লাভ / গৃহীত বণ্টন
                        </div>
                        <div className="font-extrabold text-teal-900 tabular-nums mt-0.5">
                          {formatTakaBn(row.periodProfitShare)} /{' '}
                          {formatTakaBn(row.totalDistributedReceived)}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {renderDrawer()}
      {renderDeleteModal()}
    </div>
  );
};
