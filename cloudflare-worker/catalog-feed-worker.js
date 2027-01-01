/**
 * KenaX BD — Cloudflare Worker `kenax-bd` Meta Catalog Feed Route
 *
 * Serves real RSS 2.0 XML straight from Firestore REST API so static SPA hosting
 * never intercepts `/catalog.xml` with an HTML 404.
 *
 * Routes handled:
 *   GET /catalog.xml                    -> Meta Commerce Manager RSS 2.0 XML feed
 *   GET /api/meta/catalog.xml           -> Alias for compatibility
 *   GET /catalog.json                   -> Matching JSON feed
 *   GET /api/google/merchant.xml        -> Google Merchant Center RSS 2.0 XML feed (TEST)
 *   GET /api/google/merchant.json       -> Google Merchant JSON ({platform:'google_merchant',products})
 *   GET /production/api/google/merchant.* -> Same feed from production Firestore (read-only)
 *   GET /api/tiktok/catalog.xml|json    -> TikTok catalog feed (same product data)
 *   GET /catalog-image/:productId/:idx  -> Serves base64 raster photos as real HTTP image bytes
 *
 * Environment variables (optional — defaults point to KenaX BD Firestore):
 *   FIREBASE_PROJECT_ID   (default: "gen-lang-client-0077501500")
 *   FIRESTORE_DATABASE_ID (default: "(default)")
 *   STOREFRONT_BASE_URL   (default: "https://kenaxbd.web.app")
 *
 * How to add into your existing `kenax-bd` Worker:
 *   import { handleCatalogFeedRequest } from './catalog-feed-worker.js';
 *   // Inside your Worker's fetch(request, env, ctx):
 *   const catalogResp = await handleCatalogFeedRequest(request, env);
 *   if (catalogResp) return catalogResp;
 */

import { buildCorsHeaders, handleAdminApiRequest } from './admin-api-routes.js';
import { handleIntegrationApiRequest } from './integration-api-routes.js';

const DEFAULT_PROJECT_ID = 'gen-lang-client-0077501500';
const DEFAULT_DATABASE_ID = '(default)';
const DEFAULT_STOREFRONT_URL = 'https://kenaxbd.web.app';
const VALID_RASTER_DATA_URI_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function sanitizeXml(text) {
  if (text === undefined || text === null) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

function decodeFirestoreValue(value) {
  if (!value || typeof value !== 'object') return undefined;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('booleanValue' in value) return Boolean(value.booleanValue);
  if ('nullValue' in value) return null;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) {
    const vals = value.arrayValue && Array.isArray(value.arrayValue.values) ? value.arrayValue.values : [];
    return vals.map(decodeFirestoreValue);
  }
  if ('mapValue' in value) {
    const out = {};
    const fields = (value.mapValue && value.mapValue.fields) || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDocument(doc) {
  const docName = String((doc && doc.name) || '');
  const idFromPath = docName.split('/').pop() || '';
  const fields = (doc && doc.fields) || {};
  const obj = {};
  for (const [k, v] of Object.entries(fields)) {
    obj[k] = decodeFirestoreValue(v);
  }
  if (!obj.id && idFromPath) {
    obj.id = idFromPath;
  }
  return obj;
}

async function fetchAllFirestoreProducts(env, fetchImpl = fetch, projectIdOverride = '') {
  const projectId = projectIdOverride || (env && env.FIREBASE_PROJECT_ID) || DEFAULT_PROJECT_ID;
  const databaseId = (env && env.FIRESTORE_DATABASE_ID) || DEFAULT_DATABASE_ID;
  const baseEndpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/products`;

  const products = [];
  let pageToken = '';
  let pages = 0;

  while (pages < 20) {
    pages += 1;
    const url = pageToken
      ? `${baseEndpoint}?pageSize=100&pageToken=${encodeURIComponent(pageToken)}`
      : `${baseEndpoint}?pageSize=100`;

    const res = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Firestore REST API error: HTTP ${res.status}`);
    }
    const json = await res.json();
    const docs = Array.isArray(json.documents) ? json.documents : [];
    for (const doc of docs) {
      products.push(decodeFirestoreDocument(doc));
    }
    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
  }

  return products;
}

