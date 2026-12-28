import type {
  Category,
  Product,
  PromoBannerItem,
  Review,
  SiteSettings,
} from '../../../types/index.ts';
import {
  computeProductDiscountPercent,
  countProductsForCategory,
  isProductPublished,
} from '../../../utils/storefrontHelpers.ts';
import { filterActiveHeroSlides } from '../../../utils/heroAndNavHelpers.ts';

export const XADIK_CREDIT_URL = 'https://xadik-bd.web.app';

export interface SoftvallyHeroSlideItem {
  id: string;
  eyebrow: string;
  titleMain: string;
  titleAccent: string;
  subtitle: string;
  buttonText: string;
  buttonLink: string;
  image: string | null;
  altText: string;
  theme: 'blush' | 'peach' | 'mint';
  chipTopTitle?: string;
  chipTopSubtitle?: string;
  chipBottomText: string;
}

export interface SoftvallyPromoCardItem {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  image: string | null;
  fallbackImage: string | null;
  buttonText: string;
  destination: string;
  tone: 'peach' | 'lavender';
}

export interface SoftvallyCategoryTileItem {
  id: string;
  name: string;
  displayName: string;
  image: string | null;
  productCount: number;
  subcategories: Category['subcategories'];
}

export interface SoftvallyCategoryCarouselSection {
  category: SoftvallyCategoryTileItem;
  products: Product[];
}

export interface SoftvallyMidBannerData {
  eyebrow: string;
  title: string;
  subtitle: string;
  buttonText: string;
  destination: string;
  image: string | null;
}

const TEST_PRODUCT_PATTERN = /test[-_\s]?proof|\[test\]|\bqa[-_\s]?test\b|\bdemo[-_\s]?test\b/i;

/**
 * Returns true if a product looks like an internal TEST-PROOF / smoke-test entry
 * so it never appears on the public Softvally storefront.
 */
export function isTestProofProduct(product?: Partial<Product> | null): boolean {
  if (!product) return false;
  if ((product as any).isTest === true || (product as any).isDemo === true) return true;
  const hay = `${product.name || ''} ${product.banglaName || ''} ${product.sku || ''} ${product.slug || ''} ${
    Array.isArray(product.tags) ? product.tags.join(' ') : ''
  }`;
  if (TEST_PRODUCT_PATTERN.test(hay)) return true;
  const trimmedName = (product.name || '').trim();
  if (/^test(\s+product|\s+\d+|\s*[-:])/i.test(trimmedName)) return true;
  return false;
}

/**
 * Published, non-test products visible on the Softvally storefront.
 */
export function filterSoftvallyProducts(products: Product[] | undefined): Product[] {
  if (!Array.isArray(products)) return [];
  return products.filter((p) => isProductPublished(p) && !isTestProofProduct(p));
}

/**
 * Computes real discount percentage strictly from price vs original/compare price.
 * Returns null when there is no valid discount so the UI hides the badge.
 */
export function computeSoftvallyDiscountPercent(
  price?: number | null,
  originalPrice?: number | null
): number | null {
  const pct = computeProductDiscountPercent(price, originalPrice);
  return pct > 0 ? pct : null;
}

export function formatSoftvallyDiscountBadge(
  price?: number | null,
  originalPrice?: number | null
): string | null {
  const pct = computeSoftvallyDiscountPercent(price, originalPrice);
  return pct !== null ? `-${pct}%` : null;
}

export function formatSoftvallyBdt(amount?: number | null): string {
  const numeric = Number(amount ?? 0);
  if (!Number.isFinite(numeric) || numeric < 0) return '৳0';
  return `৳${Math.round(numeric).toLocaleString('en-US')}`;
}

export function computeMaxRealDiscountPercent(products: Product[] | undefined): number | null {
  const clean = filterSoftvallyProducts(products);
  let maxPct = 0;
  for (const p of clean) {
    const pct = computeSoftvallyDiscountPercent(p.price, p.originalPrice);
    if (pct !== null && pct > maxPct) maxPct = pct;
  }
  return maxPct > 0 ? maxPct : null;
}

/**
 * Storefront stock rule: manual stock-out only (never expose numeric stock counts).
 */
export function isSoftvallyOutOfStock(product?: Partial<Product> | null): boolean {
  if (!product) return false;
  return product.manualOutOfStock === true || product.stockStatus === 'out_of_stock';
}

