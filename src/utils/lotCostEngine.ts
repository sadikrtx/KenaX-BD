import {
  MARGIN_MAX,
  MARGIN_MIN,
  validateNumericField,
  type FieldValidation,
} from '../components/admin/SellingPriceCalculator';

export const LOT_UNIT_PRESETS = [
  'পিস',
  'কেজি',
  'লিটার',
  'মিলি',
  'গজ',
  'মিটার',
  'ডজন',
] as const;

export const LOT_MARGIN_TABLE_PRESETS = [15, 20, 25, 30] as const;

export type LotUnitPreset = (typeof LOT_UNIT_PRESETS)[number] | 'custom';
export type LotAllocationBasis = 'quantity' | 'weight' | 'volume';

export interface LotCostRowInput {
  id: string;
  label: string;
  amount: string;
}

export interface LotManualOverrides {
  purchasePerUnit?: string;
  bringingPerUnit?: string;
  totalPerUnit?: string;
}

export interface SingleLotInputState {
  sourceName: string;
  memoNumber: string;
  unitPreset: LotUnitPreset;
  customUnit: string;
  entryMode: 'direct' | 'carton';
  quantity: string;
  cartonCount: string;
  unitsPerCarton: string;
  totalPurchasePrice: string;
  wholesaleDiscountPercent: string;
  // H2: Optional second purchase batch for weighted average
  hasSecondBatch: boolean;
  secondBatchQuantity: string;
  secondBatchPurchasePrice: string;
  // Bringing costs pool
  costRows: LotCostRowInput[];
  // Optional wastage %
  wastagePercent: string;
  // Active selling price / margin for G3 break-even & copy
  targetMarginPercent: number;
  sellingPriceInput: string;
  isSellingPriceManual: boolean;
  // G2: Reverse calculation inputs
  reverseTargetPrice: string;
  reverseTargetMargin: string;
  // D: Manual overrides for per-unit figures
  manualOverrides: LotManualOverrides;
}

export interface MultiLotProductRowInput {
  id: string;
  selectedProductId: string;
  name: string;
  quantity: string;
  unitPreset: LotUnitPreset;
  customUnit: string;
  totalPurchasePrice: string;
  weightPerUnitKg: string;
  volumePerUnit: string;
  volumeUnitLabel: string;
  manualOverrides: LotManualOverrides;
}

export interface MultiLotInputState {
  sourceName: string;
  memoNumber: string;
  allocationBasis: LotAllocationBasis;
  costRows: LotCostRowInput[];
  wastagePercent: string;
  targetMarginPercent: number;
  rows: MultiLotProductRowInput[];
}

export function resolveUnitLabel(unitPreset: LotUnitPreset, customUnit: string): string {
  if (unitPreset === 'custom') {
    const trimmed = customUnit.trim();
    return trimmed || 'ইউনিট';
  }
  return unitPreset;
}

/**
 * H3: Round price to nearest ৳10 (minimum 10 if positive).
 * Never auto-called — triggered only on explicit owner button tap.
 */
export function roundToNearestTen(price: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  const rounded = Math.round(price / 10) * 10;
  return rounded > 0 ? rounded : 10;
}

/**
 * H3: Round price to nearest integer ending in 9 (e.g. 487 → 489; 489 → 489 unchanged; 1000 → 999).
 * Ties round upward to the higher 9-ending price (e.g. 484 → 489).
 */
export function roundToNearestEndingInNine(price: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  const p = Math.round(price);
  if (p <= 0) return 9;
  if (p % 10 === 9) return p;

  const baseTen = Math.floor(p / 10) * 10;
  const upper = baseTen + 9;
  const lower = baseTen - 1; // ends in 9 (or -1 if baseTen === 0)

  const distUp = upper - p;
  const distDown = lower > 0 ? p - lower : Number.POSITIVE_INFINITY;

  return distUp <= distDown ? upper : lower;
}

