import React, { useMemo, useRef, useState } from 'react';
import {
  Plus,
  Trash2,
  Copy,
  Check,
  Printer,
  RotateCcw,
  Sparkles,
  ArrowRight,
  Scale,
  Package,
  Truck,
  Calculator,
  GitCompareArrows,
  Target,
  AlertTriangle,
  CheckCircle2,
  Pencil,
  Undo2,
  Layers,
  X,
  ChevronDown,
} from 'lucide-react';
import type { Product } from '../../types';
import { MARGIN_MAX, MARGIN_MIN, toBanglaDigits } from './SellingPriceCalculator';
import {
  LOT_UNIT_PRESETS,
  compareTwoLots,
  computeMultiLot,
  computeSingleLot,
  formatInputDecimalValue,
  formatMoneyPaisa,
  formatMoneyWhole,
  formatNumberClean,
  printMultiLotSheet,
  printSingleLotSheet,
  type LotAllocationBasis,
  type LotCostRowInput,
  type LotUnitPreset,
  type MultiLotInputState,
  type MultiLotProductRowInput,
  type SingleLotComputation,
  type SingleLotInputState,
} from '../../utils/lotCostEngine';

interface LotCostCalculatorProps {
  products: Product[];
  isBn: boolean;
  isActiveTab?: boolean;
  onSendPerUnitCostToMain: (perUnitCost: number, labelNote?: string) => void;
}

