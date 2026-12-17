import type {
  ColorVariation,
  OrderItem,
  Product,
  ProductVariant,
  ProductVariantAxis,
  ProductVariantAxisValue,
  VariantLibraryType,
  VariantLibraryValue,
  VariantTypeKind,
} from '../types/index.ts';
import {
  canonicalizeColorKey,
  getAuthoritativeProductStock,
  isInvalidNumericColorName,
  sanitizeProductTextTypos,
} from './catalogueSanitizer.ts';

// ============================================================================
// SINGLE SOURCE OF TRUTH FOR PRODUCT VARIATIONS ACROSS KENAX BD
// Shared by:
// - Admin Variants Library Page
// - Product Editor (Add / Edit Product)
// - Storefront (ProductDetailModal, ProductPageView, ProductLandingPageView)
// - Cart & Checkout & Admin Order Details
// - Inventory Engine & Product Performance
// ============================================================================

export const MEASUREMENT_UNITS = [
  { value: 'গ্রাম', labelBn: 'গ্রাম', labelEn: 'Gram (g)' },
  { value: 'কেজি', labelBn: 'কেজি', labelEn: 'Kilogram (kg)' },
  { value: 'মিলি', labelBn: 'মিলি', labelEn: 'Millilitre (ml)' },
  { value: 'লিটার', labelBn: 'লিটার', labelEn: 'Litre (L)' },
  { value: 'ইঞ্চি', labelBn: 'ইঞ্চি', labelEn: 'Inch (in)' },
  { value: 'সেমি', labelBn: 'সেমি', labelEn: 'Centimetre (cm)' },
  { value: 'মিটার', labelBn: 'মিটার', labelEn: 'Metre (m)' },
  { value: 'পিস', labelBn: 'পিস', labelEn: 'Pieces (pcs)' },
] as const;

export const COLOR_PALETTE_PRESETS = [
  { name: 'কালো', hex: '#111827' },
  { name: 'সাদা', hex: '#F8FAFC' },
  { name: 'লাল', hex: '#DC2626' },
  { name: 'নীল', hex: '#2563EB' },
  { name: 'সবুজ', hex: '#059669' },
  { name: 'হলুদ', hex: '#EAB308' },
  { name: 'কমলা', hex: '#EA580C' },
  { name: 'গোলাপি', hex: '#EC4899' },
  { name: 'বেগুনি', hex: '#7C3AED' },
  { name: 'ধূসর', hex: '#64748B' },
  { name: 'বাদামী', hex: '#92400E' },
  { name: 'নেভি ব্লু', hex: '#1E3A8A' },
  { name: 'মেরুন', hex: '#881337' },
  { name: 'সোনালি', hex: '#D97706' },
] as const;

export const DEFAULT_VARIANT_TYPES: VariantLibraryType[] = [
  {
    id: 'vt-size',
    name: 'সাইজ',
    kind: 'text',
    isActive: true,
    isDefaultStarter: true,
    order: 1,
    values: [
      { id: 'vtv-size-s', label: 'S', order: 1 },
      { id: 'vtv-size-m', label: 'M', order: 2 },
      { id: 'vtv-size-l', label: 'L', order: 3 },
      { id: 'vtv-size-xl', label: 'XL', order: 4 },
    ],
  },
  {
    id: 'vt-color',
    name: 'রং',
    kind: 'color',
    isActive: true,
    isDefaultStarter: true,
    order: 2,
    values: [
      { id: 'vtv-color-black', label: 'কালো', colorHex: '#111827', order: 1 },
      { id: 'vtv-color-white', label: 'সাদা', colorHex: '#F8FAFC', order: 2 },
      { id: 'vtv-color-red', label: 'লাল', colorHex: '#DC2626', order: 3 },
      { id: 'vtv-color-blue', label: 'নীল', colorHex: '#2563EB', order: 4 },
      { id: 'vtv-color-green', label: 'সবুজ', colorHex: '#059669', order: 5 },
    ],
  },
  {
    id: 'vt-weight',
    name: 'ওজন',
    kind: 'measurement',
    unit: 'গ্রাম',
    isActive: true,
    isDefaultStarter: true,
    order: 3,
    values: [
      { id: 'vtv-weight-250g', label: '250', unit: 'গ্রাম', order: 1 },
      { id: 'vtv-weight-500g', label: '500', unit: 'গ্রাম', order: 2 },
      { id: 'vtv-weight-1kg', label: '1', unit: 'কেজি', order: 3 },
      { id: 'vtv-weight-2kg', label: '2', unit: 'কেজি', order: 4 },
    ],
  },
  {
    id: 'vt-volume',
    name: 'পরিমাণ',
    kind: 'measurement',
    unit: 'মিলি',
    isActive: true,
    isDefaultStarter: true,
    order: 4,
    values: [
      { id: 'vtv-vol-100ml', label: '100', unit: 'মিলি', order: 1 },
      { id: 'vtv-vol-250ml', label: '250', unit: 'মিলি', order: 2 },
      { id: 'vtv-vol-500ml', label: '500', unit: 'মিলি', order: 3 },
      { id: 'vtv-vol-1l', label: '1', unit: 'লিটার', order: 4 },
    ],
  },
  {
    id: 'vt-storage',
    name: 'স্টোরেজ',
    kind: 'text',
    isActive: true,
    isDefaultStarter: true,
    order: 5,
    values: [
      { id: 'vtv-storage-128', label: '8GB/128GB', order: 1 },
      { id: 'vtv-storage-256', label: '8GB/256GB', order: 2 },
    ],
  },
];

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function normalizeNumericDigits(raw: string): string {
  return String(raw || '').replace(/[০-৯]/g, (ch) => BN_TO_EN_DIGITS[ch] ?? ch);
}

const KNOWN_UNIT_PATTERN =
  /\s*(গ্রাম|কেজি|মিলি|লিটার|ইঞ্চি|সেমি|মিটার|ফুট|পিস|kg|gm|g|ml|ltr|l|cm|mm|m|in|ft|pcs)$/i;

export function splitMeasurementValueAndUnit(
  rawLabel: string,
  fallbackUnit?: string
): { label: string; unit?: string } {
  const trimmed = String(rawLabel || '').trim();
  if (!trimmed) return { label: '', unit: fallbackUnit };
  const match = trimmed.match(KNOWN_UNIT_PATTERN);
  if (match && match[1]) {
    const unitPart = match[1].trim();
    const numPart = trimmed.slice(0, match.index).trim();
    if (numPart) {
      return { label: numPart, unit: unitPart };
    }
  }
  return { label: trimmed, unit: fallbackUnit?.trim() || undefined };
}

export function formatVariantValueDisplay(
  val: { label: string; unit?: string } | string,
  typeUnit?: string,
  kind?: VariantTypeKind
): string {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return '';
    if (kind === 'measurement') {
      const parsed = splitMeasurementValueAndUnit(trimmed, typeUnit);
      return parsed.unit ? `${parsed.label} ${parsed.unit}` : parsed.label;
    }
    return trimmed;
  }

  const label = String(val?.label || '').trim();
  if (!label) return '';
  const unit = (val?.unit || typeUnit || '').trim();
  if (kind === 'measurement' && unit) {
    if (KNOWN_UNIT_PATTERN.test(label) || label.toLowerCase().endsWith(unit.toLowerCase())) {
      return label;
    }
    return `${label} ${unit}`;
  }
  if (val?.unit && !label.toLowerCase().endsWith(val.unit.toLowerCase())) {
    return `${label} ${val.unit}`;
  }
  return label;
}

