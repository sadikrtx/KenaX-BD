import React, { useEffect, useRef, useState } from 'react';
import { X, ShieldCheck, Check, Layers } from 'lucide-react';
import type { Product, ProductVariant } from '../../../types';
import {
  formatInvNumber,
  formatStockChangeSummary,
  getEffectivePhysicalStock,
} from '../../../utils/inventoryEngine';
import type { StockAdjustmentPayload } from './AdjustStockDrawer';

interface QuickVerifyStockModalProps {
  open: boolean;
  product: Product | null;
  reservedQty: number;
  isBn: boolean;
  onClose: () => void;
  onConfirm: (payload: StockAdjustmentPayload) => Promise<void> | void;
}

/**
 * Compact, focused Stock Verification popup:
 * - Prefilled with the exact current stock count (never auto-changes 999 to 0/990).
 * - Owner can confirm as-is OR type any number (999, 2000, 20000, anything >= 0).
 * - Shows crystal-clear summary: "আগে ৯৯৯ → পরে ১০০০ · পরিবর্তন +১".
 * - Saves exact typed number and persists `stockVerified: true` per product & variant.
 */
export const QuickVerifyStockModal: React.FC<QuickVerifyStockModalProps> = ({
  open,
  product,
  reservedQty,
  isBn,
  onClose,
  onConfirm,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [exactQty, setExactQty] = useState<string>('0');
  const [variantDrafts, setVariantDrafts] = useState<ProductVariant[]>([]);
  const [reason, setReason] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const hasVariants = Boolean(product && Array.isArray(product.variants) && product.variants.length > 0);

  useEffect(() => {
    if (!open || !product) return;
    const currentPhys = getEffectivePhysicalStock(product);
    setExactQty(String(currentPhys));
    setVariantDrafts(
      Array.isArray(product.variants) ? product.variants.map((v) => ({ ...v })) : []
    );
    setReason(
      isBn
        ? 'বাস্তব গণনা ও স্টক যাচাই নিশ্চিতকরণ'
        : 'Physical count & stock verification confirmed'
    );
    setErrorMsg('');
    setSubmitting(false);

    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 80);
    return () => window.clearTimeout(timer);
  }, [open, product?.id, isBn]);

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
  const parsedFinalStock = hasVariants
    ? variantDrafts.reduce(
        (sum, v) =>
          sum +
          (typeof v.stock === 'number' && Number.isFinite(v.stock)
            ? Math.max(0, Math.round(v.stock))
            : 0),
        0
      )
    : exactQty.trim() === ''
    ? currentPhysical
    : Math.max(0, Math.round(Number(exactQty) || 0));

  const diff = parsedFinalStock - currentPhysical;
  const previewAvailable = Math.max(0, parsedFinalStock - reservedQty);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!hasVariants) {
      const parsed = Number(exactQty);
      if (exactQty.trim() === '' || !Number.isFinite(parsed) || parsed < 0) {
        setErrorMsg(
          isBn ? 'সঠিক সংখ্যা লিখুন (০ বা তার বেশি)' : 'Enter a valid quantity (0 or more)'
        );
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const cleanReason =
      reason.trim() ||
      (isBn
        ? 'বাস্তব গণনা ও স্টক যাচাই নিশ্চিতকরণ'
        : 'Physical count & stock verification confirmed');

    let cleanVariants: ProductVariant[] | undefined;
    let variantChanges: StockAdjustmentPayload['variantChanges'];

    if (hasVariants) {
      cleanVariants = variantDrafts.map((v) => ({
        ...v,
        stock:
          typeof v.stock === 'number' && Number.isFinite(v.stock)
            ? Math.max(0, Math.round(v.stock))
            : null,
        stockVerified: true,
        stockVerifiedAt: nowIso,
      }));
      const prevMap = new Map<string, number>();
      (product.variants || []).forEach((v) =>
        prevMap.set(v.id, typeof v.stock === 'number' && Number.isFinite(v.stock) ? v.stock : 0)
      );
      variantChanges = cleanVariants
        .filter((v) => typeof v.stock === 'number' && Number.isFinite(v.stock))
        .map((v) => {
          const prev = prevMap.get(v.id) ?? 0;
          const next = v.stock as number;
          return {
            variantId: v.id,
            variantName: v.name,
            previousStock: prev,
            newStock: next,
            changeAmount: next - prev,
          };
        });
    }

    setSubmitting(true);
    try {
      await onConfirm({
        productId: product.id,
        movementType: 'verification_correction',
        previousStock: currentPhysical,
        newStock: parsedFinalStock,
        changeAmount: diff,
        reason: cleanReason,
        markVerified: true,
        variants: cleanVariants,
        variantChanges,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isBn ? 'স্টক যাচাই নিশ্চিত করুন' : 'Verify Stock Count'}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DEC9] dark:border-slate-800 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
      >
        {/* Mobile sheet drag handle */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden bg-[#FFF9EC] dark:bg-amber-950/20">
          <div className="h-1 w-10 rounded-full bg-amber-300/80 dark:bg-amber-700/60" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5 border-b border-[#F2A007]/30 bg-[#FFF9EC] dark:bg-amber-950/20">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F2A007] text-slate-950 shadow-xs">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {isBn ? 'স্টক যাচাই করুন' : 'Verify Stock Count'}
              </h2>
              <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400 truncate">
                #{product.sku} · {product.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-amber-100/70 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-4">
            {/* Compact Snapshot */}
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-[#FFF9EC]/70 dark:bg-slate-800/50 p-2.5 text-center">
              <div>
                <span className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  {isBn ? 'বর্তমান স্টক' : 'Current'}
                </span>
                <span className="mt-0.5 block font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                  {formatInvNumber(currentPhysical, isBn)}
                </span>
              </div>
              <div>
                <span className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  {isBn ? 'রিজার্ভড' : 'Reserved'}
                </span>
                <span className="mt-0.5 block font-mono text-sm font-bold tabular-nums text-slate-700 dark:text-slate-300">
                  {formatInvNumber(reservedQty, isBn)}
                </span>
              </div>
              <div>
                <span className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  {isBn ? 'বিক্রিযোগ্য হবে' : 'Available'}
                </span>
                <span className="mt-0.5 block font-mono text-sm font-bold tabular-nums text-[#0F766E] dark:text-teal-400">
                  {formatInvNumber(previewAvailable, isBn)}
                </span>
              </div>
            </div>

            {hasVariants ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200">
                    <Layers className="h-3.5 w-3.5 text-[#0F766E]" />
                    <span>{isBn ? 'ভ্যারিয়েন্ট অনুযায়ী প্রকৃত সংখ্যা' : 'Count per Variant'}</span>
                  </span>
                  <span className="font-mono font-bold text-[#0F766E] dark:text-teal-400">
                    {isBn ? `মোট: ${formatInvNumber(parsedFinalStock, true)}` : `Total: ${parsedFinalStock}`}
                  </span>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {variantDrafts.map((variant, idx) => (
                    <div
                      key={variant.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {variant.name}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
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
                        className="w-24 h-9 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 text-right font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  {isBn ? 'প্রকৃত স্টক সংখ্যা (চূড়ান্ত)' : 'Actual Final Stock Count'}
                </label>
                <input
                  ref={inputRef}
                  type="number"
                  min={0}
                  value={exactQty}
                  onChange={(e) => {
                    setExactQty(e.target.value);
                    setErrorMsg('');
                  }}
                  className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 font-mono tabular-nums text-base font-bold text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                />
                <p className="mt-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {isBn
                    ? 'সংখ্যা না বদলে নিশ্চিত করলে বর্তমান সংখ্যাটিই যাচাইকৃত হিসেবে থাকবে। যেকোনো সংখ্যা (যেমন ৯৯৯, ২০০০, ২০০০০) লিখলে সেটিই চূড়ান্ত স্টক হবে।'
                    : 'Confirm without editing to keep the current count unchanged, or enter any exact final count (e.g. 999, 2000, 20000).'}
                </p>
              </div>
            )}

            {/* Clear Before -> After Summary */}
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-mono tabular-nums font-bold ${
                diff > 0
                  ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                  : diff < 0
                  ? 'border-rose-200 dark:border-rose-800/70 bg-rose-50/80 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300'
                  : 'border-amber-200/80 dark:border-amber-800/60 bg-[#FEF7E6] dark:bg-amber-950/20 text-amber-950 dark:text-amber-200'
              }`}
            >
              {formatStockChangeSummary(currentPhysical, parsedFinalStock, isBn)}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isBn ? 'নোট / কারণ' : 'Note / Reason'}
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
              />
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {errorMsg}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 px-4 py-3 sm:px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-10 inline-flex items-center gap-1.5 rounded-xl bg-[#F2A007] hover:bg-[#D98E04] active:scale-[0.98] px-4 text-xs font-bold text-slate-950 shadow-sm transition-all cursor-pointer disabled:opacity-60"
            >
              <Check className="h-4 w-4" />
              <span>
                {submitting
                  ? isBn
                    ? 'সংরক্ষণ হচ্ছে...'
                    : 'Saving...'
                  : isBn
                  ? 'স্টক যাচাই নিশ্চিত করুন'
                  : 'Confirm Verified Stock'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
