import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Receipt,
  TrendingUp,
  Users,
  PiggyBank,
  Scale,
  Printer,
  FileSpreadsheet,
  Download,
  ShieldAlert,
  Calendar,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type {
  AccountingActivity,
  AccountingDistribution,
  AccountingIncome,
  AccountingInvestment,
  AccountingPartner,
  AccountingPeriodPreset,
  AccountingProfitRule,
  AccountingSpend,
  Order,
  SiteSettings,
  StaffUser,
  UserRole,
} from '../../../types/index.ts';
import {
  buildMonthlyAccountingSeries,
  buildPartnerSummaries,
  computeDeliveredOrderIncomes,
  getTodayDhakaYmd,
  isDateInPeriod,
  mergeProfitRules,
  resolveAccountingPeriod,
  toBanglaNum,
  toDhakaYmd,
} from '../../../utils/accountingEngine.ts';
import {
  buildAccountingMonthlyStatement,
  resolveAccountingAccess,
  type AccountingSubTabKey,
} from '../../../utils/accountingMerge.ts';
import {
  activateAccountingProfitRule,
  backfillOrdersToAccountingLedger,
  deleteAccountingDistribution,
  deleteAccountingIncome,
  deleteAccountingInvestment,
  deleteAccountingPartner,
  deleteAccountingProfitRule,
  deleteAccountingSpend,
  migrateLegacyCostsToAccounting,
  saveAccountingDistribution,
  saveAccountingIncome,
  saveAccountingInvestment,
  saveAccountingPartner,
  saveAccountingProfitRule,
  saveAccountingSpend,
  subscribeAccountingData,
  type AccountingActor,
} from '../../../lib/accountingService.ts';
import {
  exportAccountingIncomesCsv,
  exportAccountingSpendsCsv,
  printAccountingMonthlyStatement,
  printAccountingPeriodSummary,
} from '../../../utils/accountingExport.ts';
import { AccountingOverviewSection } from './AccountingOverviewSection.tsx';
import { AccountingSpendsSection } from './AccountingSpendsSection.tsx';
import { AccountingIncomeSection } from './AccountingIncomeSection.tsx';
import { AccountingPartnersSection } from './AccountingPartnersSection.tsx';
import { AccountingInvestmentSection } from './AccountingInvestmentSection.tsx';
import { AccountingProfitRulesSection } from './AccountingProfitRulesSection.tsx';

interface AccountingWorkspaceProps {
  orders: Order[];
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  effectivePermissions?: string[];
  settings?: SiteSettings;
}

const SUB_TABS: {
  id: AccountingSubTabKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  activeClass: string;
}[] = [
  {
    id: 'overview',
    label: 'ওভারভিউ',
    icon: LayoutDashboard,
    activeClass: 'bg-[#0F766E] text-white shadow-xs',
  },
  {
    id: 'spends',
    label: 'স্পেন্ড',
    icon: Receipt,
    activeClass: 'bg-rose-600 text-white shadow-xs',
  },
  {
    id: 'income',
    label: 'ইনকাম',
    icon: TrendingUp,
    activeClass: 'bg-emerald-600 text-white shadow-xs',
  },
  {
    id: 'partners',
    label: 'পার্টনার্স',
    icon: Users,
    activeClass: 'bg-indigo-600 text-white shadow-xs',
  },
  {
    id: 'investment',
    label: 'ইনভেস্টমেন্ট',
    icon: PiggyBank,
    activeClass: 'bg-sky-600 text-white shadow-xs',
  },
  {
    id: 'profit_rules',
    label: 'লাভের নিয়ম',
    icon: Scale,
    activeClass: 'bg-amber-600 text-white shadow-xs',
  },
];

const PERIOD_PRESETS: { id: AccountingPeriodPreset; label: string }[] = [
  { id: 'this_month', label: 'এই মাস' },
  { id: 'last_month', label: 'গত মাস' },
  { id: 'this_year', label: 'এই বছর' },
  { id: 'custom', label: 'কাস্টম রেঞ্জ' },
];

