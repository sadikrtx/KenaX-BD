/**
 * Pure, SSR/Node-testable clean URL router & slug helper for KenaX BD.
 * Maps clean paths (/admin/<tab>, /login, /register, /product/<slug>,
 * /category/<slug>, /checkout, /cart, /policy/<slug>, /lp/<slug>, etc.)
 * and converts legacy ?view=... / ?product=... / ?cat=... URLs into clean paths.
 */

export interface SlugProductLike {
  id: string;
  name?: string;
  slug?: string;
  sku?: string;
  category?: string;
  isHidden?: boolean;
  status?: string;
}

export interface SlugCategoryLike {
  id?: string;
  name: string;
  slug?: string;
}

export type ParsedRouteKind =
  | 'home'
  | 'admin'
  | 'login'
  | 'register'
  | 'cart'
  | 'checkout'
  | 'order-form'
  | 'order-success'
  | 'product'
  | 'category'
  | 'shop'
  | 'landing-page'
  | 'policy'
  | 'track'
  | 'about'
  | 'contact'
  | 'tag'
  | 'customer-dashboard'
  | 'other';

export interface ParsedStorefrontRoute {
  kind: ParsedRouteKind;
  adminTab?: string | null;
  productSlug?: string | null;
  categorySlug?: string | null;
  subcategorySlug?: string | null;
  lpSlug?: string | null;
  policySlug?: string | null;
  tag?: string | null;
  searchQuery?: string | null;
  isLegacyQuery: boolean;
  /** Non-null when a legacy query URL should be replaceState-redirected to a clean path */
  canonicalRedirectPath?: string | null;
}

const TRACKING_QUERY_KEYS = new Set([
  'fbclid',
  'gclid',
  'ttclid',
  'msclkid',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'ref',
]);

function keepTrackingParamsOnly(params: URLSearchParams): string {
  const kept = new URLSearchParams();
  params.forEach((v, k) => {
    if (TRACKING_QUERY_KEYS.has(k.toLowerCase()) && v) {
      kept.set(k, v);
    }
  });
  const s = kept.toString();
  return s ? `?${s}` : '';
}

/**
 * Generates a clean URL slug from a product or category name.
 * Preserves ASCII letters/digits and Bengali characters, strips symbols,
 * converts spaces to hyphens, and never embeds raw database IDs.
 */
export function slugifyName(raw?: string | null, fallback = 'item'): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/['"`’‘“”]+/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\u0980-\u09FF\s-]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) return fallback;
  return cleaned.slice(0, 96).replace(/-+$/g, '') || fallback;
}

export function slugifyProductName(name?: string | null): string {
  return slugifyName(name, 'product');
}

export function slugifyCategoryNameClean(name?: string | null): string {
  return slugifyName(name, 'category');
}

function isLikelyRawId(value: string, productId?: string): boolean {
  const v = value.trim().toLowerCase();
  if (!v) return true;
  if (productId && v === productId.trim().toLowerCase()) return true;
  if (/^(prod|prd|item)[-_][a-z0-9]{4,}$/i.test(v)) return true;
  if (/^\d{10,}$/.test(v)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) return true;
  if (/^[a-z0-9]{20,}$/i.test(v) && !v.includes('-')) return true;
  return false;
}

/**
 * Resolves a human-readable, ID-free slug for a product.
 * Prefers a clean `product.slug` (when it isn't a raw ID), otherwise generates
 * from `product.name`. Falls back to `product` if name is empty.
 */
export function resolveProductSlug(product: SlugProductLike): string {
  const explicitSlug = String(product?.slug || '').trim();
  if (explicitSlug && !isLikelyRawId(explicitSlug, product?.id)) {
    return slugifyProductName(explicitSlug);
  }
  return slugifyProductName(product?.name);
}

export function resolveCategorySlug(category: string | SlugCategoryLike): string {
  if (typeof category === 'string') {
    return slugifyCategoryNameClean(category);
  }
  if (category?.slug && !isLikelyRawId(category.slug, category.id)) {
    return slugifyCategoryNameClean(category.slug);
  }
  return slugifyCategoryNameClean(category?.name);
}

