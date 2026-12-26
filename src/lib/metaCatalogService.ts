import { getAllProductsFromSQL } from '../db/products.ts';
import type { Product } from '../types/index.ts';

const VALID_RASTER_DATA_URI_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i;

function sanitizeXml(text?: string): string {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

/**
 * Resolve a raw product image entry to a public http(s) URL suitable for Meta Commerce Manager.
 * - Keeps valid http(s):// URLs as-is.
 * - Resolves root-relative (/...) paths against baseUrl.
 * - Rewrites base64 raster photos (jpeg/jpg/png/webp) to /api/meta/product-image/:id/:idx so XML never embeds huge data URIs.
 * - Rejects data:image/svg+xml placeholders and empty/invalid entries.
 */
export function resolvePublicCatalogImageUrl(
  rawImg: unknown,
  productId: string,
  index: number,
  baseUrl: string
): string {
  const clean = String(rawImg ?? '').trim();
  if (!clean) return '';
  const cleanBase = String(baseUrl || 'https://kenaxbd.com').replace(/\/$/, '');

  if (clean.startsWith('https://') || clean.startsWith('http://')) {
    return clean;
  }
  if (clean.startsWith('/')) {
    return `${cleanBase}${clean}`;
  }
  if (/^data:image\/svg\+xml/i.test(clean)) {
    return '';
  }
  if (VALID_RASTER_DATA_URI_RE.test(clean)) {
    return `${cleanBase}/api/meta/product-image/${encodeURIComponent(productId)}/${index}`;
  }
  return '';
}

/**
 * Decode a product's raw raster data URI into a binary buffer + MIME type for /api/meta/product-image.
 */
export function decodeProductImageDataUri(
  rawImg: unknown
): { buffer: Buffer; contentType: string } | null {
  const clean = String(rawImg ?? '').trim();
  const match = clean.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const contentType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const base64Data = match[2].replace(/\s+/g, '');
  if (!base64Data) return null;
  try {
    const buffer = Buffer.from(base64Data, 'base64');
    if (buffer.length === 0) return null;
    return { buffer, contentType };
  } catch {
    return null;
  }
}

/**
 * Extract all raw image entries from a product in deterministic index order.
 * Index 0 maps to images[0] (or fallback image field when images is empty).
 */
export function getProductRawImages(product: Product): string[] {
  if (Array.isArray(product.images) && product.images.length > 0) {
    return product.images.map((img) => String(img ?? '').trim());
  }
  if (product.image && String(product.image).trim()) {
    return [String(product.image).trim()];
  }
  return [];
}

/**
 * Collect strictly public http(s):// image URLs from gallery, main image,
 * colorImages map, colors[], and variants[] (NEVER base64 or media://).
 */
export function collectPublicHttpFallbackImages(product: any): string[] {
  const candidates: unknown[] = [];
  if (product?.image) candidates.push(product.image);
  if (Array.isArray(product?.images)) {
    for (const img of product.images) candidates.push(img);
  }
  if (product?.colorImages && typeof product.colorImages === 'object') {
    for (const val of Object.values(product.colorImages)) {
      if (Array.isArray(val)) {
        for (const item of val) candidates.push(item);
      } else {
        candidates.push(val);
      }
    }
  }
  if (Array.isArray(product?.colors)) {
    for (const c of product.colors) {
      if (!c || typeof c !== 'object') continue;
      if ((c as any).image) candidates.push((c as any).image);
      if ((c as any).imageUrl) candidates.push((c as any).imageUrl);
      if (Array.isArray((c as any).images)) {
        for (const img of (c as any).images) candidates.push(img);
      }
    }
  }
  if (Array.isArray(product?.variants)) {
    for (const v of product.variants) {
      if (!v || typeof v !== 'object') continue;
      if ((v as any).image) candidates.push((v as any).image);
      if ((v as any).imageUrl) candidates.push((v as any).imageUrl);
      if (Array.isArray((v as any).images)) {
        for (const img of (v as any).images) candidates.push(img);
      }
    }
  }

  const out: string[] = [];
  for (const raw of candidates) {
    const clean = String(raw ?? '').trim();
    if (!clean) continue;
    if (/^https?:\/\//i.test(clean) && !out.includes(clean)) {
      out.push(clean);
    }
    if (out.length >= 10) break;
  }
  return out;
}

/**
 * Resolve all valid public Meta-compatible image URLs for a product.
 * Prefers first public http(s):// image from gallery/main/colour/variant images
 * before falling back to rewritten raster endpoints — never emits base64 data URIs.
 */
export function getValidCatalogImageUrls(product: Product, baseUrl: string): string[] {
  const resolved: string[] = [];
  const rawImages = getProductRawImages(product);
  const directHttpFallbacks = collectPublicHttpFallbackImages(product);

  for (const httpUrl of directHttpFallbacks) {
    if (!resolved.includes(httpUrl)) {
      resolved.push(httpUrl);
    }
    if (resolved.length >= 10) return resolved;
  }

  for (let i = 0; i < rawImages.length; i++) {
    const url = resolvePublicCatalogImageUrl(rawImages[i], product.id, i, baseUrl);
    if (url && !resolved.includes(url)) {
      resolved.push(url);
    }
    if (resolved.length >= 10) break;
  }
  return resolved;
}

function decodeXmlEntities(value: string): string {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export interface CatalogVerifyMissingItem {
  id: string;
  title: string;
  rawImageLink?: string;
  reason: 'missing' | 'base64' | 'non_http';
}

export interface CatalogFeedVerifySummary {
  itemCount: number;
  validImageCount: number;
  missingImageItems: CatalogVerifyMissingItem[];
  hasBase64Image: boolean;
}

/**
 * Parse a live RSS 2.0 XML catalog feed and inspect every <item> for a valid
 * public http(s):// <g:image_link> (flagging missing, non-http, or base64 values).
 */
export function parseCatalogFeedXmlForVerify(xmlText: string): CatalogFeedVerifySummary | null {
  const text = String(xmlText || '').replace(/^\uFEFF/, '');
  const isRss = /<rss[\s>]/i.test(text) && /<channel[\s>]/i.test(text);
  const isAtom = /<feed[\s>]/i.test(text);
  if (!isRss && !isAtom) {
    return null;
  }
  const itemMatches = text.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  let validImageCount = 0;
  let hasBase64Image = false;
  const missingImageItems: CatalogVerifyMissingItem[] = [];

  for (const itemXml of itemMatches) {
    const idMatch = itemXml.match(/<g:id>([\s\S]*?)<\/g:id>/i) || itemXml.match(/<id>([\s\S]*?)<\/id>/i);
    const titleMatch = itemXml.match(/<g:title>([\s\S]*?)<\/g:title>/i) || itemXml.match(/<title>([\s\S]*?)<\/title>/i);
    const imgMatch =
      itemXml.match(/<g:image_link>([\s\S]*?)<\/g:image_link>/i) ||
      itemXml.match(/<image_link>([\s\S]*?)<\/image_link>/i);
    const addImgMatches = itemXml.match(/<g:additional_image_link>([\s\S]*?)<\/g:additional_image_link>/gi) || [];

    const id = decodeXmlEntities((idMatch?.[1] || '').trim());
    const title = decodeXmlEntities((titleMatch?.[1] || '').trim()) || id || 'Untitled';
    const rawImg = decodeXmlEntities((imgMatch?.[1] || '').trim());
    const hasBase64InItem =
      /^data:image\//i.test(rawImg) ||
      addImgMatches.some((m) => /data:image\//i.test(m));

    if (hasBase64InItem) {
      hasBase64Image = true;
    }

    if (/^https?:\/\//i.test(rawImg)) {
      validImageCount += 1;
    } else if (/^data:image\//i.test(rawImg)) {
      missingImageItems.push({ id, title, rawImageLink: 'data:image/*', reason: 'base64' });
    } else if (rawImg) {
      missingImageItems.push({ id, title, rawImageLink: rawImg.slice(0, 100), reason: 'non_http' });
    } else {
      missingImageItems.push({ id, title, reason: 'missing' });
    }
  }

  return {
    itemCount: itemMatches.length,
    validImageCount,
    missingImageItems,
    hasBase64Image,
  };
}

/**
 * Pure filter for eligible Meta Commerce Catalog products (reused by server routes and tests).
 */
export function filterEligibleCatalogProducts(
  allProducts: Product[],
  baseUrl: string = 'https://kenaxbd.com'
): Product[] {
  return (Array.isArray(allProducts) ? allProducts : []).filter((p) => {
    if (!p || !p.id || !p.name || !String(p.name).trim()) return false;
    if (p.isDeleted || p.isHidden) return false;
    if (p.isPublished === false) return false;
    const statusLower = String((p as any).status || '').trim().toLowerCase();
    if (statusLower === 'draft' || statusLower === 'archived' || statusLower === 'deleted') {
      return false;
    }
    const price = Number(p.price) || 0;
    if (price <= 0) return false;
    return getValidCatalogImageUrls(p, baseUrl).length > 0;
  });
}

/**
 * Filter out invalid, unpublished, draft, SVG-placeholder-only, or deleted products
 */
export async function getEligibleCatalogProducts(
  isEnvPreview: boolean = false,
  baseUrl: string = 'https://kenaxbd.com'
): Promise<Product[]> {
  const allProducts = await getAllProductsFromSQL(isEnvPreview);
  return filterEligibleCatalogProducts(allProducts, baseUrl);
}

/**
 * Pure RSS 2.0 XML builder (emits strictly ONE <g:price> per item + optional <g:sale_price>).
 */
export function buildMetaCatalogXmlFromProducts(
  allProducts: Product[],
  baseUrl: string = 'https://kenaxbd.com'
): string {
  const cleanBase = String(baseUrl || 'https://kenaxbd.com').replace(/\/$/, '');
  const products = filterEligibleCatalogProducts(allProducts, cleanBase);
  const now = new Date().toUTCString();

  let xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">
  <channel>
    <title>KenaX BD Product Catalog</title>
    <link>${sanitizeXml(cleanBase)}</link>
    <description>Official Product Feed for Meta Ads, Instagram Shopping &amp; Dynamic Product Ads</description>
    <lastBuildDate>${now}</lastBuildDate>
`;

  for (const product of products) {
    const id = String(product.sku || product.id).trim();
    const title = sanitizeXml(String(product.name).trim());
    const description = sanitizeXml(
      (product.description || product.shortDescription || product.name || '').trim()
    );
    const slug = product.slug || product.id;
    const link = `${cleanBase}/?product=${encodeURIComponent(slug)}`;

    const validImages = getValidCatalogImageUrls(product, cleanBase);
    const primaryImage = validImages[0];
    const additionalImages = validImages.slice(1, 10);

    // Availability calculation
    const isOutOfStock =
      product.stockStatus === 'out_of_stock' ||
      (typeof product.stock === 'number' && product.stock <= 0);
    const availability = isOutOfStock ? 'out of stock' : 'in stock';

    const sellPriceNum = Number(product.price) || 0;
    const originalPriceNum = Number(product.originalPrice) || 0;
    const hasDiscount = originalPriceNum > sellPriceNum;
    const regularPrice = `${(hasDiscount ? originalPriceNum : sellPriceNum).toFixed(2)} BDT`;
    const salePrice = hasDiscount ? `${sellPriceNum.toFixed(2)} BDT` : null;

    const brand = sanitizeXml(product.brand || 'KenaX BD');
    const category = sanitizeXml(product.category || 'General');
    const sku = sanitizeXml(product.sku || product.id);

    xml += `    <item>
      <g:id>${sanitizeXml(id)}</g:id>
      <g:title>${title}</g:title>
      <g:description>${description}</g:description>
      <g:link>${sanitizeXml(link)}</g:link>
      <g:image_link>${sanitizeXml(primaryImage)}</g:image_link>
`;

    for (const addImg of additionalImages) {
      xml += `      <g:additional_image_link>${sanitizeXml(addImg)}</g:additional_image_link>\n`;
    }

    xml += `      <g:availability>${availability}</g:availability>
      <g:price>${regularPrice}</g:price>
`;

    if (salePrice) {
      xml += `      <g:sale_price>${salePrice}</g:sale_price>\n`;
    }

    xml += `      <g:brand>${brand}</g:brand>
      <g:condition>new</g:condition>
      <g:product_type>${category}</g:product_type>
      <g:mpn>${sku}</g:mpn>
      <g:custom_label_0>${sanitizeXml(product.productType || 'own')}</g:custom_label_0>
      <g:custom_label_1>${sanitizeXml(product.sellerShopName || 'KenaX Official')}</g:custom_label_1>
    </item>
`;
  }

  xml += `  </channel>
</rss>`;

  return xml;
}

/**
 * Generate Meta/Facebook RSS 2.0 Product Catalog XML Feed
 * Compatible with Facebook Commerce Manager, Catalog Manager & Dynamic Product Ads
 */
export async function generateMetaCatalogXml(
  baseUrl: string = 'https://kenaxbd.com',
  isEnvPreview: boolean = false
): Promise<string> {
  const allProducts = await getAllProductsFromSQL(isEnvPreview);
  return buildMetaCatalogXmlFromProducts(allProducts, baseUrl);
}

/**
 * Generate Meta Product Catalog JSON Feed
 */
export async function generateMetaCatalogJson(
  baseUrl: string = 'https://kenaxbd.com',
  isEnvPreview: boolean = false
) {
  const cleanBase = String(baseUrl || 'https://kenaxbd.com').replace(/\/$/, '');
  const products = await getEligibleCatalogProducts(isEnvPreview, cleanBase);
  return {
    title: 'KenaX BD Meta Product Catalog Feed',
    updatedAt: new Date().toISOString(),
    itemCount: products.length,
    currency: 'BDT',
    products: products.map((p) => {
      const isOutOfStock =
        p.stockStatus === 'out_of_stock' || (typeof p.stock === 'number' && p.stock <= 0);
      const validImages = getValidCatalogImageUrls(p, cleanBase);
      const sellPriceNum = Number(p.price) || 0;
      const originalPriceNum = Number(p.originalPrice) || 0;
      const hasDiscount = originalPriceNum > sellPriceNum;
      return {
        id: String(p.sku || p.id).trim(),
        title: p.name,
        description: p.description || p.shortDescription || '',
        link: `${cleanBase}/?product=${encodeURIComponent(p.slug || p.id)}`,
        image_link: validImages[0] || '',
        additional_image_links: validImages.slice(1, 10),
        availability: isOutOfStock ? 'out of stock' : 'in stock',
        price: `${(hasDiscount ? originalPriceNum : sellPriceNum).toFixed(2)} BDT`,
        sale_price: hasDiscount ? `${sellPriceNum.toFixed(2)} BDT` : undefined,
        original_price: hasDiscount ? `${originalPriceNum.toFixed(2)} BDT` : undefined,
        brand: p.brand || 'KenaX BD',
        category: p.category || 'General',
        sku: p.sku || p.id,
        condition: 'new',
        product_type: p.productType || 'own',
        seller: p.sellerShopName || 'KenaX Official',
      };
    }),
  };
}