/**
 * Determines whether clicking quick Buy Now should open the product detail page
 * so the customer selects a required color/size/variant first.
 */
export function productNeedsVariantChoice(product?: Partial<Product> | null): boolean {
  if (!product) return false;
  if (Array.isArray(product.variants) && product.variants.length > 0) return true;
  if (Array.isArray(product.variationAxes) && product.variationAxes.length > 0) return true;
  if (Array.isArray(product.variations) && product.variations.length > 1) return true;
  if (Array.isArray(product.colors) && product.colors.length > 1) return true;
  if (Array.isArray(product.sizes) && product.sizes.length > 1) return true;
  return false;
}

export function getSoftvallyProductTitle(product: Product): string {
  const bn = (product.banglaName || '').trim();
  if (bn) return bn;
  return (product.name || '').trim();
}

export function getSoftvallyProductImage(product: Product): string | null {
  if (Array.isArray(product.images)) {
    const first = product.images.find((u) => typeof u === 'string' && u.trim().length > 0);
    if (first) return first.trim();
  }
  return null;
}

export function getSoftvallyCategoryImage(
  category: Category,
  products: Product[]
): string | null {
  if (category.featuredImage && category.featuredImage.trim()) {
    return category.featuredImage.trim();
  }
  const target = (category.name || '').trim().toLowerCase();
  const matched = products.find(
    (p) =>
      isProductPublished(p) &&
      !isTestProofProduct(p) &&
      (p.category || '').trim().toLowerCase() === target &&
      Boolean(getSoftvallyProductImage(p))
  );
  return matched ? getSoftvallyProductImage(matched) : null;
}

/**
 * Collects distinct real product images for honest visual fallbacks
 * so promo cards and hero slides never render empty gradient blocks.
 */
function collectFallbackProductImages(products: Product[], categories: Category[] = []): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const push = (u: string | null | undefined) => {
    const clean = (u || '').trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    urls.push(clean);
  };
  for (const p of products) {
    if (p.isFeatured || p.isTrending || p.isBestSeller) {
      push(getSoftvallyProductImage(p));
    }
  }
  for (const p of products) {
    push(getSoftvallyProductImage(p));
  }
  for (const c of categories) {
    push(c.featuredImage);
  }
  return urls;
}

/**
 * Returns only visible categories that actually contain at least one published non-test product.
 * Empty categories are always hidden in the Softvally storefront.
 */
export function getSoftvallyVisibleCategories(
  categories: Category[] | undefined,
  products: Product[] | undefined
): SoftvallyCategoryTileItem[] {
  if (!Array.isArray(categories) || categories.length === 0) return [];
  const cleanProducts = filterSoftvallyProducts(products);

  return [...categories]
    .filter((c) => c && !c.hidden && Boolean((c.name || '').trim()))
    .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
    .map((c) => {
      const productCount = countProductsForCategory(cleanProducts, c.name);
      return {
        id: c.id || c.slug || c.name,
        name: c.name,
        displayName: (c.banglaName || '').trim() || c.name,
        image: getSoftvallyCategoryImage(c, cleanProducts),
        productCount,
        subcategories: (c.subcategories || []).filter((s) => typeof s === 'string' || !s.hidden),
      };
    })
    .filter((c) => c.productCount > 0);
}

/**
 * Splits a headline string into a bold first line and a script-style italic accent phrase.
 */
export function splitHeroHeadline(rawTitle: string, fallbackAccent = 'নতুন কালেকশন'): {
  main: string;
  accent: string;
} {
  const clean = rawTitle.trim();
  if (!clean) {
    return { main: 'আপনার পছন্দের', accent: fallbackAccent };
  }
  const parts = clean.split(/\s+/);
  if (parts.length <= 1) {
    return { main: clean, accent: fallbackAccent };
  }
  if (parts.length <= 3) {
    return { main: parts.slice(0, -1).join(' '), accent: parts[parts.length - 1] };
  }
  const splitIdx = Math.ceil(parts.length / 2);
  return {
    main: parts.slice(0, splitIdx).join(' '),
    accent: parts.slice(splitIdx).join(' '),
  };
}

/**
 * Raw active hero slides from live settings (kept for backwards compatibility with tests).
 */