function getUnitMultiplier(unit?: string): number {
  const u = String(unit || '').trim().toLowerCase();
  if (u === 'কেজি' || u === 'kg') return 1000;
  if (u === 'গ্রাম' || u === 'gm' || u === 'g') return 1;
  if (u === 'লিটার' || u === 'ltr' || u === 'l') return 1000;
  if (u === 'মিলি' || u === 'ml') return 1;
  if (u === 'মিটার' || u === 'm') return 100;
  if (u === 'সেমি' || u === 'cm') return 1;
  if (u === 'ফুট' || u === 'ft') return 12;
  if (u === 'ইঞ্চি' || u === 'in') return 1;
  return 1;
}

export function computeMeasurementSortScore(
  val: { label: string; unit?: string },
  typeUnit?: string
): number | null {
  const parsed = splitMeasurementValueAndUnit(val.label, val.unit || typeUnit);
  const normalized = normalizeNumericDigits(parsed.label).replace(/,/g, '');
  const num = parseFloat(normalized);
  if (!Number.isFinite(num)) return null;
  return num * getUnitMultiplier(parsed.unit);
}

export function sortMeasurementValuesNaturally(
  values: VariantLibraryValue[],
  typeUnit?: string
): VariantLibraryValue[] {
  return [...values]
    .sort((a, b) => {
      const scoreA = computeMeasurementSortScore(a, typeUnit);
      const scoreB = computeMeasurementSortScore(b, typeUnit);
      if (scoreA !== null && scoreB !== null && scoreA !== scoreB) {
        return scoreA - scoreB;
      }
      if (scoreA !== null && scoreB === null) return -1;
      if (scoreA === null && scoreB !== null) return 1;
      return (a.order ?? 0) - (b.order ?? 0);
    })
    .map((v, idx) => ({ ...v, order: idx + 1 }));
}

export function resolveVariantColorHex(name?: string, explicitHex?: string): string {
  if (explicitHex && /^#[0-9a-fA-F]{3,8}$/.test(explicitHex.trim())) {
    return explicitHex.trim();
  }
  const clean = String(name || '').trim().toLowerCase();
  if (!clean) return '#94A3B8';

  const lookup: Record<string, string> = {
    কালো: '#111827',
    black: '#111827',
    সাদা: '#F8FAFC',
    white: '#F8FAFC',
    লাল: '#DC2626',
    red: '#DC2626',
    নীল: '#2563EB',
    blue: '#2563EB',
    'নেভি ব্লু': '#1E3A8A',
    navy: '#1E3A8A',
    'navy blue': '#1E3A8A',
    সবুজ: '#059669',
    green: '#059669',
    হলুদ: '#EAB308',
    yellow: '#EAB308',
    কমলা: '#EA580C',
    orange: '#EA580C',
    গোলাপি: '#EC4899',
    pink: '#EC4899',
    বেগুনি: '#7C3AED',
    purple: '#7C3AED',
    ধূসর: '#64748B',
    grey: '#64748B',
    gray: '#64748B',
    বাদামী: '#92400E',
    brown: '#92400E',
    মেরুন: '#881337',
    maroon: '#881337',
    সোনালি: '#D97706',
    gold: '#D97706',
    golden: '#D97706',
    রূপালি: '#94A3B8',
    silver: '#94A3B8',
    টিল: '#0F766E',
    teal: '#0F766E',
    wine: '#722F37',
    ওয়াইন: '#722F37',
    ওয়াইন: '#722F37',
    'lite perple': '#C4B5FD',
    'light purple': '#C4B5FD',
    'lite purple': '#C4B5FD',
    lavender: '#C4B5FD',
    'lite wash': '#93C5FD',
    'light wash': '#93C5FD',
    'dark wash': '#1E3A5F',
    beige: '#D6C7AE',
    cream: '#FEF3C7',
    'off white': '#F5F5F0',
    olive: '#556B2F',
    sky: '#38BDF8',
    'sky blue': '#38BDF8',
    mint: '#6EE7B7',
    paste: '#99F6E4',
    peach: '#FDBA74',
    ash: '#9CA3AF',
    charcoal: '#374151',
    magenta: '#DB2777',
    mustard: '#CA8A04',
    rust: '#B45309',
    chocolate: '#5C3A21',
    coffee: '#6F4E37',
    indigo: '#4338CA',
    cyan: '#06B6D4',
    aqua: '#22D3EE',
  };

  if (lookup[clean]) return lookup[clean];
  for (const [k, hex] of Object.entries(lookup)) {
    if (clean.includes(k)) return hex;
  }
  return '#64748B';
}

export function normalizeTypeAliasKey(name?: string): string {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return '';
  if (n === 'size' || n === 'sizes' || n === 'সাইজ') return 'size';
  if (n === 'color' || n === 'colors' || n === 'colour' || n === 'colours' || n === 'কালার' || n === 'রং' || n === 'রঙ') {
    return 'color';
  }
  if (n === 'weight' || n === 'ওজন') return 'weight';
  if (n === 'volume' || n === 'পরিমাণ' || n === 'quantity') return 'volume';
  if (n === 'storage' || n === 'স্টোরেজ' || n === 'ram/rom') return 'storage';
  return n;
}

export function isColorAxis(axisOrName: { kind?: VariantTypeKind; typeName?: string } | string): boolean {
  if (typeof axisOrName === 'string') {
    return normalizeTypeAliasKey(axisOrName) === 'color';
  }
  return axisOrName.kind === 'color' || normalizeTypeAliasKey(axisOrName.typeName) === 'color';
}

export function isSizeAxis(axisOrName: { typeName?: string } | string): boolean {
  const name = typeof axisOrName === 'string' ? axisOrName : axisOrName.typeName;
  return normalizeTypeAliasKey(name) === 'size';
}

export function doesLibraryTypeMatchAxis(
  libraryType: Pick<VariantLibraryType, 'id' | 'name' | 'kind'>,
  axis: Pick<ProductVariantAxis, 'typeId' | 'typeName' | 'kind'>
): boolean {
  if (axis.typeId && libraryType.id && axis.typeId === libraryType.id) return true;
  const libAlias = normalizeTypeAliasKey(libraryType.name);
  const axisAlias = normalizeTypeAliasKey(axis.typeName);
  if (libAlias && axisAlias && libAlias === axisAlias) return true;
  if (libraryType.kind === 'color' && axis.kind === 'color') return true;
  return false;
}

function findMatchingLibraryType(
  rawName: string,
  libraryTypes?: VariantLibraryType[],
  fallbackKind?: VariantTypeKind
): VariantLibraryType | undefined {
  const list = libraryTypes && libraryTypes.length > 0 ? libraryTypes : DEFAULT_VARIANT_TYPES;
  const alias = normalizeTypeAliasKey(rawName);
  return list.find(
    (lt) =>
      normalizeTypeAliasKey(lt.name) === alias ||
      (fallbackKind === 'color' && lt.kind === 'color')
  );
}

