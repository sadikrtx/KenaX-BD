import type {
  Product,
  CategoryItem,
  SiteSettings,
  HomeSliderSectionsSettings,
  HomeProductTabSection,
  ProductSectionSourceType,
  Order,
} from '../types';
import type {
  HomepageProductSliderConfig,
  ProductSliderAutoRule,
} from './homepageSectionsEngine';
import { sortProductsByPagePriority } from './productPriorityUtils';
import { toBanglaDigits } from './formatters';

export type HomeCollectionTabId =
  | 'popular'
  | 'trending'
  | 'fashion'
  | 'best-sales'
  | 'hot-deals';

export interface HomeCollectionTabDefinition {
  id: HomeCollectionTabId;
  defaultLabel: string;
  defaultLabelBn: string;
  tagPriorityKey: string;
  defaultSourceType: ProductSectionSourceType;
  defaultSourceValue?: string;
}

export const PRODUCT_SECTION_SOURCE_OPTIONS: Array<{
  id: ProductSectionSourceType;
  labelBn: string;
  group: 'auto' | 'custom';
}> = [
  { id: 'auto_popular', labelBn: 'স্বয়ংক্রিয়: জনপ্রিয় (সবচেয়ে বেশি অর্ডার)', group: 'auto' },
  { id: 'auto_trending', labelBn: 'স্বয়ংক্রিয়: ট্রেন্ডিং (সাম্প্রতিক জনপ্রিয়)', group: 'auto' },
  { id: 'auto_best_sales', labelBn: 'স্বয়ংক্রিয়: বেস্ট সেলস (টপ সোল্ড)', group: 'auto' },
  { id: 'auto_hot_deals', labelBn: 'স্বয়ংক্রিয়: হট ডিল (ছাড়ের পণ্য)', group: 'auto' },
  { id: 'category', labelBn: 'ক্যাটাগরি', group: 'custom' },
  { id: 'tag', labelBn: 'ট্যাগ / কালেকশন', group: 'custom' },
  { id: 'manual', labelBn: 'বাছাই করা পণ্য', group: 'custom' },
];

export const SECTION_1_TABS: HomeCollectionTabDefinition[] = [
  {
    id: 'popular',
    defaultLabel: 'Popular',
    defaultLabelBn: 'জনপ্রিয়',
    tagPriorityKey: 'tag:Popular',
    defaultSourceType: 'auto_popular',
  },
  {
    id: 'trending',
    defaultLabel: 'Trending',
    defaultLabelBn: 'ট্রেন্ডিং',
    tagPriorityKey: 'tag:Trending',
    defaultSourceType: 'auto_trending',
  },
  {
    id: 'fashion',
    defaultLabel: 'Fashion',
    defaultLabelBn: 'ফ্যাশন',
    tagPriorityKey: 'category:Fashion & Clothing',
    defaultSourceType: 'category',
    defaultSourceValue: 'Fashion & Clothing',
  },
];

export const SECTION_2_TABS: HomeCollectionTabDefinition[] = [
  {
    id: 'best-sales',
    defaultLabel: 'Best Sales',
    defaultLabelBn: 'বেস্ট সেলস',
    tagPriorityKey: 'tag:Best Sellers',
    defaultSourceType: 'auto_best_sales',
  },
  {
    id: 'hot-deals',
    defaultLabel: 'Hot Deals',
    defaultLabelBn: 'হট ডিল',
    tagPriorityKey: 'tag:Deals',
    defaultSourceType: 'auto_hot_deals',
  },
];

export const ALL_HOME_COLLECTION_TABS: HomeCollectionTabDefinition[] = [
  ...SECTION_1_TABS,
  ...SECTION_2_TABS,
];

function hasMatchingTag(product: Product, keywords: string[]): boolean {
  if (!Array.isArray(product.tags) || product.tags.length === 0) return false;
  return product.tags.some((raw) => {
    const clean = String(raw || '').trim().toLowerCase();
    if (!clean) return false;
    return keywords.some((kw) => clean === kw || clean.includes(kw));
  });
}

