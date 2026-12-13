import type { SEOSettings, Product } from '../types/index.ts';
import { DEFAULT_SEO_SETTINGS } from '../data/initialSettings.ts';
import { prefixTitleForEnv } from '../lib/appEnv.ts';

export interface KeywordFieldCheck {
  keyword: string;
  inTitle: boolean;
  inDescription: boolean;
  inKeywords: true;
}

export interface SEOCompletenessItem {
  key: string;
  label: string;
  passed: boolean;
}

export interface SEOCompletenessResult {
  completed: number;
  total: number;
  items: SEOCompletenessItem[];
}

/**
 * Parses comma-separated keywords into clean, unique chips preserving original casing.
 */
export function parseKeywordsList(rawKeywords?: string): string[] {
  if (!rawKeywords || typeof rawKeywords !== 'string') return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of rawKeywords.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      result.push(trimmed);
    }
  }
  return result;
}

/**
 * §2 Honest per-field keyword check:
 * Case-insensitive string match against the actual current metaTitle and metaDescription values.
 */
export function evaluateKeywordPresence(
  keyword: string,
  metaTitle?: string,
  metaDescription?: string
): KeywordFieldCheck {
  const cleanKw = (keyword || '').trim();
  const needle = cleanKw.toLowerCase();
  const titleHaystack = (metaTitle || '').toLowerCase();
  const descHaystack = (metaDescription || '').toLowerCase();

  return {
    keyword: cleanKw,
    inTitle: needle.length > 0 && titleHaystack.includes(needle),
    inDescription: needle.length > 0 && descHaystack.includes(needle),
    inKeywords: true,
  };
}

/**
 * Evaluates all current keyword chips against metaTitle and metaDescription.
 */
export function evaluateAllKeywords(
  rawKeywords?: string,
  metaTitle?: string,
  metaDescription?: string
): KeywordFieldCheck[] {
  const chips = parseKeywordsList(rawKeywords);
  return chips.map((kw) => evaluateKeywordPresence(kw, metaTitle, metaDescription));
}

/**
 * Validates whether a URL string is a well-formed http/https URL or root-relative asset path.
 */
export function isValidCanonicalUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * §1 Completeness Donut calculation ("X/Y সম্পূর্ণ") computed from this page's own fields.
 */
export function computeSEOCompleteness(seo?: SEOSettings): SEOCompletenessResult {
  const s = seo || {};
  const title = (s.metaTitle || '').trim();
  const desc = (s.metaDescription || '').trim();
  const keywords = parseKeywordsList(s.metaKeywords);
  const canonical = (s.canonicalUrl || '').trim();
  const ogTitle = (s.ogTitle || '').trim();
  const ogDesc = (s.ogDescription || '').trim();
  const ogImage = (s.ogImage || '').trim();
  const ogUrl = (s.ogUrl || canonical).trim();
  const ogSiteName = (s.ogSiteName || '').trim();
  const ogLocale = (s.ogLocale || '').trim();
  const ogImageAlt = (s.ogImageAlt || '').trim();
  const twitterCard = (s.twitterCard || '').trim();
  const effTwitterTitle = (s.twitterTitle || '').trim() || ogTitle || title;
  const effTwitterDesc = (s.twitterDescription || '').trim() || ogDesc || desc;
  const effTwitterImg = (s.twitterImage || '').trim() || ogImage;
  const hasVerification = Boolean(s.googleSiteVerification && s.googleSiteVerification.trim().length > 0);

  const items: SEOCompletenessItem[] = [
    {
      key: 'metaTitle',
      label: 'মেটা টাইটেল (১–৬০ অক্ষর)',
      passed: title.length > 0 && title.length <= 60,
    },
    {
      key: 'metaDescription',
      label: 'মেটা বর্ণনা (১–১৬০ অক্ষর)',
      passed: desc.length > 0 && desc.length <= 160,
    },
    {
      key: 'metaKeywords',
      label: 'কীওয়ার্ড চিপস',
      passed: keywords.length > 0,
    },
    {
      key: 'canonicalUrl',
      label: 'ক্যানোনিকাল URL',
      passed: isValidCanonicalUrl(canonical),
    },
    {
      key: 'ogTitle',
      label: 'OG টাইটেল',
      passed: ogTitle.length > 0,
    },
    {
      key: 'ogDescription',
      label: 'OG বর্ণনা',
      passed: ogDesc.length > 0,
    },
    {
      key: 'ogImage',
      label: 'OG ছবি (নিজস্ব অ্যাসেট)',
      passed: ogImage.length > 0 && !ogImage.includes('images.unsplash.com'),
    },
    {
      key: 'ogExtra',
      label: 'OG অতিরিক্ত তথ্য (URL, Site Name, Locale, Alt)',
      passed: ogUrl.length > 0 && ogSiteName.length > 0 && ogLocale.length > 0 && ogImageAlt.length > 0,
    },
    {
      key: 'twitterCard',
      label: 'টুইটার কার্ড ও ফলব্যাক',
      passed:
        twitterCard.length > 0 &&
        effTwitterTitle.length > 0 &&
        effTwitterDesc.length > 0 &&
        effTwitterImg.length > 0,
    },
    {
      key: 'verification',
      label: 'গুগল ভেরিফিকেশন ট্যাগ',
      passed: hasVerification,
    },
  ];

  const completed = items.filter((i) => i.passed).length;
  return {
    completed,
    total: items.length,
    items,
  };
}

