import React from 'react';
import {
  PiggyBank,
  TrendingUp,
  TrendingDown,
  Wallet,
  Scale,
  Users,
  BarChart3,
  PieChart,
  Activity,
  History,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react';
import type {
  AccountingActivity,
  AccountingProfitRule,
} from '../../../types/index.ts';
import {
  formatBanglaDateTime,
  formatPercentBn,
  formatTakaBn,
  type MonthlyAccountingPoint,
  type PartnerSummaryRow,
  type ProfitRuleEvaluation,
} from '../../../utils/accountingEngine.ts';
import {
  AccountingDonutChart,
  IncomeVsSpendBarChart,
  NetProfitTrendChart,
  PARTNER_INVESTMENT_PALETTE,
  type DonutSlice,
} from './AccountingCharts.tsx';

interface AccountingOverviewSectionProps {
  totalInvestment: number;
  periodIncome: number;
  periodSpend: number;
  netProfit: number;
  cashPosition: number;
  activeRule: AccountingProfitRule;
  ruleEvaluation: ProfitRuleEvaluation;
  partnerRows: PartnerSummaryRow[];
  monthlySeries: MonthlyAccountingPoint[];
  activities: AccountingActivity[];
  onSelectPartner: (partnerId: string) => void;
  onGoToProfitRules: () => void;
}

export const AccountingOverviewSection: React.FC<AccountingOverviewSectionProps> = ({
  totalInvestment,
  periodIncome,
  periodSpend,
  netProfit,
  cashPosition,
  activeRule,
  ruleEvaluation,
  partnerRows,
  monthlySeries,
  activities,
  onSelectPartner,
  onGoToProfitRules,
}) => {
  const investmentDonutSlices: DonutSlice[] = partnerRows
    .filter((r) => r.netInvested > 0)
    .map((r, idx) => ({
      id: r.partner.id,
      label: r.partner.name,
      value: r.netInvested,
      color: PARTNER_INVESTMENT_PALETTE[idx % PARTNER_INVESTMENT_PALETTE.length],
    }));

  const kpis = [
    {
      label: 'মোট ইনভেস্টমেন্ট',
      value: formatTakaBn(totalInvestment),
      icon: PiggyBank,
      iconBg: 'bg-teal-50 text-[#0F766E]',
      valueColor: 'text-slate-900',
    },
    {
      label: 'মোট ইনকাম',
      value: formatTakaBn(periodIncome),
      icon: TrendingUp,
      iconBg: 'bg-emerald-50 text-emerald-700',
      valueColor: 'text-emerald-700',
    },
    {
      label: 'মোট স্পেন্ড',
      value: formatTakaBn(periodSpend),
      icon: TrendingDown,
      iconBg: 'bg-rose-50 text-rose-700',
      valueColor: 'text-rose-700',
    },
    {
      label: 'নেট লাভ / ক্ষতি',
      value: formatTakaBn(netProfit, true),
      icon: Scale,
      iconBg: netProfit >= 0 ? 'bg-indigo-50 text-indigo-700' : 'bg-rose-50 text-rose-700',
      valueColor: netProfit >= 0 ? 'text-indigo-700' : 'text-rose-700',
    },
    {
      label: 'ক্যাশ পজিশন',
      value: formatTakaBn(cashPosition),
      icon: Wallet,
      iconBg: 'bg-amber-50 text-amber-700',
      valueColor: cashPosition >= 0 ? 'text-slate-900' : 'text-rose-700',
    },
  ];

  const getActivityIcon = (act: AccountingActivity) => {
    if (act.entityType === 'spend') {
      return {
        icon: ArrowDownRight,
        bg: 'bg-rose-50 text-rose-600',
      };
    }
    if (act.entityType === 'income' || act.entityType === 'order_adjustment') {
      return {
        icon: ArrowUpRight,
        bg: 'bg-emerald-50 text-emerald-600',
      };
    }
    if (act.entityType === 'investment') {
      return {
        icon: PiggyBank,
        bg: 'bg-sky-50 text-sky-600',
      };
    }
    return {
      icon: Activity,
      bg: 'bg-indigo-50 text-indigo-600',
    };
  };

  return (
    <div className="space-y-5">
      {/* Top 5 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="bg-white rounded-2xl border border-[#EAE0C8] p-4 flex items-center gap-3.5 min-w-0"
            >
              <span
                className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${kpi.iconBg}`}
              >
                <Icon className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-500 truncate">{kpi.label}</div>
                <div className={`text-lg font-extrabold tabular-nums truncate mt-0.5 ${kpi.valueColor}`}>
                  {kpi.value}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Active Profit-Share Rule Warning (if misconfigured, e.g., Fixed % != 100%) */}
      {!ruleEvaluation.isValidPercentSum && ruleEvaluation.validationWarningBn && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-amber-900">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0" />
            <span>
              {activeRule.name}: {ruleEvaluation.validationWarningBn}
            </span>
          </span>
          <button
            type="button"
            onClick={onGoToProfitRules}
            className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
          >
            নিয়ম ঠিক করুন
          </button>
        </div>
      )}

      {/* Partner Share Cards */}
      <section className="bg-white rounded-2xl border border-[#EAE0C8] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </span>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              পার্টনারভিত্তিক ইনভেস্টমেন্ট ও লাভের অংশ
            </h2>
          </div>

          <button
            type="button"
            onClick={onGoToProfitRules}
            className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
          >
            সক্রিয় নিয়ম: {activeRule.name}
          </button>
        </div>

        {partnerRows.length === 0 ? (
          <div className="py-8 text-center text-xs font-semibold text-slate-500">
            কোনো পার্টনার যোগ করা হয়নি। “পার্টনার্স” অংশ থেকে পার্টনার যোগ করুন।
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {partnerRows.map((row, idx) => {
              const accent = PARTNER_INVESTMENT_PALETTE[idx % PARTNER_INVESTMENT_PALETTE.length];
              return (
                <button
                  key={row.partner.id}
                  type="button"
                  onClick={() => onSelectPartner(row.partner.id)}
                  className="text-left rounded-xl border border-slate-200 hover:border-[#0F766E] bg-[#FFFDF8] p-4 transition-colors cursor-pointer space-y-3 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {row.partner.photoUrl ? (
                        <img
                          src={row.partner.photoUrl}
                          alt={row.partner.name}
                          className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <span
                          className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-extrabold text-white shrink-0"
                          style={{ backgroundColor: accent }}
                        >
                          {row.partner.name.slice(0, 2)}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 truncate">
                          {row.partner.name}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-500">
                          {row.partner.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-[11px] font-semibold text-slate-500">শেয়ার</div>
                      <div className="text-sm font-extrabold tabular-nums" style={{ color: accent }}>
                        {formatPercentBn(row.activeSharePercent)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                    <div>
                      <div className="text-[11px] font-semibold text-slate-500">ইনভেস্টমেন্ট</div>
                      <div className="font-bold text-slate-900 tabular-nums mt-0.5">
                        {formatTakaBn(row.netInvested)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] font-semibold text-slate-500">এই সময়ের লাভ</div>
                      <div
                        className={`font-extrabold tabular-nums mt-0.5 ${
                          row.periodProfitShare >= 0 ? 'text-[#0F766E]' : 'text-rose-600'
                        }`}
                      >
                        {formatTakaBn(row.periodProfitShare, true)}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Charts Row: Income vs Spend Bar + Investment Share Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 bg-white rounded-2xl border border-[#EAE0C8] p-4 sm:p-5 space-y-4 min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <BarChart3 className="w-4 h-4" />
            </span>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              মাসভিত্তিক ইনকাম বনাম স্পেন্ড
            </h2>
          </div>
          <IncomeVsSpendBarChart data={monthlySeries} />
        </section>

        <section className="lg:col-span-5 bg-white rounded-2xl border border-[#EAE0C8] p-4 sm:p-5 space-y-4 min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
              <PieChart className="w-4 h-4" />
            </span>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              পার্টনারভিত্তিক ইনভেস্টমেন্ট অংশ
            </h2>
          </div>
          <AccountingDonutChart
            slices={investmentDonutSlices}
            centerLabel="মোট মূলধন"
            centerValue={formatTakaBn(totalInvestment)}
            emptyText="কোনো ইনভেস্টমেন্ট রেকর্ড নেই"
          />
        </section>
      </div>

      {/* Bottom Row: Monthly Net Profit Trend + Recent Activity Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 bg-white rounded-2xl border border-[#EAE0C8] p-4 sm:p-5 space-y-4 min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </span>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              মাসিক নেট লাভের ধারা
            </h2>
          </div>
          <NetProfitTrendChart data={monthlySeries} />
        </section>

        <section className="lg:col-span-5 bg-white rounded-2xl border border-[#EAE0C8] p-4 sm:p-5 space-y-4 min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <History className="w-4 h-4" />
            </span>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">সাম্প্রতিক কার্যক্রম</h2>
          </div>

          {activities.length === 0 ? (
            <div className="py-10 text-center text-xs font-semibold text-slate-400">
              এখনো কোনো কার্যক্রম রেকর্ড হয়নি
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto pr-1">
              {activities.slice(0, 12).map((act) => {
                const vis = getActivityIcon(act);
                const Icon = vis.icon;
                return (
                  <div key={act.id} className="py-2.5 flex items-start gap-2.5">
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${vis.bg}`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-slate-800 break-words">
                        {act.summary}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {act.staffName} · {formatBanglaDateTime(act.timestamp)}
                      </div>
                    </div>
                    {typeof act.amount === 'number' && (
                      <div
                        className={`text-xs font-bold tabular-nums shrink-0 ${
                          act.entityType === 'spend' || act.amount < 0
                            ? 'text-rose-600'
                            : 'text-emerald-700'
                        }`}
                      >
                        {formatTakaBn(act.amount)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
