import type { ChatProductCardSnapshot } from '../types';
import { toBanglaDigits } from '../utils/formatters';

export type { ChatProductCardSnapshot };

/**
 * Format a numeric BDT amount into Bangla numerals with ৳ prefix (e.g. 1250 -> "৳১,২৫০").
 */
export function formatBanglaTaka(amount: number): string {
  const num = Number(amount);
  if (!Number.isFinite(num) || num < 0) return '৳০';
  return `৳${toBanglaDigits(Math.round(num).toLocaleString('en-US'))}`;
}

/**
 * Returns true ONLY when a product is manually marked out of stock.
 * Never infers out-of-stock from numeric inventory counts.
 */
export function isProductManuallyOutOfStock(prod: any): boolean {
  if (!prod || typeof prod !== 'object') return false;
  if (prod.manualOutOfStock === true) return true;
  if (prod.outOfStock === true) return true;
  if (prod.inStock === false) return true;
  if (typeof prod.stockStatus === 'string' && prod.stockStatus.trim().toLowerCase() === 'out_of_stock') {
    return true;
  }
  return false;
}

/**
 * Normalize a product image URL so relative paths and nested image objects load reliably.
 * Keeps valid http(s) and data:image/ URLs; resolves leading-slash paths against window.location.origin.
 */