export function formatMoneyPaisa(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  return `৳${safe.toLocaleString('en-BD', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatMoneyWhole(val: number): string {
  const safe = Number.isFinite(val) ? Math.round(val) : 0;
  return `৳${safe.toLocaleString('en-BD', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export function formatMoneySmart(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  const hasCents = Math.abs(safe - Math.round(safe)) >= 0.005;
  return hasCents ? formatMoneyPaisa(safe) : formatMoneyWhole(safe);
}

export function formatNumberClean(val: number, maxDecimals = 2): string {
  if (!Number.isFinite(val)) return '0';
  return val.toLocaleString('en-BD', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

export function formatInputDecimalValue(val: number): string {
  if (!Number.isFinite(val)) return '';
  const rounded = Math.round(val * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

export interface ValidatedCostRow {
  id: string;
  label: string;
  amount: number;
  validation: FieldValidation;
}

export interface SingleLotComputation {
  unitLabel: string;
  hasValidQuantity: boolean;
  quantityErrorBn: string | null;
  // Batch 1 & Batch 2 quantities and gross prices
  batch1Qty: number;
  batch1GrossPrice: number;
  batch1PerUnit: number | null;
  batch2Qty: number;
  batch2GrossPrice: number;
  batch2PerUnit: number | null;
  combinedQuantity: number;
  grossPurchaseTotal: number;
  // H1 Wholesale discount
  wholesaleDiscountPercent: number;
  hasWholesaleDiscount: boolean;
  discountAmount: number;
  effectivePurchaseTotal: number;
  // Bringing costs
  validatedCostRows: ValidatedCostRow[];
  totalExtraCosts: number;
  includedCostLabels: string[];
  grandLotCashOutlay: number;
  // Auto computed per-unit figures
  autoPurchasePerUnit: number | null;
  autoBringingPerUnit: number | null;
  autoTotalPerUnit: number | null;
  // Effective per-unit figures (after optional manual overrides)
  purchasePerUnit: number | null;
  bringingPerUnit: number | null;
  totalPerUnit: number | null;
  isPurchaseManual: boolean;
  isBringingManual: boolean;
  isTotalManual: boolean;
  // E: Wastage %
  wastagePercent: number;
  hasWastage: boolean;
  effectiveCostAfterWastage: number | null;
  // Final cost sent to main calculator & downstream margin/break-even
  finalUnitCostForDownstream: number | null;
  // H5: Margin comparison table (15% / 20% / 25% / 30%)
  marginTable: Array<{
    margin: number;
    proposedPrice: number;
    profitPerUnit: number;
  }>;
  // Active selling price & G3 Break-Even
  safeMargin: number;
  proposedSellingPrice: number | null;
  activeSellingPrice: number | null;
  activeProfitPerUnit: number | null;
  breakEvenUnits: number | null;
  // G2: Reverse calculation
  reverseTargetPrice: number;
  reverseTargetMargin: number;
  reverseHasResult: boolean;
  reverseMaxUnitCost: number | null;
  reverseMaxLotBudget: number | null;
  reverseBudgetDiff: number | null; // negative = overrun
  // Field validations
  validations: {
    quantity: FieldValidation;
    cartonCount: FieldValidation;
    unitsPerCarton: FieldValidation;
    totalPurchasePrice: FieldValidation;
    wholesaleDiscountPercent: FieldValidation;
    secondBatchQuantity: FieldValidation;
    secondBatchPurchasePrice: FieldValidation;
    wastagePercent: FieldValidation;
    sellingPriceInput: FieldValidation;
    reverseTargetPrice: FieldValidation;
    reverseTargetMargin: FieldValidation;
    manualPurchase: FieldValidation;
    manualBringing: FieldValidation;
    manualTotal: FieldValidation;
  };
}

export function computeSingleLot(state: SingleLotInputState): SingleLotComputation {
  const unitLabel = resolveUnitLabel(state.unitPreset, state.customUnit);

  const vQty = validateNumericField(state.quantity, {
    strictPositive: true,
    labelBn: 'মোট পরিমাণ',
    labelEn: 'Total quantity',
  });
  const vCartons = validateNumericField(state.cartonCount, {
    strictPositive: true,
    labelBn: 'কার্টন সংখ্যা',
    labelEn: 'Cartons',
  });
  const vPerCarton = validateNumericField(state.unitsPerCarton, {
    strictPositive: true,
    labelBn: 'প্রতি কার্টনে পরিমাণ',
    labelEn: 'Units per carton',
  });
  const vPurchase = validateNumericField(state.totalPurchasePrice);
  const vDiscount = validateNumericField(state.wholesaleDiscountPercent, {
    max: 99.9,
    labelBn: 'পাইকারি ছাড়',
    labelEn: 'Wholesale discount',
  });
  const vBatch2Qty = validateNumericField(state.secondBatchQuantity);
  const vBatch2Price = validateNumericField(state.secondBatchPurchasePrice);
  const vWastage = validateNumericField(state.wastagePercent, {
    max: 99,
    labelBn: 'নষ্ট / ক্ষতি',
    labelEn: 'Wastage',
  });
  const vSelling = validateNumericField(state.sellingPriceInput);
  const vRevPrice = validateNumericField(state.reverseTargetPrice);
  const vRevMargin = validateNumericField(state.reverseTargetMargin, {
    min: MARGIN_MIN,
    max: MARGIN_MAX,
    labelBn: 'লক্ষ্য মার্জিন',
    labelEn: 'Target margin',
  });

  const vManPurchase = validateNumericField(state.manualOverrides.purchasePerUnit ?? '');
  const vManBringing = validateNumericField(state.manualOverrides.bringingPerUnit ?? '');
  const vManTotal = validateNumericField(state.manualOverrides.totalPerUnit ?? '');

  // Batch 1 quantity (direct vs carton)
  const batch1Qty =
    state.entryMode === 'carton'
      ? vCartons.isValid && !vCartons.isEmpty && vPerCarton.isValid && !vPerCarton.isEmpty
        ? vCartons.value * vPerCarton.value
        : 0
      : vQty.isValid && !vQty.isEmpty
      ? vQty.value
      : 0;

  const batch1GrossPrice = vPurchase.isValid ? vPurchase.value : 0;

  const batch2Qty =
    state.hasSecondBatch && vBatch2Qty.isValid && !vBatch2Qty.isEmpty && vBatch2Qty.value > 0
      ? vBatch2Qty.value
      : 0;
  const batch2GrossPrice =
    state.hasSecondBatch && vBatch2Price.isValid && !vBatch2Price.isEmpty && vBatch2Price.value > 0
      ? vBatch2Price.value
      : 0;

  const combinedQuantity = batch1Qty + batch2Qty;
  const hasValidQuantity = combinedQuantity > 0;

  let quantityErrorBn: string | null = null;
  if (!hasValidQuantity) {
    if (state.entryMode === 'carton') {
      quantityErrorBn =
        vCartons.errorBn ||
        vPerCarton.errorBn ||
        'সঠিক কার্টন সংখ্যা ও প্রতি কার্টনে পরিমাণ দিন (০-এর বেশি)';
    } else {
      quantityErrorBn = vQty.errorBn || 'মোট পরিমাণ ০-এর বেশি হতে হবে — পরিমাণ ছাড়া ভাগ করা যাবে না';
    }
  }

  // H1 Wholesale discount on purchase price
  const wholesaleDiscountPercent =
    vDiscount.isValid && !vDiscount.isEmpty && vDiscount.value > 0 ? vDiscount.value : 0;
  const hasWholesaleDiscount = wholesaleDiscountPercent > 0;
  const grossPurchaseTotal = batch1GrossPrice + batch2GrossPrice;
  const discountAmount = hasWholesaleDiscount
    ? grossPurchaseTotal * (wholesaleDiscountPercent / 100)
    : 0;
  const effectivePurchaseTotal = Math.max(0, grossPurchaseTotal - discountAmount);

  // Per-batch effective per-unit prices (for H2 display)
  const discountMultiplier = 1 - wholesaleDiscountPercent / 100;
  const batch1PerUnit =
    batch1Qty > 0 ? (batch1GrossPrice * discountMultiplier) / batch1Qty : null;
  const batch2PerUnit =
    batch2Qty > 0 ? (batch2GrossPrice * discountMultiplier) / batch2Qty : null;

  // Bringing costs rows
  const validatedCostRows: ValidatedCostRow[] = state.costRows.map((row) => {
    const validation = validateNumericField(row.amount);
    return {
      id: row.id,
      label: row.label.trim() || 'অতিরিক্ত খরচ',
      amount: validation.isValid ? validation.value : 0,
      validation,
    };
  });

  const totalExtraCosts = validatedCostRows.reduce((sum, r) => sum + r.amount, 0);
  const grandLotCashOutlay = effectivePurchaseTotal + totalExtraCosts;

  const includedCostLabels: string[] = [];
  if (effectivePurchaseTotal > 0) {
    includedCostLabels.push(
      hasWholesaleDiscount
        ? `লট ক্রয়মূল্য (${formatMoneyWhole(grossPurchaseTotal)} − ${wholesaleDiscountPercent}% ছাড় = ${formatMoneyWhole(effectivePurchaseTotal)})`
        : `লট ক্রয়মূল্য (${formatMoneyWhole(effectivePurchaseTotal)})`
    );
  }
  for (const r of validatedCostRows) {
    if (r.amount > 0) {
      includedCostLabels.push(`${r.label} (${formatMoneyWhole(r.amount)})`);
    }
  }

  // Auto per-unit values (strictly guarded against division by 0)
  const autoPurchasePerUnit = hasValidQuantity
    ? effectivePurchaseTotal / combinedQuantity
    : null;
  const autoBringingPerUnit = hasValidQuantity ? totalExtraCosts / combinedQuantity : null;
  const autoTotalPerUnit =
    autoPurchasePerUnit !== null && autoBringingPerUnit !== null
      ? autoPurchasePerUnit + autoBringingPerUnit
      : null;

  // D: Manual overrides (never locked; downstream recomputes from typed value)
  const isPurchaseManual =
    state.manualOverrides.purchasePerUnit !== undefined &&
    state.manualOverrides.purchasePerUnit.trim() !== '' &&
    vManPurchase.isValid;
  const isBringingManual =
    state.manualOverrides.bringingPerUnit !== undefined &&
    state.manualOverrides.bringingPerUnit.trim() !== '' &&
    vManBringing.isValid;
  const isTotalManual =
    state.manualOverrides.totalPerUnit !== undefined &&
    state.manualOverrides.totalPerUnit.trim() !== '' &&
    vManTotal.isValid;

  const purchasePerUnit = isPurchaseManual ? vManPurchase.value : autoPurchasePerUnit;
  const bringingPerUnit = isBringingManual ? vManBringing.value : autoBringingPerUnit;
  const derivedTotalPerUnit =
    purchasePerUnit !== null && bringingPerUnit !== null
      ? purchasePerUnit + bringingPerUnit
      : null;
  const totalPerUnit = isTotalManual ? vManTotal.value : derivedTotalPerUnit;

  // E: Wastage %
  const wastagePercent =
    vWastage.isValid && !vWastage.isEmpty && vWastage.value > 0 ? vWastage.value : 0;
  const hasWastage = wastagePercent > 0 && wastagePercent < 100;
  const effectiveCostAfterWastage =
    hasWastage && totalPerUnit !== null ? totalPerUnit / (1 - wastagePercent / 100) : null;

  if (hasWastage) {
    includedCostLabels.push(`নষ্ট / ক্ষতি সমন্বয় (${wastagePercent}%)`);
  }

  const finalUnitCostForDownstream =
    effectiveCostAfterWastage !== null ? effectiveCostAfterWastage : totalPerUnit;

  // H5: Margin comparison table (15% / 20% / 25% / 30%)
  const marginTable = LOT_MARGIN_TABLE_PRESETS.map((margin) => {
    if (finalUnitCostForDownstream === null || finalUnitCostForDownstream <= 0) {
      return { margin, proposedPrice: 0, profitPerUnit: 0 };
    }
    const price = finalUnitCostForDownstream / (1 - margin / 100);
    return {
      margin,
      proposedPrice: price,
      profitPerUnit: price - finalUnitCostForDownstream,
    };
  });

  // Active selling price & G3 break-even pieces
  const safeMargin = Math.min(
    MARGIN_MAX,
    Math.max(MARGIN_MIN, Number.isFinite(state.targetMarginPercent) ? state.targetMarginPercent : 25)
  );
  const proposedSellingPrice =
    finalUnitCostForDownstream !== null && finalUnitCostForDownstream > 0
      ? finalUnitCostForDownstream / (1 - safeMargin / 100)
      : null;

  const manualSellProvided =
    state.isSellingPriceManual && !vSelling.isEmpty && vSelling.isValid && vSelling.value > 0;
  const activeSellingPrice = manualSellProvided
    ? vSelling.value
    : state.isSellingPriceManual
    ? null
    : proposedSellingPrice;

  const activeProfitPerUnit =
    activeSellingPrice !== null && finalUnitCostForDownstream !== null
      ? activeSellingPrice - finalUnitCostForDownstream
      : null;

  const breakEvenUnits =
    activeSellingPrice !== null && activeSellingPrice > 0 && grandLotCashOutlay > 0
      ? Math.max(1, Math.ceil(grandLotCashOutlay / activeSellingPrice - 1e-9))
      : null;

  // G2: Reverse calculation
  const reverseTargetPrice =
    vRevPrice.isValid && !vRevPrice.isEmpty && vRevPrice.value > 0 ? vRevPrice.value : 0;
  const reverseTargetMargin =
    vRevMargin.isValid && !vRevMargin.isEmpty
      ? Math.min(MARGIN_MAX, Math.max(MARGIN_MIN, vRevMargin.value))
      : safeMargin;
  const reverseHasResult = reverseTargetPrice > 0;
  const reverseMaxUnitCost = reverseHasResult
    ? reverseTargetPrice * (1 - reverseTargetMargin / 100)
    : null;
  const reverseMaxLotBudget =
    reverseMaxUnitCost !== null && hasValidQuantity
      ? reverseMaxUnitCost * combinedQuantity - totalExtraCosts
      : null;
  const reverseBudgetDiff =
    reverseMaxLotBudget !== null && effectivePurchaseTotal > 0
      ? reverseMaxLotBudget - effectivePurchaseTotal
      : null;

  return {
    unitLabel,
    hasValidQuantity,
    quantityErrorBn,
    batch1Qty,
    batch1GrossPrice,
    batch1PerUnit,
    batch2Qty,
    batch2GrossPrice,
    batch2PerUnit,
    combinedQuantity,
    grossPurchaseTotal,
    wholesaleDiscountPercent,
    hasWholesaleDiscount,
    discountAmount,
    effectivePurchaseTotal,
    validatedCostRows,
    totalExtraCosts,
    includedCostLabels,
    grandLotCashOutlay,
    autoPurchasePerUnit,
    autoBringingPerUnit,
    autoTotalPerUnit,
    purchasePerUnit,
    bringingPerUnit,
    totalPerUnit,
    isPurchaseManual,
    isBringingManual,
    isTotalManual,
    wastagePercent,
    hasWastage,
    effectiveCostAfterWastage,
    finalUnitCostForDownstream,
    marginTable,
    safeMargin,
    proposedSellingPrice,
    activeSellingPrice,
    activeProfitPerUnit,
    breakEvenUnits,
    reverseTargetPrice,
    reverseTargetMargin,
    reverseHasResult,
    reverseMaxUnitCost,
    reverseMaxLotBudget,
    reverseBudgetDiff,
    validations: {
      quantity: vQty,
      cartonCount: vCartons,
      unitsPerCarton: vPerCarton,
      totalPurchasePrice: vPurchase,
      wholesaleDiscountPercent: vDiscount,
      secondBatchQuantity: vBatch2Qty,
      secondBatchPurchasePrice: vBatch2Price,
      wastagePercent: vWastage,
      sellingPriceInput: vSelling,
      reverseTargetPrice: vRevPrice,
      reverseTargetMargin: vRevMargin,
      manualPurchase: vManPurchase,
      manualBringing: vManBringing,
      manualTotal: vManTotal,
    },
  };
}

export interface TwoLotComparisonResult {
  comparable: boolean;
  lotAUnitCost: number;
  lotBUnitCost: number;
  cheaperLot: 'A' | 'B' | 'equal';
  diffPerUnit: number;
  diffPercent: number;
  savingsOnCheaperLotQty: number;
  cheaperLotQty: number;
  cheaperLotUnitLabel: string;
}

/**
 * G1: Compare Lot A vs Lot B per-unit total cost (using effective unit cost including wastage if set).
 */
export function compareTwoLots(
  lotA: SingleLotComputation,
  lotB: SingleLotComputation
): TwoLotComparisonResult | null {
  const costA = lotA.finalUnitCostForDownstream;
  const costB = lotB.finalUnitCostForDownstream;
  if (costA === null || costB === null || costA <= 0 || costB <= 0) {
    return null;
  }

  const eps = 0.0001;
  if (Math.abs(costA - costB) < eps) {
    return {
      comparable: true,
      lotAUnitCost: costA,
      lotBUnitCost: costB,
      cheaperLot: 'equal',
      diffPerUnit: 0,
      diffPercent: 0,
      savingsOnCheaperLotQty: 0,
      cheaperLotQty: lotA.combinedQuantity,
      cheaperLotUnitLabel: lotA.unitLabel,
    };
  }

  const cheaperLot: 'A' | 'B' = costA < costB ? 'A' : 'B';
  const higher = Math.max(costA, costB);
  const lower = Math.min(costA, costB);
  const diffPerUnit = higher - lower;
  const diffPercent = higher > 0 ? (diffPerUnit / higher) * 100 : 0;
  const cheaperComp = cheaperLot === 'A' ? lotA : lotB;
  const savingsOnCheaperLotQty = diffPerUnit * cheaperComp.combinedQuantity;

  return {
    comparable: true,
    lotAUnitCost: costA,
    lotBUnitCost: costB,
    cheaperLot,
    diffPerUnit,
    diffPercent,
    savingsOnCheaperLotQty,
    cheaperLotQty: cheaperComp.combinedQuantity,
    cheaperLotUnitLabel: cheaperComp.unitLabel,
  };
}

export interface MultiLotRowComputation {
  id: string;
  name: string;
  unitLabel: string;
  quantity: number;
  hasValidQuantity: boolean;
  totalPurchasePrice: number;
  basisWeightValue: number;
  basisMissingNoteBn: string | null;
  includedInBasis: boolean;
  sharePercent: number; // 0..100
  allocatedExtraTotal: number;
  autoPurchasePerUnit: number | null;
  autoBringingPerUnit: number | null;
  autoTotalPerUnit: number | null;
  purchasePerUnit: number | null;
  bringingPerUnit: number | null;
  totalPerUnit: number | null;
  isPurchaseManual: boolean;
  isBringingManual: boolean;
  isTotalManual: boolean;
  effectiveCostAfterWastage: number | null;
  finalUnitCost: number | null;
  proposedSellingPrice: number | null;
  profitPerUnit: number | null;
  validations: {
    quantity: FieldValidation;
    totalPurchasePrice: FieldValidation;
    weightPerUnitKg: FieldValidation;
    volumePerUnit: FieldValidation;
    manualPurchase: FieldValidation;
    manualBringing: FieldValidation;
    manualTotal: FieldValidation;
  };
}

export interface MultiLotComputation {
  allocationBasis: LotAllocationBasis;
  validatedCostRows: ValidatedCostRow[];
  totalExtraCosts: number;
  totalPurchasePool: number;
  grandTotalPool: number;
  wastagePercent: number;
  hasWastage: boolean;
  safeMargin: number;
  rows: MultiLotRowComputation[];
  eligibleCount: number;
  totalBasisWeight: number;
  sumOfSharesPercent: number;
  sumOfAllocatedExtra: number;
  poolCheckPassed: boolean;
  includedCostLabels: string[];
  wastageValidation: FieldValidation;
}

/**
 * C: Multi-product lot allocation engine.
 * Splits shared bringing-cost pool by quantity / total weight / total volume.
 * Rows missing the required basis metric are honestly excluded with a Bangla note.
 * Reconciles shares to 100.0% and allocated amounts to exact totalExtraCosts (in paisa).
 */
export function computeMultiLot(state: MultiLotInputState): MultiLotComputation {
  const vWastage = validateNumericField(state.wastagePercent, {
    max: 99,
    labelBn: 'নষ্ট / ক্ষতি',
    labelEn: 'Wastage',
  });
  const wastagePercent =
    vWastage.isValid && !vWastage.isEmpty && vWastage.value > 0 ? vWastage.value : 0;
  const hasWastage = wastagePercent > 0 && wastagePercent < 100;

  const safeMargin = Math.min(
    MARGIN_MAX,
    Math.max(MARGIN_MIN, Number.isFinite(state.targetMarginPercent) ? state.targetMarginPercent : 25)
  );

  const validatedCostRows: ValidatedCostRow[] = state.costRows.map((row) => {
    const validation = validateNumericField(row.amount);
    return {
      id: row.id,
      label: row.label.trim() || 'অতিরিক্ত খরচ',
      amount: validation.isValid ? validation.value : 0,
      validation,
    };
  });

  const totalExtraCosts = validatedCostRows.reduce((s, r) => s + r.amount, 0);

  // First pass: validate every row & compute basis metric
  const preRows = state.rows.map((row, idx) => {
    const vQty = validateNumericField(row.quantity, {
      strictPositive: true,
      labelBn: 'পরিমাণ',
      labelEn: 'Quantity',
    });
    const vPurchase = validateNumericField(row.totalPurchasePrice);
    const vWeight = validateNumericField(row.weightPerUnitKg, {
      strictPositive: true,
      labelBn: 'ওজন',
      labelEn: 'Weight',
    });
    const vVolume = validateNumericField(row.volumePerUnit, {
      strictPositive: true,
      labelBn: 'জায়গা/ভলিউম',
      labelEn: 'Volume',
    });
    const vManP = validateNumericField(row.manualOverrides.purchasePerUnit ?? '');
    const vManB = validateNumericField(row.manualOverrides.bringingPerUnit ?? '');
    const vManT = validateNumericField(row.manualOverrides.totalPerUnit ?? '');

    const qty = vQty.isValid && !vQty.isEmpty && vQty.value > 0 ? vQty.value : 0;
    const hasValidQuantity = qty > 0;
    const purchase = vPurchase.isValid ? vPurchase.value : 0;
    const unitLabel = resolveUnitLabel(row.unitPreset, row.customUnit);

    let basisWeightValue = 0;
    let basisMissingNoteBn: string | null = null;
    let includedInBasis = false;

    if (!hasValidQuantity) {
      basisMissingNoteBn = 'পরিমাণ নেই — এই বণ্টন থেকে বাদ রাখা হয়েছে';
    } else if (state.allocationBasis === 'quantity') {
      basisWeightValue = qty;
      includedInBasis = true;
    } else if (state.allocationBasis === 'weight') {
      if (vWeight.isValid && !vWeight.isEmpty && vWeight.value > 0) {
        basisWeightValue = qty * vWeight.value;
        includedInBasis = true;
      } else {
        basisMissingNoteBn = 'প্রতি ইউনিট ওজন (কেজি) নেই — ওজন বণ্টন থেকে বাদ রাখা হয়েছে';
      }
    } else {
      if (vVolume.isValid && !vVolume.isEmpty && vVolume.value > 0) {
        basisWeightValue = qty * vVolume.value;
        includedInBasis = true;
      } else {
        basisMissingNoteBn = 'প্রতি ইউনিট জায়গা/ভলিউম নেই — জায়গা বণ্টন থেকে বাদ রাখা হয়েছে';
      }
    }

    return {
      row,
      idx,
      name: row.name.trim() || `পণ্য ${idx + 1}`,
      unitLabel,
      qty,
      hasValidQuantity,
      purchase,
      basisWeightValue,
      basisMissingNoteBn,
      includedInBasis,
      vQty,
      vPurchase,
      vWeight,
      vVolume,
      vManP,
      vManB,
      vManT,
    };
  });

  const eligibleIndices = preRows
    .map((r, i) => (r.includedInBasis ? i : -1))
    .filter((i) => i >= 0);

  const totalBasisWeight = eligibleIndices.reduce(
    (sum, i) => sum + preRows[i].basisWeightValue,
    0
  );

  // Allocate exact pool in paisa (cents) using largest-remainder method so sum === totalExtraCosts exactly
  const allocatedCents = new Array<number>(preRows.length).fill(0);
  const shareTenths = new Array<number>(preRows.length).fill(0); // tenths of a percent, sum = 1000 (=100.0%)

  if (eligibleIndices.length > 0 && totalBasisWeight > 0) {
    // 1. Exact share % to 0.1% precision summing to 100.0%
    const rawShares = eligibleIndices.map((i) => ({
      i,
      exact: (preRows[i].basisWeightValue / totalBasisWeight) * 1000,
    }));
    let shareFloorSum = 0;
    const shareRemainders = rawShares.map((item) => {
      const fl = Math.floor(item.exact);
      shareTenths[item.i] = fl;
      shareFloorSum += fl;
      return { i: item.i, rem: item.exact - fl };
    });
    shareRemainders.sort((a, b) => b.rem - a.rem);
    let shareLeft = 1000 - shareFloorSum;
    for (let k = 0; k < shareLeft && k < shareRemainders.length; k++) {
      shareTenths[shareRemainders[k].i] += 1;
    }

    // 2. Exact allocated extra cost in paisa summing to Math.round(totalExtraCosts * 100)
    const totalPoolCents = Math.round(totalExtraCosts * 100);
    const rawAlloc = eligibleIndices.map((i) => ({
      i,
      exact: (preRows[i].basisWeightValue / totalBasisWeight) * totalPoolCents,
    }));
    let allocFloorSum = 0;
    const allocRemainders = rawAlloc.map((item) => {
      const fl = Math.floor(item.exact);
      allocatedCents[item.i] = fl;
      allocFloorSum += fl;
      return { i: item.i, rem: item.exact - fl };
    });
    allocRemainders.sort((a, b) => b.rem - a.rem);
    let centsLeft = totalPoolCents - allocFloorSum;
    for (let k = 0; k < centsLeft && k < allocRemainders.length; k++) {
      allocatedCents[allocRemainders[k].i] += 1;
    }
  }

  const rows: MultiLotRowComputation[] = preRows.map((p, idx) => {
    const sharePercent = shareTenths[idx] / 10;
    const allocatedExtraTotal = allocatedCents[idx] / 100;

    const autoPurchasePerUnit = p.hasValidQuantity ? p.purchase / p.qty : null;
    const autoBringingPerUnit = p.hasValidQuantity ? allocatedExtraTotal / p.qty : null;
    const autoTotalPerUnit =
      autoPurchasePerUnit !== null && autoBringingPerUnit !== null
        ? autoPurchasePerUnit + autoBringingPerUnit
        : null;

    const isPurchaseManual =
      p.row.manualOverrides.purchasePerUnit !== undefined &&
      p.row.manualOverrides.purchasePerUnit.trim() !== '' &&
      p.vManP.isValid;
    const isBringingManual =
      p.row.manualOverrides.bringingPerUnit !== undefined &&
      p.row.manualOverrides.bringingPerUnit.trim() !== '' &&
      p.vManB.isValid;
    const isTotalManual =
      p.row.manualOverrides.totalPerUnit !== undefined &&
      p.row.manualOverrides.totalPerUnit.trim() !== '' &&
      p.vManT.isValid;

    const purchasePerUnit = isPurchaseManual ? p.vManP.value : autoPurchasePerUnit;
    const bringingPerUnit = isBringingManual ? p.vManB.value : autoBringingPerUnit;
    const derivedTotal =
      purchasePerUnit !== null && bringingPerUnit !== null
        ? purchasePerUnit + bringingPerUnit
        : null;
    const totalPerUnit = isTotalManual ? p.vManT.value : derivedTotal;

    const effectiveCostAfterWastage =
      hasWastage && totalPerUnit !== null ? totalPerUnit / (1 - wastagePercent / 100) : null;
    const finalUnitCost =
      effectiveCostAfterWastage !== null ? effectiveCostAfterWastage : totalPerUnit;

    const proposedSellingPrice =
      finalUnitCost !== null && finalUnitCost > 0
        ? finalUnitCost / (1 - safeMargin / 100)
        : null;
    const profitPerUnit =
      proposedSellingPrice !== null && finalUnitCost !== null
        ? proposedSellingPrice - finalUnitCost
        : null;

    return {
      id: p.row.id,
      name: p.name,
      unitLabel: p.unitLabel,
      quantity: p.qty,
      hasValidQuantity: p.hasValidQuantity,
      totalPurchasePrice: p.purchase,
      basisWeightValue: p.basisWeightValue,
      basisMissingNoteBn: p.basisMissingNoteBn,
      includedInBasis: p.includedInBasis,
      sharePercent,
      allocatedExtraTotal,
      autoPurchasePerUnit,
      autoBringingPerUnit,
      autoTotalPerUnit,
      purchasePerUnit,
      bringingPerUnit,
      totalPerUnit,
      isPurchaseManual,
      isBringingManual,
      isTotalManual,
      effectiveCostAfterWastage,
      finalUnitCost,
      proposedSellingPrice,
      profitPerUnit,
      validations: {
        quantity: p.vQty,
        totalPurchasePrice: p.vPurchase,
        weightPerUnitKg: p.vWeight,
        volumePerUnit: p.vVolume,
        manualPurchase: p.vManP,
        manualBringing: p.vManB,
        manualTotal: p.vManT,
      },
    };
  });

  const totalPurchasePool = rows.reduce((s, r) => s + r.totalPurchasePrice, 0);
  const sumOfSharesPercent =
    eligibleIndices.length > 0
      ? shareTenths.reduce((s, t) => s + t, 0) / 10
      : 0;
  const sumOfAllocatedExtra =
    eligibleIndices.length > 0
      ? allocatedCents.reduce((s, c) => s + c, 0) / 100
      : 0;
  const poolCheckPassed =
    eligibleIndices.length > 0 &&
    Math.abs(sumOfSharesPercent - 100) < 0.001 &&
    Math.abs(sumOfAllocatedExtra - totalExtraCosts) < 0.005;

  const includedCostLabels: string[] = [];
  if (totalPurchasePool > 0) {
    includedCostLabels.push(`মোট ক্রয়মূল্য (${formatMoneyWhole(totalPurchasePool)})`);
  }
  for (const r of validatedCostRows) {
    if (r.amount > 0) {
      includedCostLabels.push(`${r.label} (${formatMoneyWhole(r.amount)})`);
    }
  }
  if (hasWastage) {
    includedCostLabels.push(`নষ্ট / ক্ষতি সমন্বয় (${wastagePercent}%)`);
  }

  return {
    allocationBasis: state.allocationBasis,
    validatedCostRows,
    totalExtraCosts,
    totalPurchasePool,
    grandTotalPool: totalPurchasePool + totalExtraCosts,
    wastagePercent,
    hasWastage,
    safeMargin,
    rows,
    eligibleCount: eligibleIndices.length,
    totalBasisWeight,
    sumOfSharesPercent,
    sumOfAllocatedExtra,
    poolCheckPassed,
    includedCostLabels,
    wastageValidation: vWastage,
  };
}

/**
 * Safe HTML escaping for H4 hidden-iframe printing (zero XSS, zero window.open).
 */
function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function printHtmlDocumentViaHiddenIframe(html: string, title: string): void {
  if (typeof document === 'undefined') return;
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  doc.title = title;

  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  }, 250);
}

/**
 * H4: Build clean one-page Bangla Lot Summary Print HTML (Deep Teal / Marigold / Warm Ivory, NO subtitles).
 */
export function printSingleLotSheet(params: {
  lotTitle: string;
  sourceName: string;
  memoNumber: string;
  comp: SingleLotComputation;
}): void {
  const { lotTitle, sourceName, memoNumber, comp } = params;
  const u = comp.unitLabel;

  const costRowsHtml = comp.validatedCostRows
    .filter((r) => r.amount > 0)
    .map(
      (r) =>
        `<tr><td>${escapeHtml(r.label)}</td><td class="num">${escapeHtml(formatMoneyWhole(r.amount))}</td></tr>`
    )
    .join('');

  const marginRowsHtml = comp.marginTable
    .map(
      (m) =>
        `<tr>
          <td class="num">${m.margin}%</td>
          <td class="num">${escapeHtml(formatMoneyPaisa(m.proposedPrice))}</td>
          <td class="num" style="color:#15803D;font-weight:700;">+${escapeHtml(formatMoneyPaisa(m.profitPerUnit))}</td>
        </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <title>লট হিসাব — ${escapeHtml(lotTitle)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Hind Siliguri', 'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #FFF9EC; color: #0F172A; padding: 16px; }
    .sheet { max-width: 720px; margin: 0 auto; background: #FFFFFF; border: 1.5px solid #E6DFD1; border-radius: 14px; overflow: hidden; }
    .head { background: #0B4F4A; color: #FFFFFF; padding: 16px 20px; display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
    .head h1 { font-size: 20px; font-weight: 800; }
    .headline-val { font-size: 28px; font-weight: 900; color: #F2A007; font-variant-numeric: tabular-nums; }
    .body { padding: 18px 20px; display: flex; flex-direction: column; gap: 14px; }
    .meta { display: flex; flex-wrap: wrap; gap: 14px; font-size: 13px; color: #334155; border-bottom: 1px solid #EFE9DC; padding-bottom: 10px; }
    .sec-title { font-size: 13px; font-weight: 800; color: #0F766E; margin-bottom: 6px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { padding: 7px 10px; border-bottom: 1px solid #EFE9DC; text-align: left; }
    th { background: #FFF9EC; color: #475569; font-weight: 700; font-size: 12px; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .box { background: #FFF9EC; border: 1px solid #E6DFD1; border-radius: 10px; padding: 12px 14px; font-size: 13px; }
    .foot-note { font-size: 11px; color: #64748B; border-top: 1px solid #EFE9DC; padding-top: 10px; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="head">
      <div>
        <h1>${escapeHtml(lotTitle)}</h1>
      </div>
      <div style="text-align:right;">
        <div style="font-size:11px;opacity:.85;">প্রতি ${escapeHtml(u)} মোট খরচ</div>
        <div class="headline-val">${
          comp.totalPerUnit !== null ? escapeHtml(formatMoneyPaisa(comp.totalPerUnit)) : '—'
        }</div>
      </div>
    </div>
    <div class="body">
      <div class="meta">
        ${sourceName.trim() ? `<span><strong>পাইকার / সোর্স:</strong> ${escapeHtml(sourceName.trim())}</span>` : ''}
        ${memoNumber.trim() ? `<span><strong>মেমো নম্বর:</strong> ${escapeHtml(memoNumber.trim())}</span>` : ''}
        <span><strong>মোট পরিমাণ:</strong> ${escapeHtml(formatNumberClean(comp.combinedQuantity))} ${escapeHtml(u)}</span>
        <span><strong>কার্যকর লট ক্রয়মূল্য:</strong> ${escapeHtml(formatMoneyWhole(comp.effectivePurchaseTotal))}</span>
        <span><strong>মোট অতিরিক্ত খরচ:</strong> ${escapeHtml(formatMoneyWhole(comp.totalExtraCosts))}</span>
      </div>

      <div>
        <div class="sec-title">আনার খরচসমূহ</div>
        <table>
          <thead><tr><th>খরচের বিবরণ</th><th class="num">পরিমাণ</th></tr></thead>
          <tbody>
            ${costRowsHtml || '<tr><td>কোনো অতিরিক্ত খরচ নেই</td><td class="num">৳0</td></tr>'}
            <tr style="font-weight:800;"><td>মোট অতিরিক্ত খরচ</td><td class="num">${escapeHtml(formatMoneyWhole(comp.totalExtraCosts))}</td></tr>
          </tbody>
        </table>
      </div>

      <div>
        <div class="sec-title">প্রতি ${escapeHtml(u)} খরচের বিবরণ</div>
        <table>
          <tbody>
            <tr>
              <td>প্রতি ${escapeHtml(u)} ক্রয়মূল্য</td>
              <td class="num">${comp.purchasePerUnit !== null ? escapeHtml(formatMoneyPaisa(comp.purchasePerUnit)) : '—'}</td>
            </tr>
            <tr>
              <td>প্রতি ${escapeHtml(u)} গাড়ি ভাড়া / আনার খরচ</td>
              <td class="num">${comp.bringingPerUnit !== null ? escapeHtml(formatMoneyPaisa(comp.bringingPerUnit)) : '—'}</td>
            </tr>
            <tr style="font-weight:800;background:#FFF9EC;">
              <td>প্রতি ${escapeHtml(u)} মোট খরচ</td>
              <td class="num">${comp.totalPerUnit !== null ? escapeHtml(formatMoneyPaisa(comp.totalPerUnit)) : '—'}</td>
            </tr>
            ${
              comp.hasWastage && comp.effectiveCostAfterWastage !== null
                ? `<tr style="font-weight:700;"><td>প্রতি ${escapeHtml(u)} কার্যকর খরচ (নষ্ট ${comp.wastagePercent}% সহ)</td><td class="num">${escapeHtml(formatMoneyPaisa(comp.effectiveCostAfterWastage))}</td></tr>`
                : ''
            }
          </tbody>
        </table>
      </div>

      <div>
        <div class="sec-title">মার্জিন তুলনা (১৫% / ২০% / ২৫% / ৩০%)</div>
        <table>
          <thead><tr><th class="num">মার্জিন</th><th class="num">প্রস্তাবিত দাম</th><th class="num">প্রতি ${escapeHtml(u)} লাভ</th></tr></thead>
          <tbody>${marginRowsHtml}</tbody>
        </table>
      </div>

      ${
        comp.breakEvenUnits !== null && comp.activeSellingPrice !== null
          ? `<div class="box">
              <strong>শুধু লটের টাকা উঠতে ≈ ${escapeHtml(formatNumberClean(comp.breakEvenUnits, 0))} ${escapeHtml(u)} বেচতে হবে</strong>
              (বিক্রয়মূল্য ${escapeHtml(formatMoneyPaisa(comp.activeSellingPrice))} হিসাবে) — এটি শুধু লটের ক্রয় ও আনার খরচ কাভার করে।
            </div>`
          : ''
      }

      <div class="foot-note">
        কী কী খরচ ধরা হয়েছে: ${escapeHtml(comp.includedCostLabels.join(' + ') || '—')}
      </div>
    </div>
  </div>
</body>
</html>`;

  printHtmlDocumentViaHiddenIframe(html, `LotSheet-${lotTitle}`);
}

export function printMultiLotSheet(params: {
  sourceName: string;
  memoNumber: string;
  comp: MultiLotComputation;
}): void {
  const { sourceName, memoNumber, comp } = params;
  const basisLabel =
    comp.allocationBasis === 'quantity'
      ? 'পরিমাণ অনুযায়ী'
      : comp.allocationBasis === 'weight'
      ? 'ওজন অনুযায়ী'
      : 'জায়গা / স্টোরেজ অনুযায়ী';

  const rowsHtml = comp.rows
    .map(
      (r) => `<tr>
        <td><strong>${escapeHtml(r.name)}</strong></td>
        <td class="num">${escapeHtml(formatNumberClean(r.quantity))} ${escapeHtml(r.unitLabel)}</td>
        <td class="num">${r.includedInBasis ? `${r.sharePercent.toFixed(1)}%` : 'বাদ'}</td>
        <td class="num">${r.purchasePerUnit !== null ? escapeHtml(formatMoneyPaisa(r.purchasePerUnit)) : '—'}</td>
        <td class="num">${r.bringingPerUnit !== null ? escapeHtml(formatMoneyPaisa(r.bringingPerUnit)) : '—'}</td>
        <td class="num" style="font-weight:800;">${r.totalPerUnit !== null ? escapeHtml(formatMoneyPaisa(r.totalPerUnit)) : '—'}</td>
        <td class="num">${r.proposedSellingPrice !== null ? escapeHtml(formatMoneyPaisa(r.proposedSellingPrice)) : '—'}</td>
      </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <title>একাধিক পণ্য লট হিসাব</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Hind Siliguri', 'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #FFF9EC; color: #0F172A; padding: 16px; }
    .sheet { max-width: 780px; margin: 0 auto; background: #FFFFFF; border: 1.5px solid #E6DFD1; border-radius: 14px; overflow: hidden; }
    .head { background: #0B4F4A; color: #FFFFFF; padding: 16px 20px; display: flex; justify-content: space-between; align-items: center; gap: 12px; }
    .head h1 { font-size: 19px; font-weight: 800; }
    .body { padding: 18px 20px; display: flex; flex-direction: column; gap: 14px; }
    .meta { display: flex; flex-wrap: wrap; gap: 14px; font-size: 13px; color: #334155; border-bottom: 1px solid #EFE9DC; padding-bottom: 10px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { padding: 7px 8px; border-bottom: 1px solid #EFE9DC; text-align: left; }
    th { background: #FFF9EC; color: #475569; font-weight: 700; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .foot-note { font-size: 11px; color: #64748B; border-top: 1px solid #EFE9DC; padding-top: 10px; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="head">
      <h1>একাধিক পণ্য লট হিসাব</h1>
      <div style="font-size:13px;color:#F2A007;font-weight:800;">বণ্টন: ${escapeHtml(basisLabel)}</div>
    </div>
    <div class="body">
      <div class="meta">
        ${sourceName.trim() ? `<span><strong>পাইকার / সোর্স:</strong> ${escapeHtml(sourceName.trim())}</span>` : ''}
        ${memoNumber.trim() ? `<span><strong>মেমো নম্বর:</strong> ${escapeHtml(memoNumber.trim())}</span>` : ''}
        <span><strong>মোট ক্রয়মূল্য:</strong> ${escapeHtml(formatMoneyWhole(comp.totalPurchasePool))}</span>
        <span><strong>মোট অতিরিক্ত খরচ:</strong> ${escapeHtml(formatMoneyWhole(comp.totalExtraCosts))}</span>
        <span><strong>টার্গেট মার্জিন:</strong> ${comp.safeMargin}%</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>পণ্য</th>
            <th class="num">পরিমাণ</th>
            <th class="num">শেয়ার</th>
            <th class="num">ক্রয়/ইউনিট</th>
            <th class="num">আনার/ইউনিট</th>
            <th class="num">মোট/ইউনিট</th>
            <th class="num">প্রস্তাবিত দাম</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="foot-note">
        শেয়ারের যোগফল: ${comp.sumOfSharesPercent.toFixed(1)}% · বণ্টিত অতিরিক্ত খরচ: ${escapeHtml(formatMoneyPaisa(comp.sumOfAllocatedExtra))} (মোট পুল: ${escapeHtml(formatMoneyPaisa(comp.totalExtraCosts))})
      </div>
    </div>
  </div>
</body>
</html>`;

  printHtmlDocumentViaHiddenIframe(html, 'MultiProductLotSheet');
}