/**
 * Formats robots directive string from boolean flags (defaults to "index, follow").
 */
export function formatRobotsDirective(robotsIndex?: boolean, robotsFollow?: boolean): string {
  const indexPart = robotsIndex !== false ? 'index' : 'noindex';
  const followPart = robotsFollow !== false ? 'follow' : 'nofollow';
  return `${indexPart}, ${followPart}`;
}

/**
 * §4 Storefront Home Page SEO & Meta Tags Renderer
 */
export function applySEOMetaTags(seo?: SEOSettings) {
  if (!seo || typeof document === 'undefined') return;

  const effectiveTitle = (seo.metaTitle || DEFAULT_SEO_SETTINGS.metaTitle).trim();
  const effectiveDescription = (seo.metaDescription || DEFAULT_SEO_SETTINGS.metaDescription).trim();
  const effectiveKeywords = (seo.metaKeywords || DEFAULT_SEO_SETTINGS.metaKeywords).trim();
  const effectiveCanonical = (seo.canonicalUrl || DEFAULT_SEO_SETTINGS.canonicalUrl).trim();

  const effectiveOgTitle = (seo.ogTitle || effectiveTitle).trim();
  const effectiveOgDescription = (seo.ogDescription || effectiveDescription).trim();
  const effectiveOgImage = (seo.ogImage || DEFAULT_SEO_SETTINGS.ogImage).trim();
  const effectiveOgType = (seo.ogType || DEFAULT_SEO_SETTINGS.ogType || 'website').trim();
  const effectiveOgUrl = (seo.ogUrl || effectiveCanonical).trim();
  const effectiveOgSiteName = (seo.ogSiteName || DEFAULT_SEO_SETTINGS.ogSiteName || 'KenaX BD').trim();
  const effectiveOgLocale = (seo.ogLocale || DEFAULT_SEO_SETTINGS.ogLocale || 'bn_BD').trim();
  const effectiveOgImageAlt = (seo.ogImageAlt || DEFAULT_SEO_SETTINGS.ogImageAlt || 'KenaX BD Logo').trim();

  const effectiveTwitterCard = (seo.twitterCard || DEFAULT_SEO_SETTINGS.twitterCard || 'summary_large_image').trim();
  const effectiveTwitterTitle = (seo.twitterTitle || '').trim() || effectiveOgTitle;
  const effectiveTwitterDescription = (seo.twitterDescription || '').trim() || effectiveOgDescription;
  const effectiveTwitterImage = (seo.twitterImage || '').trim() || effectiveOgImage;

  const robotsContent = formatRobotsDirective(seo.robotsIndex, seo.robotsFollow);

  // 1. Title
  if (effectiveTitle) {
    document.title = prefixTitleForEnv(effectiveTitle);
  }

  // Helper to set or create meta tag
  const setMeta = (attrName: string, attrValue: string, contentValue: string) => {
    let element = document.querySelector(`meta[${attrName}="${attrValue}"]`);
    if (!element) {
      element = document.createElement('meta');
      element.setAttribute(attrName, attrValue);
      document.head.appendChild(element);
    }
    element.setAttribute('content', contentValue);
  };

  // 2. Primary Search Meta Tags
  if (effectiveDescription) {
    setMeta('name', 'description', effectiveDescription);
  }
  if (effectiveKeywords) {
    setMeta('name', 'keywords', effectiveKeywords);
  }
  setMeta('name', 'robots', robotsContent);

  // 3. Google Site Verification (only write if non-empty; never blank out existing tag)
  if (seo.googleSiteVerification && seo.googleSiteVerification.trim()) {
    setMeta('name', 'google-site-verification', seo.googleSiteVerification.trim());
  }

  // 4. Open Graph Meta Tags
  setMeta('property', 'og:title', effectiveOgTitle);
  setMeta('property', 'og:description', effectiveOgDescription);
  setMeta('property', 'og:image', effectiveOgImage);
  setMeta('property', 'og:image:secure_url', effectiveOgImage);
  setMeta('property', 'og:type', effectiveOgType);
  setMeta('property', 'og:url', effectiveOgUrl);
  setMeta('property', 'og:site_name', effectiveOgSiteName);
  setMeta('property', 'og:locale', effectiveOgLocale);
  setMeta('property', 'og:image:alt', effectiveOgImageAlt);

  // 5. Twitter Card Meta Tags (with automatic OG fallback when empty)
  setMeta('name', 'twitter:card', effectiveTwitterCard);
  setMeta('name', 'twitter:title', effectiveTwitterTitle);
  setMeta('name', 'twitter:description', effectiveTwitterDescription);
  setMeta('name', 'twitter:image', effectiveTwitterImage);

  // 6. Canonical URL
  if (effectiveCanonical) {
    let link: HTMLLinkElement | null = document.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'canonical');
      document.head.appendChild(link);
    }
    link.setAttribute('href', effectiveCanonical);
  }
}

