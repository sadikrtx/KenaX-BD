import type {
  Category,
  ColorVariation,
  NegotiationDiscountType,
  Product,
  ProductNegotiationMode,
  ProductVariant,
  ProductVariantAxis,
  SourcingLocation,
  Supplier,
  VariantLibraryType,
} from '../../../types/index.ts';
import { validateProductNegotiation } from '../../../lib/negotiationEngine.ts';
import {
  generateProductSlug,
  generateUniqueSku,
  hasDescriptionContent,
  sanitizeRichHtml,
  sanitizeVideoUrl,
  stripHtmlToPlainText,
  toEditorHtml,
} from '../../../utils/richTextSanitizer.ts';
import {
  DEFAULT_VARIANT_TYPES,
  type EditorCombinationDraft,
  formatVariantValueDisplay,
  isColorAxis,
  isSizeAxis,
  resolveProductVariantSchema,
  resolveVariantColorHex,
} from '../../../utils/variantSystem.ts';
import {
  buildUnifiedSupplierDropdownOptions,
  isValidOptionalHttpUrl,
  parseSafeHttpUrl,
  resolveProductAssignedSupplier,
} from '../../../utils/supplierContactUtils.ts';
import {
  getProductTotalStock,
  reconcileProductStockFields,
} from '../../../utils/stockUtils.ts';

export const PRODUCT_UNITS = [
  { value: 'পিস', bn: 'পিস', en: 'Piece' },
  { value: 'সেট', bn: 'সেট', en: 'Set' },
  { value: 'জোড়া', bn: 'জোড়া', en: 'Pair' },
  { value: 'বক্স', bn: 'বক্স', en: 'Box' },
] as const;

export type EditorVariantRow = EditorCombinationDraft;

export interface ProductEditorFormState {
  // 1. Basics
  banglaName: string;
  englishName: string;
  slug: string;
  slugManuallyEdited: boolean;
  category: string;
  subcategory: string;
  subSubcategory: string;
  brand: string;
  tags: string[];
  videoUrl: string;
  videoSourceType: 'upload' | 'link' | '';

  // 2. Images
  images: string[];
  imageAlts: Record<string, string>;

  // 3. Price & Stock
  price: string; // regular selling price
  originalPrice: string; // optional old/compare price
  costPrice: string; // staff-only
  sku: string;
  skuManuallyEdited: boolean;
  stock: string;
  manualOutOfStock: boolean;
  lowStockThreshold: string;
  unit: string;
  // Prompt 124: Optional per-product negotiation range (same fields as bulk table)
  negotiationMode: ProductNegotiationMode;
  negotiationDiscountType: NegotiationDiscountType;
  negotiationMaxDiscount: string;
  negotiationFloorPrice: string;

  // 4. Variations (Unified Library Schema)
  selectedTypeIds: string[];
  selectedValuesByTypeId: Record<string, string[]>;
  variationAxes: ProductVariantAxis[];
  variants: EditorCombinationDraft[];
  variantsTouched: boolean;

  // 5. Descriptions
  shortDescriptionHtml: string;
  shortDescriptionTouched: boolean;
  descriptionHtml: string;
  descriptionTouched: boolean;

  // 6. Delivery Extras
  weightKg: string;
  freeDelivery: boolean;

  // 7. Supplier & Source Link (Admin/Staff-only, Optional)
  supplierId: string;
  supplierProductUrl: string;

  // 8. Publishing
  publishStatus: 'draft' | 'published';
  isFeatured: boolean;
  isPreOrder: boolean;
  preOrderDate: string;

  // 9. SEO
  seoTitle: string;
  seoTitleManuallyEdited: boolean;
  seoDescription: string;
  seoDescriptionManuallyEdited: boolean;
}

export interface ProductValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  firstErrorField: string | null;
  firstErrorSection: 'basics' | 'images' | 'video' | 'pricing' | 'descriptions' | 'supplier' | null;
}

export interface DuplicateProductMatch {
  product: Product;
  matchedByName: boolean;
  matchedBySku: boolean;
}

export interface CompletionChecklistState {
  photo: boolean;
  price: boolean;
  description: boolean;
  stock: boolean;
}

function getAllExistingSkus(products: Product[], excludeId?: string): Set<string> {
  const set = new Set<string>();
  for (const p of products) {
    if (excludeId && p.id === excludeId) continue;
    if (p.sku && p.sku.trim()) set.add(p.sku.trim().toLowerCase());
  }
  return set;
}

export function getDefaultDisplayName(form: Pick<ProductEditorFormState, 'banglaName' | 'englishName'>): string {
  return form.banglaName.trim() || form.englishName.trim();
}

export function getAutoSeoTitle(form: Pick<ProductEditorFormState, 'banglaName' | 'englishName'>): string {
  const name = getDefaultDisplayName(form);
  if (!name) return '';
  return `${name} | KenaX BD`;
}

export function getAutoSeoDescription(
  form: Pick<ProductEditorFormState, 'shortDescriptionHtml' | 'descriptionHtml'>
): string {
  const shortPlain = stripHtmlToPlainText(form.shortDescriptionHtml);
  const fullPlain = stripHtmlToPlainText(form.descriptionHtml);
  const source = shortPlain || fullPlain;
  if (!source) return '';
  return source.length > 160 ? `${source.slice(0, 157).trim()}...` : source;
}

