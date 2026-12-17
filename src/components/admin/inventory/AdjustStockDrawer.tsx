import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  ShieldCheck,
  PackagePlus,
  ShoppingBag,
  AlertOctagon,
  PackageX,
  RotateCcw,
  ClipboardCheck,
  Layers,
  Plus,
  SkipForward,
  Check,
  Building2,
} from 'lucide-react';
import { Order, Product, ProductVariant, StockMovementType } from '../../../types';
import {
  UnifiedSupplierOption,
  extractProductVariantOptions,
  formatInvNumber,
  formatStockChangeSummary,
  getEffectivePhysicalStock,
  getNormalizedOrderItems,
  isUnverifiedStock,
  matchProductForOrderItem,
} from '../../../utils/inventoryEngine';

export interface StockAdjustmentPayload {
  productId: string;
  movementType: StockMovementType;
  previousStock: number;
  newStock: number;
  changeAmount: number;
  reason: string;
  markVerified?: boolean;
  variants?: ProductVariant[];
  variantChanges?: Array<{
    variantId: string;
    variantName: string;
    previousStock: number;
    newStock: number;
    changeAmount: number;
  }>;
  supplierId?: string;
  supplierName?: string;
  orderId?: string;
  damagedDelta?: number;
  lostDelta?: number;
  routeReturnedOrderToDamage?: {
    orderId: string;
    qty: number;
  };
}

interface AdjustStockDrawerProps {
  open: boolean;
  product: Product | null;
  reservedQty: number;
  initialMode: StockMovementType;
  bulkVerifyQueue?: Product[];
  bulkVerifyIndex?: number;
  suppliers: UnifiedSupplierOption[];
  returnedOrders: Order[];
  isBn: boolean;
  onClose: () => void;
  onSkipBulkItem?: () => void;
  onSubmit: (payload: StockAdjustmentPayload) => Promise<void> | void;
}

const MOVEMENT_TYPES: Array<{
  type: StockMovementType;
  bn: string;
  en: string;
  direction: 'in' | 'out' | 'exact';
  icon: React.FC<{ className?: string }>;
}> = [
  { type: 'stock_in', bn: 'মাল ঢুকেছে', en: 'Stock In', direction: 'in', icon: PackagePlus },
  { type: 'sale_delivery', bn: 'বিক্রি/ডেলিভারি', en: 'Sale / Out', direction: 'out', icon: ShoppingBag },
  { type: 'damage', bn: 'ড্যামেজ', en: 'Damage', direction: 'out', icon: AlertOctagon },
  { type: 'lost', bn: 'লস্ট', en: 'Lost', direction: 'out', icon: PackageX },
  { type: 'return_to_stock', bn: 'রিটার্ন থেকে ফেরত', en: 'Return to Stock', direction: 'in', icon: RotateCcw },
  { type: 'verification_correction', bn: 'যাচাই সংশোধন', en: 'Verify / Count', direction: 'exact', icon: ClipboardCheck },
];

function getDefaultReason(type: StockMovementType, isBn: boolean): string {
  if (isBn) {
    switch (type) {
      case 'stock_in':
        return 'নতুন স্টক ক্রয় / সরবরাহ গ্রহণ';
      case 'sale_delivery':
        return 'বিক্রি / ডেলিভারি স্টক কর্তন';
      case 'damage':
        return 'ক্ষতিগ্রস্ত / ড্যামেজ পণ্য বাদ';
      case 'lost':
        return 'হারানো / ঘাটতি স্টক সমন্বয়';
      case 'return_to_stock':
        return 'রিটার্ন অর্ডার থেকে বিক্রিযোগ্য স্টকে ফেরত';
      case 'verification_correction':
        return 'বাস্তব গণনা ও স্টক যাচাই নিশ্চিতকরণ';
      default:
        return 'স্টক সমন্বয়';
    }
  }
  switch (type) {
    case 'stock_in':
      return 'New stock purchase / arrival';
    case 'sale_delivery':
      return 'Sale / delivery stock deduction';
    case 'damage':
      return 'Damaged / defective write-off';
    case 'lost':
      return 'Lost / missing stock write-off';
    case 'return_to_stock':
      return 'Returned order restocked to sellable inventory';
    case 'verification_correction':
      return 'Physical count & stock verification confirmed';
    default:
      return 'Manual stock adjustment';
  }
}

