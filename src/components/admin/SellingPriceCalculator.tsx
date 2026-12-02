import React, { useState, useMemo, useEffect, useId, useRef } from 'react';
import {
  Calculator,
  RotateCcw,
  Sparkles,
  Package,
  Truck,
  Megaphone,
  Percent,
  SearchCheck,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Info,
  RefreshCw,
  ArrowRight,
  Copy,
  Check,
  Tag,
  X,
  Layers,
  Lock,
  ChevronDown,
  Bookmark,
  Trash2,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { Product, SiteSettings } from '../../types';
import {
  getConfiguredDeliveryZones,
  getZoneShortBanglaLabel,
} from '../../utils/deliveryZoneHelper';
import {
  formatInputDecimalValue,
  roundToNearestEndingInNine,
  roundToNearestTen,
} from '../../utils/lotCostEngine';
import {
  addSavedCalculationEntry,
  loadSavedCalculations,
  removeSavedCalculationEntry,
  type SavedCalculationEntry,
} from '../../utils/calculatorHistoryStore';
import { LotCostCalculator } from './LotCostCalculator';

export interface AppliedPricePayload {
  sellingPrice: number;
  costPrice: number;
  landedCost: number;
  totalTrueCost: number;
  netProfit: number;
  netMarginPercent: number;
  costBasis: 'total' | 'landed';
}

interface SellingPriceCalculatorProps {
  mode?: 'standalone' | 'embedded';
  initialPurchasePrice?: number;
  initialSellingPrice?: number;
  onApplyPrice?: (payload: AppliedPricePayload) => void;
  products?: Product[];
  settings?: SiteSettings | null;
}

export interface CalculatorInputs {
  basePurchasePrice: string;
  transportImportCost: string;
  packagingCost: string;
  deliverySubsidy: string;
  codFee: string;
  otherOpsCost: string;
  adCostMode: 'direct' | 'helper';
  directAdCost: string;
  adsManagerCpo: string;
  deliverySuccessRate: string;
  returnReserve: string;
  targetMarginPercent: number;
  competitorPrice: string;
  discountPercent: string;
}

export const MARGIN_MIN = 5;
export const MARGIN_MAX = 70;
export const MARGIN_PRESETS = [15, 20, 25, 30, 35] as const;

const SAMPLE_INPUTS: CalculatorInputs = {
  basePurchasePrice: '560',
  transportImportCost: '20',
  packagingCost: '20',
  deliverySubsidy: '25',
  codFee: '10',
  otherOpsCost: '15',
  adCostMode: 'direct',
  directAdCost: '90',
  adsManagerCpo: '70',
  deliverySuccessRate: '78',
  returnReserve: '10',
  targetMarginPercent: 25,
  competitorPrice: '',
  discountPercent: '',
};

const EMPTY_INPUTS: CalculatorInputs = {
  basePurchasePrice: '',
  transportImportCost: '',
  packagingCost: '',
  deliverySubsidy: '',
  codFee: '',
  otherOpsCost: '',
  adCostMode: 'direct',
  directAdCost: '',
  adsManagerCpo: '',
  deliverySuccessRate: '',
  returnReserve: '',
  targetMarginPercent: 25,
  competitorPrice: '',
  discountPercent: '',
};

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

const normalizeDigits = (raw: string): string =>
  raw.replace(/[০-৯]/g, (ch) => String(BN_DIGITS.indexOf(ch)));

export const toBanglaDigits = (raw: string | number, enabled = true): string => {
  const str = String(raw);
  if (!enabled) return str;
  return str.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
};

export interface FieldValidation {
  value: number;
  isValid: boolean;
  isEmpty: boolean;
  errorBn: string | null;
  errorEn: string | null;
}

export const validateNumericField = (
  raw: string,
  opts?: {
    min?: number;
    max?: number;
    strictPositive?: boolean;
    labelBn?: string;
    labelEn?: string;
  }
): FieldValidation => {
  const trimmed = normalizeDigits(raw).trim();
  if (trimmed === '') {
    return { value: 0, isValid: true, isEmpty: true, errorBn: null, errorEn: null };
  }

  // Reject anything that is not a clean decimal number (including e, +, multiple dots, letters)
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(trimmed)) {
    return {
      value: 0,
      isValid: false,
      isEmpty: false,
      errorBn: 'সঠিক সংখ্যা লিখুন (হিসাবে ধরা হয়নি)',
      errorEn: 'Enter a valid number (excluded from total)',
    };
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return {
      value: 0,
      isValid: false,
      isEmpty: false,
      errorBn: 'সঠিক সংখ্যা লিখুন (হিসাবে ধরা হয়নি)',
      errorEn: 'Enter a valid number (excluded from total)',
    };
  }

  if (parsed < 0) {
    return {
      value: 0,
      isValid: false,
      isEmpty: false,
      errorBn: 'ঋণাত্মক মান গ্রহণযোগ্য নয় (হিসাবে ধরা হয়নি)',
      errorEn: 'Negative value not allowed (excluded from total)',
    };
  }

  if (opts?.strictPositive && parsed <= 0) {
    return {
      value: 0,
      isValid: false,
      isEmpty: false,
      errorBn: opts.labelBn
        ? `${opts.labelBn} ০%-এর বেশি হতে হবে (হিসাবে ধরা হয়নি)`
        : 'মান ০-এর বেশি হতে হবে (হিসাবে ধরা হয়নি)',
      errorEn: opts.labelEn
        ? `${opts.labelEn} must be above 0 (excluded from total)`
        : 'Value must be greater than 0 (excluded from total)',
    };
  }

  if (opts?.min !== undefined && parsed < opts.min) {
    return {
      value: 0,
      isValid: false,
      isEmpty: false,
      errorBn: `সর্বনিম্ন মান ${opts.min} (হিসাবে ধরা হয়নি)`,
      errorEn: `Minimum allowed is ${opts.min} (excluded from total)`,
    };
  }

  if (opts?.max !== undefined && parsed > opts.max) {
    return {
      value: 0,
      isValid: false,
      isEmpty: false,
      errorBn: `সর্বোচ্চ মান ${opts.max}% (হিসাবে ধরা হয়নি)`,
      errorEn: `Maximum allowed is ${opts.max}% (excluded from total)`,
    };
  }

  return { value: parsed, isValid: true, isEmpty: false, errorBn: null, errorEn: null };
};

export type MarginStatusTone = 'loss' | 'low' | 'moderate' | 'healthy' | 'high';

export interface MarginStatusInfo {
  tone: MarginStatusTone;
  titleBn: string;
  titleEn: string;
  adviceBn: string;
  adviceEn: string;
}

export const getMarginStatusInfo = (
  netProfit: number,
  netMarginPercent: number
): MarginStatusInfo => {
  if (netProfit <= 0) {
    return {
      tone: 'loss',
      titleBn: 'লস (ক্ষতি)',
      titleEn: 'Loss',
      adviceBn: 'ফাইনাল বিক্রয়মূল্য মোট প্রকৃত খরচ কভার করছে না।',
      adviceEn: 'Final selling price does not cover total true cost.',
    };
  }
  if (netMarginPercent < 10) {
    return {
      tone: 'low',
      titleBn: 'কম মার্জিন (<১০%)',
      titleEn: 'Low Margin (<10%)',
      adviceBn: 'মার্জিন ১০%-এর নিচে — খরচ কমানো বা বিক্রয়মূল্য বাড়ানো প্রয়োজন।',
      adviceEn: 'Margin is below 10% — reduce costs or increase selling price.',
    };
  }
  if (netMarginPercent < 20) {
    return {
      tone: 'moderate',
      titleBn: 'মোটামুটি মার্জিন (১০%–২০%)',
      titleEn: 'Moderate Margin (10%–20%)',
      adviceBn: 'মার্জিন আদর্শ ২০%–৩০% রেঞ্জের নিচে আছে — আরেকটু বাড়ালে নিরাপদ।',
      adviceEn: 'Margin is below the target 20%–30% range — raising it adds safety.',
    };
  }
  if (netMarginPercent <= 30) {
    return {
      tone: 'healthy',
      titleBn: 'হেলদি মার্জিন (২০%–৩০%)',
      titleEn: 'Healthy Margin (20%–30%)',
      adviceBn: 'ই-কমার্সের আদর্শ ২০%–৩০% প্রফিট রেঞ্জের ভেতরে আছে।',
      adviceEn: 'Within the ideal 20%–30% e-commerce profit range.',
    };
  }
  return {
    tone: 'high',
    titleBn: 'বেশি মার্জিন (>৩০%)',
    titleEn: 'High Margin (>30%)',
    adviceBn: 'মার্জিন ৩০%-এর বেশি — বাজারে দামটি প্রতিযোগিতামূলক কি না যাচাই করুন।',
    adviceEn: 'Margin is above 30% — double-check market competitiveness.',
  };
};

export interface PricingCalculationResult {
  hasCalculation: boolean;
  validations: {
    basePurchasePrice: FieldValidation;
    transportImportCost: FieldValidation;
    packagingCost: FieldValidation;
    deliverySubsidy: FieldValidation;
    codFee: FieldValidation;
    otherOpsCost: FieldValidation;
    directAdCost: FieldValidation;
    adsManagerCpo: FieldValidation;
    deliverySuccessRate: FieldValidation;
    returnReserve: FieldValidation;
    competitorPrice: FieldValidation;
    discountPercent: FieldValidation;
    manualFinalPrice: FieldValidation;
  };
  actualProductCost: number;
  totalOperationalCost: number;
  adsManagerCpo: number;
  deliveryRatePercent: number;
  helperAdCost: number;
  effectiveAdCost: number;
  returnReserve: number;
  totalMarketingReturnCost: number;
  totalTrueCost: number;
  safeMargin: number;
  recommendedSellingPrice: number;
  recommendedRounded: number;
  recommendedNetProfit: number;
  naiveMarkupPrice: number;
  naiveActualMargin: number;
  finalSellingPrice: number;
  actualNetProfit: number;
  actualNetMargin: number;
  isLoss: boolean;
  // Percentages strictly over finalSellingPrice (single base for BOTH profit & loss)
  hasPriceBase: boolean;
  totalCostPctOfPrice: number;
  purchasePctOfPrice: number;
  opsPctOfPrice: number;
  marketingPctOfPrice: number;
  profitOrLossPctOfPrice: number;
  // Visual bar segment widths (sum to <= 100% inside the visual bar track)
  barPurchaseWidth: number;
  barOpsWidth: number;
  barMarketingWidth: number;
  barProfitWidth: number;
  barBreakEvenMarkerPct: number | null;
  // Competitor comparison
  competitorPrice: number;
  competitorDiffAmount: number;
  competitorDiffPercent: number;
  hasCompetitorVerdict: boolean;
  // Discount calculation
  discountPercent: number;
  hasDiscount: boolean;
  discountAmount: number;
  discountedPrice: number;
  postDiscountProfit: number;
  postDiscountMargin: number;
  // Sensitivity table rows
  sensitivityRows: Array<{
    margin: number;
    proposedPrice: number;
    netProfit: number;
  }>;
}