export function createInitialFormState(options: {
  editingProduct?: Product | null;
  duplicateSource?: Product | null;
  categories: Category[];
  existingProducts: Product[];
  defaultLowStockThreshold: number;
  variantTypes?: VariantLibraryType[];
  suppliers?: Supplier[];
  sourcingLocations?: SourcingLocation[];
  defaultSupplierPreFill?: { id: string; name?: string; websiteUrl?: string } | null;
}): ProductEditorFormState {
  const {
    editingProduct,
    duplicateSource,
    categories,
    existingProducts,
    defaultLowStockThreshold,
    variantTypes = DEFAULT_VARIANT_TYPES,
    suppliers = [],
    sourcingLocations = [],
    defaultSupplierPreFill = null,
  } = options;

  const source = editingProduct || duplicateSource || null;
  const isDuplicate = !editingProduct && !!duplicateSource;

  if (!source) {
    const existingSkus = getAllExistingSkus(existingProducts);
    const prefilledSupplierId =
      defaultSupplierPreFill && defaultSupplierPreFill.id !== 'own-stock'
        ? defaultSupplierPreFill.id
        : '';
    return {
      banglaName: '',
      englishName: '',
      slug: '',
      slugManuallyEdited: false,
      category: '',
      subcategory: '',
      subSubcategory: '',
      brand: '',
      tags: [],
      videoUrl: '',
      videoSourceType: '',
      images: [],
      imageAlts: {},
      price: '',
      originalPrice: '',
      costPrice: '',
      sku: generateUniqueSku('KX', '', existingSkus),
      skuManuallyEdited: false,
      stock: '10',
      manualOutOfStock: false,
      lowStockThreshold: String(defaultLowStockThreshold || 5),
      unit: 'পিস',
      negotiationMode: 'global',
      negotiationDiscountType: 'fixed',
      negotiationMaxDiscount: '',
      negotiationFloorPrice: '',
      selectedTypeIds: [],
      selectedValuesByTypeId: {},
      variationAxes: [],
      variants: [],
      variantsTouched: false,
      shortDescriptionHtml: '',
      shortDescriptionTouched: false,
      descriptionHtml: '',
      descriptionTouched: false,
      weightKg: '',
      freeDelivery: false,
      supplierId: prefilledSupplierId,
      supplierProductUrl: '',
      publishStatus: 'published',
      isFeatured: false,
      isPreOrder: false,
      preOrderDate: '',
      seoTitle: '',
      seoTitleManuallyEdited: false,
      seoDescription: '',
      seoDescriptionManuallyEdited: false,
    };
  }

  const hasBengali = (s: string) => /[\u0980-\u09FF]/.test(s);
  let banglaName = source.banglaName?.trim() || '';
  let englishName = source.name?.trim() || '';

  if (!banglaName && englishName && hasBengali(englishName)) {
    banglaName = englishName;
    englishName = '';
  } else if (banglaName && englishName === banglaName) {
    englishName = '';
  }

  if (isDuplicate) {
    if (banglaName) {
      banglaName = `${banglaName} কপি`;
    } else if (englishName) {
      englishName = `${englishName} কপি`;
    }
  }

  const existingSkus = getAllExistingSkus(existingProducts, editingProduct?.id);
  const resolvedPrimaryName = banglaName || englishName;
  const resolvedSlug = isDuplicate
    ? generateProductSlug(englishName || banglaName, resolvedPrimaryName)
    : source.slug || generateProductSlug(englishName || banglaName, resolvedPrimaryName);

  const resolvedSku = isDuplicate
    ? generateUniqueSku(source.category || 'KX', englishName || banglaName, existingSkus)
    : source.sku || generateUniqueSku(source.category || 'KX', englishName || banglaName, existingSkus);

  const cleanImages = Array.isArray(source.images)
    ? source.images.filter((img) => typeof img === 'string' && img.trim().length > 0)
    : [];

  const initialAlts: Record<string, string> = {};
  cleanImages.forEach((img) => {
    initialAlts[img] = source.imageAlts?.[img] || resolvedPrimaryName || '';
  });

  const hasValidOriginal =
    typeof source.originalPrice === 'number' &&
    source.originalPrice > 0 &&
    source.originalPrice > (source.price || 0);

  // Hydrate unified variant schema cleanly from modern OR legacy product
  const schema = resolveProductVariantSchema(source, variantTypes);
  const selectedTypeIds = schema.axes.map((ax) => ax.typeId);
  const selectedValuesByTypeId: Record<string, string[]> = {};
  schema.axes.forEach((ax) => {
    selectedValuesByTypeId[ax.typeId] = ax.values
      .map((v) => formatVariantValueDisplay(v, ax.unit, ax.kind))
      .filter(Boolean);
  });

  const initialVariants: EditorCombinationDraft[] = schema.variants.map((v, idx) => {
    const attrs = { ...(v.attributes || {}) };
    const labelFromAxes = schema.axes
      .map((ax) => attrs[ax.typeName])
      .filter(Boolean)
      .join(' · ');
    const priceOverride =
      typeof v.priceOverride === 'number' && v.priceOverride > 0
        ? String(v.priceOverride)
        : typeof v.priceModifier === 'number' && v.priceModifier !== 0
        ? String(Math.max(1, (source.price || 0) + v.priceModifier))
        : '';

    return {
      id: isDuplicate ? `var-${Date.now()}-${idx + 1}` : v.id || `var-${idx + 1}`,
      label: labelFromAxes || v.name || `Variant ${idx + 1}`,
      attributes: attrs,
      priceOverride,
      stock: typeof v.stock === 'number' && Number.isFinite(v.stock) ? String(Math.max(0, v.stock)) : '',
      sku: isDuplicate ? '' : v.sku || '',
      image: v.image,
      ...(v.manualOutOfStock ? { manualOutOfStock: true } : {}),
    };
  });

  const isDraft = source.status === 'draft' || source.publishStatus === 'draft';
  const shortHtml = toEditorHtml(source.shortDescription || '');
  const fullHtml = toEditorHtml(source.description || '');
  const resolvedAssignedSupplier = resolveProductAssignedSupplier(source, suppliers, sourcingLocations);

  return {
    banglaName,
    englishName,
    slug: resolvedSlug,
    slugManuallyEdited: !isDuplicate && !!source.slug,
    category: source.category || '',
    subcategory: source.subcategory || '',
    subSubcategory: source.subSubcategory || source.childSubcategory || '',
    brand: source.brand || '',
    tags: Array.isArray(source.tags) ? [...source.tags] : [],
    videoUrl: source.videoUrl || '',
    videoSourceType: source.videoUrl
      ? source.videoSourceType ||
        (source.videoUrl.startsWith('media://productVideoMedia/') || source.videoUrl.startsWith('data:video')
          ? 'upload'
          : 'link')
      : '',
    images: cleanImages,
    imageAlts: initialAlts,
    price: typeof source.price === 'number' && source.price > 0 ? String(source.price) : '',
    originalPrice: hasValidOriginal ? String(source.originalPrice) : '',
    costPrice:
      typeof source.costPrice === 'number' && source.costPrice > 0 ? String(source.costPrice) : '',
    sku: resolvedSku,
    skuManuallyEdited: !isDuplicate && !!source.sku,
    stock:
      schema.variants.length > 0 &&
      schema.variants.every((v) => !(typeof v.stock === 'number' && Number.isFinite(v.stock)))
        ? ''
        : String(getProductTotalStock(source)),
    manualOutOfStock: isDuplicate ? false : !!source.manualOutOfStock,
    lowStockThreshold: String(
      typeof source.lowStockThreshold === 'number'
        ? source.lowStockThreshold
        : defaultLowStockThreshold || 5
    ),
    unit: source.unit || 'পিস',
    negotiationMode:
      source.negotiationMode === 'none' || source.negotiationMode === 'custom'
        ? source.negotiationMode
        : 'global',
    negotiationDiscountType:
      source.negotiationDiscountType === 'percentage' ? 'percentage' : 'fixed',
    negotiationMaxDiscount:
      typeof source.negotiationMaxDiscount === 'number' && source.negotiationMaxDiscount > 0
        ? String(source.negotiationMaxDiscount)
        : '',
    negotiationFloorPrice:
      typeof source.negotiationFloorPrice === 'number' && source.negotiationFloorPrice > 0
        ? String(source.negotiationFloorPrice)
        : '',
    selectedTypeIds,
    selectedValuesByTypeId,
    variationAxes: schema.axes,
    variants: initialVariants,
    variantsTouched: false,
    shortDescriptionHtml: shortHtml,
    shortDescriptionTouched: false,
    descriptionHtml: fullHtml,
    descriptionTouched: false,
    weightKg:
      typeof source.weightKg === 'number' && source.weightKg > 0 ? String(source.weightKg) : '',
    freeDelivery: !!source.freeDelivery,
    supplierId: resolvedAssignedSupplier.supplierId || '',
    supplierProductUrl: resolvedAssignedSupplier.supplierProductUrl || '',
    publishStatus: isDuplicate ? 'draft' : isDraft ? 'draft' : 'published',
    isFeatured: !!source.isFeatured,
    isPreOrder: !!source.isPreOrder,
    preOrderDate: source.preOrderDate || '',
    seoTitle: source.seoTitle || '',
    seoTitleManuallyEdited: !!source.seoTitle,
    seoDescription: source.seoDescription || '',
    seoDescriptionManuallyEdited: !!source.seoDescription,
  };
}