function safeDecodeSlug(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

/**
 * Finds a product by clean URL slug (or legacy id/sku for backwards-compatible redirects).
 */
export function findProductBySlugOrId<T extends SlugProductLike>(
  slugOrId: string,
  products: T[]
): T | undefined {
  const target = safeDecodeSlug(slugOrId).toLowerCase();
  if (!target || !Array.isArray(products)) return undefined;

  // 1. Exact clean slug match from name or explicit slug
  const byCleanSlug = products.find((p) => {
    const resolved = resolveProductSlug(p).toLowerCase();
    const fromName = slugifyProductName(p.name).toLowerCase();
    const explicit = p.slug ? slugifyProductName(p.slug).toLowerCase() : '';
    return resolved === target || fromName === target || (explicit && explicit === target);
  });
  if (byCleanSlug) return byCleanSlug;

  // 2. Legacy ID / SKU match (used strictly for resolving old links & redirecting to clean slug)
  return products.find(
    (p) =>
      String(p.id || '').toLowerCase() === target ||
      String(p.slug || '').toLowerCase() === target ||
      String(p.sku || '').toLowerCase() === target
  );
}

/**
 * Finds a category name by clean URL slug (or raw name for legacy ?cat= links).
 */
export function findCategoryBySlug<T extends SlugCategoryLike>(
  slug: string,
  categories: T[]
): T | undefined {
  const target = safeDecodeSlug(slug).toLowerCase();
  if (!target || !Array.isArray(categories)) return undefined;
  return categories.find((c) => {
    const catSlug = resolveCategorySlug(c).toLowerCase();
    const nameLower = String(c.name || '').trim().toLowerCase();
    const idLower = String(c.id || '').trim().toLowerCase();
    return catSlug === target || nameLower === target || (idLower && idLower === target);
  });
}

export function buildCleanProductPath(product: SlugProductLike | string): string {
  const slug =
    typeof product === 'string'
      ? slugifyProductName(product)
      : resolveProductSlug(product);
  return `/product/${encodeURIComponent(slug)}`;
}

export function buildCleanCategoryPath(
  category: string | SlugCategoryLike,
  subcategory?: string | null
): string {
  const slug = resolveCategorySlug(category);
  const sub = subcategory && subcategory !== 'All' ? subcategory.trim() : '';
  if (sub) {
    return `/category/${encodeURIComponent(slug)}?sub=${encodeURIComponent(sub)}`;
  }
  return `/category/${encodeURIComponent(slug)}`;
}

export function buildCleanAdminPath(tab?: string | null): string {
  const cleanTab = String(tab || '').trim().toLowerCase();
  if (!cleanTab || cleanTab === 'overview' || cleanTab === 'dashboard') {
    return '/admin';
  }
  return `/admin/${encodeURIComponent(cleanTab)}`;
}

/**
 * Parses the current URL pathname + search into a clean structured route,
 * and computes `canonicalRedirectPath` when the incoming URL uses legacy query syntax.
 */
export function parseStorefrontRoute(
  pathname: string = '/',
  search: string = '',
  hash: string = ''
): ParsedStorefrontRoute {
  const cleanPath = (pathname || '/').trim().replace(/\/+$/, '') || '/';
  const lowerPath = cleanPath.toLowerCase();
  const lowerHash = (hash || '').trim().toLowerCase();
  const params = new URLSearchParams(search || '');
  const urlView = (params.get('view') || '').trim().toLowerCase();
  const trackingQs = keepTrackingParamsOnly(params);

  // 1. Admin routes (/admin, /admin/:tab, legacy ?view=admin&tab=...)
  if (
    lowerPath === '/admin' ||
    lowerPath === '/admin-dashboard' ||
    lowerPath === '/admin-portal' ||
    lowerPath.startsWith('/admin/') ||
    lowerHash === '#admin' ||
    lowerHash === '#admin-dashboard' ||
    lowerHash === '#admin-portal' ||
    urlView === 'admin' ||
    urlView === 'admin-dashboard'
  ) {
    const queryTab = (params.get('tab') || '').trim().toLowerCase();
    const pathTab = lowerPath.startsWith('/admin/')
      ? safeDecodeSlug(lowerPath.slice('/admin/'.length).split('/')[0] || '')
      : '';
    const adminTab = queryTab || pathTab || 'overview';
    const isLegacy =
      urlView === 'admin' ||
      urlView === 'admin-dashboard' ||
      Boolean(queryTab) ||
      lowerPath === '/admin-dashboard' ||
      lowerPath === '/admin-portal';

    let canonicalRedirectPath: string | null = null;
    if (isLegacy) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete('view');
      nextParams.delete('tab');
      const qs = nextParams.toString();
      canonicalRedirectPath = `${buildCleanAdminPath(adminTab)}${qs ? `?${qs}` : ''}`;
    }

    return {
      kind: 'admin',
      adminTab,
      isLegacyQuery: isLegacy,
      canonicalRedirectPath,
    };
  }

  // 2. Auth routes (/login, /register, legacy ?view=login|register|auth)
  if (lowerPath === '/login' || lowerPath === '/signin') {
    return {
      kind: 'login',
      isLegacyQuery: false,
      canonicalRedirectPath: lowerPath === '/signin' ? `/login${trackingQs}` : null,
    };
  }
  if (lowerPath === '/register' || lowerPath === '/signup') {
    return {
      kind: 'register',
      isLegacyQuery: false,
      canonicalRedirectPath: lowerPath === '/signup' ? `/register${trackingQs}` : null,
    };
  }
  if (urlView === 'login' || urlView === 'register' || urlView === 'auth') {
    const tabParam = (params.get('tab') || '').trim().toLowerCase();
    const isReg = urlView === 'register' || tabParam === 'register';
    const target = isReg ? `/register${trackingQs}` : `/login${trackingQs}`;
    return {
      kind: isReg ? 'register' : 'login',
      isLegacyQuery: true,
      canonicalRedirectPath: target,
    };
  }

  // 3. Cart & Checkout routes
  if (lowerPath === '/cart') {
    return { kind: 'cart', isLegacyQuery: false };
  }
  if (urlView === 'cart') {
    return {
      kind: 'cart',
      isLegacyQuery: true,
      canonicalRedirectPath: `/cart${trackingQs}`,
    };
  }
  if (lowerPath === '/checkout') {
    return { kind: 'checkout', isLegacyQuery: false };
  }
  if (urlView === 'checkout') {
    return {
      kind: 'checkout',
      isLegacyQuery: true,
      canonicalRedirectPath: `/checkout${trackingQs}`,
    };
  }
  if (lowerPath === '/order-success' || urlView === 'order-success') {
    return {
      kind: 'order-success',
      isLegacyQuery: urlView === 'order-success',
      canonicalRedirectPath: urlView === 'order-success' ? '/order-success' : null,
    };
  }

  // 3b. Messenger / Webview Order Form (/order-form or ?view=order-form)
  // Must run BEFORE landing-page and product checks so ?product=<slug|id> never redirects to /product/...
  if (lowerPath === '/order-form' || urlView === 'order-form') {
    const formProduct =
      (params.get('product') ||
        params.get('productId') ||
        params.get('p') ||
        params.get('slug') ||
        params.get('id') ||
        '').trim() || null;
    let canonicalRedirectPath: string | null = null;
    if (lowerPath !== '/order-form') {
      const nextParams = new URLSearchParams(params);
      nextParams.delete('view');
      const qs = nextParams.toString();
      canonicalRedirectPath = `/order-form${qs ? `?${qs}` : ''}`;
    }
    return {
      kind: 'order-form',
      productSlug: formProduct,
      isLegacyQuery: lowerPath !== '/order-form' && urlView === 'order-form',
      canonicalRedirectPath,
    };
  }

  // 4. Landing page (/lp/:slug, legacy ?lp=.../?landing=.../?offer=...)
  if (lowerPath.startsWith('/lp/')) {
    const slug = safeDecodeSlug(cleanPath.slice('/lp/'.length));
    return { kind: 'landing-page', lpSlug: slug, isLegacyQuery: false };
  }
  const legacyLp = params.get('lp') || params.get('landing') || params.get('offer');
  if (legacyLp) {
    return {
      kind: 'landing-page',
      lpSlug: legacyLp.trim(),
      isLegacyQuery: true,
      canonicalRedirectPath: `/lp/${encodeURIComponent(legacyLp.trim())}${trackingQs}`,
    };
  }

  // 5. Product page (/product/:slug, legacy ?product=.../?p=.../?id=...)
  if (lowerPath.startsWith('/product/')) {
    const slug = safeDecodeSlug(cleanPath.slice('/product/'.length));
    return { kind: 'product', productSlug: slug, isLegacyQuery: false };
  }
  const legacyProd = params.get('product') || params.get('p') || params.get('id');
  if (legacyProd) {
    return {
      kind: 'product',
      productSlug: legacyProd.trim(),
      isLegacyQuery: true,
      // Canonical redirect waits until product list resolves real name-based slug
      canonicalRedirectPath: null,
    };
  }

  // 6. Category page (/category/:slug, legacy ?view=shop&cat=...)
  if (lowerPath.startsWith('/category/')) {
    const slug = safeDecodeSlug(cleanPath.slice('/category/'.length));
    const sub = params.get('sub') || params.get('subcategory') || null;
    return {
      kind: 'category',
      categorySlug: slug,
      subcategorySlug: sub && sub !== 'All' ? sub : null,
      searchQuery: params.get('q') || null,
      isLegacyQuery: false,
    };
  }
  const legacyCat = params.get('cat') || params.get('category');
  if (legacyCat && legacyCat !== 'All') {
    const sub = params.get('sub') || params.get('subcategory') || null;
    const catPath = buildCleanCategoryPath(legacyCat, sub);
    return {
      kind: 'category',
      categorySlug: resolveCategorySlug(legacyCat),
      subcategorySlug: sub && sub !== 'All' ? sub : null,
      searchQuery: params.get('q') || null,
      isLegacyQuery: true,
      canonicalRedirectPath: `${catPath}${trackingQs ? (catPath.includes('?') ? `&${trackingQs.slice(1)}` : trackingQs) : ''}`,
    };
  }

  // 7. Policy pages (/policy/:slug, /policies, legacy ?view=policy&policy=...)
  if (lowerPath.startsWith('/policy/')) {
    return {
      kind: 'policy',
      policySlug: safeDecodeSlug(cleanPath.slice('/policy/'.length)) || 'return',
      isLegacyQuery: false,
    };
  }
  if (lowerPath === '/policies') {
    return { kind: 'policy', policySlug: 'return', isLegacyQuery: false };
  }
  if (urlView === 'policy' || urlView === 'policies' || params.has('policy')) {
    const slug = params.get('policy') || params.get('slug') || 'return';
    return {
      kind: 'policy',
      policySlug: slug,
      isLegacyQuery: true,
      canonicalRedirectPath: `/policy/${encodeURIComponent(slug)}`,
    };
  }

  // 8. Info / utility pages
  if (lowerPath === '/track' || lowerPath === '/track-order' || urlView === 'track' || urlView === 'track-order') {
    return {
      kind: 'track',
      isLegacyQuery: urlView === 'track' || urlView === 'track-order',
      canonicalRedirectPath: urlView === 'track' || urlView === 'track-order' ? '/track' : null,
    };
  }
  if (lowerPath === '/about' || urlView === 'about') {
    return {
      kind: 'about',
      isLegacyQuery: urlView === 'about',
      canonicalRedirectPath: urlView === 'about' ? '/about' : null,
    };
  }
  if (lowerPath === '/contact' || urlView === 'contact') {
    return {
      kind: 'contact',
      isLegacyQuery: urlView === 'contact',
      canonicalRedirectPath: urlView === 'contact' ? '/contact' : null,
    };
  }

  // 9. Tag / Shop / Dashboard
  const tagParam = params.get('tag');
  if (tagParam) {
    return { kind: 'tag', tag: tagParam, isLegacyQuery: false };
  }
  if (lowerPath === '/shop' || urlView === 'shop') {
    return {
      kind: 'shop',
      searchQuery: params.get('q') || null,
      isLegacyQuery: urlView === 'shop',
      canonicalRedirectPath:
        urlView === 'shop'
          ? `/shop${params.get('q') ? `?q=${encodeURIComponent(params.get('q')!)}` : ''}`
          : null,
    };
  }
  if (urlView === 'customer-dashboard') {
    return { kind: 'customer-dashboard', isLegacyQuery: true };
  }
  if (urlView === 'home') {
    return {
      kind: 'home',
      isLegacyQuery: true,
      canonicalRedirectPath: `/${trackingQs}`,
    };
  }

  if (lowerPath === '/') {
    return { kind: 'home', isLegacyQuery: false };
  }
  return { kind: 'other', isLegacyQuery: false };
}