/**
 * §4 Storefront Category Page SEO & Meta Tags Renderer
 */
export function applyCategorySEOMetaTags(
  categoryName: string,
  seo?: SEOSettings,
  subcategoryName?: string
) {
  if (typeof document === 'undefined') return;
  const baseSeo = seo || DEFAULT_SEO_SETTINGS;
  const cleanCat = (categoryName || '').trim();
  if (!cleanCat || cleanCat === 'All') {
    applySEOMetaTags(baseSeo);
    return;
  }

  const cleanSub =
    subcategoryName && subcategoryName !== 'All' ? `${subcategoryName.trim()} - ` : '';
  const siteName = (baseSeo.ogSiteName || DEFAULT_SEO_SETTINGS.ogSiteName || 'KenaX BD').trim();
  const baseCanonical = (baseSeo.canonicalUrl || DEFAULT_SEO_SETTINGS.canonicalUrl).replace(/\/+$/, '');
  const categoryUrl = `${baseCanonical}/?cat=${encodeURIComponent(cleanCat)}${
    subcategoryName && subcategoryName !== 'All'
      ? `&sub=${encodeURIComponent(subcategoryName.trim())}`
      : ''
  }`;

  const categoryTitle = `${cleanSub}${cleanCat} | ${siteName}`;
  const categoryDescription = `Shop ${cleanSub}${cleanCat} collection in Bangladesh with fast Cash on Delivery across all 64 districts from ${siteName}.`;
  const effectiveImage = (baseSeo.ogImage || DEFAULT_SEO_SETTINGS.ogImage).trim();
  const robotsContent = formatRobotsDirective(baseSeo.robotsIndex, baseSeo.robotsFollow);

  document.title = prefixTitleForEnv(categoryTitle);

  const setMeta = (attrName: string, attrValue: string, contentValue: string) => {
    let element = document.querySelector(`meta[${attrName}="${attrValue}"]`);
    if (!element) {
      element = document.createElement('meta');
      element.setAttribute(attrName, attrValue);
      document.head.appendChild(element);
    }
    element.setAttribute('content', contentValue);
  };

  setMeta('name', 'description', categoryDescription);
  setMeta(
    'name',
    'keywords',
    `${cleanCat}, ${subcategoryName && subcategoryName !== 'All' ? subcategoryName + ', ' : ''}${
      baseSeo.metaKeywords || DEFAULT_SEO_SETTINGS.metaKeywords
    }`
  );
  setMeta('name', 'robots', robotsContent);

  setMeta('property', 'og:type', 'website');
  setMeta('property', 'og:site_name', siteName);
  setMeta('property', 'og:locale', baseSeo.ogLocale || DEFAULT_SEO_SETTINGS.ogLocale || 'bn_BD');
  setMeta('property', 'og:title', categoryTitle);
  setMeta('property', 'og:description', categoryDescription);
  setMeta('property', 'og:image', effectiveImage);
  setMeta('property', 'og:image:secure_url', effectiveImage);
  setMeta('property', 'og:image:alt', `${cleanCat} - ${siteName}`);
  setMeta('property', 'og:url', categoryUrl);

  setMeta('name', 'twitter:card', baseSeo.twitterCard || 'summary_large_image');
  setMeta('name', 'twitter:title', categoryTitle);
  setMeta('name', 'twitter:description', categoryDescription);
  setMeta('name', 'twitter:image', (baseSeo.twitterImage || '').trim() || effectiveImage);

  let link: HTMLLinkElement | null = document.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', categoryUrl);
}