function hasRealDiscount(product: Product): boolean {
  const price = Number(product.price || 0);
  const orig = Number(product.originalPrice || 0);
  return orig > price && price > 0;
}

function getProductDiscountAmount(product: Product): number {
  const price = Number(product.price || 0);
  const orig = Number(product.originalPrice || 0);
  if (orig > price && price > 0) return orig - price;
  return 0;
}

function getProductSalesScore(product: Product): number {
  const sold = Number((product as Product & { soldCount?: number }).soldCount || 0);
  const orders = Number((product as Product & { orderCount?: number }).orderCount || 0);
  const reviews = Number(product.reviewsCount || 0);
  const rating = Number(product.rating || 0);
  const bestFlag = product.isBestSeller ? 100 : 0;
  const featuredFlag = product.isFeatured ? 30 : 0;
  return bestFlag + featuredFlag + sold * 10 + orders * 10 + reviews * 3 + rating;
}

/**
 * Matches a published product against one of the Homepage Tabbed Slider collections
 * using the store's real product tags, flags, categories, and discounts.
 */
export function doesProductMatchHomeCollection(
  product: Product,
  collectionId: string | null | undefined
): boolean {
  if (!collectionId) return true;
  const key = collectionId.trim().toLowerCase();
  const badge = String(product.saleBadge || '').trim().toLowerCase();
  const category = String(product.category || '').trim().toLowerCase();
  const subcategory = String(product.subcategory || '').trim().toLowerCase();
  const categoriesList = Array.isArray((product as Product & { categories?: string[] }).categories)
    ? ((product as Product & { categories?: string[] }).categories || []).map((c) =>
        String(c || '').trim().toLowerCase()
      )
    : [];

  switch (key) {
    case 'popular': {
      return (
        Boolean(product.isFeatured) ||
        badge === 'featured' ||
        badge === 'popular' ||
        hasMatchingTag(product, ['popular', 'featured', 'জনপ্রিয়']) ||
        (Number(product.reviewsCount || 0) > 0 && Number(product.rating || 0) >= 4.5)
      );
    }

    case 'trending': {
      return (
        Boolean(product.isTrending) ||
        badge === 'trending' ||
        hasMatchingTag(product, ['trending', 'ট্রেন্ডিং'])
      );
    }

    case 'fashion': {
      return (
        category.includes('fashion') ||
        category.includes('clothing') ||
        category.includes('পোশাক') ||
        category.includes('ফ্যাশন') ||
        subcategory.includes('fashion') ||
        subcategory.includes('women') ||
        subcategory.includes('men') ||
        categoriesList.some((c) => c.includes('fashion') || c.includes('clothing')) ||
        hasMatchingTag(product, ['fashion', 'clothing', 'ফ্যাশন', 'পোশাক'])
      );
    }

    case 'best-sales':
    case 'bestsellers':
    case 'best-sellers': {
      return (
        Boolean(product.isBestSeller) ||
        badge === 'best seller' ||
        badge === 'best sales' ||
        badge === 'bestseller' ||
        hasMatchingTag(product, ['best sales', 'best seller', 'best sellers', 'bestseller', 'বেস্ট সেল'])
      );
    }

    case 'hot-deals':
    case 'deals':
    case 'flash-sale': {
      return (
        Boolean(product.isHot) ||
        badge === 'hot' ||
        badge === 'hot deal' ||
        badge === 'hot deals' ||
        badge === 'flash sale' ||
        hasMatchingTag(product, ['hot deal', 'hot deals', 'hot', 'flash sale', 'flash', 'deal', 'deals', 'offer']) ||
        hasRealDiscount(product)
      );
    }

    default: {
      return hasMatchingTag(product, [key]) || badge === key;
    }
  }
}

/**
 * Returns real published products belonging to a homepage collection tab,
 * sorted by page priority so the store's merchandising order is respected.
 * For automatic ranking tabs like 'best-sales', falls back to top-sold/featured published products
 * when no product has an explicit 'best-seller' tag so configured tabs never vanish silently.
 */