export function computeCompletionChecklist(form: ProductEditorFormState): CompletionChecklistState {
  const priceNum = Number(form.price);
  const stockNum = Number(form.stock);

  return {
    photo: form.images.length > 0,
    price: Number.isFinite(priceNum) && priceNum > 0,
    description: hasDescriptionContent(form.descriptionHtml),
    stock:
      form.variants.length > 0 ||
      (form.stock.trim() !== '' && Number.isFinite(stockNum) && stockNum >= 0),
  };
}

export function findDuplicateSkuProduct(
  sku: string,
  existingProducts: Product[],
  editingProductId?: string | null
): Product | undefined {
  const clean = sku.trim().toLowerCase();
  if (!clean) return undefined;
  return existingProducts.find(
    (p) => p.id !== editingProductId && (p.sku || '').trim().toLowerCase() === clean
  );
}

export function findDuplicateProducts(
  input: Pick<ProductEditorFormState, 'banglaName' | 'englishName' | 'sku'>,
  existingProducts: Product[],
  editingProductId?: string | null
): DuplicateProductMatch[] {
  const cleanBn = input.banglaName.trim().toLowerCase();
  const cleanEn = input.englishName.trim().toLowerCase();
  const cleanSku = input.sku.trim().toLowerCase();
  const matches: DuplicateProductMatch[] = [];

  for (const p of existingProducts) {
    if (!p || (editingProductId && p.id === editingProductId)) continue;
    const pName = (p.name || '').trim().toLowerCase();
    const pBn = (p.banglaName || '').trim().toLowerCase();
    const pSku = (p.sku || '').trim().toLowerCase();

    const matchedByName = Boolean(
      (cleanBn && (cleanBn === pBn || cleanBn === pName)) ||
        (cleanEn && (cleanEn === pName || cleanEn === pBn))
    );
    const matchedBySku = Boolean(cleanSku && pSku && cleanSku === pSku);

    if (matchedByName || matchedBySku) {
      matches.push({ product: p, matchedByName, matchedBySku });
    }
  }

  return matches;
}

