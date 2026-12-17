import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Image as ImageIcon,
  Layers,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ProductVariantAxis } from '../../../types';
import { compressImage } from '../../../lib/firebase';
import {
  autoFillBilingualColor,
  BILINGUAL_COLOR_DICTIONARY,
  GENERAL_COLOR_BN,
} from '../../../utils/colorBilingual';
import type { EditorCombinationDraft } from '../../../utils/variantSystem';
import {
  addAllStandardSizesToGroup,
  applySameStockToGroup,
  computeMatrixTotals,
  createColorGroup,
  duplicateColorGroup,
  generateMatrixVariantSku,
  hydrateMatrixFromForm,
  MatrixColorGroup,
  serializeMatrixToFormPatch,
  SerializedMatrixResult,
  STANDARD_SIZE_CHIPS,
  toggleSizeInColorGroup,
} from './variationMatrixUtils';

interface CompactVariationMatrixProps {
  variationAxes: ProductVariantAxis[];
  variants: EditorCombinationDraft[];
  baseProductPrice: string;
  baseProductSku: string;
  baseProductStock: string;
  productImages: string[];
  isBn: boolean;
  onChange: (serialized: SerializedMatrixResult) => void;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBn(val: string | number): string {
  return String(val).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

const QUICK_COLOR_PRESETS = BILINGUAL_COLOR_DICTIONARY.slice(0, 12);

export const CompactVariationMatrix: React.FC<CompactVariationMatrixProps> = ({
  variationAxes,
  variants,
  baseProductPrice,
  baseProductSku,
  baseProductStock,
  productImages,
  isBn,
  onChange,
}) => {
  const hydrated = useMemo(
    () =>
      hydrateMatrixFromForm({
        variationAxes,
        variants,
        baseSku: baseProductSku || 'KX',
      }),
    [variationAxes, variants, baseProductSku]
  );

  // Keep empty newly-added colour groups visible even before a size chip is tapped
  const [draftGroups, setDraftGroups] = useState<MatrixColorGroup[] | null>(null);
  const [extraCustomSizes, setExtraCustomSizes] = useState<string[]>([]);

  // Active groups source: draftGroups if user added an empty colour group not yet having rows, synced with hydrated
  const groups: MatrixColorGroup[] = useMemo(() => {
    if (!draftGroups) return hydrated.groups;
    const byKey = new Map<string, MatrixColorGroup>();
    hydrated.groups.forEach((g) => byKey.set(g.key, g));
    // Preserve any empty draft colour groups the owner just added so they can pick sizes on them
    const merged: MatrixColorGroup[] = [];
    const seen = new Set<string>();
    for (const dg of draftGroups) {
      const fromHydrated = byKey.get(dg.key);
      if (fromHydrated) {
        merged.push(fromHydrated);
      } else {
        merged.push(dg);
      }
      seen.add(dg.key);
    }
    for (const hg of hydrated.groups) {
      if (!seen.has(hg.key)) merged.push(hg);
    }
    return merged;
  }, [draftGroups, hydrated.groups]);

  const allSizesPool = useMemo(() => {
    const list: string[] = [...STANDARD_SIZE_CHIPS];
    const seen = new Set(list.map((s) => s.toLowerCase()));
    [...hydrated.customSizes, ...extraCustomSizes].forEach((sz) => {
      const clean = sz.trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        list.push(clean);
      }
    });
    return list;
  }, [hydrated.customSizes, extraCustomSizes]);

  const totals = useMemo(() => computeMatrixTotals(groups), [groups]);

  // Add new colour input state
  const [newColorInput, setNewColorInput] = useState('');
  const [newColorError, setNewColorError] = useState<string | null>(null);

  // Per-colour inline UI states
  const [customSizeByGroup, setCustomSizeByGroup] = useState<Record<string, string>>({});
  const [sameStockOpenKey, setSameStockOpenKey] = useState<string | null>(null);
  const [sameStockVal, setSameStockVal] = useState('');
  const [duplicateOpenKey, setDuplicateOpenKey] = useState<string | null>(null);
  const [duplicateColorName, setDuplicateColorName] = useState('');
  const [duplicateError, setDuplicateError] = useState<string | null>(null);
  const [imagePickerOpenKey, setImagePickerOpenKey] = useState<string | null>(null);
  const [uploadingColorKey, setUploadingColorKey] = useState<string | null>(null);
  const colorFileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetKeyRef = useRef<string | null>(null);

  const collectUsedSkus = (list: MatrixColorGroup[]): Set<string> => {
    const set = new Set<string>();
    for (const g of list) {
      for (const r of g.rows) {
        if (r.sku.trim()) set.add(r.sku.trim().toLowerCase());
      }
    }
    return set;
  };

  const commitGroups = (nextGroups: MatrixColorGroup[]) => {
    setDraftGroups(nextGroups);
    const serialized = serializeMatrixToFormPatch({
      groups: nextGroups,
      colorAxisMeta: hydrated.colorAxisMeta,
      sizeAxisMeta: hydrated.sizeAxisMeta,
      extraAxes: hydrated.extraAxes,
      baseSku: baseProductSku || 'KX',
    });
    onChange(serialized);
  };

  const handleAddColor = (inputVal?: string) => {
    const raw = (inputVal ?? newColorInput).trim();
    const res = createColorGroup({
      rawInput: raw,
      existingGroups: groups,
    });
    if (!res.group) {
      setNewColorError(res.error || (isBn ? 'রঙের নাম লিখুন।' : 'Enter a colour name.'));
      return;
    }
    setNewColorError(null);
    if (!inputVal) setNewColorInput('');
    commitGroups([...groups, res.group]);
  };

  const handleRemoveColorGroup = (groupKey: string) => {
    const next = groups.filter((g) => g.key !== groupKey);
    commitGroups(next);
    if (sameStockOpenKey === groupKey) setSameStockOpenKey(null);
    if (duplicateOpenKey === groupKey) setDuplicateOpenKey(null);
    if (imagePickerOpenKey === groupKey) setImagePickerOpenKey(null);
  };

  const handleUpdateColorNames = (
    groupKey: string,
    field: 'nameBn' | 'nameEn' | 'colorHex',
    value: string
  ) => {
    const next = groups.map((g) => {
      if (g.key !== groupKey) return g;
      if (field === 'colorHex') {
        return { ...g, colorHex: value };
      }

      let nextBn = field === 'nameBn' ? value : g.nameBn;
      let nextEn = field === 'nameEn' ? value : g.nameEn;
      let nextHex = g.colorHex;

      // Auto-fill the counterpart language if empty and user typed a dictionary colour
      const auto = autoFillBilingualColor(value);
      if (auto.matched) {
        if (field === 'nameBn' && !nextEn.trim()) nextEn = auto.nameEn;
        if (field === 'nameEn' && !nextBn.trim()) nextBn = auto.nameBn;
        nextHex = auto.colorHex;
      }

      const nextCanonical = nextBn.trim() || nextEn.trim() || g.canonicalLabel;

      return {
        ...g,
        canonicalLabel: nextCanonical,
        nameBn: nextBn,
        nameEn: nextEn,
        colorHex: nextHex,
      };
    });
    commitGroups(next);
  };

  const handleToggleSize = (groupKey: string, size: string) => {
    const usedSkus = collectUsedSkus(groups);
    const next = groups.map((g) =>
      g.key === groupKey
        ? toggleSizeInColorGroup({
            group: g,
            size,
            baseSku: baseProductSku || 'KX',
            defaultStock: '',
            allUsedSkus: usedSkus,
          })
        : g
    );
    commitGroups(next);
  };

  const handleAddCustomSize = (groupKey: string) => {
    const raw = (customSizeByGroup[groupKey] || '').trim();
    if (!raw) return;
    if (!allSizesPool.some((s) => s.toLowerCase() === raw.toLowerCase())) {
      setExtraCustomSizes((prev) => [...prev, raw]);
    }
    const targetGroup = groups.find((g) => g.key === groupKey);
    if (targetGroup && !targetGroup.rows.some((r) => r.size.toLowerCase() === raw.toLowerCase())) {
      handleToggleSize(groupKey, raw);
    }
    setCustomSizeByGroup((prev) => ({ ...prev, [groupKey]: '' }));
  };

  const handleAddAllSizes = (groupKey: string) => {
    const usedSkus = collectUsedSkus(groups);
    const next = groups.map((g) =>
      g.key === groupKey
        ? addAllStandardSizesToGroup({
            group: g,
            sizesToAdd: STANDARD_SIZE_CHIPS,
            baseSku: baseProductSku || 'KX',
            defaultStock: '',
            allUsedSkus: usedSkus,
          })
        : g
    );
    commitGroups(next);
  };

  const handleApplySameStock = (groupKey: string) => {
    const next = groups.map((g) =>
      g.key === groupKey ? applySameStockToGroup(g, sameStockVal) : g
    );
    commitGroups(next);
    setSameStockOpenKey(null);
  };

  const handleConfirmDuplicateColor = (sourceGroup: MatrixColorGroup) => {
    const usedSkus = collectUsedSkus(groups);
    const res = duplicateColorGroup({
      source: sourceGroup,
      newColorInput: duplicateColorName,
      baseSku: baseProductSku || 'KX',
      existingGroups: groups,
      allUsedSkus: usedSkus,
    });
    if (!res.group) {
      setDuplicateError(res.error || (isBn ? 'নতুন রঙের নাম লিখুন।' : 'Enter a new colour name.'));
      return;
    }
    setDuplicateError(null);
    setDuplicateColorName('');
    setDuplicateOpenKey(null);
    commitGroups([...groups, res.group]);
  };

  const handleUpdateRow = (
    groupKey: string,
    rowId: string,
    field: 'stock' | 'priceOverride' | 'sku',
    value: string
  ) => {
    const next = groups.map((g) => {
      if (g.key !== groupKey) return g;
      return {
        ...g,
        rows: g.rows.map((r) =>
          r.id === rowId
            ? {
                ...r,
                [field]: value,
                ...(field === 'sku' ? { skuManuallyEdited: true } : {}),
              }
            : r
        ),
      };
    });
    commitGroups(next);
  };

  const handleToggleRowOutOfStock = (groupKey: string, rowId: string, manualOutOfStock: boolean) => {
    const next = groups.map((g) => {
      if (g.key !== groupKey) return g;
      return {
        ...g,
        rows: g.rows.map((r) =>
          r.id === rowId ? { ...r, manualOutOfStock } : r
        ),
      };
    });
    commitGroups(next);
  };

  const handleRemoveRow = (groupKey: string, rowId: string) => {
    const next = groups.map((g) => {
      if (g.key !== groupKey) return g;
      return {
        ...g,
        rows: g.rows.filter((r) => r.id !== rowId),
      };
    });
    commitGroups(next);
  };

  const handleSetColorImage = (groupKey: string, imageUrl: string | undefined) => {
    const next = groups.map((g) => {
      if (g.key !== groupKey) return g;
      return {
        ...g,
        imageUrl: imageUrl || undefined,
        rows: g.rows.map((r) => ({
          ...r,
          image: imageUrl || undefined,
        })),
      };
    });
    commitGroups(next);
    setImagePickerOpenKey(null);
  };

  const handleTriggerColorImageUpload = (groupKey: string) => {
    uploadTargetKeyRef.current = groupKey;
    colorFileInputRef.current?.click();
  };

  const handleColorImageFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetKey = uploadTargetKeyRef.current;
    if (!file || !targetKey || !file.type.startsWith('image/')) {
      if (colorFileInputRef.current) colorFileInputRef.current.value = '';
      return;
    }

    setUploadingColorKey(targetKey);
    try {
      const compressed = await compressImage(file, 2560, 2560, 0.95);
      if (compressed) {
        handleSetColorImage(targetKey, compressed);
      }
    } catch {
      // Fail gracefully without corrupting existing colour rows
    } finally {
      setUploadingColorKey(null);
      if (colorFileInputRef.current) colorFileInputRef.current.value = '';
    }
  };

