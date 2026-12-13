import type { Order, Product, SiteSettings } from '../types/index.ts';

/**
 * Embedded base64 image bundle resolved prior to rendering or printing
 * any KenaX BD order document (Invoice, Receipt, Packing Slip, Shipping Label).
 */
export interface EmbeddedDocumentImages {
  /** Base64 data URI for the store logo, or null if unavailable. */
  logoDataUri?: string | null;
  /**
   * Map keyed by:
   *  - `${orderId}::${itemIndex}` (primary lookup per order line item)
   *  - raw candidate URL (secondary lookup)
   * Values are guaranteed base64 `data:image/...` URIs.
   */
  itemImages: Record<string, string>;
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif|avif|bmp);base64,[a-zA-Z0-9+/=\s]+$/i;
const SAFE_SVG_DATA_IMAGE_RE = /^data:image\/svg\+xml(;charset=[^;,]+)?(;base64)?,/i;
const ALLOWED_RASTER_MIME_RE = /^image\/(png|jpeg|jpg|webp|gif|avif|bmp)$/i;

const resolvedDataUriCache = new Map<string, string | null>();
const inflightDataUriCache = new Map<string, Promise<string | null>>();

export function makeEmbeddedOrderItemKey(orderId: string | undefined | null, itemIndex: number): string {
  return `${String(orderId || 'order')}::${itemIndex}`;
}

export function isValidEmbeddedImageDataUri(value?: string | null): boolean {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return SAFE_DATA_IMAGE_RE.test(trimmed) || SAFE_SVG_DATA_IMAGE_RE.test(trimmed);
}

/**
 * Resolves a relative or protocol-relative image path into an absolute HTTP(S) URL.
 * Preserves `data:image/...`, `blob:`, `media://`, and full `http(s)://` URLs.
 */