const makeRowId = () => `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export function createSampleSingleLot(): SingleLotInputState {
  return {
    sourceName: '',
    memoNumber: '',
    unitPreset: 'পিস',
    customUnit: '',
    entryMode: 'direct',
    quantity: '2000',
    cartonCount: '20',
    unitsPerCarton: '100',
    totalPurchasePrice: '20000',
    wholesaleDiscountPercent: '',
    hasSecondBatch: false,
    secondBatchQuantity: '',
    secondBatchPurchasePrice: '',
    costRows: [{ id: 'fare-1', label: 'গাড়ি ভাড়া / পরিবহন', amount: '700' }],
    wastagePercent: '',
    targetMarginPercent: 25,
    sellingPriceInput: '',
    isSellingPriceManual: false,
    reverseTargetPrice: '',
    reverseTargetMargin: '',
    manualOverrides: {},
  };
}

export function createEmptySingleLot(): SingleLotInputState {
  return {
    sourceName: '',
    memoNumber: '',
    unitPreset: 'পিস',
    customUnit: '',
    entryMode: 'direct',
    quantity: '',
    cartonCount: '',
    unitsPerCarton: '',
    totalPurchasePrice: '',
    wholesaleDiscountPercent: '',
    hasSecondBatch: false,
    secondBatchQuantity: '',
    secondBatchPurchasePrice: '',
    costRows: [{ id: makeRowId(), label: 'গাড়ি ভাড়া / পরিবহন', amount: '' }],
    wastagePercent: '',
    targetMarginPercent: 25,
    sellingPriceInput: '',
    isSellingPriceManual: false,
    reverseTargetPrice: '',
    reverseTargetMargin: '',
    manualOverrides: {},
  };
}

export function createSampleMultiLot(): MultiLotInputState {
  return {
    sourceName: '',
    memoNumber: '',
    allocationBasis: 'weight',
    costRows: [
      { id: 'mfare-1', label: 'গাড়ি ভাড়া / পরিবহন', amount: '1200' },
      { id: 'mlabor-1', label: 'লেবার খরচ', amount: '300' },
    ],
    wastagePercent: '',
    targetMarginPercent: 25,
    rows: [
      {
        id: 'mprod-1',
        selectedProductId: '',
        name: 'পণ্য ক (টি-শার্ট)',
        quantity: '100',
        unitPreset: 'পিস',
        customUnit: '',
        totalPurchasePrice: '18000',
        weightPerUnitKg: '0.3',
        volumePerUnit: '1',
        volumeUnitLabel: 'সিএফটি',
        manualOverrides: {},
      },
      {
        id: 'mprod-2',
        selectedProductId: '',
        name: 'পণ্য খ (জিন্স)',
        quantity: '50',
        unitPreset: 'পিস',
        customUnit: '',
        totalPurchasePrice: '22500',
        weightPerUnitKg: '0.6',
        volumePerUnit: '2',
        volumeUnitLabel: 'সিএফটি',
        manualOverrides: {},
      },
    ],
  };
}

export function createEmptyMultiRow(idx: number): MultiLotProductRowInput {
  return {
    id: makeRowId(),
    selectedProductId: '',
    name: '',
    quantity: '',
    unitPreset: 'পিস',
    customUnit: '',
    totalPurchasePrice: '',
    weightPerUnitKg: '',
    volumePerUnit: '',
    volumeUnitLabel: idx === 0 ? 'সিএফটি' : 'সিএফটি',
    manualOverrides: {},
  };
}

export function createEmptyMultiLot(): MultiLotInputState {
  return {
    sourceName: '',
    memoNumber: '',
    allocationBasis: 'quantity',
    costRows: [{ id: makeRowId(), label: 'গাড়ি ভাড়া / পরিবহন', amount: '' }],
    wastagePercent: '',
    targetMarginPercent: 25,
    rows: [createEmptyMultiRow(0), createEmptyMultiRow(1)],
  };
}

const fmtPaisa = (val: number, isBn: boolean) =>
  toBanglaDigits(formatMoneyPaisa(val), isBn);

const fmtWhole = (val: number, isBn: boolean) =>
  toBanglaDigits(formatMoneyWhole(val), isBn);

const fmtClean = (val: number, maxDecimals = 2, isBn = true) =>
  toBanglaDigits(formatNumberClean(val, maxDecimals), isBn);

const fmtPct = (val: number, decimals = 1, isBn = true) =>
  `${toBanglaDigits(val.toFixed(decimals), isBn)}%`;

const getZeroMoney = (isBn: boolean) => (isBn ? '৳০' : '৳0');

const scrollToElementById = (id: string) => {
  if (typeof document === 'undefined') return;
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const LotCostCalculator: React.FC<LotCostCalculatorProps> = ({
  products,
  isBn,
  isActiveTab = true,
  onSendPerUnitCostToMain,
}) => {
  const [lotMode, setLotMode] = useState<'single' | 'multi'>('single');

  // (§5) ZERO-DEFAULT: every field starts blank / ০; sample loads ONLY on click
  const [lotA, setLotA] = useState<SingleLotInputState>(() => createEmptySingleLot());
  const [isLotASample, setIsLotASample] = useState<boolean>(false);

  const [showCompareLotB, setShowCompareLotB] = useState<boolean>(false);
  const [lotB, setLotB] = useState<SingleLotInputState>(() => createEmptySingleLot());
  const [isLotBSample, setIsLotBSample] = useState<boolean>(false);

  // Multi-product lot state — ZERO-DEFAULT
  const [multiLot, setMultiLot] = useState<MultiLotInputState>(() => createEmptyMultiLot());
  const [isMultiSample, setIsMultiSample] = useState<boolean>(false);
  const [multiMarginText, setMultiMarginText] = useState<string>('');
  const [multiMarginNotice, setMultiMarginNotice] = useState<string | null>(null);
  const [copiedMulti, setCopiedMulti] = useState<boolean>(false);
  const multiCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Wrapped state updaters: ANY user edit immediately dismisses the নমুনা chip
  const updateLotA: React.Dispatch<React.SetStateAction<SingleLotInputState>> = (updater) => {
    setIsLotASample(false);
    setLotA(updater);
  };

  const updateLotB: React.Dispatch<React.SetStateAction<SingleLotInputState>> = (updater) => {
    setIsLotBSample(false);
    setLotB(updater);
  };

  const updateMultiLot: React.Dispatch<React.SetStateAction<MultiLotInputState>> = (updater) => {
    setIsMultiSample(false);
    setMultiLot(updater);
  };

  const compA = useMemo(() => computeSingleLot(lotA), [lotA]);
  const compB = useMemo(
    () => (showCompareLotB ? computeSingleLot(lotB) : null),
    [lotB, showCompareLotB]
  );
  const comparison = useMemo(
    () => (compB ? compareTwoLots(compA, compB) : null),
    [compA, compB]
  );

  const multiComp = useMemo(() => computeMultiLot(multiLot), [multiLot]);
  const zeroMoney = getZeroMoney(isBn);

  const handleLoadSampleLotA = () => {
    setLotA(createSampleSingleLot());
    setIsLotASample(true);
  };

  const handleResetLotA = () => {
    setLotA(createEmptySingleLot());
    setIsLotASample(false);
  };

  const handleLoadSampleLotB = () => {
    setLotB({
      ...createSampleSingleLot(),
      totalPurchasePrice: '19000',
      costRows: [{ id: makeRowId(), label: 'গাড়ি ভাড়া / পরিবহন', amount: '900' }],
    });
    setIsLotBSample(true);
  };

  const handleResetLotB = () => {
    setLotB(createEmptySingleLot());
    setIsLotBSample(false);
  };

  const handleLoadSampleMulti = () => {
    setMultiLot(createSampleMultiLot());
    setMultiMarginText('25');
    setMultiMarginNotice(null);
    setIsMultiSample(true);
  };

  const handleResetMulti = () => {
    setMultiLot(createEmptyMultiLot());
    setMultiMarginText('');
    setMultiMarginNotice(null);
    setIsMultiSample(false);
  };

  const handleMultiMarginChange = (raw: string) => {
    setIsMultiSample(false);
    setMultiMarginText(raw);
    const trimmed = raw.trim();
    if (trimmed === '') {
      setMultiMarginNotice(null);
      setMultiLot((p) => ({ ...p, targetMarginPercent: 25 }));
      return;
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num)) {
      setMultiMarginNotice(
        `সঠিক সংখ্যা লিখুন — সীমা ${toBanglaDigits(MARGIN_MIN, isBn)}%–${toBanglaDigits(MARGIN_MAX, isBn)}%।`
      );
      return;
    }
    if (num > MARGIN_MAX) {
      setMultiMarginText(String(MARGIN_MAX));
      setMultiLot((p) => ({ ...p, targetMarginPercent: MARGIN_MAX }));
      setMultiMarginNotice(
        `${toBanglaDigits(num, isBn)}% থেকে সর্বোচ্চ ${toBanglaDigits(MARGIN_MAX, isBn)}%-এ সীমাবদ্ধ করা হয়েছে।`
      );
      return;
    }
    if (num < MARGIN_MIN) {
      setMultiLot((p) => ({ ...p, targetMarginPercent: MARGIN_MIN }));
      setMultiMarginNotice(
        `${toBanglaDigits(num, isBn)}% সীমার নিচে — সর্বনিম্ন ${toBanglaDigits(MARGIN_MIN, isBn)}% ব্যবহৃত হচ্ছে।`
      );
      return;
    }
    setMultiMarginNotice(null);
    setMultiLot((p) => ({ ...p, targetMarginPercent: num }));
  };

  const handleCopyMultiSummary = async () => {
    const basisLabel =
      multiComp.allocationBasis === 'quantity'
        ? 'পরিমাণ অনুযায়ী'
        : multiComp.allocationBasis === 'weight'
        ? 'ওজন অনুযায়ী'
        : 'জায়গা / স্টোরেজ অনুযায়ী';

    const lines: string[] = [
      'একাধিক পণ্য লট হিসাব (BDT)',
      multiLot.sourceName.trim() ? `পাইকার / সোর্স: ${multiLot.sourceName.trim()}` : '',
      multiLot.memoNumber.trim() ? `মেমো নম্বর: ${multiLot.memoNumber.trim()}` : '',
      `বণ্টনের ভিত্তি: ${basisLabel} · মোট অতিরিক্ত খরচ: ${fmtWhole(multiComp.totalExtraCosts, isBn)}`,
      '',
      ...multiComp.rows.map((r) => {
        const pu = r.purchasePerUnit !== null ? fmtPaisa(r.purchasePerUnit, isBn) : '—';
        const br = r.bringingPerUnit !== null ? fmtPaisa(r.bringingPerUnit, isBn) : '—';
        const tot = r.totalPerUnit !== null ? fmtPaisa(r.totalPerUnit, isBn) : '—';
        const sell = r.proposedSellingPrice !== null ? fmtPaisa(r.proposedSellingPrice, isBn) : '—';
        const prof = r.profitPerUnit !== null ? fmtPaisa(r.profitPerUnit, isBn) : '—';
        return `${r.name} (${fmtClean(r.quantity, 2, isBn)} ${r.unitLabel}) — ক্রয়: ${pu}, আনার খরচ: ${br}, মোট খরচ: ${tot}, প্রস্তাবিত দাম (${toBanglaDigits(multiComp.safeMargin, isBn)}%): ${sell}, লাভ: ${prof}`;
      }),
      '',
      `শেয়ারের যোগফল: ${fmtPct(multiComp.sumOfSharesPercent, 1, isBn)} · বণ্টিত খরচ: ${fmtPaisa(multiComp.sumOfAllocatedExtra, isBn)}`,
    ].filter(Boolean);

    const ok = await copyTextSafe(lines.join('\n'));
    if (ok) {
      setCopiedMulti(true);
      if (multiCopyTimerRef.current) clearTimeout(multiCopyTimerRef.current);
      multiCopyTimerRef.current = setTimeout(() => setCopiedMulti(false), 2400);
    }
  };

  // Proportional bar metrics for Lot A vs Lot B comparison (§4)
  const comparisonBars = useMemo(() => {
    if (!comparison) {
      return { barAPct: 0, barBPct: 0 };
    }
    const maxCost = Math.max(comparison.lotAUnitCost, comparison.lotBUnitCost, 0.0001);
    return {
      barAPct: Math.min(100, (comparison.lotAUnitCost / maxCost) * 100),
      barBPct: Math.min(100, (comparison.lotBUnitCost / maxCost) * 100),
    };
  }, [comparison]);

  const multiHasAnyData =
    multiComp.totalPurchasePool > 0 ||
    multiComp.totalExtraCosts > 0 ||
    multiComp.rows.some((r) => r.hasValidQuantity);

  return (
    <div className="space-y-4 overflow-x-clip">
      {/* (§3) Redesigned Single / Multi Selectable Mode Cards + Compare Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="radiogroup"
          aria-label={isBn ? 'লট মোড নির্বাচন' : 'Lot Mode'}
          className="grid grid-cols-2 gap-2.5 w-full sm:w-fit"
        >
          <button
            type="button"
            role="radio"
            aria-checked={lotMode === 'single'}
            data-testid="lot-mode-single"
            onClick={() => setLotMode('single')}
            className={`min-h-[56px] px-3.5 sm:px-5 py-2.5 rounded-2xl flex items-center justify-between gap-2.5 transition-all cursor-pointer ${
              lotMode === 'single'
                ? 'border-2 border-[#0F766E] bg-[#0F766E]/[0.07] text-[#0F766E] dark:text-[#5EEAD4] shadow-2xs'
                : 'border border-[#E6DFD1] dark:border-[#342E25] bg-white dark:bg-[#1C1A17] text-slate-700 dark:text-slate-300 hover:border-[#0F766E]/50'
            }`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  lotMode === 'single'
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-[#F5F0E4] dark:bg-[#26221C] text-slate-600 dark:text-slate-300'
                }`}
              >
                <Package className="w-4 h-4" />
              </span>
              <span className="text-sm font-extrabold truncate">
                {isBn ? 'একটি পণ্য' : 'Single Product'}
              </span>
            </span>
            {lotMode === 'single' && (
              <span
                aria-hidden="true"
                className="w-5 h-5 rounded-full bg-[#0F766E] text-white inline-flex items-center justify-center shrink-0"
              >
                <Check className="w-3 h-3 stroke-[3]" />
              </span>
            )}
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={lotMode === 'multi'}
            data-testid="lot-mode-multi"
            onClick={() => setLotMode('multi')}
            className={`min-h-[56px] px-3.5 sm:px-5 py-2.5 rounded-2xl flex items-center justify-between gap-2.5 transition-all cursor-pointer ${
              lotMode === 'multi'
                ? 'border-2 border-[#0F766E] bg-[#0F766E]/[0.07] text-[#0F766E] dark:text-[#5EEAD4] shadow-2xs'
                : 'border border-[#E6DFD1] dark:border-[#342E25] bg-white dark:bg-[#1C1A17] text-slate-700 dark:text-slate-300 hover:border-[#0F766E]/50'
            }`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  lotMode === 'multi'
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-[#F5F0E4] dark:bg-[#26221C] text-slate-600 dark:text-slate-300'
                }`}
              >
                <Layers className="w-4 h-4" />
              </span>
              <span className="text-sm font-extrabold truncate">
                {isBn ? 'একাধিক পণ্য' : 'Multi-Product'}
              </span>
            </span>
            {lotMode === 'multi' && (
              <span
                aria-hidden="true"
                className="w-5 h-5 rounded-full bg-[#0F766E] text-white inline-flex items-center justify-center shrink-0"
              >
                <Check className="w-3 h-3 stroke-[3]" />
              </span>
            )}
          </button>
        </div>

        {/* Add Second Lot for Comparison (Single mode only — Lot B starts empty, NEVER pre-filled) */}
        {lotMode === 'single' && (
          <div className="flex items-center gap-2 flex-wrap">
            {!showCompareLotB ? (
              <button
                type="button"
                onClick={() => {
                  setLotB((prev) => ({
                    ...prev,
                    unitPreset: lotA.unitPreset,
                    customUnit: lotA.customUnit,
                  }));
                  setShowCompareLotB(true);
                }}
                className="w-full sm:w-auto min-h-[46px] px-4 py-2 rounded-xl border border-[#0F766E] bg-white dark:bg-[#1D1A16] text-[#0F766E] dark:text-[#5EEAD4] hover:bg-[#0F766E]/10 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                <GitCompareArrows className="w-4 h-4 shrink-0" />
                <span>{isBn ? 'লট ক বনাম লট খ তুলনা' : 'Compare Lot A vs Lot B'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowCompareLotB(false)}
                className="w-full sm:w-auto min-h-[46px] px-4 py-2 rounded-xl border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                <X className="w-4 h-4 shrink-0" />
                <span>{isBn ? 'লট খ সরান' : 'Remove Lot B'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* SINGLE PRODUCT LOT MODE (with optional §4 Lot A vs Lot B comparison) */}
      {lotMode === 'single' && (
        <div className="space-y-5">
          {showCompareLotB && compB ? (
            <>
              {/* Desktop: side-by-side with centered circular VS badge; Mobile: stacked Lot A → VS → Lot B */}
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-4 items-start">
                <SingleLotPanel
                  title={isBn ? 'লট ক' : 'Lot A'}
                  accentVariant="lotA"
                  compactCompare
                  resultsAnchorId="lot-a-results"
                  isSample={isLotASample}
                  badgeCheaper={
                    comparison && comparison.cheaperLot === 'A'
                      ? isBn
                        ? 'সস্তা'
                        : 'Cheaper'
                      : null
                  }
                  state={lotA}
                  comp={compA}
                  isBn={isBn}
                  onChange={updateLotA}
                  onLoadSample={handleLoadSampleLotA}
                  onReset={handleResetLotA}
                  onSendToMain={(cost) => onSendPerUnitCostToMain(cost, 'লট ক')}
                />

                {/* Centered Circular VS Badge */}
                <div className="flex items-center justify-center py-1 lg:py-0 lg:pt-20">
                  <div className="flex lg:flex-col items-center gap-2 w-full lg:w-auto">
                    <span className="h-px flex-1 lg:hidden bg-[#DFD7C5] dark:bg-[#342E25]" />
                    <span
                      data-testid="lot-vs-badge"
                      className="w-10 h-10 lg:w-11 lg:h-11 rounded-full bg-white dark:bg-[#1C1A17] border-2 border-[#DFD7C5] dark:border-[#3A342B] shadow-sm text-xs font-black tracking-wider text-slate-700 dark:text-slate-200 inline-flex items-center justify-center shrink-0"
                    >
                      VS
                    </span>
                    <span className="h-px flex-1 lg:hidden bg-[#DFD7C5] dark:bg-[#342E25]" />
                  </div>
                </div>

                <SingleLotPanel
                  title={isBn ? 'লট খ' : 'Lot B'}
                  accentVariant="lotB"
                  compactCompare
                  resultsAnchorId="lot-b-results"
                  isSample={isLotBSample}
                  badgeCheaper={
                    comparison && comparison.cheaperLot === 'B'
                      ? isBn
                        ? 'সস্তা'
                        : 'Cheaper'
                      : null
                  }
                  state={lotB}
                  comp={compB}
                  isBn={isBn}
                  onChange={updateLotB}
                  onLoadSample={handleLoadSampleLotB}
                  onReset={handleResetLotB}
                  onRemovePanel={() => setShowCompareLotB(false)}
                  onSendToMain={(cost) => onSendPerUnitCostToMain(cost, 'লট খ')}
                />
              </div>

              {/* (§4) Visual Verdict Card — Verdict FIRST, Proportional Horizontal Bars UNDERNEATH */}
              <section
                id="lot-comparison-verdict"
                data-testid="lot-comparison-verdict"
                className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#DFD7C5] dark:border-[#2E2A24] shadow-sm p-4 sm:p-5 space-y-4 scroll-mt-16"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <GitCompareArrows className="w-4 h-4 text-[#0F766E]" />
                    <span>{isBn ? 'লট ক বনাম লট খ' : 'Lot A vs Lot B'}</span>
                  </h3>

                  {comparison && (
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-extrabold ${
                        comparison.cheaperLot === 'equal'
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                          : 'bg-[#0F766E] text-white'
                      }`}
                    >
                      {comparison.cheaperLot === 'equal'
                        ? isBn
                          ? 'সমান'
                          : 'Equal'
                        : comparison.cheaperLot === 'A'
                        ? isBn
                          ? 'লট ক সস্তা'
                          : 'Lot A Cheaper'
                        : isBn
                        ? 'লট খ সস্তা'
                        : 'Lot B Cheaper'}
                    </span>
                  )}
                </div>

                {/* VERDICT BLOCK (Top — hidden in zero-state so no false verdict appears) */}
                {comparison && (
                  <div
                    className={`rounded-xl p-3.5 sm:p-4 border ${
                      comparison.cheaperLot === 'equal'
                        ? 'bg-slate-50 dark:bg-[#23201B] border-slate-200 dark:border-[#342E25]'
                        : 'bg-[#0F766E]/[0.06] border-[#0F766E]/30'
                    }`}
                  >
                    {comparison.cheaperLot === 'equal' ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                        <span>{isBn ? 'দুই লটের প্রতি ইউনিট খরচ সমান' : 'Both lots have equal unit cost'}</span>
                        <span className="text-[#0F766E] dark:text-[#5EEAD4]">
                          {fmtPaisa(comparison.lotAUnitCost, isBn)} / {comparison.cheaperLotUnitLabel}
                        </span>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 tabular-nums">
                        <div className="rounded-xl bg-white dark:bg-[#1C1A17] border border-[#E6DFD1] dark:border-[#342E25] px-3.5 py-2.5">
                          <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {isBn
                              ? `প্রতি ${comparison.cheaperLotUnitLabel} পার্থক্য`
                              : `Difference per ${comparison.cheaperLotUnitLabel}`}
                          </span>
                          <span className="text-base sm:text-lg font-extrabold text-[#0F766E] dark:text-[#5EEAD4]">
                            {fmtPaisa(comparison.diffPerUnit, isBn)}{' '}
                            <span className="text-xs font-bold">
                              ({fmtPct(comparison.diffPercent, 2, isBn)} {isBn ? 'কম' : 'less'})
                            </span>
                          </span>
                        </div>
                        <div className="rounded-xl bg-white dark:bg-[#1C1A17] border border-[#E6DFD1] dark:border-[#342E25] px-3.5 py-2.5">
                          <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {isBn
                              ? `পুরো ${fmtClean(comparison.cheaperLotQty, 2, true)} ${comparison.cheaperLotUnitLabel}-এ সাশ্রয়`
                              : `Full-Lot Savings (${fmtClean(comparison.cheaperLotQty, 2, false)} ${comparison.cheaperLotUnitLabel})`}
                          </span>
                          <span className="text-base sm:text-lg font-extrabold text-[#0F766E] dark:text-[#5EEAD4]">
                            {fmtWhole(comparison.savingsOnCheaperLotQty, isBn)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* PROPORTIONAL HORIZONTAL BARS (Underneath — 0% width in zero-state) */}
                <div className="space-y-3.5">
                  {/* Lot A Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#0F766E] text-white font-extrabold shrink-0">
                          {isBn ? 'লট ক' : 'Lot A'}
                        </span>
                        {comparison && comparison.cheaperLot === 'A' && (
                          <span className="px-2 py-0.5 rounded-full bg-[#0F766E]/12 text-[#0F766E] dark:text-[#5EEAD4] font-extrabold text-[11px] shrink-0">
                            {isBn ? 'সস্তা' : 'Cheaper'}
                          </span>
                        )}
                      </div>
                      <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                        {comparison
                          ? `${fmtPaisa(comparison.lotAUnitCost, isBn)} / ${compA.unitLabel}`
                          : compA.finalUnitCostForDownstream !== null
                          ? `${fmtPaisa(compA.finalUnitCostForDownstream, isBn)} / ${compA.unitLabel}`
                          : zeroMoney}
                      </span>
                    </div>
                    <div className="w-full h-3.5 rounded-full bg-[#EFE8D8] dark:bg-[#2A2620] overflow-hidden">
                      <div
                        data-testid="lot-a-compare-bar"
                        style={{ width: `${comparisonBars.barAPct.toFixed(1)}%` }}
                        className={`h-full rounded-full transition-all duration-300 ${
                          !comparison
                            ? 'bg-slate-300'
                            : comparison.cheaperLot === 'A' || comparison.cheaperLot === 'equal'
                            ? 'bg-[#0F766E]'
                            : 'bg-slate-400 dark:bg-slate-500'
                        }`}
                      />
                    </div>
                  </div>

                  {/* Lot B Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#B45309] text-white font-extrabold shrink-0">
                          {isBn ? 'লট খ' : 'Lot B'}
                        </span>
                        {comparison && comparison.cheaperLot === 'B' && (
                          <span className="px-2 py-0.5 rounded-full bg-[#0F766E]/12 text-[#0F766E] dark:text-[#5EEAD4] font-extrabold text-[11px] shrink-0">
                            {isBn ? 'সস্তা' : 'Cheaper'}
                          </span>
                        )}
                      </div>
                      <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                        {comparison
                          ? `${fmtPaisa(comparison.lotBUnitCost, isBn)} / ${compB.unitLabel}`
                          : compB.finalUnitCostForDownstream !== null
                          ? `${fmtPaisa(compB.finalUnitCostForDownstream, isBn)} / ${compB.unitLabel}`
                          : zeroMoney}
                      </span>
                    </div>
                    <div className="w-full h-3.5 rounded-full bg-[#EFE8D8] dark:bg-[#2A2620] overflow-hidden">
                      <div
                        data-testid="lot-b-compare-bar"
                        style={{ width: `${comparisonBars.barBPct.toFixed(1)}%` }}
                        className={`h-full rounded-full transition-all duration-300 ${
                          !comparison
                            ? 'bg-slate-300'
                            : comparison.cheaperLot === 'B'
                            ? 'bg-[#0F766E]'
                            : comparison.cheaperLot === 'equal'
                            ? 'bg-[#B45309]'
                            : 'bg-slate-400 dark:bg-slate-500'
                        }`}
                      />
                    </div>
                  </div>
                </div>
              </section>
            </>
          ) : (
            <SingleLotPanel
              title={isBn ? 'একটি পণ্য লট হিসাব' : 'Single Product Lot'}
              accentVariant="default"
              compactCompare={false}
              resultsAnchorId="lot-a-results"
              isSample={isLotASample}
              badgeCheaper={null}
              state={lotA}
              comp={compA}
              isBn={isBn}
              onChange={updateLotA}
              onLoadSample={handleLoadSampleLotA}
              onReset={handleResetLotA}
              onSendToMain={(cost) => onSendPerUnitCostToMain(cost, 'লট হিসাব')}
            />
          )}
        </div>
      )}

      {/* MULTI-PRODUCT LOT MODE — lg: 55% inputs left, 45% sticky results right */}
      {lotMode === 'multi' && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,55fr)_minmax(0,45fr)] gap-5 items-start">
          {/* LEFT COLUMN: Shared Pool + Product Rows */}
          <div className="space-y-4 min-w-0">
            {/* Shared Pool Card */}
            <section className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#0F766E]" />
                  <span>{isBn ? 'একই লটে একাধিক পণ্য' : 'Multiple Products in One Lot'}</span>
                </h3>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleLoadSampleMulti}
                    className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl border border-[#DFD7C5] bg-white dark:bg-[#23201B] text-slate-800 dark:text-slate-100 hover:border-[#0F766E] hover:text-[#0F766E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>{isBn ? 'নমুনা হিসাব' : 'Sample'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetMulti}
                    className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl border border-[#DFD7C5] bg-white dark:bg-[#23201B] text-slate-600 dark:text-slate-300 hover:text-slate-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{isBn ? 'রিসেট' : 'Reset'}</span>
                  </button>
                </div>
              </div>

              {/* Optional Source & Memo */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    পাইকার / সোর্সের নাম (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={multiLot.sourceName}
                    onChange={(e) => updateMultiLot((p) => ({ ...p, sourceName: e.target.value }))}
                    placeholder="যেমন: চকবাজার পাইকারি মার্কেট"
                    className="w-full min-h-[48px] px-3 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    মেমো নম্বর (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={multiLot.memoNumber}
                    onChange={(e) => updateMultiLot((p) => ({ ...p, memoNumber: e.target.value }))}
                    placeholder="যেমন: MEMO-204"
                    className="w-full min-h-[48px] px-3 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  />
                </div>
              </div>

              {/* Shared Bringing Cost Pool */}
              <CostRowsEditor
                rows={multiLot.costRows}
                validatedRows={multiComp.validatedCostRows}
                totalExtraCosts={multiComp.totalExtraCosts}
                isBn={isBn}
                onChange={(nextRows) => updateMultiLot((p) => ({ ...p, costRows: nextRows }))}
              />

              {/* Allocation Basis + Target Margin + Wastage */}
              <div className="space-y-3 pt-3 border-t border-[#EFE9DC] dark:border-[#2A2620]">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    বণ্টনের ভিত্তি
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'quantity', label: 'পরিমাণ অনুযায়ী' },
                        { id: 'weight', label: 'ওজন অনুযায়ী' },
                        { id: 'volume', label: 'জায়গা / স্টোরেজ' },
                      ] as Array<{ id: LotAllocationBasis; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateMultiLot((p) => ({ ...p, allocationBasis: opt.id }))}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                          multiLot.allocationBasis === opt.id
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-[#FFFDF8] dark:bg-[#23201B] text-slate-700 dark:text-slate-300 border-[#DDD5C4] dark:border-[#38322A] hover:border-[#0F766E]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      টার্গেট মার্জিন % ({toBanglaDigits(MARGIN_MIN, isBn)}–{toBanglaDigits(MARGIN_MAX, isBn)}%)
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={multiMarginText}
                        onChange={(e) => handleMultiMarginChange(e.target.value)}
                        placeholder={isBn ? '০' : '0'}
                        className="w-full min-h-[48px] pl-3 pr-7 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">
                        %
                      </span>
                    </div>
                    {multiMarginNotice && (
                      <p className="mt-1 text-[11px] font-medium text-[#B45309]">{multiMarginNotice}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      নষ্ট / ক্ষতি % (ঐচ্ছিক)
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={multiLot.wastagePercent}
                        onChange={(e) =>
                          updateMultiLot((p) => ({ ...p, wastagePercent: e.target.value }))
                        }
                        placeholder={isBn ? '০' : '0'}
                        className="w-full min-h-[48px] pl-3 pr-7 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">
                        %
                      </span>
                    </div>
                    {multiComp.wastageValidation.errorBn && (
                      <p className="mt-1 text-[11px] font-medium text-rose-700">
                        {multiComp.wastageValidation.errorBn}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Product Rows Input Card */}
            <section className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  লটের পণ্য তালিকা ({toBanglaDigits(multiLot.rows.length, isBn)} টি)
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    updateMultiLot((p) => ({
                      ...p,
                      rows: [...p.rows, createEmptyMultiRow(p.rows.length)],
                    }))
                  }
                  className="min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>পণ্য যোগ করুন</span>
                </button>
              </div>

              <div className="space-y-3">
                {multiLot.rows.map((row, idx) => {
                  const rowComp = multiComp.rows[idx];
                  return (
                    <div
                      key={row.id}
                      className="rounded-xl border border-[#E6DFD1] dark:border-[#342E25] bg-[#FFF9EC]/60 dark:bg-[#24201A] p-3.5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#0F766E] dark:text-[#5EEAD4]">
                          পণ্য #{toBanglaDigits(idx + 1, isBn)}
                        </span>
                        <div className="flex items-center gap-2 flex-wrap">
                          {products.length > 0 && (
                            <select
                              value={row.selectedProductId}
                              onChange={(e) => {
                                const pid = e.target.value;
                                const prod = products.find((x) => x.id === pid);
                                updateMultiLot((p) => ({
                                  ...p,
                                  rows: p.rows.map((r) =>
                                    r.id === row.id
                                      ? {
                                          ...r,
                                          selectedProductId: pid,
                                          name: prod ? prod.name : r.name,
                                        }
                                      : r
                                  ),
                                }));
                              }}
                              aria-label="পণ্য তালিকা থেকে বাছাই (প্রিফিল)"
                              className="min-h-[44px] max-w-[190px] px-2.5 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-white dark:bg-[#1C1A17] text-sm font-medium text-slate-800 dark:text-slate-100 cursor-pointer truncate"
                            >
                              <option value="">পণ্য প্রিফিল (ঐচ্ছিক)</option>
                              {products.map((prod) => (
                                <option key={prod.id} value={prod.id}>
                                  {prod.name}
                                </option>
                              ))}
                            </select>
                          )}
                          {multiLot.rows.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateMultiLot((p) => ({
                                  ...p,
                                  rows: p.rows.filter((r) => r.id !== row.id),
                                }))
                              }
                              aria-label="পণ্য সরান"
                              className="min-h-[44px] min-w-[44px] rounded-xl border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            পণ্যের নাম
                          </label>
                          <input
                            type="text"
                            value={row.name}
                            onChange={(e) =>
                              updateMultiLot((p) => ({
                                ...p,
                                rows: p.rows.map((r) =>
                                  r.id === row.id ? { ...r, name: e.target.value } : r
                                ),
                              }))
                            }
                            placeholder={`পণ্য ${toBanglaDigits(idx + 1, isBn)}`}
                            className="w-full min-h-[48px] px-3 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-white dark:bg-[#1C1A17] text-base font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            পরিমাণ
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.quantity}
                            onChange={(e) =>
                              updateMultiLot((p) => ({
                                ...p,
                                rows: p.rows.map((r) =>
                                  r.id === row.id ? { ...r, quantity: e.target.value } : r
                                ),
                              }))
                            }
                            placeholder={isBn ? '০' : '0'}
                            className="w-full min-h-[48px] px-3 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-white dark:bg-[#1C1A17] text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                          />
                          {rowComp?.validations.quantity.errorBn && (
                            <p className="mt-1 text-[11px] text-rose-700 font-medium">
                              {rowComp.validations.quantity.errorBn}
                            </p>
                          )}
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            একক (ইউনিট)
                          </label>
                          <select
                            value={row.unitPreset}
                            onChange={(e) =>
                              updateMultiLot((p) => ({
                                ...p,
                                rows: p.rows.map((r) =>
                                  r.id === row.id
                                    ? { ...r, unitPreset: e.target.value as LotUnitPreset }
                                    : r
                                ),
                              }))
                            }
                            className="w-full min-h-[48px] px-3 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-white dark:bg-[#1C1A17] text-base font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
                          >
                            {LOT_UNIT_PRESETS.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                            <option value="custom">কাস্টম...</option>
                          </select>
                          {row.unitPreset === 'custom' && (
                            <input
                              type="text"
                              value={row.customUnit}
                              onChange={(e) =>
                                updateMultiLot((p) => ({
                                  ...p,
                                  rows: p.rows.map((r) =>
                                    r.id === row.id ? { ...r, customUnit: e.target.value } : r
                                  ),
                                }))
                              }
                              placeholder="একক লিখুন"
                              className="mt-1.5 w-full min-h-[44px] px-3 rounded-xl border border-[#DDD5C4] bg-white text-base"
                            />
                          )}
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            মোট ক্রয়মূল্য (৳)
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.totalPurchasePrice}
                            onChange={(e) =>
                              updateMultiLot((p) => ({
                                ...p,
                                rows: p.rows.map((r) =>
                                  r.id === row.id ? { ...r, totalPurchasePrice: e.target.value } : r
                                ),
                              }))
                            }
                            placeholder={isBn ? '০' : '0'}
                            className="w-full min-h-[48px] px-3 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-white dark:bg-[#1C1A17] text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            {multiLot.allocationBasis === 'volume'
                              ? 'প্রতি ইউনিট জায়গা'
                              : 'প্রতি ইউনিট ওজন (কেজি)'}
                          </label>
                          {multiLot.allocationBasis === 'volume' ? (
                            <div className="flex gap-1.5">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.volumePerUnit}
                                onChange={(e) =>
                                  updateMultiLot((p) => ({
                                    ...p,
                                    rows: p.rows.map((r) =>
                                      r.id === row.id ? { ...r, volumePerUnit: e.target.value } : r
                                    ),
                                  }))
                                }
                                placeholder={isBn ? '০' : '0'}
                                className="w-1/2 min-h-[48px] px-2.5 rounded-xl border border-[#DDD5C4] bg-white text-base font-bold tabular-nums"
                              />
                              <input
                                type="text"
                                value={row.volumeUnitLabel}
                                onChange={(e) =>
                                  updateMultiLot((p) => ({
                                    ...p,
                                    rows: p.rows.map((r) =>
                                      r.id === row.id
                                        ? { ...r, volumeUnitLabel: e.target.value }
                                        : r
                                    ),
                                  }))
                                }
                                placeholder="একক"
                                className="w-1/2 min-h-[48px] px-2.5 rounded-xl border border-[#DDD5C4] bg-white text-base"
                              />
                            </div>
                          ) : (
                            <input
                              type="text"
                              inputMode="decimal"
                              value={row.weightPerUnitKg}
                              onChange={(e) =>
                                updateMultiLot((p) => ({
                                  ...p,
                                  rows: p.rows.map((r) =>
                                    r.id === row.id ? { ...r, weightPerUnitKg: e.target.value } : r
                                  ),
                                }))
                              }
                              placeholder={isBn ? '০' : '0'}
                              className="w-full min-h-[48px] px-3 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-white dark:bg-[#1C1A17] text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                            />
                          )}
                        </div>
                      </div>

                      {multiHasAnyData && rowComp?.basisMissingNoteBn && (
                        <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{rowComp.basisMissingNoteBn}</span>
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN (Sticky on lg+): Multi-Product Results Cards (zero horizontal overflow at all widths) */}
          <div
            id="multi-lot-results"
            className="lg:sticky lg:top-6 space-y-4 min-w-0 scroll-mt-16"
          >
            <section className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs overflow-hidden">
              <div className="p-4 sm:p-5 bg-[#0B4F4A] text-white space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="text-sm sm:text-base font-extrabold truncate">
                      বণ্টিত খরচ ও প্রস্তাবিত দাম
                    </h3>
                    {isMultiSample && (
                      <span
                        data-testid="multi-sample-chip"
                        className="px-2 py-0.5 rounded-full bg-white/15 border border-[#F2A007]/45 text-[#FDE68A] text-[11px] font-bold shrink-0"
                      >
                        {isBn ? 'নমুনা' : 'Sample'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!multiHasAnyData}
                      onClick={handleCopyMultiSummary}
                      className="min-h-[36px] px-2.5 rounded-lg bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedMulti ? (
                        <Check className="w-3.5 h-3.5 text-[#86EFAC]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedMulti ? 'কপি হয়েছে' : 'কপি'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!multiHasAnyData}
                      onClick={() =>
                        printMultiLotSheet({
                          sourceName: multiLot.sourceName,
                          memoNumber: multiLot.memoNumber,
                          comp: multiComp,
                        })
                      }
                      className="min-h-[36px] px-2.5 rounded-lg bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>প্রিন্ট</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/15 tabular-nums">
                  <div>
                    <span className="block text-[11px] text-teal-100/80">মোট ক্রয় পুল</span>
                    <span className="text-xl font-extrabold text-[#F2A007]">
                      {multiHasAnyData ? fmtWhole(multiComp.totalPurchasePool, isBn) : zeroMoney}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-teal-100/80">অতিরিক্ত খরচ পুল</span>
                    <span className="text-xl font-extrabold text-white">
                      {multiHasAnyData ? fmtWhole(multiComp.totalExtraCosts, isBn) : zeroMoney}
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-4 sm:p-5 space-y-3.5">
                {/* Pool Reconciliation Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FFF9EC] dark:bg-[#23201A] border border-[#E6DFD1] dark:border-[#342E25] text-xs tabular-nums">
                  <span className="font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        multiHasAnyData && multiComp.poolCheckPassed
                          ? 'text-emerald-700'
                          : 'text-slate-400'
                      }`}
                    />
                    <span>
                      শেয়ার:{' '}
                      <strong>
                        {multiHasAnyData ? fmtPct(multiComp.sumOfSharesPercent, 1, isBn) : '০%'}
                      </strong>
                    </span>
                  </span>
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    বণ্টিত:{' '}
                    <strong>
                      {multiHasAnyData ? fmtPaisa(multiComp.sumOfAllocatedExtra, isBn) : zeroMoney}
                    </strong>{' '}
                    /{' '}
                    <strong>
                      {multiHasAnyData ? fmtPaisa(multiComp.totalExtraCosts, isBn) : zeroMoney}
                    </strong>
                  </span>
                </div>

                {/* Stacked Product Result Cards (Clean on 360px Mobile AND Sticky Right Panel on Desktop) */}
                <div className="space-y-3">
                  {multiComp.rows.map((r, idx) => (
                    <div
                      key={r.id}
                      data-testid="multi-product-result-card"
                      className="rounded-xl border border-[#E6DFD1] dark:border-[#342E25] bg-[#FFFDF8] dark:bg-[#23201A] p-3.5 space-y-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-extrabold text-slate-900 dark:text-slate-100 truncate">
                            {r.name}
                          </p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                            {r.hasValidQuantity
                              ? `${fmtClean(r.quantity, 2, isBn)} ${r.unitLabel}`
                              : '—'}{' '}
                            · শেয়ার:{' '}
                            <strong className="text-[#0F766E] dark:text-[#5EEAD4]">
                              {r.includedInBasis
                                ? fmtPct(r.sharePercent, 1, isBn)
                                : isBn
                                ? '০%'
                                : '0%'}
                            </strong>
                          </p>
                        </div>
                        <div className="shrink-0">
                          <InlineOverrideCell
                            autoValue={r.autoTotalPerUnit}
                            effectiveValue={r.totalPerUnit}
                            overrideText={multiLot.rows[idx].manualOverrides.totalPerUnit}
                            isManual={r.isTotalManual}
                            isBn={isBn}
                            highlightMarigold
                            onChange={(val) =>
                              updateMultiLot((p) => ({
                                ...p,
                                rows: p.rows.map((rowItem) =>
                                  rowItem.id === r.id
                                    ? {
                                        ...rowItem,
                                        manualOverrides: {
                                          ...rowItem.manualOverrides,
                                          totalPerUnit: val,
                                        },
                                      }
                                    : rowItem
                                ),
                              }))
                            }
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#EFE9DC] dark:border-[#302B24]">
                        <div>
                          <span className="text-[10px] text-slate-500 block">
                            প্রতি {r.unitLabel} ক্রয়মূল্য
                          </span>
                          <InlineOverrideCell
                            autoValue={r.autoPurchasePerUnit}
                            effectiveValue={r.purchasePerUnit}
                            overrideText={multiLot.rows[idx].manualOverrides.purchasePerUnit}
                            isManual={r.isPurchaseManual}
                            isBn={isBn}
                            alignLeft
                            onChange={(val) =>
                              updateMultiLot((p) => ({
                                ...p,
                                rows: p.rows.map((rowItem) =>
                                  rowItem.id === r.id
                                    ? {
                                        ...rowItem,
                                        manualOverrides: {
                                          ...rowItem.manualOverrides,
                                          purchasePerUnit: val,
                                        },
                                      }
                                    : rowItem
                                ),
                              }))
                            }
                          />
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 block">
                            প্রতি {r.unitLabel} আনার খরচ
                          </span>
                          <InlineOverrideCell
                            autoValue={r.autoBringingPerUnit}
                            effectiveValue={r.bringingPerUnit}
                            overrideText={multiLot.rows[idx].manualOverrides.bringingPerUnit}
                            isManual={r.isBringingManual}
                            isBn={isBn}
                            alignLeft
                            onChange={(val) =>
                              updateMultiLot((p) => ({
                                ...p,
                                rows: p.rows.map((rowItem) =>
                                  rowItem.id === r.id
                                    ? {
                                        ...rowItem,
                                        manualOverrides: {
                                          ...rowItem.manualOverrides,
                                          bringingPerUnit: val,
                                        },
                                      }
                                    : rowItem
                                ),
                              }))
                            }
                          />
                        </div>
                      </div>

                      {multiComp.hasWastage && r.effectiveCostAfterWastage !== null && (
                        <div className="text-[11px] font-bold text-[#0F766E] tabular-nums">
                          কার্যকর (নষ্ট সহ): {fmtPaisa(r.effectiveCostAfterWastage, isBn)}
                        </div>
                      )}

                      {r.proposedSellingPrice !== null && r.profitPerUnit !== null && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#FFF9EC] dark:bg-[#1C1A17] border border-[#EAE1CE] dark:border-[#342E25] tabular-nums">
                          <span className="text-slate-700 dark:text-slate-300 font-semibold">
                            প্রস্তাবিত ({toBanglaDigits(multiComp.safeMargin, isBn)}%):{' '}
                            <strong className="text-slate-900 dark:text-slate-100">
                              {fmtPaisa(r.proposedSellingPrice, isBn)}
                            </strong>
                          </span>
                          <span className="font-bold text-emerald-700 dark:text-emerald-400">
                            লাভ +{fmtPaisa(r.profitPerUnit, isBn)}
                          </span>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={r.finalUnitCost === null || r.finalUnitCost <= 0}
                        onClick={() =>
                          r.finalUnitCost !== null &&
                          onSendPerUnitCostToMain(r.finalUnitCost, r.name)
                        }
                        className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] disabled:opacity-40 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Calculator className="w-3.5 h-3.5" />
                        <span>এই খরচ প্রাইস ক্যালকুলেটরে বসান</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* (§2) Mobile Sticky Bottom Summary Bar for লট হিসাব */}
      {isActiveTab && (
        <div
          data-testid="lot-mobile-summary-bar"
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 bg-gradient-to-t from-[#FFF9EC] via-[#FFF9EC]/95 to-transparent dark:from-[#14120F] dark:via-[#14120F]/95 pointer-events-none"
        >
          <button
            type="button"
            onClick={() => {
              if (lotMode === 'multi') {
                scrollToElementById('multi-lot-results');
              } else if (showCompareLotB) {
                scrollToElementById('lot-comparison-verdict');
              } else {
                scrollToElementById('lot-a-results');
              }
            }}
            className="pointer-events-auto w-full min-h-[58px] px-4 py-2.5 rounded-2xl bg-[#0B4F4A] text-white border border-[#0F766E] shadow-lg flex items-center justify-between gap-3 cursor-pointer active:scale-[0.99] transition-transform"
          >
            {lotMode === 'single' && showCompareLotB ? (
              <>
                <div className="text-left min-w-0">
                  <div className="flex items-center gap-1.5">
                    {comparison ? (
                      comparison.cheaperLot === 'equal' ? (
                        <span className="px-2 py-0.5 rounded-full bg-white/15 text-teal-50 text-[10px] font-extrabold">
                          {isBn ? 'সমান' : 'Equal'}
                        </span>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            comparison.cheaperLot === 'A'
                              ? 'bg-[#0F766E] text-white border border-teal-300/40'
                              : 'bg-[#B45309] text-white'
                          }`}
                        >
                          {comparison.cheaperLot === 'A'
                            ? isBn
                              ? 'লট ক · সস্তা'
                              : 'Lot A · Cheaper'
                            : isBn
                            ? 'লট খ · সস্তা'
                            : 'Lot B · Cheaper'}
                        </span>
                      )
                    ) : (
                      <span className="text-[11px] font-medium text-teal-100/85">
                        {isBn ? 'লট ক বনাম লট খ' : 'Lot A vs Lot B'}
                      </span>
                    )}
                  </div>
                  <span className="block text-lg font-extrabold tabular-nums text-[#F2A007] leading-tight mt-0.5">
                    {comparison
                      ? `${fmtPaisa(
                          comparison.cheaperLot === 'B'
                            ? comparison.lotBUnitCost
                            : comparison.lotAUnitCost,
                          isBn
                        )} / ${comparison.cheaperLotUnitLabel}`
                      : zeroMoney}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {comparison && comparison.cheaperLot !== 'equal' && (
                    <div className="text-right">
                      <span className="block text-[10px] text-teal-100/80">সাশ্রয়</span>
                      <span className="text-sm font-extrabold text-[#86EFAC] tabular-nums">
                        {fmtWhole(comparison.savingsOnCheaperLotQty, isBn)}
                      </span>
                    </div>
                  )}
                  <span className="w-8 h-8 rounded-full bg-white/12 flex items-center justify-center shrink-0">
                    <ChevronDown className="w-4 h-4 text-teal-100" />
                  </span>
                </div>
              </>
            ) : lotMode === 'single' ? (
              <>
                <div className="text-left min-w-0">
                  <span className="block text-[11px] font-medium text-teal-100/85">
                    প্রতি {compA.unitLabel} মোট খরচ
                  </span>
                  <span className="text-lg font-extrabold tabular-nums text-[#F2A007] leading-tight">
                    {compA.totalPerUnit !== null ? fmtPaisa(compA.totalPerUnit, isBn) : zeroMoney}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <span className="block text-[10px] text-teal-100/80">ক্রয় + আনার</span>
                    <span className="text-xs font-bold text-teal-50 tabular-nums">
                      {compA.purchasePerUnit !== null && compA.bringingPerUnit !== null
                        ? `${fmtPaisa(compA.purchasePerUnit, isBn)} + ${fmtPaisa(compA.bringingPerUnit, isBn)}`
                        : '—'}
                    </span>
                  </div>
                  <span className="w-8 h-8 rounded-full bg-white/12 flex items-center justify-center shrink-0">
                    <ChevronDown className="w-4 h-4 text-teal-100" />
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="text-left min-w-0">
                  <span className="block text-[11px] font-medium text-teal-100/85">
                    একাধিক পণ্য ({toBanglaDigits(multiLot.rows.length, isBn)} টি)
                  </span>
                  <span className="text-lg font-extrabold tabular-nums text-[#F2A007] leading-tight">
                    {multiHasAnyData ? fmtWhole(multiComp.grandTotalPool, isBn) : zeroMoney}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <span className="block text-[10px] text-teal-100/80">অতিরিক্ত পুল</span>
                    <span className="text-sm font-bold text-teal-50 tabular-nums">
                      {multiHasAnyData ? fmtWhole(multiComp.totalExtraCosts, isBn) : zeroMoney}
                    </span>
                  </div>
                  <span className="w-8 h-8 rounded-full bg-white/12 flex items-center justify-center shrink-0">
                    <ChevronDown className="w-4 h-4 text-teal-100" />
                  </span>
                </div>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * Single-Product Lot Panel (Reusable for Normal 55/45 Sticky & Compare Side-by-Side)
 * ========================================================================== */

interface SingleLotPanelProps {
  title: string;
  accentVariant: 'default' | 'lotA' | 'lotB';
  compactCompare: boolean;
  resultsAnchorId: string;
  isSample: boolean;
  badgeCheaper: string | null;
  state: SingleLotInputState;
  comp: SingleLotComputation;
  isBn: boolean;
  onChange: React.Dispatch<React.SetStateAction<SingleLotInputState>>;
  onLoadSample: () => void;
  onReset: () => void;
  onRemovePanel?: () => void;
  onSendToMain: (perUnitCost: number) => void;
}

const SingleLotPanel: React.FC<SingleLotPanelProps> = ({
  title,
  accentVariant,
  compactCompare,
  resultsAnchorId,
  isSample,
  badgeCheaper,
  state,
  comp,
  isBn,
  onChange,
  onLoadSample,
  onReset,
  onRemovePanel,
  onSendToMain,
}) => {
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const u = comp.unitLabel;
  const zeroMoney = getZeroMoney(isBn);

  // Calm zero state: untouched empty fields show ০ / — without an amber warning banner
  const isPureZeroState =
    !comp.hasValidQuantity &&
    state.quantity.trim() === '' &&
    state.cartonCount.trim() === '' &&
    state.unitsPerCarton.trim() === '' &&
    comp.grossPurchaseTotal === 0 &&
    comp.totalExtraCosts === 0;

  const switchEntryMode = (mode: 'direct' | 'carton') => {
    onChange((prev) => {
      if (mode === prev.entryMode) return prev;
      if (mode === 'direct') {
        const c = Number(prev.cartonCount);
        const per = Number(prev.unitsPerCarton);
        const total = Number.isFinite(c) && Number.isFinite(per) && c > 0 && per > 0 ? c * per : 0;
        return {
          ...prev,
          entryMode: 'direct',
          quantity: total > 0 ? formatInputDecimalValue(total) : prev.quantity,
        };
      }
      return { ...prev, entryMode: 'carton' };
    });
  };

  const handleCopy = async () => {
    if (!comp.hasValidQuantity) return;
    const lines = [
      `${title} (BDT)`,
      state.sourceName.trim() ? `পাইকার / সোর্স: ${state.sourceName.trim()}` : '',
      state.memoNumber.trim() ? `মেমো নম্বর: ${state.memoNumber.trim()}` : '',
      `মোট পরিমাণ: ${fmtClean(comp.combinedQuantity, 2, isBn)} ${u}`,
      `লটের মোট ক্রয়মূল্য: ${fmtWhole(comp.effectivePurchaseTotal, isBn)}${
        comp.hasWholesaleDiscount
          ? ` (মূল ${fmtWhole(comp.grossPurchaseTotal, isBn)} − ${toBanglaDigits(comp.wholesaleDiscountPercent, isBn)}% ছাড়)`
          : ''
      }`,
      `মোট আনার / অতিরিক্ত খরচ: ${fmtWhole(comp.totalExtraCosts, isBn)}`,
      `প্রতি ${u} ক্রয়মূল্য: ${comp.purchasePerUnit !== null ? fmtPaisa(comp.purchasePerUnit, isBn) : '—'}`,
      `প্রতি ${u} গাড়ি ভাড়া / আনার খরচ: ${comp.bringingPerUnit !== null ? fmtPaisa(comp.bringingPerUnit, isBn) : '—'}`,
      `প্রতি ${u} মোট খরচ: ${comp.totalPerUnit !== null ? fmtPaisa(comp.totalPerUnit, isBn) : '—'}`,
      comp.hasWastage && comp.effectiveCostAfterWastage !== null
        ? `প্রতি ${u} কার্যকর খরচ (নষ্ট ${toBanglaDigits(comp.wastagePercent, isBn)}% সহ): ${fmtPaisa(comp.effectiveCostAfterWastage, isBn)}`
        : '',
      comp.activeSellingPrice !== null
        ? `বিক্রয়মূল্য (${state.isSellingPriceManual ? 'নির্ধারিত' : `${toBanglaDigits(comp.safeMargin, isBn)}% মার্জিন`}): ${fmtPaisa(comp.activeSellingPrice, isBn)} · প্রতি ${u} লাভ: ${
            comp.activeProfitPerUnit !== null ? fmtPaisa(comp.activeProfitPerUnit, isBn) : '—'
          }`
        : '',
      comp.breakEvenUnits !== null
        ? `শুধু লটের টাকা উঠতে ≈ ${fmtClean(comp.breakEvenUnits, 0, isBn)} ${u} বেচতে হবে`
        : '',
    ].filter(Boolean);

    const ok = await copyTextSafe(lines.join('\n'));
    if (ok) {
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2400);
    }
  };

  const panelAccentBorder =
    accentVariant === 'lotA'
      ? 'border-t-4 border-t-[#0F766E]'
      : accentVariant === 'lotB'
      ? 'border-t-4 border-t-[#B45309]'
      : '';

  const headerChipStyle =
    accentVariant === 'lotA'
      ? 'px-3 py-1 rounded-full bg-[#0F766E] text-white text-xs font-extrabold'
      : accentVariant === 'lotB'
      ? 'px-3 py-1 rounded-full bg-[#B45309] text-white text-xs font-extrabold'
      : 'text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100';

  return (
    <div
      className={
        compactCompare
          ? 'space-y-4 min-w-0'
          : 'grid grid-cols-1 lg:grid-cols-[minmax(0,55fr)_minmax(0,45fr)] gap-5 items-start'
      }
    >
      {/* LEFT: Calm Grouped Input Cards */}
      <div className="space-y-4 min-w-0">
        {/* Card 1: Header + Source/Memo + Quantity & Purchase Price */}
        <section
          className={`bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs overflow-hidden ${panelAccentBorder}`}
        >
          {/* Panel Top Header */}
          <div className="p-4 sm:p-5 border-b border-[#EFE9DC] dark:border-[#2A2620] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className={`${headerChipStyle} truncate`}>{title}</h3>
              {badgeCheaper && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#0F766E]/12 text-[#0F766E] dark:text-[#5EEAD4] text-[11px] font-extrabold shrink-0">
                  {badgeCheaper}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={onLoadSample}
                className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl border border-[#DFD7C5] bg-white dark:bg-[#23201B] text-slate-800 dark:text-slate-100 hover:border-[#0F766E] hover:text-[#0F766E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>{isBn ? 'নমুনা হিসাব' : 'Sample'}</span>
              </button>
              <button
                type="button"
                onClick={onReset}
                className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl border border-[#DFD7C5] bg-white dark:bg-[#23201B] text-slate-600 dark:text-slate-300 hover:text-slate-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isBn ? 'রিসেট' : 'Reset'}</span>
              </button>
              {onRemovePanel && (
                <button
                  type="button"
                  onClick={onRemovePanel}
                  aria-label="লট সরান"
                  className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] rounded-xl border border-rose-200 bg-rose-50 text-rose-700 inline-flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Quantity + Unit + Carton + Purchase Price + Wholesale Discount + 2nd Batch */}
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Package className="w-4 h-4 text-[#0F766E]" />
                <span>পরিমাণ ও লটের ক্রয়মূল্য</span>
              </span>

              {/* Direct vs Carton segmented switch */}
              <div className="inline-flex rounded-full bg-[#F5F0E4] dark:bg-[#26221C] p-0.5 border border-[#E5DEC9] dark:border-[#363028]">
                <button
                  type="button"
                  onClick={() => switchEntryMode('direct')}
                  className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                    state.entryMode === 'direct'
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  সরাসরি পরিমাণ
                </button>
                <button
                  type="button"
                  onClick={() => switchEntryMode('carton')}
                  className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                    state.entryMode === 'carton'
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  কার্টন হিসাব
                </button>
              </div>
            </div>

            {state.entryMode === 'direct' ? (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-7">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    মোট পরিমাণ ({u})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={state.quantity}
                    onChange={(e) => onChange((p) => ({ ...p, quantity: e.target.value }))}
                    placeholder={isBn ? '০' : '0'}
                    className="w-full min-h-[48px] px-3 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  />
                  {comp.validations.quantity.errorBn && (
                    <p className="mt-1 text-[11px] font-medium text-rose-700">
                      {comp.validations.quantity.errorBn}
                    </p>
                  )}
                </div>

                <div className="sm:col-span-5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    একক (ইউনিট)
                  </label>
                  <select
                    value={state.unitPreset}
                    onChange={(e) =>
                      onChange((p) => ({ ...p, unitPreset: e.target.value as LotUnitPreset }))
                    }
                    className="w-full min-h-[48px] px-3 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
                  >
                    {LOT_UNIT_PRESETS.map((unitOpt) => (
                      <option key={unitOpt} value={unitOpt}>
                        {unitOpt}
                      </option>
                    ))}
                    <option value="custom">কাস্টম একক...</option>
                  </select>
                  {state.unitPreset === 'custom' && (
                    <input
                      type="text"
                      value={state.customUnit}
                      onChange={(e) => onChange((p) => ({ ...p, customUnit: e.target.value }))}
                      placeholder="যেমন: প্যাকেট / বক্স"
                      className="mt-2 w-full min-h-[44px] px-3 py-1.5 rounded-xl border border-[#DDD5C4] bg-white text-base font-semibold"
                    />
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      কার্টন সংখ্যা
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={state.cartonCount}
                      onChange={(e) => onChange((p) => ({ ...p, cartonCount: e.target.value }))}
                      placeholder={isBn ? '০' : '0'}
                      className="w-full min-h-[48px] px-3 py-2 rounded-xl border border-[#DDD5C4] bg-[#FFFDF8] text-base font-bold tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      প্রতি কার্টনে ({u})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={state.unitsPerCarton}
                      onChange={(e) => onChange((p) => ({ ...p, unitsPerCarton: e.target.value }))}
                      placeholder={isBn ? '০' : '0'}
                      className="w-full min-h-[48px] px-3 py-2 rounded-xl border border-[#DDD5C4] bg-[#FFFDF8] text-base font-bold tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      একক
                    </label>
                    <select
                      value={state.unitPreset}
                      onChange={(e) =>
                        onChange((p) => ({ ...p, unitPreset: e.target.value as LotUnitPreset }))
                      }
                      className="w-full min-h-[48px] px-2.5 py-2 rounded-xl border border-[#DDD5C4] bg-[#FFFDF8] text-base font-semibold text-slate-900 cursor-pointer"
                    >
                      {LOT_UNIT_PRESETS.map((unitOpt) => (
                        <option key={unitOpt} value={unitOpt}>
                          {unitOpt}
                        </option>
                      ))}
                      <option value="custom">কাস্টম...</option>
                    </select>
                  </div>
                </div>
                {state.unitPreset === 'custom' && (
                  <input
                    type="text"
                    value={state.customUnit}
                    onChange={(e) => onChange((p) => ({ ...p, customUnit: e.target.value }))}
                    placeholder="কাস্টম এককের নাম লিখুন"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#DDD5C4] bg-white text-base font-semibold"
                  />
                )}
                <div className="px-3 py-2 rounded-xl bg-[#FFF9EC] border border-[#EAE1CE] text-xs font-bold text-slate-800 tabular-nums">
                  কার্টন হিসাব: {fmtClean(Number(state.cartonCount) || 0, 2, isBn)} ×{' '}
                  {fmtClean(Number(state.unitsPerCarton) || 0, 2, isBn)} ={' '}
                  <span className="text-[#0F766E]">
                    {fmtClean(comp.batch1Qty, 2, isBn)} {u}
                  </span>
                </div>
              </div>
            )}

            {/* Total Purchase Price + Wholesale Discount % */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-7">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  পুরো লটের মোট ক্রয়মূল্য (৳)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                    ৳
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={state.totalPurchasePrice}
                    onChange={(e) =>
                      onChange((p) => ({ ...p, totalPurchasePrice: e.target.value }))
                    }
                    placeholder={isBn ? '০' : '0'}
                    className="w-full min-h-[48px] pl-7 pr-3 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  />
                </div>
                {comp.validations.totalPurchasePrice.errorBn && (
                  <p className="mt-1 text-[11px] font-medium text-rose-700">
                    {comp.validations.totalPurchasePrice.errorBn}
                  </p>
                )}
              </div>

              <div className="sm:col-span-5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  পাইকারি ছাড় % (ঐচ্ছিক)
                </label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={state.wholesaleDiscountPercent}
                    onChange={(e) =>
                      onChange((p) => ({ ...p, wholesaleDiscountPercent: e.target.value }))
                    }
                    placeholder={isBn ? '০' : '0'}
                    className="w-full min-h-[48px] pl-3 pr-7 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                    %
                  </span>
                </div>
                {comp.validations.wholesaleDiscountPercent.errorBn && (
                  <p className="mt-1 text-[11px] font-medium text-rose-700">
                    {comp.validations.wholesaleDiscountPercent.errorBn}
                  </p>
                )}
              </div>
            </div>

            {/* Gross vs Discounted price whenever discount > 0 */}
            {comp.hasWholesaleDiscount && comp.grossPurchaseTotal > 0 && (
              <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2 tabular-nums">
                <span>
                  মূল লট মূল্য: <strong>{fmtWhole(comp.grossPurchaseTotal, isBn)}</strong> −{' '}
                  {toBanglaDigits(comp.wholesaleDiscountPercent, isBn)}% ছাড় (
                  {fmtWhole(comp.discountAmount, isBn)})
                </span>
                <span className="font-extrabold text-[#0F766E]">
                  কার্যকর লট মূল্য: {fmtWhole(comp.effectivePurchaseTotal, isBn)}
                </span>
              </div>
            )}

            {/* Optional Second Purchase Batch (Weighted Average) */}
            <div className="pt-1">
              {!state.hasSecondBatch ? (
                <button
                  type="button"
                  onClick={() => onChange((p) => ({ ...p, hasSecondBatch: true }))}
                  className="min-h-[40px] text-xs font-bold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>ভিন্ন দামের দ্বিতীয় ক্রয় সারি যোগ করুন (গড় হিসাব)</span>
                </button>
              ) : (
                <div className="rounded-xl bg-[#FFF9EC] dark:bg-[#24201A] border border-[#E6DFD1] dark:border-[#342E25] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                      দ্বিতীয় ক্রয় সারি (ভিন্ন দামের লট)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onChange((p) => ({
                          ...p,
                          hasSecondBatch: false,
                          secondBatchQuantity: '',
                          secondBatchPurchasePrice: '',
                        }))
                      }
                      className="min-h-[36px] px-2 text-xs font-bold text-rose-700 hover:underline cursor-pointer"
                    >
                      সরান
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        পরিমাণ ২ ({u})
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={state.secondBatchQuantity}
                        onChange={(e) =>
                          onChange((p) => ({ ...p, secondBatchQuantity: e.target.value }))
                        }
                        placeholder={isBn ? '০' : '0'}
                        className="w-full min-h-[48px] px-3 rounded-xl border border-[#DDD5C4] bg-white text-base font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        মোট ক্রয়মূল্য ২ (৳)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={state.secondBatchPurchasePrice}
                        onChange={(e) =>
                          onChange((p) => ({ ...p, secondBatchPurchasePrice: e.target.value }))
                        }
                        placeholder={isBn ? '০' : '0'}
                        className="w-full min-h-[48px] px-3 rounded-xl border border-[#DDD5C4] bg-white text-base font-bold tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-700 dark:text-slate-300 tabular-nums pt-1 border-t border-[#E6DFD1]">
                    <span>
                      ১ম ক্রয়:{' '}
                      <strong>
                        {comp.batch1PerUnit !== null ? fmtPaisa(comp.batch1PerUnit, isBn) : '—'}
                      </strong>
                      /{u}
                    </span>
                    <span>
                      ২য় ক্রয়:{' '}
                      <strong>
                        {comp.batch2PerUnit !== null ? fmtPaisa(comp.batch2PerUnit, isBn) : '—'}
                      </strong>
                      /{u}
                    </span>
                    <span className="text-[#0F766E] font-extrabold">
                      সম্মিলিত গড়:{' '}
                      {comp.autoPurchasePerUnit !== null
                        ? fmtPaisa(comp.autoPurchasePerUnit, isBn)
                        : '—'}
                      /{u} (মোট {fmtClean(comp.combinedQuantity, 2, isBn)} {u})
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Card 2: Bringing Costs */}
        <section className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs p-4 sm:p-5">
          <CostRowsEditor
            rows={state.costRows}
            validatedRows={comp.validatedCostRows}
            totalExtraCosts={comp.totalExtraCosts}
            isBn={isBn}
            onChange={(nextRows) => onChange((p) => ({ ...p, costRows: nextRows }))}
          />
        </section>

        {/* Card 3: Wastage, Selling Price, Reverse Calc & Optional Source/Memo */}
        <section className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                নষ্ট / ক্ষতি % (ঐচ্ছিক)
              </label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="decimal"
                  value={state.wastagePercent}
                  onChange={(e) => onChange((p) => ({ ...p, wastagePercent: e.target.value }))}
                  placeholder={isBn ? '০' : '0'}
                  className="w-full min-h-[48px] pl-3 pr-7 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                  %
                </span>
              </div>
              {comp.validations.wastagePercent.errorBn && (
                <p className="mt-1 text-[11px] font-medium text-rose-700">
                  {comp.validations.wastagePercent.errorBn}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                লট বিক্রয়মূল্য (ব্রেক-ইভেন, ৳)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#0F766E]">
                  ৳
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={
                    state.isSellingPriceManual
                      ? state.sellingPriceInput
                      : comp.proposedSellingPrice !== null
                      ? formatInputDecimalValue(comp.proposedSellingPrice)
                      : ''
                  }
                  onChange={(e) =>
                    onChange((p) => ({
                      ...p,
                      sellingPriceInput: e.target.value,
                      isSellingPriceManual: true,
                    }))
                  }
                  placeholder={isBn ? '০' : '0'}
                  className="w-full min-h-[48px] pl-7 pr-3 py-2 rounded-xl border border-[#0F766E]/40 bg-[#F0FDFA]/50 text-base font-bold tabular-nums text-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                />
              </div>
              {state.isSellingPriceManual && (
                <button
                  type="button"
                  onClick={() =>
                    onChange((p) => ({
                      ...p,
                      isSellingPriceManual: false,
                      sellingPriceInput: '',
                    }))
                  }
                  className="mt-1 text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                >
                  প্রস্তাবিত দামে ফিরুন ({toBanglaDigits(comp.safeMargin, isBn)}%)
                </button>
              )}
            </div>
          </div>

          {/* Reverse Calculation (Max Lot Budget) */}
          <div className="rounded-xl bg-[#FFF9EC] dark:bg-[#23201A] border border-[#E6DFD1] dark:border-[#342E25] p-3.5 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-slate-100">
              <Target className="w-4 h-4 text-[#0F766E]" />
              <span>উল্টো হিসাব (সর্বোচ্চ লট বাজেট)</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  লক্ষ্য বিক্রয়মূল্য (৳)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={state.reverseTargetPrice}
                  onChange={(e) =>
                    onChange((p) => ({ ...p, reverseTargetPrice: e.target.value }))
                  }
                  placeholder={isBn ? '০' : '0'}
                  className="w-full min-h-[48px] px-3 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-white dark:bg-[#1C1A17] text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  লক্ষ্য মার্জিন (%)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={state.reverseTargetMargin}
                  onChange={(e) =>
                    onChange((p) => ({ ...p, reverseTargetMargin: e.target.value }))
                  }
                  placeholder={isBn ? '০' : '0'}
                  className="w-full min-h-[48px] px-3 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-white dark:bg-[#1C1A17] text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                />
              </div>
            </div>

            {comp.reverseHasResult && comp.reverseMaxUnitCost !== null && (
              <div className="rounded-xl bg-white dark:bg-[#1C1A17] border border-[#E6DFD1] p-3 space-y-1.5 text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-400">সর্বোচ্চ প্রতি {u} খরচ</span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {fmtPaisa(comp.reverseMaxUnitCost, isBn)}
                  </strong>
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  {fmtPaisa(comp.reverseTargetPrice, isBn)} × (১ −{' '}
                  {toBanglaDigits(comp.reverseTargetMargin, isBn)}%) ={' '}
                  {fmtPaisa(comp.reverseMaxUnitCost, isBn)}
                </div>

                {comp.reverseMaxLotBudget !== null && (
                  <>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F4EFE4]">
                      <span className="font-bold text-slate-800 dark:text-slate-100">
                        সর্বোচ্চ লট বাজেট
                      </span>
                      <strong className="text-sm font-extrabold text-[#0F766E]">
                        {fmtWhole(comp.reverseMaxLotBudget, isBn)}
                      </strong>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      ({fmtPaisa(comp.reverseMaxUnitCost, isBn)} ×{' '}
                      {fmtClean(comp.combinedQuantity, 2, isBn)}) −{' '}
                      {fmtWhole(comp.totalExtraCosts, isBn)} ={' '}
                      {fmtWhole(comp.reverseMaxLotBudget, isBn)}
                    </div>

                    {comp.reverseBudgetDiff !== null && comp.reverseBudgetDiff < 0 && (
                      <div className="mt-1.5 px-2.5 py-2 rounded-lg bg-[#FDF2F2] border border-[#F1C4C4] text-[#991B1B] font-bold">
                        বর্তমান লট মূল্য বাজেটের চেয়ে{' '}
                        {fmtWhole(Math.abs(comp.reverseBudgetDiff), isBn)} বেশি!
                      </div>
                    )}
                    {comp.reverseBudgetDiff !== null && comp.reverseBudgetDiff >= 0 && (
                      <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                        বাজেটের ভেতরেই আছে (অতিরিক্ত সুযোগ:{' '}
                        {fmtWhole(comp.reverseBudgetDiff, isBn)})
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Optional Source & Memo (Not saved anywhere) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#EFE9DC] dark:border-[#2A2620]">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                পাইকার / সোর্সের নাম (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={state.sourceName}
                onChange={(e) => onChange((p) => ({ ...p, sourceName: e.target.value }))}
                placeholder="যেমন: চকবাজার পাইকার"
                className="w-full min-h-[48px] px-3 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                মেমো নম্বর (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={state.memoNumber}
                onChange={(e) => onChange((p) => ({ ...p, memoNumber: e.target.value }))}
                placeholder="যেমন: INV-452"
                className="w-full min-h-[48px] px-3 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
              />
            </div>
          </div>
        </section>
      </div>

      {/* RIGHT: Sticky Live Result Card + Break-Even + Margin Comparison Table */}
      <div
        id={resultsAnchorId}
        className={`${compactCompare ? '' : 'lg:sticky lg:top-6'} space-y-4 min-w-0 scroll-mt-16`}
      >
        <aside className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs overflow-hidden">
          {/* Deep Teal Header — Marigold #F2A007 ONLY on Headline Per-Unit Total Cost */}
          <div className="p-5 bg-[#0B4F4A] text-white space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-semibold text-teal-100 truncate">
                  প্রতি {u} মোট খরচ
                </span>
                {isSample && (
                  <span
                    data-testid="lot-sample-chip"
                    className="px-2 py-0.5 rounded-full bg-white/15 border border-[#F2A007]/45 text-[#FDE68A] text-[11px] font-bold shrink-0"
                  >
                    {isBn ? 'নমুনা' : 'Sample'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={!comp.hasValidQuantity}
                  onClick={handleCopy}
                  className="min-h-[34px] px-2.5 rounded-lg bg-white/15 hover:bg-white/25 disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-[#86EFAC]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copied ? 'কপি হয়েছে' : 'কপি'}</span>
                </button>
                <button
                  type="button"
                  disabled={!comp.hasValidQuantity}
                  onClick={() =>
                    printSingleLotSheet({
                      lotTitle: title,
                      sourceName: state.sourceName,
                      memoNumber: state.memoNumber,
                      comp,
                    })
                  }
                  className="min-h-[34px] px-2.5 rounded-lg bg-white/15 hover:bg-white/25 disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>প্রিন্ট</span>
                </button>
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-2 flex-wrap">
              <div className="text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums text-[#F2A007]">
                {comp.totalPerUnit !== null ? fmtPaisa(comp.totalPerUnit, isBn) : zeroMoney}
              </div>
              {comp.isTotalManual && (
                <span className="text-[11px] font-bold text-amber-200">ম্যানুয়াল</span>
              )}
            </div>

            {(state.sourceName.trim() || state.memoNumber.trim()) && (
              <div className="text-xs text-teal-100/90 flex flex-wrap gap-x-3 gap-y-0.5 pt-1 border-t border-white/15">
                {state.sourceName.trim() && <span>সোর্স: {state.sourceName.trim()}</span>}
                {state.memoNumber.trim() && (
                  <span className="font-mono">মেমো: {state.memoNumber.trim()}</span>
                )}
              </div>
            )}
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {/* Pure zero-state shows calm ০/— breakdown; invalid/zero-qty with values shows amber warning */}
            {!comp.hasValidQuantity && !isPureZeroState ? (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs font-semibold text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>{comp.quantityErrorBn || 'সঠিক মোট পরিমাণ লিখুন'}</span>
              </div>
            ) : isPureZeroState ? (
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-white dark:bg-[#23201A] border border-[#EFE9DC] dark:border-[#302B24]">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    প্রতি {u} ক্রয়মূল্য
                  </span>
                  <span className="font-bold text-slate-400 tabular-nums">{zeroMoney}</span>
                </div>
                <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-white dark:bg-[#23201A] border border-[#EFE9DC] dark:border-[#302B24]">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    প্রতি {u} গাড়ি ভাড়া / আনার খরচ
                  </span>
                  <span className="font-bold text-slate-400 tabular-nums">{zeroMoney}</span>
                </div>
                <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#FFF9EC] dark:bg-[#24201A] border border-[#DFD4BC] dark:border-[#342E25]">
                  <span className="font-extrabold text-slate-800 dark:text-slate-100">
                    প্রতি {u} মোট খরচ
                  </span>
                  <span className="text-base font-extrabold text-slate-400 tabular-nums">
                    {zeroMoney}
                  </span>
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-3">
                  {/* Line 1: Per-unit purchase price */}
                  <PerUnitBreakdownRow
                    label={`প্রতি ${u} ক্রয়মূল্য`}
                    working={
                      state.hasSecondBatch && comp.batch2Qty > 0
                        ? `(${fmtWhole(comp.effectivePurchaseTotal, isBn)}) ÷ (${fmtClean(
                            comp.batch1Qty,
                            2,
                            isBn
                          )} + ${fmtClean(comp.batch2Qty, 2, isBn)})`
                        : `${fmtWhole(comp.effectivePurchaseTotal, isBn)} ÷ ${fmtClean(
                            comp.combinedQuantity,
                            2,
                            isBn
                          )} ${u}`
                    }
                    autoValue={comp.autoPurchasePerUnit}
                    effectiveValue={comp.purchasePerUnit}
                    overrideText={state.manualOverrides.purchasePerUnit}
                    isManual={comp.isPurchaseManual}
                    isBn={isBn}
                    onOverrideChange={(val) =>
                      onChange((p) => ({
                        ...p,
                        manualOverrides: { ...p.manualOverrides, purchasePerUnit: val },
                      }))
                    }
                  />

                  {/* Line 2: Per-unit bringing / transport cost */}
                  <PerUnitBreakdownRow
                    label={`প্রতি ${u} গাড়ি ভাড়া / আনার খরচ`}
                    working={`${fmtWhole(comp.totalExtraCosts, isBn)} ÷ ${fmtClean(
                      comp.combinedQuantity,
                      2,
                      isBn
                    )} ${u}`}
                    autoValue={comp.autoBringingPerUnit}
                    effectiveValue={comp.bringingPerUnit}
                    overrideText={state.manualOverrides.bringingPerUnit}
                    isManual={comp.isBringingManual}
                    isBn={isBn}
                    onOverrideChange={(val) =>
                      onChange((p) => ({
                        ...p,
                        manualOverrides: { ...p.manualOverrides, bringingPerUnit: val },
                      }))
                    }
                  />

                  {/* Line 3: Per-unit total cost */}
                  <PerUnitBreakdownRow
                    label={`প্রতি ${u} মোট খরচ`}
                    working={
                      comp.purchasePerUnit !== null && comp.bringingPerUnit !== null
                        ? `${fmtPaisa(comp.purchasePerUnit, isBn)} + ${fmtPaisa(
                            comp.bringingPerUnit,
                            isBn
                          )}`
                        : '—'
                    }
                    autoValue={comp.autoTotalPerUnit}
                    effectiveValue={comp.totalPerUnit}
                    overrideText={state.manualOverrides.totalPerUnit}
                    isManual={comp.isTotalManual}
                    isBn={isBn}
                    bold
                    onOverrideChange={(val) =>
                      onChange((p) => ({
                        ...p,
                        manualOverrides: { ...p.manualOverrides, totalPerUnit: val },
                      }))
                    }
                  />

                  {/* Wastage effective cost line — shown ONLY when wastage % > 0 */}
                  {comp.hasWastage &&
                    comp.effectiveCostAfterWastage !== null &&
                    comp.totalPerUnit !== null && (
                      <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-amber-950">
                            প্রতি {u} কার্যকর খরচ (নষ্ট {toBanglaDigits(comp.wastagePercent, isBn)}% সহ)
                          </span>
                          <span className="text-sm font-extrabold text-amber-950 tabular-nums">
                            {fmtPaisa(comp.effectiveCostAfterWastage, isBn)}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-amber-800 tabular-nums">
                          {fmtPaisa(comp.totalPerUnit, isBn)} ÷ (১ −{' '}
                          {toBanglaDigits(comp.wastagePercent, isBn)}%) ={' '}
                          {fmtPaisa(comp.effectiveCostAfterWastage, isBn)}
                        </p>
                      </div>
                    )}
                </div>

                {/* Included costs summary */}
                <div className="text-[11px] text-slate-600 dark:text-slate-400 bg-[#FFF9EC] dark:bg-[#23201A] border border-[#EAE1CE] dark:border-[#342E25] rounded-xl px-3 py-2 leading-relaxed">
                  <strong className="text-slate-800 dark:text-slate-200">কী কী খরচ ধরা হয়েছে:</strong>{' '}
                  {comp.includedCostLabels.length > 0
                    ? toBanglaDigits(comp.includedCostLabels.join(' + '), isBn)
                    : 'কোনো খরচ নেই'}
                </div>

                {/* Send into Main Calculator Button */}
                <button
                  type="button"
                  disabled={
                    comp.finalUnitCostForDownstream === null ||
                    comp.finalUnitCostForDownstream <= 0
                  }
                  onClick={() =>
                    comp.finalUnitCostForDownstream !== null &&
                    onSendToMain(comp.finalUnitCostForDownstream)
                  }
                  className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] disabled:opacity-45 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Calculator className="w-4 h-4 shrink-0" />
                  <span>এই খরচ প্রাইস ক্যালকুলেটরে বসান</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </>
            )}
          </div>
        </aside>

        {/* Break-Even Pieces Card */}
        {comp.hasValidQuantity &&
          comp.breakEvenUnits !== null &&
          comp.activeSellingPrice !== null && (
            <section className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs p-4 sm:p-5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#0F766E] inline-flex items-center gap-1.5">
                  <Scale className="w-4 h-4" />
                  <span>লট ব্রেক-ইভেন (টাকা ওঠার হিসাব)</span>
                </span>
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                  দাম: {fmtPaisa(comp.activeSellingPrice, isBn)}
                </span>
              </div>
              <p className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                শুধু লটের টাকা উঠতে ≈ {fmtClean(comp.breakEvenUnits, 0, isBn)} {u} বেচতে হবে
              </p>
              <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                ceil(({fmtWhole(comp.effectivePurchaseTotal, isBn)} +{' '}
                {fmtWhole(comp.totalExtraCosts, isBn)}) ÷{' '}
                {fmtPaisa(comp.activeSellingPrice, isBn)}) ={' '}
                {fmtClean(comp.breakEvenUnits, 0, isBn)} {u}
              </p>
            </section>
          )}

        {/* Margin Comparison Table (15% / 20% / 25% / 30%) */}
        <section className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs p-4 sm:p-5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
            মার্জিন তুলনা (১৫% / ২০% / ২৫% / ৩০%)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#EFE9DC] dark:border-[#2A2620] text-slate-500">
                  <th className="py-2 pr-2 text-left font-semibold">মার্জিন</th>
                  <th className="py-2 px-2 text-right font-semibold">প্রস্তাবিত দাম</th>
                  <th className="py-2 pl-2 text-right font-semibold">প্রতি {u} লাভ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4EFE4] dark:divide-[#26221C]">
                {comp.marginTable.map((row) => {
                  const hasCost =
                    comp.finalUnitCostForDownstream !== null &&
                    comp.finalUnitCostForDownstream > 0;
                  const isActive =
                    hasCost && !state.isSellingPriceManual && comp.safeMargin === row.margin;
                  return (
                    <tr
                      key={row.margin}
                      onClick={() =>
                        onChange((p) => ({
                          ...p,
                          targetMarginPercent: row.margin,
                          isSellingPriceManual: false,
                          sellingPriceInput: '',
                        }))
                      }
                      className={`cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-[#0F766E]/10 text-[#0F766E] dark:text-[#5EEAD4] font-bold'
                          : 'text-slate-800 dark:text-slate-200 hover:bg-[#FFF9EC] dark:hover:bg-[#24201A]'
                      }`}
                    >
                      <td className="py-2.5 pr-2 tabular-nums font-bold">
                        {toBanglaDigits(row.margin, isBn)}%
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums font-semibold">
                        {hasCost ? fmtPaisa(row.proposedPrice, isBn) : '—'}
                      </td>
                      <td
                        className={`py-2.5 pl-2 text-right tabular-nums font-bold ${
                          hasCost ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'
                        }`}
                      >
                        {hasCost ? `+${fmtPaisa(row.profitPerUnit, isBn)}` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};

/* ============================================================================
 * Bringing Costs Dynamic Rows Editor
 * ========================================================================== */

const CostRowsEditor: React.FC<{
  rows: LotCostRowInput[];
  validatedRows: Array<{
    id: string;
    label: string;
    amount: number;
    validation: { errorBn: string | null };
  }>;
  totalExtraCosts: number;
  isBn: boolean;
  onChange: (nextRows: LotCostRowInput[]) => void;
}> = ({ rows, validatedRows, totalExtraCosts, isBn, onChange }) => {
  const addRowWithLabel = (label: string) => {
    onChange([...rows, { id: makeRowId(), label, amount: '' }]);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
          <Truck className="w-4 h-4 text-[#0F766E]" />
          <span>আনার খরচসমূহ</span>
        </span>
        <span className="text-xs font-extrabold text-[#0F766E] dark:text-[#5EEAD4] tabular-nums">
          মোট অতিরিক্ত: {fmtWhole(totalExtraCosts, isBn)}
        </span>
      </div>

      <div className="space-y-2.5">
        {rows.map((row, idx) => {
          const val = validatedRows[idx];
          return (
            <div key={row.id} className="space-y-1">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={row.label}
                  onChange={(e) =>
                    onChange(
                      rows.map((r) => (r.id === row.id ? { ...r, label: e.target.value } : r))
                    )
                  }
                  placeholder="খরচের নাম"
                  className="flex-1 min-w-0 min-h-[48px] px-3 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                />
                <div className="relative w-28 sm:w-36 shrink-0">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                    ৳
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={row.amount}
                    onChange={(e) =>
                      onChange(
                        rows.map((r) => (r.id === row.id ? { ...r, amount: e.target.value } : r))
                      )
                    }
                    placeholder={isBn ? '০' : '0'}
                    className="w-full min-h-[48px] pl-6 pr-2.5 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  />
                </div>
                {rows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onChange(rows.filter((r) => r.id !== row.id))}
                    aria-label="খরচ সারি সরান"
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 inline-flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              {val?.validation.errorBn && (
                <p className="text-[11px] font-medium text-rose-700">{val.validation.errorBn}</p>
              )}
            </div>
          );
        })}
      </div>

      {/* Quick Preset Add Buttons (≥44px touch targets) */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => addRowWithLabel('লেবার খরচ')}
          className="min-h-[44px] px-3 rounded-xl border border-[#DDD5C4] bg-white dark:bg-[#23201B] hover:border-[#0F766E] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-[#0F766E]" />
          <span>লেবার খরচ</span>
        </button>
        <button
          type="button"
          onClick={() => addRowWithLabel('গুদাম / স্টোরেজ খরচ')}
          className="min-h-[44px] px-3 rounded-xl border border-[#DDD5C4] bg-white dark:bg-[#23201B] hover:border-[#0F766E] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-[#0F766E]" />
          <span>গুদাম / স্টোরেজ</span>
        </button>
        <button
          type="button"
          onClick={() => addRowWithLabel('অন্যান্য খরচ')}
          className="min-h-[44px] px-3 rounded-xl border border-[#0F766E]/40 bg-[#0F766E]/5 hover:bg-[#0F766E]/10 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] inline-flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>অন্যান্য খরচ যোগ করুন</span>
        </button>
      </div>
    </div>
  );
};

/* ============================================================================
 * Per-Unit Breakdown Row with Formula Working & Manual Override
 * ========================================================================== */

const PerUnitBreakdownRow: React.FC<{
  label: string;
  working: string;
  autoValue: number | null;
  effectiveValue: number | null;
  overrideText?: string;
  isManual: boolean;
  isBn: boolean;
  bold?: boolean;
  onOverrideChange: (val: string | undefined) => void;
}> = ({
  label,
  working,
  autoValue,
  effectiveValue,
  overrideText,
  isManual,
  isBn,
  bold,
  onOverrideChange,
}) => {
  const [editing, setEditing] = useState(false);

  return (
    <div
      className={`p-3 rounded-xl border ${
        bold
          ? 'bg-[#FFF9EC] dark:bg-[#24201A] border-[#DFD4BC] dark:border-[#342E25]'
          : 'bg-white dark:bg-[#1C1A17] border-[#EFE9DC] dark:border-[#2E2A24]'
      } space-y-1`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span
            className={`text-xs ${
              bold
                ? 'font-extrabold text-slate-900 dark:text-slate-100'
                : 'font-semibold text-slate-700 dark:text-slate-300'
            }`}
          >
            {label}
          </span>
          {isManual && (
            <span className="ml-1.5 text-[10px] font-extrabold text-[#B45309]">ম্যানুয়াল</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {editing ? (
            <div className="flex items-center gap-1">
              <input
                type="text"
                inputMode="decimal"
                autoFocus
                value={
                  overrideText !== undefined
                    ? overrideText
                    : autoValue !== null
                    ? autoValue.toFixed(2)
                    : ''
                }
                onChange={(e) => onOverrideChange(e.target.value)}
                onBlur={() => setEditing(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setEditing(false);
                }}
                className="w-24 min-h-[40px] px-2 rounded-lg border border-[#0F766E] bg-white text-right text-base font-bold tabular-nums text-slate-900 focus:outline-none"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditing(true)}
              title="ম্যানুয়ালি পরিবর্তন করুন"
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-[#2B2721] cursor-pointer transition-colors"
            >
              <span
                className={`tabular-nums ${
                  bold
                    ? 'text-base font-extrabold text-[#0F766E] dark:text-[#5EEAD4]'
                    : 'text-sm font-bold text-slate-900 dark:text-slate-100'
                }`}
              >
                {effectiveValue !== null ? fmtPaisa(effectiveValue, isBn) : '—'}
              </span>
              <Pencil className="w-3 h-3 text-slate-400" />
            </button>
          )}

          {isManual && (
            <button
              type="button"
              onClick={() => {
                onOverrideChange(undefined);
                setEditing(false);
              }}
              title="অটো হিসাবে ফিরুন"
              className="p-1.5 rounded-lg text-slate-500 hover:text-[#0F766E] hover:bg-slate-100 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="font-mono text-[11px] text-slate-500 tabular-nums break-words">
        {working}
        {isManual && autoValue !== null ? ` (অটো: ${fmtPaisa(autoValue, isBn)})` : ''}
      </div>
    </div>
  );
};

/* ============================================================================
 * Compact Inline Manual Override Cell for Multi-Product Cards
 * ========================================================================== */

const InlineOverrideCell: React.FC<{
  autoValue: number | null;
  effectiveValue: number | null;
  overrideText?: string;
  isManual: boolean;
  isBn: boolean;
  highlightMarigold?: boolean;
  alignLeft?: boolean;
  onChange: (val: string | undefined) => void;
}> = ({
  autoValue,
  effectiveValue,
  overrideText,
  isManual,
  isBn,
  highlightMarigold,
  alignLeft,
  onChange,
}) => {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <input
        type="text"
        inputMode="decimal"
        autoFocus
        value={
          overrideText !== undefined
            ? overrideText
            : autoValue !== null
            ? autoValue.toFixed(2)
            : ''
        }
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') setEditing(false);
        }}
        className="w-24 min-h-[40px] px-2 rounded-lg border border-[#0F766E] bg-white text-right text-base font-bold tabular-nums text-slate-900 focus:outline-none"
      />
    );
  }

  return (
    <div className={`inline-flex flex-col ${alignLeft ? 'items-start' : 'items-end'}`}>
      <div className="inline-flex items-center gap-1">
        <button
          type="button"
          onClick={() => setEditing(true)}
          title="ম্যানুয়ালি পরিবর্তন করুন"
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg cursor-pointer tabular-nums transition-colors ${
            highlightMarigold
              ? 'text-sm font-extrabold bg-[#0B4F4A] text-[#F2A007] hover:bg-[#0F766E]'
              : 'font-bold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#2B2721]'
          }`}
        >
          <span>{effectiveValue !== null ? fmtPaisa(effectiveValue, isBn) : '—'}</span>
          <Pencil
            className={`w-2.5 h-2.5 ${highlightMarigold ? 'text-teal-200' : 'text-slate-400'}`}
          />
        </button>
        {isManual && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            title="অটো হিসাবে ফিরুন"
            className="p-1 text-slate-400 hover:text-[#0F766E] cursor-pointer"
          >
            <Undo2 className="w-3 h-3" />
          </button>
        )}
      </div>
      {isManual && <span className="text-[10px] font-bold text-[#B45309]">ম্যানুয়াল</span>}
    </div>
  );
};