export function getProductsForHomeCollection(
  publishedProducts: Product[],
  collectionId: HomeCollectionTabId | string
): Product[] {
  const def = ALL_HOME_COLLECTION_TABS.find((t) => t.id === collectionId);
  const filtered = publishedProducts.filter((p) =>
    doesProductMatchHomeCollection(p, collectionId)
  );
  if (filtered.length > 0) {
    return sortProductsByPagePriority(filtered, def?.tagPriorityKey || 'home');
  }
  const key = String(collectionId || '').trim().toLowerCase();
  if (
    (key === 'best-sales' || key === 'popular' || key === 'trending' || key === 'hot-deals') &&
    publishedProducts.length > 0
  ) {
    const ranked = [...publishedProducts].sort(
      (a, b) => getProductSalesScore(b) - getProductSalesScore(a)
    );
    return sortProductsByPagePriority(ranked, def?.tagPriorityKey || 'home');
  }
  return [];
}

/**
 * Resolves the list of product-slider tab sections for `section1` (স্লাইডার ১) or `section2` (স্লাইডার ২).
 * Preserves existing `tabSections`, `tabLabels`, `hiddenTabs`, and `homeTabs` seamlessly.
 */
export function resolveSliderTabSections(
  settings: Partial<SiteSettings> | undefined | null,
  sliderGroup: 'section1' | 'section2'
): HomeProductTabSection[] {
  const sliderConfig = settings?.homeSliderSections?.[sliderGroup];
  const existing = sliderConfig?.tabSections;
  if (Array.isArray(existing) && existing.length > 0) {
    return existing.filter((s): s is HomeProductTabSection => Boolean(s && typeof s === 'object' && s.id));
  }

  const defs = sliderGroup === 'section1' ? SECTION_1_TABS : SECTION_2_TABS;
  const hiddenSet = new Set(
    (sliderConfig?.hiddenTabs || []).map((id) => String(id || '').trim().toLowerCase())
  );
  const homeTabs = Array.isArray((settings as any)?.homeTabs)
    ? ((settings as any).homeTabs as Array<{ id: string; label?: string; visible?: boolean }>)
    : [];

  return defs.map((def) => {
    const homeTabMatch = homeTabs.find((t) => String(t?.id || '').toLowerCase() === def.id);
    const customLabel =
      sliderConfig?.tabLabels?.[def.id]?.trim() ||
      homeTabMatch?.label?.trim() ||
      def.defaultLabelBn;
    const isHidden =
      hiddenSet.has(def.id) || (homeTabMatch && homeTabMatch.visible === false);

    return {
      id: def.id,
      sliderGroup,
      nameBn:
        customLabel.toLowerCase() === def.defaultLabel.toLowerCase()
          ? def.defaultLabelBn
          : customLabel,
      enabled: !isHidden,
      sourceType: def.defaultSourceType,
      sourceValue: def.defaultSourceValue || '',
      productIds: [],
    };
  });
}

/**
 * Returns the published products for a given `HomeProductTabSection` based on its `sourceType`.
 */
