import React, { useState, useMemo } from 'react';
import {
  Search,
  Eye,
  Edit3,
  Printer,
  Archive,
  RotateCcw,
  Wallet,
  Phone,
  Mail,
  MapPin,
  Filter,
  Users,
  X,
  Plus,
  Moon,
  Crown,
  CheckCircle2,
  AlertCircle,
  Calendar,
} from 'lucide-react';
import { Dealer } from '../../../types/dealer';
import {
  UnifiedDealersComputation,
  formatBanglaCurrency,
  formatBanglaCount,
  toBanglaDigits,
  formatCategoryBangla,
} from './dealerAnalyticsEngine';

interface DealerDirectoryViewProps {
  computation: UnifiedDealersComputation;
  catalogCategories?: string[];
  onSelectDealer: (dealer: Dealer) => void;
  onEditDealer: (dealer: Dealer) => void;
  onQuickPayDealer: (dealer: Dealer) => void;
  onArchiveDealer: (id: string, isCurrentlyArchived: boolean) => void;
  onAddDealer: () => void;
  onPrintStatement: (dealer: Dealer) => void;
  highlightedDealerId?: string | null;
}

export const DealerDirectoryView: React.FC<DealerDirectoryViewProps> = ({
  computation,
  catalogCategories = [],
  onSelectDealer,
  onEditDealer,
  onQuickPayDealer,
  onArchiveDealer,
  onAddDealer,
  onPrintStatement,
  highlightedDealerId,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all_main' | 'active' | 'inactive' | 'due_only' | 'archived'>('all_main');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [areaFilter, setAreaFilter] = useState<string>('all');

  const isArchiveMode = statusFilter === 'archived';
  const sourceRows = isArchiveMode
    ? computation.archivedDealerRows
    : computation.nonArchivedDealerRows;

  const inactiveCount = useMemo(
    () =>
      computation.nonArchivedDealerRows.filter(
        (r) => r.dealer.status === 'inactive'
      ).length,
    [computation.nonArchivedDealerRows]
  );

  const filteredRows = useMemo(() => {
    return sourceRows.filter((row) => {
      const d = row.dealer;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        d.shopName.toLowerCase().includes(q) ||
        d.name.toLowerCase().includes(q) ||
        d.id.toLowerCase().includes(q) ||
        d.primaryPhone.includes(q) ||
        (d.alternativePhone && d.alternativePhone.includes(q)) ||
        (d.email && d.email.toLowerCase().includes(q));

      let matchesStatus = true;
      if (!isArchiveMode) {
        if (statusFilter === 'active') matchesStatus = d.status === 'active';
        else if (statusFilter === 'inactive') matchesStatus = d.status === 'inactive';
        else if (statusFilter === 'due_only') matchesStatus = row.netDue > 0;
      }

      const matchesCategory =
        categoryFilter === 'all' || (d.category || '') === categoryFilter;

      const matchesArea =
        areaFilter === 'all' ||
        (d.area || '').trim() === areaFilter ||
        (d.district || '').trim() === areaFilter;

      return matchesSearch && matchesStatus && matchesCategory && matchesArea;
    });
  }, [sourceRows, searchQuery, statusFilter, isArchiveMode, categoryFilter, areaFilter]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    (statusFilter !== 'all_main' && statusFilter !== 'archived') ||
    categoryFilter !== 'all' ||
    areaFilter !== 'all';

  const clearAllFilters = () => {
    setSearchQuery('');
    if (statusFilter !== 'archived') {
      setStatusFilter('all_main');
    }
    setCategoryFilter('all');
    setAreaFilter('all');
  };

  // Describe active filter for the Section 11 empty state
  const activeFilterSummary = useMemo(() => {
    const parts: string[] = [];
    if (searchQuery.trim()) parts.push(`খোঁজ "${searchQuery.trim()}"`);
    if (statusFilter === 'active') parts.push('স্ট্যাটাস: সক্রিয়');
    if (statusFilter === 'inactive') parts.push('স্ট্যাটাস: নিষ্ক্রিয়');
    if (statusFilter === 'due_only') parts.push('শুধু বকেয়া আছে');
    if (categoryFilter !== 'all') parts.push(`ক্যাটাগরি: ${formatCategoryBangla(categoryFilter)}`);
    if (areaFilter !== 'all') parts.push(`এলাকা: ${areaFilter}`);
    return parts.join(', ');
  }, [searchQuery, statusFilter, categoryFilter, areaFilter]);

  return (
    <div className="space-y-4">
      {/* Summary Strip — Section 1(b) & Section 3: SAME computation as সারাংশ KPIs */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="flex items-center justify-between p-3 rounded-xl bg-[#FFF9EC] border border-[#0F766E]/15">
            <span className="text-xs font-bold text-slate-600">মোট ক্রয়</span>
            <span className="text-base sm:text-lg font-black text-slate-900">
              {formatBanglaCurrency(computation.totalPurchases)}
            </span>
          </div>
          <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/70">
            <span className="text-xs font-bold text-emerald-800">মোট পেমেন্ট</span>
            <span className="text-base sm:text-lg font-black text-emerald-800">
              {formatBanglaCurrency(computation.totalPaid)}
            </span>
          </div>
          <div
            className={`flex items-center justify-between p-3 rounded-xl border ${
              computation.totalDue > 0
                ? 'bg-amber-50/70 border-amber-200'
                : 'bg-slate-50 border-slate-200/80'
            }`}
          >
            <span
              className={`text-xs font-bold ${
                computation.totalDue > 0 ? 'text-amber-900' : 'text-slate-600'
              }`}
            >
              মোট বকেয়া
            </span>
            <span
              className={`text-base sm:text-lg font-black ${
                computation.totalDue > 0 ? 'text-amber-800' : 'text-slate-700'
              }`}
            >
              {formatBanglaCurrency(computation.totalDue)}
            </span>
          </div>
        </div>
      </div>

      {/* Directory Search & Filter Bar — Section 5 */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Search by name / phone / DLR- ID */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="নাম, দোকান, ফোন নম্বর বা DLR- আইডি দিয়ে খুঁজুন..."
              className="w-full min-h-[44px] pl-10 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E] transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 rounded-lg"
                aria-label="খোঁজ মুছুন"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Filter Dropdowns */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {/* Status Filter */}
            <div className="relative">
              <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as 'all_main' | 'active' | 'inactive' | 'due_only' | 'archived'
                  )
                }
                aria-label="স্ট্যাটাস ফিল্টার"
                className="w-full min-h-[44px] pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:bg-white focus:outline-none focus:border-[#0F766E] cursor-pointer"
              >
                <option value="all_main">
                  সব ডিলার ({toBanglaDigits(computation.nonArchivedDealerRows.length)})
                </option>
                <option value="active">
                  সক্রিয় ({toBanglaDigits(computation.activeDealersCount)})
                </option>
                <option value="inactive">
                  নিষ্ক্রিয় ({toBanglaDigits(inactiveCount)})
                </option>
                <option value="due_only">
                  বকেয়া আছে ({toBanglaDigits(computation.dealersWithDueRows.length)})
                </option>
                <option value="archived">
                  আর্কাইভ ({toBanglaDigits(computation.archivedDealersCount)})
                </option>
              </select>
            </div>

            {/* Category Filter (derived from real stored records) */}
            <div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="ক্যাটাগরি ফিল্টার"
                className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:bg-white focus:outline-none focus:border-[#0F766E] cursor-pointer"
              >
                <option value="all">সব ক্যাটাগরি</option>
                {computation.presentCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {formatCategoryBangla(cat)}
                  </option>
                ))}
              </select>
            </div>

            {/* Area Filter (derived from real stored records) */}
            <div>
              <select
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value)}
                aria-label="এলাকা ফিল্টার"
                className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:bg-white focus:outline-none focus:border-[#0F766E] cursor-pointer"
              >
                <option value="all">সব এলাকা</option>
                {computation.presentAreas.map((area) => (
                  <option key={area} value={area}>
                    {area}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Status quick-pills + Archive toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setStatusFilter('all_main')}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                statusFilter === 'all_main'
                  ? 'bg-[#0F766E] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
              }`}
            >
              মূল তালিকা ({formatBanglaCount(computation.nonArchivedDealerRows.length)})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('due_only')}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                statusFilter === 'due_only'
                  ? 'bg-[#0F766E] text-white'
                  : 'bg-amber-50 text-amber-800 border border-amber-200/80 hover:bg-amber-100/70'
              }`}
            >
              বকেয়া আছে ({formatBanglaCount(computation.dealersWithDueRows.length)})
            </button>
            <button
              type="button"
              onClick={() =>
                setStatusFilter(statusFilter === 'archived' ? 'all_main' : 'archived')
              }
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                statusFilter === 'archived'
                  ? 'bg-rose-700 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <Archive className="w-3.5 h-3.5" />
              <span>আর্কাইভ ({formatBanglaCount(computation.archivedDealersCount)})</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold hover:bg-rose-100 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>ফিল্টার মুছুন</span>
              </button>
            )}
            <span className="text-xs font-bold text-slate-500">
              দেখানো হচ্ছে: {formatBanglaCount(filteredRows.length)}
            </span>
          </div>
        </div>
      </div>

      {/* Empty states — Section 11 */}
      {sourceRows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center mx-auto mb-3">
            {isArchiveMode ? <Archive className="w-6 h-6" /> : <Users className="w-6 h-6" />}
          </div>
          <p className="text-sm font-bold text-slate-700 mb-3">
            {isArchiveMode
              ? 'আর্কাইভে কোনো ডিলার নেই'
              : 'এখনো কোনো ডিলার তালিকাভুক্ত নেই'}
          </p>
          {isArchiveMode ? (
            <button
              type="button"
              onClick={() => setStatusFilter('all_main')}
              className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#FFF9EC] text-[#0F766E] border border-[#0F766E]/30 text-xs font-bold hover:bg-[#0F766E]/10 transition-colors"
            >
              <span>মূল তালিকায় ফিরুন</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onAddDealer}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-dashed border-[#0F766E]/45 bg-[#0F766E]/5 text-[#0F766E] text-xs font-semibold hover:bg-[#0F766E]/10 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>নতুন ডিলার যোগ করুন</span>
            </button>
          )}
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-3">
            <Search className="w-6 h-6" />
          </div>
          <p className="text-sm font-bold text-slate-800 mb-1">
            নির্বাচিত ফিল্টারে কোনো ডিলার পাওয়া যায়নি
          </p>
          {activeFilterSummary && (
            <p className="text-xs font-semibold text-slate-500 mb-4">
              সক্রিয় ফিল্টার: {activeFilterSummary}
            </p>
          )}
          <button
            type="button"
            onClick={clearAllFilters}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0F766E] text-white text-xs font-bold hover:bg-[#0D655E] transition-colors"
          >
            <X className="w-4 h-4" />
            <span>ফিল্টার মুছুন</span>
          </button>
        </div>
      ) : (
        <>
          {/* Desktop Table View */}
          <div className="hidden xl:block bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-bold text-slate-600">
                    <th className="py-3.5 px-4">ডিলার ও যোগাযোগ</th>
                    <th className="py-3.5 px-3">ক্যাটাগরি</th>
                    <th className="py-3.5 px-3">ধরন ও মেয়াদ</th>
                    <th className="py-3.5 px-3 text-right">মোট ক্রয়</th>
                    <th className="py-3.5 px-3 text-right">মোট পেমেন্ট</th>
                    <th className="py-3.5 px-3 text-right">বকেয়া ও ক্রেডিট সীমা</th>
                    <th className="py-3.5 px-3">তারিখ ও অবস্থা</th>
                    <th className="py-3.5 px-4 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredRows.map((row) => {
                    const d = row.dealer;
                    const isHighlighted = highlightedDealerId === d.id;
                    const isCurrentlyArchived = d.status === 'archived';
                    const hasCreditLimit = Boolean(d.creditLimit && d.creditLimit > 0);
                    const creditUtilization = row.balance.creditUtilizationPercent;

                    return (
                      <tr
                        key={d.id}
                        className={`transition-colors ${
                          isHighlighted
                            ? 'bg-[#0F766E]/10 ring-2 ring-inset ring-[#0F766E]'
                            : 'hover:bg-[#FFF9EC]/60'
                        }`}
                      >
                        {/* Dealer Identity & Contact */}
                        <td className="py-3.5 px-4 align-top">
                          <div className="flex items-start gap-3">
                            <button
                              type="button"
                              onClick={() => onSelectDealer(d)}
                              className={`w-10 h-10 rounded-xl ${row.avatarTone.bg} ${row.avatarTone.text} border ${row.avatarTone.border} flex items-center justify-center font-black text-sm shrink-0`}
                            >
                              {row.initials}
                            </button>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => onSelectDealer(d)}
                                  className="font-bold text-slate-900 hover:text-[#0F766E] transition-colors text-left truncate max-w-[200px]"
                                >
                                  {d.shopName}
                                </button>
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-mono font-bold">
                                  {d.id}
                                </span>
                                {d.category === 'VIP' && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#F2A007]/15 text-[#B47400] border border-[#F2A007]/30 text-[10px] font-bold">
                                    <Crown className="w-2.5 h-2.5" />
                                    VIP
                                  </span>
                                )}
                              </div>
                              <p className="text-xs font-semibold text-slate-600 mt-0.5">
                                {d.name}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[11px] text-slate-500">
                                <span className="inline-flex items-center gap-1 font-medium">
                                  <Phone className="w-3 h-3 text-[#0F766E]" />
                                  {d.primaryPhone}
                                </span>
                                {row.areaLabel && row.areaLabel !== '—' && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="w-3 h-3 text-slate-400" />
                                    {row.areaLabel}
                                  </span>
                                )}
                                {d.email && (
                                  <span className="inline-flex items-center gap-1 text-slate-500">
                                    <Mail className="w-3 h-3 text-slate-400" />
                                    {d.email}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Category column — Section 5: Separate from Dealer Type */}
                        <td className="py-3.5 px-3 align-top">
                          <div className="space-y-1">
                            {d.category ? (
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border ${
                                  d.category === 'VIP'
                                    ? 'bg-[#F2A007]/15 text-[#9A6300] border-[#F2A007]/35'
                                    : 'bg-[#FFF9EC] text-slate-800 border-slate-200'
                                }`}
                              >
                                {formatCategoryBangla(d.category)}
                              </span>
                            ) : (
                              <span className="text-xs font-bold text-slate-400">—</span>
                            )}
                            {d.catalogCategory && (() => {
                              const hasMismatch =
                                catalogCategories.length > 0 &&
                                !catalogCategories.some(
                                  (c) =>
                                    c.trim().toLowerCase() ===
                                    d.catalogCategory!.trim().toLowerCase()
                                );
                              return (
                                <div className="flex flex-wrap items-center gap-1">
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold border ${
                                      hasMismatch
                                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                                        : 'bg-teal-50 text-[#0F766E] border-teal-200'
                                    }`}
                                  >
                                    {d.catalogCategory}
                                  </span>
                                  {hasMismatch && (
                                    <button
                                      type="button"
                                      onClick={() => onEditDealer(d)}
                                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold hover:bg-amber-200 cursor-pointer"
                                    >
                                      ক্যাটাগরি মিল নেই
                                    </button>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        </td>

                        {/* Dealer Type & Credit Terms column — Section 5: Visually distinct from Category */}
                        <td className="py-3.5 px-3 align-top">
                          <div className="space-y-1">
                            <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold">
                              {row.businessTypeLabel}
                            </span>
                            <div className="text-xs font-bold text-[#0F766E]">
                              {row.creditTermsLabel}
                            </div>
                          </div>
                        </td>

                        {/* Total Purchases */}
                        <td className="py-3.5 px-3 align-top text-right font-bold text-slate-900">
                          {formatBanglaCurrency(row.totalPurchases)}
                        </td>

                        {/* Total Paid */}
                        <td className="py-3.5 px-3 align-top text-right font-bold text-emerald-700">
                          {formatBanglaCurrency(row.totalPaid)}
                        </td>

                        {/* Current Due & Credit Limit usage bar */}
                        <td className="py-3.5 px-3 align-top text-right">
                          {row.netDue > 0 ? (
                            <div>
                              <span className="text-sm font-black text-amber-800">
                                {formatBanglaCurrency(row.netDue)}
                              </span>
                              {row.dueAgeDays !== null && (
                                <p className="text-[11px] font-bold text-amber-700 mt-0.5">
                                  বকেয়া {formatBanglaCurrency(row.netDue)} ·{' '}
                                  {toBanglaDigits(row.dueAgeDays)} দিন ধরে
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-sm font-bold text-slate-500">
                              {formatBanglaCurrency(0)}
                            </span>
                          )}

                          {/* Credit Limit bar — Section 5: ONLY when creditLimit > 0 */}
                          {hasCreditLimit && d.creditLimit && d.creditLimit > 0 && (
                            <div className="mt-2 w-36 ml-auto">
                              <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 mb-0.5">
                                <span>সীমা: {formatBanglaCurrency(d.creditLimit)}</span>
                                <span
                                  className={
                                    creditUtilization >= 80
                                      ? 'text-amber-700'
                                      : 'text-slate-600'
                                  }
                                >
                                  {toBanglaDigits(creditUtilization)}%
                                </span>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    creditUtilization >= 80
                                      ? 'bg-[#F2A007]'
                                      : 'bg-[#0F766E]'
                                  }`}
                                  style={{
                                    width: `${Math.min(100, creditUtilization)}%`,
                                  }}
                                />
                              </div>
                            </div>
                          )}
                        </td>

                        {/* Dates & Status */}
                        <td className="py-3.5 px-3 align-top">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1">
                              {/* Active / Inactive */}
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  d.status === 'active'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-slate-100 text-slate-600 border-slate-200'
                                }`}
                              >
                                {d.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                              </span>

                              {/* Due status */}
                              {row.netDue > 0 ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                  <AlertCircle className="w-2.5 h-2.5" />
                                  বকেয়া আছে
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  <CheckCircle2 className="w-2.5 h-2.5" />
                                  পরিশোধিত
                                </span>
                              )}

                              {/* Dormant 60+ days hint — Section 5 */}
                              {row.isDormant && (
                                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                  <Moon className="w-2.5 h-2.5" />
                                  ঘুমন্ত
                                </span>
                              )}
                            </div>

                            <div className="text-[11px] text-slate-500 space-y-0.5 pt-0.5">
                              <div className="flex items-center gap-1">
                                <Calendar className="w-3 h-3 text-slate-400" />
                                <span>যুক্ত: {row.createdDateLabel}</span>
                              </div>
                              <div>
                                <span>শেষ লেনদেন: {row.lastActivityDateLabel}</span>
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Row Actions — Section 2: Tinted icon chips WITH visible text label */}
                        <td className="py-3.5 px-4 align-top text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap max-w-[260px] ml-auto">
                            <button
                              type="button"
                              onClick={() => onSelectDealer(d)}
                              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E]/10 text-[#0F766E] hover:bg-[#0F766E]/20 text-xs font-bold transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>দেখুন</span>
                            </button>

                            {!isArchiveMode && (
                              <button
                                type="button"
                                onClick={() => onQuickPayDealer(d)}
                                className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200/80 hover:bg-emerald-100 text-xs font-bold transition-colors"
                              >
                                <Wallet className="w-3.5 h-3.5" />
                                <span>পেমেন্ট দিন</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => onEditDealer(d)}
                              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200/80 hover:bg-amber-100 text-xs font-bold transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>এডিট</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => onPrintStatement(d)}
                              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs font-bold transition-colors"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>প্রিন্ট</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => onArchiveDealer(d.id, isCurrentlyArchived)}
                              className={`min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                                isCurrentlyArchived
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-rose-50 text-rose-700 border border-rose-200/70 hover:bg-rose-100'
                              }`}
                            >
                              {isCurrentlyArchived ? (
                                <>
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>পুনরুদ্ধার</span>
                                </>
                              ) : (
                                <>
                                  <Archive className="w-3.5 h-3.5" />
                                  <span>আর্কাইভ</span>
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile & Tablet Card View (<= 1279px) — Section 2: 44px tap targets */}
          <div className="xl:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredRows.map((row) => {
              const d = row.dealer;
              const isHighlighted = highlightedDealerId === d.id;
              const isCurrentlyArchived = d.status === 'archived';
              const hasCreditLimit = Boolean(d.creditLimit && d.creditLimit > 0);
              const creditUtilization = row.balance.creditUtilizationPercent;

              return (
                <div
                  key={d.id}
                  className={`bg-white rounded-2xl border p-4 shadow-sm space-y-3 transition-all ${
                    isHighlighted
                      ? 'border-[#0F766E] ring-2 ring-[#0F766E]/30 bg-[#0F766E]/5'
                      : 'border-slate-200/80'
                  }`}
                >
                  {/* Top identity row */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => onSelectDealer(d)}
                        className={`w-11 h-11 rounded-xl ${row.avatarTone.bg} ${row.avatarTone.text} border ${row.avatarTone.border} flex items-center justify-center font-black text-sm shrink-0`}
                      >
                        {row.initials}
                      </button>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => onSelectDealer(d)}
                            className="font-bold text-slate-900 hover:text-[#0F766E] text-sm text-left truncate"
                          >
                            {d.shopName}
                          </button>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-mono font-bold">
                            {d.id}
                          </span>
                          {d.category === 'VIP' && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#F2A007]/15 text-[#9A6300] border border-[#F2A007]/30 text-[10px] font-bold">
                              <Crown className="w-2.5 h-2.5" />
                              VIP
                            </span>
                          )}
                          {d.catalogCategory && (() => {
                            const hasMismatch =
                              catalogCategories.length > 0 &&
                              !catalogCategories.some(
                                (c) =>
                                  c.trim().toLowerCase() ===
                                  d.catalogCategory!.trim().toLowerCase()
                              );
                            return (
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                  hasMismatch
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-teal-50 text-[#0F766E] border-teal-200'
                                }`}
                              >
                                {hasMismatch ? `${d.catalogCategory} · মিল নেই` : d.catalogCategory}
                              </span>
                            );
                          })()}
                        </div>
                        <p className="text-xs font-semibold text-slate-600 mt-0.5">
                          {d.name}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1 font-medium">
                            <Phone className="w-3 h-3 text-[#0F766E]" />
                            {d.primaryPhone}
                          </span>
                          {row.areaLabel && row.areaLabel !== '—' && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              {row.areaLabel}
                            </span>
                          )}
                          {d.email && (
                            <span className="inline-flex items-center gap-1">
                              <Mail className="w-3 h-3 text-slate-400" />
                              {d.email}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Status badges */}
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          d.status === 'active'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {d.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                      </span>
                      {row.isDormant && (
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                          <Moon className="w-2.5 h-2.5" />
                          ঘুমন্ত
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Separate Category & Dealer Type/Terms strip */}
                  <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-[#FFF9EC] border border-slate-200/60 text-xs">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 block">ক্যাটাগরি</span>
                      <span className="font-bold text-slate-800">
                        {d.category ? formatCategoryBangla(d.category) : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 block">ধরন ও মেয়াদ</span>
                      <span className="font-bold text-[#0F766E]">
                        {row.businessTypeLabel} · {row.creditTermsLabel}
                      </span>
                    </div>
                  </div>

                  {/* Financial summary grid */}
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                      <span className="text-[10px] font-bold text-slate-500 block">মোট ক্রয়</span>
                      <span className="text-xs font-black text-slate-900">
                        {formatBanglaCurrency(row.totalPurchases)}
                      </span>
                    </div>
                    <div className="p-2 rounded-xl bg-emerald-50/60 border border-emerald-100">
                      <span className="text-[10px] font-bold text-emerald-700 block">পেমেন্ট</span>
                      <span className="text-xs font-black text-emerald-800">
                        {formatBanglaCurrency(row.totalPaid)}
                      </span>
                    </div>
                    <div
                      className={`p-2 rounded-xl border ${
                        row.netDue > 0
                          ? 'bg-amber-50 border-amber-200'
                          : 'bg-emerald-50/40 border-emerald-200/60'
                      }`}
                    >
                      <span
                        className={`text-[10px] font-bold block ${
                          row.netDue > 0 ? 'text-amber-800' : 'text-emerald-800'
                        }`}
                      >
                        {row.dueStatusLabel}
                      </span>
                      <span
                        className={`text-xs font-black ${
                          row.netDue > 0 ? 'text-amber-900' : 'text-emerald-800'
                        }`}
                      >
                        {formatBanglaCurrency(row.netDue)}
                      </span>
                    </div>
                  </div>

                  {/* Due age + Credit Limit usage bar */}
                  {row.netDue > 0 && row.dueAgeDays !== null && (
                    <div className="px-3 py-1.5 rounded-lg bg-amber-50/80 border border-amber-200/70 text-xs font-bold text-amber-800">
                      বকেয়া {formatBanglaCurrency(row.netDue)} ·{' '}
                      {toBanglaDigits(row.dueAgeDays)} দিন ধরে
                    </div>
                  )}

                  {hasCreditLimit && d.creditLimit && d.creditLimit > 0 && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
                        <span>ক্রেডিট সীমা: {formatBanglaCurrency(d.creditLimit)}</span>
                        <span
                          className={
                            creditUtilization >= 80
                              ? 'text-amber-700'
                              : 'text-[#0F766E]'
                          }
                        >
                          {toBanglaDigits(creditUtilization)}% ব্যবহৃত
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            creditUtilization >= 80
                              ? 'bg-[#F2A007]'
                              : 'bg-[#0F766E]'
                          }`}
                          style={{
                            width: `${Math.min(100, creditUtilization)}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Dates */}
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 pt-1 border-t border-slate-100">
                    <span>যুক্ত: {row.createdDateLabel}</span>
                    <span>শেষ লেনদেন: {row.lastActivityDateLabel}</span>
                  </div>

                  {/* Mobile Action Chips — min-h-[44px] tap targets with text labels */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => onSelectDealer(d)}
                      className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#0F766E]/10 text-[#0F766E] text-xs font-bold"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>দেখুন</span>
                    </button>

                    {!isArchiveMode && (
                      <button
                        type="button"
                        onClick={() => onQuickPayDealer(d)}
                        className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        <span>পেমেন্ট দিন</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onEditDealer(d)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>এডিট</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onPrintStatement(d)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>প্রিন্ট</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onArchiveDealer(d.id, isCurrentlyArchived)}
                      className={`min-h-[44px] inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-xs font-bold ${
                        isCurrentlyArchived
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
                    >
                      {isCurrentlyArchived ? (
                        <>
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>পুনরুদ্ধার</span>
                        </>
                      ) : (
                        <>
                          <Archive className="w-3.5 h-3.5" />
                          <span>আর্কাইভ</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