export function normalizeProductImageUrl(raw: any): string {
  if (!raw) return '';
  if (typeof raw === 'object') {
    const nested = raw.url || raw.src || raw.secure_url || raw.imageUrl || raw.image || '';
    return normalizeProductImageUrl(nested);
  }
  const s = String(raw).trim();
  if (!s || s === 'null' || s === 'undefined') return '';
  if (/^https?:\/\//i.test(s) || /^data:image\//i.test(s)) return s;
  if (s.startsWith('//')) return `https:${s}`;
  if (s.startsWith('/')) {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}${s}`;
    }
    return s;
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(s)) return `https://${s}`;
  return '';
}

/**
 * Convert a live Product (or partial snapshot) into a lightweight, JSON-safe snapshot
 * suitable for storing on ChatBotMessage and rendering identically in storefront & admin inbox.
 * Deliberately strips numeric stock counts and verbose descriptions.
 */
export function toProductCardSnapshot(prod: any): ChatProductCardSnapshot | null {
  if (!prod || typeof prod !== 'object') return null;
  const id = String(prod.id || prod.productId || prod.slug || '').trim();
  const name = String(prod.name || prod.title || prod.banglaName || '').trim();
  if (!id && !name) return null;

  const rawPrice = Number(prod.price ?? prod.discountPrice ?? 0);
  const price = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : 0;
  const rawOriginal = Number(prod.originalPrice ?? prod.compareAtPrice ?? prod.comparePrice ?? prod.regularPrice ?? 0);
  const originalPrice =
    Number.isFinite(rawOriginal) && rawOriginal > price ? Math.round(rawOriginal) : undefined;

  const rawImg =
    normalizeProductImageUrl(prod.featuredImage) ||
    normalizeProductImageUrl(prod.featured_image) ||
    normalizeProductImageUrl(prod.image) ||
    normalizeProductImageUrl(prod.imageUrl) ||
    normalizeProductImageUrl(prod.thumbnail) ||
    normalizeProductImageUrl(prod.img) ||
    normalizeProductImageUrl(prod.photo) ||
    (Array.isArray(prod.images)
      ? prod.images.map((item: any) => normalizeProductImageUrl(item)).find(Boolean) || ''
      : '');

  const slug = typeof prod.slug === 'string' && prod.slug.trim() ? prod.slug.trim() : undefined;
  const inStock = !isProductManuallyOutOfStock(prod);

  return {
    id: id || name,
    name: name || id,
    price,
    ...(originalPrice ? { originalPrice } : {}),
    ...(rawImg ? { image: rawImg } : {}),
    ...(slug ? { slug } : {}),
    inStock,
  };
}

/**
 * Safely convert an array of raw products or stored snapshots into deduped card snapshots.
 */
export function toProductCardSnapshots(items: any[] | undefined | null, limit = 6): ChatProductCardSnapshot[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const out: ChatProductCardSnapshot[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const snap = toProductCardSnapshot(item);
    if (!snap) continue;
    const key = snap.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(snap);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Enrich card snapshots with live catalog photo/price/slug when a stored snapshot has an empty or relative image.
 */
export function enrichProductCardSnapshots(
  cards: ChatProductCardSnapshot[],
  products: any[] = []
): ChatProductCardSnapshot[] {
  if (!Array.isArray(cards) || cards.length === 0) return [];
  if (!Array.isArray(products) || products.length === 0) {
    return cards.map((c) => {
      const normalized = normalizeProductImageUrl(c.image);
      return normalized && normalized !== c.image ? { ...c, image: normalized } : c;
    });
  }
  return cards.map((card) => {
    const cId = String(card.id || '').toLowerCase();
    const cSlug = String(card.slug || '').toLowerCase();
    const cName = String(card.name || '').trim().toLowerCase();
    const live = products.find((p) => {
      if (!p) return false;
      if (cId && String(p.id || '').toLowerCase() === cId) return true;
      if (cSlug && String(p.slug || '').toLowerCase() === cSlug) return true;
      if (cName && String(p.name || p.banglaName || '').trim().toLowerCase() === cName) return true;
      return false;
    });
    const normCardImg = normalizeProductImageUrl(card.image);
    if (!live) {
      return normCardImg && normCardImg !== card.image ? { ...card, image: normCardImg } : card;
    }
    const liveSnap = toProductCardSnapshot(live);
    return {
      ...card,
      image: normCardImg || liveSnap?.image || undefined,
      slug: card.slug || liveSnap?.slug || undefined,
      price: card.price > 0 ? card.price : liveSnap?.price || 0,
      originalPrice: card.originalPrice || liveSnap?.originalPrice || undefined,
      inStock: typeof card.inStock === 'boolean' ? card.inStock : liveSnap?.inStock ?? true,
    };
  });
}

/**
 * Safe reader for a ChatBotMessage (old messages without card fields return []).
 */
export function normalizeMessageProductCards(msg: any): ChatProductCardSnapshot[] {
  if (!msg || typeof msg !== 'object') return [];
  const rawList =
    Array.isArray(msg.suggestedProducts) && msg.suggestedProducts.length > 0
      ? msg.suggestedProducts
      : Array.isArray(msg.productCards) && msg.productCards.length > 0
        ? msg.productCards
        : [];
  return toProductCardSnapshots(rawList, 8);
}

/**
 * Build storefront product detail path for links (used in admin read-only view).
 */
export function buildProductCardHref(card: ChatProductCardSnapshot): string {
  const seg = encodeURIComponent(card.slug || card.id);
  return `/product/${seg}`;
}

function normalizeSearchText(input: string): string {
  return String(input || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const GENERIC_QUERY_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'have', 'want', 'need', 'price',
  'buy', 'order', 'show', 'list', 'item', 'product', 'products', 'in', 'of', 'to', 'is',
  'a', 'an', 'me', 'my', 'please', 'tell', 'about', 'what', 'how', 'much', 'stock',
  'দাম', 'কত', 'আছে', 'নাকি', 'চাই', 'অর্ডার', 'করতে', 'পণ্য', 'প্রোডাক্ট', 'দেখান', 'দেখাও',
  'বিস্তারিত', 'জানতে', 'সম্পর্কে', 'এবং', 'কিনব', 'নিতে', 'নিব', 'হবে', 'কী', 'কি', 'এর',
  'এটা', 'এই', 'ওটা', 'বলেন', 'বলুন', 'স্যার', 'ভাই', 'আপু', 'স্টক', 'কালার', 'সাইজ',
  'smart', 'best', 'new', 'original', 'premium', 'pro', 'plus', 'mini', 'max', 'edition',
  'black', 'white', 'blue', 'red', 'green', 'pink', 'gold', 'silver', 'grey', 'gray',
  'কালো', 'সাদা', 'নীল', 'লাল', 'সবুজ', 'গোলাপি',
]);

function matchesProductNameInText(normalizedText: string, prod: any): number {
  if (!normalizedText) return 0;
  const candidates = [prod.name, prod.banglaName, prod.title]
    .map((v) => normalizeSearchText(String(v || '')))
    .filter((v) => v.length >= 3);

  let bestScore = 0;
  for (const cand of candidates) {
    // Full exact substring match (strongest signal)
    if (normalizedText.includes(cand)) {
      bestScore = Math.max(bestScore, 100 + Math.min(cand.length, 40));
      continue;
    }
    // Check significant token overlap for slightly shortened names (e.g., "T800 Ultra" vs "T800 Ultra Smart Watch")
    const tokens = cand.split(' ').filter((t) => t.length >= 2 && !GENERIC_QUERY_STOPWORDS.has(t));
    if (tokens.length === 0) continue;

    // Require either a distinctive alphanumeric model token (e.g., t800, s9, pro2, xm5) or >=2 significant tokens
    const matchedTokens = tokens.filter((t) => {
      if (t.length <= 2) return false;
      return normalizedText.split(' ').some((wt) => wt === t || (t.length >= 4 && wt.includes(t)));
    });
    if (matchedTokens.length === 0) continue;

    const hasModelCode = matchedTokens.some((t) => /[a-z]/i.test(t) && /\d/.test(t) && t.length >= 2);
    const ratio = matchedTokens.length / tokens.length;
    if ((matchedTokens.length >= 2 && ratio >= 0.6) || (hasModelCode && matchedTokens.length >= 1)) {
      const score = 40 + matchedTokens.length * 12 + (hasModelCode ? 15 : 0);
      bestScore = Math.max(bestScore, score);
    }
  }
  return bestScore;
}

/**
 * Extract matching real products from the live catalog whenever an AI reply
 * (especially from XADIK / Worker) discusses specific product(s).
 *
 * Priority:
 *  1. explicitProducts returned by backend/Worker (e.g. wData.suggestedProducts)
 *  2. resolvedSessionProduct returned by Worker
 *  3. /product/<slug|id> URLs present in replyText
 *  4. Product name / model matches in replyText
 *  5. Product name / model matches in userText (only if reply actually mentions product details/price/order)
 */
export function extractProductCardsFromReply(params: {
  replyText?: string;
  userText?: string;
  products: any[];
  explicitProducts?: any[];
  resolvedSessionProduct?: any;
  limit?: number;
}): any[] {
  const {
    replyText = '',
    userText = '',
    products = [],
    explicitProducts = [],
    resolvedSessionProduct,
    limit = 6,
  } = params;

  const catalogById = new Map<string, any>();
  const catalogBySlug = new Map<string, any>();
  for (const p of products) {
    if (!p) continue;
    if (p.id) catalogById.set(String(p.id).toLowerCase(), p);
    if (p.slug) catalogBySlug.set(String(p.slug).toLowerCase(), p);
  }

  const picked: any[] = [];
  const seenIds = new Set<string>();
  const addMatch = (candidate: any) => {
    if (!candidate || picked.length >= limit) return;
    // Prefer full live catalog record so image/price/manualOutOfStock are authoritative
    const cid = String(candidate.id || candidate.productId || '').toLowerCase();
    const cslug = String(candidate.slug || '').toLowerCase();
    const live = (cid && catalogById.get(cid)) || (cslug && catalogBySlug.get(cslug)) || candidate;
    const key = String(live.id || live.slug || live.name || '').toLowerCase().trim();
    if (!key || seenIds.has(key)) return;
    // Must have at least a name
    if (!String(live.name || live.title || live.banglaName || '').trim()) return;
    seenIds.add(key);
    picked.push(live);
  };

  // 1. Explicit products array
  if (Array.isArray(explicitProducts)) {
    for (const p of explicitProducts) addMatch(p);
  }

  // 2. /product/<slug|id> URLs in reply text
  if (replyText && products.length > 0) {
    const urlMatches = replyText.match(/\/product\/([a-zA-Z0-9_%-]+)/g) || [];
    for (const raw of urlMatches) {
      const seg = decodeURIComponent(raw.replace(/^\/product\//, '')).toLowerCase();
      const found = catalogBySlug.get(seg) || catalogById.get(seg);
      if (found) addMatch(found);
    }
  }

  // 3. resolvedSessionProduct from Worker
  if (resolvedSessionProduct && typeof resolvedSessionProduct === 'object') {
    const rId = String(resolvedSessionProduct.id || resolvedSessionProduct.productId || '').toLowerCase();
    const rSlug = String(resolvedSessionProduct.slug || '').toLowerCase();
    const rName = normalizeSearchText(String(resolvedSessionProduct.name || ''));
    let liveMatch = (rId && catalogById.get(rId)) || (rSlug && catalogBySlug.get(rSlug));
    if (!liveMatch && rName) {
      liveMatch = products.find((p) => {
        const pn = normalizeSearchText(String(p.name || ''));
        const pb = normalizeSearchText(String(p.banglaName || ''));
        return (pn && pn === rName) || (pb && pb === rName) || (pn && rName.length >= 4 && pn.includes(rName));
      });
    }
    if (liveMatch) {
      addMatch(liveMatch);
    } else if (Number(resolvedSessionProduct.price) > 0 && resolvedSessionProduct.name) {
      addMatch(resolvedSessionProduct);
    }
  }

  // 4. Score-based match of live catalog product names inside reply text
  if (picked.length === 0 && replyText && products.length > 0) {
    const normReply = normalizeSearchText(replyText);
    const scored = products
      .map((p) => ({ prod: p, score: matchesProductNameInText(normReply, p) }))
      .filter((x) => x.score >= 40)
      .sort((a, b) => b.score - a.score);
    for (const item of scored.slice(0, limit)) {
      addMatch(item.prod);
    }
  }

  // 5. Fallback: match userText product name ONLY when reply talks about product price/details/order/stock
  if (picked.length === 0 && userText && replyText && products.length > 0) {
    const replyTalksProduct =
      /৳|tk|taka|টাকা|দাম|মূল্য|price|অর্ডার|order|স্টক|stock|ইন\s*স্টক|পাওয়া|পাওয়া|বিস্তারিত|কালার|সাইজ|size|color|ক্যাশ\s*অন/i.test(
        replyText
      );
    if (replyTalksProduct) {
      const normUser = normalizeSearchText(userText);
      const scored = products
        .map((p) => ({ prod: p, score: matchesProductNameInText(normUser, p) }))
        .filter((x) => x.score >= 40)
        .sort((a, b) => b.score - a.score);
      for (const item of scored.slice(0, 3)) {
        addMatch(item.prod);
      }
    }
  }

  return picked;
}

/**
 * Resolve stored snapshot cards back to live Product records when available
 * (so storefront order buttons pass full live product data like variants/colors).
 */
export function resolveLiveProductForCard(
  card: ChatProductCardSnapshot,
  products: any[] = []
): any {
  const cId = String(card.id || '').toLowerCase();
  const cSlug = String(card.slug || '').toLowerCase();
  const live = products.find((p) => {
    if (!p) return false;
    if (cId && String(p.id || '').toLowerCase() === cId) return true;
    if (cSlug && String(p.slug || '').toLowerCase() === cSlug) return true;
    return false;
  });
  return live || card;
}