function getProductRawImages(product) {
  if (Array.isArray(product.images) && product.images.length > 0) {
    return product.images.map((img) => String(img ?? '').trim());
  }
  const single = product.image || product.imageUrl || product.featuredImage;
  if (single && String(typeof single==='object' ? (single.url||single.src||single.imageUrl||'') : single).trim()) {
    return [String(typeof single==='object' ? (single.url||single.src||single.imageUrl||'') : single).trim()];
  }
  return [];
}

function resolvePublicImageUrl(rawImg, productId, index, workerOrigin, storefrontUrl) {
  const clean = String(rawImg ?? '').trim();
  if (!clean) return '';
  if (clean.startsWith('https://') || clean.startsWith('http://')) return clean;
  if (clean.startsWith('/')) return `${storefrontUrl.replace(/\/$/, '')}${clean}`;
  if (/^data:image\/svg\+xml/i.test(clean)) return '';
  if (VALID_RASTER_DATA_URI_RE.test(clean)) {
    return `${workerOrigin.replace(/\/$/, '')}/catalog-image/${encodeURIComponent(productId)}/${index}`;
  }
  return '';
}

function collectPublicHttpFallbackImages(product) {
  const candidates = [];
  if (product && product.image) candidates.push(product.image);
  if (product && Array.isArray(product.images)) {
    for (const img of product.images) candidates.push(img);
  }
  if (product && product.colorImages && typeof product.colorImages === 'object') {
    for (const val of Object.values(product.colorImages)) {
      if (Array.isArray(val)) {
        for (const item of val) candidates.push(item);
      } else {
        candidates.push(val);
      }
    }
  }
  if (product && Array.isArray(product.colors)) {
    for (const c of product.colors) {
      if (!c || typeof c !== 'object') continue;
      if (c.image) candidates.push(c.image);
      if (c.imageUrl) candidates.push(c.imageUrl);
      if (Array.isArray(c.images)) {
        for (const img of c.images) candidates.push(img);
      }
    }
  }
  if (product && Array.isArray(product.variants)) {
    for (const v of product.variants) {
      if (!v || typeof v !== 'object') continue;
      if (v.image) candidates.push(v.image);
      if (v.imageUrl) candidates.push(v.imageUrl);
      if (Array.isArray(v.images)) {
        for (const img of v.images) candidates.push(img);
      }
    }
  }

  const out = [];
  for (const raw of candidates) {
    const clean = String(raw ?? '').trim();
    if (!clean) continue;
    if ((clean.startsWith('https://') || clean.startsWith('http://')) && !out.includes(clean)) {
      out.push(clean);
    }
    if (out.length >= 10) break;
  }
  return out;
}

function getValidCatalogImages(product, workerOrigin, storefrontUrl) {
  const raw = getProductRawImages(product);
  const out = [];
  // Prefer first public http(s):// image from gallery / main / colour / variant fields
  for (const httpUrl of collectPublicHttpFallbackImages(product)) {
    if (!out.includes(httpUrl)) out.push(httpUrl);
    if (out.length >= 10) return out;
  }
  // Then include resolved root-relative or raster /catalog-image URLs (never base64)
  for (let i = 0; i < raw.length; i++) {
    const resolved = resolvePublicImageUrl(raw[i], product.id, i, workerOrigin, storefrontUrl);
    if (resolved && !out.includes(resolved)) out.push(resolved);
    if (out.length >= 10) break;
  }
  return out;
}

function decodeDataUriToBytes(rawImg) {
  const clean = String(rawImg ?? '').trim();
  const match = clean.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const contentType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const base64 = match[2].replace(/\s+/g, '');
  if (!base64) return null;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, contentType };
}