export function resolveToAbsoluteImageUrl(rawUrl: string, originOverride?: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('media://') ||
    /^https?:\/\//i.test(trimmed)
  ) {
    return trimmed;
  }
  if (trimmed.startsWith('//')) {
    const proto = typeof window !== 'undefined' && window.location?.protocol ? window.location.protocol : 'https:';
    return `${proto}${trimmed}`;
  }
  const baseOrigin =
    originOverride ||
    (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
      ? window.location.origin
      : '');
  if (!baseOrigin) return trimmed;
  const normalizedBase = baseOrigin.replace(/\/+$/, '');
  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${normalizedBase}${normalizedPath}`;
}

function readCachedLocalProducts(): Product[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw =
      window.localStorage?.getItem('kenax_products') ||
      window.localStorage?.getItem('kenax_products_v2');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizeVariantLabel(val?: string | null): string {
  return String(val || '').trim().toLowerCase();
}

/**
 * Resolves ordered candidate image URLs for an order line item:
 * 1. Variant image if present (`selectedColorImage`, `variantImage`, or matched `product.colors[].imageUrl`)
 * 2. Saved order item image (`productImage`, `image`, `imageUrl`, `customImage`, `thumbnail`)
 * 3. Product main image (`featuredImage`, `image`, `images[]`, fallback color image)
 */
export function resolveOrderItemImageCandidates(item: any, products?: Product[]): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();

  const pushCandidate = (raw?: unknown) => {
    if (typeof raw !== 'string') return;
    const trimmed = raw.trim();
    if (!trimmed) return;
    // Block javascript: or malformed strings
    if (/^javascript:/i.test(trimmed)) return;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      candidates.push(trimmed);
    }
  };

  if (!item || typeof item !== 'object') return candidates;

  // Locate matching product in catalog or localStorage fallback
  const itemPid = String(item.productId || item.id || item.product?.id || '').trim();
  const catalogList =
    Array.isArray(products) && products.length > 0 ? products : readCachedLocalProducts();
  const matchedProduct: any =
    (itemPid && catalogList.find((p) => String(p.id) === itemPid)) ||
    (item.product && typeof item.product === 'object' ? item.product : null);

  // 1. Variant image (highest priority)
  pushCandidate(item.selectedColorImage);
  pushCandidate(item.variantImage);

  const selectedColorName = normalizeVariantLabel(
    item.selectedColor || item.color || item.variantColor || ''
  );
  const variantText = normalizeVariantLabel(item.variant || '');

  if (matchedProduct && Array.isArray(matchedProduct.colors) && matchedProduct.colors.length > 0) {
    if (selectedColorName) {
      const exactColor = matchedProduct.colors.find(
        (c: any) => normalizeVariantLabel(c?.name) === selectedColorName
      );
      if (exactColor?.imageUrl) pushCandidate(exactColor.imageUrl);
    }
    if (variantText) {
      const matchedFromVariant = matchedProduct.colors.find((c: any) => {
        const cn = normalizeVariantLabel(c?.name);
        return cn && (variantText === cn || variantText.includes(cn));
      });
      if (matchedFromVariant?.imageUrl) pushCandidate(matchedFromVariant.imageUrl);
    }
  }

  // 2. Order item saved image fields
  pushCandidate(item.productImage);
  pushCandidate(item.image);
  pushCandidate(item.imageUrl);
  pushCandidate(item.customImage);
  pushCandidate(item.thumbnail);

  // 3. Product main images
  if (matchedProduct) {
    pushCandidate(matchedProduct.featuredImage);
    pushCandidate(matchedProduct.image);
    if (Array.isArray(matchedProduct.images)) {
      for (const img of matchedProduct.images) {
        pushCandidate(img);
      }
    }
    if (Array.isArray(matchedProduct.colors)) {
      for (const c of matchedProduct.colors) {
        pushCandidate(c?.imageUrl);
      }
    }
  }

  return candidates;
}

async function blobToDataUri(blob: Blob): Promise<string | null> {
  if (!blob || blob.size === 0) return null;
  const mime = (blob.type || '').split(';')[0].trim().toLowerCase();
  if (mime && !ALLOWED_RASTER_MIME_RE.test(mime)) {
    return null;
  }

  if (typeof FileReader !== 'undefined') {
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = typeof reader.result === 'string' ? reader.result : null;
        resolve(result && isValidEmbeddedImageDataUri(result) ? result : null);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  }

  // Node/test fallback when FileReader is unavailable
  try {
    const ab = await blob.arrayBuffer();
    const bytes = new Uint8Array(ab);
    if (bytes.byteLength === 0) return null;
    const base64 =
      typeof Buffer !== 'undefined'
        ? Buffer.from(bytes).toString('base64')
        : '';
    if (!base64) return null;
    const finalMime = mime || 'image/jpeg';
    return `data:${finalMime};base64,${base64}`;
  } catch {
    return null;
  }
}

async function resolveMediaRefInBrowser(mediaUrl: string): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    const firebaseMod = await import('../lib/firebase.ts');
    const syncResolved = firebaseMod.getSynchronouslyResolvedMedia?.(mediaUrl);
    if (syncResolved) return syncResolved;
    const asyncResolved = await firebaseMod.resolveOriginalImageMedia?.(mediaUrl);
    return asyncResolved || null;
  } catch {
    return null;
  }
}

async function fetchDirectAsDataUri(
  absUrl: string,
  timeoutMs: number,
  fetcher: typeof fetch
): Promise<string | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const resp = await fetcher(absUrl, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      signal: controller?.signal,
    });
    if (!resp.ok) return null;
    const ct = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (ct && !ALLOWED_RASTER_MIME_RE.test(ct)) {
      return null;
    }
    const blob = await resp.blob();
    return await blobToDataUri(blob);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchViaServerProxyAsDataUri(
  absUrl: string,
  timeoutMs: number,
  fetcher: typeof fetch
): Promise<string | null> {
  if (!/^https?:\/\//i.test(absUrl)) return null;
  // Avoid recursive proxy calls
  if (absUrl.includes('/api/print/image-data')) return null;

  const proxyEndpoint = resolveToAbsoluteImageUrl(
    `/api/print/image-data?url=${encodeURIComponent(absUrl)}`
  );
  if (!proxyEndpoint) return null;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const resp = await fetcher(proxyEndpoint, {
      method: 'GET',
      signal: controller?.signal,
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    if (json && json.ok && typeof json.dataUrl === 'string' && isValidEmbeddedImageDataUri(json.dataUrl)) {
      return json.dataUrl;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Fetches an image URL (or `media://...` ref / relative URL / data URI) and embeds it
 * as a base64 `data:image/...` URI. Returns `null` if it cannot be loaded.
 */
