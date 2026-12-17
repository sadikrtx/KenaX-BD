import type { ProductVariantAxis, ProductVariantAxisValue } from '../../../types/index.ts';
import {
  autoFillBilingualColor,
  GENERAL_COLOR_BN,
  GENERAL_COLOR_EN,
  getColorSkuToken,
  isGeneralColorLabel,
  lookupBilingualColor,
} from '../../../utils/colorBilingual.ts';
import {
  type EditorCombinationDraft,
  formatVariantValueDisplay,
  isColorAxis,
  isSizeAxis,
  resolveVariantColorHex,
} from '../../../utils/variantSystem.ts';

export const STANDARD_SIZE_CHIPS = ['S', 'M', 'L', 'XL', 'XXL'] as const;

export interface MatrixVariantRow {
  id: string;
  size: string;
  stock: string; // '' = stock not tracked for this variation
  priceOverride: string;
  sku: string;
  skuManuallyEdited?: boolean;
  /** Owner manual "স্টক আউট দেখান" toggle (independent of stock number) */
  manualOutOfStock?: boolean;
  /** Any non-color/non-size attribute pairs preserved from existing multi-axis products */
  extraAttributes?: Record<string, string>;
  /** Preserved variant-specific image if different from group image */
  image?: string;
}

export interface MatrixColorGroup {
  key: string;
  /** The exact token written into variant.attributes['রং'] / variant.color so existing variants never break */
  canonicalLabel: string;
  nameBn: string;
  nameEn: string;
  colorHex: string;
  imageUrl?: string;
  /** True only for legacy variants that had no colour axis */
  isGeneral?: boolean;
  rows: MatrixVariantRow[];
}

export interface HydratedVariationMatrix {
  groups: MatrixColorGroup[];
  colorAxisMeta: { typeId: string; typeName: string };
  sizeAxisMeta: { typeId: string; typeName: string };
  extraAxes: ProductVariantAxis[];
  customSizes: string[];
}

function normalizeKey(value: string): string {
  return String(value || '').trim().toLowerCase();
}

export function sanitizeSkuPart(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 6);
  return cleaned || 'OPT';
}

export function generateMatrixVariantSku(
  baseProductSku: string,
  colorLabel: string,
  colorEn: string,
  size: string,
  usedSkus?: Set<string>
): string {
  const base = String(baseProductSku || 'KX')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '')
    .slice(0, 18) || 'KX';
  const colorPart = getColorSkuToken(colorLabel, colorEn);
  const sizePart = size ? sanitizeSkuPart(size) : 'STD';

  const candidate = isGeneralColorLabel(colorLabel)
    ? `${base}-${sizePart}`
    : `${base}-${colorPart}-${sizePart}`;

  if (!usedSkus || !usedSkus.has(candidate.toLowerCase())) {
    return candidate;
  }

  for (let n = 2; n < 100; n++) {
    const numbered = `${candidate}-${n}`;
    if (!usedSkus.has(numbered.toLowerCase())) {
      return numbered;
    }
  }
  return `${candidate}-${Date.now().toString().slice(-3)}`;
}

/**
 * Losslessly hydrates the colour-grouped variation matrix from ProductEditorFormState.
 * - Existing variants retain exact id, sku, stock, priceOverride, image, and extraAttributes.
 * - Legacy variants with no colour group cleanly under "সাধারণ" (isGeneral: true).
 * - Preserves non-colour/non-size extra axes if any exist.
 */