/**
 * Resolves ONE unified variant schema for ANY product (modern `variationAxes`,
 * legacy `variants` rows with `size`/`color`, or legacy `colors`/`sizes`/`variations`).
 * Non-destructive: never mutates the input product.
 */
export function resolveProductVariantSchema(
  product: Product | null | undefined,
  libraryTypes?: VariantLibraryType[]
): {
  axes: ProductVariantAxis[];
  variants: ProductVariant[];
} {
  if (!product) return { axes: [], variants: [] };

  const libList = libraryTypes && libraryTypes.length > 0 ? libraryTypes : DEFAULT_VARIANT_TYPES;
  const rawVariants = Array.isArray(product.variants) ? product.variants : [];

  // 1. Modern unified product (`variationAxes` already persisted)
  if (Array.isArray(product.variationAxes) && product.variationAxes.length > 0) {
    const normalizedAxes: ProductVariantAxis[] = product.variationAxes
      .filter((ax) => ax && ax.typeName && Array.isArray(ax.values) && ax.values.length > 0)
      .map((ax) => {
        const libMatch = libList.find((lt) => doesLibraryTypeMatchAxis(lt, ax));
        const kind = ax.kind || libMatch?.kind || (isColorAxis(ax.typeName) ? 'color' : 'text');
        const unit = ax.unit || libMatch?.unit;
        const values: ProductVariantAxisValue[] = ax.values.map((v) => {
          const libVal = libMatch?.values.find(
            (lv) => formatVariantValueDisplay(lv, libMatch.unit, libMatch.kind).toLowerCase() === formatVariantValueDisplay(v, unit, kind).toLowerCase() || lv.label.toLowerCase() === v.label.toLowerCase()
          );
          const colorMatch =
            kind === 'color' && Array.isArray(product.colors)
              ? product.colors.find(
                  (c) => (c.name || c.colorName || '').trim().toLowerCase() === v.label.trim().toLowerCase()
                )
              : undefined;
          return {
            ...v,
            ...(v.labelBn || colorMatch?.nameBn ? { labelBn: v.labelBn || colorMatch?.nameBn } : {}),
            ...(v.labelEn || colorMatch?.nameEn ? { labelEn: v.labelEn || colorMatch?.nameEn } : {}),
            unit: v.unit || unit,
            colorHex:
              kind === 'color'
                ? resolveVariantColorHex(v.label, v.colorHex || colorMatch?.hexCode || colorMatch?.colorCode || libVal?.colorHex)
                : v.colorHex,
            imageUrl: v.imageUrl || colorMatch?.imageUrl,
          };
        });
        return {
          typeId: ax.typeId || libMatch?.id || `axis-${normalizeTypeAliasKey(ax.typeName)}`,
          typeName: ax.typeName,
          kind,
          unit,
          values,
        };
      });

    // Also merge any product.colorVariants entries not yet present in variationAxes
    if (Array.isArray(product.colorVariants) && product.colorVariants.length > 0) {
      let colorAxis = normalizedAxes.find((ax) => ax.kind === 'color' || isColorAxis(ax.typeName));
      const colorLib = findMatchingLibraryType('রং', libList, 'color');
      const extraColorValues: ProductVariantAxisValue[] = [];
      product.colorVariants.forEach((cv: any) => {
        const label = String(cv?.colorName || cv?.name || '').trim();
        if (!label) return;
        const exists = colorAxis?.values.some(
          (v) => v.label.trim().toLowerCase() === label.toLowerCase()
        ) || extraColorValues.some(
          (v) => v.label.trim().toLowerCase() === label.toLowerCase()
        );
        if (!exists) {
          extraColorValues.push({
            label,
            colorHex: resolveVariantColorHex(label, cv?.hexCode || cv?.colorCode),
            imageUrl: cv?.imageUrl || (Array.isArray(cv?.images) ? cv.images[0] : undefined),
          });
        }
      });
      if (extraColorValues.length > 0) {
        if (colorAxis) {
          colorAxis.values = [...colorAxis.values, ...extraColorValues];
        } else {
          normalizedAxes.push({
            typeId: colorLib?.id || 'vt-color',
            typeName: colorLib?.name || 'রং',
            kind: 'color',
            values: extraColorValues,
          });
        }
      }
    }

    const normalizedVariants: ProductVariant[] = rawVariants.map((v, idx) => {
      const attrs: Record<string, string> = { ...(v.attributes || {}) };
      if (Object.keys(attrs).length === 0) {
        normalizedAxes.forEach((ax) => {
          if (isColorAxis(ax) && v.color) attrs[ax.typeName] = v.color;
          else if (isSizeAxis(ax) && v.size) attrs[ax.typeName] = v.size;
        });
      }
      const labelFromAxes = normalizedAxes
        .map((ax) => attrs[ax.typeName])
        .filter(Boolean)
        .join(' · ');
      return {
        ...v,
        id: v.id || `var-${idx + 1}`,
        name: v.name || labelFromAxes || `Variant ${idx + 1}`,
        attributes: Object.keys(attrs).length > 0 ? attrs : v.attributes,
      };
    });

    return { axes: normalizedAxes, variants: normalizedVariants };
  }

  // 2. Migrate legacy Product (`colors`, `sizes`, `variations`, `variants`) seamlessly in memory
  const axesMap = new Map<string, ProductVariantAxis>();

  const ensureAxis = (
    typeName: string,
    kind: VariantTypeKind,
    preferredLib?: VariantLibraryType
  ): ProductVariantAxis => {
    const lib = preferredLib || findMatchingLibraryType(typeName, libList, kind);
    const resolvedId = lib?.id || `legacy-${normalizeTypeAliasKey(typeName)}`;
    const resolvedName = lib?.name || typeName;
    const key = normalizeTypeAliasKey(resolvedName);
    if (!axesMap.has(key)) {
      axesMap.set(key, {
        typeId: resolvedId,
        typeName: resolvedName,
        kind: lib?.kind || kind,
        unit: lib?.unit,
        values: [],
      });
    }
    return axesMap.get(key)!;
  };

  const addAxisValue = (axis: ProductVariantAxis, val: ProductVariantAxisValue) => {
    const fixedLabel = sanitizeProductTextTypos(val.label || '').trim();
    if (!fixedLabel) return;
    if (axis.kind === 'color' && isInvalidNumericColorName(fixedLabel)) return;
    const normalizedVal: ProductVariantAxisValue =
      fixedLabel !== val.label ? { ...val, label: fixedLabel } : val;
    const display = formatVariantValueDisplay(normalizedVal, axis.unit, axis.kind).toLowerCase();
    if (!display) return;
    const colorCanon = axis.kind === 'color' ? canonicalizeColorKey(fixedLabel) : '';
    const existing = axis.values.find((item) => {
      const itemDisp = formatVariantValueDisplay(item, axis.unit, axis.kind).toLowerCase();
      if (itemDisp === display) return true;
      if (axis.kind === 'color' && colorCanon && canonicalizeColorKey(item.label) === colorCanon) {
        return true;
      }
      return false;
    });
    if (!existing) {
      axis.values.push(normalizedVal);
    } else {
      if (normalizedVal.colorHex && !existing.colorHex) existing.colorHex = normalizedVal.colorHex;
      if (normalizedVal.imageUrl && !existing.imageUrl) existing.imageUrl = normalizedVal.imageUrl;
      if (normalizedVal.labelBn && !existing.labelBn) existing.labelBn = normalizedVal.labelBn;
      if (normalizedVal.labelEn && !existing.labelEn) existing.labelEn = normalizedVal.labelEn;
    }
  };

  // Legacy `colors`
  if (Array.isArray(product.colors) && product.colors.length > 0) {
    const colorAxis = ensureAxis('রং', 'color');
    product.colors.forEach((c: ColorVariation) => {
      const label = sanitizeProductTextTypos(String(c?.name || c?.colorName || '')).trim();
      if (!label || isInvalidNumericColorName(label)) return;
      addAxisValue(colorAxis, {
        label,
        ...(c.nameBn ? { labelBn: c.nameBn } : {}),
        ...(c.nameEn ? { labelEn: c.nameEn } : {}),
        colorHex: resolveVariantColorHex(label, c.hexCode || c.colorCode),
        imageUrl: c.imageUrl,
      });
    });
  }

  // Color variants (`colorVariants`)
  if (Array.isArray(product.colorVariants) && product.colorVariants.length > 0) {
    const colorAxis = ensureAxis('রং', 'color');
    product.colorVariants.forEach((cv: any) => {
      const label = sanitizeProductTextTypos(String(cv?.colorName || cv?.name || '')).trim();
      if (!label || isInvalidNumericColorName(label)) return;
      addAxisValue(colorAxis, {
        label,
        colorHex: resolveVariantColorHex(label, cv?.hexCode || cv?.colorCode),
        imageUrl: cv?.imageUrl || (Array.isArray(cv?.images) ? cv.images[0] : undefined),
      });
    });
  }

  // Legacy `sizes`
  if (Array.isArray(product.sizes) && product.sizes.length > 0) {
    const sizeAxis = ensureAxis('সাইজ', 'text');
    product.sizes.forEach((s) => {
      const label = String(s || '').trim();
      if (!label) return;
      addAxisValue(sizeAxis, { label });
    });
  }

  // Legacy `variations`
  if (Array.isArray(product.variations) && product.variations.length > 0) {
    product.variations.forEach((opt) => {
      if (!opt || !opt.name) return;
      const isColor = opt.type === 'color' || normalizeTypeAliasKey(opt.name) === 'color';
      const ax = ensureAxis(opt.name, isColor ? 'color' : 'text');
      if (Array.isArray(opt.colorItems) && opt.colorItems.length > 0) {
        opt.colorItems.forEach((ci) => {
          const label = String(ci.name || ci.colorName || '').trim();
          if (label) {
            addAxisValue(ax, {
              label,
              colorHex: resolveVariantColorHex(label, ci.hexCode || ci.colorCode),
              imageUrl: ci.imageUrl,
            });
          }
        });
      }
      const list = opt.options || opt.values || [];
      list.forEach((val) => {
        const label = String(val || '').trim();
        if (label) {
          addAxisValue(ax, {
            label,
            colorHex: ax.kind === 'color' ? resolveVariantColorHex(label) : undefined,
          });
        }
      });
    });
  }

  // Legacy `variants` rows
  const migratedVariants: ProductVariant[] = [];
  if (rawVariants.length > 0) {
    rawVariants.forEach((v, idx) => {
      const attrs: Record<string, string> = { ...(v.attributes || {}) };

      if (v.color && v.color.trim()) {
        const colorAxis = ensureAxis('রং', 'color');
        const cLabel = v.color.trim();
        addAxisValue(colorAxis, {
          label: cLabel,
          colorHex: resolveVariantColorHex(cLabel),
          imageUrl: v.image,
        });
        attrs[colorAxis.typeName] = cLabel;
      }

      if (v.size && v.size.trim()) {
        const sizeAxis = ensureAxis('সাইজ', 'text');
        const sLabel = v.size.trim();
        addAxisValue(sizeAxis, { label: sLabel });
        attrs[sizeAxis.typeName] = sLabel;
      }

      if (Object.keys(attrs).length === 0 && v.name && v.name.trim()) {
        const rawName = v.name.trim();
        const parts = rawName.split(/\s*[\/·|]\s*/).filter(Boolean);
        const existingAxes = Array.from(axesMap.values());
        if (parts.length > 1 && existingAxes.length >= parts.length) {
          parts.forEach((part, pIdx) => {
            const ax = existingAxes[pIdx];
            addAxisValue(ax, {
              label: part,
              colorHex: ax.kind === 'color' ? resolveVariantColorHex(part) : undefined,
            });
            attrs[ax.typeName] = part;
          });
        } else if (existingAxes.length === 1) {
          const ax = existingAxes[0];
          addAxisValue(ax, {
            label: rawName,
            colorHex: ax.kind === 'color' ? resolveVariantColorHex(rawName) : undefined,
          });
          attrs[ax.typeName] = rawName;
        } else {
          // Fallback generic single axis e.g. স্টোরেজ or ভ্যারিয়েন্ট
          const fallbackAxisName =
            rawName.toLowerCase().includes('gb') || rawName.toLowerCase().includes('tb')
              ? 'স্টোরেজ'
              : 'সাইজ';
          const ax = ensureAxis(fallbackAxisName, 'text');
          addAxisValue(ax, { label: rawName });
          attrs[ax.typeName] = rawName;
        }
      }

      migratedVariants.push({
        ...v,
        id: v.id || `var-${idx + 1}`,
        name: v.name || Object.values(attrs).join(' · ') || `Variant ${idx + 1}`,
        attributes: Object.keys(attrs).length > 0 ? attrs : undefined,
      });
    });
  }

  const axes = Array.from(axesMap.values()).filter((ax) => ax.values.length > 0);
  return { axes, variants: migratedVariants };
}

