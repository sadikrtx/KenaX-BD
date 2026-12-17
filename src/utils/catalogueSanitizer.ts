import type {
  HeroBannerItem,
  LandingPageRecord,
  PaymentGatewayConfig,
  Product,
  ProductVariant,
  SiteSettings,
} from '../types/index.ts';

// ============================================================================
// SINGLE SOURCE OF TRUTH: CATALOGUE, COPY, STOCK, PAYMENT & HERO SANITIZATION
// ============================================================================

const KNOWN_GIBBERISH_TOKENS = new Set([
  'rrtrt',
  'ddf',
  'ewew',
  'eewa',
  'wwefd',
  'dsaew',
  'wdsa',
  'dsa',
  'asd',
  'asdf',
  'asdfg',
  'qwerty',
  'qwert',
  'zxcv',
  'zxcvb',
  'dfgh',
  'fghj',
  'ghjk',
  'hjkl',
  'dfgghfgghhgjhj',
  'fgghhjkkjlkug',
  'test',
  'testing',
  'lorem',
  'ipsum',
]);

const KEYBOARD_SMASH_FRAGMENTS = [
  'dfg',
  'fgh',
  'ghj',
  'hjk',
  'jkl',
  'asd',
  'sdf',
  'qwe',
  'wer',
  'ert',
  'rty',
  'zxc',
  'xcv',
  'cvb',
  'vbn',
  'dsa',
  'fds',
  'gfd',
  'hgf',
  'jhg',
  'kjh',
  'lkj',
];

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSingleWordGibberish(word: string): boolean {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return false;
  if (KNOWN_GIBBERISH_TOKENS.has(clean)) return true;

  // Real short English acronyms/sizes/units (S, M, L, XL, XXL, BDT, COD, etc.)
  if (clean.length <= 2) return false;
  if (/^(xxl|xxxl|pcs|bdt|cod|sku|usd|ram|rom|rgb|led|usb|pro|max|new|hot|set|top|red|day|box|bag|cap|hat|zip|cut|fit|dry|old|buy|now|off|yes|our|you|all|any|for|and|the|with|from|made|size|free|soft|pure|good|best|high|long|full|half|wash|dark|blue|pink|gold|gray|grey|teal|wine|mint|navy|silk|lawn|item|care|home|kids|boys|girl|mens|baby|gown|pant|coat|belt|shoe|ring|case|wall|bed|mat)$/i.test(clean)) {
    return false;
  }

  // 4+ consecutive consonants (except common clusters like "ghts", "str", "tch", "ngth")
  const hasExtremeConsonantRun = /[bcdfghjklmnpqrstvwxz]{5,}/i.test(clean);
  if (hasExtremeConsonantRun) return true;

  // No vowels at all in a 3+ char Latin token (e.g. "rrtrt", "ddf", "wdsa", "wwefd")
  const vowelCount = (clean.match(/[aeiouy]/g) || []).length;
  if (clean.length >= 3 && vowelCount === 0) return true;

  // Very low vowel ratio in long token (e.g. "dfgghfgghhgjhj")
  if (clean.length >= 7 && vowelCount / clean.length < 0.16) return true;

  // Repeated character pairs / keyboard-row smash
  let smashHits = 0;
  for (const frag of KEYBOARD_SMASH_FRAGMENTS) {
    if (clean.includes(frag)) smashHits += 1;
  }
  if (smashHits >= 2 && clean.length >= 5) return true;
  if (smashHits >= 1 && clean.length <= 5 && vowelCount <= 1) return true;

  // Repeating 2-letter pattern like "ewew", "rtrt", "adad"
  if (/^([a-z]{2})\1+$/i.test(clean) && !/^(mama|papa|baba|kaka|dada|toto|coco|boho)$/i.test(clean)) {
    return true;
  }

  return false;
}

/**
 * Returns true if the given string is empty or consists of keyboard-smash / placeholder gibberish
 * (e.g. "dfgghfgghhgjhj\nfgghhjkkjlkug", "rrtrt", "ddf", "ewew", "wdsa", "dsaew").
 * Never flags valid Bangla copy or normal English product text.
 */
