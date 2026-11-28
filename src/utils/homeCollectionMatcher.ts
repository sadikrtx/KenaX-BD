import type { Product, HomeSliderSectionsSettings } from '../types';
import { sortProductsByPagePriority } from './productPriorityUtils';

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
}

export const SECTION_1_TABS: HomeCollectionTabDefinition[] = [
  {
    id: 'popular',
    defaultLabel: 'Popular',
    defaultLabelBn: 'জনপ্রিয়',
    tagPriorityKey: 'tag:Popular',
  },
  {
    id: 'trending',
    defaultLabel: 'Trending',
    defaultLabelBn: 'ট্রেন্ডিং',
    tagPriorityKey: 'tag:Trending',
  },
  {
    id: 'fashion',
    defaultLabel: 'Fashion',
    defaultLabelBn: 'ফ্যাশন',
    tagPriorityKey: 'category:Fashion & Clothing',
  },
];

export const SECTION_2_TABS: HomeCollectionTabDefinition[] = [
  {
    id: 'best-sales',
    defaultLabel: 'Best Sales',
    defaultLabelBn: 'বেস্ট সেলস',
    tagPriorityKey: 'tag:Best Sellers',
  },
  {
    id: 'hot-deals',
    defaultLabel: 'Hot Deals',
    defaultLabelBn: 'হট ডিল',
    tagPriorityKey: 'tag:Deals',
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
  if (orig > price && price > 0) return true;
  if (typeof product.discountPercent === 'number' && product.discountPercent > 0) return true;
  if (product.discountType === 'flat' && Number(product.discountValue || 0) > 0) return true;
  return false;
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
      // Fallback: treat arbitrary collection string as a direct tag match
      return hasMatchingTag(product, [key]) || badge === key;
    }
  }
}

/**
 * Returns real published products belonging to a homepage collection tab,
 * sorted by page priority so the store's merchandising order is respected.
 */
export function getProductsForHomeCollection(
  publishedProducts: Product[],
  collectionId: HomeCollectionTabId
): Product[] {
  const def = ALL_HOME_COLLECTION_TABS.find((t) => t.id === collectionId);
  const filtered = publishedProducts.filter((p) =>
    doesProductMatchHomeCollection(p, collectionId)
  );
  return sortProductsByPagePriority(filtered, def?.tagPriorityKey || 'home');
}

export function getHomeCollectionLabel(
  collectionId: string | null | undefined,
  settings?: HomeSliderSectionsSettings
): string {
  if (!collectionId) return '';
  const key = collectionId.trim().toLowerCase();
  const customLabel =
    settings?.section1?.tabLabels?.[key]?.trim() ||
    settings?.section2?.tabLabels?.[key]?.trim();
  if (customLabel) return customLabel;
  const def = ALL_HOME_COLLECTION_TABS.find((t) => t.id === key);
  return def ? def.defaultLabel : collectionId;
}
