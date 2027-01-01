import React, { useMemo, useState } from 'react';
import { Check, ShoppingCart, X } from 'lucide-react';
import type { Product } from '../../types';
import {
  findMatchingProductVariant,
  isColorAxis,
  isVariantChoiceOutOfStock,
  resolveProductVariantSchema,
} from '../../utils/variantSystem';
import { normalizeProductImageUrl } from '../../lib/chatBotProductCards';

export interface ResolvedVariantAddPayload {
  variant?: string;
  customImage?: string;
  variantMeta?: {
    variantId?: string;
    variantAttributes?: Record<string, string>;
    selectedColor?: string;
    selectedSize?: string;
    price?: number;
  };
}

/**
 * If a product has variants, check whether there is exactly ONE valid in-stock
 * combination. If so, return it unambiguously so add-to-cart can succeed in one tap
 * without opening a picker or guessing a wrong variant.
 */
export function resolveSingleUnambiguousVariant(product: Product): ResolvedVariantAddPayload | null {
  const schema = resolveProductVariantSchema(product);
  const activeAxes = schema.axes.filter((ax) => Array.isArray(ax.values) && ax.values.length > 0);
  if (activeAxes.length === 0) return null;

  const isMultiWithSingleEach = activeAxes.every((ax) => ax.values.length === 1);
  if (!isMultiWithSingleEach) return null;

  const selections: Record<string, string> = {};
  let selectedColor: string | undefined;
  let selectedSize: string | undefined;
  let customImage: string | undefined;

  for (const ax of activeAxes) {
    const val = ax.values[0];
    const label = String(val?.label || '').trim();
    if (!label) return null;
    if (isVariantChoiceOutOfStock(product, ax.typeName, label, selections)) {
      return null;
    }
    selections[ax.typeName] = label;
    if (isColorAxis(ax)) {
      selectedColor = label;
      if (val.imageUrl) customImage = val.imageUrl;
    } else if (/size|সাইজ/i.test(ax.typeName)) {
      selectedSize = label;
    }
  }

  const matchResult = findMatchingProductVariant(product, selections);
  if (matchResult.isMatchedVariantUnavailable) return null;
  const matched = matchResult.matchedVariant;
  const labelText = activeAxes.map((ax) => selections[ax.typeName]).filter(Boolean).join(' / ');
  const resolvedImg =
    (matched as { imageUrl?: string; image?: string } | null)?.imageUrl ||
    (matched as { imageUrl?: string; image?: string } | null)?.image ||
    customImage ||
    (Array.isArray(product.images) ? product.images[0] : undefined);

  return {
    variant: labelText || undefined,
    customImage: resolvedImg,
    variantMeta: {
      ...(matched?.id ? { variantId: matched.id } : {}),
      variantAttributes: selections,
      ...(selectedColor ? { selectedColor } : {}),
      ...(selectedSize ? { selectedSize } : {}),
      ...(matchResult.effectivePrice > 0 ? { price: matchResult.effectivePrice } : {}),
    },
  };
}

interface ChatVariantPickerSheetProps {
  product: Product;
  cardImage?: string;
  onCancel: () => void;
  onConfirm: (payload: ResolvedVariantAddPayload) => void;
}

/**
 * Compact, zero-navigation inline variant selector inside the storefront chat widget.
 * Keeps the chat open and never redirects to the product page when a card's cart icon is tapped.
 */