export function buildEligibleCatalogItems(rawProducts, workerOrigin, storefrontUrl = DEFAULT_STOREFRONT_URL) {
  const cleanStorefront = String(storefrontUrl || DEFAULT_STOREFRONT_URL).replace(/\/$/, '');
  const items = [];

  for (const p of Array.isArray(rawProducts) ? rawProducts : []) {
    if (!p || !p.id || !p.name || !String(p.name).trim()) continue;
    if (p.isDeleted === true || p.isHidden === true || p.isPublished === false) continue;
    const statusLower = String(p.status || '').trim().toLowerCase();
    if (statusLower === 'draft' || statusLower === 'archived' || statusLower === 'deleted') continue;

    const sellPriceNum = Number(p.price) || 0;
    if (sellPriceNum <= 0) continue;

    const validImages = getValidCatalogImages(p, workerOrigin, cleanStorefront);
    if (validImages.length === 0) continue;

    const origPriceNum = Number(p.originalPrice) || 0;
    const hasDiscount = origPriceNum > sellPriceNum;
    const regularPrice = `${(hasDiscount ? origPriceNum : sellPriceNum).toFixed(2)} BDT`;
    const salePrice = hasDiscount ? `${sellPriceNum.toFixed(2)} BDT` : null;

    const isOutOfStock =
      p.stockStatus === 'out_of_stock' || (typeof p.stock === 'number' && p.stock <= 0);

    items.push({
      id: String(p.sku || p.id).trim(),
      title: String(p.name).trim(),
      description: String(p.description || p.shortDescription || p.name).trim(),
      link: `${cleanStorefront}/?product=${encodeURIComponent(p.slug || p.id)}`,
      image_link: validImages[0],
      additional_image_links: validImages.slice(1, 10),
      availability: isOutOfStock ? 'out of stock' : 'in stock',
      price: regularPrice,
      sale_price: salePrice,
      brand: String(p.brand || 'KenaX BD').trim(),
      category: String(p.category || 'General').trim(),
      sku: String(p.sku || p.id).trim(),
      condition: 'new',
      product_type: String(p.productType || 'own').trim(),
      seller: String(p.sellerShopName || 'KenaX Official').trim(),
    });
  }

  return items;
}

