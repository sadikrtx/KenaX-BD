import type { IncompleteOrderRecord, LandingPageRecord, Product } from '../types/index.ts';
import { isLandingPageContentIncomplete } from '../utils/catalogueSanitizer.ts';

export const INCOMPLETE_ORDER_RETENTION_DAYS = 30;
export const INCOMPLETE_ORDER_RETENTION_MS =
  INCOMPLETE_ORDER_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export const LANDING_PAGE_UNAVAILABLE_MESSAGE_BN = 'এই পেজটি এখন উপলব্ধ নয়';

export function isIncompleteOrderExpired(
  entry: Pick<IncompleteOrderRecord, 'createdAt' | 'updatedAt'>,
  nowMs: number = Date.now()
): boolean {
  const refTime = new Date(entry.updatedAt || entry.createdAt || 0).getTime();
  if (!Number.isFinite(refTime) || refTime <= 0) return false;
  return nowMs - refTime > INCOMPLETE_ORDER_RETENTION_MS;
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function slugifyFallback(input: string): string {
  const cleaned = String(input || '')
    .trim()
    .toLowerCase()
    .replace(/['"`]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return cleaned;
}

/**
 * Extracts landing page slug/key from either clean `/lp/<slug>` pathname
 * or legacy `?lp=<id|slug>` / `?landing=` / `?offer=` query parameters.
 */
export function extractLandingPageRouteParam(
  pathname: string,
  search: string
): { slug: string; isLegacyQuery: boolean } {
  const rawPath = String(pathname || '').trim();
  const pathMatch = rawPath.match(/^\/lp\/([^/]+)\/?$/i);
  if (pathMatch && pathMatch[1]) {
    const decoded = safeDecodeURIComponent(pathMatch[1]).trim();
    if (decoded) {
      return { slug: decoded, isLegacyQuery: false };
    }
  }

  try {
    const params = new URLSearchParams(String(search || ''));
    const legacyRaw = (
      params.get('lp') ||
      params.get('landing') ||
      params.get('offer') ||
      ''
    ).trim();
    if (legacyRaw) {
      return { slug: safeDecodeURIComponent(legacyRaw).trim(), isLegacyQuery: true };
    }
  } catch {
    // Ignore malformed query string
  }

  return { slug: '', isLegacyQuery: false };
}

/**
 * Builds the canonical clean `/lp/<slug>` path while preserving campaign/tracking
 * query parameters (utm_*, fbclid, etc.) and stripping routing params (`lp`, `product`, etc.).
 */
export function buildCanonicalLandingPagePath(
  slug: string,
  currentSearch: string = ''
): string {
  const encodedSlug = encodeURIComponent(String(slug || '').trim());
  const basePath = `/lp/${encodedSlug}`;
  if (!currentSearch) return basePath;
  try {
    const params = new URLSearchParams(currentSearch);
    const stripKeys = [
      'lp',
      'landing',
      'offer',
      'product',
      'p',
      'id',
      'view',
      'tab',
      'lpId',
      'lpTab',
    ];
    stripKeys.forEach((k) => params.delete(k));
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  } catch {
    return basePath;
  }
}

/**
 * Finds the active landing page bound to a specific store product (`productId`).
 * One store product should have at most one active landing page; if legacy data
 * ever has more than one, returns the most recently updated active page deterministically.
 */
export function findActiveLandingPageForProduct(
  productId: string | null | undefined,
  landingPages: LandingPageRecord[],
  excludePageId?: string
): LandingPageRecord | null {
  const targetId = String(productId || '').trim().toLowerCase();
  if (!targetId) return null;

  const matches = (landingPages || []).filter(
    (lp) =>
      lp &&
      lp.status === 'active' &&
      !isLandingPageContentIncomplete(lp).incomplete &&
      (lp.productSource === 'store' || (!lp.productSource && Boolean(lp.productId))) &&
      String(lp.productId || '').trim().toLowerCase() === targetId &&
      (!excludePageId || lp.id !== excludePageId)
  );

  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];

  return [...matches].sort(
    (a, b) =>
      new Date(b.updatedAt || b.createdAt || 0).getTime() -
      new Date(a.updatedAt || a.createdAt || 0).getTime()
  )[0];
}

/**
 * Data-safe auto-slug migration & deduplication for existing landing pages.
 * - Preserves every valid, unique existing slug untouched.
 * - Generates a clean slug from the page name when missing or invalid (< 2 chars).
 * - Appends `-2`, `-3`, ... on slug collisions (older page keeps base slug).
 * - Never modifies page content, sections, product link, status, or order attribution.
 */
export function ensureUniqueLandingPageSlugs(
  pages: LandingPageRecord[]
): {
  pages: LandingPageRecord[];
  changedPages: LandingPageRecord[];
  collisions: Array<{ pageId: string; pageName: string; oldSlug: string; newSlug: string }>;
} {
  if (!Array.isArray(pages) || pages.length === 0) {
    return { pages: [], changedPages: [], collisions: [] };
  }

  // Sort deterministically oldest-first so established slugs keep priority
  const ordered = [...pages].sort(
    (a, b) =>
      new Date(a.createdAt || a.updatedAt || 0).getTime() -
      new Date(b.createdAt || b.updatedAt || 0).getTime()
  );

  const taken = new Set<string>();
  const updatedById = new Map<string, LandingPageRecord>();
  const changedPages: LandingPageRecord[] = [];
  const collisions: Array<{ pageId: string; pageName: string; oldSlug: string; newSlug: string }> = [];

  for (const page of ordered) {
    const rawSlug = String(page.slug || '').trim();
    const normalizedExisting = slugifyFallback(rawSlug);
    const hasValidExisting =
      normalizedExisting.length >= 2 &&
      rawSlug === normalizedExisting &&
      !rawSlug.includes('?') &&
      !rawSlug.includes('/');

    const baseCandidate =
      normalizedExisting.length >= 2
        ? normalizedExisting
        : slugifyFallback(page.name || '') ||
          slugifyFallback(page.id || '') ||
          'offer';

    let finalSlug = hasValidExisting ? rawSlug : baseCandidate;
    let suffix = 2;
    while (taken.has(finalSlug.toLowerCase())) {
      finalSlug = `${baseCandidate}-${suffix}`;
      suffix += 1;
    }

    taken.add(finalSlug.toLowerCase());

    if (finalSlug !== rawSlug) {
      const updated: LandingPageRecord = {
        ...page,
        slug: finalSlug,
      };
      updatedById.set(page.id, updated);
      changedPages.push(updated);
      if (rawSlug) {
        collisions.push({
          pageId: page.id,
          pageName: page.name,
          oldSlug: rawSlug,
          newSlug: finalSlug,
        });
      }
    } else {
      updatedById.set(page.id, page);
    }
  }

  return {
    pages: pages.map((p) => updatedById.get(p.id) || p),
    changedPages,
    collisions,
  };
}

/**
 * Builds a Product-compatible view object for either a store-linked or standalone landing page.
 */
export function resolveLandingPageEffectiveProduct(
  page: LandingPageRecord,
  storeProducts: Product[]
): Product | null {
  if (!page) return null;
  if (page.productSource === 'store' || (!page.productSource && Boolean(page.productId))) {
    const targetPid = String(page.productId || '').trim().toLowerCase();
    const matched = (storeProducts || []).find(
      (p) => String(p.id || '').trim().toLowerCase() === targetPid
    );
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
 * Resolves `/lp/<slug>` and legacy `?lp=<id|slug>` strictly against LandingPage records
 * by exact slug or page ID (never by array position or guesswork).
 * Paused/draft pages always return `unavailable` and can never be ordered from.
 */
export function resolveLandingPageRoute(
  rawSlug: string,
  landingPages: LandingPageRecord[],
  storeProducts: Product[]
): LandingPageRouteResolution {
  const trimmedRaw = String(rawSlug || '').trim();
  const decodedKey = safeDecodeURIComponent(trimmedRaw).trim().toLowerCase();
  const rawKey = trimmedRaw.toLowerCase();
  if (!decodedKey) {
    return { kind: 'not_found', reasonBn: LANDING_PAGE_UNAVAILABLE_MESSAGE_BN };
  }

  const matchedPage = (landingPages || []).find((lp) => {
    const lpSlug = String(lp.slug || '').trim().toLowerCase();
    const lpSlugDecoded = safeDecodeURIComponent(lpSlug);
    const lpId = String(lp.id || '').trim().toLowerCase();
    const prevMatch = Array.isArray(lp.previousSlugs)
      ? lp.previousSlugs.some((ps) => {
          const normPrev = String(ps || '').trim().toLowerCase();
          return (
            normPrev === decodedKey ||
            normPrev === rawKey ||
            safeDecodeURIComponent(normPrev) === decodedKey
          );
        })
      : false;
    return (
      lpSlug === decodedKey ||
      lpSlug === rawKey ||
      lpSlugDecoded === decodedKey ||
      lpId === decodedKey ||
      lpId === rawKey ||
      prevMatch
    );
  });

  if (matchedPage) {
    const contentCheck = isLandingPageContentIncomplete(matchedPage);
    if (matchedPage.status !== 'active' || contentCheck.incomplete) {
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
        reasonBn: LANDING_PAGE_UNAVAILABLE_MESSAGE_BN,
      };
    }

    const effectiveProduct = resolveLandingPageEffectiveProduct(matchedPage, storeProducts);
    if (!effectiveProduct) {
      return {
        kind: 'unavailable',
        page: matchedPage,
        linkedStoreProduct: null,
        reasonBn: LANDING_PAGE_UNAVAILABLE_MESSAGE_BN,
      };
    }
    return { kind: 'active', page: matchedPage, product: effectiveProduct };
  }

  // Legacy product ?lp=<productId|productSlug|sku> -> if that product has an active landing page,
  // resolve to THAT active landing page; otherwise redirect cleanly to that exact product's standard view.
  const published = (storeProducts || []).filter(
    (p) => !p.status || p.status === 'published'
  );
  const legacyProduct = published.find(
    (p) =>
      String(p.id || '').toLowerCase() === decodedKey ||
      (p.slug && String(p.slug).toLowerCase() === decodedKey) ||
      (p.sku && String(p.sku).toLowerCase() === decodedKey) ||
      (p.landingPage?.slug && String(p.landingPage.slug).toLowerCase() === decodedKey)
  );
  if (legacyProduct) {
    const activePageForLegacyProduct = findActiveLandingPageForProduct(
      legacyProduct.id,
      landingPages
    );
    if (activePageForLegacyProduct) {
      const effectiveProduct =
        resolveLandingPageEffectiveProduct(activePageForLegacyProduct, storeProducts) ||
        legacyProduct;
      return {
        kind: 'active',
        page: activePageForLegacyProduct,
        product: effectiveProduct,
      };
    }
    return { kind: 'legacy_product_redirect', product: legacyProduct };
  }

  return {
    kind: 'not_found',
    reasonBn: LANDING_PAGE_UNAVAILABLE_MESSAGE_BN,
  };
}