export async function fetchImageAsDataUri(
  rawUrl: string,
  options?: {
    timeoutMs?: number;
    fetcher?: typeof fetch;
    bypassCache?: boolean;
    origin?: string;
  }
): Promise<string | null> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;

  // Already a valid embedded data URI
  if (isValidEmbeddedImageDataUri(trimmed)) {
    return trimmed;
  }

  // Block invalid data: or javascript: schemes
  if (/^(javascript|vbscript):/i.test(trimmed)) return null;
  if (trimmed.startsWith('data:')) return null;

  if (!options?.bypassCache && resolvedDataUriCache.has(trimmed)) {
    return resolvedDataUriCache.get(trimmed) ?? null;
  }

  if (!options?.bypassCache && inflightDataUriCache.has(trimmed)) {
    return inflightDataUriCache.get(trimmed)!;
  }

  const fetcher = options?.fetcher || (typeof fetch !== 'undefined' ? fetch : undefined);
  const timeoutMs = options?.timeoutMs ?? 5500;

  const work = (async (): Promise<string | null> => {
    let target = trimmed;

    // Resolve Firestore media:// references first
    if (target.startsWith('media://')) {
      const resolvedMedia = await resolveMediaRefInBrowser(target);
      if (!resolvedMedia) return null;
      if (isValidEmbeddedImageDataUri(resolvedMedia)) {
        return resolvedMedia;
      }
      target = resolvedMedia;
    }

    if (!fetcher) return null;

    const absUrl = resolveToAbsoluteImageUrl(target, options?.origin);
    if (!absUrl) return null;

    // 1. Try direct fetch first (works immediately for same-origin and CORS-enabled CDNs)
    const direct = await fetchDirectAsDataUri(absUrl, timeoutMs, fetcher);
    if (direct) return direct;

    // 2. Fallback to our same-origin server proxy (bypasses CORS blocks on ImgBB/Firebase/etc.)
    if (typeof window !== 'undefined' && /^https?:\/\//i.test(absUrl)) {
      const proxied = await fetchViaServerProxyAsDataUri(absUrl, timeoutMs, fetcher);
      if (proxied) return proxied;
    }

    return null;
  })();

  if (!options?.bypassCache) {
    inflightDataUriCache.set(trimmed, work);
  }

  try {
    const result = await work;
    if (!options?.bypassCache) {
      resolvedDataUriCache.set(trimmed, result);
    }
    return result;
  } finally {
    if (!options?.bypassCache) {
      inflightDataUriCache.delete(trimmed);
    }
  }
}

/**
 * Resolves and embeds the store logo and every order item's product image (variant first,
 * then saved order image, then product main image) into base64 data URIs.
 * Waits for every image to settle (load or cleanly fail) before returning.
 */
export async function embedDocumentImagesForOrders(
  orders: Order[],
  products?: Product[],
  settings?: Partial<SiteSettings> | null,
  options?: {
    timeoutMs?: number;
    fetcher?: typeof fetch;
    bypassCache?: boolean;
    origin?: string;
  }
): Promise<EmbeddedDocumentImages> {
  const itemImages: Record<string, string> = {};

  // Resolve store logo (customLogo is the primary SiteSettings field in KenaX BD)
  const rawLogoCandidates: string[] = [];
  if (settings?.customLogo && typeof settings.customLogo === 'string') {
    rawLogoCandidates.push(settings.customLogo.trim());
  }
  if ((settings as any)?.logo && typeof (settings as any).logo === 'string') {
    rawLogoCandidates.push((settings as any).logo.trim());
  }
  if ((settings as any)?.logoUrl && typeof (settings as any).logoUrl === 'string') {
    rawLogoCandidates.push((settings as any).logoUrl.trim());
  }
  if (typeof window !== 'undefined') {
    try {
      const lsLogo = window.localStorage?.getItem('kenax_site_logo');
      if (lsLogo && lsLogo.trim()) rawLogoCandidates.push(lsLogo.trim());
    } catch {
      /* ignore */
    }
  }

  const resolveFirstLoadable = async (candidates: string[]): Promise<{ dataUri: string; source: string } | null> => {
    for (const candidate of candidates) {
      const dataUri = await fetchImageAsDataUri(candidate, options);
      if (dataUri) return { dataUri, source: candidate };
    }
    return null;
  };

  const logoPromise = resolveFirstLoadable(Array.from(new Set(rawLogoCandidates.filter(Boolean))));

  const itemPromises: Promise<void>[] = [];
  for (const order of orders || []) {
    const items = Array.isArray(order?.items) ? order.items : [];
    items.forEach((item, idx) => {
      const key = makeEmbeddedOrderItemKey(order.id, idx);
      const candidates = resolveOrderItemImageCandidates(item, products);
      if (candidates.length === 0) return;

      itemPromises.push(
        resolveFirstLoadable(candidates).then((hit) => {
          if (hit) {
            itemImages[key] = hit.dataUri;
            itemImages[hit.source] = hit.dataUri;
          }
        })
      );
    });
  }

  const [logoHit] = await Promise.all([logoPromise, Promise.all(itemPromises)]);

  return {
    logoDataUri: logoHit?.dataUri ?? null,
    itemImages,
  };
}

export function clearEmbeddedImageCache(): void {
  resolvedDataUriCache.clear();
  inflightDataUriCache.clear();
}
