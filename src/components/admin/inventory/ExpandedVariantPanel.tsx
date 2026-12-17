import React, { useMemo } from 'react';
import { Layers, SlidersHorizontal } from 'lucide-react';
import type { Product, ProductVariant } from '../../../types';
import {
  formatInvNumber,
  groupInventoryVariantsByColor,
} from '../../../utils/inventoryEngine';

interface ExpandedVariantPanelProps {
  product: Product;
  variants: ProductVariant[];
  lowStockThreshold: number;
  isBn: boolean;
  onAdjustProduct?: () => void;
  compact?: boolean;
}

/**
 * Colour-grouped expanded variant breakdown for Inventory rows (desktop + mobile).
 * Groups sizes cleanly under each colour swatch with clear per-variant stock chips.
 */
export const ExpandedVariantPanel: React.FC<ExpandedVariantPanelProps> = ({
  product,
  variants,
  lowStockThreshold,
  isBn,
  onAdjustProduct,
  compact = false,
}) => {
  const colorGroups = useMemo(
    () => groupInventoryVariantsByColor(product, variants, isBn),
    [product, variants, isBn]
  );

  if (colorGroups.length === 0) return null;

  return (
    <div
      className={`rounded-xl border border-[#E5DEC9] dark:border-slate-700/80 bg-[#FFF9EC]/90 dark:bg-slate-900/80 transition-all duration-200 ${
        compact ? 'p-2.5 space-y-2' : 'p-3.5 space-y-2.5'
      }`}
    >
      {/* Subtle panel header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E5DEC9]/70 dark:border-slate-800">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
          <Layers className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
          <span>
            {isBn
              ? `ভ্যারিয়েন্ট স্টক (${formatInvNumber(colorGroups.length, true)}টি রঙ · ${formatInvNumber(variants.length, true)}টি অপশন)`
              : `Variant Stock (${colorGroups.length} colour${colorGroups.length > 1 ? 's' : ''} · ${variants.length} options)`}
          </span>
        </div>

        {onAdjustProduct && (
          <button
            type="button"
            onClick={onAdjustProduct}
            className="inline-flex items-center gap-1 rounded-lg border border-[#0F766E]/30 bg-white dark:bg-slate-800 hover:bg-[#0F766E] hover:text-white px-2.5 py-1 text-[11px] font-bold text-[#0F766E] dark:text-teal-300 transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span>{isBn ? 'ভ্যারিয়েন্ট স্টক এডিট' : 'Edit Variant Stock'}</span>
          </button>
        )}
      </div>

      {/* Colour-grouped rows */}
      <div className="space-y-2">
        {colorGroups.map((group) => (
          <div
            key={group.colorKey}
            className="rounded-lg border border-[#E5DEC9]/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            {/* Colour identity + subtotal */}
            <div className="flex items-center justify-between sm:justify-start gap-2 sm:min-w-[140px] sm:max-w-[190px] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                {group.hasColor && group.colorHex ? (
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-black/15 dark:border-white/20 shrink-0 shadow-xs"
                    style={{ backgroundColor: group.colorHex }}
                  />
                ) : (
                  <span className="h-2.5 w-2.5 rounded-full bg-[#0F766E]/30 shrink-0" />
                )}
                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {group.colorLabel}
                </span>
              </div>

              <span className="inline-flex items-center rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                {group.trackedTotal !== null
                  ? isBn
                    ? `মোট ${formatInvNumber(group.trackedTotal, true)}`
                    : `Sum ${group.trackedTotal}`
                  : '—'}
              </span>
            </div>

            {/* Size Chips */}
            <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
              {group.items.map((item) => {
                const isOut = item.isManualOut || item.isZeroTracked;
                const isLow =
                  !isOut &&
                  item.tracked &&
                  item.stock !== null &&
                  item.stock > 0 &&
                  item.stock <= lowStockThreshold;

                return (
                  <div
                    key={item.variant.id}
                    title={`${item.variant.name} (${item.variant.sku})`}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      isOut
                        ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300'
                        : isLow
                        ? 'border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-300'
                        : item.tracked
                        ? 'border-teal-200/80 dark:border-teal-900/60 bg-teal-50/50 dark:bg-teal-950/25 text-slate-800 dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className={item.isManualOut ? 'line-through opacity-75' : ''}>
                      {item.sizeLabel}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span
                      className={`font-mono tabular-nums font-extrabold ${
                        isOut
                          ? 'text-rose-700 dark:text-rose-400'
                          : isLow
                          ? 'text-amber-700 dark:text-amber-400'
                          : item.tracked
                          ? 'text-[#0F766E] dark:text-teal-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {item.tracked && item.stock !== null
                        ? formatInvNumber(item.stock, isBn)
                        : '—'}
                    </span>
                    {item.isManualOut && (
                      <span className="rounded bg-rose-100 dark:bg-rose-900/70 px-1 py-0.5 text-[9.5px] font-bold text-rose-700 dark:text-rose-200 leading-none">
                        {isBn ? 'স্টক আউট' : 'Out'}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