export function getSoftvallyHeroSlides(
  siteSettings?: Partial<SiteSettings> | null
): Array<{
  id: string;
  image: string;
  mobileImage?: string;
  title: string;
  subtitle: string;
  buttonText: string;
  buttonLink: string;
  altText: string;
}> {
  const raw = Array.isArray(siteSettings?.heroBanners) ? siteSettings!.heroBanners! : [];
  const active = filterActiveHeroSlides(raw);

  return active
    .filter((slide) => Boolean((slide.image || slide.mobileImage || '').trim()))
    .map((slide, idx) => ({
      id: slide.id || `hero-${idx}`,
      image: (slide.image || slide.mobileImage || '').trim(),
      mobileImage: (slide.mobileImage || '').trim() || undefined,
      title: (slide.title || slide.bengali || '').trim(),
      subtitle: (slide.subtitle || slide.description || '').trim(),
      buttonText: (slide.buttonText || '').trim(),
      buttonLink: (slide.buttonLink || 'shop').trim(),
      altText: (slide.altText || slide.title || siteSettings?.siteName || 'KenaX BD').trim(),
    }));
}

/**
 * Builds live HTML text hero slides inspired by the pastel editorial reference:
 * eyebrow chip, bold headline + script-style italic accent, subtext, white pill CTA,
 * floating chips (discount chip strictly from real data), and right-aligned product imagery.
 */
export function getSoftvallyLiveHeroSlides(
  siteSettings: Partial<SiteSettings> | null | undefined,
  products: Product[] | undefined,
  categories: Category[] | undefined
): SoftvallyHeroSlideItem[] {
  const cleanProducts = filterSoftvallyProducts(products);
  const visibleCats = getSoftvallyVisibleCategories(categories, cleanProducts);
  const fallbackImgs = collectFallbackProductImages(cleanProducts, categories || []);
  const maxDiscount = computeMaxRealDiscountPercent(cleanProducts);
  const rawBanners = Array.isArray(siteSettings?.heroBanners)
    ? filterActiveHeroSlides(siteSettings!.heroBanners!)
    : [];

  const themes: Array<'blush' | 'peach' | 'mint'> = ['blush', 'peach', 'mint'];
  const bottomChips = ['খাঁটি ও যাচাইকৃত পণ্য', 'সারা দেশে ক্যাশ অন ডেলিভারি', 'সহজ রিটার্ন সুবিধা'];
  const slides: SoftvallyHeroSlideItem[] = [];

  if (rawBanners.length > 0) {
    rawBanners.slice(0, 5).forEach((banner, idx) => {
      const catHint = visibleCats[idx % Math.max(1, visibleCats.length)];
      const rawTitle = (banner.title || banner.bengali || '').trim();
      const split = rawTitle
        ? splitHeroHeadline(rawTitle, catHint?.displayName || 'কালেকশন')
        : {
            main: catHint?.displayName || (siteSettings?.siteName || 'KenaX BD'),
            accent: 'নতুন কালেকশন',
          };
      const image =
        (banner.image || banner.mobileImage || '').trim() ||
        fallbackImgs[idx % Math.max(1, fallbackImgs.length)] ||
        null;

      slides.push({
        id: banner.id || `sv-hero-${idx}`,
        eyebrow: (banner.badge || '').trim() || (idx === 0 ? 'নতুন ড্রপ' : 'বিশেষ কালেকশন'),
        titleMain: split.main,
        titleAccent: split.accent,
        subtitle:
          (banner.subtitle || banner.description || '').trim() ||
          'প্রতিদিনের জন্য আরামদায়ক, মানসম্মত ও স্টাইলিশ পণ্য — সারা দেশে দ্রুত হোম ডেলিভারি।',
        buttonText: (banner.buttonText || '').trim() || 'এখনই দেখুন',
        buttonLink: (banner.buttonLink || 'shop').trim() || 'shop',
        image,
        altText: (banner.altText || rawTitle || siteSettings?.siteName || 'KenaX BD').trim(),
        theme: themes[idx % themes.length],
        ...(maxDiscount
          ? { chipTopTitle: 'সীমিত সময়', chipTopSubtitle: `সর্বোচ্চ ${maxDiscount}% ছাড়` }
          : { chipTopTitle: 'নতুন কালেকশন', chipTopSubtitle: 'হাতে বাছাই করা পণ্য' }),
        chipBottomText: bottomChips[idx % bottomChips.length],
      });
    });
  }

  // Ensure a rich multi-slide carousel feel when fewer than 2 banners exist and real categories exist
  if (slides.length === 0) {
    const firstImg = fallbackImgs[0] || null;
    slides.push({
      id: 'sv-hero-default-1',
      eyebrow: 'নতুন ড্রপ',
      titleMain: siteSettings?.siteName || 'KenaX BD',
      titleAccent: 'স্টাইল কালেকশন',
      subtitle: 'আপনার পছন্দের ফ্যাশন ও লাইফস্টাইল পণ্য — সারা বাংলাদেশে ক্যাশ অন ডেলিভারি।',
      buttonText: 'শপ করুন',
      buttonLink: 'shop',
      image: firstImg,
      altText: siteSettings?.siteName || 'KenaX BD',
      theme: 'blush',
      ...(maxDiscount
        ? { chipTopTitle: 'সীমিত সময়', chipTopSubtitle: `সর্বোচ্চ ${maxDiscount}% ছাড়` }
        : { chipTopTitle: 'বিশ্বস্ত শপ', chipTopSubtitle: 'ক্যাশ অন ডেলিভারি' }),
      chipBottomText: 'খাঁটি ও যাচাইকৃত পণ্য',
    });
  }

  if (slides.length === 1 && visibleCats.length > 0) {
    const secondCat = visibleCats[0];
    slides.push({
      id: `sv-hero-cat-${secondCat.id}`,
      eyebrow: 'ট্রেন্ডিং',
      titleMain: secondCat.displayName,
      titleAccent: 'বেছে নিন',
      subtitle: `${secondCat.displayName}-এর জনপ্রিয় ও নতুন পণ্যগুলো দেখুন এখনই।`,
      buttonText: 'কালেকশন দেখুন',
      buttonLink: `category:${secondCat.name}`,
      image: secondCat.image || fallbackImgs[1] || fallbackImgs[0] || null,
      altText: secondCat.displayName,
      theme: 'peach',
      ...(maxDiscount
        ? { chipTopTitle: 'বিশেষ অফার', chipTopSubtitle: `সর্বোচ্চ ${maxDiscount}% ছাড়` }
        : { chipTopTitle: 'জনপ্রিয় পছন্দ', chipTopSubtitle: 'দ্রুত ডেলিভারি' }),
      chipBottomText: 'সারা দেশে ক্যাশ অন ডেলিভারি',
    });
  }

  return slides;
}