export function hydrateMatrixFromForm(params: {
  variationAxes: ProductVariantAxis[];
  variants: EditorCombinationDraft[];
  baseSku?: string;
}): HydratedVariationMatrix {
  const { variationAxes = [], variants = [], baseSku = 'KX' } = params;

  const colorAx = variationAxes.find((ax) => isColorAxis(ax));
  const sizeAx = variationAxes.find((ax) => isSizeAxis(ax));
  const extraAxes = variationAxes.filter((ax) => ax !== colorAx && ax !== sizeAx);

  const colorAxisMeta = {
    typeId: colorAx?.typeId || 'vt-color',
    typeName: colorAx?.typeName || 'রং',
  };
  const sizeAxisMeta = {
    typeId: sizeAx?.typeId || 'vt-size',
    typeName: sizeAx?.typeName || 'সাইজ',
  };

  const groupsByKey = new Map<string, MatrixColorGroup>();
  const customSizesSet = new Set<string>();
  const standardLower = new Set(STANDARD_SIZE_CHIPS.map((s) => s.toLowerCase()));

  const recordSizeIfCustom = (sz: string) => {
    const clean = sz.trim();
    if (!clean) return;
    if (!standardLower.has(clean.toLowerCase())) {
      customSizesSet.add(clean);
    }
  };

  const ensureGroup = (
    rawLabel: string,
    opts?: {
      labelBn?: string;
      labelEn?: string;
      colorHex?: string;
      imageUrl?: string;
      isGeneral?: boolean;
    }
  ): MatrixColorGroup => {
    const isGeneral = Boolean(opts?.isGeneral || isGeneralColorLabel(rawLabel));
    const canonical = isGeneral ? GENERAL_COLOR_BN : rawLabel.trim();
    const key = isGeneral ? '__general__' : normalizeKey(canonical);

    const existing = groupsByKey.get(key);
    if (existing) {
      if (opts?.labelBn && !existing.nameBn) existing.nameBn = opts.labelBn;
      if (opts?.labelEn && !existing.nameEn) existing.nameEn = opts.labelEn;
      if (opts?.colorHex && (!existing.colorHex || existing.colorHex === '#0F766E')) {
        existing.colorHex = opts.colorHex;
      }
      if (opts?.imageUrl && !existing.imageUrl) {
        existing.imageUrl = opts.imageUrl;
      }
      return existing;
    }

    let nameBn = (opts?.labelBn || '').trim();
    let nameEn = (opts?.labelEn || '').trim();
    let colorHex = opts?.colorHex || '';

    if (isGeneral) {
      nameBn = GENERAL_COLOR_BN;
      nameEn = GENERAL_COLOR_EN;
      colorHex = '#64748B';
    } else {
      const auto = autoFillBilingualColor(canonical);
      if (!nameBn) nameBn = auto.nameBn;
      if (!nameEn) nameEn = auto.nameEn;
      if (!colorHex) {
        colorHex = resolveVariantColorHex(canonical, auto.colorHex);
      }
    }

    const group: MatrixColorGroup = {
      key,
      canonicalLabel: canonical,
      nameBn,
      nameEn,
      colorHex: colorHex || '#0F766E',
      ...(opts?.imageUrl ? { imageUrl: opts.imageUrl } : {}),
      ...(isGeneral ? { isGeneral: true } : {}),
      rows: [],
    };
    groupsByKey.set(key, group);
    return group;
  };

  // 1. Seed colour groups from variationAxes colour axis first (preserves stored order & colour images/bilingual labels)
  if (colorAx) {
    for (const val of colorAx.values) {
      const display = formatVariantValueDisplay(val, colorAx.unit, colorAx.kind).trim();
      if (!display) continue;
      ensureGroup(display, {
        labelBn: val.labelBn,
        labelEn: val.labelEn,
        colorHex: val.colorHex,
        imageUrl: val.imageUrl,
      });
    }
  }

  // Record any custom sizes present on the size axis
  if (sizeAx) {
    for (const val of sizeAx.values) {
      const display = formatVariantValueDisplay(val, sizeAx.unit, sizeAx.kind).trim();
      if (display) recordSizeIfCustom(display);
    }
  }

  // 2. Map every existing variant row into its colour group without dropping any data
  const usedSkus = new Set<string>();
  for (const row of variants) {
    if (row.sku?.trim()) usedSkus.add(row.sku.trim().toLowerCase());
  }

  for (const row of variants) {
    const attrs = row.attributes || {};
    let colorToken = '';
    let sizeToken = '';
    const extraAttrs: Record<string, string> = {};

    for (const [k, v] of Object.entries(attrs)) {
      const valStr = String(v || '').trim();
      if (!valStr) continue;
      if (isColorAxis(k) && !colorToken) {
        colorToken = valStr;
      } else if (isSizeAxis(k) && !sizeToken) {
        sizeToken = valStr;
      } else {
        extraAttrs[k] = valStr;
      }
    }

    // Fallback: if attributes were empty on a legacy variant, check its label
    if (!colorToken && !sizeToken && Object.keys(extraAttrs).length === 0 && row.label?.trim()) {
      sizeToken = row.label.trim();
    }

    const isGeneral = !colorToken;
    const group = ensureGroup(colorToken || GENERAL_COLOR_BN, {
      isGeneral,
      imageUrl: !isGeneral && row.image ? row.image : undefined,
    });

    if (sizeToken) recordSizeIfCustom(sizeToken);

    const rowSku =
      row.sku?.trim() ||
      generateMatrixVariantSku(baseSku, group.canonicalLabel, group.nameEn, sizeToken, usedSkus);
    usedSkus.add(rowSku.toLowerCase());

    group.rows.push({
      id: row.id,
      size: sizeToken,
      stock: row.stock === undefined || row.stock === null ? '' : String(row.stock),
      priceOverride: String(row.priceOverride ?? ''),
      sku: rowSku,
      skuManuallyEdited: Boolean(row.sku?.trim()),
      ...(row.manualOutOfStock ? { manualOutOfStock: true } : {}),
      ...(Object.keys(extraAttrs).length > 0 ? { extraAttributes: extraAttrs } : {}),
      ...(row.image ? { image: row.image } : {}),
    });
  }

  return {
    groups: Array.from(groupsByKey.values()),
    colorAxisMeta,
    sizeAxisMeta,
    extraAxes,
    customSizes: Array.from(customSizesSet),
  };
}