export const computeSellingPrice = (
  inputs: CalculatorInputs,
  isFinalPriceManual: boolean,
  manualFinalPriceRaw: string
): PricingCalculationResult => {
  const vBase = validateNumericField(inputs.basePurchasePrice);
  const vTransport = validateNumericField(inputs.transportImportCost);
  const vPackaging = validateNumericField(inputs.packagingCost);
  const vDeliverySub = validateNumericField(inputs.deliverySubsidy);
  const vCod = validateNumericField(inputs.codFee);
  const vOtherOps = validateNumericField(inputs.otherOpsCost);
  const vDirectAd = validateNumericField(inputs.directAdCost);
  const vCpo = validateNumericField(inputs.adsManagerCpo);
  const vDeliveryRate = validateNumericField(inputs.deliverySuccessRate, {
    strictPositive: true,
    max: 100,
    labelBn: 'ডেলিভারি রেট',
    labelEn: 'Delivery rate',
  });
  const vReturn = validateNumericField(inputs.returnReserve);
  const vCompetitor = validateNumericField(inputs.competitorPrice);
  const vDiscount = validateNumericField(inputs.discountPercent, {
    max: 100,
    labelBn: 'ডিসকাউন্ট',
    labelEn: 'Discount',
  });
  const vManualFinal = validateNumericField(manualFinalPriceRaw);

  // Step 1: Actual Purchase Cost
  const actualProductCost = vBase.value + vTransport.value;

  // Step 2: Operational Cost
  const totalOperationalCost =
    vPackaging.value + vDeliverySub.value + vCod.value + vOtherOps.value;

  // Step 3: Marketing & Return Reserve (single source for both modes)
  const adsManagerCpo = vCpo.value;
  const deliveryRatePercent = vDeliveryRate.isValid ? vDeliveryRate.value : 0;
  const helperAdCost =
    deliveryRatePercent > 0 ? adsManagerCpo / (deliveryRatePercent / 100) : 0;
  const effectiveAdCost =
    inputs.adCostMode === 'helper' ? helperAdCost : vDirectAd.value;
  const returnReserve = vReturn.value;
  const totalMarketingReturnCost = effectiveAdCost + returnReserve;

  // SINGLE TOTAL COST feeding every downstream calculation
  const totalTrueCost =
    actualProductCost + totalOperationalCost + totalMarketingReturnCost;

  // Step 4: Target Net Profit Margin — core formula UNCHANGED: price = totalCost / (1 - margin%)
  const safeMargin = Math.min(
    MARGIN_MAX,
    Math.max(MARGIN_MIN, Number.isFinite(inputs.targetMarginPercent) ? inputs.targetMarginPercent : 25)
  );
  const marginDecimal = safeMargin / 100;
  const recommendedSellingPrice =
    totalTrueCost > 0 ? totalTrueCost / (1 - marginDecimal) : 0;
  const recommendedRounded = Math.round(recommendedSellingPrice);
  const recommendedNetProfit =
    totalTrueCost > 0 ? recommendedSellingPrice - totalTrueCost : 0;

  const naiveMarkupPrice = totalTrueCost * (1 + marginDecimal);
  const naiveActualMargin =
    naiveMarkupPrice > 0
      ? ((naiveMarkupPrice - totalTrueCost) / naiveMarkupPrice) * 100
      : 0;

  // Step 5: Final Selling Price (manual overrides proposed until user explicitly syncs)
  const manualPriceProvided =
    isFinalPriceManual && !vManualFinal.isEmpty && vManualFinal.isValid;
  const finalSellingPrice = manualPriceProvided
    ? vManualFinal.value
    : isFinalPriceManual
    ? 0
    : recommendedRounded;

  const hasCalculation = totalTrueCost > 0 || finalSellingPrice > 0;
  const actualNetProfit = hasCalculation ? finalSellingPrice - totalTrueCost : 0;
  const hasPriceBase = hasCalculation && finalSellingPrice > 0;
  const actualNetMargin = hasPriceBase
    ? (actualNetProfit / finalSellingPrice) * 100
    : 0;
  const isLoss = hasCalculation && actualNetProfit <= 0;

  // Single-base legend percentages: ALWAYS share of finalSellingPrice
  const totalCostPctOfPrice = hasPriceBase
    ? (totalTrueCost / finalSellingPrice) * 100
    : 0;
  const purchasePctOfPrice = hasPriceBase
    ? (actualProductCost / finalSellingPrice) * 100
    : 0;
  const opsPctOfPrice = hasPriceBase
    ? (totalOperationalCost / finalSellingPrice) * 100
    : 0;
  const marketingPctOfPrice = hasPriceBase
    ? (totalMarketingReturnCost / finalSellingPrice) * 100
    : 0;
  const profitOrLossPctOfPrice = hasPriceBase
    ? (actualNetProfit / finalSellingPrice) * 100
    : 0;

  // Visual bar segment widths:
  // - In profit case: segments represent shares of finalSellingPrice (total = 100%).
  // - In loss case: cost segments fill 100% of the bar proportionally to totalTrueCost,
  //   with a break-even / selling-price marker at (finalSellingPrice / totalTrueCost * 100)%.
  let barPurchaseWidth = 0;
  let barOpsWidth = 0;
  let barMarketingWidth = 0;
  let barProfitWidth = 0;
  let barBreakEvenMarkerPct: number | null = null;

  if (hasCalculation) {
    if (actualNetProfit >= 0 && finalSellingPrice > 0) {
      barPurchaseWidth = Math.max(0, purchasePctOfPrice);
      barOpsWidth = Math.max(0, opsPctOfPrice);
      barMarketingWidth = Math.max(0, marketingPctOfPrice);
      barProfitWidth = Math.max(0, profitOrLossPctOfPrice);
    } else if (totalTrueCost > 0) {
      barPurchaseWidth = (actualProductCost / totalTrueCost) * 100;
      barOpsWidth = (totalOperationalCost / totalTrueCost) * 100;
      barMarketingWidth = (totalMarketingReturnCost / totalTrueCost) * 100;
      barProfitWidth = 0;
      if (finalSellingPrice > 0 && finalSellingPrice < totalTrueCost) {
        barBreakEvenMarkerPct = (finalSellingPrice / totalTrueCost) * 100;
      }
    }
  }

  // Competitor comparison (Fix 3)
  const competitorPrice =
    vCompetitor.isValid && !vCompetitor.isEmpty ? vCompetitor.value : 0;
  const hasCompetitorVerdict = competitorPrice > 0 && finalSellingPrice > 0;
  const competitorDiffAmount = hasCompetitorVerdict
    ? finalSellingPrice - competitorPrice
    : 0;
  const competitorDiffPercent = hasCompetitorVerdict
    ? (competitorDiffAmount / competitorPrice) * 100
    : 0;

  // Discount calculation (D)
  const discountPercent =
    vDiscount.isValid && !vDiscount.isEmpty ? vDiscount.value : 0;
  const hasDiscount = discountPercent > 0 && finalSellingPrice > 0;
  const discountAmount = hasDiscount
    ? finalSellingPrice * (discountPercent / 100)
    : 0;
  const discountedPrice = hasDiscount
    ? finalSellingPrice - discountAmount
    : finalSellingPrice;
  const postDiscountProfit = hasDiscount ? discountedPrice - totalTrueCost : 0;
  const postDiscountMargin =
    hasDiscount && discountedPrice > 0
      ? (postDiscountProfit / discountedPrice) * 100
      : 0;

  // Sensitivity rows for preset margins (15 / 20 / 25 / 30 / 35%)
  const sensitivityRows = MARGIN_PRESETS.map((margin) => {
    if (totalTrueCost <= 0) {
      return { margin, proposedPrice: 0, netProfit: 0 };
    }
    const rawPrice = totalTrueCost / (1 - margin / 100);
    const rounded = Math.round(rawPrice);
    return {
      margin,
      proposedPrice: rounded,
      netProfit: rounded - totalTrueCost,
    };
  });

  return {
    hasCalculation,
    validations: {
      basePurchasePrice: vBase,
      transportImportCost: vTransport,
      packagingCost: vPackaging,
      deliverySubsidy: vDeliverySub,
      codFee: vCod,
      otherOpsCost: vOtherOps,
      directAdCost: vDirectAd,
      adsManagerCpo: vCpo,
      deliverySuccessRate: vDeliveryRate,
      returnReserve: vReturn,
      competitorPrice: vCompetitor,
      discountPercent: vDiscount,
      manualFinalPrice: vManualFinal,
    },
    actualProductCost,
    totalOperationalCost,
    adsManagerCpo,
    deliveryRatePercent,
    helperAdCost,
    effectiveAdCost,
    returnReserve,
    totalMarketingReturnCost,
    totalTrueCost,
    safeMargin,
    recommendedSellingPrice,
    recommendedRounded,
    recommendedNetProfit,
    naiveMarkupPrice,
    naiveActualMargin,
    finalSellingPrice,
    actualNetProfit,
    actualNetMargin,
    isLoss,
    hasPriceBase,
    totalCostPctOfPrice,
    purchasePctOfPrice,
    opsPctOfPrice,
    marketingPctOfPrice,
    profitOrLossPctOfPrice,
    barPurchaseWidth,
    barOpsWidth,
    barMarketingWidth,
    barProfitWidth,
    barBreakEvenMarkerPct,
    competitorPrice,
    competitorDiffAmount,
    competitorDiffPercent,
    hasCompetitorVerdict,
    discountPercent,
    hasDiscount,
    discountAmount,
    discountedPrice,
    postDiscountProfit,
    postDiscountMargin,
    sensitivityRows,
  };
};