function normalizePromoBanner(
  item: PromoBannerItem,
  idx: number
): Omit<SoftvallyPromoCardItem, 'fallbackImage' | 'tone'> | null {
  if (!item || item.enabled === false) return null;
  const image = (item.backgroundImage || item.mobileBackgroundImage || '').trim() || null;
  const title = (item.title || '').trim();
  const subtitle = (item.subtitle || item.discountLine || item.description || '').trim();
  if (!image && !title) return null;

  let destination = (item.buttonLink || '').trim();
  if (!destination && item.destinationType && item.destinationValue) {
    const destType = String(item.destinationType);
    if (destType === 'category') destination = `category:${item.destinationValue}`;
    else if (destType === 'product') destination = `product:${item.destinationValue}`;
    else if (destType === 'tag') destination = `tag:${item.destinationValue}`;
    else if (destType === 'custom') destination = item.destinationValue;
    else destination = 'shop';
  }

  return {
    id: item.id || `promo-${idx}`,
    title,
    subtitle,
    badge: item.showBadge === false ? '' : (item.badge || '').trim(),
    image,
    buttonText: item.showButton === false ? '' : (item.buttonText || '').trim(),
    destination: destination || 'shop',
  };
}

/**
 * Legacy helper retained for backwards compatibility with existing unit tests.
 */