export interface SerializedMatrixResult {
  selectedTypeIds: string[];
  selectedValuesByTypeId: Record<string, string[]>;
  variationAxes: ProductVariantAxis[];
  variants: EditorCombinationDraft[];
  totalVariants: number;
  totalStock: number;
  hasAnyTrackedStock: boolean;
  manualOutOfStockCount: number;
}

/**
 * Serializes the colour-grouped matrix back into ProductEditorFormState's
 * variationAxes + variants + selectedTypeIds without losing any variant IDs, SKUs,
 * price overrides, colour images, or bilingual names.
 */
export function serializeMatrixToFormPatch(params: {
  groups: MatrixColorGroup[];
  colorAxisMeta: { typeId: string; typeName: string };
  sizeAxisMeta: { typeId: string; typeName: string };
  extraAxes?: ProductVariantAxis[];
  baseSku?: string;
}): SerializedMatrixResult {
  const { groups, colorAxisMeta, sizeAxisMeta, extraAxes = [], baseSku = 'KX' } = params;

  const nonGeneralGroups = groups.filter((g) => !g.isGeneral && g.canonicalLabel.trim().length > 0);
  const allRowsExist = groups.some((g) => g.rows.length > 0);

  const colorAxisValues: ProductVariantAxisValue[] = [];
  const seenColorKeys = new Set<string>();
  const sizeAxisValues: ProductVariantAxisValue[] = [];
  const seenSizeKeys = new Set<string>();

  const nextVariants: EditorCombinationDraft[] = [];
  const usedSkus = new Set<string>();

  for (const g of groups) {
    for (const r of g.rows) {
      if (r.sku?.trim()) usedSkus.add(r.sku.trim().toLowerCase());
    }
  }

  for (const group of groups) {
    const isGeneral = Boolean(group.isGeneral || isGeneralColorLabel(group.canonicalLabel));
    const colorDisplay = isGeneral ? '' : group.canonicalLabel.trim();

    if (!isGeneral && colorDisplay) {
      const ck = normalizeKey(colorDisplay);
      if (!seenColorKeys.has(ck)) {
        seenColorKeys.add(ck);
        colorAxisValues.push({
          label: colorDisplay,
          ...(group.nameBn.trim() ? { labelBn: group.nameBn.trim() } : {}),
          ...(group.nameEn.trim() ? { labelEn: group.nameEn.trim() } : {}),
          colorHex: group.colorHex || resolveVariantColorHex(colorDisplay),
          ...(group.imageUrl?.trim() ? { imageUrl: group.imageUrl.trim() } : {}),
        });
      }
    }

    for (const row of group.rows) {
      const cleanSize = row.size.trim();
      if (cleanSize) {
        const sk = normalizeKey(cleanSize);
        if (!seenSizeKeys.has(sk)) {
          seenSizeKeys.add(sk);
          sizeAxisValues.push({ label: cleanSize });
        }
      }

      const attributes: Record<string, string> = {};
      if (!isGeneral && colorDisplay) {
        attributes[colorAxisMeta.typeName] = colorDisplay;
      }
      if (cleanSize) {
        attributes[sizeAxisMeta.typeName] = cleanSize;
      }
      if (row.extraAttributes) {
        for (const [ek, ev] of Object.entries(row.extraAttributes)) {
          if (ek && ev) attributes[ek] = ev;
        }
      }

      const labelParts: string[] = [];
      if (!isGeneral && colorDisplay) labelParts.push(colorDisplay);
      if (cleanSize) labelParts.push(cleanSize);
      if (row.extraAttributes) {
        Object.values(row.extraAttributes).forEach((ev) => {
          if (ev) labelParts.push(ev);
        });
      }
      const label = labelParts.join(' · ') || cleanSize || colorDisplay || GENERAL_COLOR_BN;

      const resolvedSku =
        row.sku.trim() ||
        generateMatrixVariantSku(baseSku, group.canonicalLabel, group.nameEn, cleanSize, usedSkus);
      usedSkus.add(resolvedSku.toLowerCase());

      // Colour group image takes precedence for rows in that colour; fallback to row's own image for general group
      const resolvedImage = !isGeneral
        ? group.imageUrl?.trim() || undefined
        : row.image?.trim() || undefined;

      nextVariants.push({
        id: row.id,
        label,
        attributes,
        priceOverride: row.priceOverride,
        stock: row.stock,
        sku: resolvedSku,
        ...(row.manualOutOfStock ? { manualOutOfStock: true } : {}),
        ...(resolvedImage ? { image: resolvedImage } : {}),
      });
    }
  }

  const nextAxes: ProductVariantAxis[] = [];
  const selectedTypeIds: string[] = [];
  const selectedValuesByTypeId: Record<string, string[]> = {};

  if (colorAxisValues.length > 0 && (allRowsExist || nonGeneralGroups.length > 0)) {
    nextAxes.push({
      typeId: colorAxisMeta.typeId,
      typeName: colorAxisMeta.typeName,
      kind: 'color',
      values: colorAxisValues,
    });
    selectedTypeIds.push(colorAxisMeta.typeId);
    selectedValuesByTypeId[colorAxisMeta.typeId] = colorAxisValues.map((v) => v.label);
  }

  if (sizeAxisValues.length > 0) {
    nextAxes.push({
      typeId: sizeAxisMeta.typeId,
      typeName: sizeAxisMeta.typeName,
      kind: 'text',
      values: sizeAxisValues,
    });
    selectedTypeIds.push(sizeAxisMeta.typeId);
    selectedValuesByTypeId[sizeAxisMeta.typeId] = sizeAxisValues.map((v) => v.label);
  }

  for (const extra of extraAxes) {
    if (extra && extra.values.length > 0) {
      nextAxes.push(extra);
      selectedTypeIds.push(extra.typeId);
      selectedValuesByTypeId[extra.typeId] = extra.values.map((v) =>
        formatVariantValueDisplay(v, extra.unit, extra.kind)
      );
    }
  }

  const hasAnyTrackedStock = nextVariants.some((r) => String(r.stock ?? '').trim() !== '');
  const manualOutOfStockCount = nextVariants.filter((r) => Boolean(r.manualOutOfStock)).length;
  const totalStock = nextVariants.reduce((sum, r) => {
    const raw = String(r.stock ?? '').trim();
    if (!raw) return sum;
    return sum + Math.max(0, Math.round(Number(raw) || 0));
  }, 0);

  return {
    selectedTypeIds,
    selectedValuesByTypeId,
    variationAxes: nextAxes,
    variants: nextVariants,
    totalVariants: nextVariants.length,
    totalStock,
    hasAnyTrackedStock,
    manualOutOfStockCount,
  };
}

