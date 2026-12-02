import React, { useEffect, useMemo, useState } from 'react';
import {
  Scale,
  Plus,
  Edit3,
  Trash2,
  X,
  Check,
  Calculator,
  Award,
  AlertTriangle,
  CheckCircle2,
  Sliders,
  History,
} from 'lucide-react';
import type {
  AccountingDistribution,
  AccountingInvestment,
  AccountingPartner,
  AccountingProfitRule,
  AccountingProfitRuleType,
} from '../../../types/index.ts';
import {
  calculateProfitSplit,
  evaluateProfitShareRule,
  formatBanglaDate,
  formatPercentBn,
  formatTakaBn,
  getTodayDhakaYmd,
  toBanglaNum,
  type AccountingPeriodRange,
} from '../../../utils/accountingEngine.ts';
import { createAccountingId } from '../../../lib/accountingService.ts';

interface AccountingProfitRulesSectionProps {
  rules: AccountingProfitRule[];
  activeRule: AccountingProfitRule;
  partners: AccountingPartner[];
  investments: AccountingInvestment[];
  distributions: AccountingDistribution[];
  periodNetProfit: number;
  range: AccountingPeriodRange;
  staffName: string;
  staffEmail?: string;
  onActivateRule: (ruleId: string) => Promise<void>;
  onSaveRule: (rule: AccountingProfitRule, isEdit: boolean) => Promise<void>;
  onDeleteRule: (rule: AccountingProfitRule) => Promise<void>;
  onSaveDistribution: (dist: AccountingDistribution) => Promise<void>;
  onDeleteDistribution: (dist: AccountingDistribution) => Promise<void>;
}

const RULE_TYPE_LABELS: Record<AccountingProfitRuleType, string> = {
  investment: 'ইনভেস্টমেন্ট অনুযায়ী',
  work: 'কাজ অনুযায়ী',
  combined: 'ইনভেস্টমেন্ট + কাজ',
  fixed: 'ফিক্সড %',
  equal: 'সমান ভাগ',
};