export function getSoftvallyPromoCards(
  siteSettings?: Partial<SiteSettings> | null
): Array<{
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  image?: string;
  buttonText: string;
  destination: string;
}> {
  const cards: Array<{
    id: string;
    title: string;
    subtitle: string;
    badge: string;
    image?: string;
    buttonText: string;
    destination: string;
  }> = [];

  if (siteSettings?.promoGrid?.enabled !== false && Array.isArray(siteSettings?.promoGrid?.banners)) {
    siteSettings!.promoGrid!.banners!.forEach((b, idx) => {
      const normalized = normalizePromoBanner(b, idx);
      if (normalized) {
        cards.push({
          ...normalized,
          image: normalized.image || undefined,
        });
      }
    });
  }

  if (cards.length === 0 && Array.isArray(siteSettings?.promoBanners)) {
    siteSettings!.promoBanners!.forEach((b, idx) => {
      const normalized = normalizePromoBanner(b, idx);
      if (normalized) {
        cards.push({
          ...normalized,
          image: normalized.image || undefined,
        });
      }
    });
  }

  if (cards.length === 0 && siteSettings?.flashSaleBanner && siteSettings.flashSaleBanner.enabled !== false) {
    const fsb = siteSettings.flashSaleBanner;
    const title = (fsb.title || '').trim();
    const image = (fsb.image || fsb.mobileImage || '').trim() || undefined;
    if (title || image) {
      cards.push({
        id: 'flash-sale-banner',
        title,
        subtitle: (fsb.subtitle || fsb.discountTag || fsb.discount || '').trim(),
        badge: (fsb.badge || '').trim(),
        image,
        buttonText: (fsb.buttonText || '').trim(),
        destination: (fsb.buttonLink || 'shop').trim(),
      });
    }
  }

  return cards.slice(0, 4);
}

/**
 * Returns EXACTLY 2 equal pastel promo cards positioned directly beneath Categories.
 * Every card guarantees a real KenaX photo fallback so zero empty gradient blocks appear.
 */
export function getSoftvallyPromoPair(
  siteSettings: Partial<SiteSettings> | null | undefined,
  products: Product[] | undefined,
  categories: Category[] | undefined
): SoftvallyPromoCardItem[] {
  const cleanProducts = filterSoftvallyProducts(products);
  const visibleCats = getSoftvallyVisibleCategories(categories, cleanProducts);
  const fallbackImgs = collectFallbackProductImages(cleanProducts, categories || []);
  const livePromos = getSoftvallyPromoCards(siteSettings);
  const maxDiscount = computeMaxRealDiscountPercent(cleanProducts);

  const pair: SoftvallyPromoCardItem[] = [];

  for (let i = 0; i < Math.min(2, livePromos.length); i++) {
    const p = livePromos[i];
    const fallbackImg = fallbackImgs[i % Math.max(1, fallbackImgs.length)] || null;
    pair.push({
      id: p.id,
      title: p.title || visibleCats[i]?.displayName || 'বিশেষ কালেকশন',
      subtitle: p.subtitle || 'জনপ্রিয় পণ্যগুলো দেখে নিন আজই।',
      badge: p.badge || (i === 0 ? 'নতুন সিজন' : maxDiscount ? `সর্বোচ্চ ${maxDiscount}% ছাড়` : 'সীমিত সময়'),
      image: p.image || fallbackImg,
      fallbackImage: fallbackImg,
      buttonText: p.buttonText || 'এখনই দেখুন',
      destination: p.destination || 'shop',
      tone: i === 0 ? 'peach' : 'lavender',
    });
  }

  // Fill remaining slot(s) up to 2 using real visible KenaX categories/products
  while (pair.length < 2) {
    const idx = pair.length;
    const cat = visibleCats[idx] || visibleCats[0];
    const fallbackImg =
      (cat && cat.image) ||
      fallbackImgs[idx % Math.max(1, fallbackImgs.length)] ||
      fallbackImgs[0] ||
      null;
    if (!cat && !fallbackImg) break;
    pair.push({
      id: `sv-promo-auto-${idx}`,
      badge: idx === 0 ? 'নতুন সিজন' : maxDiscount ? 'বিশেষ ছাড়' : 'জনপ্রিয় কালেকশন',
      title: cat ? cat.displayName : idx === 0 ? 'নতুন কালেকশন' : 'বেস্ট সেলার',
      subtitle:
        idx === 0
          ? 'প্রতিদিনের জন্য আরামদায়ক ও বাছাইকৃত স্টাইল।'
          : maxDiscount
            ? `বাছাইকৃত পণ্যে সর্বোচ্চ ${maxDiscount}% পর্যন্ত ছাড়।`
            : 'ক্রেতাদের সবচেয়ে পছন্দের পণ্যগুলো দেখুন।',
      image: fallbackImg,
      fallbackImage: fallbackImgs[(idx + 1) % Math.max(1, fallbackImgs.length)] || fallbackImg,
      buttonText: 'এখনই দেখুন',
      destination: cat ? `category:${cat.name}` : 'shop',
      tone: idx === 0 ? 'peach' : 'lavender',
    });
  }

  return pair;
}