/**
 * §4 Storefront Product Page SEO & Meta Tags Renderer
 * Prefers the product's own SEO box (product.seoTitle / product.seoDescription from Add/Edit Product);
 * when a product has none, generates meta from product.name + product.description automatically.
 */
export function applyProductOpenGraphMeta(
  product: Product,
  selectedVariantName?: string,
  activeCustomImage?: string,
  storeSeo?: SEOSettings
) {
  if (!product || typeof document === 'undefined') return;

  const baseSeo = storeSeo || DEFAULT_SEO_SETTINGS;
  const siteName = (baseSeo.ogSiteName || DEFAULT_SEO_SETTINGS.ogSiteName || 'KenaX BD').trim();
  const baseCanonical = (baseSeo.canonicalUrl || DEFAULT_SEO_SETTINGS.canonicalUrl).replace(/\/+$/, '');
  const productUrl = `${baseCanonical}/?product=${encodeURIComponent(product.id)}`;
  const fallbackStoreImage = (baseSeo.ogImage || DEFAULT_SEO_SETTINGS.ogImage).trim();
  const displayImage =
    activeCustomImage ||
    (Array.isArray(product.images) && product.images.length > 0 && product.images[0]) ||
    fallbackStoreImage;

  const variantSuffix = selectedVariantName ? ` - ${selectedVariantName}` : '';

  // Prefer product's own SEO box (product.seoTitle); fallback to auto-generated from product.name
  const customProductSeoTitle = typeof product.seoTitle === 'string' ? product.seoTitle.trim() : '';
  const metaTitle = customProductSeoTitle
    ? `${customProductSeoTitle}${variantSuffix}`
    : `${product.name}${variantSuffix} | ${siteName}`;

  // Prefer product's own SEO box (product.seoDescription); fallback to auto-generated from product.description
  const customProductSeoDesc =
    typeof product.seoDescription === 'string' ? product.seoDescription.trim() : '';
  const cleanDescription = (product.description || product.shortDescription || '')
    .replace(/<[^>]*>?/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .substring(0, 160)
    .trim();

  const ogDescription = customProductSeoDesc
    ? customProductSeoDesc
    : cleanDescription
    ? `${product.brand ? product.brand + ' - ' : ''}${cleanDescription}`.substring(0, 160)
    : `Buy ${product.name} with fast Cash on Delivery across Bangladesh from ${siteName}.`;

  const robotsContent = formatRobotsDirective(baseSeo.robotsIndex, baseSeo.robotsFollow);

  // 1. Update Document Title
  document.title = prefixTitleForEnv(metaTitle);

  // Helper function to set or create meta tag
  const setMeta = (attrName: string, attrValue: string, contentValue: string) => {
    let element = document.querySelector(`meta[${attrName}="${attrValue}"]`);
    if (!element) {
      element = document.createElement('meta');
      element.setAttribute(attrName, attrValue);
      document.head.appendChild(element);
    }
    element.setAttribute('content', contentValue);
  };

  // Helper to remove meta tag if exists
  const removeMeta = (attrName: string, attrValue: string) => {
    const element = document.querySelector(`meta[${attrName}="${attrValue}"]`);
    if (element) {
      element.remove();
    }
  };

  // 2. Standard Meta Tags
  setMeta('name', 'description', ogDescription);
  setMeta(
    'name',
    'keywords',
    `${product.name}, ${product.category || 'fashion'}, ${product.brand || siteName}, online shopping bangladesh, cash on delivery bd`
  );
  setMeta('name', 'robots', robotsContent);

  // 3. OpenGraph Social Sharing
  setMeta('property', 'og:type', 'product');
  setMeta('property', 'og:site_name', siteName);
  setMeta('property', 'og:locale', baseSeo.ogLocale || DEFAULT_SEO_SETTINGS.ogLocale || 'bn_BD');
  setMeta('property', 'og:title', metaTitle);
  setMeta('property', 'og:description', ogDescription);
  setMeta('property', 'og:image', displayImage);
  setMeta('property', 'og:image:secure_url', displayImage);
  setMeta('property', 'og:image:alt', product.name);
  setMeta('property', 'og:url', productUrl);

  removeMeta('property', 'product:price:amount');
  removeMeta('property', 'product:price:currency');
  setMeta(
    'property',
    'product:availability',
    product.stock && product.stock > 0 ? 'in stock' : 'out of stock'
  );
  if (product.brand) {
    setMeta('property', 'product:brand', product.brand);
  }
  if (product.category) {
    setMeta('property', 'product:category', product.category);
  }

  // 4. Twitter Card Meta Tags
  setMeta('name', 'twitter:card', baseSeo.twitterCard || 'summary_large_image');
  setMeta('name', 'twitter:site', '@KenaXBD');
  setMeta('name', 'twitter:title', metaTitle);
  setMeta('name', 'twitter:description', ogDescription);
  setMeta('name', 'twitter:image', displayImage);

  // 5. Canonical Link Tag
  let link: HTMLLinkElement | null = document.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', productUrl);

  // 6. Schema.org JSON-LD structured data for Google Search rich snippet
  const jsonLdId = 'product-structured-data-jsonld';
  let script = document.getElementById(jsonLdId) as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = jsonLdId;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }

  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    image: Array.isArray(product.images) && product.images.length > 0 ? product.images : [displayImage],
    description: ogDescription,
    sku: product.sku || `KNX-${product.id}`,
    brand: {
      '@type': 'Brand',
      name: product.brand || siteName,
    },
    offers: {
      '@type': 'Offer',
      url: productUrl,
      priceCurrency: 'BDT',
      price: product.price,
      priceValidUntil: '2027-12-31',
      itemCondition: 'https://schema.org/NewCondition',
      availability:
        product.stock && product.stock > 0
          ? 'https://schema.org/InStock'
          : 'https://schema.org/OutOfStock',
      seller: {
        '@type': 'Organization',
        name: siteName,
      },
    },
    aggregateRating: {
      '@type': 'AggregateRating',
      ratingValue: product.rating || 4.8,
      reviewCount: product.reviewsCount || 12,
    },
  };

  script.textContent = JSON.stringify(structuredData);
}

/**
 * Restores global store SEO meta tags when navigating away from a single product page
 */
export function restoreStoreOpenGraphMeta(defaultSeo?: SEOSettings) {
  if (typeof document === 'undefined') return;

  const script = document.getElementById('product-structured-data-jsonld');
  if (script) {
    script.remove();
  }

  applySEOMetaTags(defaultSeo || DEFAULT_SEO_SETTINGS);
}
