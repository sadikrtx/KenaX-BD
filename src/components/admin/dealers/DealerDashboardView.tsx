import React, { useState } from 'react';
import {
  Building2,
  TrendingUp,
  CreditCard,
  Clock,
  Eye,
  Plus,
  Calendar,
  BarChart3,
  PieChart,
  Receipt,
  Wallet,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  UnifiedDealersComputation,
  formatBanglaCurrency,
  formatBanglaCount,
  formatBanglaDate,
  toBanglaDigits,
  UnifiedLedgerType,
} from './dealerAnalyticsEngine';
import { DealerIconActionButton } from './DealerIconActionButton';

interface DealerDashboardViewProps {
  computation: UnifiedDealersComputation;
  onOpenNewTransaction: (dealerId?: string) => void;
  onOpenQuickPayment: (dealerId: string) => void;
  onViewDealerProfile: (dealerId: string) => void;
  onNavigateToLedger: () => void;
}

export function getLedgerTypeChipStyle(type: UnifiedLedgerType): string {
  switch (type) {
    case 'ক্রয়':
      return 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25';
    case 'বিক্রি':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'পেমেন্ট':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'ফেরত':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'সমন্বয়':
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300';
  }
}

export const DealerDashboardView: React.FC<DealerDashboardViewProps> = ({
  computation,
  onOpenNewTransaction,
  onOpenQuickPayment,
  onViewDealerProfile,
  onNavigateToLedger,
}) => {
  const [dealerListFilter, setDealerListFilter] = useState<'all' | 'due_only'>(
    computation.dealersWithDueRows.length > 0 ? 'due_only' : 'all'
  );

  const {
    totalPurchases,
    totalPaid,
    totalDue,
    totalOverdue,
    activeDealersCount,
    hasAnyPurchases,
    thisMonthPurchases,
    thisMonthPayments,
    thisMonthNewDue,
    thisMonthTransactionsCount,
    c1PaidVsDue,
    c2DealerBars,
    c3MonthlyTrend,
    duesAgeing,
    nonArchivedDealerRows,
    dealersWithDueRows,
    unifiedLedger,
  } = computation;

  const displayedDealerRows =
    dealerListFilter === 'due_only'
      ? dealersWithDueRows
      : hasAnyPurchases
      ? [...nonArchivedDealerRows].sort(
          (a, b) => b.totalPurchases - a.totalPurchases
        )
      : nonArchivedDealerRows;

  const recentLedgerEntries = unifiedLedger.slice(0, 6);

  // Donut SVG geometry for C1 when c1PaidVsDue.hasData is true
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const paidFraction =
    c1PaidVsDue.total > 0 ? c1PaidVsDue.paid / c1PaidVsDue.total : 0;
  const normalDueFraction =
    c1PaidVsDue.total > 0 ? c1PaidVsDue.normalDue / c1PaidVsDue.total : 0;
  const overdueFraction =
    c1PaidVsDue.total > 0 ? c1PaidVsDue.overdueDue / c1PaidVsDue.total : 0;

  const paidDash = paidFraction * circumference;
  const normalDueDash = normalDueFraction * circumference;
  const overdueDash = overdueFraction * circumference;

  const maxC2Val = Math.max(
    1,
    ...c2DealerBars.bars.map((b) => Math.max(b.purchased, b.paid))
  );

  const maxC3Val = Math.max(
    1,
    ...c3MonthlyTrend.months.map((m) => Math.max(m.purchased, m.paid))
  );

  return (
    <div className="space-y-5">
      {/* 1. Four Distinct KPI Cards (No duplicate purchase total, no subtitles) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* মোট ক্রয় */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-between">
          <div className="space-y-1.5">
            <span className="text-xs font-bold text-slate-600 block">
              মোট ক্রয়
            </span>
            <div className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
              {formatBanglaCurrency(totalPurchases)}
            </div>
          </div>
          <span className="w-11 h-11 rounded-xl bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" />
          </span>
        </div>

        {/* মোট পরিশোধিত */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-between">
          <div className="space-y-1.5">
            <span className="text-xs font-bold text-slate-600 block">
              মোট পরিশোধিত
            </span>
            <div className="text-xl sm:text-2xl font-extrabold text-[#0F766E] font-mono tabular-nums">
              {formatBanglaCurrency(totalPaid)}
            </div>
          </div>
          <span className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5" />
          </span>
        </div>

        {/* মোট বকেয়া — Overdue styled muted red ONLY when > ৳0; at ৳0 neutral grey */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-600">
                মোট বকেয়া
              </span>
              <span
                className={`text-[11px] font-semibold ${
                  totalOverdue > 0 ? 'text-rose-700' : 'text-slate-400'
                }`}
              >
                · মেয়াদোত্তীর্ণ {formatBanglaCurrency(totalOverdue)}
              </span>
            </div>
            <div
              className={`text-xl sm:text-2xl font-extrabold font-mono tabular-nums ${
                totalOverdue > 0
                  ? 'text-rose-700'
                  : totalDue > 0
                  ? 'text-amber-700'
                  : 'text-slate-900'
              }`}
            >
              {formatBanglaCurrency(totalDue)}
            </div>
          </div>
          <span
            className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${
              totalOverdue > 0
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : totalDue > 0
                ? 'bg-amber-50 text-amber-700 border-amber-200'
                : 'bg-slate-100 text-slate-500 border-slate-200'
            }`}
          >
            <Wallet className="w-5 h-5" />
          </span>
        </div>

        {/* সক্রিয় ডিলার */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-between">
          <div className="space-y-1.5">
            <span className="text-xs font-bold text-slate-600 block">
              সক্রিয় ডিলার
            </span>
            <div className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
              {formatBanglaCount(activeDealersCount, ' জন')}
            </div>
          </div>
          <span className="w-11 h-11 rounded-xl bg-[#F2A007]/15 text-[#92400E] border border-[#F2A007]/30 flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </span>
        </div>
      </div>

      {/* 2. Section 8 — "এই মাস" Strip (Labelled horizontal strip, not three more KPI cards) */}
      <div className="px-4 py-3.5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center shrink-0">
            <Calendar className="w-4 h-4" />
          </span>
          <span className="font-bold text-sm text-slate-900">এই মাস</span>
          <span className="text-xs font-semibold text-slate-600">
            · এই মাসের লেনদেন: {formatBanglaCount(thisMonthTransactionsCount, 'টি')}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 sm:gap-6 text-xs sm:text-sm">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-600 font-medium">মোট ক্রয়:</span>
            <span className="font-bold font-mono text-slate-900 tabular-nums">
              {formatBanglaCurrency(thisMonthPurchases)}
            </span>
          </div>
          <span className="text-slate-300 hidden sm:inline">|</span>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-600 font-medium">মোট পেমেন্ট:</span>
            <span className="font-bold font-mono text-[#0F766E] tabular-nums">
              {formatBanglaCurrency(thisMonthPayments)}
            </span>
          </div>
          <span className="text-slate-300 hidden sm:inline">|</span>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-600 font-medium">নতুন বকেয়া:</span>
            <span
              className={`font-bold font-mono tabular-nums ${
                thisMonthNewDue > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {formatBanglaCurrency(thisMonthNewDue)}
            </span>
          </div>
        </div>
      </div>

      {/* 3. Section 9 — Charts (C1, C2, C3 + Dues Ageing) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* C1: মোট পরিশোধ বনাম বকেয়া (Donut ONLY when পরিশোধ + বকেয়া > ৳0) */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex flex-col justify-between space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center shrink-0">
              <PieChart className="w-4 h-4" />
            </span>
            <h3 className="font-bold text-sm sm:text-base text-slate-900">
              মোট পরিশোধ বনাম বকেয়া
            </h3>
          </div>

          {!c1PaidVsDue.hasData ? (
            <div className="py-10 px-4 rounded-xl bg-slate-50/70 border border-dashed border-slate-200 text-center space-y-3">
              <p className="text-xs sm:text-sm font-semibold text-slate-600">
                এখনও কোনো ডিলার লেনদেন নেই
              </p>
              <button
                type="button"
                onClick={() => onOpenNewTransaction()}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-dashed border-[#0F766E]/45 bg-[#0F766E]/5 hover:bg-[#0F766E]/10 text-[#0F766E] text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
                <span>প্রথম লেনদেন যোগ করুন</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center justify-center gap-6 py-2">
              <div className="relative w-40 h-40 flex items-center justify-center shrink-0">
                <svg className="w-40 h-40 -rotate-90" viewBox="0 0 140 140">
                  <circle
                    cx="70"
                    cy="70"
                    r={radius}
                    fill="none"
                    className="stroke-[#F1F5F9] dark:stroke-[#1E293B]"
                    strokeWidth="16"
                  />
                  {/* পরিশোধিত Deep Teal */}
                  {paidDash > 0 && (
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      className="stroke-[#0F766E] dark:stroke-teal-500"
                      strokeWidth="16"
                      strokeDasharray={`${paidDash} ${circumference}`}
                      strokeDashoffset={0}
                    />
                  )}
                  {/* বকেয়া Marigold */}
                  {normalDueDash > 0 && (
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      className="stroke-[#F2A007] dark:stroke-amber-400"
                      strokeWidth="16"
                      strokeDasharray={`${normalDueDash} ${circumference}`}
                      strokeDashoffset={-paidDash}
                    />
                  )}
                  {/* মেয়াদোত্তীর্ণ Muted Red */}
                  {overdueDash > 0 && (
                    <circle
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      className="stroke-[#DC2626] dark:stroke-rose-400"
                      strokeWidth="16"
                      strokeDasharray={`${overdueDash} ${circumference}`}
                      strokeDashoffset={-(paidDash + normalDueDash)}
                    />
                  )}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
                  <span className="text-[11px] font-semibold text-slate-500">
                    মোট হিসাব
                  </span>
                  <span className="text-sm font-extrabold font-mono text-slate-900 tabular-nums">
                    {formatBanglaCurrency(c1PaidVsDue.total)}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5 text-xs w-full sm:w-auto">
                <div className="flex items-center justify-between sm:justify-start gap-3">
                  <span className="w-3 h-3 rounded-xs bg-[#0F766E] shrink-0" />
                  <span className="text-slate-700 font-semibold">পরিশোধিত:</span>
                  <span className="font-bold font-mono text-slate-900 tabular-nums">
                    {formatBanglaCurrency(c1PaidVsDue.paid)}
                  </span>
                </div>
                <div className="flex items-center justify-between sm:justify-start gap-3">
                  <span className="w-3 h-3 rounded-xs bg-[#F2A007] shrink-0" />
                  <span className="text-slate-700 font-semibold">বকেয়া:</span>
                  <span className="font-bold font-mono text-slate-900 tabular-nums">
                    {formatBanglaCurrency(c1PaidVsDue.normalDue)}
                  </span>
                </div>
                {c1PaidVsDue.overdueDue > 0 && (
                  <div className="flex items-center justify-between sm:justify-start gap-3">
                    <span className="w-3 h-3 rounded-xs bg-rose-600 shrink-0" />
                    <span className="text-rose-700 font-semibold">
                      মেয়াদোত্তীর্ণ বকেয়া:
                    </span>
                    <span className="font-bold font-mono text-rose-700 tabular-nums">
                      {formatBanglaCurrency(c1PaidVsDue.overdueDue)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* C2: ডিলার অনুযায়ী ক্রয় বনাম পেমেন্ট (Grouped Bars) */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-[#F2A007]/15 text-[#92400E] border border-[#F2A007]/30 flex items-center justify-center shrink-0">
                <BarChart3 className="w-4 h-4" />
              </span>
              <h3 className="font-bold text-sm sm:text-base text-slate-900">
                ডিলার অনুযায়ী ক্রয় বনাম পেমেন্ট
              </h3>
            </div>
            {c2DealerBars.hasData && (
              <div className="flex items-center gap-3 text-[11px] font-bold">
                <span className="flex items-center gap-1 text-[#0F766E]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#0F766E]" />
                  ক্রয়
                </span>
                <span className="flex items-center gap-1 text-[#B45309]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#F2A007]" />
                  পেমেন্ট
                </span>
              </div>
            )}
          </div>

          {!c2DealerBars.hasData ? (
            <div className="py-10 px-4 rounded-xl bg-slate-50/70 border border-dashed border-slate-200 text-center space-y-3">
              <p className="text-xs sm:text-sm font-semibold text-slate-600">
                এখনও কোনো ডিলার ক্রয় রেকর্ড করা হয়নি
              </p>
              <button
                type="button"
                onClick={() => onOpenNewTransaction()}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-dashed border-[#0F766E]/45 bg-[#0F766E]/5 text-[#0F766E] hover:bg-[#0F766E]/10 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
                <span>নতুন ক্রয় যোগ করুন</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {c2DealerBars.bars.map((bar) => {
                const pPct = Math.round((bar.purchased / maxC2Val) * 100);
                const paidPct = Math.round((bar.paid / maxC2Val) * 100);
                return (
                  <button
                    key={bar.dealerId}
                    type="button"
                    onClick={() => onViewDealerProfile(bar.dealerId)}
                    className="w-full text-left p-2.5 rounded-xl hover:bg-[#FFF9EC] border border-transparent hover:border-slate-200 transition cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900 truncate">
                        {bar.dealerName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-600 tabular-nums shrink-0">
                        ক্রয় {formatBanglaCurrency(bar.purchased)} · পেমেন্ট{' '}
                        {formatBanglaCurrency(bar.paid)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#0F766E] rounded-full"
                          style={{ width: `${Math.max(pPct, bar.purchased > 0 ? 4 : 0)}%` }}
                        />
                      </div>
                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#F2A007] rounded-full"
                          style={{ width: `${Math.max(paidPct, bar.paid > 0 ? 4 : 0)}%` }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* C3: Monthly Trend (ক্রয় বনাম পেমেন্ট, গত ৬ মাস) & Dues Ageing (বর্তমান / ১–৩০ / ৩১–৬০ / ৬০+ দিন) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* C3 Monthly Trend (2 cols) */}
        <div className="lg:col-span-2 p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" />
              </span>
              <h3 className="font-bold text-sm sm:text-base text-slate-900">
                মাসিক ক্রয় বনাম পেমেন্ট (গত ৬ মাস)
              </h3>
            </div>
            {c3MonthlyTrend.hasData && (
              <div className="flex items-center gap-3 text-[11px] font-bold">
                <span className="flex items-center gap-1 text-[#0F766E]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#0F766E]" />
                  ক্রয়
                </span>
                <span className="flex items-center gap-1 text-[#B45309]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#F2A007]" />
                  পেমেন্ট
                </span>
              </div>
            )}
          </div>

          {!c3MonthlyTrend.hasData ? (
            <div className="py-8 px-4 rounded-xl bg-slate-50/70 border border-dashed border-slate-200 text-center space-y-2.5">
              <p className="text-xs sm:text-sm font-semibold text-slate-600">
                গত ৬ মাসে কোনো ডিলার লেনদেন রেকর্ড করা হয়নি
              </p>
              <button
                type="button"
                onClick={() => onOpenNewTransaction()}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-dashed border-[#0F766E]/45 bg-[#0F766E]/5 text-[#0F766E] hover:bg-[#0F766E]/10 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
                <span>প্রথম লেনদেন যোগ করুন</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-6 gap-2 pt-2 items-end h-44">
              {c3MonthlyTrend.months.map((m) => {
                const pHeight = Math.round((m.purchased / maxC3Val) * 100);
                const paidHeight = Math.round((m.paid / maxC3Val) * 100);
                return (
                  <div
                    key={m.monthKey}
                    className="flex flex-col items-center justify-end h-full gap-1.5"
                  >
                    <div className="flex items-end justify-center gap-1.5 w-full flex-1">
                      <div className="flex flex-col items-center justify-end h-full w-4 sm:w-5">
                        {m.purchased > 0 && (
                          <span className="text-[9px] font-mono font-bold text-[#0F766E] mb-0.5">
                            {formatBanglaCurrency(m.purchased)}
                          </span>
                        )}
                        <div
                          className="w-full bg-[#0F766E] rounded-t-md"
                          style={{
                            height: `${Math.max(pHeight, m.purchased > 0 ? 6 : 2)}%`,
                          }}
                        />
                      </div>
                      <div className="flex flex-col items-center justify-end h-full w-4 sm:w-5">
                        {m.paid > 0 && (
                          <span className="text-[9px] font-mono font-bold text-[#B45309] mb-0.5">
                            {formatBanglaCurrency(m.paid)}
                          </span>
                        )}
                        <div
                          className="w-full bg-[#F2A007] rounded-t-md"
                          style={{
                            height: `${Math.max(paidHeight, m.paid > 0 ? 6 : 2)}%`,
                          }}
                        />
                      </div>
                    </div>
                    <span className="text-[11px] font-bold text-slate-600">
                      {m.monthLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Dues Ageing Display (বর্তমান / ১–৩০ / ৩১–৬০ / ৬০+ দিন) */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </span>
            <h3 className="font-bold text-sm sm:text-base text-slate-900">
              বকেয়ার মেয়াদ বিভাজন
            </h3>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-xl bg-[#FFF9EC] border border-slate-200">
              <span className="text-[11px] font-bold text-slate-600 block">
                বর্তমান (মেয়াদের মধ্যে)
              </span>
              <span className="text-sm sm:text-base font-extrabold font-mono text-slate-900 tabular-nums mt-1 block">
                {formatBanglaCurrency(duesAgeing.current)}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-[#FFF9EC] border border-slate-200">
              <span className="text-[11px] font-bold text-slate-600 block">
                ১–৩০ দিন
              </span>
              <span
                className={`text-sm sm:text-base font-extrabold font-mono tabular-nums mt-1 block ${
                  duesAgeing.days1To30 > 0 ? 'text-amber-700' : 'text-slate-600'
                }`}
              >
                {formatBanglaCurrency(duesAgeing.days1To30)}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-[#FFF9EC] border border-slate-200">
              <span className="text-[11px] font-bold text-slate-600 block">
                ৩১–৬০ দিন
              </span>
              <span
                className={`text-sm sm:text-base font-extrabold font-mono tabular-nums mt-1 block ${
                  duesAgeing.days31To60 > 0 ? 'text-amber-800' : 'text-slate-600'
                }`}
              >
                {formatBanglaCurrency(duesAgeing.days31To60)}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-[#FFF9EC] border border-slate-200">
              <span className="text-[11px] font-bold text-slate-600 block">
                ৬০+ দিন
              </span>
              <span
                className={`text-sm sm:text-base font-extrabold font-mono tabular-nums mt-1 block ${
                  duesAgeing.days60Plus > 0 ? 'text-rose-700' : 'text-slate-600'
                }`}
              >
                {formatBanglaCurrency(duesAgeing.days60Plus)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Bottom Section: বকেয়া আছে / Dealer Summary List & Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Dealer Summary / বকেয়া আছে List — Clean Uniform Divider-Separated Rows */}
        <div className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4" />
              </span>
              <h3 className="font-bold text-sm sm:text-[15px] text-slate-900">
                {dealerListFilter === 'due_only'
                  ? 'বকেয়া আছে এমন ডিলার'
                  : 'ডিলার সারসংক্ষেপ তালিকা'}
              </h3>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-50 border border-slate-200/80">
              <button
                type="button"
                onClick={() => setDealerListFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  dealerListFilter === 'all'
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                সব ডিলার ({toBanglaDigits(nonArchivedDealerRows.length)})
              </button>
              <button
                type="button"
                onClick={() => setDealerListFilter('due_only')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  dealerListFilter === 'due_only'
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                বকেয়া আছে ({toBanglaDigits(dealersWithDueRows.length)})
              </button>
            </div>
          </div>

          {displayedDealerRows.length === 0 ? (
            <div className="p-6 text-center space-y-2.5">
              <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
              <p className="text-xs sm:text-sm font-semibold text-slate-700">
                বর্তমানে কোনো ডিলারের বকেয়া নেই — সব ডিলার পরিশোধিত
              </p>
              {dealerListFilter === 'due_only' && (
                <button
                  type="button"
                  onClick={() => setDealerListFilter('all')}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-white border border-slate-200 text-[#0F766E] hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <span>সব ডিলার দেখুন</span>
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {displayedDealerRows.map((row) => (
                <div
                  key={row.dealer.id}
                  onClick={() => onViewDealerProfile(row.dealer.id)}
                  className="px-4 sm:px-5 py-3.5 hover:bg-slate-50/80 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
                >
                  {/* Left: 40px Avatar + 2-Line Identity */}
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-full border ${row.avatarTone.bg} ${row.avatarTone.text} ${row.avatarTone.border} flex items-center justify-center font-bold text-xs shrink-0`}
                    >
                      {row.initials}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-[15px] leading-snug text-slate-900 truncate">
                          {row.dealer.shopName || row.dealer.name}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-mono font-semibold shrink-0">
                          {row.dealer.id}
                        </span>
                        {row.dealer.category === 'VIP' && (
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200/80 shrink-0">
                            VIP
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {row.areaLabel} · {row.creditTermsLabel}
                      </div>
                    </div>
                  </div>

                  {/* Right: 3 Aligned Labelled Figure Columns + 2 Icon-Only Row Actions */}
                  <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-4 shrink-0 pl-[52px] sm:pl-0">
                    <div className="grid grid-cols-3 gap-3 sm:gap-4 text-left sm:text-right">
                      <div className="min-w-[60px]">
                        <span className="block text-[10px] font-medium text-slate-400 leading-tight">
                          ক্রয়
                        </span>
                        <span className="block text-xs font-bold font-mono text-slate-900 tabular-nums mt-0.5">
                          {formatBanglaCurrency(row.totalPurchases)}
                        </span>
                      </div>

                      <div className="min-w-[60px]">
                        <span className="block text-[10px] font-medium text-slate-400 leading-tight">
                          পরিশোধিত
                        </span>
                        <span
                          className={`block text-xs font-bold font-mono tabular-nums mt-0.5 ${
                            row.totalPaid > 0 ? 'text-[#0F766E]' : 'text-slate-600'
                          }`}
                        >
                          {formatBanglaCurrency(row.totalPaid)}
                        </span>
                      </div>

                      <div className="min-w-[60px]">
                        <span className="block text-[10px] font-medium text-slate-400 leading-tight">
                          বকেয়া
                        </span>
                        <span
                          className={`block text-xs font-bold font-mono tabular-nums mt-0.5 ${
                            row.netDue > 0 ? 'text-amber-700' : 'text-slate-500'
                          }`}
                        >
                          {formatBanglaCurrency(row.netDue)}
                        </span>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <DealerIconActionButton
                        size="sm"
                        variant="default"
                        label="পেমেন্ট দিন"
                        icon={<Wallet className="w-4 h-4" />}
                        onClick={() => onOpenQuickPayment(row.dealer.id)}
                      />
                      <DealerIconActionButton
                        size="sm"
                        variant="default"
                        label="দেখুন"
                        tooltipAlign="right"
                        icon={<Eye className="w-4 h-4" />}
                        onClick={() => onViewDealerProfile(row.dealer.id)}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Transactions (সাম্প্রতিক লেনদেন) */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center shrink-0">
                <Receipt className="w-4 h-4" />
              </span>
              <h3 className="font-bold text-sm sm:text-base text-slate-900">
                সাম্প্রতিক লেনদেন
              </h3>
            </div>

            {recentLedgerEntries.length > 0 && (
              <button
                type="button"
                onClick={onNavigateToLedger}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0F766E]/10 hover:bg-[#0F766E]/20 text-[#0F766E] border border-[#0F766E]/25 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>সব লেনদেন দেখুন</span>
              </button>
            )}
          </div>

          {recentLedgerEntries.length === 0 ? (
            <div className="py-10 px-4 rounded-xl bg-slate-50/70 border border-dashed border-slate-200 text-center space-y-3">
              <AlertCircle className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-xs sm:text-sm font-semibold text-slate-600">
                এখনও কোনো ডিলার লেনদেন বা পেমেন্ট রেকর্ড করা হয়নি
              </p>
              <button
                type="button"
                onClick={() => onOpenNewTransaction()}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-dashed border-[#0F766E]/45 bg-[#0F766E]/5 hover:bg-[#0F766E]/10 text-[#0F766E] text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
                <span>প্রথম লেনদেন যোগ করুন</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {recentLedgerEntries.map((entry) => (
                <div
                  key={entry.entryKey}
                  onClick={() => onViewDealerProfile(entry.dealerId)}
                  className="p-3 rounded-xl bg-[#FFF9EC]/50 hover:bg-[#FFF9EC] border border-slate-200/90 transition flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${getLedgerTypeChipStyle(
                          entry.ledgerType
                        )}`}
                      >
                        {entry.ledgerType}
                      </span>
                      <span className="font-bold text-xs text-slate-900 truncate">
                        {entry.dealerShopName}
                      </span>
                      {entry.isEdited && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                          সংশোধিত
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono">{entry.id}</span>
                      <span>·</span>
                      <span>{formatBanglaDate(entry.date)}</span>
                      {entry.productSummary && (
                        <>
                          <span>·</span>
                          <span className="truncate max-w-[200px]">
                            {entry.productSummary}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="font-extrabold text-xs sm:text-sm font-mono text-slate-900 tabular-nums">
                      {formatBanglaCurrency(entry.amount)}
                    </div>
                    {entry.remainingOnEntry > 0 && (
                      <div className="text-[11px] font-bold text-amber-800">
                        বকেয়া: {formatBanglaCurrency(entry.remainingOnEntry)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