export function computeMatrixTotals(groups: MatrixColorGroup[]): {
  totalColors: number;
  totalVariants: number;
  totalStock: number;
  trackedVariants: number;
  untrackedVariants: number;
  hasAnyTrackedStock: boolean;
  manualOutOfStockCount: number;
} {
  let totalVariants = 0;
  let totalStock = 0;
  let trackedVariants = 0;
  let untrackedVariants = 0;
  let manualOutOfStockCount = 0;
  for (const group of groups) {
    totalVariants += group.rows.length;
    for (const row of group.rows) {
      if (row.manualOutOfStock) manualOutOfStockCount += 1;
      const raw = String(row.stock ?? '').trim();
      if (raw === '') {
        untrackedVariants += 1;
      } else {
        trackedVariants += 1;
        totalStock += Math.max(0, Math.round(Number(raw) || 0));
      }
    }
  }
  return {
    totalColors: groups.length,
    totalVariants,
    totalStock,
    trackedVariants,
    untrackedVariants,
    hasAnyTrackedStock: trackedVariants > 0,
    manualOutOfStockCount,
  };
}

export function createColorGroup(params: {
  rawInput: string;
  explicitBn?: string;
  explicitEn?: string;
  explicitHex?: string;
  existingGroups: MatrixColorGroup[];
}): { group: MatrixColorGroup | null; error?: string } {
  const trimmed = params.rawInput.trim();
  const explicitBn = (params.explicitBn || '').trim();
  const explicitEn = (params.explicitEn || '').trim();

  if (!trimmed && !explicitBn && !explicitEn) {
    return { group: null, error: 'রঙের নাম লিখুন।' };
  }

  const auto = autoFillBilingualColor(trimmed || explicitBn || explicitEn);
  const nameBn = explicitBn || auto.nameBn;
  const nameEn = explicitEn || auto.nameEn;
  const canonicalLabel = nameBn || nameEn || trimmed;
  const colorHex = params.explicitHex || auto.colorHex || resolveVariantColorHex(canonicalLabel);
  const key = normalizeKey(canonicalLabel);

  // Prevent duplicate colour group (checking Bangla, English, and canonical key)
  const dict = lookupBilingualColor(canonicalLabel);
  const dup = params.existingGroups.find((g) => {
    if (g.isGeneral) return false;
    if (normalizeKey(g.canonicalLabel) === key) return true;
    if (nameBn && g.nameBn && normalizeKey(g.nameBn) === normalizeKey(nameBn)) return true;
    if (nameEn && g.nameEn && normalizeKey(g.nameEn) === normalizeKey(nameEn)) return true;
    if (dict) {
      const gDict = lookupBilingualColor(g.canonicalLabel || g.nameBn || g.nameEn);
      if (gDict && gDict.en === dict.en) return true;
    }
    return false;
  });

  if (dup) {
    return { group: null, error: 'এই রংটি আগেই যোগ করা আছে।' };
  }

  return {
    group: {
      key,
      canonicalLabel,
      nameBn,
      nameEn,
      colorHex,
      rows: [],
    },
  };
}