export const AdjustStockDrawer: React.FC<AdjustStockDrawerProps> = ({
  open,
  product,
  reservedQty,
  initialMode,
  bulkVerifyQueue = [],
  bulkVerifyIndex = 0,
  suppliers,
  returnedOrders,
  isBn,
  onClose,
  onSkipBulkItem,
  onSubmit,
}) => {
  const qtyInputRef = useRef<HTMLInputElement | null>(null);

  const [movementType, setMovementType] = useState<StockMovementType>(initialMode);
  const [deltaQty, setDeltaQty] = useState<string>('1');
  const [exactQty, setExactQty] = useState<string>('0');
  const [reason, setReason] = useState<string>('');
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [useVariantMode, setUseVariantMode] = useState<boolean>(false);
  const [variantDrafts, setVariantDrafts] = useState<ProductVariant[]>([]);
  const [newVariantName, setNewVariantName] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const isBulkMode = bulkVerifyQueue.length > 0;
  const isVerifyMode = movementType === 'verification_correction';
  const productUnverified = product ? isUnverifiedStock(product) : false;

  // Matching returned orders for this product (for N3 Damage / Return-to-Stock routing)
  const productReturnedOrders = useMemo(() => {
    if (!product) return [];
    return returnedOrders
      .map((order) => {
        const items = getNormalizedOrderItems(order);
        let matchedQty = 0;
        items.forEach((it) => {
          const m = matchProductForOrderItem([product], it);
          if (m) matchedQty += it.quantity;
        });
        return { order, qty: matchedQty };
      })
      .filter((x) => x.qty > 0);
  }, [product, returnedOrders]);

  const variantOptionLabels = useMemo(
    () => (product ? extractProductVariantOptions(product) : []),
    [product]
  );

  // Hydrate form when opened or product changes
  useEffect(() => {
    if (!open || !product) return;
    const currentPhys = getEffectivePhysicalStock(product);
    const startType = isBulkMode ? 'verification_correction' : initialMode;

    setMovementType(startType);
    setDeltaQty('1');
    setExactQty(String(currentPhys));
    setReason(getDefaultReason(startType, isBn));
    setSelectedSupplierId(product.lastSupplierId || product.supplierId || '');
    setSelectedOrderId('');
    setNewVariantName('');
    setErrorMsg('');
    setSubmitting(false);

    if (Array.isArray(product.variants) && product.variants.length > 0) {
      setUseVariantMode(true);
      setVariantDrafts(product.variants.map((v) => ({ ...v })));
    } else {
      setUseVariantMode(false);
      setVariantDrafts([]);
    }

    const focusTimer = window.setTimeout(() => {
      qtyInputRef.current?.focus();
      qtyInputRef.current?.select();
    }, 90);
    return () => window.clearTimeout(focusTimer);
  }, [open, product?.id, initialMode, isBulkMode, isBn]);

  // Escape closes panel
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !product) return null;

  const currentPhysical = getEffectivePhysicalStock(product);
  const activeTypeConfig =
    MOVEMENT_TYPES.find((m) => m.type === movementType) || MOVEMENT_TYPES[0];

  const handleMovementTypeChange = (nextType: StockMovementType) => {
    setMovementType(nextType);
    setReason(getDefaultReason(nextType, isBn));
    setErrorMsg('');
    if (nextType === 'verification_correction') {
      setExactQty(String(currentPhysical));
    } else {
      setDeltaQty('1');
    }
    if (nextType !== 'damage' && nextType !== 'return_to_stock') {
      setSelectedOrderId('');
    }
  };

  const handleEnableVariantSplit = () => {
    if (variantDrafts.length > 0) {
      setUseVariantMode(true);
      return;
    }
    const labels =
      variantOptionLabels.length > 0
        ? variantOptionLabels
        : [isBn ? 'স্ট্যান্ডার্ড' : 'Standard'];
    const baseSku = product.sku || product.id;
    // Place current physical stock on the first variant only if verified; user adjusts before saving
    const initialList: ProductVariant[] = labels.map((label, idx) => ({
      id: `var-${Date.now()}-${idx}`,
      name: label,
      sku: `${baseSku}-V${idx + 1}`,
      stock: null,
    }));
    setVariantDrafts(initialList);
    setUseVariantMode(true);
  };

  const handleAddCustomVariant = () => {
    const clean = newVariantName.trim();
    if (!clean) return;
    const baseSku = product.sku || product.id;
    setVariantDrafts((prev) => [
      ...prev,
      {
        id: `var-${Date.now()}-${prev.length + 1}`,
        name: clean,
        sku: `${baseSku}-V${prev.length + 1}`,
        stock: null,
      },
    ]);
    setNewVariantName('');
  };

  // Compute resulting stock preview
  let previewNewStock = currentPhysical;
  let previewDiff = 0;

  if (useVariantMode) {
    previewNewStock = variantDrafts.reduce(
      (sum, v) => sum + Math.max(0, Math.round(Number(v.stock) || 0)),
      0
    );
    previewDiff = previewNewStock - currentPhysical;
  } else if (activeTypeConfig.direction === 'exact') {
    const parsed = Math.max(0, Math.round(Number(exactQty)));
    previewNewStock = Number.isFinite(parsed) ? parsed : currentPhysical;
    previewDiff = previewNewStock - currentPhysical;
  } else if (activeTypeConfig.direction === 'in') {
    const q = Math.max(0, Math.round(Number(deltaQty)));
    previewDiff = Number.isFinite(q) ? q : 0;
    previewNewStock = currentPhysical + previewDiff;
  } else {
    const q = Math.max(0, Math.round(Number(deltaQty)));
    const safeQ = Number.isFinite(q) ? q : 0;
    previewNewStock = Math.max(0, currentPhysical - safeQ);
    previewDiff = previewNewStock - currentPhysical;
  }

  const previewAvailable = Math.max(0, previewNewStock - reservedQty);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanReason = reason.trim() || getDefaultReason(movementType, isBn);

    if (!useVariantMode) {
      if (activeTypeConfig.direction === 'exact') {
        const parsed = Number(exactQty);
        if (exactQty.trim() === '' || !Number.isFinite(parsed) || parsed < 0) {
          setErrorMsg(isBn ? 'সঠিক সংখ্যা লিখুন (০ বা তার বেশি)' : 'Enter a valid quantity (0 or more)');
          return;
        }
        // In verification mode, confirming the same quantity IS allowed because it clears the verify flag!
        if (!productUnverified && !isVerifyMode && Math.round(parsed) === currentPhysical) {
          setErrorMsg(isBn ? 'নতুন পরিমাণ বর্তমান স্টকের সমান' : 'New stock matches current stock');
          return;
        }
      } else {
        const parsed = Number(deltaQty);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          setErrorMsg(isBn ? '০-এর চেয়ে বড় পরিমাণ লিখুন' : 'Enter a quantity greater than 0');
          return;
        }
      }
    } else {
      if (variantDrafts.length === 0) {
        setErrorMsg(isBn ? 'অন্তত একটি ভ্যারিয়েন্ট যোগ করুন' : 'Add at least one variant');
        return;
      }
    }

    const chosenSupplier = suppliers.find((s) => s.id === selectedSupplierId);

    // Check if routing a returned order directly to Damage (N3)
    const selectedReturnedMatch = productReturnedOrders.find((r) => r.order.id === selectedOrderId);
    let routeReturnedOrderToDamage: StockAdjustmentPayload['routeReturnedOrderToDamage'];
    if (
      movementType === 'damage' &&
      selectedReturnedMatch &&
      selectedReturnedMatch.order.returnStockDisposition !== 'damaged'
    ) {
      routeReturnedOrderToDamage = {
        orderId: selectedReturnedMatch.order.id,
        qty: Math.max(1, Math.round(Number(deltaQty) || selectedReturnedMatch.qty)),
      };
    }

    // Block 0-change (or non-reducing) damage entries with a clear 1-line explanation
    if (movementType === 'damage' && !routeReturnedOrderToDamage && previewDiff >= 0) {
      setErrorMsg(
        isBn
          ? 'ড্যামেজ এন্ট্রিতে স্টক কমপক্ষে ১টি কমতে হবে — ০ পরিবর্তনে ড্যামেজ সেভ করা যাবে না।'
          : 'Damage entries must reduce stock by at least 1 unit — 0-change damage cannot be saved.'
      );
      return;
    }

    // Compute per-variant changes if variant mode active
    let variantChanges: StockAdjustmentPayload['variantChanges'];
    let cleanVariants: ProductVariant[] | undefined;

    if (useVariantMode) {
      const nowVerifiedIso = new Date().toISOString();
      cleanVariants = variantDrafts.map((v) => ({
        ...v,
        stock:
          typeof v.stock === 'number' && Number.isFinite(v.stock)
            ? Math.max(0, Math.round(v.stock))
            : null,
        ...(isVerifyMode ? { stockVerified: true, stockVerifiedAt: nowVerifiedIso } : {}),
      }));
      const prevMap = new Map<string, number>();
      (product.variants || []).forEach((v) =>
        prevMap.set(v.id, typeof v.stock === 'number' && Number.isFinite(v.stock) ? v.stock : 0)
      );

      variantChanges = cleanVariants
        .filter((v) => typeof v.stock === 'number' && Number.isFinite(v.stock))
        .map((v) => {
          const prev = prevMap.has(v.id) ? prevMap.get(v.id)! : 0;
          const nextNum = v.stock as number;
          return {
            variantId: v.id,
            variantName: v.name,
            previousStock: prev,
            newStock: nextNum,
            changeAmount: nextNum - prev,
          };
        })
        .filter((vc) => vc.changeAmount !== 0 || isVerifyMode);
    }

    const damagedDelta =
      movementType === 'damage'
        ? routeReturnedOrderToDamage
          ? routeReturnedOrderToDamage.qty
          : Math.abs(previewDiff)
        : undefined;

    setSubmitting(true);
    try {
      await onSubmit({
        productId: product.id,
        movementType,
        previousStock: currentPhysical,
        newStock: previewNewStock,
        changeAmount: previewDiff,
        reason: cleanReason,
        markVerified: isVerifyMode,
        variants: cleanVariants,
        variantChanges,
        supplierId: movementType === 'stock_in' ? chosenSupplier?.id : undefined,
        supplierName: movementType === 'stock_in' ? chosenSupplier?.name : undefined,
        orderId: selectedOrderId || undefined,
        damagedDelta,
        routeReturnedOrderToDamage,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isVerifyMode ? (isBn ? 'স্টক যাচাই' : 'Verify Stock') : isBn ? 'স্টক সমন্বয়' : 'Adjust Stock'}
        className="flex h-full w-full sm:max-w-[500px] flex-col bg-white dark:bg-slate-900 shadow-2xl border-l border-[#E5DEC9] dark:border-slate-800"
      >
        {/* Top Header */}
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5 border-b ${
            isVerifyMode
              ? 'border-[#F2A007]/35 bg-[#FFF9EC] dark:bg-amber-950/20'
              : 'border-slate-200 dark:border-slate-800 bg-[#FFF9EC]/60 dark:bg-slate-900'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                isVerifyMode
                  ? 'bg-[#F2A007] text-slate-950'
                  : 'bg-[#0F766E] text-white'
              }`}
            >
              {isVerifyMode ? (
                <ShieldCheck className="h-5 w-5" />
              ) : (
                <ClipboardCheck className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {isBulkMode
                    ? isBn
                      ? `একাধিক স্টক যাচাই (${formatInvNumber(bulkVerifyIndex + 1, true)}/${formatInvNumber(bulkVerifyQueue.length, true)})`
                      : `Bulk Verify (${bulkVerifyIndex + 1}/${bulkVerifyQueue.length})`
                    : isVerifyMode
                    ? isBn
                      ? 'স্টক যাচাই'
                      : 'Verify Stock'
                    : isBn
                    ? 'স্টক অ্যাডজাস্ট'
                    : 'Adjust Stock'}
                </h2>
              </div>
              <p className="text-xs font-mono text-slate-600 dark:text-slate-400 truncate">
                #{product.sku} · {product.name}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Bulk Verify Progress Bar (N9) */}
        {isBulkMode && (
          <div className="h-1.5 w-full bg-amber-100 dark:bg-slate-800">
            <div
              className="h-full bg-[#F2A007] transition-all duration-200"
              style={{
                width: `${Math.round(((bulkVerifyIndex + 1) / bulkVerifyQueue.length) * 100)}%`,
              }}
            />
          </div>
        )}

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-5">
            {/* Current Stock Snapshot */}
            <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-[#FFF9EC]/70 dark:bg-slate-800/50 p-3 text-center">
              <div>
                <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {isBn ? 'বর্তমান ফিজিক্যাল' : 'Current Physical'}
                </span>
                <span className="mt-0.5 block text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {formatInvNumber(currentPhysical, isBn)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {isBn ? 'রিজার্ভড' : 'Reserved'}
                </span>
                <span className="mt-0.5 block text-base font-bold font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {formatInvNumber(reservedQty, isBn)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {isBn ? 'আপডেটের পর বিক্রিযোগ্য' : 'Available After'}
                </span>
                <span className="mt-0.5 block text-base font-bold font-mono tabular-nums text-[#0F766E] dark:text-teal-400">
                  {formatInvNumber(previewAvailable, isBn)}
                </span>
              </div>
            </div>

            {/* Entry Type Selector (N2) — hidden in forced Bulk Verify queue */}
            {!isBulkMode && (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">
                  {isBn ? 'পরিবর্তনের ধরন' : 'Movement Type'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {MOVEMENT_TYPES.map((item) => {
                    const Icon = item.icon;
                    const active = movementType === item.type;
                    const isMarigoldItem = item.type === 'verification_correction';
                    return (
                      <button
                        key={item.type}
                        type="button"
                        onClick={() => handleMovementTypeChange(item.type)}
                        className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? isMarigoldItem
                              ? 'border-[#F2A007] bg-[#FEF7E6] text-amber-950 dark:bg-amber-950/50 dark:text-amber-200'
                              : 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E] dark:bg-teal-950/50 dark:text-teal-300'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{isBn ? item.bn : item.en}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Variant Stock Toggle (N1) */}
            {(variantOptionLabels.length > 0 || (product.variants && product.variants.length > 0)) && (
              <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <Layers className="h-4 w-4 text-[#0F766E]" />
                  <span>{isBn ? 'ভ্যারিয়েন্ট অনুযায়ী স্টক' : 'Per-Variant Stock'}</span>
                </div>
                {Array.isArray(product.variants) && product.variants.length > 0 ? (
                  <span className="rounded-md bg-[#0F766E] px-2.5 py-1 text-xs font-bold text-white">
                    {isBn ? 'চালু আছে' : 'Enabled'}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (useVariantMode) {
                        setUseVariantMode(false);
                      } else {
                        handleEnableVariantSplit();
                      }
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
                      useVariantMode
                        ? 'bg-[#0F766E] text-white'
                        : 'border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {useVariantMode
                      ? isBn
                        ? 'চালু আছে'
                        : 'Enabled'
                      : isBn
                      ? 'ভ্যারিয়েন্ট ভাগ করুন'
                      : 'Split Variants'}
                  </button>
                )}
              </div>
            )}

            {/* Quantity Input OR Variant Breakdown Inputs */}
            {useVariantMode ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    {isBn ? 'ভ্যারিয়েন্ট স্টক তালিকা' : 'Variant Stock Quantities'}
                  </span>
                  <span className="font-mono tabular-nums font-bold text-[#0F766E] dark:text-teal-400">
                    {isBn
                      ? `মোট: ${formatInvNumber(previewNewStock, true)}`
                      : `Total: ${previewNewStock}`}
                  </span>
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {variantDrafts.map((variant, idx) => (
                    <div
                      key={variant.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {variant.name}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {variant.sku}
                        </div>
                      </div>
                      <input
                        type="number"
                        min={0}
                        placeholder="—"
                        value={
                          typeof variant.stock === 'number' && Number.isFinite(variant.stock)
                            ? variant.stock
                            : ''
                        }
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const val =
                            raw === '' ? null : Math.max(0, Math.round(Number(raw) || 0));
                          setVariantDrafts((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, stock: val } : item))
                          );
                        }}
                        className="w-24 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-right font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-hidden"
                      />
                    </div>
                  ))}
                </div>

                {/* Add variant row */}
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newVariantName}
                    onChange={(e) => setNewVariantName(e.target.value)}
                    placeholder={isBn ? 'নতুন ভ্যারিয়েন্ট (যেমন: কালো / L)' : 'New variant (e.g. Black / L)'}
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomVariant}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#0F766E] px-3 py-2 text-xs font-bold text-[#0F766E] hover:bg-[#0F766E]/10 cursor-pointer shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{isBn ? 'যোগ' : 'Add'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  {activeTypeConfig.direction === 'exact'
                    ? isBn
                      ? 'গণনাকৃত প্রকৃত স্টক সংখ্যা'
                      : 'Counted Physical Quantity'
                    : activeTypeConfig.direction === 'in'
                    ? isBn
                      ? 'কত ইউনিট যোগ হবে'
                      : 'Units to Add'
                    : isBn
                    ? 'কত ইউনিট কমবে'
                    : 'Units to Deduct'}
                </label>

                <div className="space-y-2">
                  <input
                    ref={qtyInputRef}
                    type="number"
                    min={activeTypeConfig.direction === 'exact' ? 0 : 1}
                    value={activeTypeConfig.direction === 'exact' ? exactQty : deltaQty}
                    onChange={(e) => {
                      if (activeTypeConfig.direction === 'exact') {
                        setExactQty(e.target.value);
                      } else {
                        setDeltaQty(e.target.value);
                      }
                      setErrorMsg('');
                    }}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 font-mono tabular-nums text-base font-bold text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                  />
                  <div
                    className={`rounded-lg border px-3 py-2 text-xs font-mono tabular-nums font-bold flex flex-wrap items-center justify-between gap-1.5 ${
                      previewDiff > 0
                        ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                        : previewDiff < 0
                        ? 'border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span>{formatStockChangeSummary(currentPhysical, previewNewStock, isBn)}</span>
                  </div>
                  {activeTypeConfig.direction === 'exact' && (
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {isBn
                        ? 'আপনি যে সংখ্যাটি লিখবেন সেটিই চূড়ান্ত স্টক হিসেবে সেভ হবে (যেকোনো সংখ্যা: ৯৯৯, ২০০০, ২০০০০)।'
                        : 'The number you enter will be saved as the exact final stock (any number: 999, 2000, 20000).'}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Supplier / Dealer Link (N4) — shown for Stock In */}
            {movementType === 'stock_in' && (
              <div>
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  <Building2 className="h-3.5 w-3.5 text-[#0F766E]" />
                  <span>{isBn ? 'সরবরাহকারী / ডিলার (ঐচ্ছিক)' : 'Supplier / Dealer (Optional)'}</span>
                </label>
                <select
                  value={selectedSupplierId}
                  onChange={(e) => setSelectedSupplierId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-[#0F766E] focus:outline-hidden"
                >
                  <option value="">
                    {isBn ? 'সরবরাহকারী নির্বাচন করুন...' : 'Select supplier / dealer...'}
                  </option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.source === 'dealer' ? (isBn ? 'ডিলার' : 'Dealer') : isBn ? 'সরবরাহকারী' : 'Supplier'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Returned Order Routing (N3) — Damage or Return-to-Stock */}
            {(movementType === 'damage' || movementType === 'return_to_stock') &&
              productReturnedOrders.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    {isBn
                      ? 'রিটার্ন অর্ডার লিংক (ঐচ্ছিক)'
                      : 'Link Returned Order (Optional)'}
                  </label>
                  <select
                    value={selectedOrderId}
                    onChange={(e) => {
                      const oid = e.target.value;
                      setSelectedOrderId(oid);
                      const matched = productReturnedOrders.find((r) => r.order.id === oid);
                      if (matched) {
                        setDeltaQty(String(matched.qty));
                        setReason(
                          movementType === 'damage'
                            ? isBn
                              ? `রিটার্ন ড্যামেজড: #${oid} (${matched.qty}টি পণ্য ক্ষতিগ্রস্ত)`
                              : `Returned item damaged: #${oid} (${matched.qty} units)`
                            : isBn
                            ? `রিটার্ন থেকে স্টকে ফেরত: #${oid} (+${matched.qty}টি)`
                            : `Return to stock from #${oid} (+${matched.qty})`
                        );
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-[#0F766E] focus:outline-hidden"
                  >
                    <option value="">
                      {isBn ? 'অর্ডার নির্বাচন করুন (না চাইলে খালি রাখুন)' : 'Select returned order (optional)'}
                    </option>
                    {productReturnedOrders.map(({ order, qty }) => (
                      <option key={order.id} value={order.id}>
                        #{order.id} · {order.customerName} ({formatInvNumber(qty, isBn)} {isBn ? 'ইউনিট' : 'u'} ·{' '}
                        {order.returnStockDisposition === 'damaged'
                          ? isBn
                            ? 'ড্যামেজ হিসেবে নথিভুক্ত'
                            : 'Logged Damaged'
                          : order.returnStockDisposition === 'restocked'
                          ? isBn
                            ? 'স্টকে ফেরত দেওয়া'
                            : 'Restocked'
                          : isBn
                          ? 'রিটার্নড'
                          : 'Returned'}
                        )
                      </option>
                    ))}
                  </select>
                </div>
              )}

            {/* Reason / Note */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                {isBn ? 'কারণ / নোট' : 'Reason / Note'}
              </label>
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={isBn ? 'স্টক পরিবর্তনের কারণ লিখুন...' : 'Enter adjustment reason...'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden resize-none"
              />
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {errorMsg}
              </div>
            )}
          </div>

          {/* Sticky Drawer Footer */}
          <div className="flex items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 px-4 py-3.5 sm:px-5 safe-pb">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              {isBulkMode && onSkipBulkItem && (
                <button
                  type="button"
                  onClick={onSkipBulkItem}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  <span>{isBn ? 'এড়িয়ে যান' : 'Skip'}</span>
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-60 ${
                isVerifyMode
                  ? 'bg-[#F2A007] hover:bg-[#D98E04] text-slate-950'
                  : 'bg-[#0F766E] hover:bg-[#0B5D57] text-white'
              }`}
            >
              <Check className="h-4 w-4" />
              <span>
                {submitting
                  ? isBn
                    ? 'সংরক্ষণ হচ্ছে...'
                    : 'Saving...'
                  : isBulkMode
                  ? bulkVerifyIndex + 1 < bulkVerifyQueue.length
                    ? isBn
                      ? 'নিশ্চিত ও পরেরটি'
                      : 'Confirm & Next'
                    : isBn
                    ? 'যাচাই সম্পন্ন করুন'
                    : 'Finish Verify'
                  : isVerifyMode
                  ? isBn
                    ? 'স্টক যাচাই নিশ্চিত করুন'
                    : 'Confirm Verified Stock'
                  : isBn
                  ? 'স্টক সংরক্ষণ করুন'
                  : 'Save Stock Change'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