export const AccountingProfitRulesSection: React.FC<AccountingProfitRulesSectionProps> = ({
  rules,
  activeRule,
  partners,
  investments,
  distributions,
  periodNetProfit,
  range,
  staffName,
  staffEmail,
  onActivateRule,
  onSaveRule,
  onDeleteRule,
  onSaveDistribution,
  onDeleteDistribution,
}) => {
  const activePartners = useMemo(
    () => partners.filter((p) => p.status === 'active'),
    [partners]
  );

  // Active rule inline draft configuration (for work / combined / fixed rules)
  const [draftInvWeight, setDraftInvWeight] = useState<number>(activeRule.investmentWeight ?? 70);
  const [draftShares, setDraftShares] = useState<Record<string, number>>(
    activeRule.partnerShares || {}
  );
  const [savingActiveConfig, setSavingActiveConfig] = useState(false);
  const [activatingId, setActivatingId] = useState<string | null>(null);

  useEffect(() => {
    setDraftInvWeight(activeRule.investmentWeight ?? 70);
    setDraftShares({ ...(activeRule.partnerShares || {}) });
  }, [activeRule.id, activeRule.investmentWeight, activeRule.partnerShares]);

  const previewRule: AccountingProfitRule = useMemo(() => {
    if (
      activeRule.ruleType === 'work' ||
      activeRule.ruleType === 'fixed' ||
      activeRule.ruleType === 'combined'
    ) {
      return {
        ...activeRule,
        investmentWeight: activeRule.ruleType === 'combined' ? draftInvWeight : undefined,
        workWeight: activeRule.ruleType === 'combined' ? 100 - draftInvWeight : undefined,
        partnerShares: draftShares,
      };
    }
    return activeRule;
  }, [activeRule, draftInvWeight, draftShares]);

  const evaluation = useMemo(
    () => evaluateProfitShareRule(partners, investments, previewRule),
    [partners, investments, previewRule]
  );

  const manualSharesSum = useMemo(
    () =>
      activePartners.reduce((sum, p) => sum + Math.max(0, Number(draftShares[p.id] || 0)), 0),
    [activePartners, draftShares]
  );

  // Calculator state ("লাভ ভাগের হিসাব") — always defaults to actual period net profit (never hardcoded 100)
  const [hasManualCalcAmount, setHasManualCalcAmount] = useState(false);
  const [calcAmountInput, setCalcAmountInput] = useState<string>(
    String(Math.round(Number(periodNetProfit) || 0))
  );

  // Keep default distributable profit synced with real period net profit when period changes or data loads
  useEffect(() => {
    setHasManualCalcAmount(false);
    setCalcAmountInput(String(Math.round(Number(periodNetProfit) || 0)));
  }, [range.labelBn, range.from, range.to]);

  useEffect(() => {
    if (!hasManualCalcAmount) {
      setCalcAmountInput(String(Math.round(Number(periodNetProfit) || 0)));
    }
  }, [periodNetProfit, hasManualCalcAmount]);

  const [distDate, setDistDate] = useState<string>(getTodayDhakaYmd());
  const [distNote, setDistNote] = useState<string>('');
  const [savingDist, setSavingDist] = useState(false);
  const [distSavedBanner, setDistSavedBanner] = useState(false);

  const calcAmount = Number(calcAmountInput) || 0;
  const calcResult = useMemo(
    () => calculateProfitSplit(calcAmount, evaluation.shares),
    [calcAmount, evaluation.shares]
  );

  // Custom rule drawer state
  const [ruleDrawerOpen, setRuleDrawerOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<AccountingProfitRule | null>(null);
  const [customName, setCustomName] = useState('');
  const [customType, setCustomType] = useState<AccountingProfitRuleType>('fixed');
  const [customInvWeight, setCustomInvWeight] = useState<number>(60);
  const [customShares, setCustomShares] = useState<Record<string, number>>({});
  const [customActivateNow, setCustomActivateNow] = useState(false);
  const [customError, setCustomError] = useState('');
  const [savingCustom, setSavingCustom] = useState(false);

  // Delete modals
  const [deleteRuleTarget, setDeleteRuleTarget] = useState<AccountingProfitRule | null>(null);
  const [deleteDistTarget, setDeleteDistTarget] = useState<AccountingDistribution | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleSelectActiveRule = async (ruleId: string) => {
    if (ruleId === activeRule.id) return;
    setActivatingId(ruleId);
    try {
      await onActivateRule(ruleId);
    } finally {
      setActivatingId(null);
    }
  };

  const handleSaveActiveRuleConfig = async () => {
    setSavingActiveConfig(true);
    try {
      await onSaveRule(
        {
          ...previewRule,
          updatedAt: new Date().toISOString(),
          updatedBy: staffName,
        },
        true
      );
    } finally {
      setSavingActiveConfig(false);
    }
  };

  const openCustomRuleDrawer = (existing?: AccountingProfitRule) => {
    if (existing) {
      setEditingRule(existing);
      setCustomName(existing.name);
      setCustomType(existing.ruleType);
      setCustomInvWeight(existing.investmentWeight ?? 60);
      setCustomShares({ ...(existing.partnerShares || {}) });
      setCustomActivateNow(existing.isActive);
    } else {
      setEditingRule(null);
      setCustomName('');
      setCustomType('fixed');
      setCustomInvWeight(60);
      const equalDefault: Record<string, number> = {};
      if (activePartners.length > 0) {
        const base = Math.floor((100 / activePartners.length) * 10) / 10;
        activePartners.forEach((p, idx) => {
          equalDefault[p.id] =
            idx === activePartners.length - 1
              ? Math.round((100 - base * (activePartners.length - 1)) * 10) / 10
              : base;
        });
      }
      setCustomShares(equalDefault);
      setCustomActivateNow(false);
    }
    setCustomError('');
    setRuleDrawerOpen(true);
  };

  const customManualSum = useMemo(
    () =>
      activePartners.reduce((sum, p) => sum + Math.max(0, Number(customShares[p.id] || 0)), 0),
    [activePartners, customShares]
  );

  const handleSaveCustomRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = customName.trim();
    if (!cleanName) {
      setCustomError('নিয়মের নাম লিখুন');
      return;
    }

    setSavingCustom(true);
    setCustomError('');
    try {
      const nowISO = new Date().toISOString();
      const ruleId = editingRule?.id || createAccountingId('rule');
      const payload: AccountingProfitRule = {
        id: ruleId,
        name: cleanName,
        ruleType: customType,
        isBuiltIn: editingRule?.isBuiltIn ?? false,
        isActive: editingRule?.isActive ?? false,
        investmentWeight: customType === 'combined' ? customInvWeight : undefined,
        workWeight: customType === 'combined' ? 100 - customInvWeight : undefined,
        partnerShares:
          customType === 'work' || customType === 'fixed' || customType === 'combined'
            ? customShares
            : undefined,
        createdBy: editingRule?.createdBy || staffName,
        createdAt: editingRule?.createdAt || nowISO,
        updatedAt: nowISO,
        updatedBy: staffName,
      };
      await onSaveRule(payload, Boolean(editingRule));
      if (customActivateNow) {
        await onActivateRule(ruleId);
      }
      setRuleDrawerOpen(false);
    } catch {
      setCustomError('সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন');
    } finally {
      setSavingCustom(false);
    }
  };

  const handleRecordDistribution = async () => {
    if (!evaluation.isValidPercentSum || calcResult.allocations.length === 0) return;
    setSavingDist(true);
    setDistSavedBanner(false);
    try {
      const nowISO = new Date().toISOString();
      const dist: AccountingDistribution = {
        id: createAccountingId('dist'),
        date: distDate || getTodayDhakaYmd(),
        periodLabel: range.labelBn,
        periodPreset: range.preset,
        ruleId: previewRule.id,
        ruleName: previewRule.name,
        totalProfitPool: calcResult.profitPool,
        roundingRemainder: calcResult.roundingRemainder,
        allocations: calcResult.allocations.map((a) => ({
          partnerId: a.partnerId,
          partnerName: a.partnerName,
          sharePercent: Math.round(a.sharePercent * 100) / 100,
          amount: a.roundedAmount,
        })),
        note: distNote.trim() || undefined,
        createdBy: staffName,
        createdByEmail: staffEmail,
        createdAt: nowISO,
      };
      await onSaveDistribution(dist);
      setDistNote('');
      setDistSavedBanner(true);
      setTimeout(() => setDistSavedBanner(false), 3500);
    } finally {
      setSavingDist(false);
    }
  };

  const handleConfirmDeleteRule = async () => {
    if (!deleteRuleTarget) return;
    setDeleting(true);
    try {
      const wasActive = deleteRuleTarget.isActive;
      await onDeleteRule(deleteRuleTarget);
      if (wasActive && rules.length > 0) {
        const fallback = rules.find((r) => r.id !== deleteRuleTarget.id);
        if (fallback) await onActivateRule(fallback.id);
      }
      setDeleteRuleTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmDeleteDist = async () => {
    if (!deleteDistTarget) return;
    setDeleting(true);
    try {
      await onDeleteDistribution(deleteDistTarget);
      setDeleteDistTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const needsInlineConfig =
    activeRule.ruleType === 'work' ||
    activeRule.ruleType === 'fixed' ||
    activeRule.ruleType === 'combined';

  return (
    <div className="space-y-5">
      {/* 1. ACTIVE RULE PICKER */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Scale className="w-4 h-4" />
            </div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              সক্রিয় লাভ ভাগের নিয়ম নির্বাচন
            </h3>
          </div>

          <button
            type="button"
            onClick={() => openCustomRuleDrawer()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-teal-800 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            কাস্টম নিয়ম যোগ
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {rules.map((rule) => {
            const isSelected = rule.id === activeRule.id;
            const isBusy = activatingId === rule.id;
            return (
              <div
                key={rule.id}
                onClick={() => handleSelectActiveRule(rule.id)}
                role="radio"
                aria-checked={isSelected}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleSelectActiveRule(rule.id);
                  }
                }}
                className={`rounded-xl border p-3.5 transition-all cursor-pointer flex items-start justify-between gap-2 ${
                  isSelected
                    ? 'border-[#0F766E] bg-teal-50/70 ring-2 ring-[#0F766E]/15'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div
                    className={`w-4 h-4 mt-0.5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                      isSelected ? 'border-[#0F766E]' : 'border-slate-300'
                    }`}
                  >
                    {isSelected && <div className="w-2 h-2 rounded-full bg-[#0F766E]" />}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                      {rule.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {RULE_TYPE_LABELS[rule.ruleType]}
                      </span>
                      {rule.ruleType === 'combined' && (
                        <span className="text-[10px] font-bold text-indigo-700 tabular-nums">
                          {toBanglaNum(rule.investmentWeight ?? 70)}/
                          {toBanglaNum(rule.workWeight ?? 30)}
                        </span>
                      )}
                      {isSelected && (
                        <span className="text-[10px] font-extrabold text-[#0F766E]">সক্রিয়</span>
                      )}
                      {isBusy && (
                        <span className="text-[10px] font-bold text-slate-400">সক্রিয় হচ্ছে...</span>
                      )}
                    </div>
                  </div>
                </div>

                {!rule.isBuiltIn && (
                  <div
                    className="flex items-center gap-0.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => openCustomRuleDrawer(rule)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-[#0F766E] hover:bg-white cursor-pointer"
                      title="সম্পাদনা"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteRuleTarget(rule)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-white cursor-pointer"
                      title="মুছুন"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Inline Rule Configurator for Work / Combined / Fixed */}
        {needsInlineConfig && (
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-900">
                <Sliders className="w-4 h-4 text-indigo-600" />
                <span>{activeRule.name} — অংশ সেটিংস</span>
              </div>
              <button
                type="button"
                onClick={handleSaveActiveRuleConfig}
                disabled={savingActiveConfig}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                {savingActiveConfig ? 'সংরক্ষণ হচ্ছে...' : 'নিয়ম সংরক্ষণ'}
              </button>
            </div>

            {activeRule.ruleType === 'combined' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white rounded-xl p-3 border border-indigo-100">
                <div>
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700 mb-1.5">
                    <span>ইনভেস্টমেন্ট ওজন</span>
                    <span className="text-[#0F766E] tabular-nums">
                      {formatPercentBn(draftInvWeight)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={draftInvWeight}
                    onChange={(e) => setDraftInvWeight(Number(e.target.value))}
                    className="w-full accent-[#0F766E]"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700 mb-1.5">
                    <span>কাজের ওজন</span>
                    <span className="text-indigo-700 tabular-nums">
                      {formatPercentBn(100 - draftInvWeight)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden mt-3">
                    <div
                      className="h-full bg-indigo-500 rounded-full"
                      style={{ width: `${100 - draftInvWeight}%` }}
                    />
                  </div>
                </div>
              </div>
            )}

            {activePartners.length === 0 ? (
              <div className="text-xs font-semibold text-slate-500">
                আগে সক্রিয় পার্টনার যোগ করুন।
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                  <span>
                    {activeRule.ruleType === 'fixed'
                      ? 'প্রতি পার্টনারের ফিক্সড %'
                      : 'প্রতি পার্টনারের কাজের %'}
                  </span>
                  <span
                    className={`tabular-nums px-2 py-0.5 rounded-md ${
                      Math.abs(manualSharesSum - 100) <= 0.01
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    মোট: {formatPercentBn(manualSharesSum)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {activePartners.map((p) => (
                    <div
                      key={p.id}
                      className="bg-white rounded-xl border border-slate-200 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="text-xs font-bold text-slate-800 truncate">{p.name}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          value={draftShares[p.id] ?? 0}
                          onChange={(e) =>
                            setDraftShares((prev) => ({
                              ...prev,
                              [p.id]: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="w-16 px-2 py-1 rounded-lg border border-slate-200 text-right text-xs font-extrabold text-slate-900 focus:outline-none focus:border-indigo-500"
                        />
                        <span className="text-xs font-bold text-slate-500">%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Validation Warning Banner */}
        {!evaluation.isValidPercentSum && evaluation.validationWarningBn && (
          <div className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs font-bold text-amber-900">
            <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0" />
            <span>{evaluation.validationWarningBn}</span>
          </div>
        )}
      </div>

      {/* 2. PROFIT SPLIT CALCULATOR ("লাভ ভাগের হিসাব") + RECORD DISTRIBUTION */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center">
              <Calculator className="w-4 h-4" />
            </div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              লাভ ভাগের হিসাব
            </h3>
          </div>

          <button
            type="button"
            onClick={() => setCalcAmountInput(String(Math.round(periodNetProfit)))}
            className="px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-[#0F766E] text-xs font-bold transition-colors cursor-pointer"
          >
            এই সময়ের নেট লাভ ব্যবহার করুন ({formatTakaBn(periodNetProfit)})
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              বণ্টনযোগ্য লাভের পরিমাণ (৳)
            </label>
            <input
              type="number"
              step="any"
              value={calcAmountInput}
              onChange={(e) => {
                setHasManualCalcAmount(true);
                setCalcAmountInput(e.target.value);
              }}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base font-extrabold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">বণ্টনের তারিখ</label>
            <input
              type="date"
              value={distDate}
              onChange={(e) => setDistDate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">নোট (ঐচ্ছিক)</label>
            <input
              type="text"
              value={distNote}
              onChange={(e) => setDistNote(e.target.value)}
              placeholder="যেমন: নগদ / ব্যাংক বণ্টন"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
            />
          </div>
        </div>

        {/* Live Split Result Table */}
        {calcResult.allocations.length === 0 ? (
          <div className="py-8 text-center text-xs font-semibold text-slate-400">
            হিসাব দেখার জন্য সক্রিয় পার্টনার যোগ করুন
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200/80 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] font-bold text-slate-500">
                    <th className="py-2.5 px-3.5">পার্টনার</th>
                    <th className="py-2.5 px-3 text-right">শেয়ার %</th>
                    <th className="py-2.5 px-3 text-right">সঠিক হিসাব</th>
                    <th className="py-2.5 px-3.5 text-right">প্রদেয় (৳)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {calcResult.allocations.map((a) => (
                    <tr key={a.partnerId} className="bg-white">
                      <td className="py-3 px-3.5 font-extrabold text-slate-900">{a.partnerName}</td>
                      <td className="py-3 px-3 text-right font-bold text-indigo-700 tabular-nums">
                        {formatPercentBn(a.sharePercent)}
                      </td>
                      <td className="py-3 px-3 text-right font-semibold text-slate-500 tabular-nums">
                        ৳{toBanglaNum(a.exactAmount.toFixed(2))}
                      </td>
                      <td className="py-3 px-3.5 text-right font-extrabold text-[#0F766E] tabular-nums">
                        {formatTakaBn(a.roundedAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-teal-50/60 border-t border-slate-200 font-extrabold text-slate-900">
                    <td className="py-2.5 px-3.5">মোট বণ্টন</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatPercentBn(evaluation.totalAssignedPercent)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-600 tabular-nums">
                      {formatTakaBn(calcResult.profitPool)}
                    </td>
                    <td className="py-2.5 px-3.5 text-right text-[#0F766E] tabular-nums">
                      {formatTakaBn(calcResult.totalAllocated)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {calcResult.roundingRemainder !== 0 && (
              <div className="px-3.5 py-2 bg-amber-50/70 border-t border-amber-200/70 flex items-center justify-between text-xs font-bold text-amber-900">
                <span>রাউন্ডিং অবশিষ্ট</span>
                <span className="tabular-nums">
                  ৳{toBanglaNum(calcResult.roundingRemainder.toFixed(2))}
                </span>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          {distSavedBanner ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
              লাভ বণ্টন সংরক্ষিত হয়েছে
            </span>
          ) : (
            <span className="text-xs font-semibold text-slate-500">
              নিয়ম: <strong className="text-slate-800">{previewRule.name}</strong> · সময়কাল:{' '}
              <strong className="text-slate-800">{range.labelBn}</strong>
            </span>
          )}

          <button
            type="button"
            disabled={!evaluation.isValidPercentSum || calcResult.allocations.length === 0 || savingDist}
            onClick={handleRecordDistribution}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F766E] hover:bg-teal-800 text-white text-xs font-bold disabled:opacity-45 transition-colors cursor-pointer"
          >
            <Award className="w-4 h-4" />
            {savingDist ? 'সংরক্ষণ হচ্ছে...' : 'বণ্টন সংরক্ষণ'}
          </button>
        </div>
      </div>

      {/* 3. RECORDED DISTRIBUTIONS HISTORY */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
            <History className="w-4 h-4" />
          </div>
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
            সংরক্ষিত লাভ বণ্টন ইতিহাস ({toBanglaNum(distributions.length)})
          </h3>
        </div>

        {distributions.length === 0 ? (
          <div className="p-8 text-center text-xs font-semibold text-slate-400">
            এখনো কোনো লাভ বণ্টন সংরক্ষণ করা হয়নি
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {distributions.map((dist) => (
              <div key={dist.id} className="p-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {dist.periodLabel} · {dist.ruleName}
                    </div>
                    <div className="text-xs font-semibold text-slate-500 mt-0.5">
                      {formatBanglaDate(dist.date)} · রেকর্ড: {dist.createdBy}
                    </div>
                    {dist.note && <p className="text-xs text-slate-600 mt-1">{dist.note}</p>}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold text-[#0F766E] tabular-nums">
                      {formatTakaBn(dist.totalProfitPool)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDeleteDistTarget(dist)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="মুছুন"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(dist.allocations || []).map((al) => (
                    <span
                      key={al.partnerId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200/70 text-xs font-bold text-slate-700 tabular-nums"
                    >
                      <span>{al.partnerName}:</span>
                      <span className="text-[#0F766E]">{formatTakaBn(al.amount)}</span>
                      <span className="text-[10px] text-slate-500">
                        ({formatPercentBn(al.sharePercent)})
                      </span>
                    </span>
                  ))}
                  {dist.roundingRemainder !== 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800 tabular-nums">
                      অবশিষ্ট: ৳{toBanglaNum(dist.roundingRemainder.toFixed(2))}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Custom Rule Add/Edit Drawer */}
      {ruleDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
          <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {editingRule ? 'কাস্টম নিয়ম সম্পাদনা' : 'নতুন কাস্টম নিয়ম'}
              </h3>
              <button
                type="button"
                onClick={() => setRuleDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomRule} className="flex-1 overflow-y-auto p-5 space-y-4">
              {customError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
                  {customError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  নিয়মের নাম *
                </label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="যেমন: ঈদ সিজন ৬০/৪০ নিয়ম"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  নিয়মের ধরন *
                </label>
                <select
                  value={customType}
                  onChange={(e) => setCustomType(e.target.value as AccountingProfitRuleType)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                >
                  <option value="investment">ইনভেস্টমেন্ট অনুযায়ী</option>
                  <option value="work">কাজ অনুযায়ী</option>
                  <option value="combined">ইনভেস্টমেন্ট + কাজ</option>
                  <option value="fixed">ফিক্সড %</option>
                </select>
              </div>

              {customType === 'combined' && (
                <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                    <span>ইনভেস্টমেন্ট: {formatPercentBn(customInvWeight)}</span>
                    <span>কাজ: {formatPercentBn(100 - customInvWeight)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={customInvWeight}
                    onChange={(e) => setCustomInvWeight(Number(e.target.value))}
                    className="w-full accent-[#0F766E]"
                  />
                </div>
              )}

              {(customType === 'work' || customType === 'fixed' || customType === 'combined') && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                    <span>
                      {customType === 'fixed'
                        ? 'পার্টনারদের ফিক্সড %'
                        : 'পার্টনারদের কাজের %'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md tabular-nums ${
                        Math.abs(customManualSum - 100) <= 0.01
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      মোট: {formatPercentBn(customManualSum)}
                    </span>
                  </div>
                  {activePartners.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2"
                    >
                      <span className="text-xs font-bold text-slate-800 truncate">{p.name}</span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          value={customShares[p.id] ?? 0}
                          onChange={(e) =>
                            setCustomShares((prev) => ({
                              ...prev,
                              [p.id]: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="w-16 px-2 py-1 rounded-lg border border-slate-200 text-right text-xs font-extrabold text-slate-900"
                        />
                        <span className="text-xs font-bold text-slate-500">%</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={customActivateNow}
                  onChange={(e) => setCustomActivateNow(e.target.checked)}
                  className="rounded border-slate-300 accent-[#0F766E]"
                />
                সংরক্ষণের সাথে সাথে সক্রিয় করুন
              </label>

              <div className="pt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRuleDrawerOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingCustom}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-teal-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  {savingCustom ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Rule Modal */}
      {deleteRuleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[1px]">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-extrabold text-slate-900">
                  কাস্টম নিয়ম মুছে ফেলতে চান?
                </h4>
                <p className="text-xs text-slate-600 mt-1">
                  <strong>{deleteRuleTarget.name}</strong> মুছে ফেলা হবে।
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteRuleTarget(null)}
                disabled={deleting}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteRule}
                disabled={deleting}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'মুছে ফেলা হচ্ছে...' : 'হ্যাঁ, মুছে ফেলুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Distribution Modal */}
      {deleteDistTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[1px]">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-extrabold text-slate-900">
                  বণ্টন রেকর্ড মুছে ফেলতে চান?
                </h4>
                <p className="text-xs text-slate-600 mt-1">
                  {deleteDistTarget.periodLabel} —{' '}
                  {formatTakaBn(deleteDistTarget.totalProfitPool)} (
                  {formatBanglaDate(deleteDistTarget.date)})
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteDistTarget(null)}
                disabled={deleting}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteDist}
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