export function toggleSizeInColorGroup(params: {
  group: MatrixColorGroup;
  size: string;
  baseSku: string;
  defaultStock?: string;
  allUsedSkus: Set<string>;
}): MatrixColorGroup {
  const { group, size, baseSku, defaultStock = '', allUsedSkus } = params;
  const cleanSize = size.trim();
  if (!cleanSize) return group;

  const exists = group.rows.some((r) => normalizeKey(r.size) === normalizeKey(cleanSize));
  if (exists) {
    return {
      ...group,
      rows: group.rows.filter((r) => normalizeKey(r.size) !== normalizeKey(cleanSize)),
    };
  }

  const sku = generateMatrixVariantSku(
    baseSku,
    group.canonicalLabel,
    group.nameEn,
    cleanSize,
    allUsedSkus
  );
  const trimmedDefault = String(defaultStock ?? '').trim();
  const initialStock =
    trimmedDefault === '' ? '' : String(Math.max(0, Math.round(Number(trimmedDefault) || 0)));

  const newRow: MatrixVariantRow = {
    id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    size: cleanSize,
    stock: initialStock,
    priceOverride: '',
    sku,
    skuManuallyEdited: false,
    manualOutOfStock: false,
    ...(group.imageUrl ? { image: group.imageUrl } : {}),
  };

  return {
    ...group,
    rows: [...group.rows, newRow],
  };
}