/**
 * Returns real published non-test products filtered by category chip or 'sale' for Trending.
 */
export function getSoftvallyTrendingProducts(
  products: Product[] | undefined,
  categoryName: string,
  limit = 10
): Product[] {
  const cleanProducts = filterSoftvallyProducts(products);
  if (cleanProducts.length === 0) return [];
  const normalizedCat = (categoryName || '').trim().toLowerCase();

  const pool = cleanProducts.filter((p) => {
    if (!normalizedCat || normalizedCat === 'all') return true;
    if (normalizedCat === 'sale' || normalizedCat === 'offer') {
      return computeSoftvallyDiscountPercent(p.price, p.originalPrice) !== null;
    }
    return (p.category || '').trim().toLowerCase() === normalizedCat;
  });

  const sorted = [...pool].sort((a, b) => {
    const scoreA =
      (a.isTrending ? 4 : 0) +
      (a.isBestSeller ? 3 : 0) +
      (a.isFeatured ? 2 : 0) +
      (a.isHot ? 1 : 0);
    const scoreB =
      (b.isTrending ? 4 : 0) +
      (b.isBestSeller ? 3 : 0) +
      (b.isFeatured ? 2 : 0) +
      (b.isHot ? 1 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    const prioA = a.priority ?? 9999;
    const prioB = b.priority ?? 9999;
    if (prioA !== prioB) return prioA - prioB;
    return (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '');
  });

  return sorted.slice(0, limit);
}

/**
 * Returns New Arrivals or Best Sellers from real published non-test products.
 */
export function getSoftvallyRailProducts(
  products: Product[] | undefined,
  mode: 'new' | 'bestsellers',
  limit = 10
): Product[] {
  const cleanProducts = filterSoftvallyProducts(products);
  if (cleanProducts.length === 0) return [];

  const sorted = [...cleanProducts].sort((a, b) => {
    if (mode === 'bestsellers') {
      const scoreA = (a.isBestSeller ? 3 : 0) + (a.isFeatured ? 1 : 0);
      const scoreB = (b.isBestSeller ? 3 : 0) + (b.isFeatured ? 1 : 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
    } else {
      const newA = a.isNew ? 1 : 0;
      const newB = b.isNew ? 1 : 0;
      if (newB !== newA) return newB - newA;
    }
    const dateCmp = (b.createdAt || b.updatedAt || '').localeCompare(a.createdAt || a.updatedAt || '');
    if (dateCmp !== 0) return dateCmp;
    return (a.priority ?? 9999) - (b.priority ?? 9999);
  });

  return sorted.slice(0, limit);
}

/**
 * Returns up to `maxCategories` real categories with their published non-test products
 * for horizontal per-category carousel sections.
 */
export function getSoftvallyCategoryCarousels(
  categories: Category[] | undefined,
  products: Product[] | undefined,
  maxCategories = 3,
  perCategoryLimit = 10
): SoftvallyCategoryCarouselSection[] {
  const cleanProducts = filterSoftvallyProducts(products);
  const visibleCats = getSoftvallyVisibleCategories(categories, cleanProducts);
  const sections: SoftvallyCategoryCarouselSection[] = [];

  for (const cat of visibleCats) {
    if (sections.length >= maxCategories) break;
    const catLower = cat.name.trim().toLowerCase();
    const matched = cleanProducts.filter(
      (p) => (p.category || '').trim().toLowerCase() === catLower
    );
    if (matched.length > 0) {
      sections.push({ category: cat, products: matched.slice(0, perCategoryLimit) });
    }
  }

  return sections;
}

/**
 * Builds the single full-width mid-page pastel promo banner from live flashSaleBanner
 * or KenaX brand/product catalog data.
 */
export function getSoftvallyMidBanner(
  siteSettings: Partial<SiteSettings> | null | undefined,
  products: Product[] | undefined,
  categories: Category[] | undefined
): SoftvallyMidBannerData | null {
  const cleanProducts = filterSoftvallyProducts(products);
  const fallbackImgs = collectFallbackProductImages(cleanProducts, categories || []);
  const siteName = (siteSettings?.siteName || 'KenaX BD').trim();
  const fsb = siteSettings?.flashSaleBanner;

  if (fsb && fsb.enabled !== false && (fsb.title || fsb.image)) {
    return {
      eyebrow: (fsb.badge || '').trim() || siteName.toUpperCase(),
      title: (fsb.title || '').trim() || 'আপনার প্রতিদিনের বিশ্বস্ত পছন্দ',
      subtitle:
        (fsb.subtitle || fsb.discountTag || fsb.discount || '').trim() ||
        'আরামদায়ক, টেকসই ও মানসম্মত পণ্য — সারা বাংলাদেশে ক্যাশ অন ডেলিভারি।',
      buttonText: (fsb.buttonText || '').trim() || 'কালেকশন দেখুন',
      destination: (fsb.buttonLink || 'shop').trim() || 'shop',
      image: (fsb.image || fsb.mobileImage || '').trim() || fallbackImgs[0] || null,
    };
  }

  if (cleanProducts.length === 0) return null;

  return {
    eyebrow: siteName.toUpperCase(),
    title: 'প্রতিদিনের জন্য মানসম্মত ফ্যাশন ও লাইফস্টাইল',
    subtitle: 'পছন্দমতো পণ্য অর্ডার করুন নিশ্চিন্তে — হাতে পেয়ে পেমেন্ট করার সুবিধা।',
    buttonText: 'সব পণ্য দেখুন',
    destination: 'shop',
    image: fallbackImgs[2] || fallbackImgs[1] || fallbackImgs[0] || null,
  };
}

/**
 * Returns real approved customer reviews only (excludes demo, hidden, rejected, pending).
 * Returns [] when none exist so the review section hides cleanly.
 */
export function getSoftvallyApprovedReviews(
  reviews: Review[] | undefined,
  limit = 9
): Review[] {
  if (!Array.isArray(reviews) || reviews.length === 0) return [];
  return reviews
    .filter((r) => {
      if (!r || r.isDemo) return false;
      if (r.status !== 'approved') return false;
      const comment = (r.comment || '').trim();
      const rating = Number(r.rating) || 0;
      return comment.length > 0 && rating >= 1 && rating <= 5;
    })
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, limit);
}

/**
 * Returns COD announcement text derived from existing live store info.
 */
export function getSoftvallyAnnouncementText(
  siteSettings?: Partial<SiteSettings> | null
): string {
  const custom =
    (siteSettings?.announcementBarText || '').trim() ||
    (siteSettings?.headerTrustStripText || '').trim();
  if (custom) return custom;

  const threshold = Number(siteSettings?.freeDeliveryThreshold ?? 0);
  if (Number.isFinite(threshold) && threshold > 0) {
    return `সারা বাংলাদেশে ক্যাশ অন ডেলিভারি • ৳${Math.round(threshold).toLocaleString('en-US')}+ অর্ডারে ফ্রি ডেলিভারি`;
  }
  return 'সারা বাংলাদেশে ক্যাশ অন ডেলিভারি • পণ্য দেখে পেমেন্ট করুন';
}

export function resolveSoftvallyLinkAction(
  rawLink: string | undefined,
  products: Product[],
  handlers: {
    onNavigate: (view: string) => void;
    onSelectCategory: (cat: string) => void;
    onOpenProductDetail: (product: Product) => void;
  }
): void {
  const link = (rawLink || '').trim();
  if (!link || link === 'shop' || link === 'view:shop') {
    handlers.onNavigate('shop');
    return;
  }
  if (link === 'home' || link === 'view:home') {
    handlers.onNavigate('home');
    return;
  }
  if (link.startsWith('category:')) {
    const cat = link.slice('category:'.length).trim();
    if (cat) {
      handlers.onSelectCategory(cat);
      handlers.onNavigate('shop');
      return;
    }
  }
  if (link.startsWith('product:')) {
    const id = link.slice('product:'.length).trim();
    const match = products.find((p) => p.id === id || p.slug === id);
    if (match) {
      handlers.onOpenProductDetail(match);
      return;
    }
  }
  if (link.startsWith('tag:')) {
    handlers.onNavigate(link);
    return;
  }
  if (link.startsWith('view:')) {
    handlers.onNavigate(link.slice('view:'.length).trim() || 'shop');
    return;
  }
  handlers.onNavigate('shop');
}