export function validateProductForm(options: {
  form: ProductEditorFormState;
  intent: 'draft' | 'published';
  isBn: boolean;
}): ProductValidationResult {
  const { form, intent, isBn } = options;
  const errors: Record<string, string> = {};
  let firstErrorField: string | null = null;
  let firstErrorSection: ProductValidationResult['firstErrorSection'] = null;

  const setErr = (
    field: string,
    msgBn: string,
    msgEn: string,
    section: NonNullable<ProductValidationResult['firstErrorSection']>
  ) => {
    errors[field] = isBn ? msgBn : msgEn;
    if (!firstErrorField) firstErrorField = field;
    if (!firstErrorSection) firstErrorSection = section;
  };

  if (!form.banglaName.trim() && !form.englishName.trim()) {
    setErr(
      'banglaName',
      'পণ্যের নাম (বাংলা বা ইংরেজি) অবশ্যই লিখতে হবে।',
      'Product name (Bangla or English) is required.',
      'basics'
    );
  }

  if (intent === 'published' && !form.category.trim()) {
    setErr('category', 'একটি ক্যাটাগরি নির্বাচন করুন।', 'Please select a category.', 'basics');
  }

  if (intent === 'published' && form.images.length === 0) {
    setErr(
      'images',
      'প্রকাশ করার আগে অন্তত ১টি পণ্যের ছবি যোগ করুন।',
      'Add at least one product photo before publishing.',
      'images'
    );
  }

  if (form.videoUrl.trim() && !sanitizeVideoUrl(form.videoUrl)) {
    setErr(
      'videoUrl',
      'সঠিক http:// বা https:// ভিডিও লিংক দিন।',
      'Please enter a valid http:// or https:// video link.',
      'video'
    );
  }

  const priceNum = Number(form.price);
  if (intent === 'published') {
    if (!form.price.trim() || !Number.isFinite(priceNum) || priceNum <= 0) {
      setErr(
        'price',
        'বিক্রয় মূল্য ০-এর বেশি একটি সঠিক সংখ্যা হতে হবে।',
        'Selling price must be a valid number greater than 0.',
        'pricing'
      );
    }
  } else if (form.price.trim() && (!Number.isFinite(priceNum) || priceNum < 0)) {
    setErr('price', 'সঠিক মূল্য লিখুন।', 'Enter a valid price.', 'pricing');
  }

  if (form.originalPrice.trim()) {
    const oldNum = Number(form.originalPrice);
    if (!Number.isFinite(oldNum) || oldNum <= 0) {
      setErr(
        'originalPrice',
        'পূর্বের মূল্য একটি সঠিক সংখ্যা হতে হবে।',
        'Compare price must be a valid number.',
        'pricing'
      );
    } else if (Number.isFinite(priceNum) && priceNum > 0 && oldNum <= priceNum) {
      setErr(
        'originalPrice',
        'পূর্বের মূল্য অবশ্যই বর্তমান বিক্রয় মূল্যের চেয়ে বেশি হতে হবে।',
        'Old price must be greater than the selling price.',
        'pricing'
      );
    }
  }

  const hasVariantRows = form.variants.length > 0;
  const stockNum = Number(form.stock);
  if (hasVariantRows) {
    const hasInvalidVariantStock = form.variants.some((v) => {
      const raw = String(v.stock ?? '').trim();
      if (raw === '') return false;
      const n = Number(raw);
      return !Number.isFinite(n) || n < 0;
    });
    if (hasInvalidVariantStock) {
      setErr(
        'stock',
        'ভ্যারিয়েশনের স্টক ০ বা তার বেশি হতে হবে (অথবা ফাঁকা রাখুন)।',
        'Variation stock must be 0 or greater (or left empty).',
        'pricing'
      );
    }
  } else if (intent === 'published') {
    if (form.stock.trim() === '' || !Number.isFinite(stockNum) || stockNum < 0) {
      setErr(
        'stock',
        'স্টকের পরিমাণ ০ বা তার বেশি হতে হবে।',
        'Stock quantity must be 0 or greater.',
        'pricing'
      );
    }
  } else if (form.stock.trim() !== '' && (!Number.isFinite(stockNum) || stockNum < 0)) {
    setErr(
      'stock',
      'স্টকের পরিমাণ ০ বা তার বেশি হতে হবে।',
      'Stock quantity must be 0 or greater.',
      'pricing'
    );
  }

  if (intent === 'published' && !hasDescriptionContent(form.descriptionHtml)) {
    setErr(
      'description',
      'প্রকাশ করার আগে পণ্যের বিস্তারিত বর্ণনা লিখুন।',
      'Please enter a full description before publishing.',
      'descriptions'
    );
  }

  if (form.supplierProductUrl.trim() && !isValidOptionalHttpUrl(form.supplierProductUrl)) {
    setErr(
      'supplierProductUrl',
      'সঠিক http:// বা https:// প্রোডাক্ট লিংক দিন।',
      'Please enter a valid http:// or https:// product URL.',
      'supplier'
    );
  }

  const negErrs = validateProductNegotiation({
    price: Number(form.price) || 0,
    mode: form.negotiationMode || 'global',
    discountType: form.negotiationDiscountType || 'fixed',
    maxDiscount:
      form.negotiationMode === 'custom'
        ? form.negotiationMaxDiscount.trim() === ''
          ? 0
          : Number(form.negotiationMaxDiscount)
        : null,
    floorPrice:
      form.negotiationFloorPrice.trim() === '' ? null : Number(form.negotiationFloorPrice),
  });
  if (negErrs.negotiationMaxDiscount) {
    setErr(
      'negotiationMaxDiscount',
      negErrs.negotiationMaxDiscount,
      negErrs.negotiationMaxDiscount,
      'pricing'
    );
  }
  if (negErrs.negotiationFloorPrice) {
    setErr(
      'negotiationFloorPrice',
      negErrs.negotiationFloorPrice,
      negErrs.negotiationFloorPrice,
      'pricing'
    );
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    firstErrorField,
    firstErrorSection,
  };
}