export const AccountingWorkspace: React.FC<AccountingWorkspaceProps> = ({
  orders,
  currentRole,
  currentStaff,
  effectivePermissions,
  settings,
}) => {
  const effectiveRole: UserRole =
    currentStaff?.role === 'super_admin' || currentRole === 'super_admin'
      ? 'super_admin'
      : currentRole;

  const access = useMemo(
    () => resolveAccountingAccess(effectiveRole, effectivePermissions),
    [effectiveRole, effectivePermissions]
  );

  const visibleSubTabs = useMemo(
    () => SUB_TABS.filter((tab) => access.allowedSubTabs.includes(tab.id)),
    [access.allowedSubTabs]
  );

  const [activeTab, setActiveTab] = useState<AccountingSubTabKey>(access.defaultSubTab);
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);

  // Keep active sub-tab inside permitted sub-tabs if role/permissions change
  useEffect(() => {
    if (!access.allowedSubTabs.includes(activeTab)) {
      setActiveTab(access.defaultSubTab);
    }
  }, [access.allowedSubTabs, access.defaultSubTab, activeTab]);

  // Global period filter
  const todayYmd = getTodayDhakaYmd();
  const [periodPreset, setPeriodPreset] = useState<AccountingPeriodPreset>('this_month');
  const [customFrom, setCustomFrom] = useState<string>(`${todayYmd.slice(0, 7)}-01`);
  const [customTo, setCustomTo] = useState<string>(todayYmd);

  // Firestore real-time state
  const [partners, setPartners] = useState<AccountingPartner[]>([]);
  const [investments, setInvestments] = useState<AccountingInvestment[]>([]);
  const [spends, setSpends] = useState<AccountingSpend[]>([]);
  const [incomes, setIncomes] = useState<AccountingIncome[]>([]);
  const [storedRules, setStoredRules] = useState<AccountingProfitRule[]>([]);
  const [distributions, setDistributions] = useState<AccountingDistribution[]>([]);
  const [activities, setActivities] = useState<AccountingActivity[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  };

  const actor: AccountingActor = useMemo(
    () => ({
      staffName: currentStaff?.name || (access.isSuperAdmin ? 'Super Admin' : 'Staff'),
      staffEmail: currentStaff?.email,
      staffRole: currentStaff?.role || effectiveRole,
    }),
    [currentStaff, effectiveRole, access.isSuperAdmin]
  );

  // Subscribe to Accounting collections scoped to the user's permission level
  useEffect(() => {
    if (!access.canViewTab) {
      setLoading(false);
      return;
    }
    setLoading(true);
    let settled = false;
    const markReady = () => {
      if (!settled) {
        settled = true;
        setLoading(false);
      }
    };
    const unsubscribe = subscribeAccountingData(
      {
        onPartners: (data) => {
          setPartners(data);
          markReady();
        },
        onInvestments: setInvestments,
        onSpends: (data) => {
          setSpends(data);
          markReady();
        },
        onIncomes: (data) => {
          setIncomes(data);
          markReady();
        },
        onProfitRules: setStoredRules,
        onDistributions: setDistributions,
        onActivities: setActivities,
        onError: () => {
          markReady();
        },
      },
      { includeSuperAdminCollections: access.isSuperAdmin }
    );
    const fallbackTimer = window.setTimeout(markReady, 1800);
    return () => {
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [access.canViewTab, access.isSuperAdmin]);

  // One-time idempotent migration from legacy Cost & Expense collections if any entries exist
  const didCheckMigrationRef = useRef(false);
  useEffect(() => {
    if (didCheckMigrationRef.current) return;
    if (!access.isSuperAdmin && !access.canManageSpends) return;
    didCheckMigrationRef.current = true;
    migrateLegacyCostsToAccounting(actor)
      .then((res) => {
        if (res.migratedSpends > 0 || res.migratedIncomes > 0) {
          showToast(
            'success',
            `পূর্বের ${toBanglaNum(res.migratedSpends)}টি স্পেন্ড ও ${toBanglaNum(
              res.migratedIncomes
            )}টি আয় হিসাবখাতায় যুক্ত হয়েছে`
          );
        }
      })
      .catch(() => {});
  }, [access.isSuperAdmin, access.canManageSpends, actor]);

  // One-time idempotent backfill of existing real confirmed/delivered orders into accounting ledger
  const didBackfillOrdersRef = useRef(false);
  useEffect(() => {
    if (didBackfillOrdersRef.current) return;
    if (loading || orders.length === 0) return;
    if (!access.isSuperAdmin && !access.canManageIncomes) return;
    didBackfillOrdersRef.current = true;
    backfillOrdersToAccountingLedger(orders, incomes, actor)
      .then((res) => {
        if (res.syncedOrders > 0) {
          showToast(
            'success',
            `${toBanglaNum(res.syncedOrders)}টি অর্ডার হিসাবখাতায় স্বয়ংক্রিয়ভাবে যুক্ত হয়েছে`
          );
        }
      })
      .catch(() => {});
  }, [loading, orders, incomes, access.isSuperAdmin, access.canManageIncomes, actor]);

  // Period range
  const range = useMemo(
    () => resolveAccountingPeriod(periodPreset, customFrom, customTo),
    [periodPreset, customFrom, customTo]
  );

  // Rules
  const mergedRules = useMemo(() => mergeProfitRules(storedRules), [storedRules]);
  const activeRule = useMemo(
    () => mergedRules.find((r) => r.isActive) || mergedRules[0],
    [mergedRules]
  );

  // Delivered order incomes (Read-only, Final-Total Rule + Correction Right)
  const deliveredOrderIncome = useMemo(
    () => computeDeliveredOrderIncomes(orders, incomes, range),
    [orders, incomes, range]
  );

  // Manual period incomes (never double-counted with delivered orders or order adjustments)
  const manualPeriodIncomes = useMemo(
    () =>
      incomes.filter(
        (inc) => inc.entryKind === 'manual' && isDateInPeriod(toDhakaYmd(inc.date), range)
      ),
    [incomes, range]
  );

  const manualPeriodIncomeTotal = useMemo(
    () => manualPeriodIncomes.reduce((s, i) => s + (Number(i.amount) || 0), 0),
    [manualPeriodIncomes]
  );

  const periodIncome = deliveredOrderIncome.effectiveOrderIncomeTotal + manualPeriodIncomeTotal;

  // Period spends
  const periodSpends = useMemo(
    () => spends.filter((sp) => isDateInPeriod(toDhakaYmd(sp.date), range)),
    [spends, range]
  );
  const periodSpend = useMemo(
    () => periodSpends.reduce((s, sp) => s + (Number(sp.amount) || 0), 0),
    [periodSpends]
  );

  const netProfit = periodIncome - periodSpend;

  const periodDistributed = useMemo(
    () =>
      distributions
        .filter((d) => isDateInPeriod(toDhakaYmd(d.date), range))
        .reduce(
          (s, d) => s + (Number(d.totalProfitPool) || 0) - (Number(d.roundingRemainder) || 0),
          0
        ),
    [distributions, range]
  );

  // Partner summaries & rule evaluation
  const { evaluation: ruleEvaluation, rows: partnerRows, totalNetInvestment } = useMemo(
    () =>
      buildPartnerSummaries({
        partners,
        investments,
        spends,
        distributions,
        activeRule,
        periodNetProfit: netProfit,
        range,
      }),
    [partners, investments, spends, distributions, activeRule, netProfit, range]
  );

  // Cash position = Total Net Investment + Period Net Profit − Distributed Profit
  const cashPosition = totalNetInvestment + netProfit - periodDistributed;

  // Monthly chart series & printable monthly statement
  const monthlySeries = useMemo(
    () => buildMonthlyAccountingSeries(orders, incomes, spends, range),
    [orders, incomes, spends, range]
  );

  const monthlyStatement = useMemo(
    () => buildAccountingMonthlyStatement(orders, incomes, spends, range),
    [orders, incomes, spends, range]
  );

  // Permission guard
  if (!access.canViewTab) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-rose-200 p-6 text-center space-y-3 shadow-xs">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-base font-extrabold text-slate-900">অনুমতি নেই</h2>
          <p className="text-xs font-semibold text-slate-500">
            হিসাবখাতা দেখার অনুমতি আপনার অ্যাকাউন্টে নেই।
          </p>
        </div>
      </div>
    );
  }

  // Mutation wrappers with toast feedback
  const handleSavePartner = async (partner: AccountingPartner, isEdit: boolean) => {
    await saveAccountingPartner(partner, isEdit, actor);
    showToast('success', isEdit ? 'পার্টনার তথ্য হালনাগাদ হয়েছে' : 'নতুন পার্টনার যোগ হয়েছে');
  };

  const handleDeletePartner = async (partner: AccountingPartner) => {
    await deleteAccountingPartner(partner, actor);
    showToast('success', 'পার্টনার মুছে ফেলা হয়েছে');
  };

  const handleSaveInvestment = async (inv: AccountingInvestment, isEdit: boolean) => {
    await saveAccountingInvestment(inv, isEdit, actor);
    showToast(
      'success',
      inv.entryType === 'withdrawal'
        ? 'মূলধন উত্তোলন সংরক্ষিত হয়েছে'
        : isEdit
        ? 'ইনভেস্টমেন্ট হালনাগাদ হয়েছে'
        : 'নতুন ইনভেস্টমেন্ট যোগ হয়েছে'
    );
  };

  const handleDeleteInvestment = async (inv: AccountingInvestment) => {
    await deleteAccountingInvestment(inv, actor);
    showToast('success', 'ইনভেস্টমেন্ট এন্ট্রি মুছে ফেলা হয়েছে');
  };

  const handleSaveSpend = async (spend: AccountingSpend, isEdit: boolean) => {
    await saveAccountingSpend(spend, isEdit, actor);
    showToast('success', isEdit ? 'স্পেন্ড হালনাগাদ হয়েছে' : 'নতুন স্পেন্ড যোগ হয়েছে');
  };

  const handleDeleteSpend = async (spend: AccountingSpend) => {
    await deleteAccountingSpend(spend, actor);
    showToast('success', 'স্পেন্ড মুছে ফেলা হয়েছে');
  };

  const handleSaveIncome = async (income: AccountingIncome, isEdit: boolean) => {
    await saveAccountingIncome(income, isEdit, actor);
    showToast(
      'success',
      income.entryKind === 'order_adjustment'
        ? 'অর্ডার আয় সংশোধন সংরক্ষিত হয়েছে'
        : isEdit
        ? 'ইনকাম হালনাগাদ হয়েছে'
        : 'নতুন ইনকাম যোগ হয়েছে'
    );
  };

  const handleDeleteIncome = async (income: AccountingIncome) => {
    await deleteAccountingIncome(income, actor);
    showToast('success', 'ইনকাম এন্ট্রি মুছে ফেলা হয়েছে');
  };

  const handleActivateRule = async (ruleId: string) => {
    await activateAccountingProfitRule(ruleId, mergedRules, actor);
    showToast('success', 'সক্রিয় লাভের নিয়ম পরিবর্তিত হয়েছে');
  };

  const handleSaveRule = async (rule: AccountingProfitRule, isEdit: boolean) => {
    await saveAccountingProfitRule(rule, isEdit, actor);
    showToast(
      'success',
      isEdit ? 'লাভের নিয়ম হালনাগাদ হয়েছে' : 'নতুন কাস্টম নিয়ম সংরক্ষিত হয়েছে'
    );
  };

  const handleDeleteRule = async (rule: AccountingProfitRule) => {
    await deleteAccountingProfitRule(rule, actor);
    showToast('success', 'কাস্টম নিয়ম মুছে ফেলা হয়েছে');
  };

  const handleSaveDistribution = async (dist: AccountingDistribution) => {
    await saveAccountingDistribution(dist, actor);
    showToast('success', 'লাভ বণ্টন সংরক্ষিত হয়েছে');
  };

  const handleDeleteDistribution = async (dist: AccountingDistribution) => {
    await deleteAccountingDistribution(dist, actor);
    showToast('success', 'বণ্টন রেকর্ড মুছে ফেলা হয়েছে');
  };

  const handlePrintSummary = () => {
    printAccountingPeriodSummary({
      storeName: settings?.siteName || 'KenaX BD',
      settings,
      range,
      activeRuleName: activeRule.name,
      totalInvestment: totalNetInvestment,
      periodIncome,
      orderIncome: deliveredOrderIncome.effectiveOrderIncomeTotal,
      manualIncome: manualPeriodIncomeTotal,
      periodSpend,
      netProfit,
      cashPosition,
      partnerRows,
    });
  };

  const handlePrintMonthlyStatement = () => {
    printAccountingMonthlyStatement({
      storeName: settings?.siteName || 'KenaX BD',
      settings,
      range,
      statement: monthlyStatement,
    });
  };

  const handleExportSpends = () => {
    exportAccountingSpendsCsv(periodSpends, range);
    showToast('success', 'স্পেন্ড CSV ডাউনলোড হয়েছে');
  };

  const handleExportIncomes = () => {
    exportAccountingIncomesCsv(deliveredOrderIncome.rows, manualPeriodIncomes, range);
    showToast('success', 'ইনকাম CSV ডাউনলোড হয়েছে');
  };

  return (
    <div className="min-h-screen bg-[#FFF9EC] -mx-3 sm:-mx-6 px-3 sm:px-6 py-4 sm:py-6 space-y-5 overflow-x-hidden">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg text-xs font-bold border ${
            toast.type === 'success'
              ? 'bg-emerald-900 text-white border-emerald-700'
              : 'bg-rose-900 text-white border-rose-700'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Top Controls Bar: Period Filter + Print / CSV Exports */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:p-4 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Period Filter Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-700 mr-1">
              <Calendar className="w-3.5 h-3.5 text-[#0F766E]" />
              সময়কাল:
            </span>
            {PERIOD_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriodPreset(p.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  periodPreset === p.id
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Export / Print Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {access.canViewOverview && (
              <button
                type="button"
                onClick={handlePrintSummary}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-[#0F766E]" />
                প্রিন্ট সারসংক্ষেপ
              </button>
            )}
            {access.canPrintStatement && (
              <button
                type="button"
                onClick={handlePrintMonthlyStatement}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-600" />
                মাসিক স্টেটমেন্ট প্রিন্ট
              </button>
            )}
            {access.canExportCsv && (
              <>
                <button
                  type="button"
                  onClick={handleExportSpends}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-rose-600" />
                  স্পেন্ড CSV
                </button>
                <button
                  type="button"
                  onClick={handleExportIncomes}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-600" />
                  ইনকাম CSV
                </button>
              </>
            )}
          </div>
        </div>

        {/* Custom Date Range Pickers */}
        {periodPreset === 'custom' && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2.5 text-xs">
            <label className="flex items-center gap-1.5 font-bold text-slate-600">
              থেকে:
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-slate-800 focus:outline-none focus:border-[#0F766E]"
              />
            </label>
            <label className="flex items-center gap-1.5 font-bold text-slate-600">
              পর্যন্ত:
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-slate-800 focus:outline-none focus:border-[#0F766E]"
              />
            </label>
          </div>
        )}
      </div>

      {/* Scrollable Section Navigation Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-1.5 shadow-xs overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {visibleSubTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id !== 'partners') {
                    setSelectedPartnerId(null);
                  }
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all cursor-pointer ${
                  isActive
                    ? tab.activeClass
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading skeleton */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-24 rounded-2xl bg-white border border-slate-200/80 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <>
          {activeTab === 'overview' && access.canViewOverview && (
            <AccountingOverviewSection
              totalInvestment={totalNetInvestment}
              periodIncome={periodIncome}
              periodSpend={periodSpend}
              netProfit={netProfit}
              cashPosition={cashPosition}
              activeRule={activeRule}
              ruleEvaluation={ruleEvaluation}
              partnerRows={partnerRows}
              monthlySeries={monthlySeries}
              activities={activities}
              onSelectPartner={(partnerId) => {
                setSelectedPartnerId(partnerId);
                setActiveTab('partners');
              }}
              onGoToProfitRules={() => setActiveTab('profit_rules')}
            />
          )}

          {activeTab === 'spends' && access.canViewSpends && (
            <AccountingSpendsSection
              spends={spends}
              partners={partners}
              range={range}
              staffName={actor.staffName}
              staffEmail={actor.staffEmail}
              canManage={access.canManageSpends}
              onSaveSpend={handleSaveSpend}
              onDeleteSpend={handleDeleteSpend}
            />
          )}

          {activeTab === 'income' && access.canViewIncomes && (
            <AccountingIncomeSection
              orderIncomeRows={deliveredOrderIncome.rows}
              originalOrderIncomeTotal={deliveredOrderIncome.originalOrderIncomeTotal}
              orderAdjustmentsTotal={deliveredOrderIncome.orderAdjustmentsTotal}
              effectiveOrderIncomeTotal={deliveredOrderIncome.effectiveOrderIncomeTotal}
              collectedOrderIncomeTotal={deliveredOrderIncome.collectedOrderIncomeTotal}
              codPendingIncomeTotal={deliveredOrderIncome.codPendingIncomeTotal}
              incomes={incomes}
              range={range}
              staffName={actor.staffName}
              staffEmail={actor.staffEmail}
              canManage={access.canManageIncomes}
              canAdjustOrderIncome={access.canAdjustOrderIncome}
              onSaveIncome={handleSaveIncome}
              onDeleteIncome={handleDeleteIncome}
            />
          )}

          {activeTab === 'partners' && access.canViewPartnersAndRules && (
            <AccountingPartnersSection
              partnerRows={partnerRows}
              investments={investments}
              spends={spends}
              distributions={distributions}
              activeRuleName={activeRule.name}
              selectedPartnerId={selectedPartnerId}
              onSelectPartner={setSelectedPartnerId}
              staffName={actor.staffName}
              staffEmail={actor.staffEmail}
              onSavePartner={handleSavePartner}
              onDeletePartner={handleDeletePartner}
            />
          )}

          {activeTab === 'investment' && access.canViewPartnersAndRules && (
            <AccountingInvestmentSection
              investments={investments}
              partners={partners}
              partnerRows={partnerRows}
              totalNetInvestment={totalNetInvestment}
              staffName={actor.staffName}
              staffEmail={actor.staffEmail}
              onSaveInvestment={handleSaveInvestment}
              onDeleteInvestment={handleDeleteInvestment}
            />
          )}

          {activeTab === 'profit_rules' && access.canViewPartnersAndRules && (
            <AccountingProfitRulesSection
              rules={mergedRules}
              activeRule={activeRule}
              partners={partners}
              investments={investments}
              distributions={distributions}
              periodNetProfit={netProfit}
              range={range}
              staffName={actor.staffName}
              staffEmail={actor.staffEmail}
              onActivateRule={handleActivateRule}
              onSaveRule={handleSaveRule}
              onDeleteRule={handleDeleteRule}
              onSaveDistribution={handleSaveDistribution}
              onDeleteDistribution={handleDeleteDistribution}
            />
          )}
        </>
      )}
    </div>
  );
};

export default AccountingWorkspace;