/**
 * Updates `<link rel="canonical">` and `<meta property="og:url">` cleanly using the current
 * origin + clean pathname (stripping any tracking/query noise).
 */
export function updateDocumentCanonical(canonicalUrl: string): void {
  if (typeof document === 'undefined') return;
  const cleanUrl = String(canonicalUrl || '').trim();
  if (!cleanUrl) return;

  let link: HTMLLinkElement | null = document.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', cleanUrl);

  let ogUrl = document.querySelector('meta[property="og:url"]');
  if (!ogUrl) {
    ogUrl = document.createElement('meta');
    ogUrl.setAttribute('property', 'og:url');
    document.head.appendChild(ogUrl);
  }
  ogUrl.setAttribute('content', cleanUrl);
}

/**
 * Builds clean sitemap XML entries with zero `?view=` query URLs and zero raw product IDs.
 */
export function buildSitemapXml(params: {
  baseUrl: string;
  products?: SlugProductLike[];
  categories?: SlugCategoryLike[];
  lastmod?: string;
}): string {
  const origin = String(params.baseUrl || 'https://gen-lang-client-0077501500.web.app').replace(/\/+$/, '');
  const lastmod = (params.lastmod || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const escapeXml = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

  const seen = new Set<string>();
  const entries: Array<{ loc: string; changefreq: string; priority: string }> = [];
  const add = (path: string, changefreq: string, priority: string) => {
    const loc = `${origin}${path}`;
    if (seen.has(loc)) return;
    seen.add(loc);
    entries.push({ loc, changefreq, priority });
  };

  add('/', 'daily', '1.0');
  add('/shop', 'daily', '0.9');
  add('/login', 'monthly', '0.4');
  add('/register', 'monthly', '0.4');
  add('/track', 'monthly', '0.5');
  add('/about', 'monthly', '0.5');
  add('/contact', 'monthly', '0.5');
  add('/policy/return', 'monthly', '0.4');
  add('/policy/privacy', 'monthly', '0.4');
  add('/policy/terms', 'monthly', '0.4');

  for (const cat of params.categories || []) {
    if (!cat?.name || cat.name === 'All') continue;
    add(buildCleanCategoryPath(cat), 'weekly', '0.8');
  }

  for (const prod of params.products || []) {
    if (!prod || prod.isHidden || prod.status === 'draft' || prod.status === 'archived') continue;
    if (!prod.name) continue;
    add(buildCleanProductPath(prod), 'weekly', '0.8');
  }

  const rows = entries
    .map(
      (e) =>
        `  <url>\n    <loc>${escapeXml(e.loc)}</loc>\n    <lastmod>${escapeXml(lastmod)}</lastmod>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`;
}