export function getProductsForTabSection(
  publishedProducts: Product[],
  section: HomeProductTabSection
): Product[] {
  if (!Array.isArray(publishedProducts) || publishedProducts.length === 0) return [];

  switch (section.sourceType) {
    case 'manual': {
      const ids = Array.isArray(section.productIds) ? section.productIds : [];
      if (ids.length === 0) return [];
      const idSet = new Set(ids);
      const matched = publishedProducts.filter((p) => idSet.has(p.id));
      // Keep the hand-picked order
      return ids
        .map((id) => matched.find((p) => p.id === id))
        .filter((p): p is Product => Boolean(p));
    }

    case 'category': {
      const catTarget = String(section.sourceValue || '').trim().toLowerCase();
      if (!catTarget) {
        return getProductsForHomeCollection(publishedProducts, 'fashion');
      }
      const matched = publishedProducts.filter((p) => {
        const cat = String(p.category || '').trim().toLowerCase();
        const sub = String(p.subcategory || '').trim().toLowerCase();
        const subSub = String(p.subSubcategory || '').trim().toLowerCase();
        const list = Array.isArray((p as Product & { categories?: string[] }).categories)
          ? ((p as Product & { categories?: string[] }).categories || []).map((c) =>
              String(c || '').trim().toLowerCase()
            )
          : [];
        if (
          cat === catTarget ||
          cat.includes(catTarget) ||
          sub === catTarget ||
          subSub === catTarget ||
          list.some((c) => c === catTarget || c.includes(catTarget))
        ) {
          return true;
        }
        if (catTarget.includes('fashion') || catTarget.includes('ফ্যাশন')) {
          return doesProductMatchHomeCollection(p, 'fashion');
        }
        return false;
      });
      return sortProductsByPagePriority(matched, `category:${section.sourceValue || ''}`);
    }

    case 'tag': {
      const tagTarget = String(section.sourceValue || '').trim().toLowerCase();
      if (!tagTarget) return publishedProducts;
      const matched = publishedProducts.filter(
        (p) =>
          hasMatchingTag(p, [tagTarget]) ||
          String(p.saleBadge || '').trim().toLowerCase() === tagTarget ||
          doesProductMatchHomeCollection(p, tagTarget)
      );
      return sortProductsByPagePriority(matched, `tag:${section.sourceValue || ''}`);
    }

    case 'auto_popular': {
      const direct = publishedProducts.filter((p) =>
        doesProductMatchHomeCollection(p, 'popular')
      );
      if (direct.length > 0) {
        return sortProductsByPagePriority(direct, 'tag:Popular');
      }
      return [...publishedProducts].sort(
        (a, b) => getProductSalesScore(b) - getProductSalesScore(a)
      );
    }

    case 'auto_trending': {
      const direct = publishedProducts.filter((p) =>
        doesProductMatchHomeCollection(p, 'trending')
      );
      if (direct.length > 0) {
        return sortProductsByPagePriority(direct, 'tag:Trending');
      }
      return [...publishedProducts].sort(
        (a, b) => getProductSalesScore(b) - getProductSalesScore(a)
      );
    }

    case 'auto_best_sales': {
      const direct = publishedProducts.filter((p) =>
        doesProductMatchHomeCollection(p, 'best-sales')
      );
      if (direct.length > 0) {
        return sortProductsByPagePriority(direct, 'tag:Best Sellers');
      }
      // Top sold fallback so বেস্ট সেলস renders on the storefront when enabled
      const ranked = [...publishedProducts].sort(
        (a, b) => getProductSalesScore(b) - getProductSalesScore(a)
      );
      return sortProductsByPagePriority(ranked, 'tag:Best Sellers');
    }

    case 'auto_hot_deals': {
      const direct = publishedProducts.filter((p) =>
        doesProductMatchHomeCollection(p, 'hot-deals')
      );
      if (direct.length > 0) {
        return sortProductsByPagePriority(direct, 'tag:Deals');
      }
      return [...publishedProducts].sort(
        (a, b) => getProductDiscountAmount(b) - getProductDiscountAmount(a)
      );
    }

    default:
      return getProductsForHomeCollection(publishedProducts, section.id);
  }
}

/**
 * Formats a concise Bangla preview of a product tab section's source for its card in `সেকশন`.
 */
export function describeTabSectionSourceBn(
  section: HomeProductTabSection,
  _categories: CategoryItem[] = [],
  _products: Product[] = []
): string {
  switch (section.sourceType) {
    case 'auto_popular':
      return 'স্বয়ংক্রিয় · সবচেয়ে বেশি অর্ডার';
    case 'auto_trending':
      return 'স্বয়ংক্রিয় · সাম্প্রতিক জনপ্রিয়';
    case 'auto_best_sales':
      return 'স্বয়ংক্রিয় · টপ সোল্ড';
    case 'auto_hot_deals':
      return 'স্বয়ংক্রিয় · ছাড়ের পণ্য';
    case 'category':
      return section.sourceValue?.trim()
        ? `ক্যাটাগরি: ${section.sourceValue.trim()}`
        : 'ক্যাটাগরি: ফ্যাশন';
    case 'tag':
      return section.sourceValue?.trim()
        ? `ট্যাগ: ${section.sourceValue.trim()}`
        : 'ট্যাগ কালেকশন';
    case 'manual': {
      const count = Array.isArray(section.productIds) ? section.productIds.length : 0;
      return `বাছাই করা পণ্য (${count}টি)`;
    }
    default:
      return 'স্বয়ংক্রিয়';
  }
}