  const handleAddGeneralSizeOnly = () => {
    const existingGeneral = groups.find((g) => g.isGeneral);
    if (existingGeneral) return;
    const generalGroup: MatrixColorGroup = {
      key: '__general__',
      canonicalLabel: GENERAL_COLOR_BN,
      nameBn: GENERAL_COLOR_BN,
      nameEn: 'Standard',
      colorHex: '#64748B',
      isGeneral: true,
      rows: [
        {
          id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          size: 'M',
          stock: '',
          priceOverride: '',
          sku: generateMatrixVariantSku(baseProductSku || 'KX', GENERAL_COLOR_BN, 'Standard', 'M', collectUsedSkus(groups)),
          skuManuallyEdited: false,
          manualOutOfStock: false,
        },
      ],
    };
    commitGroups([...groups, generalGroup]);
  };

  const previewAutoColor = useMemo(() => {
    const trimmed = newColorInput.trim();
    if (!trimmed) return null;
    return autoFillBilingualColor(trimmed);
  }, [newColorInput]);

  return (
    <div className="space-y-4">
      {/* Hidden shared file input for per-colour image uploads */}
      <input
        ref={colorFileInputRef}
        type="file"
        accept="image/*"
        onChange={handleColorImageFileSelected}
        className="hidden"
      />

      {/* Live Totals Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/30">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-bold text-slate-800">
          <span className="inline-flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#0F766E]" />
            <span>{isBn ? 'মোট ভ্যারিয়েন্ট:' : 'Total variants:'}</span>
            <span className="text-[#0F766E] font-extrabold tabular-nums">
              {isBn ? toBn(totals.totalVariants) : totals.totalVariants}
            </span>
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span>{isBn ? 'মোট স্টক:' : 'Total stock:'}</span>
            <span className="text-[#B45309] font-extrabold tabular-nums">
              {totals.hasAnyTrackedStock
                ? isBn
                  ? toBn(totals.totalStock)
                  : totals.totalStock
                : '—'}
            </span>
          </span>
          {totals.manualOutOfStockCount > 0 && (
            <>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-rose-700 font-bold">
                {isBn
                  ? `স্টক আউট: ${toBn(totals.manualOutOfStockCount)}টি`
                  : `Out of stock: ${totals.manualOutOfStockCount}`}
              </span>
            </>
          )}
        </div>

        {groups.length === 0 && (
          <button
            type="button"
            onClick={handleAddGeneralSizeOnly}
            className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
          >
            {isBn ? '+ শুধু সাইজ যোগ করুন' : '+ Sizes only'}
          </button>
        )}
      </div>

      {/* Add Colour Bar + Quick Swatches */}
      <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2.5">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <input
              type="text"
              value={newColorInput}
              onChange={(e) => {
                setNewColorInput(e.target.value);
                setNewColorError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddColor();
                }
              }}
              placeholder={
                isBn
                  ? 'রঙের নাম লিখুন (যেমন: কালো বা Black)'
                  : 'Add colour (e.g. Black or কালো)'
              }
              className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <button
            type="button"
            onClick={() => handleAddColor()}
            className="h-10 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors shrink-0 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{isBn ? 'রং যোগ করুন' : 'Add Colour'}</span>
          </button>
        </div>