export function buildCatalogXmlFromItems(items, storefrontUrl = DEFAULT_STOREFRONT_URL, opts = {}) {
  const now = new Date().toUTCString();
  const cleanStorefront = String(storefrontUrl || DEFAULT_STOREFRONT_URL).replace(/\/$/, '');
  const channelTitle = opts.title || 'KenaX BD Product Catalog';
  const channelDescription =
    opts.description || 'Official Product Feed for Meta Ads, Instagram Shopping & Dynamic Product Ads';
  // Google Merchant expects in_stock/out_of_stock; Meta/TikTok expect "in stock".
  const availabilityOf = (item) =>
    opts.googleAvailability ? String(item.availability || '').replace(/\s+/g, '_') : item.availability;

  let xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">
  <channel>
    <title>${sanitizeXml(channelTitle)}</title>
    <link>${sanitizeXml(cleanStorefront)}</link>
    <description>${sanitizeXml(channelDescription)}</description>
    <lastBuildDate>${now}</lastBuildDate>
`;

  for (const item of items) {
    xml += `    <item>
      <g:id>${sanitizeXml(item.id)}</g:id>
      <g:title>${sanitizeXml(item.title)}</g:title>
      <g:description>${sanitizeXml(item.description)}</g:description>
      <g:link>${sanitizeXml(item.link)}</g:link>
      <g:image_link>${sanitizeXml(item.image_link)}</g:image_link>
`;
    for (const extra of item.additional_image_links || []) {
      xml += `      <g:additional_image_link>${sanitizeXml(extra)}</g:additional_image_link>\n`;
    }
    xml += `      <g:availability>${availabilityOf(item)}</g:availability>
      <g:price>${item.price}</g:price>
`;
    if (item.sale_price) {
      xml += `      <g:sale_price>${item.sale_price}</g:sale_price>\n`;
    }
    xml += `      <g:brand>${sanitizeXml(item.brand)}</g:brand>
      <g:condition>${item.condition}</g:condition>
      <g:product_type>${sanitizeXml(item.category)}</g:product_type>
      <g:mpn>${sanitizeXml(item.sku)}</g:mpn>
      <g:custom_label_0>${sanitizeXml(item.product_type)}</g:custom_label_0>
      <g:custom_label_1>${sanitizeXml(item.seller)}</g:custom_label_1>
    </item>
`;
  }

  xml += `  </channel>
</rss>`;

  return xml;
}

/**
 * Route handler that can be mounted inside an existing Cloudflare Worker (`kenax-bd`)
 * OR used standalone via the default export below.
 * Returns `null` for non-catalog paths so existing Worker routes continue unchanged.
 */
export async function handleCatalogFeedRequest(request, env = {}, fetchImpl = fetch) {
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (
    request.method === 'OPTIONS' &&
    (pathname.startsWith('/catalog') ||
      pathname === '/api/meta/catalog.xml' ||
      /^\/(production\/|test\/)?api\/(google\/merchant|tiktok\/catalog)\.(xml|json)$/.test(pathname))
  ) {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return null;
  }

  const storefrontUrl = (env && env.STOREFRONT_BASE_URL) || DEFAULT_STOREFRONT_URL;
  const workerOrigin = url.origin;

  // Binary image route for Firestore base64 product photos
  const imgMatch = pathname.match(/^\/catalog-image\/([^/]+)\/(\d+)$/);
  if (imgMatch) {
    const productId = decodeURIComponent(imgMatch[1]);
    const idx = Number.parseInt(imgMatch[2], 10);
    if (!Number.isInteger(idx) || idx < 0 || idx > 50) {
      return new Response('Not found', { status: 404, headers: CORS_HEADERS });
    }
    const envParam = url.searchParams.get('env');
    const projectId = envParam === 'test' ? 'gen-lang-client-0077501500' : envParam === 'production' ? 'kenaxbd' : ((env && env.FIREBASE_PROJECT_ID) || DEFAULT_PROJECT_ID);
    const databaseId = (env && env.FIRESTORE_DATABASE_ID) || DEFAULT_DATABASE_ID;
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents/products/${encodeURIComponent(productId)}`;

    try {
      const docRes = await fetchImpl(docUrl, { headers: { Accept: 'application/json' } });
      if (!docRes.ok) {
        return new Response('Not found', { status: 404, headers: CORS_HEADERS });
      }
      const doc = decodeFirestoreDocument(await docRes.json());
      if (doc.isDeleted === true) {
        return new Response('Not found', { status: 404, headers: CORS_HEADERS });
      }
      const rawImgs = getProductRawImages(doc);
      // v32: images[0] is often the KenaX logo placeholder data URI while
      // the real photos are media://productImageMedia/<id> refs (chunked
      // Firestore docs) or root-relative paths. Resolve in order starting
      // at idx, skipping the known placeholder, so cards show real photos.
      const PLACEHOLDER_LEN = 13075;
      const order = rawImgs.map((_, i) => i).sort((a, b) => (a === idx ? -1 : b === idx ? 1 : a - b));
      let decoded = null;
      for (const i of order) {
        const raw = String(rawImgs[i] || '').trim();
        if (!raw) continue;
        if (raw.startsWith('data:')) {
          if (raw.length === PLACEHOLDER_LEN) continue;
          decoded = decodeDataUriToBytes(raw);
          if (decoded) break;
          continue;
        }
        if (raw.startsWith('media://')) {
          const mediaId = raw.replace('media://productImageMedia/', '').replace('media://', '');
          for (const proj of [projectId, projectId === 'kenaxbd' ? 'gen-lang-client-0077501500' : 'kenaxbd']) {
            try {
              const mRes = await fetchImpl(`https://firestore.googleapis.com/v1/projects/${encodeURIComponent(proj)}/databases/${encodeURIComponent(databaseId)}/documents/productImageMedia/${encodeURIComponent(mediaId)}`, { headers: { Accept: 'application/json' } });
              if (!mRes.ok) continue;
              const mDoc = decodeFirestoreDocument(await mRes.json());
              let full = '';
              if (!mDoc.isChunked) full = String(mDoc.data || '');
              else {
                const parts = [];
                for (let c = 0; c < Number(mDoc.totalChunks || 0); c++) {
                  const cRes = await fetchImpl(`https://firestore.googleapis.com/v1/projects/${encodeURIComponent(proj)}/databases/${encodeURIComponent(databaseId)}/documents/productImageMedia/${encodeURIComponent(mediaId)}/chunks/chunk_${c}`, { headers: { Accept: 'application/json' } });
                  if (cRes.ok) parts.push(String(decodeFirestoreDocument(await cRes.json()).data || ''));
                }
                full = parts.join('');
              }
              if (full && full.length !== PLACEHOLDER_LEN) { decoded = decodeDataUriToBytes(full); if (decoded) break; }
            } catch {}
          }
          if (decoded) break;
          continue;
        }
        if (raw.startsWith('/')) {
          try {
            const r = await fetchImpl(storefrontUrl.replace(/\/$/, '') + raw);
            if (r.ok && String(r.headers.get('content-type') || '').startsWith('image/')) {
              decoded = { bytes: new Uint8Array(await r.arrayBuffer()), contentType: String(r.headers.get('content-type')).split(';')[0] };
              break;
            }
          } catch {}
        }
      }
      if (!decoded) {
        return new Response('Not found', { status: 404, headers: CORS_HEADERS });
      }
      return new Response(request.method === 'HEAD' ? null : decoded.bytes, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': decoded.contentType,
          'Cache-Control': 'public, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch {
      return new Response('Image unavailable', { status: 500, headers: CORS_HEADERS });
    }
  }

  // XML Feed route
  if (pathname === '/catalog.xml' || pathname === '/api/meta/catalog.xml') {
    try {
      const rawProducts = await fetchAllFirestoreProducts(env, fetchImpl);
      const items = buildEligibleCatalogItems(rawProducts, workerOrigin, storefrontUrl);
      const xml = buildCatalogXmlFromItems(items, storefrontUrl);
      return new Response(request.method === 'HEAD' ? null : xml, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=60, must-revalidate',
          'X-Catalog-Item-Count': String(items.length),
        },
      });
    } catch (err) {
      const msg = sanitizeXml((err && err.message) || 'Failed to build catalog feed');
      return new Response(
        `<?xml version="1.0" encoding="UTF-8"?><error>${msg}</error>`,
        {
          status: 502,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': 'application/xml; charset=utf-8',
          },
        }
      );
    }
  }

  // JSON Feed route (optional convenience endpoint)
  if (pathname === '/catalog.json') {
    try {
      const rawProducts = await fetchAllFirestoreProducts(env, fetchImpl);
      const items = buildEligibleCatalogItems(rawProducts, workerOrigin, storefrontUrl);
      return new Response(
        request.method === 'HEAD'
          ? null
          : JSON.stringify({
              title: 'KenaX BD Meta Product Catalog Feed',
              updatedAt: new Date().toISOString(),
              itemCount: items.length,
              currency: 'BDT',
              products: items,
            }),
        {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=60, must-revalidate',
            'X-Catalog-Item-Count': String(items.length),
          },
        }
      );
    } catch (err) {
      return new Response(
        JSON.stringify({ ok: false, error: (err && err.message) || 'Failed to build catalog feed' }),
        {
          status: 502,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
        }
      );
    }
  }

  // Google Merchant Center feed routes.
  // Root + /test/... read the TEST Firestore project; /production/... reads the
  // production project read-only so the same Worker can serve both feeds later.
  const merchantMatch = pathname.match(/^\/(production\/|test\/)?api\/(google\/merchant|tiktok\/catalog)\.(xml|json)$/);
  if (merchantMatch) {
    const isTikTokFeed = merchantMatch[2] === 'tiktok/catalog';
    const feedPlatform = isTikTokFeed ? 'tiktok_catalog' : 'google_merchant';
    const feedTitle = isTikTokFeed ? 'KenaX BD TikTok Catalog Feed' : 'KenaX BD Google Merchant Feed';
    const isProductionFeed = merchantMatch[1] === 'production/';
    const feedProjectId = isProductionFeed ? 'kenaxbd' : (env && env.FIREBASE_PROJECT_ID) || DEFAULT_PROJECT_ID;
    const feedStorefrontUrl = isProductionFeed
      ? 'https://kenaxbd.web.app'
      : 'https://gen-lang-client-0077501500.web.app';
    try {
      const rawProducts = await fetchAllFirestoreProducts(env, fetchImpl, feedProjectId);
      const items = buildEligibleCatalogItems(rawProducts, workerOrigin, feedStorefrontUrl);
      if (merchantMatch[3] === 'json') {
        return new Response(
          request.method === 'HEAD'
            ? null
            : JSON.stringify({
                ok: true,
                platform: feedPlatform,
                env: isProductionFeed ? 'production' : 'test',
                title: feedTitle,
                updatedAt: new Date().toISOString(),
                itemCount: items.length,
                currency: 'BDT',
                products: items.map((item) => ({
                  ...item,
                  // Google Merchant expects in_stock/out_of_stock; TikTok
                  // rejects the underscore form and expects "in stock".
                  availability: isTikTokFeed
                    ? item.availability
                    : String(item.availability || '').replace(/\s+/g, '_'),
                })),
              }),
          {
            status: 200,
            headers: {
              ...CORS_HEADERS,
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=60, must-revalidate',
              'X-Catalog-Item-Count': String(items.length),
            },
          }
        );
      }
      const xml = buildCatalogXmlFromItems(items, feedStorefrontUrl, {
        title: feedTitle,
        description: isTikTokFeed
          ? 'Official Product Feed for TikTok Catalog & TikTok Ads'
          : 'Official Product Feed for Google Merchant Center & Google Ads',
        // TikTok catalog rejects in_stock; it requires "in stock".
        googleAvailability: !isTikTokFeed,
      });
      return new Response(request.method === 'HEAD' ? null : xml, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=60, must-revalidate',
          'X-Catalog-Item-Count': String(items.length),
        },
      });
    } catch (err) {
      const message = (err && err.message) || 'Failed to build product feed';
      if (merchantMatch[3] === 'json') {
        return new Response(JSON.stringify({ ok: false, platform: feedPlatform, error: message }), {
          status: 502,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
      return new Response(`<?xml version="1.0" encoding="UTF-8"?><error>${sanitizeXml(message)}</error>`, {
        status: 502,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/xml; charset=utf-8' },
      });
    }
  }

  return null;
}

export default {
  async fetch(request, env, ctx) {
    try {
      if (request.method === 'OPTIONS') {
        const url = new URL(request.url);
        if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/production/api/') || url.pathname.startsWith('/test/api/')) {
          return new Response(null, { status: 204, headers: buildCorsHeaders(request, env) });
        }
      }
      const integrationRes = await handleIntegrationApiRequest(request, env, fetch);
      if (integrationRes) return integrationRes;
      const apiRes = await handleAdminApiRequest(request, env, fetch, ctx);
      if (apiRes) return apiRes;
      const res = await handleCatalogFeedRequest(request, env);
      if (res) return res;
      const url = new URL(request.url);
      const isApiPath =
        url.pathname.startsWith('/api/') ||
        url.pathname.startsWith('/production/api/') ||
        url.pathname.startsWith('/test/api/');
      return new Response(JSON.stringify({ ok: false, error: 'not found' }), {
        status: 404,
        headers: {
          ...(isApiPath ? buildCorsHeaders(request, env) : CORS_HEADERS),
          'Content-Type': 'application/json; charset=utf-8',
        },
      });
    } catch (err) {
      return new Response(
        JSON.stringify({ ok: false, error: 'internal_worker_error', message: (err && err.message) || 'Worker error' }),
        {
          status: 500,
          headers: {
            ...buildCorsHeaders(request, env),
            'Content-Type': 'application/json; charset=utf-8',
          },
        }
      );
    }
  },
};