export function isGibberishOrEmptyText(raw?: string | null): boolean {
  const plain = stripHtmlTags(String(raw || ''));
  if (!plain) return true;

  // If text contains meaningful Bangla characters, check if it's real Bangla text
  const banglaChars = (plain.match(/[\u0980-\u09FF]/g) || []).length;
  if (banglaChars >= 3) return false;

  const words = plain
    .split(/[\s,.;:!?/\\|()[\]{}"'`~@#$%^&*+=<>_-]+/)
    .map((w) => w.trim())
    .filter((w) => /[a-zA-Z]/.test(w));

  if (words.length === 0) {
    // Only punctuation or symbols
    return !/[\u0980-\u09FF0-9]/.test(plain);
  }

  const gibberishCount = words.filter((w) => isSingleWordGibberish(w)).length;
  if (words.length === 1) return gibberishCount === 1;
  return gibberishCount / words.length >= 0.6;
}

/**
 * Checks specifically whether a non-empty string looks like gibberish (not merely empty).
 */
export function isGibberishText(raw?: string | null): boolean {
  const plain = stripHtmlTags(String(raw || ''));
  if (!plain) return false;
  return isGibberishOrEmptyText(plain);
}

// ============================================================================
// TYPO CLEANUP & COLOR NORMALIZATION
// ============================================================================

const TEXT_TYPO_REPLACEMENTS: Array<[RegExp, string]> = [
  [/Readymate\s+Theere\s+pices/gi, 'Readymade Three Piece'],
  [/Readymate\s+Three\s+pices/gi, 'Readymade Three Piece'],
  [/Readymate/gi, 'Readymade'],
  [/Theere\s+pices/gi, 'Three Piece'],
  [/Official\s+genuinWater\s+Proof\s+Bedsheet\s+Set/gi, 'Official Genuine Water Proof Bedsheet Set'],
  [/genuinWater/gi, 'Genuine Water'],
  [/\bLite\s+perple\b/gi, 'Light Purple'],
  [/\bLite\s+purple\b/gi, 'Light Purple'],
  [/\blite\s+wash\b/gi, 'Light Wash'],
  [/\bLite\s+wash\b/g, 'Light Wash'],
];

export function sanitizeProductTextTypos(raw?: string | null): string {
  let out = String(raw ?? '');
  if (!out) return out;
  for (const [pattern, replacement] of TEXT_TYPO_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function isInvalidNumericColorName(name?: string | null): boolean {
  const trimmed = String(name || '').trim();
  if (!trimmed) return true;
  return /^[0-9০-৯]+$/.test(trimmed);
}

const COLOR_CANONICAL_MAP: Record<string, string> = {
  কালো: 'black',
  black: 'black',
  সাদা: 'white',
  white: 'white',
  লাল: 'red',
  red: 'red',
  নীল: 'blue',
  blue: 'blue',
  সবুজ: 'green',
  green: 'green',
  হলুদ: 'yellow',
  yellow: 'yellow',
  কমলা: 'orange',
  orange: 'orange',
  গোলাপি: 'pink',
  গোলাপী: 'pink',
  pink: 'pink',
  বেগুনি: 'purple',
  বেগুনী: 'purple',
  purple: 'purple',
  ধূসর: 'grey',
  grey: 'grey',
  gray: 'grey',
  বাদামী: 'brown',
  বাদামি: 'brown',
  brown: 'brown',
  মেরুন: 'maroon',
  maroon: 'maroon',
  'নেভি ব্লু': 'navy blue',
  navy: 'navy blue',
  'navy blue': 'navy blue',
  টিল: 'teal',
  teal: 'teal',
  সোনালি: 'gold',
  সোনালী: 'gold',
  gold: 'gold',
  golden: 'gold',
  ওয়াইন: 'wine',
  ওয়াইন: 'wine',
  wine: 'wine',
  'lite perple': 'light purple',
  'light purple': 'light purple',
  'lite purple': 'light purple',
  'lite wash': 'light wash',
  'light wash': 'light wash',
};

export function canonicalizeColorKey(name?: string | null): string {
  const cleaned = sanitizeProductTextTypos(String(name || '')).trim().toLowerCase().replace(/\s+/g, ' ');
  return COLOR_CANONICAL_MAP[cleaned] || cleaned;
}

// ============================================================================
// PLACEHOLDER STOCK 999 DETECTION & SINGLE SOURCE OF TRUTH RESOLUTION
// ============================================================================

/**
 * Returns true when a variation explicitly tracks a numeric stock count (`>= 0`).
 * `null` / `undefined` / non-finite means stock is NOT tracked for this variation (always orderable unless manually marked out of stock).
 */
export function isVariantStockTracked(variant?: Partial<ProductVariant> | null): boolean {
  if (!variant) return false;
  return typeof variant.stock === 'number' && Number.isFinite(variant.stock);
}

/**
 * Returns true if a variation is unavailable on the storefront:
 * - Pre-order products are always available.
 * - Whole-product manual stock-out toggle (`product.manualOutOfStock`) makes every variation unavailable.
 * - Per-variation manual stock-out toggle (`variant.manualOutOfStock`) makes ONLY that variation unavailable
 *   (independent of stock numbers, works even when stock is empty/untracked).
 * - If variation stock is tracked (numeric), `<= 0` makes that variation unavailable.
 * - If variation stock is untracked (`null` / `undefined`), it is NEVER out of stock.
 */
export function isVariantUnavailableOnStorefront(
  variant?: Partial<ProductVariant> | null,
  product?: Partial<Product> | null
): boolean {
  if (product?.isPreOrder) return false;
  if (product?.manualOutOfStock) return true;
  if (!variant) return false;
  if (variant.manualOutOfStock) return true;
  if (!isVariantStockTracked(variant)) return false;
  return Math.round(variant.stock as number) <= 0;
}

/**
 * Returns true if the product has variation rows and NONE of them have a tracked numeric stock count.
 */
export function areAllVariantsUntracked(product?: Partial<Product> | null): boolean {
  if (!product) return false;
  const variants = Array.isArray(product.variants) ? product.variants : [];
  return variants.length > 0 && variants.every((v) => !isVariantStockTracked(v));
}

/**
 * Returns true if the product has at least one untracked variation row.
 */
export function hasAnyUntrackedVariant(product?: Partial<Product> | null): boolean {
  if (!product) return false;
  const variants = Array.isArray(product.variants) ? product.variants : [];
  return variants.some((v) => !isVariantStockTracked(v));
}

/**
 * Returns true if stock is effectively untracked at the product level:
 * - Products with variants: true when all variant rows are untracked (`stock: null/undefined`).
 * - Simple products (no variants): true when `product.stock` is `null` or `undefined`.
 */
export function isProductStockUntracked(product?: Partial<Product> | null): boolean {
  if (!product) return false;
  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (variants.length > 0) {
    return variants.every((v) => !isVariantStockTracked(v));
  }
  return product.stock === null || product.stock === undefined;
}

/**
 * Returns true if a product's stock is an unverified placeholder value (`999`)
 * with no verified non-999 per-variant stock counts.
 */
export function isPlaceholderStock999(product?: Partial<Product> | null): boolean {
  if (!product) return false;
  // Explicit verification flag ALWAYS wins — verified stock (including 999) is never a placeholder
  if (product.stockVerified === true) return false;
  if (product.isPreOrder) return false;
  if (product.stockStatus === 'upcoming') return false;

  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (variants.length > 0) {
    const tracked = variants.filter((v) => isVariantStockTracked(v));
    if (tracked.length === 0) return false;
    if (tracked.every((v) => v.stockVerified === true)) return false;
    const sum = tracked.reduce((acc, v) => {
      const s = Number(v.stock);
      return acc + (Number.isFinite(s) && s > 0 ? Math.round(s) : 0);
    }, 0);
    if (sum === 999) return true;
    if (tracked.every((v) => Math.round(Number(v.stock)) === 999)) return true;
    return false;
  }

  if (product.stock === null || product.stock === undefined) return false;
  const rawStock = Math.round(Number(product.stock));
  return rawStock === 999;
}

/**
 * Non-destructive check for Rule 5 reporting:
 * Detects whether a product carries a `999` or `1000` placeholder value on either
 * its product-level stock or any variation row's stock. Never rewrites stored data.
 */
export function hasPlaceholderStock999Or1000(product?: Partial<Product> | null): {
  hasAny: boolean;
  productLevel: boolean;
  variantCount: number;
} {
  if (!product) return { hasAny: false, productLevel: false, variantCount: 0 };
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const variantCount = variants.filter((v) => {
    if (!isVariantStockTracked(v)) return false;
    const n = Math.round(Number(v.stock));
    return n === 999 || n === 1000;
  }).length;
  const rawProd =
    typeof product.stock === 'number' && Number.isFinite(product.stock)
      ? Math.round(product.stock)
      : null;
  const productLevel = rawProd === 999 || rawProd === 1000;
  return {
    hasAny: productLevel || variantCount > 0,
    productLevel,
    variantCount,
  };
}

/**
 * Summarizes how many products in a catalog carry `999` or `1000` placeholder stock
 * (non-destructive reporting only).
 */
export function countPlaceholderStockProducts(products: Array<Partial<Product>>): {
  totalProductsWithPlaceholder: number;
  productLevelCount: number;
  variantLevelProductCount: number;
  totalPlaceholderVariants: number;
  productIds: string[];
} {
  let totalProductsWithPlaceholder = 0;
  let productLevelCount = 0;
  let variantLevelProductCount = 0;
  let totalPlaceholderVariants = 0;
  const productIds: string[] = [];

  for (const p of products) {
    const check = hasPlaceholderStock999Or1000(p);
    if (check.hasAny) {
      totalProductsWithPlaceholder += 1;
      if (p?.id) productIds.push(String(p.id));
    }
    if (check.productLevel) productLevelCount += 1;
    if (check.variantCount > 0) {
      variantLevelProductCount += 1;
      totalPlaceholderVariants += check.variantCount;
    }
  }

  return {
    totalProductsWithPlaceholder,
    productLevelCount,
    variantLevelProductCount,
    totalPlaceholderVariants,
    productIds,
  };
}

/**
 * Single Source of Truth for a product's total tracked stock:
 * - If the product has `variants` rows, total stock is the sum of its TRACKED numeric variant stocks.
 *   (Untracked `null`/`undefined` variants contribute 0 to the numeric sum and are identified via `isProductStockUntracked`.)
 * - For products without `variants`, stock lives on `product.stock`.
 */
export function getAuthoritativeProductStock(product?: Partial<Product> | null): number {
  if (!product) return 0;
  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (variants.length > 0) {
    return variants.reduce((sum, v) => {
      if (!isVariantStockTracked(v)) return sum;
      const s = Number(v.stock);
      return sum + (Number.isFinite(s) && s > 0 ? Math.round(s) : 0);
    }, 0);
  }

  if (product.stock === null || product.stock === undefined) return 0;
  const raw = Number(product.stock);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
}

/**
 * Non-destructive catalog normalizer applied to loaded products (runtime & admin cleanup):
 * - Fixes known typos (`Readymate Theere pices`, `Lite perple`, `lite wash`, `Official genuinWater Proof...`)
 * - Strips gibberish `shortDescription` (e.g. `dfgghfgghhgjhj`) without inventing copy
 * - Strips numeric-only color values (`1`, `2`, `3`, `4`) and deduplicates Bangla/English color equivalents
 * - Reconciles stale top-level `stock: 999` when variants have real verified stock counts
 */
export function normalizeCatalogProduct(product: Product): Product {
  if (!product) return product;

  let changed = false;
  const next: Product = { ...product };

  const cleanSub = product.subcategory ? sanitizeProductTextTypos(product.subcategory) : product.subcategory;
  if (cleanSub !== product.subcategory) {
    next.subcategory = cleanSub;
    changed = true;
  }

  const cleanSubSub = product.subSubcategory ? sanitizeProductTextTypos(product.subSubcategory) : product.subSubcategory;
  if (cleanSubSub !== product.subSubcategory) {
    next.subSubcategory = cleanSubSub;
    changed = true;
  }

  const cleanChildSub = product.childSubcategory ? sanitizeProductTextTypos(product.childSubcategory) : product.childSubcategory;
  if (cleanChildSub !== product.childSubcategory) {
    next.childSubcategory = cleanChildSub;
    changed = true;
  }

  if (product.description) {
    const cleanDesc = sanitizeProductTextTypos(product.description);
    if (cleanDesc !== product.description) {
      next.description = cleanDesc;
      changed = true;
    }
  }

  if (product.shortDescription) {
    if (isGibberishText(product.shortDescription)) {
      next.shortDescription = '';
      changed = true;
    } else {
      const cleanShort = sanitizeProductTextTypos(product.shortDescription);
      if (cleanShort !== product.shortDescription) {
        next.shortDescription = cleanShort;
        changed = true;
      }
    }
  }

  // Clean legacy `colors` array (strip numeric-only "1","2","3","4", fix typos, deduplicate canonical colors)
  if (Array.isArray(product.colors) && product.colors.length > 0) {
    const seen = new Set<string>();
    const cleanedColors = product.colors
      .map((c) => {
        const rawName = String(c?.name || c?.colorName || '').trim();
        const fixedName = sanitizeProductTextTypos(rawName);
        if (isInvalidNumericColorName(fixedName)) return null;
        const canon = canonicalizeColorKey(fixedName);
        if (seen.has(canon)) return null;
        seen.add(canon);
        if (fixedName !== rawName) {
          return {
            ...c,
            name: fixedName,
            ...(c.colorName ? { colorName: fixedName } : {}),
          };
        }
        return c;
      })
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    if (
      cleanedColors.length !== product.colors.length ||
      cleanedColors.some((c, i) => c !== product.colors![i])
    ) {
      next.colors = cleanedColors;
      changed = true;
    }
  }

  // Clean `variationAxes` color values
  if (Array.isArray(product.variationAxes) && product.variationAxes.length > 0) {
    let axesChanged = false;
    const cleanedAxes = product.variationAxes
      .map((ax) => {
        const isColor = ax.kind === 'color' || /color|colour|রং|রঙ|কালার/i.test(ax.typeName || '');
        if (!isColor || !Array.isArray(ax.values)) return ax;
        const seen = new Set<string>();
        const vals = ax.values
          .map((v) => {
            const fixed = sanitizeProductTextTypos(v.label || '').trim();
            if (isInvalidNumericColorName(fixed)) {
              axesChanged = true;
              return null;
            }
            const canon = canonicalizeColorKey(fixed);
            if (seen.has(canon)) {
              axesChanged = true;
              return null;
            }
            seen.add(canon);
            if (fixed !== v.label) {
              axesChanged = true;
              return { ...v, label: fixed };
            }
            return v;
          })
          .filter((v): v is NonNullable<typeof v> => Boolean(v));
        return { ...ax, values: vals };
      })
      .filter((ax) => Array.isArray(ax.values) && ax.values.length > 0);

    if (axesChanged || cleanedAxes.length !== product.variationAxes.length) {
      next.variationAxes = cleanedAxes;
      changed = true;
    }
  }

  // Clean `variants` rows (fix typos in color/name/attributes, strip numeric-only color rows)
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    let variantsChanged = false;
    const cleanedVariants = product.variants
      .map((v) => {
        const fixedColor = v.color ? sanitizeProductTextTypos(v.color).trim() : v.color;
        if (fixedColor && isInvalidNumericColorName(fixedColor)) {
          variantsChanged = true;
          return null;
        }
        const fixedName = v.name ? sanitizeProductTextTypos(v.name) : v.name;
        let nextAttrs = v.attributes;
        if (v.attributes) {
          const updatedAttrs: Record<string, string> = {};
          let attrsModified = false;
          for (const [k, val] of Object.entries(v.attributes)) {
            const fixedVal = sanitizeProductTextTypos(val).trim();
            if (/color|colour|রং|রঙ|কালার/i.test(k) && isInvalidNumericColorName(fixedVal)) {
              variantsChanged = true;
              return null;
            }
            if (fixedVal !== val) attrsModified = true;
            updatedAttrs[k] = fixedVal;
          }
          if (attrsModified) {
            nextAttrs = updatedAttrs;
            variantsChanged = true;
          }
        }
        if (fixedColor !== v.color || fixedName !== v.name || nextAttrs !== v.attributes) {
          variantsChanged = true;
          return {
            ...v,
            ...(fixedColor !== undefined ? { color: fixedColor } : {}),
            ...(fixedName !== undefined ? { name: fixedName } : {}),
            ...(nextAttrs !== undefined ? { attributes: nextAttrs } : {}),
          };
        }
        return v;
      })
      .filter((v): v is NonNullable<typeof v> => Boolean(v));

    if (variantsChanged || cleanedVariants.length !== product.variants.length) {
      next.variants = cleanedVariants;
      changed = true;
    }
  }

  // Reconcile stale top-level stock: 999 when variants have verified real stock counts
  if (Number(next.stock) === 999 && Array.isArray(next.variants) && next.variants.length > 0) {
    const hasRealVariantStocks = next.variants.some(
      (v) => typeof v?.stock === 'number' && v.stock >= 0 && v.stock !== 999
    );
    if (hasRealVariantStocks) {
      const realTotal = getAuthoritativeProductStock(next);
      if (realTotal !== next.stock) {
        next.stock = realTotal;
        changed = true;
      }
    }
  }

  return changed ? next : product;
}

// ============================================================================
// LANDING PAGE CONTENT COMPLETENESS CHECK (Item 2)
// ============================================================================

function isLandingPageTextSmashGibberish(raw?: string | null): boolean {
  const plain = stripHtmlTags(String(raw || ''));
  if (!plain) return false;
  const banglaChars = (plain.match(/[\u0980-\u09FF]/g) || []).length;
  if (banglaChars >= 2) return false;

  const words = plain
    .split(/[\s,.;:!?/\\|()[\]{}"'`~@#$%^&*+=<>_-]+/)
    .map((w) => w.trim())
    .filter((w) => /[a-zA-Z]/.test(w));
  if (words.length === 0) return false;

  const smashCount = words.filter((w) => {
    const clean = w.toLowerCase().replace(/[^a-z]/g, '');
    if (!clean) return false;
    // Allow common campaign/testing labels an owner intentionally types (e.g. "test", "testing")
    if (clean === 'test' || clean === 'testing' || clean === 'demo') return false;
    return isSingleWordGibberish(w);
  }).length;

  if (words.length === 1) return smashCount === 1;
  return smashCount / words.length >= 0.6;
}

export function isLandingPageContentIncomplete(
  page?: LandingPageRecord | null
): { incomplete: boolean; reasonsBn: string[] } {
  if (!page) return { incomplete: true, reasonsBn: ['পেজ পাওয়া যায়নি'] };

  const reasons: string[] = [];

  const effectivePageName =
    String(page.name || '').trim() ||
    (page.productSource === 'standalone' ? String(page.standaloneProduct?.name || '').trim() : '');
  if (!effectivePageName || isLandingPageTextSmashGibberish(effectivePageName)) {
    reasons.push('পেজের নাম অসম্পূর্ণ বা এলোমেলো');
  }

  if (page.slug && isLandingPageTextSmashGibberish(page.slug)) {
    reasons.push('লিংক (slug) অর্থবহ নয়');
  }

  if (page.hero?.headline && isLandingPageTextSmashGibberish(page.hero.headline)) {
    reasons.push('হিরো শিরোনাম এলোমেলো');
  }

  if (page.hero?.supportLine && isLandingPageTextSmashGibberish(page.hero.supportLine)) {
    reasons.push('হিরো সাব-লাইন এলোমেলো');
  }

  const nonEmptyFeatures = (Array.isArray(page.features) ? page.features : []).filter(
    (f) => String(f?.title || '').trim() || String(f?.detail || '').trim()
  );
  if (
    nonEmptyFeatures.length > 0 &&
    nonEmptyFeatures.every(
      (f) =>
        (!String(f?.title || '').trim() || isLandingPageTextSmashGibberish(f?.title)) &&
        (!String(f?.detail || '').trim() || isLandingPageTextSmashGibberish(f?.detail))
    )
  ) {
    reasons.push('ফিচার কনটেন্ট বাকি');
  }

  const nonEmptyWhyList = (Array.isArray(page.whyChooseUs) ? page.whyChooseUs : []).filter(
    (w) => String(w || '').trim()
  );
  if (
    nonEmptyWhyList.length > 0 &&
    nonEmptyWhyList.every((w) => isLandingPageTextSmashGibberish(w))
  ) {
    reasons.push('কেন কিনবেন অংশের কনটেন্ট বাকি');
  }

  const nonEmptyReviews = (Array.isArray(page.reviews) ? page.reviews : []).filter(
    (r) => String(r?.name || '').trim() || String(r?.comment || '').trim()
  );
  if (
    nonEmptyReviews.length > 0 &&
    nonEmptyReviews.every(
      (r) =>
        (String(r?.name || '').trim() && isLandingPageTextSmashGibberish(r?.name)) ||
        (String(r?.comment || '').trim() && isLandingPageTextSmashGibberish(r?.comment))
    )
  ) {
    reasons.push('রিভিউ অংশে এলোমেলো লেখা');
  }

  const nonEmptyQaItems = (Array.isArray(page.qaItems) ? page.qaItems : []).filter(
    (q) => String(q?.question || '').trim() || String(q?.answer || '').trim()
  );
  if (
    nonEmptyQaItems.length > 0 &&
    nonEmptyQaItems.every(
      (q) =>
        (String(q?.question || '').trim() && isLandingPageTextSmashGibberish(q?.question)) ||
        (String(q?.answer || '').trim() && isLandingPageTextSmashGibberish(q?.answer))
    )
  ) {
    reasons.push('প্রশ্ন-উত্তর অংশের কনটেন্ট বাকি');
  }

  return {
    incomplete: reasons.length > 0,
    reasonsBn: reasons,
  };
}

// ============================================================================
// PAYMENT GATEWAY PLACEHOLDER GUARD & SINGLE SOURCE OF TRUTH (Item 3)
// ============================================================================

export const OFFICIAL_BKASH_NUMBER = '01887713212';
export const OFFICIAL_NAGAD_NUMBER = '01887713212';
const LEGACY_WRONG_BKASH_NUMBER = '01719143897';

const KNOWN_PLACEHOLDER_NUMBERS = new Set([
  '019123456789',
  '01912345678',
  '01512345678',
  '01712345678',
  '01812345678',
  '01612345678',
  '01700000000',
  '01800000000',
  '01900000000',
  '01000000000',
  '12345678901',
]);

/**
 * Returns true if a receiving payment number is empty, masked/placeholder (`01912-345678-9`,
 * `01XXXXXXXXX`, `4111-XXXX`, `2050XXXX`, etc.), and MUST NEVER be displayed to customers.
 */
export function isPlaceholderPaymentNumber(raw?: string | null): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return true;
  if (/x{3,}/i.test(trimmed)) return true;
  if (/placeholder|sample|dummy|example|01912-345678/i.test(trimmed)) return true;
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return true;
  if (KNOWN_PLACEHOLDER_NUMBERS.has(digits)) return true;
  if (/^(\d)\1{7,}$/.test(digits)) return true;
  return false;
}

/**
 * Sanitizes stored SiteSettings payment gateways so:
 * - Legacy wrong bKash `01719143897` (WhatsApp number) is corrected to `01887713212`.
 * - Placeholder Rocket `01912-345678-9` is cleared & disabled so customers never see placeholder numbers.
 * - Existing valid live numbers are strictly preserved.
 */
export function normalizeStorePaymentSettings<T extends Partial<SiteSettings>>(settings: T): T {
  if (!settings) return settings;
  let changed = false;
  const next: Record<string, any> = { ...settings };

  if (String(next.bkashNumber || '').replace(/\D/g, '') === LEGACY_WRONG_BKASH_NUMBER) {
    next.bkashNumber = OFFICIAL_BKASH_NUMBER;
    changed = true;
  }

  if (next.rocketNumber && isPlaceholderPaymentNumber(next.rocketNumber)) {
    next.rocketNumber = '';
    changed = true;
  }

  if (Array.isArray(next.paymentGateways)) {
    let gwChanged = false;
    const cleanedGateways: PaymentGatewayConfig[] = next.paymentGateways.map((gw: PaymentGatewayConfig) => {
      if (!gw) return gw;
      const idOrName = `${gw.id || ''} ${gw.name || ''}`.toLowerCase();
      const digits = String(gw.accountNumber || '').replace(/\D/g, '');

      if (idOrName.includes('bkash') && digits === LEGACY_WRONG_BKASH_NUMBER) {
        gwChanged = true;
        return { ...gw, accountNumber: OFFICIAL_BKASH_NUMBER };
      }

      if (gw.accountNumber && isPlaceholderPaymentNumber(gw.accountNumber)) {
        gwChanged = true;
        return { ...gw, accountNumber: '', isEnabled: false };
      }

      return gw;
    });

    if (gwChanged) {
      next.paymentGateways = cleanedGateways;
      changed = true;
    }
  }

  return changed ? (next as T) : settings;
}

// ============================================================================
// ADDRESS DEDUPLICATION (Item 4)
// ============================================================================

/**
 * Joins address fragments cleanly and deduplicates repeated segments
 * (e.g. ["Dhanmondi, Dhaka", "Dhanmondi", "Dhaka"] -> "Dhanmondi, Dhaka").
 */
export function formatDeduplicatedAddress(
  parts: Array<string | undefined | null>
): string {
  const tokens: string[] = [];
  const seenNormalized = new Set<string>();

  for (const part of parts) {
    if (!part) continue;
    const subParts = String(part)
      .split(/[,،]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const seg of subParts) {
      const norm = seg.toLowerCase().replace(/\s+/g, ' ');
      if (!norm || seenNormalized.has(norm)) continue;
      seenNormalized.add(norm);
      tokens.push(seg);
    }
  }

  return tokens.join(', ');
}

// ============================================================================
// HERO BANNER ELECTRONICS / EXTERNAL STOCK IMAGE GUARD (Item 6)
// ============================================================================

const DISALLOWED_HERO_IMAGE_PATTERNS = [
  /photo-1550009158-9ebf69173e03/i, // Sony headphone / Logitech keyboard electronics Unsplash photo
  /images\.unsplash\.com/i, // External Unsplash stock photos
];

export function isDisallowedExternalHeroImage(url?: string | null): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return false;
  return DISALLOWED_HERO_IMAGE_PATTERNS.some((rx) => rx.test(trimmed));
}

/**
 * Returns true if the hero slide has a valid owner-configured desktop or mobile image
 * (non-empty and not a disallowed external stock photo).
 */
export function hasValidOwnerHeroImage(slide?: HeroBannerItem | null): boolean {
  if (!slide) return false;
  const desktop = String(slide.image || '').trim();
  const mobile = String(slide.mobileImage || '').trim();
  const desktopValid = Boolean(desktop) && !isDisallowedExternalHeroImage(desktop);
  const mobileValid = Boolean(mobile) && !isDisallowedExternalHeroImage(mobile);
  return desktopValid || mobileValid;
}

/**
 * Sanitizes owner-configured hero slides without EVER pulling or injecting product,
 * category, or new-arrival images. Disallowed external stock URLs are cleared to ''
 * so only owner-uploaded/configured images render.
 */
export function sanitizeOwnerHeroBanners(
  banners: HeroBannerItem[] | undefined | null
): HeroBannerItem[] {
  if (!Array.isArray(banners) || banners.length === 0) return [];

  return banners
    .filter((slide): slide is HeroBannerItem => Boolean(slide && typeof slide === 'object'))
    .map((slide) => {
      const deskDisallowed = isDisallowedExternalHeroImage(slide.image);
      const mobDisallowed = isDisallowedExternalHeroImage(slide.mobileImage);
      if (!deskDisallowed && !mobDisallowed) return slide;
      return {
        ...slide,
        image: deskDisallowed ? '' : slide.image,
        mobileImage: mobDisallowed ? '' : slide.mobileImage,
      };
    });
}

/**
 * Legacy export retained for backwards compatibility — strictly owner-only.
 * Products are intentionally ignored and NEVER injected into hero banners.
 */
export function sanitizeHeroBannersWithStoreProducts(
  banners: HeroBannerItem[] | undefined,
  _products: Product[] = []
): HeroBannerItem[] {
  return sanitizeOwnerHeroBanners(banners);
}