        {/* Live bilingual auto-fill preview when typing */}
        {previewAutoColor && previewAutoColor.matched && (
          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-600 px-1">
            <span
              className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
              style={{ backgroundColor: previewAutoColor.colorHex }}
            />
            <span>
              {previewAutoColor.nameBn} / {previewAutoColor.nameEn}
            </span>
          </div>
        )}

        {newColorError && (
          <p className="text-xs font-semibold text-rose-600 px-1">{newColorError}</p>
        )}

        {/* Quick 1-tap colour presets */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {QUICK_COLOR_PRESETS.map((preset) => {
            const alreadyAdded = groups.some(
              (g) =>
                !g.isGeneral &&
                (g.nameBn === preset.bn ||
                  g.nameEn.toLowerCase() === preset.en.toLowerCase() ||
                  g.canonicalLabel.toLowerCase() === preset.bn.toLowerCase() ||
                  g.canonicalLabel.toLowerCase() === preset.en.toLowerCase())
            );
            return (
              <button
                key={preset.en}
                type="button"
                disabled={alreadyAdded}
                onClick={() => handleAddColor(preset.bn)}
                className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                  alreadyAdded
                    ? 'bg-teal-50/70 border-[#0F766E]/40 text-[#0F766E] opacity-70 cursor-default'
                    : 'bg-[#FAF8F2] border-slate-200 text-slate-700 hover:border-[#0F766E] hover:bg-white cursor-pointer'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                  style={{ backgroundColor: preset.hex }}
                />
                <span>{isBn ? preset.bn : preset.en}</span>
                {alreadyAdded && <Check className="w-3 h-3 text-[#0F766E]" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Grouped Colour Cards */}
      {groups.length > 0 && (
        <div className="space-y-3">
          {groups.map((group) => {
            const groupHasTrackedStock = group.rows.some((r) => String(r.stock ?? '').trim() !== '');
            const groupTotalStock = group.rows.reduce((sum, r) => {
              const raw = String(r.stock ?? '').trim();
              if (!raw) return sum;
              return sum + Math.max(0, Math.round(Number(raw) || 0));
            }, 0);
            const selectedSizeLower = new Set(group.rows.map((r) => r.size.trim().toLowerCase()));
            const isSameStockOpen = sameStockOpenKey === group.key;
            const isDuplicateOpen = duplicateOpenKey === group.key;
            const isImagePickerOpen = imagePickerOpenKey === group.key;
            const isUploadingThisColor = uploadingColorKey === group.key;

            return (
              <div
                key={group.key}
                className="rounded-xl border border-slate-200 bg-white overflow-hidden"
              >
                {/* Colour Group Header */}
                <div className="px-3 sm:px-4 py-3 bg-[#FFF9EC]/55 border-b border-slate-200/80 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {/* Left: Swatch + Bilingual Name Inputs */}
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {!group.isGeneral ? (
                        <label
                          className="relative w-7 h-7 rounded-full border border-slate-300 shrink-0 cursor-pointer overflow-hidden shadow-xs"
                          style={{ backgroundColor: group.colorHex }}
                          title={isBn ? 'রং কোড পরিবর্তন' : 'Pick colour swatch'}
                        >
                          <input
                            type="color"
                            value={group.colorHex || '#0F766E'}
                            onChange={(e) =>
                              handleUpdateColorNames(group.key, 'colorHex', e.target.value)
                            }
                            className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                          />
                        </label>
                      ) : (
                        <span className="w-3 h-3 rounded-full bg-slate-400 shrink-0" />
                      )}

                      {group.isGeneral ? (
                        <span className="text-sm font-extrabold text-slate-900">
                          {GENERAL_COLOR_BN}
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                          <input
                            type="text"
                            value={group.nameBn}
                            onChange={(e) =>
                              handleUpdateColorNames(group.key, 'nameBn', e.target.value)
                            }
                            placeholder={isBn ? 'বাংলা নাম' : 'Bangla'}
                            aria-label={isBn ? 'রঙের বাংলা নাম' : 'Bangla colour name'}
                            className="w-24 sm:w-28 h-8 px-2 text-xs font-bold rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
                          />
                          <input
                            type="text"
                            value={group.nameEn}
                            onChange={(e) =>
                              handleUpdateColorNames(group.key, 'nameEn', e.target.value)
                            }
                            placeholder="English"
                            aria-label={isBn ? 'রঙের ইংরেজি নাম' : 'English colour name'}
                            className="w-24 sm:w-28 h-8 px-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-[#0F766E]"
                          />
                        </div>
                      )}
                    </div>

                    {/* Right: Colour Image Slot + Group Stock Summary + Delete */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!group.isGeneral && (
                        <button
                          type="button"
                          onClick={() =>
                            setImagePickerOpenKey(isImagePickerOpen ? null : group.key)
                          }
                          className={`h-8 px-2 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                            group.imageUrl
                              ? 'bg-white border-[#0F766E]/50 text-[#0F766E]'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-[#0F766E]'
                          }`}
                          title={isBn ? 'এই রঙের ছবি সেট করুন' : 'Set image for this colour'}
                        >
                          {group.imageUrl ? (
                            <img
                              src={group.imageUrl}
                              alt={group.canonicalLabel}
                              className="w-5 h-5 rounded object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <ImageIcon className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                          )}
                          <span>{isBn ? 'ছবি' : 'Photo'}</span>
                        </button>
                      )}

                      <span className="text-[11px] font-bold text-slate-600 tabular-nums px-1.5">
                        {isBn
                          ? `${toBn(group.rows.length)}টি · স্টক ${groupHasTrackedStock ? toBn(groupTotalStock) : '—'}`
                          : `${group.rows.length} · Stock ${groupHasTrackedStock ? groupTotalStock : '—'}`}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleRemoveColorGroup(group.key)}
                        aria-label={isBn ? 'রং মুছুন' : 'Remove colour'}
                        title={isBn ? 'রং মুছুন' : 'Remove colour'}
                        className="h-8 w-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-rose-600 hover:border-rose-200 inline-flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Per-Colour Image Picker Panel (Upload or Pick from Product Gallery) */}
                  {!group.isGeneral && isImagePickerOpen && (
                    <div className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-800">
                          {isBn
                            ? `${group.nameBn || group.canonicalLabel} রঙের ছবি`
                            : `Image for ${group.nameEn || group.canonicalLabel}`}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isUploadingThisColor}
                            onClick={() => handleTriggerColorImageUpload(group.key)}
                            className="h-8 px-2.5 rounded-lg bg-[#0F766E] hover:bg-[#0B5D56] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>
                              {isUploadingThisColor
                                ? isBn
                                  ? 'আপলোড হচ্ছে...'
                                  : 'Uploading...'
                                : isBn
                                ? 'নতুন ছবি আপলোড'
                                : 'Upload New'}
                            </span>
                          </button>
                          {group.imageUrl && (
                            <button
                              type="button"
                              onClick={() => handleSetColorImage(group.key, undefined)}
                              className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-bold cursor-pointer"
                            >
                              {isBn ? 'ছবি সরান' : 'Remove'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setImagePickerOpenKey(null)}
                            className="h-8 w-8 rounded-lg border border-slate-200 text-slate-500 inline-flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {productImages.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-slate-500">
                            {isBn ? 'পণ্যের গ্যালারি থেকে বাছুন:' : 'Pick from product gallery:'}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {productImages.map((imgUrl, idx) => {
                              const isPicked = group.imageUrl === imgUrl;
                              return (
                                <button
                                  key={`${imgUrl}-${idx}`}
                                  type="button"
                                  onClick={() => handleSetColorImage(group.key, imgUrl)}
                                  className={`relative w-12 h-12 rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                                    isPicked
                                      ? 'border-[#0F766E] ring-2 ring-[#0F766E]/30'
                                      : 'border-slate-200 hover:border-[#0F766E]/60'
                                  }`}
                                >
                                  <img
                                    src={imgUrl}
                                    alt={`Gallery ${idx + 1}`}
                                    className="w-full h-full object-cover"
                                  />
                                  {isPicked && (
                                    <span className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-[#0F766E] text-white flex items-center justify-center">
                                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Quick Actions Row */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAddAllSizes(group.key)}
                      className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:border-[#0F766E] text-[11px] font-bold text-slate-700 hover:text-[#0F766E] transition-colors cursor-pointer"
                    >
                      {isBn ? 'সব সাইজ যোগ করুন' : 'Add all sizes'}
                    </button>

                    {group.rows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSameStockOpenKey(isSameStockOpen ? null : group.key);
                          setDuplicateOpenKey(null);
                        }}
                        className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                          isSameStockOpen
                            ? 'bg-teal-50 border-[#0F766E] text-[#0F766E]'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]'
                        }`}
                      >
                        {isBn ? 'সব সাইজে একই stock' : 'Same stock for all'}
                      </button>
                    )}

                    {!group.isGeneral && (
                      <button
                        type="button"
                        onClick={() => {
                          setDuplicateOpenKey(isDuplicateOpen ? null : group.key);
                          setSameStockOpenKey(null);
                          setDuplicateColorName('');
                          setDuplicateError(null);
                        }}
                        className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                          isDuplicateOpen
                            ? 'bg-teal-50 border-[#0F766E] text-[#0F766E]'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]'
                        }`}
                      >
                        <Copy className="w-3 h-3" />
                        <span>{isBn ? 'রং কপি করুন' : 'Duplicate colour'}</span>
                      </button>
                    )}
                  </div>

                  {/* Inline Same Stock Bar */}
                  {isSameStockOpen && (
                    <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-white border border-[#0F766E]/40">
                      <span className="text-xs font-bold text-slate-700">
                        {isBn ? 'সব সাইজের স্টক:' : 'Stock for all sizes:'}
                      </span>
                      <input
                        type="number"
                        min={0}
                        value={sameStockVal}
                        onChange={(e) => setSameStockVal(e.target.value)}
                        placeholder={isBn ? 'ফাঁকা = ট্র্যাক নেই' : 'Empty = untracked'}
                        className="w-32 h-8 px-2 text-xs font-bold rounded-lg border border-slate-200 bg-white text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E]"
                      />
                      <button
                        type="button"
                        onClick={() => handleApplySameStock(group.key)}
                        className="h-8 px-3 rounded-lg bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
                      >
                        {isBn ? 'প্রয়োগ করুন' : 'Apply'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSameStockOpenKey(null)}
                        className="h-8 w-8 rounded-lg border border-slate-200 text-slate-500 inline-flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Inline Duplicate Colour Bar */}
                  {isDuplicateOpen && (
                    <div className="space-y-1.5 p-2 rounded-lg bg-white border border-[#0F766E]/40">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={duplicateColorName}
                          onChange={(e) => {
                            setDuplicateColorName(e.target.value);
                            setDuplicateError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleConfirmDuplicateColor(group);
                            }
                          }}
                          placeholder={
                            isBn ? 'নতুন রঙের নাম (যেমন: সাদা)' : 'New colour name (e.g. White)'
                          }
                          className="flex-1 min-w-[140px] h-8 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
                        />
                        <button
                          type="button"
                          onClick={() => handleConfirmDuplicateColor(group)}
                          className="h-8 px-3 rounded-lg bg-[#0F766E] text-white text-xs font-bold shrink-0 cursor-pointer"
                        >
                          {isBn ? 'কপি তৈরি করুন' : 'Duplicate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDuplicateOpenKey(null)}
                          className="h-8 w-8 rounded-lg border border-slate-200 text-slate-500 inline-flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {duplicateError && (
                        <p className="text-[11px] font-semibold text-rose-600">{duplicateError}</p>
                      )}
                    </div>
                  )}
                </div>

                {/* Size Chips Selection Strip */}
                <div className="px-3 sm:px-4 py-2.5 bg-white border-b border-slate-100 flex flex-wrap items-center gap-1.5">
                  {allSizesPool.map((sz) => {
                    const isPicked = selectedSizeLower.has(sz.toLowerCase());
                    return (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => handleToggleSize(group.key, sz)}
                        className={`min-h-[36px] min-w-[40px] px-3 py-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                          isPicked
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-[#FAF8F2] text-slate-700 border-slate-200 hover:border-[#0F766E]/60'
                        }`}
                      >
                        {sz}
                      </button>
                    );
                  })}

                  {/* Inline Custom Size Add */}
                  <div className="inline-flex items-center gap-1 ml-auto">
                    <input
                      type="text"
                      value={customSizeByGroup[group.key] || ''}
                      onChange={(e) =>
                        setCustomSizeByGroup((prev) => ({
                          ...prev,
                          [group.key]: e.target.value,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomSize(group.key);
                        }
                      }}
                      placeholder={isBn ? '+ কাস্টম সাইজ' : '+ Custom size'}
                      className="w-24 sm:w-28 h-9 px-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddCustomSize(group.key)}
                      className="h-9 px-2.5 rounded-lg border border-[#0F766E] text-[#0F766E] hover:bg-teal-50 text-xs font-bold cursor-pointer shrink-0"
                    >
                      {isBn ? 'যোগ' : 'Add'}
                    </button>
                  </div>
                </div>

                {/* Compact Variant Table for This Colour */}
                {group.rows.length > 0 ? (
                  <>
                    {/* Desktop Compact Table */}
                    <div className="hidden sm:block">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50/80 border-b border-slate-200/80 text-[11px] font-bold text-slate-600">
                            <th className="py-2 px-3 w-[13%]">{isBn ? 'সাইজ' : 'Size'}</th>
                            <th className="py-2 px-2 w-[16%]">{isBn ? 'স্টক (ঐচ্ছিক)' : 'Stock'}</th>
                            <th className="py-2 px-2 w-[19%]">
                              {isBn ? 'দাম (ঐচ্ছিক ৳)' : 'Price (৳)'}
                            </th>
                            <th className="py-2 px-2 w-[24%]">SKU</th>
                            <th className="py-2 px-2 w-[21%]">{isBn ? 'স্টক আউট দেখান' : 'Mark Out'}</th>
                            <th className="py-2 px-2 w-[7%] text-right" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {group.rows.map((row) => {
                            const isManualOut = Boolean(row.manualOutOfStock);
                            return (
                              <tr
                                key={row.id}
                                className={
                                  isManualOut
                                    ? 'bg-rose-50/45 hover:bg-rose-50/70'
                                    : 'hover:bg-[#FFF9EC]/35'
                                }
                              >
                                <td className="py-1.5 px-3 text-xs font-extrabold text-slate-900">
                                  <span className={isManualOut ? 'line-through text-slate-400' : ''}>
                                    {row.size || (isBn ? 'একক' : 'Default')}
                                  </span>
                                </td>
                                <td className="py-1.5 px-2">
                                  <input
                                    type="number"
                                    min={0}
                                    value={row.stock}
                                    placeholder="—"
                                    onChange={(e) =>
                                      handleUpdateRow(group.key, row.id, 'stock', e.target.value)
                                    }
                                    aria-label={`${group.canonicalLabel} ${row.size} stock`}
                                    className="w-full h-8 px-2 text-xs font-bold rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 tabular-nums focus:outline-none focus:border-[#0F766E]"
                                  />
                                </td>
                                <td className="py-1.5 px-2">
                                  <input
                                    type="number"
                                    min={0}
                                    value={row.priceOverride}
                                    onChange={(e) =>
                                      handleUpdateRow(
                                        group.key,
                                        row.id,
                                        'priceOverride',
                                        e.target.value
                                      )
                                    }
                                    placeholder={baseProductPrice || (isBn ? 'মূল দাম' : 'Base')}
                                    aria-label={`${group.canonicalLabel} ${row.size} price`}
                                    className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E]"
                                  />
                                </td>
                                <td className="py-1.5 px-2">
                                  <input
                                    type="text"
                                    value={row.sku}
                                    onChange={(e) =>
                                      handleUpdateRow(group.key, row.id, 'sku', e.target.value)
                                    }
                                    aria-label={`${group.canonicalLabel} ${row.size} SKU`}
                                    className="w-full h-8 px-2 text-xs font-mono rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-[#0F766E]"
                                  />
                                </td>
                                <td className="py-1.5 px-2">
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={isManualOut}
                                    aria-label={`${group.canonicalLabel} ${row.size} ${isBn ? 'স্টক আউট দেখান' : 'Mark out of stock'}`}
                                    onClick={() =>
                                      handleToggleRowOutOfStock(group.key, row.id, !isManualOut)
                                    }
                                    className={`inline-flex items-center gap-2 px-2 py-1 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                                      isManualOut
                                        ? 'bg-rose-50 border-rose-300 text-rose-700'
                                        : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
                                    }`}
                                  >
                                    <span
                                      className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                                        isManualOut ? 'bg-rose-600' : 'bg-slate-200'
                                      }`}
                                    >
                                      <span
                                        className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
                                          isManualOut ? 'translate-x-3.5' : 'translate-x-0.5'
                                        }`}
                                      />
                                    </span>
                                    <span className="whitespace-nowrap">
                                      {isManualOut
                                        ? isBn
                                          ? 'স্টক আউট'
                                          : 'Out'
                                        : isBn
                                        ? 'চালু'
                                        : 'Available'}
                                    </span>
                                  </button>
                                </td>
                                <td className="py-1.5 px-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveRow(group.key, row.id)}
                                    aria-label={isBn ? 'ভ্যারিয়েন্ট মুছুন' : 'Remove variant'}
                                    className="h-8 w-8 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 inline-flex items-center justify-center cursor-pointer"
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Compact Rows (375px safe, zero horizontal scroll) */}
                    <div className="sm:hidden divide-y divide-slate-100">
                      <div className="grid grid-cols-[44px_1fr_1fr_32px] gap-1.5 px-3 py-1.5 bg-slate-50/90 text-[10px] font-bold text-slate-500">
                        <span>{isBn ? 'সাইজ' : 'Size'}</span>
                        <span>{isBn ? 'স্টক' : 'Stock'}</span>
                        <span>{isBn ? 'দাম (ঐচ্ছিক)' : 'Price'}</span>
                        <span />
                      </div>
                      {group.rows.map((row) => {
                        const isManualOut = Boolean(row.manualOutOfStock);
                        return (
                          <div
                            key={row.id}
                            className={`px-3 py-2 space-y-1.5 ${isManualOut ? 'bg-rose-50/45' : ''}`}
                          >
                            <div className="grid grid-cols-[44px_1fr_1fr_32px] gap-1.5 items-center">
                              <span
                                className={`text-xs font-extrabold truncate ${
                                  isManualOut ? 'line-through text-slate-400' : 'text-slate-900'
                                }`}
                              >
                                {row.size || (isBn ? 'একক' : 'Std')}
                              </span>
                              <input
                                type="number"
                                min={0}
                                value={row.stock}
                                placeholder="—"
                                onChange={(e) =>
                                  handleUpdateRow(group.key, row.id, 'stock', e.target.value)
                                }
                                aria-label={`${group.canonicalLabel} ${row.size} stock`}
                                className="w-full min-w-0 h-9 px-2 text-xs font-bold rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 tabular-nums focus:outline-none focus:border-[#0F766E]"
                              />
                              <input
                                type="number"
                                min={0}
                                value={row.priceOverride}
                                onChange={(e) =>
                                  handleUpdateRow(group.key, row.id, 'priceOverride', e.target.value)
                                }
                                placeholder={baseProductPrice || (isBn ? 'মূল দাম' : 'Base')}
                                aria-label={`${group.canonicalLabel} ${row.size} price`}
                                className="w-full min-w-0 h-9 px-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E]"
                              />
                              <button
                                type="button"
                                onClick={() => handleRemoveRow(group.key, row.id)}
                                aria-label={isBn ? 'ভ্যারিয়েন্ট মুছুন' : 'Remove variant'}
                                className="h-9 w-8 rounded-lg text-slate-400 hover:text-rose-600 inline-flex items-center justify-center cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="flex items-center justify-between gap-2 pl-[50px] pr-1">
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                <span className="text-[10px] font-bold text-slate-400 shrink-0">SKU</span>
                                <input
                                  type="text"
                                  value={row.sku}
                                  onChange={(e) =>
                                    handleUpdateRow(group.key, row.id, 'sku', e.target.value)
                                  }
                                  aria-label={`${group.canonicalLabel} ${row.size} SKU`}
                                  className="w-full min-w-0 h-7 px-2 text-[11px] font-mono rounded-md border border-slate-200/80 bg-[#FAF8F2]/60 text-slate-700 focus:outline-none focus:border-[#0F766E] focus:bg-white"
                                />
                              </div>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={isManualOut}
                                aria-label={`${group.canonicalLabel} ${row.size} ${isBn ? 'স্টক আউট দেখান' : 'Mark out of stock'}`}
                                onClick={() =>
                                  handleToggleRowOutOfStock(group.key, row.id, !isManualOut)
                                }
                                className={`shrink-0 inline-flex items-center gap-1.5 px-2 h-7 rounded-md border text-[10px] font-bold transition-colors cursor-pointer ${
                                  isManualOut
                                    ? 'bg-rose-50 border-rose-300 text-rose-700'
                                    : 'bg-white border-slate-200 text-slate-600'
                                }`}
                              >
                                <span
                                  className={`relative inline-flex h-3.5 w-6 shrink-0 items-center rounded-full transition-colors ${
                                    isManualOut ? 'bg-rose-600' : 'bg-slate-200'
                                  }`}
                                >
                                  <span
                                    className={`inline-block h-2.5 w-2.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                      isManualOut ? 'translate-x-3' : 'translate-x-0.5'
                                    }`}
                                  />
                                </span>
                                <span className="whitespace-nowrap">
                                  {isBn ? 'স্টক আউট' : 'Out'}
                                </span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="px-4 py-3 text-xs text-slate-500">
                    {isBn
                      ? 'উপর থেকে সাইজ বাছুন (যেমন: M, L, XL) — প্রতিটি নির্বাচিত সাইজ নিচে যুক্ত হবে।'
                      : 'Tap sizes above (e.g. M, L, XL) to add rows for this colour.'}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