export const ChatVariantPickerSheet: React.FC<ChatVariantPickerSheetProps> = ({
  product,
  cardImage,
  onCancel,
  onConfirm,
}) => {
  const schema = useMemo(() => resolveProductVariantSchema(product), [product]);
  const activeAxes = useMemo(
    () => schema.axes.filter((ax) => Array.isArray(ax.values) && ax.values.length > 0),
    [schema]
  );

  const [selections, setSelections] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const ax of activeAxes) {
      const firstInStock = ax.values.find(
        (v) => !isVariantChoiceOutOfStock(product, ax.typeName, v.label, init)
      );
      if (firstInStock?.label) {
        init[ax.typeName] = firstInStock.label;
      }
    }
    return init;
  });

  const allSelected = activeAxes.every((ax) => Boolean(selections[ax.typeName]));
  const matchResult = useMemo(
    () => (allSelected ? findMatchingProductVariant(product, selections) : null),
    [allSelected, product, selections]
  );
  const matchedVariant = matchResult?.matchedVariant ?? null;
  const selectedOutOfStock = Boolean(
    matchResult && matchResult.isMatchedVariantUnavailable && !product.isPreOrder
  );

  const previewImg = useMemo(() => {
    const matchedImg =
      (matchedVariant as { imageUrl?: string; image?: string } | null)?.imageUrl ||
      (matchedVariant as { imageUrl?: string; image?: string } | null)?.image;
    if (matchedImg) return normalizeProductImageUrl(matchedImg);
    for (const ax of activeAxes) {
      if (isColorAxis(ax)) {
        const picked = ax.values.find((v) => v.label === selections[ax.typeName]);
        if (picked?.imageUrl) return normalizeProductImageUrl(picked.imageUrl);
      }
    }
    return normalizeProductImageUrl(cardImage || product.images?.[0]);
  }, [activeAxes, cardImage, matchedVariant, product.images, selections]);

  const handleConfirm = () => {
    if (!allSelected || selectedOutOfStock) return;
    let selectedColor: string | undefined;
    let selectedSize: string | undefined;
    for (const ax of activeAxes) {
      const val = selections[ax.typeName];
      if (!val) continue;
      if (isColorAxis(ax)) selectedColor = val;
      else if (/size|সাইজ/i.test(ax.typeName)) selectedSize = val;
    }
    const labelText = activeAxes.map((ax) => selections[ax.typeName]).filter(Boolean).join(' / ');
    onConfirm({
      variant: labelText || undefined,
      customImage: previewImg || cardImage || product.images?.[0],
      variantMeta: {
        ...(matchedVariant?.id ? { variantId: matchedVariant.id } : {}),
        variantAttributes: selections,
        ...(selectedColor ? { selectedColor } : {}),
        ...(selectedSize ? { selectedSize } : {}),
        ...(matchResult && matchResult.effectivePrice > 0
          ? { price: matchResult.effectivePrice }
          : {}),
      },
    });
  };

  return (
    <div
      data-testid="chat-variant-picker-sheet"
      className="fixed md:absolute inset-0 z-[140] bg-slate-950/45 backdrop-blur-[1px] flex items-end justify-center p-2.5 sm:p-3 animate-in fade-in duration-150"
      onClick={(e) => {
        e.stopPropagation();
        onCancel();
      }}
    >
      <div
        className="w-full max-w-[400px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-3.5 space-y-3 text-slate-900 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-2.5">
          {previewImg ? (
            <img
              src={previewImg}
              alt={product.name}
              className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800"
            />
          ) : null}
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-[#EA580C] dark:text-orange-400">
              ভ্যারিয়েন্ট বেছে নিন
            </p>
            <p className="text-[13px] font-semibold leading-snug line-clamp-2 text-slate-900 dark:text-white">
              {product.banglaName || product.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="বন্ধ করুন"
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2.5 max-h-[42vh] overflow-y-auto pr-0.5">
          {activeAxes.map((ax) => {
            const colorMode = isColorAxis(ax);
            return (
              <div key={ax.typeName} className="space-y-1.5">
                <p className="text-[11.5px] font-semibold text-slate-600 dark:text-slate-300">
                  {ax.typeName}:{' '}
                  <span className="text-slate-900 dark:text-white">
                    {selections[ax.typeName] || 'নির্বাচন করুন'}
                  </span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ax.values.map((val) => {
                    const isSelected = selections[ax.typeName] === val.label;
                    const oos = isVariantChoiceOutOfStock(
                      product,
                      ax.typeName,
                      val.label,
                      selections
                    );
                    return (
                      <button
                        key={val.label}
                        type="button"
                        disabled={oos}
                        onClick={() =>
                          setSelections((prev) => ({
                            ...prev,
                            [ax.typeName]: val.label,
                          }))
                        }
                        className={`min-h-[36px] px-2.5 py-1 rounded-xl border text-[12px] font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                          oos
                            ? 'bg-slate-100 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-400 line-through cursor-not-allowed'
                            : isSelected
                              ? 'bg-orange-50 dark:bg-orange-950/50 border-[#EA580C] text-[#C2410C] dark:text-orange-300 ring-1 ring-[#EA580C]/25'
                              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-orange-300'
                        }`}
                      >
                        {colorMode && val.colorHex && (
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                            style={{ backgroundColor: val.colorHex }}
                            aria-hidden="true"
                          />
                        )}
                        <span>{val.label}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          disabled={!allSelected || selectedOutOfStock}
          data-testid="chat-variant-picker-confirm"
          onClick={handleConfirm}
          className="w-full min-h-[42px] rounded-xl bg-[#EA580C] hover:bg-[#C2410C] disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white text-[13.5px] font-semibold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer disabled:cursor-not-allowed"
        >
          <ShoppingCart className="w-4 h-4 shrink-0" />
          <span>{selectedOutOfStock ? 'স্টক শেষ' : 'কার্টে যোগ করুন'}</span>
        </button>
      </div>
    </div>
  );
};