/**
 * Builds the updated `homeSliderSections` patch when tab sections in `section1` or `section2` change,
 * keeping legacy `tabLabels` and `hiddenTabs` synchronized for backwards compatibility.
 */
export function buildSliderTabSectionsPatch(
  currentSettings: SiteSettings,
  sliderGroup: 'section1' | 'section2',
  nextTabSections: HomeProductTabSection[]
): Partial<SiteSettings> {
  const existingSlider = currentSettings.homeSliderSections?.[sliderGroup] || {
    enabled: true,
    titleBn: sliderGroup === 'section1' ? 'জনপ্রিয় কালেকশন' : 'বেস্ট সেলস ও হট ডিল',
    titleEn: sliderGroup === 'section1' ? 'Popular Collection' : 'Best Sales & Hot Deals',
  };

  const tabLabels: Record<string, string> = { ...(existingSlider.tabLabels || {}) };
  const hiddenTabs: string[] = [];

  for (const sec of nextTabSections) {
    tabLabels[sec.id] = sec.nameBn;
    if (sec.enabled === false) {
      hiddenTabs.push(sec.id);
    }
  }

  return {
    homeSliderSections: {
      ...(currentSettings.homeSliderSections || {}),
      [sliderGroup]: {
        ...existingSlider,
        tabSections: nextTabSections,
        tabLabels,
        hiddenTabs,
      },
    },
  };
}

export function getHomeCollectionLabel(
  collectionId: string | null | undefined,
  settings?: HomeSliderSectionsSettings
): string {
  if (!collectionId) return '';
  const key = collectionId.trim().toLowerCase();
  const customFromTabSection =
    settings?.section1?.tabSections?.find((s) => s.id === key)?.nameBn?.trim() ||
    settings?.section2?.tabSections?.find((s) => s.id === key)?.nameBn?.trim();
  if (customFromTabSection) return customFromTabSection;
  const customLabel =
    settings?.section1?.tabLabels?.[key]?.trim() ||
    settings?.section2?.tabLabels?.[key]?.trim();
  if (customLabel) return customLabel;
  const def = ALL_HOME_COLLECTION_TABS.find((t) => t.id === key);
  return def ? def.defaultLabel : collectionId;
}

export const PRODUCT_SLIDER_AUTO_RULE_OPTIONS: Array<{
  id: ProductSliderAutoRule;
  labelBn: string;
}> = [
  { id: 'popular', labelBn: 'পপুলার' },
  { id: 'trending', labelBn: 'ট্রেন্ডিং' },
  { id: 'best_sales', labelBn: 'বেস্ট সেলস' },
  { id: 'hot_deals', labelBn: 'হট ডিল' },
  { id: 'newest', labelBn: 'নতুন পণ্য' },
];