export function applySameStockToGroup(group: MatrixColorGroup, stockValue: string): MatrixColorGroup {
  const trimmed = String(stockValue ?? '').trim();
  const clean = trimmed === '' ? '' : String(Math.max(0, Math.round(Number(trimmed) || 0)));
  return {
    ...group,
    rows: group.rows.map((r) => ({ ...r, stock: clean })),
  };
}

export function addAllStandardSizesToGroup(params: {
  group: MatrixColorGroup;
  sizesToAdd?: readonly string[];
  baseSku: string;
  defaultStock?: string;
  allUsedSkus: Set<string>;
}): MatrixColorGroup {
  const {
    group,
    sizesToAdd = STANDARD_SIZE_CHIPS,
    baseSku,
    defaultStock = '',
    allUsedSkus,
  } = params;

  const used = new Set(allUsedSkus);
  const nextRows = [...group.rows];
  const trimmedDefault = String(defaultStock ?? '').trim();
  const initialStock =
    trimmedDefault === '' ? '' : String(Math.max(0, Math.round(Number(trimmedDefault) || 0)));

  for (const sz of sizesToAdd) {
    const already = nextRows.some((r) => normalizeKey(r.size) === normalizeKey(sz));
    if (already) continue;
    const sku = generateMatrixVariantSku(baseSku, group.canonicalLabel, group.nameEn, sz, used);
    used.add(sku.toLowerCase());
    nextRows.push({
      id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      size: sz,
      stock: initialStock,
      priceOverride: '',
      sku,
      skuManuallyEdited: false,
      manualOutOfStock: false,
      ...(group.imageUrl ? { image: group.imageUrl } : {}),
    });
  }

  return {
    ...group,
    rows: nextRows,
  };
}

export function duplicateColorGroup(params: {
  source: MatrixColorGroup;
  newColorInput: string;
  baseSku: string;
  existingGroups: MatrixColorGroup[];
  allUsedSkus: Set<string>;
}): { group: MatrixColorGroup | null; error?: string } {
  const { source, newColorInput, baseSku, existingGroups, allUsedSkus } = params;
  const created = createColorGroup({
    rawInput: newColorInput,
    existingGroups,
  });
  if (!created.group) return created;

  const used = new Set(allUsedSkus);
  const copiedRows: MatrixVariantRow[] = source.rows.map((r) => {
    const sku = generateMatrixVariantSku(
      baseSku,
      created.group!.canonicalLabel,
      created.group!.nameEn,
      r.size,
      used
    );
    used.add(sku.toLowerCase());
    return {
      id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      size: r.size,
      stock: r.stock,
      priceOverride: r.priceOverride,
      sku,
      skuManuallyEdited: false,
      ...(r.manualOutOfStock ? { manualOutOfStock: true } : {}),
      ...(r.extraAttributes ? { extraAttributes: { ...r.extraAttributes } } : {}),
    };
  });

  return {
    group: {
      ...created.group,
      rows: copiedRows,
    },
  };
}
