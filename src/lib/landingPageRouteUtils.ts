import type { IncompleteOrderRecord, LandingPageRecord, Product } from '../types/index.ts';

export const INCOMPLETE_ORDER_RETENTION_DAYS = 30;
export const INCOMPLETE_ORDER_RETENTION_MS =
  INCOMPLETE_ORDER_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export function isIncompleteOrderExpired(
  entry: Pick<IncompleteOrderRecord, 'createdAt' | 'updatedAt'>,
  nowMs: number = Date.now()
): boolean {
  const refTime = new Date(entry.updatedAt || entry.createdAt || 0).getTime();
  if (!Number.isFinite(refTime) || refTime <= 0) return false;
  return nowMs - refTime > INCOMPLETE_ORDER_RETENTION_MS;
}

/**
 * Builds a Product-compatible view object for either a store-linked or standalone landing page.
 */
export function resolveLandingPageEffectiveProduct(
  page: LandingPageRecord,
  storeProducts: Product[]
): Product | null {
  if (!page) return null;
  if (page.productSource === 'store') {
    const matched = (storeProducts || []).find((p) => p.id === page.productId);
    if (!matched) return null;
    const overrideGallery =
      Array.isArray(page.hero?.galleryImages) && page.hero.galleryImages.length > 0
        ? page.hero.galleryImages
        : matched.images;
    return {
      ...matched,
      images: overrideGallery,
      videoUrl: page.hero?.videoUrl?.trim() ? page.hero.videoUrl : matched.videoUrl,
      videoSourceType: page.hero?.videoSourceType || matched.videoSourceType,
    };
  }

  const sp = page.standaloneProduct;
  if (!sp) return null;
  const photos =
    Array.isArray(page.hero?.galleryImages) && page.hero.galleryImages.length > 0
      ? page.hero.galleryImages
      : sp.photos || [];
  const price = Number(page.pricing?.price ?? sp.price ?? 0);
  const oldPrice = Number(page.pricing?.oldPrice ?? sp.oldPrice ?? 0);

  return {
    id: `standalone_${page.id}`,
    name: sp.name || page.name,
    banglaName: sp.banglaName || sp.name || page.name,
    category: 'Landing Offer',
    brand: '',
    price,
    originalPrice: oldPrice > price ? oldPrice : price,
    stock: 999,
    sku: `LP-${page.slug.toUpperCase().slice(0, 14)}`,
    images: photos,
    videoUrl: page.hero?.videoUrl || undefined,
    videoSourceType: page.hero?.videoSourceType || 'link',
    description: sp.description || '',
    productType: 'own',
    rating: 5,
    reviewsCount: page.reviews?.length || 0,
    variationAxes:
      Array.isArray(sp.variants) && sp.variants.length > 0
        ? [
            {
              typeId: 'standalone_option',
              typeName: 'পছন্দ / ভ্যারিয়েন্ট',
              kind: 'text',
              values: sp.variants.map((v) => ({ label: v.label })),
            },
          ]
        : [],
    variants:
      Array.isArray(sp.variants) && sp.variants.length > 0
        ? sp.variants.map((v) => ({
            id: v.id,
            name: v.label,
            sku: v.id,
            attributes: { 'পছন্দ / ভ্যারিয়েন্ট': v.label },
            priceOverride: v.price && v.price > 0 ? v.price : price,
            stock: v.stock ?? 999,
          }))
        : [],
    status: 'published',
  };
}

export type LandingPageRouteResolution =
  | { kind: 'active'; page: LandingPageRecord; product: Product }
  | {
      kind: 'unavailable';
      page: LandingPageRecord;
      linkedStoreProduct: Product | null;
      reasonBn: string;
    }
  | { kind: 'legacy_product_redirect'; product: Product }
  | { kind: 'not_found'; reasonBn: string };

/**
 * Resolves `?lp=<slug>` strictly against created LandingPage records first.
 */
export function resolveLandingPageRoute(
  rawSlug: string,
  landingPages: LandingPageRecord[],
  storeProducts: Product[]
): LandingPageRouteResolution {
  const key = String(rawSlug || '').trim().toLowerCase();
  if (!key) {
    return { kind: 'not_found', reasonBn: 'অফার পেজের সঠিক লিংক পাওয়া যায়নি।' };
  }

  const matchedPage = (landingPages || []).find(
    (lp) =>
      String(lp.slug || '').trim().toLowerCase() === key ||
      String(lp.id || '').trim().toLowerCase() === key
  );

  if (matchedPage) {
    if (matchedPage.status !== 'active') {
      const linkedStoreProduct =
        matchedPage.productSource === 'store' && matchedPage.productId
          ? (storeProducts || []).find(
              (p) =>
                p.id === matchedPage.productId &&
                (p.status === undefined || p.status === 'published')
            ) || null
          : null;
      return {
        kind: 'unavailable',
        page: matchedPage,
        linkedStoreProduct,
        reasonBn: 'এই অফার পেজটি এখন চালু নেই',
      };
    }

    const effectiveProduct = resolveLandingPageEffectiveProduct(matchedPage, storeProducts);
    if (!effectiveProduct) {
      return {
        kind: 'unavailable',
        page: matchedPage,
        linkedStoreProduct: null,
        reasonBn: 'এই অফার পেজের পণ্যটি বর্তমানে পাওয়া যাচ্ছে না',
      };
    }
    return { kind: 'active', page: matchedPage, product: effectiveProduct };
  }

  // Legacy product ?lp=<slug|id|sku> -> redirect cleanly to that exact product's standard view
  const published = (storeProducts || []).filter(
    (p) => !p.status || p.status === 'published'
  );
  const legacyProduct = published.find(
    (p) =>
      String(p.id || '').toLowerCase() === key ||
      (p.slug && String(p.slug).toLowerCase() === key) ||
      (p.sku && String(p.sku).toLowerCase() === key) ||
      (p.landingPage?.slug && String(p.landingPage.slug).toLowerCase() === key)
  );
  if (legacyProduct) {
    return { kind: 'legacy_product_redirect', product: legacyProduct };
  }

  return {
    kind: 'not_found',
    reasonBn: 'এই অফার পেজটি খুঁজে পাওয়া যায়নি',
  };
}