export function mergeSafeDraftWithSavedProduct(
  draftState: ProductEditorFormState,
  editingProduct?: Product | null
): ProductEditorFormState {
  if (!editingProduct) return draftState;
  const savedFullHtml = toEditorHtml(editingProduct.description || '');
  const savedShortHtml = toEditorHtml(editingProduct.shortDescription || '');
  const draftFullMissing =
    hasDescriptionContent(savedFullHtml) && !hasDescriptionContent(draftState.descriptionHtml);
  const draftShortMissing =
    hasDescriptionContent(savedShortHtml) && !hasDescriptionContent(draftState.shortDescriptionHtml);

  if (!draftFullMissing && !draftShortMissing) return draftState;

  return {
    ...draftState,
    ...(draftFullMissing
      ? {
          descriptionHtml: savedFullHtml,
          descriptionTouched: false,
        }
      : {}),
    ...(draftShortMissing
      ? {
          shortDescriptionHtml: savedShortHtml,
          shortDescriptionTouched: false,
        }
      : {}),
  };
}

export function buildProductPayload(options: {
  form: ProductEditorFormState;
  editingProduct?: Product | null;
  duplicateSource?: Product | null;
  targetStatus: 'draft' | 'published';
  canManageCostPrice: boolean;
  existingProducts: Product[];
  defaultSupplierPreFill?: { id: string; name: string; websiteUrl?: string } | null;
  suppliers?: Supplier[];
  sourcingLocations?: SourcingLocation[];
  allowEmptyDescriptionOverwrite?: boolean;
}): Product {
  const {
    form,
    editingProduct,
    duplicateSource,
    targetStatus,
    canManageCostPrice,
    existingProducts,
    defaultSupplierPreFill,
    suppliers = [],
    sourcingLocations = [],
    allowEmptyDescriptionOverwrite = false,
  } = options;

  const isEditing = !!editingProduct;
  const nowIso = new Date().toISOString();

  const cleanBangla = form.banglaName.trim();
  const cleanEnglish = form.englishName.trim();
  const resolvedName = cleanEnglish || cleanBangla || editingProduct?.name || 'Untitled Product';
  const resolvedBanglaName = cleanBangla || undefined;

  const priceNum = Math.max(0, Number(form.price) || 0);
  const oldPriceRaw = form.originalPrice.trim() ? Math.max(0, Number(form.originalPrice) || 0) : 0;
  const resolvedOriginalPrice = oldPriceRaw > priceNum ? oldPriceRaw : priceNum;
  const computedDiscountPercent =
    resolvedOriginalPrice > priceNum && resolvedOriginalPrice > 0
      ? Math.round(((resolvedOriginalPrice - priceNum) / resolvedOriginalPrice) * 100)
      : 0;

  let stockNum = Math.max(0, Math.round(Number(form.stock) || 0));
  const thresholdNum = Math.max(0, Math.round(Number(form.lowStockThreshold) || 5));

  const existingSkus = getAllExistingSkus(existingProducts, editingProduct?.id);
  const resolvedSku =
    form.sku.trim() || generateUniqueSku(form.category || 'KX', resolvedName, existingSkus);
  const resolvedSlug =
    form.slug.trim() || generateProductSlug(cleanEnglish || cleanBangla, resolvedName);

  const cleanImageAlts: Record<string, string> = {};
  form.images.forEach((img) => {
    const altVal = (form.imageAlts[img] || '').trim();
    if (altVal) cleanImageAlts[img] = altVal;
  });

  const sanitizedIncomingDesc = sanitizeRichHtml(form.descriptionHtml);
  const storedDescHasContent = isEditing && hasDescriptionContent(editingProduct.description || '');
  const incomingDescHasContent = hasDescriptionContent(sanitizedIncomingDesc);

  // Critical Rule 11 hard guard: never silently overwrite a non-empty stored description with empty
  // unless the owner explicitly confirmed clearing it.
  const resolvedDescription =
    isEditing && !form.descriptionTouched
      ? editingProduct.description
      : isEditing && storedDescHasContent && !incomingDescHasContent && !allowEmptyDescriptionOverwrite
      ? editingProduct.description
      : sanitizedIncomingDesc;

  const resolvedShortDescription =
    isEditing && !form.shortDescriptionTouched
      ? editingProduct.shortDescription
      : sanitizeRichHtml(form.shortDescriptionHtml);

  const resolvedCostPrice = canManageCostPrice
    ? form.costPrice.trim() !== ''
      ? Math.max(0, Number(form.costPrice) || 0)
      : editingProduct?.costPrice
    : editingProduct?.costPrice;

  // Build unified variants & axes
  const activeAxes = form.variationAxes.filter((ax) => ax.values.length > 0);
  const colorAxisRef = activeAxes.find((ax) => isColorAxis(ax));
  const colorValueLookup = new Map<string, { labelBn?: string; labelEn?: string; imageUrl?: string }>();
  if (colorAxisRef) {
    for (const cv of colorAxisRef.values) {
      const disp = formatVariantValueDisplay(cv, colorAxisRef.unit, colorAxisRef.kind).trim().toLowerCase();
      if (disp) {
        colorValueLookup.set(disp, {
          labelBn: cv.labelBn,
          labelEn: cv.labelEn,
          imageUrl: cv.imageUrl,
        });
      }
    }
  }

  const mappedVariants: ProductVariant[] = form.variants
    .filter((v) => v.label.trim().length > 0)
    .map((v, idx) => {
      const attrs = v.attributes || {};
      let colorVal: string | undefined;
      let sizeVal: string | undefined;
      for (const [k, val] of Object.entries(attrs)) {
        if (isColorAxis(k) && val) colorVal = val;
        if (isSizeAxis(k) && val) sizeVal = val;
      }

      const colorMeta = colorVal ? colorValueLookup.get(colorVal.trim().toLowerCase()) : undefined;
      const overrideNum = v.priceOverride.trim() ? Number(v.priceOverride) : NaN;
      const hasOverride = Number.isFinite(overrideNum) && overrideNum > 0;
      const resolvedVarImage = v.image?.trim() || colorMeta?.imageUrl?.trim() || undefined;

      const rawStockStr = String(v.stock ?? '').trim();
      const parsedVarStock =
        rawStockStr === ''
          ? null
          : Math.max(0, Math.round(Number(rawStockStr) || 0));

      return {
        id: v.id || `var-${Date.now()}-${idx + 1}`,
        name: v.label.trim(),
        attributes: attrs,
        ...(sizeVal ? { size: sizeVal } : {}),
        ...(colorVal ? { color: colorVal } : {}),
        ...(colorMeta?.labelBn ? { colorBn: colorMeta.labelBn } : {}),
        ...(colorMeta?.labelEn ? { colorEn: colorMeta.labelEn } : {}),
        ...(hasOverride
          ? { priceOverride: overrideNum, priceModifier: overrideNum - priceNum }
          : {}),
        stock: parsedVarStock,
        ...(v.manualOutOfStock ? { manualOutOfStock: true } : {}),
        sku: v.sku?.trim() || `${resolvedSku}-V${idx + 1}`,
        ...(resolvedVarImage ? { image: resolvedVarImage } : {}),
      };
    });

  if (mappedVariants.length > 0) {
    stockNum = mappedVariants.reduce((sum, v) => {
      if (typeof v.stock !== 'number' || !Number.isFinite(v.stock)) return sum;
      return sum + Math.max(0, v.stock);
    }, 0);
  }

  const weightNum = form.weightKg.trim() ? Number(form.weightKg) : NaN;
  const resolvedWeightKg = Number.isFinite(weightNum) && weightNum > 0 ? weightNum : undefined;

  const safeVideo = form.videoUrl.trim() ? sanitizeVideoUrl(form.videoUrl) || undefined : undefined;

  const autoSeoTitle = form.seoTitle.trim() || getAutoSeoTitle(form) || undefined;
  const autoSeoDesc = form.seoDescription.trim() || getAutoSeoDescription(form) || undefined;

  const hasAnyOrderableVariant =
    mappedVariants.length > 0 &&
    mappedVariants.some(
      (v) =>
        !v.manualOutOfStock &&
        (v.stock === null || v.stock === undefined || (typeof v.stock === 'number' && v.stock > 0))
    );

  const resolvedStockStatus: 'in_stock' | 'out_of_stock' | 'upcoming' = form.isPreOrder
    ? 'in_stock'
    : form.manualOutOfStock
    ? 'out_of_stock'
    : isEditing &&
      editingProduct.stockStatus === 'upcoming' &&
      !editingProduct.isPreOrder &&
      stockNum === editingProduct.stock
    ? editingProduct.stockStatus
    : mappedVariants.length > 0
    ? hasAnyOrderableVariant
      ? 'in_stock'
      : 'out_of_stock'
    : stockNum > 0
    ? 'in_stock'
    : 'out_of_stock';

  const hasOwnerTypedSimpleStock = mappedVariants.length === 0 && form.stock.trim() !== '';
  const hasOwnerTypedVariantStock =
    mappedVariants.length > 0 &&
    mappedVariants.some((v) => typeof v.stock === 'number' && Number.isFinite(v.stock));
  const ownerEditedStockOnExisting =
    isEditing &&
    ((mappedVariants.length === 0 &&
      form.stock.trim() !== '' &&
      Math.round(Number(form.stock) || 0) !== Math.round(Number(editingProduct.stock) || 0)) ||
      (form.variantsTouched && hasOwnerTypedVariantStock));

  const resolvedStockVerified: boolean | undefined = !isEditing
    ? hasOwnerTypedSimpleStock || hasOwnerTypedVariantStock
      ? true
      : undefined
    : editingProduct.stockVerified === true || ownerEditedStockOnExisting
    ? true
    : editingProduct.stockVerified;

  const base: Partial<Product> = isEditing
    ? { ...editingProduct }
    : duplicateSource
    ? {
        ...duplicateSource,
        id: `prod-${Date.now()}`,
        createdAt: nowIso,
        rating: 0,
        reviewsCount: 0,
        stockVerified: resolvedStockVerified,
        stockVerifiedAt: resolvedStockVerified ? nowIso : undefined,
        stockVerifiedBy: undefined,
      }
    : {
        id: `prod-${Date.now()}`,
        productType:
          defaultSupplierPreFill && defaultSupplierPreFill.id !== 'own-stock'
            ? 'dropshipping'
            : 'own',
        ...(defaultSupplierPreFill && defaultSupplierPreFill.id !== 'own-stock'
          ? {
              supplierId: defaultSupplierPreFill.id,
              supplierName: defaultSupplierPreFill.name,
              supplierUrl: defaultSupplierPreFill.websiteUrl,
            }
          : {}),
        rating: 5.0,
        reviewsCount: 0,
        createdAt: nowIso,
      };

  const payload: Product = {
    ...(base as Product),
    id: isEditing ? editingProduct.id : base.id || `prod-${Date.now()}`,
    name: resolvedName,
    slug: resolvedSlug,
    ...(resolvedBanglaName ? { banglaName: resolvedBanglaName } : {}),
    category: form.category.trim(),
    subcategory: form.subcategory.trim() || undefined,
    subSubcategory: form.subSubcategory.trim() || undefined,
    childSubcategory: form.subSubcategory.trim() || undefined,
    brand: form.brand.trim(),
    price: priceNum,
    originalPrice: resolvedOriginalPrice,
    ...(typeof resolvedCostPrice === 'number' ? { costPrice: resolvedCostPrice } : {}),
    discountPercent: computedDiscountPercent,
    discountType: computedDiscountPercent > 0 ? 'percentage' : 'none',
    discountValue: computedDiscountPercent,
    stock: stockNum,
    stockStatus: resolvedStockStatus,
    ...(resolvedStockVerified !== undefined ? { stockVerified: resolvedStockVerified } : {}),
    ...(resolvedStockVerified === true
      ? {
          stockVerifiedAt:
            isEditing && editingProduct.stockVerified === true && !ownerEditedStockOnExisting
              ? editingProduct.stockVerifiedAt || nowIso
              : nowIso,
        }
      : {}),
    manualOutOfStock: form.manualOutOfStock ? true : undefined,
    lowStockThreshold: thresholdNum,
    unit: form.unit || 'পিস',
    negotiationMode: form.negotiationMode || 'global',
    ...(form.negotiationMode === 'custom'
      ? {
          negotiationDiscountType: form.negotiationDiscountType || 'fixed',
          negotiationMaxDiscount: Math.max(0, Number(form.negotiationMaxDiscount) || 0),
        }
      : {
          negotiationDiscountType: undefined,
          negotiationMaxDiscount: undefined,
        }),
    ...(form.negotiationFloorPrice.trim() !== '' && Number(form.negotiationFloorPrice) > 0
      ? { negotiationFloorPrice: Math.round(Number(form.negotiationFloorPrice)) }
      : { negotiationFloorPrice: undefined }),
    sku: resolvedSku,
    images: [...form.images],
    ...(Object.keys(cleanImageAlts).length > 0 ? { imageAlts: cleanImageAlts } : {}),
    videoUrl: safeVideo,
    videoSourceType: safeVideo
      ? form.videoSourceType ||
        (safeVideo.startsWith('media://productVideoMedia/') || safeVideo.startsWith('data:video')
          ? 'upload'
          : 'link')
      : undefined,
    shortDescription: resolvedShortDescription || undefined,
    description: resolvedDescription,
    tags: [...form.tags],
    productType: base.productType || 'own',
    rating: typeof base.rating === 'number' ? base.rating : 5.0,
    reviewsCount: typeof base.reviewsCount === 'number' ? base.reviewsCount : 0,
    isFeatured: form.isFeatured,
    status: targetStatus,
    publishStatus: targetStatus,
    freeDelivery: form.freeDelivery,
    weightKg: resolvedWeightKg,
    isPreOrder: form.isPreOrder,
    preOrderDate: form.isPreOrder && form.preOrderDate.trim() ? form.preOrderDate.trim() : undefined,
    seoTitle: autoSeoTitle,
    seoDescription: autoSeoDesc,
    updatedAt: nowIso,
  };

  if (form.variantsTouched || !isEditing) {
    payload.variationAxes = activeAxes;
    payload.variants = mappedVariants;

    // Sync legacy `sizes` & `colors` cleanly without clobbering existing color imageUrls
    const sizeAx = activeAxes.find((ax) => isSizeAxis(ax));
    payload.sizes = sizeAx
      ? sizeAx.values.map((v) => formatVariantValueDisplay(v, sizeAx.unit, sizeAx.kind)).filter(Boolean)
      : [];

    const colorAx = activeAxes.find((ax) => isColorAxis(ax));
    if (colorAx) {
      const existingColors = Array.isArray(editingProduct?.colors) ? editingProduct.colors : [];
      payload.colors = colorAx.values.map((v): ColorVariation => {
        const match = existingColors.find(
          (ec) => (ec.name || ec.colorName || '').trim().toLowerCase() === v.label.trim().toLowerCase()
        );
        return {
          name: v.label,
          ...(v.labelBn ? { nameBn: v.labelBn } : {}),
          ...(v.labelEn ? { nameEn: v.labelEn } : {}),
          hexCode: v.colorHex || match?.hexCode || resolveVariantColorHex(v.label),
          ...(v.imageUrl ? { imageUrl: v.imageUrl } : {}),
        };
      });
    } else {
      payload.colors = [];
    }
  }

  const unifiedSupplierOptions = buildUnifiedSupplierDropdownOptions(
    suppliers,
    sourcingLocations,
    true
  );
  const selectedSupplierId = (form.supplierId || '').trim();
  const matchedSupplierOption = selectedSupplierId
    ? unifiedSupplierOptions.find((opt) => opt.id === selectedSupplierId)
    : undefined;

  const trimmedSourceProductUrl = (form.supplierProductUrl || '').trim();
  const safeNormalizedSourceUrl = trimmedSourceProductUrl
    ? parseSafeHttpUrl(trimmedSourceProductUrl) || trimmedSourceProductUrl
    : undefined;

  if (selectedSupplierId && selectedSupplierId !== 'own-stock') {
    const resolvedSupplierName =
      matchedSupplierOption?.name ||
      (defaultSupplierPreFill?.id === selectedSupplierId ? defaultSupplierPreFill.name : '') ||
      editingProduct?.supplierName ||
      editingProduct?.sourcingVendorName ||
      duplicateSource?.supplierName ||
      duplicateSource?.sourcingVendorName ||
      '';

    payload.supplierId = selectedSupplierId;
    if (resolvedSupplierName) {
      payload.supplierName = resolvedSupplierName;
    }

    if (matchedSupplierOption?.sourceType === 'wholesaler') {
      payload.productType = 'own';
      payload.sourcingLocationId = matchedSupplierOption.id;
      payload.sourcingVendorName = matchedSupplierOption.name;
    } else if (
      matchedSupplierOption?.sourceType === 'dropshipping' ||
      defaultSupplierPreFill?.id === selectedSupplierId
    ) {
      payload.productType = 'dropshipping';
      delete (payload as any).sourcingLocationId;
      delete (payload as any).sourcingVendorName;
      delete (payload as any).sourcingAddress;
      delete (payload as any).sourcingPhone;
      delete (payload as any).sourcingMemo;
    }
  } else {
    delete (payload as any).supplierId;
    delete (payload as any).supplierName;
    delete (payload as any).sourcingLocationId;
    delete (payload as any).sourcingVendorName;
    delete (payload as any).sourcingAddress;
    delete (payload as any).sourcingPhone;
    delete (payload as any).sourcingMemo;
    payload.productType = 'own';
  }

  if (safeNormalizedSourceUrl) {
    payload.supplierProductUrl = safeNormalizedSourceUrl;
    payload.supplierUrl = safeNormalizedSourceUrl;
  } else {
    delete (payload as any).supplierProductUrl;
    delete (payload as any).supplierUrl;
  }

  Object.keys(payload).forEach((key) => {
    if ((payload as any)[key] === undefined) {
      delete (payload as any)[key];
    }
  });

  return reconcileProductStockFields(payload);
}
