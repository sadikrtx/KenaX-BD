import React, { useEffect, useMemo, useState } from 'react';
import {
  Eye,
  ChevronDown,
  ChevronUp,
  Truck,
  Clock,
  PlayCircle,
  ShoppingBag,
  Sparkles,
  Image as ImageIcon,
} from 'lucide-react';
import { FormattedText } from '../../FormattedText';
import { getOptimizedImageUrl } from '../../../utils/imageOptimizer';
import { formatVariantValueDisplay } from '../../../utils/variantSystem';
import type { ProductEditorFormState } from './productEditorPayload';

interface ProductLivePreviewProps {
  form: ProductEditorFormState;
  isBn: boolean;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBn(n: number | string): string {
  return String(n).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}
function fmtTaka(n: number, isBn: boolean): string {
  const formatted = Math.round(Math.max(0, n)).toLocaleString('en-BD');
  return `৳${isBn ? toBn(formatted) : formatted}`;
}

export const ProductLivePreview: React.FC<ProductLivePreviewProps> = ({ form, isBn }) => {
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [previewMode, setPreviewMode] = useState<'card' | 'page'>('card');
  const [selectedAxes, setSelectedAxes] = useState<Record<string, string>>({});

  // Sync interactive variant selections whenever form axes/variants change
  useEffect(() => {
    setSelectedAxes((prev) => {
      if (!form.variationAxes || form.variationAxes.length === 0) {
        return Object.keys(prev).length === 0 ? prev : {};
      }
      const next: Record<string, string> = {};
      form.variationAxes.forEach((ax) => {
        const validDisplays = ax.values
          .map((v) => formatVariantValueDisplay(v, ax.unit, ax.kind))
          .filter(Boolean);
        if (validDisplays.length === 0) return;

        const existing = prev[ax.typeName];
        if (existing && validDisplays.includes(existing)) {
          next[ax.typeName] = existing;
          return;
        }

        // Prefer a value whose matching variant row is in stock, else first value
        const firstInStock = validDisplays.find((valDisplay) =>
          form.variants.some(
            (row) => row.attributes?.[ax.typeName] === valDisplay && (Number(row.stock) || 0) > 0
          )
        );
        next[ax.typeName] = firstInStock || validDisplays[0];
      });
      return next;
    });
  }, [form.variationAxes, form.variants]);

  const matchedVariant = useMemo(() => {
    if (!form.variationAxes.length || !form.variants.length) return undefined;
    const activeAxes = form.variationAxes.filter((ax) => ax.values.length > 0);
    if (activeAxes.length === 0) return undefined;
    const allSelected = activeAxes.every((ax) => Boolean(selectedAxes[ax.typeName]));
    if (!allSelected) return undefined;

    return form.variants.find((row) =>
      activeAxes.every((ax) => (row.attributes?.[ax.typeName] || '') === selectedAxes[ax.typeName])
    );
  }, [form.variationAxes, form.variants, selectedAxes]);

  const selectedAxisColorImage = useMemo(() => {
    for (const ax of form.variationAxes) {
      if (ax.kind !== 'color') continue;
      const chosen = selectedAxes[ax.typeName];
      if (!chosen) continue;
      const valObj = ax.values.find(
        (v) => formatVariantValueDisplay(v, ax.unit, ax.kind) === chosen
      );
      if (valObj?.imageUrl?.trim()) return valObj.imageUrl;
    }
    return '';
  }, [form.variationAxes, selectedAxes]);

  const displayName =
    (isBn ? form.banglaName.trim() || form.englishName.trim() : form.englishName.trim() || form.banglaName.trim()) ||
    (isBn ? 'পণ্যের নাম এখানে দেখাবে' : 'Product title appears here');

  const mainImage = selectedAxisColorImage || matchedVariant?.image || form.images[0] || '';
  const basePriceNum = Number(form.price) || 0;
  const variantOverrideNum =
    matchedVariant && matchedVariant.priceOverride.trim() !== ''
      ? Number(matchedVariant.priceOverride)
      : NaN;
  const priceNum =
    Number.isFinite(variantOverrideNum) && variantOverrideNum > 0 ? variantOverrideNum : basePriceNum;

  const oldPriceNum = Number(form.originalPrice) || 0;
  const hasDiscount = oldPriceNum > priceNum && priceNum > 0;
  const discountPct = hasDiscount ? Math.round(((oldPriceNum - priceNum) / oldPriceNum) * 100) : 0;
  const stockNum = matchedVariant ? Math.max(0, Number(matchedVariant.stock) || 0) : Number(form.stock) || 0;

  const hasVariants = form.variationAxes.some((ax) => ax.values.length > 0);

  const renderVariantSelector = (compact = false) => {
    if (!hasVariants) return null;
    return (
      <div className={`${compact ? 'pt-1.5 border-t border-slate-100' : 'pt-2 border-t border-slate-100'} space-y-2`}>
        {form.variationAxes
          .filter((ax) => ax.values.length > 0)
          .map((ax) => {
            const selectedVal = selectedAxes[ax.typeName] || '';
            return (
              <div key={ax.typeId} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-slate-700">{ax.typeName}</span>
                  {selectedVal && (
                    <span className="font-semibold text-[#0F766E] truncate max-w-[140px]">
                      {selectedVal}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {ax.values.slice(0, compact ? 5 : 8).map((v) => {
                    const displayVal = formatVariantValueDisplay(v, ax.unit, ax.kind);
                    const isSelected = selectedVal === displayVal;
                    const rowMatches = form.variants.filter(
                      (row) => row.attributes?.[ax.typeName] === displayVal
                    );
                    const isOut =
                      rowMatches.length > 0 && rowMatches.every((row) => (Number(row.stock) || 0) <= 0);
                    return (
                      <button
                        key={v.id || displayVal}
                        type="button"
                        onClick={() =>
                          setSelectedAxes((prev) => ({
                            ...prev,
                            [ax.typeName]: displayVal,
                          }))
                        }
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs'
                            : isOut
                            ? 'bg-slate-50 text-slate-400 border-slate-200 line-through'
                            : 'bg-[#FAF6EC] text-slate-800 border-slate-200 hover:border-[#0F766E]/60'
                        }`}
                      >
                        {ax.kind === 'color' && v.colorHex && (
                          <span
                            className={`w-2.5 h-2.5 rounded-full border shrink-0 ${
                              isSelected ? 'border-white' : 'border-slate-300'
                            }`}
                            style={{ backgroundColor: v.colorHex }}
                          />
                        )}
                        <span>{displayVal}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
      </div>
    );
  };

  const previewBody = (
    <div className="space-y-4">
      {/* Mode Switcher */}
      <div className="grid grid-cols-2 p-1 rounded-xl bg-[#FAF6EC] border border-slate-200/80">
        <button
          type="button"
          onClick={() => setPreviewMode('card')}
          className={`py-1.5 px-2.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
            previewMode === 'card'
              ? 'bg-[#0F766E] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          {isBn ? 'স্টোরফ্রন্ট কার্ড' : 'Storefront Card'}
        </button>
        <button
          type="button"
          onClick={() => setPreviewMode('page')}
          className={`py-1.5 px-2.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
            previewMode === 'page'
              ? 'bg-[#0F766E] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          {isBn ? 'মিনি প্রোডাক্ট পেজ' : 'Mini Product Page'}
        </button>
      </div>

      {previewMode === 'card' ? (
        /* Storefront Product Card Preview */
        <div className="max-w-[280px] mx-auto rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
          <div className="relative aspect-square bg-[#FAF6EC] flex items-center justify-center overflow-hidden">
            {mainImage ? (
              <img
                src={getOptimizedImageUrl(mainImage)}
                alt={form.imageAlts[mainImage] || displayName}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 text-slate-400 p-4 text-center">
                <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 flex items-center justify-center">
                  <ImageIcon className="w-6 h-6 text-[#0F766E]/60" />
                </div>
                <span className="text-[11px] font-semibold text-slate-500">KenaX BD</span>
              </div>
            )}

            {/* Top badges */}
            <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
              {hasDiscount && (
                <span className="px-2 py-0.5 rounded-md bg-[#F2A007] text-slate-950 text-[11px] font-extrabold tabular-nums">
                  -{isBn ? toBn(discountPct) : discountPct}%
                </span>
              )}
              {form.isFeatured && (
                <span className="px-2 py-0.5 rounded-md bg-[#0F766E] text-white text-[10px] font-bold inline-flex items-center gap-0.5">
                  <Sparkles className="w-3 h-3" />
                  {isBn ? 'ফিচার্ড' : 'Featured'}
                </span>
              )}
              {form.isPreOrder && (
                <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-bold">
                  {isBn ? 'প্রি-অর্ডার' : 'Pre-order'}
                </span>
              )}
            </div>

            {form.publishStatus === 'draft' && (
              <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-slate-800/85 text-white text-[10px] font-bold">
                {isBn ? 'খসড়া' : 'Draft'}
              </span>
            )}
          </div>

          <div className="p-3.5 space-y-2">
            {form.category && (
              <div className="text-[11px] font-semibold text-[#0F766E] truncate">
                {form.category}
                {form.subcategory ? ` · ${form.subcategory}` : ''}
              </div>
            )}
            <h4 className="text-sm font-bold text-slate-900 line-clamp-2 leading-snug min-h-[2.4rem]">
              {displayName}
            </h4>

            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-base font-extrabold text-slate-900 tabular-nums">
                {fmtTaka(priceNum, isBn)}
              </span>
              {hasDiscount && (
                <span className="text-xs text-slate-400 line-through tabular-nums">
                  {fmtTaka(oldPriceNum, isBn)}
                </span>
              )}
              {form.unit && (
                <span className="text-[11px] text-slate-500">/ {form.unit}</span>
              )}
            </div>

            {renderVariantSelector(true)}

            {form.freeDelivery && (
              <div className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F766E]">
                <Truck className="w-3.5 h-3.5" />
                <span>{isBn ? 'ফ্রি ডেলিভারি' : 'Free Delivery'}</span>
              </div>
            )}

            <div className="pt-1">
              <div className="w-full py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold text-center inline-flex items-center justify-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5" />
                {form.isPreOrder
                  ? isBn
                    ? 'প্রি-অর্ডার করুন'
                    : 'Pre-order Now'
                  : isBn
                  ? 'অর্ডার করুন'
                  : 'Order Now'}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Mini Product Page Preview */
        <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
          {/* Gallery */}
          <div className="relative aspect-[4/3] bg-[#FAF6EC] flex items-center justify-center overflow-hidden">
            {mainImage ? (
              <img
                src={getOptimizedImageUrl(mainImage)}
                alt={form.imageAlts[mainImage] || displayName}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="flex flex-col items-center gap-1.5 text-slate-400">
                <ImageIcon className="w-8 h-8 text-[#0F766E]/50" />
                <span className="text-[11px] font-semibold">KenaX BD</span>
              </div>
            )}
          </div>

          {form.images.length > 1 && (
            <div className="flex items-center gap-1.5 px-3 py-2 bg-[#FAF8F2] border-b border-slate-100 overflow-x-auto">
              {form.images.slice(0, 5).map((img, i) => (
                <img
                  key={`${img}-${i}`}
                  src={getOptimizedImageUrl(img)}
                  alt=""
                  className={`w-10 h-10 rounded-lg object-cover border shrink-0 ${
                    i === 0 ? 'border-[#0F766E] ring-1 ring-[#0F766E]' : 'border-slate-200'
                  }`}
                />
              ))}
            </div>
          )}

          {/* Video Box Preview under Gallery (matching Storefront placement) */}
          {form.videoUrl.trim() && (
            <div className="mx-3 mt-2.5 px-3 py-2 rounded-xl bg-[#FAF6EC] border border-slate-200 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <PlayCircle className="w-4 h-4 text-[#0F766E] shrink-0" />
                <span className="font-bold text-slate-800 truncate">
                  {isBn ? 'পণ্যের ভিডিও' : 'Product Video'}
                </span>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] font-bold text-slate-600 shrink-0">
                {form.videoSourceType === 'upload'
                  ? isBn
                    ? 'আপলোড করা ভিডিও'
                    : 'Uploaded'
                  : isBn
                  ? 'লিংক'
                  : 'Link'}
              </span>
            </div>
          )}

          <div className="p-4 space-y-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span className="truncate font-semibold text-[#0F766E]">
                  {form.category || (isBn ? 'ক্যাটাগরি' : 'Category')}
                </span>
                {(matchedVariant?.sku || form.sku) && (
                  <span className="font-mono shrink-0">{matchedVariant?.sku || form.sku}</span>
                )}
              </div>
              <h4 className="text-base font-extrabold text-slate-900 leading-snug">
                {displayName}
              </h4>
            </div>

            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-xl font-black text-slate-900 tabular-nums">
                {fmtTaka(priceNum, isBn)}
              </span>
              {hasDiscount && (
                <>
                  <span className="text-xs text-slate-400 line-through tabular-nums">
                    {fmtTaka(oldPriceNum, isBn)}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-[#F2A007]/20 text-slate-900 text-[11px] font-bold">
                    -{isBn ? toBn(discountPct) : discountPct}%
                  </span>
                </>
              )}
              {matchedVariant && (
                <span className="text-[11px] font-semibold text-[#0F766E] bg-teal-50 px-1.5 py-0.5 rounded">
                  {matchedVariant.label}
                </span>
              )}
            </div>

            {/* Status / Delivery / Pre-order row */}
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span
                className={`px-2 py-0.5 rounded-md font-bold ${
                  form.isPreOrder
                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                    : stockNum > 0
                    ? 'bg-emerald-50 text-[#0F766E] border border-emerald-200'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {form.isPreOrder
                  ? isBn
                    ? 'প্রি-অর্ডার'
                    : 'Pre-order'
                  : stockNum > 0
                  ? isBn
                    ? `স্টকে আছে (${toBn(stockNum)} ${form.unit})`
                    : `In Stock (${stockNum})`
                  : isBn
                  ? 'স্টক শেষ'
                  : 'Out of Stock'}
              </span>

              {form.freeDelivery && (
                <span className="px-2 py-0.5 rounded-md bg-teal-50 text-[#0F766E] border border-teal-200 font-bold inline-flex items-center gap-1">
                  <Truck className="w-3 h-3" />
                  {isBn ? 'ফ্রি ডেলিভারি' : 'Free Delivery'}
                </span>
              )}

              {form.isPreOrder && form.preOrderDate && (
                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {form.preOrderDate}
                </span>
              )}
            </div>

            {renderVariantSelector(false)}

            {/* Short Description live render */}
            {form.shortDescriptionHtml && (
              <div className="pt-2 border-t border-slate-100 text-xs">
                <FormattedText content={form.shortDescriptionHtml} className="text-xs" />
              </div>
            )}

            {/* Full Description snippet live render */}
            {form.descriptionHtml && (
              <div className="pt-2 border-t border-slate-100">
                <div className="text-[11px] font-bold text-slate-500 mb-1">
                  {isBn ? 'বিস্তারিত বর্ণনা' : 'Full Description'}
                </div>
                <div className="max-h-48 overflow-y-auto pr-1 text-xs">
                  <FormattedText content={form.descriptionHtml} className="text-xs" />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
      {/* Header (toggles collapse on mobile, always open on lg) */}
      <button
        type="button"
        onClick={() => setMobileExpanded((v) => !v)}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-2 bg-white border-b border-slate-100 lg:cursor-default cursor-pointer"
      >
        <div className="flex items-center gap-2">
          <Eye className="w-4 h-4 text-[#0F766E]" />
          <span className="text-sm font-extrabold text-slate-900">
            {isBn ? 'লাইভ প্রিভিউ' : 'Live Preview'}
          </span>
        </div>
        <span className="lg:hidden text-slate-500">
          {mobileExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {/* Desktop always visible; Mobile collapsible */}
      <div className={`${mobileExpanded ? 'block' : 'hidden'} lg:block p-4 bg-[#FFFDF8]`}>
        {previewBody}
      </div>
    </div>
  );
};