const formatBDT = (val: number, decimals = 0, isBn = false): string => {
  const safe = Number.isFinite(val) ? val : 0;
  const formatted = `৳${safe.toLocaleString('en-BD', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
  return toBanglaDigits(formatted, isBn);
};

const formatSignedBDT = (val: number, decimals = 0, isBn = false): string => {
  const safe = Number.isFinite(val) ? val : 0;
  const rounded = decimals === 0 ? Math.round(safe) : safe;
  const prefix = rounded < 0 ? '-' : '';
  return `${prefix}${formatBDT(Math.abs(rounded), decimals, isBn)}`;
};

const copyTextWithFallback = async (text: string): Promise<boolean> => {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy execCommand fallback for sandboxed iframes
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
};

export const SellingPriceCalculator: React.FC<SellingPriceCalculatorProps> = ({
  mode = 'standalone',
  initialPurchasePrice,
  initialSellingPrice,
  onApplyPrice,
  products = [],
  settings = null,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const isEmbedded = mode === 'embedded';
  const uid = useId();
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [activeCalcTab, setActiveCalcTab] = useState<'main' | 'lot'>('main');
  const [isSampleMode, setIsSampleMode] = useState<boolean>(false);
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [selectedProductNoCostNote, setSelectedProductNoCostNote] =
    useState<boolean>(false);

  const [inputs, setInputs] = useState<CalculatorInputs>(() => {
    if (isEmbedded && initialPurchasePrice && initialPurchasePrice > 0) {
      return {
        ...EMPTY_INPUTS,
        basePurchasePrice: String(Math.round(initialPurchasePrice)),
      };
    }
    return { ...EMPTY_INPUTS };
  });

  const [marginInputText, setMarginInputText] = useState<string>('');
  const [marginNotice, setMarginNotice] = useState<string | null>(null);

  const [manualFinalPrice, setManualFinalPrice] = useState<string>(() =>
    isEmbedded && initialSellingPrice && initialSellingPrice > 0
      ? String(Math.round(initialSellingPrice))
      : ''
  );
  const [isFinalPriceManual, setIsFinalPriceManual] = useState<boolean>(() =>
    Boolean(isEmbedded && initialSellingPrice && initialSellingPrice > 0)
  );

  const [costBasisToApply, setCostBasisToApply] = useState<'total' | 'landed'>('total');
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);
  const [savedCalculations, setSavedCalculations] = useState<SavedCalculationEntry[]>(() =>
    loadSavedCalculations()
  );
  const [saveTitle, setSaveTitle] = useState<string>('');
  const [saveSuccessFlash, setSaveSuccessFlash] = useState<boolean>(false);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Sync product cost when embedded calculator opens on an existing product
  useEffect(() => {
    if (!isEmbedded) return;
    if (initialPurchasePrice && initialPurchasePrice > 0) {
      setInputs((prev) =>
        prev.basePurchasePrice === ''
          ? { ...prev, basePurchasePrice: String(Math.round(initialPurchasePrice)) }
          : prev
      );
    }
  }, [isEmbedded, initialPurchasePrice]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || null,
    [products, selectedProductId]
  );

  // (E) Read-only prefill lock while a product with stored cost/price is selected
  const isCostPrefillLocked = Boolean(
    !isEmbedded &&
      selectedProduct &&
      typeof selectedProduct.costPrice === 'number' &&
      selectedProduct.costPrice > 0
  );
  const isPricePrefillLocked = Boolean(
    !isEmbedded &&
      selectedProduct &&
      typeof selectedProduct.price === 'number' &&
      selectedProduct.price > 0
  );

  // (G6) Single source of truth for configured delivery zones (Inside Dhaka / Sub-Dhaka / Outside Dhaka)
  const deliveryZones = useMemo(
    () => getConfiguredDeliveryZones(settings),
    [settings]
  );

  // Update any cost/optional field WITHOUT wiping other fields or overwriting manual final price (Fixes 1, 2, 12)
  const updateField = <K extends keyof CalculatorInputs>(
    field: K,
    value: CalculatorInputs[K]
  ) => {
    if (isSampleMode) setIsSampleMode(false);
    setInputs((prev) => ({ ...prev, [field]: value }));
  };

  // Switch ad-cost mode WITHOUT wiping fields or overwriting manual final price (Fixes 1, 2, 12)
  const updateAdCostMode = (nextMode: 'direct' | 'helper') => {
    if (isSampleMode) setIsSampleMode(false);
    setInputs((prev) => ({ ...prev, adCostMode: nextMode }));
  };

  // Update margin via slider or preset (shared 5–70% range, does NOT overwrite manual final price)
  const updateMarginDirect = (nextMargin: number) => {
    if (isSampleMode) setIsSampleMode(false);
    const clamped = Math.min(
      MARGIN_MAX,
      Math.max(MARGIN_MIN, Number.isFinite(nextMargin) ? Math.round(nextMargin) : 25)
    );
    setMarginNotice(null);
    setMarginInputText(String(clamped));
    setInputs((prev) => ({ ...prev, targetMarginPercent: clamped }));
  };

  // Numeric margin field handler with shared 5–70% range & explicit clamp feedback (Fix 5)
  const handleMarginTextChange = (raw: string) => {
    if (isSampleMode) setIsSampleMode(false);
    const normalized = normalizeDigits(raw);
    setMarginInputText(normalized);
    const trimmed = normalized.trim();

    if (trimmed === '') {
      setMarginNotice(
        isBn
          ? `মার্জিন খালি — সর্বনিম্ন ${toBanglaDigits(MARGIN_MIN, true)}% হিসেবে ধরা হচ্ছে (সীমা ${toBanglaDigits(MARGIN_MIN, true)}%–${toBanglaDigits(MARGIN_MAX, true)}%)।`
          : `Margin empty — using minimum ${MARGIN_MIN}% (range ${MARGIN_MIN}%–${MARGIN_MAX}%).`
      );
      setInputs((prev) => ({ ...prev, targetMarginPercent: MARGIN_MIN }));
      return;
    }

    if (!/^-?(\d+\.?\d*|\.\d+)$/.test(trimmed)) {
      setMarginNotice(
        isBn
          ? `সঠিক সংখ্যা লিখুন — সীমা ${MARGIN_MIN}%–${MARGIN_MAX}%।`
          : `Enter a valid number — range ${MARGIN_MIN}%–${MARGIN_MAX}%.`
      );
      return;
    }

    const num = Number(trimmed);
    if (num > MARGIN_MAX) {
      setMarginInputText(String(MARGIN_MAX));
      setInputs((prev) => ({ ...prev, targetMarginPercent: MARGIN_MAX }));
      setMarginNotice(
        isBn
          ? `${num}% থেকে সর্বোচ্চ ${MARGIN_MAX}%-এ সীমাবদ্ধ করা হয়েছে (সীমা ${MARGIN_MIN}%–${MARGIN_MAX}%)।`
          : `Clamped from ${num}% to ${MARGIN_MAX}% (range ${MARGIN_MIN}%–${MARGIN_MAX}%).`
      );
      return;
    }

    if (num < 0) {
      setMarginInputText(String(MARGIN_MIN));
      setInputs((prev) => ({ ...prev, targetMarginPercent: MARGIN_MIN }));
      setMarginNotice(
        isBn
          ? `ঋণাত্মক মান গ্রহণযোগ্য নয় — ${MARGIN_MIN}%-এ সীমাবদ্ধ করা হয়েছে।`
          : `Negative value not allowed — clamped to ${MARGIN_MIN}%.`
      );
      return;
    }

    if (num < MARGIN_MIN) {
      // Allow typing a leading digit like "2" while intending "25", while keeping math inside [5, 70]
      setInputs((prev) => ({ ...prev, targetMarginPercent: MARGIN_MIN }));
      setMarginNotice(
        isBn
          ? `${num}% সীমার নিচে — সর্বনিম্ন ${MARGIN_MIN}% ব্যবহৃত হচ্ছে (সীমা ${MARGIN_MIN}%–${MARGIN_MAX}%)।`
          : `${num}% is below range — using minimum ${MARGIN_MIN}% (range ${MARGIN_MIN}%–${MARGIN_MAX}%).`
      );
      return;
    }

    setMarginNotice(null);
    setInputs((prev) => ({ ...prev, targetMarginPercent: num }));
  };

  const handleMarginTextBlur = () => {
    const trimmed = normalizeDigits(marginInputText).trim();
    if (trimmed === '') {
      setMarginNotice(null);
      return;
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < MARGIN_MIN) {
      const displayTyped = trimmed;
      setMarginInputText(String(MARGIN_MIN));
      setInputs((prev) => ({ ...prev, targetMarginPercent: MARGIN_MIN }));
      setMarginNotice(
        isBn
          ? `${toBanglaDigits(displayTyped, true)}% থেকে সর্বনিম্ন ${toBanglaDigits(MARGIN_MIN, true)}%-এ সীমাবদ্ধ করা হয়েছে (সীমা ${toBanglaDigits(MARGIN_MIN, true)}%–${toBanglaDigits(MARGIN_MAX, true)}%)।`
          : `Clamped from ${displayTyped}% to ${MARGIN_MIN}% (range ${MARGIN_MIN}%–${MARGIN_MAX}%).`
      );
      return;
    }
    if (num > MARGIN_MAX) {
      setMarginInputText(String(MARGIN_MAX));
      setInputs((prev) => ({ ...prev, targetMarginPercent: MARGIN_MAX }));
      setMarginNotice(
        isBn
          ? `${toBanglaDigits(num, true)}% থেকে সর্বোচ্চ ${toBanglaDigits(MARGIN_MAX, true)}%-এ সীমাবদ্ধ করা হয়েছে (সীমা ${toBanglaDigits(MARGIN_MIN, true)}%–${toBanglaDigits(MARGIN_MAX, true)}%)।`
          : `Clamped from ${num}% to ${MARGIN_MAX}% (range ${MARGIN_MIN}%–${MARGIN_MAX}%).`
      );
    }
  };

  // Product picker handler (Read-only prefill — NEVER modifies product data)
  const handleSelectProduct = (productId: string) => {
    setSelectedProductId(productId);
    setSelectedProductNoCostNote(false);

    if (!productId) {
      // Return cleanly to manual entry without touching user values or resetting unless desired
      return;
    }

    const found = products.find((p) => p.id === productId);
    if (!found) return;

    const costVal =
      typeof found.costPrice === 'number' && found.costPrice > 0
        ? formatInputDecimalValue(found.costPrice)
        : '';
    const sellVal =
      typeof found.price === 'number' && found.price > 0
        ? formatInputDecimalValue(found.price)
        : '';

    setIsSampleMode(false);
    setMarginNotice(null);
    setSelectedProductNoCostNote(costVal === '');

    setInputs((prev) => ({
      ...EMPTY_INPUTS,
      adCostMode: prev.adCostMode,
      targetMarginPercent: prev.targetMarginPercent,
      basePurchasePrice: costVal,
    }));

    if (sellVal !== '') {
      setManualFinalPrice(sellVal);
      setIsFinalPriceManual(true);
    } else {
      setManualFinalPrice('');
      setIsFinalPriceManual(false);
    }
  };

  // (D) Bridge from লট হিসাব -> main calculator বেস ক্রয়মূল্য
  const handleReceivePerUnitCostFromLot = (perUnitCost: number) => {
    if (!Number.isFinite(perUnitCost) || perUnitCost < 0) return;
    setSelectedProductId('');
    setSelectedProductNoCostNote(false);
    setIsSampleMode(false);
    setInputs((prev) => ({
      ...prev,
      basePurchasePrice: formatInputDecimalValue(perUnitCost),
    }));
    setActiveCalcTab('main');
  };

  const handleLoadSample = () => {
    setSelectedProductId('');
    setSelectedProductNoCostNote(false);
    setInputs({ ...SAMPLE_INPUTS });
    setMarginInputText(String(SAMPLE_INPUTS.targetMarginPercent));
    setMarginNotice(null);
    setIsSampleMode(true);
    setIsFinalPriceManual(false);
    setManualFinalPrice('');
  };

  const handleReset = () => {
    setSelectedProductId('');
    setSelectedProductNoCostNote(false);
    setInputs({ ...EMPTY_INPUTS });
    setMarginInputText('');
    setMarginNotice(null);
    setIsSampleMode(false);
    setIsFinalPriceManual(false);
    setManualFinalPrice('');
  };

  const handleManualFinalPriceChange = (val: string) => {
    if (isPricePrefillLocked) return;
    if (isSampleMode) setIsSampleMode(false);
    setManualFinalPrice(val);
    setIsFinalPriceManual(true);
  };

  const handleSyncToRecommended = () => {
    if (isPricePrefillLocked) return;
    setIsFinalPriceManual(false);
    setManualFinalPrice('');
  };

  // Single unified computation driving every section, chart, formula, and table
  const calc = useMemo(
    () => computeSellingPrice(inputs, isFinalPriceManual, manualFinalPrice),
    [inputs, isFinalPriceManual, manualFinalPrice]
  );

  // (H3) Manual-only price rounding actions (never auto-applied)
  const handleRoundFinalPriceTen = () => {
    if (isPricePrefillLocked) return;
    const base = calc.finalSellingPrice > 0 ? calc.finalSellingPrice : calc.recommendedRounded;
    if (base <= 0) return;
    handleManualFinalPriceChange(String(roundToNearestTen(base)));
  };

  const handleRoundFinalPriceNine = () => {
    if (isPricePrefillLocked) return;
    const base = calc.finalSellingPrice > 0 ? calc.finalSellingPrice : calc.recommendedRounded;
    if (base <= 0) return;
    handleManualFinalPriceChange(String(roundToNearestEndingInNine(base)));
  };

  const healthStatus = useMemo(
    () =>
      calc.hasCalculation
        ? getMarginStatusInfo(calc.actualNetProfit, calc.actualNetMargin)
        : null,
    [calc.hasCalculation, calc.actualNetProfit, calc.actualNetMargin]
  );

  const postDiscountStatus = useMemo(
    () =>
      calc.hasDiscount
        ? getMarginStatusInfo(calc.postDiscountProfit, calc.postDiscountMargin)
        : null,
    [calc.hasDiscount, calc.postDiscountProfit, calc.postDiscountMargin]
  );

  const handleCopySummary = async () => {
    if (!calc.hasCalculation) return;
    const totalDecimals = calc.totalTrueCost % 1 !== 0 ? 2 : 0;
    const lines = isBn
      ? [
          `সেলিং প্রাইস হিসাব (BDT)`,
          selectedProduct ? `পণ্য: ${selectedProduct.name} (${selectedProduct.sku})` : null,
          `প্রকৃত ক্রয়মূল্য: ${formatBDT(Math.round(calc.actualProductCost), 0, true)}`,
          `প্যাকেজিং ও অপারেশনাল: ${formatBDT(Math.round(calc.totalOperationalCost), 0, true)}`,
          `মার্কেটিং ও রিটার্ন: ${formatBDT(calc.totalMarketingReturnCost, calc.totalMarketingReturnCost % 1 !== 0 ? 2 : 0, true)}`,
          `মোট প্রকৃত খরচ: ${formatBDT(calc.totalTrueCost, totalDecimals, true)}`,
          `প্রস্তাবিত বিক্রয়মূল্য (${toBanglaDigits(calc.safeMargin, true)}%): ${formatBDT(calc.recommendedRounded, 0, true)}`,
          `ফাইনাল বিক্রয়মূল্য: ${formatBDT(Math.round(calc.finalSellingPrice), 0, true)}`,
          `নেট প্রফিট: ${formatSignedBDT(calc.actualNetProfit, 0, true)} (${calc.hasPriceBase ? `${toBanglaDigits(calc.actualNetMargin.toFixed(1), true)}%` : '—'})`,
          calc.hasDiscount
            ? `ডিসকাউন্ট (${toBanglaDigits(calc.discountPercent, true)}%): ${formatBDT(Math.round(calc.discountedPrice), 0, true)} | প্রফিট: ${formatSignedBDT(calc.postDiscountProfit, 0, true)} (${toBanglaDigits(calc.postDiscountMargin.toFixed(1), true)}%)`
            : null,
        ]
      : [
          `Selling Price Summary (BDT)`,
          selectedProduct ? `Product: ${selectedProduct.name} (${selectedProduct.sku})` : null,
          `Actual Purchase Cost: ${formatBDT(Math.round(calc.actualProductCost), 0, false)}`,
          `Operational Cost: ${formatBDT(Math.round(calc.totalOperationalCost), 0, false)}`,
          `Marketing & Return: ${formatBDT(calc.totalMarketingReturnCost, calc.totalMarketingReturnCost % 1 !== 0 ? 2 : 0, false)}`,
          `Total True Cost: ${formatBDT(calc.totalTrueCost, totalDecimals, false)}`,
          `Proposed Selling Price (${calc.safeMargin}%): ${formatBDT(calc.recommendedRounded, 0, false)}`,
          `Final Selling Price: ${formatBDT(Math.round(calc.finalSellingPrice), 0, false)}`,
          `Net Profit: ${formatSignedBDT(calc.actualNetProfit, 0, false)} (${calc.hasPriceBase ? `${calc.actualNetMargin.toFixed(1)}%` : '—'})`,
          calc.hasDiscount
            ? `After ${calc.discountPercent}% Discount: ${formatBDT(Math.round(calc.discountedPrice), 0, false)} | Profit: ${formatSignedBDT(calc.postDiscountProfit, 0, false)} (${calc.postDiscountMargin.toFixed(1)}%)`
            : null,
        ];

    const copied = await copyTextWithFallback(lines.filter(Boolean).join('\n'));
    if (copied) {
      setCopiedSummary(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedSummary(false), 2500);
    }
  };

  const handleApplyClick = () => {
    if (!onApplyPrice || !calc.hasCalculation) return;
    const chosenCost =
      costBasisToApply === 'total' ? calc.totalTrueCost : calc.actualProductCost;
    onApplyPrice({
      sellingPrice: Math.round(calc.finalSellingPrice),
      costPrice: Math.round(chosenCost),
      landedCost: Math.round(calc.actualProductCost),
      totalTrueCost: Math.round(calc.totalTrueCost),
      netProfit: Math.round(calc.actualNetProfit),
      netMarginPercent: Number(calc.actualNetMargin.toFixed(1)),
      costBasis: costBasisToApply,
    });
  };

  const handleSaveCalculation = () => {
    if (!calc.hasCalculation) return;
    const defaultName =
      saveTitle.trim() ||
      selectedProduct?.name ||
      (isBn ? `হিসাব #${savedCalculations.length + 1}` : `Calculation #${savedCalculations.length + 1}`);
    const nextList = addSavedCalculationEntry({
      name: defaultName,
      sellingPrice: Math.round(calc.finalSellingPrice || calc.recommendedRounded),
      totalCost: Math.round(calc.totalTrueCost),
      marginPercent: Number(calc.actualNetMargin.toFixed(1)),
      inputsSnapshot: {
        ...inputs,
        isFinalPriceManual,
        manualFinalPrice,
      },
    });
    setSavedCalculations(nextList);
    setSaveTitle('');
    setSaveSuccessFlash(true);
    setTimeout(() => setSaveSuccessFlash(false), 2000);
  };

  const handleLoadSavedCalculation = (entry: SavedCalculationEntry) => {
    setSelectedProductId('');
    setSelectedProductNoCostNote(false);
    setIsSampleMode(false);
    setMarginNotice(null);
    const snap = entry.inputsSnapshot;
    setInputs({
      basePurchasePrice: snap.basePurchasePrice,
      transportImportCost: snap.transportImportCost,
      packagingCost: snap.packagingCost,
      deliverySubsidy: snap.deliverySubsidy,
      codFee: snap.codFee,
      otherOpsCost: snap.otherOpsCost,
      adCostMode: snap.adCostMode,
      directAdCost: snap.directAdCost,
      adsManagerCpo: snap.adsManagerCpo,
      deliverySuccessRate: snap.deliverySuccessRate,
      returnReserve: snap.returnReserve,
      targetMarginPercent: snap.targetMarginPercent,
      competitorPrice: snap.competitorPrice,
      discountPercent: snap.discountPercent,
    });
    setMarginInputText(String(snap.targetMarginPercent));
    setIsFinalPriceManual(Boolean(snap.isFinalPriceManual));
    setManualFinalPrice(snap.manualFinalPrice || '');
  };

  const handleDeleteSavedCalculation = (id: string) => {
    setSavedCalculations(removeSavedCalculationEntry(id));
  };

  const toneStyles: Record<MarginStatusTone, string> = {
    loss: 'bg-[#FDF2F2] dark:bg-[#2F1618] border-[#F1C4C4] dark:border-[#63292D] text-[#991B1B] dark:text-[#FCA5A5]',
    low: 'bg-[#FEF8EC] dark:bg-[#2E2212] border-[#F1D59E] dark:border-[#5F451C] text-[#92400E] dark:text-[#FCD34D]',
    moderate:
      'bg-[#FEF9EE] dark:bg-[#2B2214] border-[#EAD3A6] dark:border-[#594422] text-[#854D0E] dark:text-[#FDE08A]',
    healthy:
      'bg-[#EEF7F3] dark:bg-[#132921] border-[#BFE2D2] dark:border-[#225240] text-[#166534] dark:text-[#86EFAC]',
    high: 'bg-[#FEF8EC] dark:bg-[#2E2212] border-[#F1D59E] dark:border-[#5F451C] text-[#92400E] dark:text-[#FCD34D]',
  };

  const iconToneStyles: Record<MarginStatusTone, string> = {
    loss: 'text-[#BE123C] dark:text-[#F87171]',
    low: 'text-[#B45309] dark:text-[#FBBF24]',
    moderate: 'text-[#B45309] dark:text-[#FBBF24]',
    healthy: 'text-[#15803D] dark:text-[#4ADE80]',
    high: 'text-[#B45309] dark:text-[#FBBF24]',
  };

  const getStatusIcon = (tone: MarginStatusTone) => {
    switch (tone) {
      case 'loss':
        return AlertOctagon;
      case 'low':
      case 'high':
        return AlertTriangle;
      case 'moderate':
        return Info;
      case 'healthy':
        return CheckCircle2;
    }
  };

  const totalDecimals = calc.totalTrueCost % 1 !== 0 ? 2 : 0;
  const mktDecimals = calc.totalMarketingReturnCost % 1 !== 0 ? 2 : 0;

  const fmtMoney = (val: number, decimals = 0) => formatBDT(val, decimals, isBn);
  const fmtSigned = (val: number, decimals = 0) => formatSignedBDT(val, decimals, isBn);
  const fmtPct = (val: number, decimals = 1) => `${toBanglaDigits(val.toFixed(decimals), isBn)}%`;
  const zeroMoney = isBn ? '৳০' : '৳0';
  const scrollToMainResults = () => {
    if (typeof document === 'undefined') return;
    document
      .getElementById('main-calc-results')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div
      className={`${
        isEmbedded
          ? 'space-y-4 overflow-x-clip'
          : 'space-y-5 max-w-6xl mx-auto bg-[#FFF9EC] dark:bg-[#14120F] p-3.5 sm:p-6 pb-24 lg:pb-6 rounded-2xl border border-[#EDE4D0] dark:border-[#2A251E] overflow-x-clip'
      }`}
    >
      {/* (§1) Redesigned Segmented Tab Bar: প্রাইস ক্যালকুলেটর | লট হিসাব */}
      {!isEmbedded && (
        <div className="sticky top-0 z-30 -mx-3.5 px-3.5 py-2 bg-[#FFF9EC]/95 dark:bg-[#14120F]/95 backdrop-blur-xs lg:static lg:mx-0 lg:px-0 lg:py-0 lg:bg-transparent lg:backdrop-blur-none">
          <div
            role="tablist"
            aria-label="ক্যালকুলেটর ট্যাব"
            className="inline-flex items-center gap-1 p-1 rounded-full bg-[#EFE8D8] dark:bg-[#231F19] border border-[#E2D9C5] dark:border-[#342E25] w-full lg:w-fit shadow-2xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeCalcTab === 'main'}
              onClick={() => setActiveCalcTab('main')}
              className={`flex-1 lg:flex-none min-h-[48px] lg:min-h-[42px] px-4 sm:px-5 rounded-full text-sm font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                activeCalcTab === 'main'
                  ? 'bg-[#0F766E] text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <Calculator className="w-4 h-4 shrink-0" />
              <span>প্রাইস ক্যালকুলেটর</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeCalcTab === 'lot'}
              onClick={() => setActiveCalcTab('lot')}
              className={`flex-1 lg:flex-none min-h-[48px] lg:min-h-[42px] px-4 sm:px-5 rounded-full text-sm font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                activeCalcTab === 'lot'
                  ? 'bg-[#0F766E] text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span>লট হিসাব</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: Selling Price Calculator (stays mounted so switching tabs preserves values) */}
      <div
        className={
          !isEmbedded && activeCalcTab !== 'main'
            ? 'hidden'
            : isEmbedded
            ? 'space-y-4'
            : 'space-y-5'
        }
      >
      {/* Top Toolbar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {isEmbedded ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#0F766E] text-white flex items-center justify-center shrink-0">
                <Calculator className="w-4 h-4" />
              </div>
              <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                {isBn ? 'সেলিং প্রাইস ক্যালকুলেটর' : 'Selling Price Calculator'}
              </h3>
            </div>
          ) : (
            /* Standalone: Product Picker (D) on the left — Read-only prefill */
            <div className="flex-1 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <label
                  htmlFor={`${uid}-product-picker`}
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300 shrink-0"
                >
                  {isBn ? 'পণ্য থেকে দাম বসান' : 'Load Price from Product'}
                </label>
                <div className="flex items-center gap-2 flex-1 min-w-0 max-w-md">
                  <select
                    id={`${uid}-product-picker`}
                    value={selectedProductId}
                    onChange={(e) => handleSelectProduct(e.target.value)}
                    className="w-full min-w-0 min-h-[48px] sm:min-h-[42px] px-3 py-2 rounded-xl border border-[#DFD7C5] dark:border-[#342F28] bg-white dark:bg-[#1D1A16] text-base sm:text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/35 focus:border-[#0F766E] transition-colors cursor-pointer truncate"
                  >
                    <option value="">
                      {isBn ? 'কোনো পণ্য নয় (ম্যানুয়াল হিসাব)' : 'No product (Manual entry)'}
                    </option>
                    {products.map((prod) => {
                      const costTxt =
                        typeof prod.costPrice === 'number' && prod.costPrice > 0
                          ? fmtMoney(Math.round(prod.costPrice))
                          : isBn
                          ? 'খরচ নেই'
                          : 'No cost';
                      const priceTxt =
                        typeof prod.price === 'number' && prod.price > 0
                          ? fmtMoney(Math.round(prod.price))
                          : zeroMoney;
                      return (
                        <option key={prod.id} value={prod.id}>
                          {prod.name} ({prod.sku || '—'}) — {costTxt} / {priceTxt}
                        </option>
                      );
                    })}
                  </select>
                  {selectedProduct && (
                    <button
                      type="button"
                      onClick={() => handleSelectProduct('')}
                      aria-label={isBn ? 'নির্বাচিত পণ্য বাদ দিন' : 'Clear selected product'}
                      title={isBn ? 'কোনো পণ্য নয়' : 'Clear selection'}
                      className="min-h-[48px] min-w-[48px] sm:min-h-[42px] sm:min-w-[42px] inline-flex items-center justify-center rounded-xl border border-[#DFD7C5] dark:border-[#342F28] bg-white dark:bg-[#1D1A16] text-slate-600 dark:text-slate-300 hover:border-[#0F766E] hover:text-[#0F766E] transition-colors shrink-0 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Action Buttons: Sample + Reset */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLoadSample}
              className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-[#DFD7C5] dark:border-[#342F28] bg-white dark:bg-[#1D1A16] text-slate-800 dark:text-slate-100 hover:border-[#0F766E] hover:text-[#0F766E] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#0F766E]" />
              <span>{isBn ? 'নমুনা হিসাব' : 'Sample'}</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-[#DFD7C5] dark:border-[#342F28] bg-white dark:bg-[#1D1A16] text-slate-600 dark:text-slate-300 hover:border-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isBn ? 'রিসেট' : 'Reset'}</span>
            </button>
          </div>
        </div>

        {/* Selected Product Banner (Read-only display of Name + SKU) */}
        {!isEmbedded && selectedProduct && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-[#1D1A16] border border-[#0F766E]/30 text-xs text-slate-700 dark:text-slate-300">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <Tag className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {selectedProduct.name}
              </span>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span className="font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                SKU: {selectedProduct.sku || '—'}
              </span>
              {selectedProductNoCostNote && (
                <>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span className="text-[#B45309] dark:text-[#FBBF24] font-medium">
                    {isBn
                      ? 'এই পণ্যের ক্রয়মূল্য দেওয়া নেই — ম্যানুয়ালি লিখুন'
                      : 'No stored cost on this product — enter manually'}
                  </span>
                </>
              )}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
              {isBn ? 'শুধুমাত্র প্রিফিল (পণ্যে কোনো পরিবর্তন হবে না)' : 'Read-only prefill'}
            </span>
          </div>
        )}
      </div>

      {/* Main Responsive Two-Zone Workspace (lg: 55% inputs left, 45% sticky results right) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,55fr)_minmax(0,45fr)] gap-5 items-start">
        {/* LEFT COLUMN: Calm Grouped Calculator Cards */}
        <div className="space-y-4 min-w-0">
          {/* STEP 1: Actual Purchase Cost */}
          <section className={`bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs ${isEmbedded ? 'p-4' : 'p-4 sm:p-5'}`}>
            <div className="flex items-center justify-between gap-3 mb-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-6 h-6 rounded-lg bg-[#0F766E]/10 text-[#0F766E] dark:text-[#5EEAD4] font-bold text-xs flex items-center justify-center tabular-nums shrink-0">
                  {toBanglaDigits(1, isBn)}
                </span>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 min-w-0">
                  <Package className="w-4 h-4 text-[#0F766E] dark:text-[#5EEAD4] shrink-0" />
                  <span className="truncate">
                    {isBn ? 'প্রকৃত ক্রয়মূল্য' : 'Actual Purchase Cost'}
                  </span>
                </h3>
              </div>
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                {fmtMoney(calc.actualProductCost, calc.actualProductCost % 1 !== 0 ? 2 : 0)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <CalculatorInput
                id={`${uid}-base-purchase`}
                label={isBn ? 'বেস ক্রয়মূল্য (৳)' : 'Base Purchase Price (৳)'}
                prefix="৳"
                value={inputs.basePurchasePrice}
                isSample={isSampleMode}
                readOnly={isCostPrefillLocked}
                readOnlyNote={
                  isCostPrefillLocked
                    ? isBn
                      ? 'প্রিফিল করা ক্রয়মূল্য (বদলাতে পণ্য বাদ দিন)'
                      : 'Prefilled cost (clear product to edit)'
                    : undefined
                }
                error={
                  isBn
                    ? calc.validations.basePurchasePrice.errorBn
                    : calc.validations.basePurchasePrice.errorEn
                }
                onChange={(v) => {
                  if (isCostPrefillLocked) return;
                  updateField('basePurchasePrice', v);
                }}
              />
              <CalculatorInput
                id={`${uid}-transport`}
                label={isBn ? 'পরিবহন / শিপিং / কাস্টমস (৳)' : 'Transport / Shipping / Import (৳)'}
                prefix="৳"
                value={inputs.transportImportCost}
                isSample={isSampleMode}
                error={
                  isBn
                    ? calc.validations.transportImportCost.errorBn
                    : calc.validations.transportImportCost.errorEn
                }
                onChange={(v) => updateField('transportImportCost', v)}
              />
            </div>
          </section>

          {/* STEP 2: Packaging & Operational Cost */}
          <section className={`bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs ${isEmbedded ? 'p-4' : 'p-4 sm:p-5'}`}>
            <div className="flex items-center justify-between gap-3 mb-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-6 h-6 rounded-lg bg-[#0F766E]/10 text-[#0F766E] dark:text-[#5EEAD4] font-bold text-xs flex items-center justify-center tabular-nums shrink-0">
                  {toBanglaDigits(2, isBn)}
                </span>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 min-w-0">
                  <Truck className="w-4 h-4 text-[#0F766E] dark:text-[#5EEAD4] shrink-0" />
                  <span className="truncate">
                    {isBn ? 'প্যাকেজিং ও অপারেশনাল খরচ' : 'Packaging & Operational Cost'}
                  </span>
                </h3>
              </div>
              <span className="text-sm font-bold text-slate-800 dark:text-slate-200 tabular-nums shrink-0">
                {fmtMoney(calc.totalOperationalCost, calc.totalOperationalCost % 1 !== 0 ? 2 : 0)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <CalculatorInput
                id={`${uid}-packaging`}
                label={isBn ? 'প্যাকেজিং খরচ (৳)' : 'Packaging Cost (৳)'}
                prefix="৳"
                value={inputs.packagingCost}
                isSample={isSampleMode}
                error={
                  isBn
                    ? calc.validations.packagingCost.errorBn
                    : calc.validations.packagingCost.errorEn
                }
                onChange={(v) => updateField('packagingCost', v)}
              />
              <div className="min-w-0">
                <CalculatorInput
                  id={`${uid}-delivery-subsidy`}
                  label={isBn ? 'ডেলিভারি ভর্তুকি (৳)' : 'Delivery Subsidy (৳)'}
                  prefix="৳"
                  value={inputs.deliverySubsidy}
                  isSample={isSampleMode}
                  error={
                    isBn
                      ? calc.validations.deliverySubsidy.errorBn
                      : calc.validations.deliverySubsidy.errorEn
                  }
                  onChange={(v) => updateField('deliverySubsidy', v)}
                />
                {/* (G6) Delivery-charge quick buttons from single configured delivery-zone source */}
                {deliveryZones.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {deliveryZones.slice(0, 3).map((zone) => {
                      const isActive =
                        calc.validations.deliverySubsidy.isValid &&
                        !calc.validations.deliverySubsidy.isEmpty &&
                        calc.validations.deliverySubsidy.value === zone.charge;
                      return (
                        <button
                          key={zone.id}
                          type="button"
                          onClick={() => updateField('deliverySubsidy', String(zone.charge))}
                          className={`min-h-[38px] px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
                            isActive
                              ? 'bg-[#0F766E] text-white border-[#0F766E]'
                              : 'bg-[#FFF9EC] dark:bg-[#23201A] text-slate-700 dark:text-slate-300 border-[#DFD7C5] dark:border-[#38322A] hover:border-[#0F766E] hover:text-[#0F766E]'
                          }`}
                        >
                          {isBn ? getZoneShortBanglaLabel(zone) : zone.name} {fmtMoney(zone.charge)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <CalculatorInput
                id={`${uid}-cod-fee`}
                label={isBn ? 'COD / পেমেন্ট ফি (৳)' : 'COD / Payment Fee (৳)'}
                prefix="৳"
                value={inputs.codFee}
                isSample={isSampleMode}
                error={
                  isBn
                    ? calc.validations.codFee.errorBn
                    : calc.validations.codFee.errorEn
                }
                onChange={(v) => updateField('codFee', v)}
              />
              <CalculatorInput
                id={`${uid}-other-ops`}
                label={isBn ? 'অন্যান্য অপারেশনাল (৳)' : 'Other Operational (৳)'}
                prefix="৳"
                value={inputs.otherOpsCost}
                isSample={isSampleMode}
                error={
                  isBn
                    ? calc.validations.otherOpsCost.errorBn
                    : calc.validations.otherOpsCost.errorEn
                }
                onChange={(v) => updateField('otherOpsCost', v)}
              />
            </div>
          </section>

          {/* STEP 3: Marketing & Return Reserve */}
          <section className={`bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs ${isEmbedded ? 'p-4' : 'p-4 sm:p-5'}`}>
            <div className="flex items-center justify-between gap-3 mb-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-6 h-6 rounded-lg bg-[#0F766E]/10 text-[#0F766E] dark:text-[#5EEAD4] font-bold text-xs flex items-center justify-center tabular-nums shrink-0">
                  {toBanglaDigits(3, isBn)}
                </span>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 min-w-0">
                  <Megaphone className="w-4 h-4 text-[#0F766E] dark:text-[#5EEAD4] shrink-0" />
                  <span className="truncate">
                    {isBn ? 'মার্কেটিং ও রিটার্ন রিজার্ভ' : 'Marketing & Return Reserve'}
                  </span>
                </h3>
              </div>
              <span className="text-sm font-bold text-slate-800 dark:text-slate-200 tabular-nums shrink-0">
                {fmtMoney(calc.totalMarketingReturnCost, mktDecimals)}
              </span>
            </div>

            {/* Ad Cost Mode Switcher */}
            <div className="mb-3.5">
              <div className="inline-flex w-full sm:w-auto rounded-full bg-[#F5F0E4] dark:bg-[#26221C] p-1 border border-[#E5DEC9] dark:border-[#363028]">
                <button
                  type="button"
                  onClick={() => updateAdCostMode('direct')}
                  className={`flex-1 sm:flex-none min-h-[40px] px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    inputs.adCostMode === 'direct'
                      ? 'bg-[#0F766E] text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isBn ? 'সরাসরি অ্যাড খরচ' : 'Direct Ad Cost'}
                </button>
                <button
                  type="button"
                  onClick={() => updateAdCostMode('helper')}
                  className={`flex-1 sm:flex-none min-h-[40px] px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    inputs.adCostMode === 'helper'
                      ? 'bg-[#0F766E] text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isBn ? 'ডেলিভারি রেট দিয়ে হিসাব' : 'By Delivery Rate'}
                </button>
              </div>
            </div>

            {inputs.adCostMode === 'direct' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <CalculatorInput
                  id={`${uid}-direct-ad`}
                  label={
                    isBn
                      ? 'প্রতি সফল ডেলিভারিতে অ্যাড খরচ (৳)'
                      : 'Ad Cost per Delivered Order (৳)'
                  }
                  prefix="৳"
                  value={inputs.directAdCost}
                  isSample={isSampleMode}
                  error={
                    isBn
                      ? calc.validations.directAdCost.errorBn
                      : calc.validations.directAdCost.errorEn
                  }
                  onChange={(v) => updateField('directAdCost', v)}
                />
                <CalculatorInput
                  id={`${uid}-return-reserve`}
                  label={isBn ? 'রিটার্ন রিজার্ভ (৳)' : 'Return Reserve (৳)'}
                  prefix="৳"
                  value={inputs.returnReserve}
                  isSample={isSampleMode}
                  error={
                    isBn
                      ? calc.validations.returnReserve.errorBn
                      : calc.validations.returnReserve.errorEn
                  }
                  onChange={(v) => updateField('returnReserve', v)}
                />
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <CalculatorInput
                    id={`${uid}-cpo`}
                    label={isBn ? 'অ্যাডস ম্যানেজার CPO (৳)' : 'Ads Manager CPO (৳)'}
                    prefix="৳"
                    value={inputs.adsManagerCpo}
                    isSample={isSampleMode}
                    error={
                      isBn
                        ? calc.validations.adsManagerCpo.errorBn
                        : calc.validations.adsManagerCpo.errorEn
                    }
                    onChange={(v) => updateField('adsManagerCpo', v)}
                  />
                  <CalculatorInput
                    id={`${uid}-delivery-rate`}
                    label={isBn ? 'ডেলিভারি রেট (%)' : 'Delivery Rate (%)'}
                    suffix="%"
                    value={inputs.deliverySuccessRate}
                    isSample={isSampleMode}
                    error={
                      isBn
                        ? calc.validations.deliverySuccessRate.errorBn
                        : calc.validations.deliverySuccessRate.errorEn
                    }
                    onChange={(v) => updateField('deliverySuccessRate', v)}
                  />
                  <CalculatorInput
                    id={`${uid}-return-reserve-helper`}
                    label={isBn ? 'রিটার্ন রিজার্ভ (৳)' : 'Return Reserve (৳)'}
                    prefix="৳"
                    value={inputs.returnReserve}
                    isSample={isSampleMode}
                    error={
                      isBn
                        ? calc.validations.returnReserve.errorBn
                        : calc.validations.returnReserve.errorEn
                    }
                    onChange={(v) => updateField('returnReserve', v)}
                  />
                </div>

                {/* Live Delivery-Mode Effective Ad Cost readout */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FFF9EC] dark:bg-[#24201A] border border-[#EAE1CE] dark:border-[#342E25] text-xs text-slate-700 dark:text-slate-300">
                  {calc.deliveryRatePercent > 0 ? (
                    <>
                      <span className="tabular-nums">
                        {isBn
                          ? `অ্যাড খরচ ${fmtMoney(calc.adsManagerCpo, calc.adsManagerCpo % 1 !== 0 ? 2 : 0)} ÷ ডেলিভারি হার ${toBanglaDigits(calc.deliveryRatePercent, true)}%`
                          : `Ad Cost ${fmtMoney(calc.adsManagerCpo, calc.adsManagerCpo % 1 !== 0 ? 2 : 0)} ÷ Delivery Rate ${calc.deliveryRatePercent}%`}
                      </span>
                      <span className="font-bold text-[#0F766E] dark:text-[#5EEAD4] tabular-nums">
                        = {fmtMoney(calc.helperAdCost, calc.helperAdCost % 1 !== 0 ? 2 : 0)}
                      </span>
                    </>
                  ) : (
                    <span className="text-[#B45309] dark:text-[#FBBF24]">
                      {isBn
                        ? 'প্রতি সফল ডেলিভারিতে অ্যাড খরচ বের করতে ১%–১০০% ডেলিভারি রেট লিখুন।'
                        : 'Enter a delivery rate (1%–100%) to compute effective ad cost.'}
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* STEP 4: Target Net Margin + Always-Visible Formula */}
          <section className={`bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs ${isEmbedded ? 'p-4' : 'p-4 sm:p-5'}`}>
            <div className="flex items-center justify-between gap-3 mb-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-6 h-6 rounded-lg bg-[#0F766E]/10 text-[#0F766E] dark:text-[#5EEAD4] font-bold text-xs flex items-center justify-center tabular-nums shrink-0">
                  {toBanglaDigits(4, isBn)}
                </span>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 min-w-0">
                  <Percent className="w-4 h-4 text-[#0F766E] dark:text-[#5EEAD4] shrink-0" />
                  <span className="truncate">
                    {isBn ? 'টার্গেট নেট মার্জিন' : 'Target Net Margin'}
                  </span>
                </h3>
              </div>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                {isBn
                  ? `সীমা: ${toBanglaDigits(MARGIN_MIN, true)}%–${toBanglaDigits(MARGIN_MAX, true)}%`
                  : `Range: ${MARGIN_MIN}%–${MARGIN_MAX}%`}
              </span>
            </div>

            <div className="space-y-3.5">
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0 pt-2">
                  <input
                    id={`${uid}-margin-slider`}
                    type="range"
                    aria-label={isBn ? 'টার্গেট নেট মার্জিন স্লাইডার (৫%–৭০%)' : 'Target Net Margin Slider (5%–70%)'}
                    min={MARGIN_MIN}
                    max={MARGIN_MAX}
                    step={1}
                    value={Math.min(MARGIN_MAX, Math.max(MARGIN_MIN, Math.round(calc.safeMargin)))}
                    onChange={(e) => updateMarginDirect(Number(e.target.value))}
                    className="w-full h-2.5 rounded-full appearance-none cursor-pointer accent-[#0F766E] bg-[#E5DEC9] dark:bg-[#353028] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-6 [&::-webkit-slider-thumb]:h-6 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#0F766E] [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:shadow-md [&::-moz-range-thumb]:w-6 [&::-moz-range-thumb]:h-6 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#0F766E] [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:shadow-md"
                  />
                  {/* True proportional scale positions across [5..70]: 5->0%, 25->30.8%, 50->69.2%, 70->100% */}
                  <div className="relative h-4 mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums select-none">
                    <span className="absolute left-0">{toBanglaDigits('5%', isBn)}</span>
                    <span className="absolute left-[30.8%] -translate-x-1/2 text-[#0F766E] dark:text-[#5EEAD4] font-semibold whitespace-nowrap">
                      {toBanglaDigits('20%–30%', isBn)}
                    </span>
                    <span className="absolute left-[69.2%] -translate-x-1/2">{toBanglaDigits('50%', isBn)}</span>
                    <span className="absolute right-0">{toBanglaDigits('70%', isBn)}</span>
                  </div>
                </div>

                <div className="w-24 shrink-0">
                  <label htmlFor={`${uid}-margin-num`} className="sr-only">
                    {isBn ? 'টার্গেট নেট মার্জিন (%)' : 'Target Net Margin (%)'}
                  </label>
                  <div className="relative">
                    <input
                      id={`${uid}-margin-num`}
                      type="text"
                      inputMode="decimal"
                      value={marginInputText}
                      onChange={(e) => handleMarginTextChange(e.target.value)}
                      onBlur={handleMarginTextBlur}
                      placeholder={isBn ? '০' : '0'}
                      className={`w-full min-h-[48px] pl-3 pr-7 py-2 rounded-xl border bg-[#FFFDF8] dark:bg-[#23201B] text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:ring-2 transition-colors ${
                        marginNotice
                          ? 'border-[#D97706] focus:ring-[#D97706]/30 focus:border-[#D97706]'
                          : 'border-[#DDD5C4] dark:border-[#38322A] focus:ring-[#0F766E]/35 focus:border-[#0F766E]'
                      }`}
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">
                      %
                    </span>
                  </div>
                </div>
              </div>

              {marginNotice && (
                <p
                  role="status"
                  className="text-xs font-medium text-[#B45309] dark:text-[#FBBF24]"
                >
                  {marginNotice}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {MARGIN_PRESETS.map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => updateMarginDirect(pct)}
                      className={`min-h-[40px] px-3 py-1 rounded-xl text-xs font-bold tabular-nums transition-colors cursor-pointer border ${
                        marginInputText !== '' && Math.round(calc.safeMargin) === pct
                          ? 'bg-[#0F766E] text-white border-[#0F766E]'
                          : 'bg-[#FFFDF8] dark:bg-[#23201B] text-slate-700 dark:text-slate-300 border-[#DFD7C5] dark:border-[#38322A] hover:border-[#0F766E] hover:text-[#0F766E]'
                      }`}
                    >
                      {toBanglaDigits(pct, isBn)}%
                    </button>
                  ))}
                </div>
                {calc.totalTrueCost > 0 && (
                  <span className="text-xs font-semibold text-[#15803D] dark:text-[#4ADE80] tabular-nums">
                    {isBn ? 'প্রস্তাবিত লাভ:' : 'Proposed profit:'} +
                    {fmtMoney(Math.round(calc.recommendedNetProfit))}
                  </span>
                )}
              </div>

              {/* Always-visible Formula Box */}
              <div className="rounded-xl bg-[#FFF9EC] dark:bg-[#23201A] border border-[#EAE1CE] dark:border-[#342E25] p-3 text-xs text-slate-700 dark:text-slate-300 space-y-1.5">
                {inputs.adCostMode === 'helper' && (
                  <div className="font-mono text-[11px] text-[#0F766E] dark:text-[#5EEAD4] tabular-nums break-words">
                    {calc.deliveryRatePercent > 0
                      ? isBn
                        ? `অ্যাড খরচ ${fmtMoney(calc.adsManagerCpo, calc.adsManagerCpo % 1 !== 0 ? 2 : 0)} ÷ ডেলিভারি হার ${toBanglaDigits(calc.deliveryRatePercent, true)}% = ${fmtMoney(calc.helperAdCost, 2)}`
                        : `Ad Cost ${fmtMoney(calc.adsManagerCpo, calc.adsManagerCpo % 1 !== 0 ? 2 : 0)} ÷ Delivery Rate ${calc.deliveryRatePercent}% = ${fmtMoney(calc.helperAdCost, 2)}`
                      : isBn
                      ? 'অ্যাড খরচ ৳০ ÷ ডেলিভারি হার — = ৳০'
                      : 'Ad Cost ৳0 ÷ Delivery Rate — = ৳0'}
                  </div>
                )}
                <div className="font-mono text-[11px] sm:text-xs text-slate-900 dark:text-slate-100 tabular-nums break-words">
                  Price = Total Cost ÷ (1 − Margin%) ={' '}
                  {fmtMoney(calc.totalTrueCost, totalDecimals)} ÷{' '}
                  {toBanglaDigits((1 - calc.safeMargin / 100).toFixed(2), isBn)} ={' '}
                  <strong className="text-[#0F766E] dark:text-[#5EEAD4]">
                    {calc.hasCalculation ? fmtMoney(calc.recommendedRounded) : zeroMoney}
                  </strong>
                </div>
                {calc.totalTrueCost > 0 && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    {isBn
                      ? `খরচের ওপর সরাসরি ${toBanglaDigits(calc.safeMargin, true)}% যোগ করলে দাম হতো ${fmtMoney(
                          Math.round(calc.naiveMarkupPrice)
                        )} (আসল মার্জিন মাত্র ${fmtPct(calc.naiveActualMargin, 1)})।`
                      : `Adding ${calc.safeMargin}% directly on cost gives ${fmtMoney(
                          Math.round(calc.naiveMarkupPrice)
                        )} (only ${calc.naiveActualMargin.toFixed(1)}% true margin).`}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* STEP 5: Final Selling Price, Competitor Check & Discount % */}
          <section className={`bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs ${isEmbedded ? 'p-4' : 'p-4 sm:p-5'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-6 h-6 rounded-lg bg-[#0F766E]/10 text-[#0F766E] dark:text-[#5EEAD4] font-bold text-xs flex items-center justify-center tabular-nums shrink-0">
                  {toBanglaDigits(5, isBn)}
                </span>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 min-w-0">
                  <SearchCheck className="w-4 h-4 text-[#0F766E] dark:text-[#5EEAD4] shrink-0" />
                  <span className="truncate">
                    {isBn ? 'ফাইনাল বিক্রয়মূল্য ও মার্কেট চেক' : 'Final Selling Price & Market Check'}
                  </span>
                </h3>
              </div>
              {isFinalPriceManual && !isPricePrefillLocked && calc.recommendedRounded > 0 && (
                <button
                  type="button"
                  onClick={handleSyncToRecommended}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold text-[#0F766E] dark:text-[#5EEAD4] bg-[#0F766E]/10 hover:bg-[#0F766E]/15 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>
                    {isBn
                      ? `প্রস্তাবিত দাম ব্যবহার করুন (${fmtMoney(calc.recommendedRounded)})`
                      : `Use Proposed Price (${fmtMoney(calc.recommendedRounded)})`}
                  </span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Final Selling Price */}
              <div className="min-w-0">
                <label
                  htmlFor={`${uid}-final-price`}
                  className="flex items-center justify-between gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  <span>{isBn ? 'ফাইনাল বিক্রয়মূল্য (৳)' : 'Final Selling Price (৳)'}</span>
                  {isPricePrefillLocked && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      <Lock className="w-3 h-3" />
                      {isBn ? 'রিড-অনলি' : 'Read-only'}
                    </span>
                  )}
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4]">
                    ৳
                  </span>
                  <input
                    id={`${uid}-final-price`}
                    type="text"
                    inputMode="decimal"
                    readOnly={isPricePrefillLocked}
                    aria-readonly={isPricePrefillLocked}
                    aria-label={isBn ? 'ফাইনাল বিক্রয়মূল্য (৳)' : 'Final Selling Price (৳)'}
                    value={
                      isFinalPriceManual
                        ? manualFinalPrice
                        : calc.recommendedRounded > 0
                        ? String(calc.recommendedRounded)
                        : ''
                    }
                    onChange={(e) => handleManualFinalPriceChange(e.target.value)}
                    placeholder={isBn ? '০' : '0'}
                    className={`w-full min-h-[48px] pl-7 pr-3 py-2 rounded-xl border text-base font-bold tabular-nums focus:outline-none focus:ring-2 transition-colors ${
                      isPricePrefillLocked
                        ? 'border-[#DFD7C5] dark:border-[#342F28] bg-[#F5F1E8] dark:bg-[#24201A] text-slate-600 dark:text-slate-300 cursor-not-allowed focus:ring-0'
                        : !calc.validations.manualFinalPrice.isValid && isFinalPriceManual
                        ? 'border-[#BE123C] bg-[#FDF2F2] dark:bg-[#2F1618] text-[#991B1B] focus:ring-[#BE123C]/30'
                        : 'border-[#0F766E]/45 bg-[#F0FDFA]/60 dark:bg-[#132925] text-[#0F766E] dark:text-[#5EEAD4] focus:ring-[#0F766E]/35 focus:border-[#0F766E]'
                    }`}
                  />
                </div>
                {isPricePrefillLocked ? (
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {isBn
                      ? 'প্রিফিল করা দাম (বদলাতে পণ্য বাদ দিন)'
                      : 'Prefilled price (clear product to edit)'}
                  </p>
                ) : (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={
                        (calc.finalSellingPrice <= 0 && calc.recommendedRounded <= 0) ||
                        isPricePrefillLocked
                      }
                      onClick={handleRoundFinalPriceTen}
                      className="min-h-[38px] px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-[#DFD7C5] dark:border-[#38322A] bg-[#FFF9EC] dark:bg-[#23201A] text-slate-700 dark:text-slate-300 hover:border-[#0F766E] hover:text-[#0F766E] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {isBn ? 'কাছের ১০ টাকায়' : 'Nearest ৳10'}
                    </button>
                    <button
                      type="button"
                      disabled={
                        (calc.finalSellingPrice <= 0 && calc.recommendedRounded <= 0) ||
                        isPricePrefillLocked
                      }
                      onClick={handleRoundFinalPriceNine}
                      className="min-h-[38px] px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-[#DFD7C5] dark:border-[#38322A] bg-[#FFF9EC] dark:bg-[#23201A] text-slate-700 dark:text-slate-300 hover:border-[#0F766E] hover:text-[#0F766E] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {isBn ? '৯-শেষ দাম' : '9-Ending Price'}
                    </button>
                  </div>
                )}
                {isFinalPriceManual &&
                  !isPricePrefillLocked &&
                  (calc.validations.manualFinalPrice.errorBn ||
                    calc.validations.manualFinalPrice.errorEn) && (
                    <p
                      role="alert"
                      className="mt-1 text-[11px] font-medium text-[#BE123C] dark:text-[#FCA5A5]"
                    >
                      {isBn
                        ? calc.validations.manualFinalPrice.errorBn
                        : calc.validations.manualFinalPrice.errorEn}
                    </p>
                  )}
              </div>

              {/* Competitor Price (Fix 3) */}
              <CalculatorInput
                id={`${uid}-competitor`}
                label={isBn ? 'প্রতিযোগীর দাম (ঐচ্ছিক)' : 'Competitor Price (Optional)'}
                prefix="৳"
                value={inputs.competitorPrice}
                isSample={false}
                error={
                  isBn
                    ? calc.validations.competitorPrice.errorBn
                    : calc.validations.competitorPrice.errorEn
                }
                onChange={(v) => updateField('competitorPrice', v)}
              />

              {/* Discount % Field (D) */}
              <CalculatorInput
                id={`${uid}-discount`}
                label={isBn ? 'ডিসকাউন্ট (%)' : 'Discount (%)'}
                suffix="%"
                value={inputs.discountPercent}
                isSample={false}
                error={
                  isBn
                    ? calc.validations.discountPercent.errorBn
                    : calc.validations.discountPercent.errorEn
                }
                onChange={(v) => updateField('discountPercent', v)}
              />
            </div>

            {/* Competitor Verdict (Fix 3 — shown ONLY when competitor price is filled) */}
            {calc.hasCompetitorVerdict && (
              <div
                className={`mt-3 px-3.5 py-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                  calc.competitorDiffAmount > 0
                    ? 'bg-[#FEF8EC] dark:bg-[#2E2212] border-[#F1D59E] dark:border-[#5F451C] text-[#92400E] dark:text-[#FCD34D]'
                    : 'bg-[#F8F6F0] dark:bg-[#24211C] border-[#E4DDD0] dark:border-[#363129] text-slate-700 dark:text-slate-300'
                }`}
              >
                {calc.competitorDiffAmount > 0 ? (
                  <AlertTriangle className="w-4 h-4 text-[#B45309] dark:text-[#FBBF24] shrink-0 mt-0.5" />
                ) : (
                  <Info className="w-4 h-4 text-[#0F766E] dark:text-[#5EEAD4] shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 leading-relaxed">
                  {calc.competitorDiffAmount > 0 ? (
                    <span>
                      {isBn ? 'প্রতিযোগীর দামের চেয়ে ' : 'Above competitor by '}
                      <strong className="tabular-nums">
                        +{fmtMoney(Math.round(calc.competitorDiffAmount))} (+
                        {fmtPct(calc.competitorDiffPercent, 1)})
                      </strong>
                      {isBn
                        ? ' বেশি — কোয়ালিটি, ওয়ারেন্টি বা বান্ডেল ভ্যালু নিশ্চিত করুন।'
                        : ' — verify quality, warranty, or bundle value.'}
                    </span>
                  ) : calc.competitorDiffAmount < 0 ? (
                    <span>
                      {isBn ? 'প্রতিযোগীর দামের চেয়ে ' : 'Below competitor by '}
                      <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
                        -{fmtMoney(Math.round(Math.abs(calc.competitorDiffAmount)))} (-
                        {fmtPct(Math.abs(calc.competitorDiffPercent), 1)})
                      </strong>
                      {isBn ? ' কম।' : '.'}
                    </span>
                  ) : (
                    <span>
                      {isBn
                        ? 'প্রতিযোগীর দামের সমান (৳০ / ০.০%)।'
                        : 'Equal to competitor price (৳0 / 0.0%).'}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Post-Discount Live Impact Panel */}
            {calc.hasDiscount && postDiscountStatus && (
              <div className="mt-3 p-3.5 rounded-xl bg-[#FFF9EC] dark:bg-[#24201A] border border-[#E6DEC9] dark:border-[#352F26] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {isBn
                      ? `${toBanglaDigits(calc.discountPercent, true)}% ডিসকাউন্ট পরবর্তী হিসাব`
                      : `After ${calc.discountPercent}% Discount`}
                  </span>
                  <span
                    className={`font-semibold ${iconToneStyles[postDiscountStatus.tone]}`}
                  >
                    {isBn ? postDiscountStatus.titleBn : postDiscountStatus.titleEn}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="bg-white dark:bg-[#1C1A17] rounded-lg px-2.5 py-2 border border-[#EAE2D0] dark:border-[#302B24]">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                      {isBn ? 'ছাড়ের পর দাম' : 'Discounted'}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {fmtMoney(Math.round(calc.discountedPrice))}
                    </span>
                  </div>
                  <div className="bg-white dark:bg-[#1C1A17] rounded-lg px-2.5 py-2 border border-[#EAE2D0] dark:border-[#302B24]">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                      {isBn ? 'নেট প্রফিট' : 'Net Profit'}
                    </span>
                    <span
                      className={`font-bold tabular-nums ${
                        calc.postDiscountProfit <= 0
                          ? 'text-[#BE123C] dark:text-[#FCA5A5]'
                          : 'text-[#15803D] dark:text-[#4ADE80]'
                      }`}
                    >
                      {fmtSigned(calc.postDiscountProfit)}
                    </span>
                  </div>
                  <div className="bg-white dark:bg-[#1C1A17] rounded-lg px-2.5 py-2 border border-[#EAE2D0] dark:border-[#302B24]">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                      {isBn ? 'নেট মার্জিন' : 'Net Margin'}
                    </span>
                    <span
                      className={`font-bold tabular-nums ${iconToneStyles[postDiscountStatus.tone]}`}
                    >
                      {calc.discountedPrice > 0
                        ? fmtPct(calc.postDiscountMargin, 1)
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN: Sticky Result Card + Sensitivity Table */}
        <div
          id="main-calc-results"
          className="lg:sticky lg:top-6 space-y-4 min-w-0 scroll-mt-16"
        >
          {/* Result Card */}
          <aside className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs overflow-hidden">
            {/* Deep Teal Result Header (Marigold #F2A007 ONLY on Proposed Price figure) */}
            <div className="p-5 bg-[#0B4F4A] text-white">
              <div className="flex items-center justify-between gap-2 text-xs text-teal-100/90 mb-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-medium truncate">
                    {isBn ? 'প্রস্তাবিত বিক্রয়মূল্য' : 'Proposed Selling Price'}
                  </span>
                  {isSampleMode && (
                    <span
                      data-testid="main-sample-chip"
                      className="px-2 py-0.5 rounded-full bg-white/15 border border-[#F2A007]/45 text-[#FDE68A] text-[11px] font-bold shrink-0"
                    >
                      {isBn ? 'নমুনা' : 'Sample'}
                    </span>
                  )}
                </div>
                {calc.hasCalculation && (
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className={`min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      copiedSummary
                        ? 'bg-white/20 text-[#86EFAC]'
                        : 'bg-white/10 text-teal-50 hover:bg-white/20'
                    }`}
                  >
                    {copiedSummary ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>{isBn ? 'কপি হয়েছে' : 'Copied'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{isBn ? 'কপি' : 'Copy'}</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* Proposed Selling Price — ONLY Marigold #F2A007 element in the tab */}
              <div className="flex items-baseline justify-between gap-2 flex-wrap">
                <div className="text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums text-[#F2A007]">
                  {calc.hasCalculation ? fmtMoney(calc.recommendedRounded) : zeroMoney}
                </div>
                {isFinalPriceManual &&
                  calc.hasCalculation &&
                  Math.round(calc.finalSellingPrice) !== calc.recommendedRounded && (
                    <span className="text-xs font-semibold text-teal-100 tabular-nums">
                      {isBn ? 'ফাইনাল:' : 'Final:'}{' '}
                      {fmtMoney(Math.round(calc.finalSellingPrice))}
                    </span>
                  )}
              </div>

              <div className="mt-4 pt-4 border-t border-white/15 grid grid-cols-2 gap-4">
                <div>
                  <span className="block text-[11px] text-teal-100/80">
                    {isBn ? 'প্রতি ইউনিট লাভ' : 'Profit / Unit'}
                  </span>
                  <span
                    className={`text-lg font-bold tabular-nums ${
                      !calc.hasCalculation
                        ? 'text-teal-100/60'
                        : calc.actualNetProfit <= 0
                        ? 'text-[#FCA5A5]'
                        : 'text-[#86EFAC]'
                    }`}
                  >
                    {calc.hasCalculation ? fmtSigned(calc.actualNetProfit) : zeroMoney}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-teal-100/80">
                    {isBn ? 'নেট মার্জিন' : 'Net Margin'}
                  </span>
                  <span
                    className={`text-lg font-bold tabular-nums ${
                      !calc.hasCalculation
                        ? 'text-teal-100/60'
                        : calc.actualNetProfit <= 0
                        ? 'text-[#FCA5A5]'
                        : calc.actualNetMargin < 20 || calc.actualNetMargin > 30
                        ? 'text-[#FDE68A]'
                        : 'text-[#86EFAC]'
                    }`}
                  >
                    {calc.hasPriceBase ? fmtPct(calc.actualNetMargin, 1) : '—'}
                  </span>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-5">
              {/* Bounded Profitability Status (Hidden on zero-state) */}
              {healthStatus && (
                <div
                  className={`rounded-xl border p-3.5 flex items-start gap-2.5 ${
                    toneStyles[healthStatus.tone]
                  }`}
                >
                  {React.createElement(getStatusIcon(healthStatus.tone), {
                    className: `w-4 h-4 shrink-0 mt-0.5 ${iconToneStyles[healthStatus.tone]}`,
                  })}
                  <div className="min-w-0">
                    <p className="text-xs font-bold leading-snug">
                      {isBn ? healthStatus.titleBn : healthStatus.titleEn}
                    </p>
                    <p className="text-xs opacity-90 mt-0.5 leading-relaxed">
                      {isBn ? healthStatus.adviceBn : healthStatus.adviceEn}
                    </p>
                  </div>
                </div>
              )}

              {/* Stacked Horizontal Bar: Cost vs Profit */}
              <div>
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
                  <span>{isBn ? 'খরচ বনাম প্রফিট' : 'Cost vs. Profit'}</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {calc.hasPriceBase
                      ? calc.isLoss
                        ? `${fmtPct(calc.totalCostPctOfPrice, 1)} ${
                            isBn ? 'খরচ' : 'cost'
                          } · ${fmtPct(Math.abs(calc.profitOrLossPctOfPrice), 1)} ${
                            isBn ? 'ক্ষতি' : 'loss'
                          }`
                        : `${fmtPct(calc.totalCostPctOfPrice, 1)} ${
                            isBn ? 'খরচ' : 'cost'
                          }`
                      : '—'}
                  </span>
                </div>

                {/* Bar Track */}
                <div className="relative w-full h-3.5 rounded-full bg-[#EFE9DC] dark:bg-[#2B2721] overflow-hidden flex">
                  {calc.hasCalculation && (
                    <>
                      {calc.barPurchaseWidth > 0 && (
                        <div
                          style={{ width: `${Math.min(100, calc.barPurchaseWidth)}%` }}
                          className="bg-[#0F766E] transition-all duration-200"
                        />
                      )}
                      {calc.barOpsWidth > 0 && (
                        <div
                          style={{ width: `${Math.min(100, calc.barOpsWidth)}%` }}
                          className="bg-[#8D867B] transition-all duration-200"
                        />
                      )}
                      {calc.barMarketingWidth > 0 && (
                        <div
                          style={{ width: `${Math.min(100, calc.barMarketingWidth)}%` }}
                          className="bg-[#B8B0A4] transition-all duration-200"
                        />
                      )}
                      {calc.barProfitWidth > 0 && (
                        <div
                          style={{ width: `${Math.min(100, calc.barProfitWidth)}%` }}
                          className="bg-[#1F7A5B] transition-all duration-200"
                        />
                      )}
                      {calc.barBreakEvenMarkerPct !== null && (
                        <div
                          style={{ left: `${calc.barBreakEvenMarkerPct}%` }}
                          title={isBn ? 'ফাইনাল বিক্রয়মূল্য সীমা' : 'Final selling price mark'}
                          className="absolute top-0 bottom-0 w-0.5 bg-[#BE123C]"
                        />
                      )}
                    </>
                  )}
                </div>

                {/* Reconciled Legend — ALL percentages over finalSellingPrice */}
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <LegendItem
                    colorClass="bg-[#0F766E]"
                    label={isBn ? 'প্রকৃত ক্রয়মূল্য' : 'Purchase Cost'}
                    amount={fmtMoney(Math.round(calc.actualProductCost))}
                    pct={calc.hasPriceBase ? calc.purchasePctOfPrice : null}
                    isBn={isBn}
                  />
                  <LegendItem
                    colorClass="bg-[#8D867B]"
                    label={isBn ? 'অপারেশনাল' : 'Operational'}
                    amount={fmtMoney(Math.round(calc.totalOperationalCost))}
                    pct={calc.hasPriceBase ? calc.opsPctOfPrice : null}
                    isBn={isBn}
                  />
                  <LegendItem
                    colorClass="bg-[#B8B0A4]"
                    label={isBn ? 'অ্যাড ও রিটার্ন' : 'Ads & Return'}
                    amount={fmtMoney(Math.round(calc.totalMarketingReturnCost))}
                    pct={calc.hasPriceBase ? calc.marketingPctOfPrice : null}
                    isBn={isBn}
                  />
                  <LegendItem
                    colorClass={calc.actualNetProfit < 0 ? 'bg-[#BE123C]' : 'bg-[#1F7A5B]'}
                    label={
                      calc.actualNetProfit < 0
                        ? isBn
                          ? 'ক্ষতি'
                          : 'Loss'
                        : isBn
                        ? 'প্রফিট'
                        : 'Profit'
                    }
                    amount={fmtSigned(calc.actualNetProfit)}
                    pct={calc.hasPriceBase ? calc.profitOrLossPctOfPrice : null}
                    isBn={isBn}
                  />
                </div>

                {calc.hasPriceBase && (
                  <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {calc.isLoss
                      ? isBn
                        ? `ভিত্তি: ফাইনাল বিক্রয়মূল্য (${fmtMoney(Math.round(calc.finalSellingPrice))}) — খরচ ${fmtPct(calc.totalCostPctOfPrice, 1)} − ক্ষতি ${fmtPct(Math.abs(calc.profitOrLossPctOfPrice), 1)} = ১০০%`
                        : `Base: Final Price (${fmtMoney(Math.round(calc.finalSellingPrice))}) — Cost ${calc.totalCostPctOfPrice.toFixed(1)}% − Loss ${Math.abs(calc.profitOrLossPctOfPrice).toFixed(1)}% = 100%`
                      : isBn
                      ? `ভিত্তি: ফাইনাল বিক্রয়মূল্য (${fmtMoney(Math.round(calc.finalSellingPrice))}) — মোট ১০০%`
                      : `Base: Final Price (${fmtMoney(Math.round(calc.finalSellingPrice))}) — Total 100%`}
                  </p>
                )}
              </div>

              {/* Condensed Summary Ledger */}
              <div className="border-t border-[#EFE9DC] dark:border-[#2A2620] pt-4 space-y-2.5 text-xs">
                <LedgerRow
                  label={isBn ? 'মোট প্রকৃত খরচ' : 'Total True Cost'}
                  value={fmtMoney(calc.totalTrueCost, totalDecimals)}
                  bold
                />
                <LedgerRow
                  label={
                    isBn
                      ? `প্রস্তাবিত বিক্রয়মূল্য (${toBanglaDigits(calc.safeMargin, true)}%)`
                      : `Proposed Selling Price (${calc.safeMargin}%)`
                  }
                  value={calc.hasCalculation ? fmtMoney(calc.recommendedRounded) : zeroMoney}
                />
                <LedgerRow
                  label={isBn ? 'ফাইনাল বিক্রয়মূল্য' : 'Final Selling Price'}
                  value={calc.hasCalculation ? fmtMoney(Math.round(calc.finalSellingPrice)) : zeroMoney}
                  bold
                  highlight="teal"
                />
                {calc.hasDiscount && (
                  <LedgerRow
                    label={
                      isBn
                        ? `ডিসকাউন্ট পরবর্তী মূল্য (${toBanglaDigits(calc.discountPercent, true)}%)`
                        : `Discounted Price (${calc.discountPercent}%)`
                    }
                    value={fmtMoney(Math.round(calc.discountedPrice))}
                  />
                )}
              </div>

              {/* Embedded Mode: Apply Price to Product (preserved intact for AdminProducts) */}
              {isEmbedded && onApplyPrice && (
                <div className="pt-4 border-t border-[#EFE9DC] dark:border-[#2A2620] space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCostBasisToApply('total')}
                      className={`px-3 py-2 rounded-xl text-[11px] font-semibold border text-left transition-colors cursor-pointer ${
                        costBasisToApply === 'total'
                          ? 'border-[#0F766E] bg-[#0F766E]/10 text-slate-900 dark:text-slate-100'
                          : 'border-[#E5DEC9] dark:border-[#342F28] text-slate-600 dark:text-slate-300 hover:bg-[#FFF9EC] dark:hover:bg-[#24201A]'
                      }`}
                    >
                      <span className="block">{isBn ? 'মোট প্রকৃত খরচ' : 'Total True Cost'}</span>
                      <span className="font-bold tabular-nums">
                        {fmtMoney(Math.round(calc.totalTrueCost))}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCostBasisToApply('landed')}
                      className={`px-3 py-2 rounded-xl text-[11px] font-semibold border text-left transition-colors cursor-pointer ${
                        costBasisToApply === 'landed'
                          ? 'border-[#0F766E] bg-[#0F766E]/10 text-slate-900 dark:text-slate-100'
                          : 'border-[#E5DEC9] dark:border-[#342F28] text-slate-600 dark:text-slate-300 hover:bg-[#FFF9EC] dark:hover:bg-[#24201A]'
                      }`}
                    >
                      <span className="block">{isBn ? 'প্রকৃত ক্রয়মূল্য' : 'Purchase Cost'}</span>
                      <span className="font-bold tabular-nums">
                        {fmtMoney(Math.round(calc.actualProductCost))}
                      </span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={!calc.hasCalculation || calc.finalSellingPrice <= 0}
                    onClick={handleApplyClick}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-45 disabled:cursor-not-allowed text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>
                      {isBn ? 'প্রোডাক্টে অ্যাপ্লাই করুন' : 'Apply Price to Product'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </aside>

          {/* Sensitivity Table (live prices & profits at 15 / 20 / 25 / 30 / 35%) */}
          <section className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs p-4 sm:p-5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
              {isBn ? 'মার্জিন অনুযায়ী দাম ও প্রফিট' : 'Margin Sensitivity'}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#EFE9DC] dark:border-[#2A2620] text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-2 text-left font-semibold">
                      {isBn ? 'মার্জিন' : 'Margin'}
                    </th>
                    <th className="py-2 px-2 text-right font-semibold">
                      {isBn ? 'প্রস্তাবিত বিক্রয়মূল্য' : 'Proposed Price'}
                    </th>
                    <th className="py-2 pl-2 text-right font-semibold">
                      {isBn ? 'নেট প্রফিট' : 'Net Profit'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4EFE4] dark:divide-[#26221C]">
                  {calc.sensitivityRows.map((row) => {
                    const isActive =
                      calc.totalTrueCost > 0 && Math.round(calc.safeMargin) === row.margin;
                    return (
                      <tr
                        key={row.margin}
                        onClick={() => updateMarginDirect(row.margin)}
                        className={`transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#0F766E]/10 text-[#0F766E] dark:text-[#5EEAD4] font-bold'
                            : 'text-slate-800 dark:text-slate-200 hover:bg-[#FFF9EC] dark:hover:bg-[#24201A]'
                        }`}
                      >
                        <td className="py-2.5 pr-2 tabular-nums">
                          {toBanglaDigits(row.margin, isBn)}%
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums font-semibold">
                          {calc.totalTrueCost > 0 ? fmtMoney(row.proposedPrice) : zeroMoney}
                        </td>
                        <td
                          className={`py-2.5 pl-2 text-right tabular-nums font-semibold ${
                            calc.totalTrueCost > 0
                              ? 'text-[#15803D] dark:text-[#4ADE80]'
                              : 'text-slate-400'
                          }`}
                        >
                          {calc.totalTrueCost > 0
                            ? `+${fmtMoney(Math.round(row.netProfit))}`
                            : zeroMoney}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Save Calculation + Saved Calculations List (name + date + total) */}
          {!isEmbedded && (
            <section
              data-testid="calculator-saved-list"
              className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xs p-4 sm:p-5 space-y-3"
            >
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Bookmark className="w-4 h-4 text-[#0F766E]" />
                <span>{isBn ? 'সংরক্ষিত হিসাবসমূহ' : 'Saved Calculations'}</span>
              </h3>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={saveTitle}
                  onChange={(e) => setSaveTitle(e.target.value)}
                  placeholder={isBn ? 'হিসাবের নাম (যেমন: ওয়াচ লট)' : 'Calculation name'}
                  className="flex-1 min-h-[42px] px-3 py-1.5 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/35"
                />
                <button
                  type="button"
                  disabled={!calc.hasCalculation}
                  onClick={handleSaveCalculation}
                  data-testid="save-calculation-btn"
                  className="min-h-[42px] px-3.5 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0B5D57] disabled:opacity-45 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  <span>
                    {saveSuccessFlash
                      ? isBn
                        ? 'সংরক্ষিত!'
                        : 'Saved!'
                      : isBn
                      ? 'হিসাব সংরক্ষণ'
                      : 'Save'}
                  </span>
                </button>
              </div>

              {savedCalculations.length > 0 ? (
                <ul className="divide-y divide-[#F4EFE4] dark:divide-[#26221C] max-h-56 overflow-y-auto">
                  {savedCalculations.map((item) => {
                    const formattedDate = (() => {
                      const d = new Date(item.createdAt);
                      if (Number.isNaN(d.getTime())) return '—';
                      return d.toLocaleDateString(isBn ? 'bn-BD' : 'en-GB', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      });
                    })();
                    return (
                      <li
                        key={item.id}
                        className="py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => handleLoadSavedCalculation(item)}
                          className="min-w-0 flex-1 text-left hover:text-[#0F766E] cursor-pointer"
                        >
                          <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                            {item.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {formattedDate} · {isBn ? 'মোট:' : 'Total:'} {fmtMoney(item.sellingPrice)}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSavedCalculation(item.id)}
                          aria-label={isBn ? 'সংরক্ষিত হিসাব মুছুন' : 'Delete saved calculation'}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isBn ? 'এখনো কোনো হিসাব সংরক্ষিত নেই।' : 'No saved calculations yet.'}
                </p>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Mobile Sticky Bottom Summary Bar (Main Tab — tap to scroll to full results) */}
      {!isEmbedded && activeCalcTab === 'main' && (
        <div
          data-testid="main-mobile-summary-bar"
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 bg-gradient-to-t from-[#FFF9EC] via-[#FFF9EC]/95 to-transparent dark:from-[#14120F] dark:via-[#14120F]/95 pointer-events-none"
        >
          <button
            type="button"
            onClick={scrollToMainResults}
            className="pointer-events-auto w-full min-h-[58px] px-4 py-2.5 rounded-2xl bg-[#0B4F4A] text-white border border-[#0F766E] shadow-lg flex items-center justify-between gap-3 cursor-pointer active:scale-[0.99] transition-transform"
          >
            <div className="text-left min-w-0">
              <span className="block text-[11px] font-medium text-teal-100/85">
                {isBn ? 'প্রস্তাবিত দাম' : 'Proposed Price'}
              </span>
              <span className="text-lg font-extrabold tabular-nums text-[#F2A007] leading-tight">
                {calc.hasCalculation ? fmtMoney(calc.recommendedRounded) : zeroMoney}
              </span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="text-right">
                <span className="block text-[11px] font-medium text-teal-100/85">
                  {isBn ? 'প্রতি ইউনিট লাভ' : 'Profit / Unit'}
                </span>
                <span
                  className={`text-sm font-extrabold tabular-nums leading-tight ${
                    !calc.hasCalculation
                      ? 'text-teal-100/70'
                      : calc.actualNetProfit <= 0
                      ? 'text-[#FCA5A5]'
                      : 'text-[#86EFAC]'
                  }`}
                >
                  {calc.hasCalculation ? fmtSigned(calc.actualNetProfit) : zeroMoney}
                </span>
              </div>
              <span className="w-8 h-8 rounded-full bg-white/12 flex items-center justify-center shrink-0">
                <ChevronDown className="w-4 h-4 text-teal-100" />
              </span>
            </div>
          </button>
        </div>
      )}
      </div>

      {/* TAB 2: লট হিসাব (standalone only; stays mounted so switching tabs preserves values) */}
      {!isEmbedded && (
        <div className={activeCalcTab === 'lot' ? 'space-y-4' : 'hidden'}>
          <LotCostCalculator
            products={products}
            isBn={isBn}
            isActiveTab={activeCalcTab === 'lot'}
            onSendPerUnitCostToMain={handleReceivePerUnitCostFromLot}
          />
        </div>
      )}
    </div>
  );
};

/* --- Sub-Components --- */

const CalculatorInput: React.FC<{
  id: string;
  label: string;
  value: string;
  prefix?: string;
  suffix?: string;
  isSample?: boolean;
  readOnly?: boolean;
  readOnlyNote?: string;
  error?: string | null;
  onChange: (val: string) => void;
}> = ({
  id,
  label,
  value,
  prefix,
  suffix,
  isSample,
  readOnly,
  readOnlyNote,
  error,
  onChange,
}) => (
  <div className="min-w-0">
    <label
      htmlFor={id}
      className="flex items-center justify-between gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
    >
      <span className="truncate">{label}</span>
      {readOnly && (
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
          <Lock className="w-3 h-3" />
          রিড-অনলি
        </span>
      )}
    </label>
    <div className="relative">
      {prefix && (
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
          {prefix}
        </span>
      )}
      <input
        id={id}
        type="text"
        inputMode="decimal"
        readOnly={readOnly}
        aria-readonly={readOnly}
        value={value}
        onChange={(e) => {
          if (readOnly) return;
          onChange(e.target.value);
        }}
        placeholder="০"
        aria-invalid={Boolean(error)}
        className={`w-full min-h-[48px] ${prefix ? 'pl-7' : 'pl-3'} ${
          suffix ? 'pr-7' : 'pr-3'
        } py-2 rounded-xl border text-base font-semibold tabular-nums focus:outline-none focus:ring-2 transition-colors ${
          readOnly
            ? 'border-[#DFD7C5] dark:border-[#342F28] bg-[#F5F1E8] dark:bg-[#24201A] text-slate-600 dark:text-slate-300 cursor-not-allowed focus:ring-0'
            : error
            ? 'border-[#BE123C] bg-[#FDF2F2] dark:bg-[#2F1618] text-[#991B1B] dark:text-[#FCA5A5] focus:ring-[#BE123C]/30'
            : 'border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] focus:ring-[#0F766E]/35 focus:border-[#0F766E]'
        } ${
          readOnly || error
            ? ''
            : isSample
            ? 'text-slate-600 dark:text-slate-300'
            : 'text-slate-900 dark:text-slate-100'
        }`}
      />
      {suffix && (
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
          {suffix}
        </span>
      )}
    </div>
    {readOnly && readOnlyNote && (
      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{readOnlyNote}</p>
    )}
    {!readOnly && error && (
      <p role="alert" className="mt-1 text-[11px] font-medium text-[#BE123C] dark:text-[#FCA5A5]">
        {error}
      </p>
    )}
  </div>
);

const LegendItem: React.FC<{
  colorClass: string;
  label: string;
  amount: string;
  pct: number | null;
  isBn: boolean;
}> = ({ colorClass, label, amount, pct, isBn }) => (
  <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#FFF9EC] dark:bg-[#23201A] border border-[#EFE9DC] dark:border-[#302B24] min-w-0">
    <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 min-w-0">
      <span className={`w-2.5 h-2.5 rounded-xs shrink-0 ${colorClass}`} />
      <span className="truncate">{label}</span>
    </span>
    <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
      {amount}{' '}
      <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
        ({pct !== null && Number.isFinite(pct) ? `${toBanglaDigits(pct.toFixed(1), isBn)}%` : '—'})
      </span>
    </span>
  </div>
);

const LedgerRow: React.FC<{
  label: string;
  value: string;
  bold?: boolean;
  highlight?: 'teal';
}> = ({ label, value, bold, highlight }) => (
  <div className="flex items-center justify-between gap-2">
    <span
      className={
        bold
          ? 'font-bold text-slate-900 dark:text-slate-100'
          : 'text-slate-600 dark:text-slate-400'
      }
    >
      {label}
    </span>
    <span
      className={`tabular-nums shrink-0 ${
        highlight === 'teal'
          ? 'font-extrabold text-[#0F766E] dark:text-[#5EEAD4]'
          : bold
          ? 'font-bold text-slate-900 dark:text-slate-100'
          : 'font-semibold text-slate-800 dark:text-slate-200'
      }`}
    >
      {value}
    </span>
  </div>
);