function getProductCreatedTimestamp(product: Product): number {
  const raw = (product as Product & { createdAt?: string | number }).createdAt;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const ms = new Date(raw).getTime();
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

function buildOrderQuantityMap(orders?: Order[] | null): Map<string, number> {
  const counts = new Map<string, number>();
  if (!Array.isArray(orders) || orders.length === 0) return counts;
  for (const ord of orders) {
    if (!ord || ord.status === 'Cancelled' || (ord as Order & { isTestOrder?: boolean }).isTestOrder) {
      continue;
    }
    const items = Array.isArray(ord.items) ? ord.items : [];
    for (const item of items) {
      const pid = String(item?.id || (item as any)?.productId || '').trim();
      if (!pid) continue;
      const qty = Math.max(1, Number(item?.quantity || 1));
      counts.set(pid, (counts.get(pid) || 0) + qty);
    }
  }
  return counts;
}

function doesProductMatchCategoryTarget(product: Product, targetRaw: string): boolean {
  const catTarget = String(targetRaw || '').trim().toLowerCase();
  if (!catTarget) return false;
  const cat = String(product.category || '').trim().toLowerCase();
  const sub = String(product.subcategory || '').trim().toLowerCase();
  const subSub = String(product.subSubcategory || '').trim().toLowerCase();
  const list = Array.isArray((product as Product & { categories?: string[] }).categories)
    ? ((product as Product & { categories?: string[] }).categories || []).map((c) =>
        String(c || '').trim().toLowerCase()
      )
    : [];

  if (
    cat === catTarget ||
    cat.includes(catTarget) ||
    sub === catTarget ||
    subSub === catTarget ||
    list.some((c) => c === catTarget || c.includes(catTarget))
  ) {
    return true;
  }
  if (catTarget.includes('fashion') || catTarget.includes('ফ্যাশন')) {
    return doesProductMatchHomeCollection(product, 'fashion');
  }
  return false;
}

/**
 * Strictly resolves the products for an independent `product_slider` section in `homepageSections`.
 * - `categories`: ONLY products matching one of `categoryNames` (returns `[]` if none selected or none match).
 * - `manual`: ONLY hand-picked `productIds` in picked order (returns `[]` if none picked).
 * - `auto_rule`: strictly applies the chosen automatic rule (`popular` / `trending` / `best_sales` / `hot_deals` / `newest`).
 * - `all`: all published products sorted by priority.
 * Never borrows another slider's products!
 */
export function getProductsForProductSliderSection(
  publishedProducts: Product[],
  sliderConfig?: HomepageProductSliderConfig | null,
  orders?: Order[] | null
): Product[] {
  if (!Array.isArray(publishedProducts) || publishedProducts.length === 0) return [];
  const cfg: HomepageProductSliderConfig = sliderConfig || {
    sourceMode: 'auto_rule',
    autoRule: 'popular',
    limit: 12,
  };
  const limit = Math.max(1, Math.min(30, Number(cfg.limit) || 12));

  if (cfg.sourceMode === 'manual') {
    const ids = Array.isArray(cfg.productIds) ? cfg.productIds : [];
    if (ids.length === 0) return [];
    const byId = new Map(publishedProducts.map((p) => [p.id, p]));
    return ids
      .map((id) => byId.get(id))
      .filter((p): p is Product => Boolean(p))
      .slice(0, limit);
  }

  if (cfg.sourceMode === 'categories') {
    const selectedCats = Array.isArray(cfg.categoryNames)
      ? cfg.categoryNames.map((c) => String(c || '').trim()).filter(Boolean)
      : [];
    if (selectedCats.length === 0) return [];
    const matched = publishedProducts.filter((p) =>
      selectedCats.some((catName) => doesProductMatchCategoryTarget(p, catName))
    );
    return sortProductsByPagePriority(
      matched,
      selectedCats.length === 1 ? `category:${selectedCats[0]}` : 'home'
    ).slice(0, limit);
  }

  if (cfg.sourceMode === 'all') {
    return sortProductsByPagePriority([...publishedProducts], 'home').slice(0, limit);
  }

  // sourceMode === 'auto_rule'
  const rule: ProductSliderAutoRule = cfg.autoRule || 'popular';
  const orderQtyByProduct = buildOrderQuantityMap(orders);

  if (rule === 'newest') {
    const sorted = [...publishedProducts].sort(
      (a, b) => getProductCreatedTimestamp(b) - getProductCreatedTimestamp(a)
    );
    return sorted.slice(0, limit);
  }

  if (rule === 'hot_deals') {
    const direct = publishedProducts.filter((p) =>
      doesProductMatchHomeCollection(p, 'hot-deals')
    );
    if (direct.length > 0) {
      return sortProductsByPagePriority(direct, 'tag:Deals').slice(0, limit);
    }
    return [...publishedProducts]
      .filter((p) => hasRealDiscount(p))
      .sort((a, b) => getProductDiscountAmount(b) - getProductDiscountAmount(a))
      .slice(0, limit);
  }

  if (rule === 'best_sales') {
    const scoreOf = (p: Product) =>
      getProductSalesScore(p) + (orderQtyByProduct.get(p.id) || 0) * 25;
    const direct = publishedProducts.filter(
      (p) => doesProductMatchHomeCollection(p, 'best-sales') || (orderQtyByProduct.get(p.id) || 0) > 0
    );
    if (direct.length > 0) {
      const rankedDirect = [...direct].sort((a, b) => scoreOf(b) - scoreOf(a));
      return sortProductsByPagePriority(rankedDirect, 'tag:Best Sellers').slice(0, limit);
    }
    const ranked = [...publishedProducts].sort((a, b) => scoreOf(b) - scoreOf(a));
    return sortProductsByPagePriority(ranked, 'tag:Best Sellers').slice(0, limit);
  }

  if (rule === 'trending') {
    const direct = publishedProducts.filter((p) =>
      doesProductMatchHomeCollection(p, 'trending')
    );
    if (direct.length > 0) {
      return sortProductsByPagePriority(direct, 'tag:Trending').slice(0, limit);
    }
    const ranked = [...publishedProducts].sort((a, b) => {
      const scoreB = getProductSalesScore(b) + (orderQtyByProduct.get(b.id) || 0) * 15;
      const scoreA = getProductSalesScore(a) + (orderQtyByProduct.get(a.id) || 0) * 15;
      return scoreB - scoreA;
    });
    return sortProductsByPagePriority(ranked, 'tag:Trending').slice(0, limit);
  }

  // popular
  const direct = publishedProducts.filter((p) =>
    doesProductMatchHomeCollection(p, 'popular')
  );
  if (direct.length > 0) {
    return sortProductsByPagePriority(direct, 'tag:Popular').slice(0, limit);
  }
  const ranked = [...publishedProducts].sort((a, b) => {
    const scoreB = getProductSalesScore(b) + (orderQtyByProduct.get(b.id) || 0) * 15;
    const scoreA = getProductSalesScore(a) + (orderQtyByProduct.get(a.id) || 0) * 15;
    return scoreB - scoreA;
  });
  return sortProductsByPagePriority(ranked, 'tag:Popular').slice(0, limit);
}

/**
 * Formats a concise Bangla source label for a `product_slider` section card.
 */
export function describeProductSliderSourceBn(
  sliderConfig?: HomepageProductSliderConfig | null,
  categories: CategoryItem[] = []
): string {
  const cfg = sliderConfig || { sourceMode: 'auto_rule', autoRule: 'popular', limit: 12 };
  if (cfg.sourceMode === 'all') {
    return 'সব পণ্য';
  }
  if (cfg.sourceMode === 'manual') {
    const count = Array.isArray(cfg.productIds) ? cfg.productIds.length : 0;
    return count > 0
      ? `হাতে বাছাই (${toBanglaDigits(count)}টি)`
      : 'হাতে বাছাই (ফাঁকা)';
  }
  if (cfg.sourceMode === 'categories') {
    const names = Array.isArray(cfg.categoryNames) ? cfg.categoryNames.filter(Boolean) : [];
    if (names.length === 0) return 'ক্যাটাগরি (নির্বাচিত নয়)';
    if (names.length === 1) {
      const cat = categories.find((c) => c.name === names[0]);
      return `ক্যাটাগরি: ${cat?.banglaName || names[0]}`;
    }
    return `ক্যাটাগরি (${toBanglaDigits(names.length)}টি)`;
  }
  const opt = PRODUCT_SLIDER_AUTO_RULE_OPTIONS.find((o) => o.id === cfg.autoRule);
  return `অটো নিয়ম: ${opt?.labelBn || 'পপুলার'}`;
}


