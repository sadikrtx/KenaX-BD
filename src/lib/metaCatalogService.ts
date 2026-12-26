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
 * Resolve all valid public Meta-compatible image URLs for a product.
 */
export function getValidCatalogImageUrls(product: Product, baseUrl: string): string[] {
  const rawImages = getProductRawImages(product);
  const resolved: string[] = [];
  for (let i = 0; i < rawImages.length; i++) {
    const url = resolvePublicCatalogImageUrl(rawImages[i], product.id, i, baseUrl);
    if (url && !resolved.includes(url)) {
      resolved.push(url);
    }
    if (resolved.length >= 10) break;
  }
  return resolved;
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
    const id = product.id;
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
        id: p.id,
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