/**
 * Returns true if the product defines any selectable variant (colour, size,
 * measurement, custom variation axis, or variant rows) that the customer must
 * choose on the product detail page before adding to cart or ordering.
 */
export function doesProductHaveVariants(
  product: Product | null | undefined,
  libraryTypes?: VariantLibraryType[]
): boolean {
  if (!product) return false;
  const schema = resolveProductVariantSchema(product, libraryTypes);
  if (schema.axes.some((ax) => Array.isArray(ax.values) && ax.values.length > 0)) {
    return true;
  }
  if (schema.variants.length > 0) {
    return true;
  }
  if (
    Array.isArray(product.colorVariants) &&
    product.colorVariants.some((cv: any) => Boolean(cv && (cv.colorName || cv.name)))
  ) {
    return true;
  }
  return false;
}

function normalizeVariantValueToken(
  val: { label: string; unit?: string } | string,
  typeUnit?: string,
  kind?: VariantTypeKind
): string {
  return formatVariantValueDisplay(val, typeUnit, kind)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function doesValueCandidateMatchLibraryValue(
  candidate: { label: string; unit?: string } | string,
  axisUnit: string | undefined,
  axisKind: VariantTypeKind | undefined,
  libraryValue: VariantLibraryValue,
  libraryType: VariantLibraryType
): boolean {
  const targetDisplay = normalizeVariantValueToken(libraryValue, libraryType.unit, libraryType.kind);
  const targetRaw = String(libraryValue.label || '').trim().toLowerCase();
  const candDisplay = normalizeVariantValueToken(
    candidate,
    axisUnit || libraryType.unit,
    axisKind || libraryType.kind
  );
  const candRaw = (typeof candidate === 'string' ? candidate : candidate.label || '')
    .trim()
    .toLowerCase();

  if (targetDisplay && candDisplay && targetDisplay === candDisplay) return true;
  if (libraryType.kind !== 'measurement' && targetRaw && candRaw && targetRaw === candRaw) {
    return true;
  }
  if (
    (libraryType.kind === 'color' || axisKind === 'color') &&
    targetRaw &&
    candRaw &&
    canonicalizeColorKey(targetRaw) === canonicalizeColorKey(candRaw)
  ) {
    return true;
  }
  return false;
}

/**
 * Returns all products in the catalog currently using a given VariantLibraryType.
 */
export function getProductsUsingVariantType(
  libraryType: VariantLibraryType,
  products: Product[],
  allLibraryTypes?: VariantLibraryType[]
): Product[] {
  if (!libraryType || !Array.isArray(products)) return [];
  return products.filter((product) => {
    if (!product || (product as any).isDeleted) return false;
    const schema = resolveProductVariantSchema(product, allLibraryTypes);
    return schema.axes.some((ax) => doesLibraryTypeMatchAxis(libraryType, ax));
  });
}

/**
 * Counts how many products in the catalog currently use a given VariantLibraryType.
 * Used live by Variants Library page ("Nটি পণ্যে ব্যবহৃত") & delete protection.
 */
export function countProductsUsingVariantType(
  libraryType: VariantLibraryType,
  products: Product[],
  allLibraryTypes?: VariantLibraryType[]
): number {
  return getProductsUsingVariantType(libraryType, products, allLibraryTypes).length;
}

/**
 * Checks whether a single product uses a specific value of a given VariantLibraryType.
 */
export function doesProductUseVariantValue(
  product: Product | null | undefined,
  libraryType: VariantLibraryType,
  libraryValue: VariantLibraryValue,
  allLibraryTypes?: VariantLibraryType[]
): boolean {
  if (!product || (product as any).isDeleted || !libraryType || !libraryValue) return false;
  const schema = resolveProductVariantSchema(product, allLibraryTypes);

  for (const ax of schema.axes) {
    if (!doesLibraryTypeMatchAxis(libraryType, ax)) continue;
    if (
      ax.values.some((axVal) =>
        doesValueCandidateMatchLibraryValue(axVal, ax.unit, ax.kind, libraryValue, libraryType)
      )
    ) {
      return true;
    }
  }

  // Also check explicit variant combination rows in case an axis omitted a value
  for (const v of schema.variants) {
    if (v.attributes) {
      for (const [attrKey, attrVal] of Object.entries(v.attributes)) {
        if (
          doesLibraryTypeMatchAxis(libraryType, {
            typeId: '',
            typeName: attrKey,
            kind: isColorAxis(attrKey) ? 'color' : 'text',
          }) &&
          doesValueCandidateMatchLibraryValue(attrVal, libraryType.unit, libraryType.kind, libraryValue, libraryType)
        ) {
          return true;
        }
      }
    }
    if (
      libraryType.kind === 'color' &&
      v.color &&
      doesValueCandidateMatchLibraryValue(v.color, libraryType.unit, 'color', libraryValue, libraryType)
    ) {
      return true;
    }
    if (
      isSizeAxis(libraryType.name) &&
      v.size &&
      doesValueCandidateMatchLibraryValue(v.size, libraryType.unit, 'text', libraryValue, libraryType)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Returns all products using a specific value within a VariantLibraryType.
 */
export function getProductsUsingVariantValue(
  libraryType: VariantLibraryType,
  libraryValue: VariantLibraryValue,
  products: Product[],
  allLibraryTypes?: VariantLibraryType[]
): Product[] {
  if (!libraryType || !libraryValue || !Array.isArray(products)) return [];
  return products.filter((p) =>
    doesProductUseVariantValue(p, libraryType, libraryValue, allLibraryTypes)
  );
}

/**
 * Counts how many products use a specific value within a VariantLibraryType.
 */
export function countProductsUsingVariantValue(
  libraryType: VariantLibraryType,
  libraryValue: VariantLibraryValue,
  products: Product[],
  allLibraryTypes?: VariantLibraryType[]
): number {
  return getProductsUsingVariantValue(libraryType, libraryValue, products, allLibraryTypes).length;
}

function makeLearnedValueSlug(raw: string): string {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\u0980-\u09ff-]/g, '');
  return clean || 'val';
}

/**
 * Single Source of Truth Registry Merger:
 * Combines the stored VariantLibraryType registry with all variant axes and values
 * actually used across the live product catalog (`products`).
 * - Preserves all existing registry types and values (including 0-used values untouched).
 * - Never renames or translates product values — learns them verbatim (e.g. Black, Wine, Teal,
 *   Lite perple, lite wash) so the Variants tab shows every real value with its true used-count
 *   and the Product Editor picker exposes the same unified registry.
 */
export function mergeVariantLibraryWithProducts(
  libraryTypes: VariantLibraryType[] | undefined,
  products: Product[] | undefined
): VariantLibraryType[] {
  const baseSource =
    Array.isArray(libraryTypes) && libraryTypes.length > 0
      ? libraryTypes
      : DEFAULT_VARIANT_TYPES;

  // Deep-clone types & values so we never mutate caller state
  const merged: VariantLibraryType[] = baseSource.map((vt, idx) => ({
    ...vt,
    order: vt.order ?? idx + 1,
    values: Array.isArray(vt.values) ? vt.values.map((v) => ({ ...v })) : [],
  }));

  if (!Array.isArray(products) || products.length === 0) {
    return merged.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  }

  for (const product of products) {
    if (!product || (product as any).isDeleted) continue;
    const schema = resolveProductVariantSchema(product, merged);

    for (const axis of schema.axes) {
      if (!axis || !axis.typeName || !Array.isArray(axis.values) || axis.values.length === 0) {
        continue;
      }

      let targetType = merged.find((lt) => doesLibraryTypeMatchAxis(lt, axis));
      if (!targetType) {
        const nextOrder = merged.reduce((m, t) => Math.max(m, t.order ?? 0), 0) + 1;
        targetType = {
          id: axis.typeId || `vt-learned-${makeLearnedValueSlug(axis.typeName)}`,
          name: axis.typeName,
          kind: axis.kind || (isColorAxis(axis.typeName) ? 'color' : 'text'),
          ...(axis.unit ? { unit: axis.unit } : {}),
          isActive: true,
          isDefaultStarter: false,
          order: nextOrder,
          values: [],
        };
        merged.push(targetType);
      }

      for (const axVal of axis.values) {
        const rawLabel = sanitizeProductTextTypos(String(axVal?.label || '')).trim();
        if (!rawLabel) continue;
        if (targetType.kind === 'color' && isInvalidNumericColorName(rawLabel)) continue;

        const alreadyPresent = targetType.values.some((lv) =>
          doesValueCandidateMatchLibraryValue(
            { ...axVal, label: rawLabel },
            axis.unit,
            axis.kind,
            lv,
            targetType!
          )
        );
        if (alreadyPresent) continue;

        const parsedMeasurement =
          targetType.kind === 'measurement'
            ? splitMeasurementValueAndUnit(rawLabel, axVal.unit || axis.unit || targetType.unit)
            : null;
        const learnedLabel = parsedMeasurement ? parsedMeasurement.label : rawLabel;
        const learnedUnit = parsedMeasurement?.unit || axVal.unit || undefined;
        const learnedHex =
          targetType.kind === 'color'
            ? resolveVariantColorHex(learnedLabel, axVal.colorHex)
            : undefined;

        const nextValOrder = targetType.values.length + 1;
        const baseId = `vtv-learned-${targetType.id}-${makeLearnedValueSlug(
          learnedUnit ? `${learnedLabel}-${learnedUnit}` : learnedLabel
        )}`;
        const uniqueId = targetType.values.some((v) => v.id === baseId)
          ? `${baseId}-${nextValOrder}`
          : baseId;

        targetType.values.push({
          id: uniqueId,
          label: learnedLabel,
          ...(learnedUnit ? { unit: learnedUnit } : {}),
          ...(learnedHex ? { colorHex: learnedHex } : {}),
          order: nextValOrder,
        });
      }

      if (targetType.kind === 'measurement') {
        targetType.values = sortMeasurementValuesNaturally(targetType.values, targetType.unit);
      }
    }
  }

  return merged.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
}

/**
 * Non-destructively returns an updated Product with a removed variant value stripped from
 * its axes, variant rows, and legacy arrays (`colors`, `sizes`, `variations`).
 * Returns null if the product does not use the value.
 */
export function removeVariantValueFromProduct(
  product: Product,
  libraryType: VariantLibraryType,
  libraryValue: VariantLibraryValue,
  allLibraryTypes?: VariantLibraryType[]
): Product | null {
  if (!doesProductUseVariantValue(product, libraryType, libraryValue, allLibraryTypes)) {
    return null;
  }

  const next: Product = { ...product };

  if (Array.isArray(product.variationAxes)) {
    next.variationAxes = product.variationAxes
      .map((ax) => {
        if (!doesLibraryTypeMatchAxis(libraryType, ax)) return ax;
        return {
          ...ax,
          values: ax.values.filter(
            (v) => !doesValueCandidateMatchLibraryValue(v, ax.unit, ax.kind, libraryValue, libraryType)
          ),
        };
      })
      .filter((ax) => ax.values.length > 0);
  }

  if (Array.isArray(product.variants)) {
    next.variants = product.variants.filter((v) => {
      if (v.attributes) {
        for (const [k, val] of Object.entries(v.attributes)) {
          if (
            doesLibraryTypeMatchAxis(libraryType, {
              typeId: '',
              typeName: k,
              kind: isColorAxis(k) ? 'color' : 'text',
            }) &&
            doesValueCandidateMatchLibraryValue(val, libraryType.unit, libraryType.kind, libraryValue, libraryType)
          ) {
            return false;
          }
        }
      }
      if (
        libraryType.kind === 'color' &&
        v.color &&
        doesValueCandidateMatchLibraryValue(v.color, libraryType.unit, 'color', libraryValue, libraryType)
      ) {
        return false;
      }
      if (
        isSizeAxis(libraryType.name) &&
        v.size &&
        doesValueCandidateMatchLibraryValue(v.size, libraryType.unit, 'text', libraryValue, libraryType)
      ) {
        return false;
      }
      return true;
    });
  }

  if (libraryType.kind === 'color' && Array.isArray(product.colors)) {
    next.colors = product.colors.filter((c) => {
      const lbl = String(c?.name || c?.colorName || '');
      return !doesValueCandidateMatchLibraryValue(lbl, libraryType.unit, 'color', libraryValue, libraryType);
    });
  }

  if (isSizeAxis(libraryType.name) && Array.isArray(product.sizes)) {
    next.sizes = product.sizes.filter(
      (s) => !doesValueCandidateMatchLibraryValue(s, libraryType.unit, 'text', libraryValue, libraryType)
    );
  }

  if (Array.isArray(product.variations)) {
    next.variations = product.variations
      .map((opt) => {
        if (
          !doesLibraryTypeMatchAxis(libraryType, {
            typeId: '',
            typeName: opt.name,
            kind: opt.type === 'color' ? 'color' : 'text',
          })
        ) {
          return opt;
        }
        return {
          ...opt,
          options: Array.isArray(opt.options)
            ? opt.options.filter(
                (o) => !doesValueCandidateMatchLibraryValue(o, libraryType.unit, libraryType.kind, libraryValue, libraryType)
              )
            : opt.options,
          values: Array.isArray(opt.values)
            ? opt.values.filter(
                (o) => !doesValueCandidateMatchLibraryValue(o, libraryType.unit, libraryType.kind, libraryValue, libraryType)
              )
            : opt.values,
          colorItems: Array.isArray(opt.colorItems)
            ? opt.colorItems.filter((ci) => {
                const lbl = String(ci?.name || ci?.colorName || '');
                return !doesValueCandidateMatchLibraryValue(lbl, libraryType.unit, 'color', libraryValue, libraryType);
              })
            : opt.colorItems,
        };
      })
      .filter((opt) => {
        const count =
          (opt.options?.length || 0) + (opt.values?.length || 0) + (opt.colorItems?.length || 0);
        return count > 0;
      });
  }

  return next;
}

export interface EditorCombinationDraft {
  id: string;
  label: string;
  attributes: Record<string, string>;
  priceOverride: string;
  stock: string;
  sku: string;
  image?: string;
  manualOutOfStock?: boolean;
}

function buildAttributeSignature(attributes: Record<string, string>): string {
  return Object.entries(attributes)
    .map(([k, v]) => `${normalizeTypeAliasKey(k)}=${String(v || '').trim().toLowerCase()}`)
    .sort()
    .join('|');
}

/**
 * Generates a clean flat list of combinations for ticked axes/values inside Product Editor.
 * Preserves existing priceOverride, stock, id, and sku wherever combinations already exist.
 */
export function generateVariantCombinations(
  selectedAxes: ProductVariantAxis[],
  existingRows: EditorCombinationDraft[],
  defaultRowStock = ''
): EditorCombinationDraft[] {
  const nonEmptyAxes = selectedAxes.filter((ax) => ax.values.length > 0);
  if (nonEmptyAxes.length === 0) return [];

  let combos: Array<Record<string, string>> = [{}];
  for (const axis of nonEmptyAxes) {
    const nextCombos: Array<Record<string, string>> = [];
    for (const prevMap of combos) {
      for (const val of axis.values) {
        const formattedVal = formatVariantValueDisplay(val, axis.unit, axis.kind);
        if (!formattedVal) continue;
        nextCombos.push({
          ...prevMap,
          [axis.typeName]: formattedVal,
        });
      }
    }
    combos = nextCombos;
  }

  const byAttrSig = new Map<string, EditorCombinationDraft>();
  const byLabelLower = new Map<string, EditorCombinationDraft>();

  existingRows.forEach((row) => {
    const sig = buildAttributeSignature(row.attributes || {});
    if (sig) byAttrSig.set(sig, row);
    if (row.label) byLabelLower.set(row.label.trim().toLowerCase(), row);
  });

  return combos.map((attrs, idx) => {
    const label = nonEmptyAxes
      .map((ax) => attrs[ax.typeName])
      .filter(Boolean)
      .join(' · ');

    const sig = buildAttributeSignature(attrs);
    const matched =
      (sig ? byAttrSig.get(sig) : undefined) ||
      byLabelLower.get(label.toLowerCase()) ||
      // Try partial/subset match when a user adds a second axis onto an existing single-axis row
      (existingRows.length > 0 && idx < existingRows.length && Object.keys(existingRows[idx].attributes || {}).length < nonEmptyAxes.length
        ? existingRows.find((r) =>
            Object.entries(r.attributes || {}).every(([k, v]) => attrs[k] === v)
          )
        : undefined);

    return {
      id: matched?.id || `var-${Date.now()}-${idx + 1}`,
      label,
      attributes: attrs,
      priceOverride: matched?.priceOverride ?? '',
      stock: matched?.stock ?? defaultRowStock,
      sku: matched?.sku ?? '',
      image: matched?.image,
      ...(matched?.manualOutOfStock ? { manualOutOfStock: true } : {}),
    };
  });
}

function doesVariantMatchSelections(
  variant: ProductVariant,
  selections: Record<string, string>,
  axes: ProductVariantAxis[]
): boolean {
  const activeSelections = Object.entries(selections).filter(([, val]) => Boolean(val && val.trim()));
  if (activeSelections.length === 0) return false;

  const normToken = (raw?: string) =>
    canonicalizeColorKey(sanitizeProductTextTypos(String(raw || '')).trim().toLowerCase());

  const vAttrs = variant.attributes || {};
  const vNameLower = normToken(variant.name);
  const vTokens = String(variant.name || '')
    .split(/\s*[·\/|]\s*/)
    .map((t) => normToken(t))
    .filter(Boolean);

  return activeSelections.every(([axisName, selectedVal]) => {
    const selLower = normToken(selectedVal);

    // 1. Check structured attributes map (supporting alias match on key)
    if (vAttrs[axisName] !== undefined) {
      return normToken(vAttrs[axisName]) === selLower;
    }
    const targetAlias = normalizeTypeAliasKey(axisName);
    for (const [attrKey, attrVal] of Object.entries(vAttrs)) {
      if (normalizeTypeAliasKey(attrKey) === targetAlias) {
        return normToken(String(attrVal || '')) === selLower;
      }
    }

    // 2. Check legacy size / color fields
    const axisObj = axes.find((a) => a.typeName === axisName);
    if ((axisObj ? isColorAxis(axisObj) : isColorAxis(axisName)) && variant.color) {
      return normToken(variant.color) === selLower;
    }
    if ((axisObj ? isSizeAxis(axisObj) : isSizeAxis(axisName)) && variant.size) {
      return normToken(variant.size) === selLower;
    }

    // 3. Fallback token match on variant name
    return vNameLower === selLower || vTokens.includes(selLower);
  });
}

/**
 * Storefront & Admin exact variant matcher given user selections (`{ [axisName]: formattedValue }`).
 */
export function findMatchingProductVariant(
  product: Product | null | undefined,
  selections: Record<string, string>,
  libraryTypes?: VariantLibraryType[]
): {
  axes: ProductVariantAxis[];
  variants: ProductVariant[];
  matchedVariant: ProductVariant | null;
  allRequiredAxesSelected: boolean;
  effectivePrice: number;
  effectiveOriginalPrice: number;
  effectiveStock: number;
  effectiveTrackedStock: number | null;
  isMatchedVariantUntracked: boolean;
  isMatchedVariantUnavailable: boolean;
  effectiveSku: string;
} {
  if (!product) {
    return {
      axes: [],
      variants: [],
      matchedVariant: null,
      allRequiredAxesSelected: true,
      effectivePrice: 0,
      effectiveOriginalPrice: 0,
      effectiveStock: 0,
      effectiveTrackedStock: 0,
      isMatchedVariantUntracked: false,
      isMatchedVariantUnavailable: true,
      effectiveSku: '',
    };
  }

  const { axes, variants } = resolveProductVariantSchema(product, libraryTypes);
  const allRequiredAxesSelected =
    axes.length === 0 || axes.every((ax) => Boolean(selections[ax.typeName]?.trim()));

  let matchedVariant: ProductVariant | null = null;
  if (variants.length > 0 && Object.values(selections).some((v) => Boolean(v?.trim()))) {
    if (allRequiredAxesSelected) {
      matchedVariant =
        variants.find((v) => doesVariantMatchSelections(v, selections, axes)) || null;
    } else if (axes.length === 1) {
      matchedVariant =
        variants.find((v) => doesVariantMatchSelections(v, selections, axes)) || null;
    }
  }

  let effectivePrice = Number(product.price) || 0;
  let effectiveOriginalPrice = Number(product.originalPrice) || effectivePrice;

  if (matchedVariant) {
    if (typeof matchedVariant.priceOverride === 'number' && matchedVariant.priceOverride > 0) {
      effectivePrice = matchedVariant.priceOverride;
      if (effectiveOriginalPrice > 0 && effectiveOriginalPrice <= effectivePrice) {
        effectiveOriginalPrice = effectivePrice;
      }
    } else if (typeof matchedVariant.priceModifier === 'number' && matchedVariant.priceModifier !== 0) {
      effectivePrice = Math.max(1, effectivePrice + matchedVariant.priceModifier);
      effectiveOriginalPrice = Math.max(1, effectiveOriginalPrice + matchedVariant.priceModifier);
    }
  }

  const matchedIsTracked = Boolean(
    matchedVariant && typeof matchedVariant.stock === 'number' && Number.isFinite(matchedVariant.stock)
  );
  const isMatchedVariantUntracked = Boolean(
    matchedVariant
      ? !matchedIsTracked
      : variants.length > 0
      ? variants.every((v) => !(typeof v.stock === 'number' && Number.isFinite(v.stock)))
      : product.stock === null || product.stock === undefined
  );

  const isMatchedVariantUnavailable = (() => {
    if (product.isPreOrder) return false;
    if (product.manualOutOfStock) return true;
    if (matchedVariant) {
      if (matchedVariant.manualOutOfStock) return true;
      if (!matchedIsTracked) return false;
      return Math.round(matchedVariant.stock as number) <= 0;
    }
    if (variants.length > 0 && allRequiredAxesSelected && axes.length > 0) {
      // Selected combination doesn't exist in explicit variants
      return true;
    }
    if (variants.length > 0) {
      return variants.every((v) => {
        if (v.manualOutOfStock) return true;
        const tracked = typeof v.stock === 'number' && Number.isFinite(v.stock);
        return tracked ? Math.round(v.stock as number) <= 0 : false;
      });
    }
    if (product.stock === null || product.stock === undefined) return false;
    return getAuthoritativeProductStock(product) <= 0;
  })();

  const effectiveTrackedStock: number | null = (() => {
    if (product.isPreOrder) return null;
    if (product.manualOutOfStock) return 0;
    if (matchedVariant) {
      if (matchedVariant.manualOutOfStock) return 0;
      return matchedIsTracked ? Math.max(0, Math.round(matchedVariant.stock as number)) : null;
    }
    if (variants.length > 0) {
      if (variants.some((v) => !v.manualOutOfStock && !(typeof v.stock === 'number' && Number.isFinite(v.stock)))) {
        return null;
      }
      return variants.reduce((sum, v) => {
        if (v.manualOutOfStock) return sum;
        const tracked = typeof v.stock === 'number' && Number.isFinite(v.stock);
        return sum + (tracked ? Math.max(0, Math.round(v.stock as number)) : 0);
      }, 0);
    }
    if (product.stock === null || product.stock === undefined) return null;
    return getAuthoritativeProductStock(product);
  })();

  const effectiveStock =
    matchedVariant && matchedIsTracked
      ? Math.max(0, Math.round(matchedVariant.stock as number))
      : variants.length > 0 && !matchedVariant
      ? variants.reduce(
          (sum, v) =>
            sum +
            (typeof v.stock === 'number' && Number.isFinite(v.stock) && v.stock > 0
              ? Math.round(v.stock)
              : 0),
          0
        )
      : getAuthoritativeProductStock(product);

  const effectiveSku = matchedVariant?.sku || product.sku || '';

  return {
    axes,
    variants,
    matchedVariant,
    allRequiredAxesSelected,
    effectivePrice,
    effectiveOriginalPrice,
    effectiveStock,
    effectiveTrackedStock,
    isMatchedVariantUntracked,
    isMatchedVariantUnavailable,
    effectiveSku,
  };
}

/**
 * Determines if a candidate option value on an axis is unavailable on the storefront:
 * - Pre-order products -> never out of stock (`false`).
 * - Whole-product manual stock-out -> always `true`.
 * - Untracked variation stock (`null` / `undefined`) -> NEVER out of stock unless `manualOutOfStock: true`.
 * - Tracked variation stock -> out of stock ONLY when `<= 0` (or `manualOutOfStock: true`).
 * - Returns true if NO variant matching `(current other selections + this candidate)` is orderable.
 */
export function isVariantChoiceOutOfStock(
  product: Product | null | undefined,
  axisName: string,
  candidateValueDisplay: string,
  currentSelections: Record<string, string>,
  libraryTypes?: VariantLibraryType[]
): boolean {
  if (!product) return false;
  if (product.isPreOrder) return false;
  if (product.manualOutOfStock) return true;

  const { axes, variants } = resolveProductVariantSchema(product, libraryTypes);
  if (variants.length === 0) {
    if (product.stock === null || product.stock === undefined) return false;
    return (Number(product.stock) || 0) <= 0;
  }

  // Test candidate combined with other currently selected axes (if any)
  const testSelections: Record<string, string> = {};
  for (const [k, v] of Object.entries(currentSelections)) {
    if (k !== axisName && v && v.trim()) {
      testSelections[k] = v;
    }
  }
  testSelections[axisName] = candidateValueDisplay;

  const matchingVariants = variants.filter((v) =>
    doesVariantMatchSelections(v, testSelections, axes)
  );

  // If no variant exists for the full partial combination:
  if (matchingVariants.length === 0) {
    const anyForCandidate = variants.filter((v) =>
      doesVariantMatchSelections(v, { [axisName]: candidateValueDisplay }, axes)
    );
    if (anyForCandidate.length === 0) {
      return false;
    }
    return true;
  }

  return matchingVariants.every((v) => {
    if (v.manualOutOfStock) return true;
    const isTracked = typeof v.stock === 'number' && Number.isFinite(v.stock);
    if (!isTracked) return false;
    return Math.round(v.stock as number) <= 0;
  });
}

/**
 * Formats an OrderItem's variant cleanly without duplicating color/size + variant string.
 */
export function formatOrderItemVariantLabel(item: Partial<OrderItem> | null | undefined): string {
  if (!item) return '';
  if (item.variant && item.variant.trim()) {
    return item.variant.trim();
  }
  if (item.variantAttributes && Object.keys(item.variantAttributes).length > 0) {
    return Object.values(item.variantAttributes).filter(Boolean).join(' · ');
  }
  const fallback = [item.selectedColor, item.selectedSize, item.selectedVariation]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim());
  return Array.from(new Set(fallback)).join(' · ');
}

/**
 * Matches an OrderItem against a Product's `ProductVariant[]` safely across both
 * new (`"XL · লাল · 1 কেজি"`, `variantId`, `variantAttributes`) and legacy (`"Black / XL"`) formats.
 */
export function findMatchingVariantIndexForOrderItem(
  variants: ProductVariant[] | undefined,
  item: {
    variant?: string;
    variantId?: string;
    variantAttributes?: Record<string, string>;
    selectedColor?: string;
    selectedSize?: string;
    selectedVariation?: string;
  }
): number {
  if (!Array.isArray(variants) || variants.length === 0) return -1;

  if (item.variantId) {
    const byId = variants.findIndex((v) => v.id === item.variantId);
    if (byId !== -1) return byId;
  }

  if (item.variantAttributes && Object.keys(item.variantAttributes).length > 0) {
    const targetSig = buildAttributeSignature(item.variantAttributes);
    const byAttrs = variants.findIndex(
      (v) => v.attributes && buildAttributeSignature(v.attributes) === targetSig
    );
    if (byAttrs !== -1) return byAttrs;
  }

  const norm = (s?: string) =>
    String(s || '')
      .trim()
      .split(/\s*[·\/|]\s*/)
      .map((part) => canonicalizeColorKey(sanitizeProductTextTypos(part).trim().toLowerCase()))
      .filter(Boolean)
      .join(' · ');

  const candidates = [
    item.variant,
    item.selectedVariation,
    item.selectedColor && item.selectedSize ? `${item.selectedColor} · ${item.selectedSize}` : undefined,
    item.selectedColor && item.selectedSize ? `${item.selectedColor} / ${item.selectedSize}` : undefined,
    item.selectedColor,
    item.selectedSize,
  ]
    .map(norm)
    .filter(Boolean);

  if (candidates.length === 0) return -1;

  // Exact normalized match first
  const exactIdx = variants.findIndex((v) => {
    const vn = norm(v.name);
    const vsku = String(v.sku || '').trim().toLowerCase();
    return candidates.some((c) => vn === c || vsku === c);
  });
  if (exactIdx !== -1) return exactIdx;

  // Fallback token-order-insensitive match (e.g. "XL · লাল" vs "লাল / XL" or "Light Purple" vs "Lite perple")
  return variants.findIndex((v) => {
    const vTokens = new Set(
      [
        ...norm(v.name).split(' · '),
        norm(v.color),
        norm(v.size),
        ...Object.values(v.attributes || {}).map((val) => norm(val)),
      ].filter(Boolean)
    );
    return candidates.some((c) => {
      const cTokens = c.split(' · ').filter(Boolean);
      return cTokens.length > 0 && cTokens.every((t) => vTokens.has(t));
    });
  });
}
