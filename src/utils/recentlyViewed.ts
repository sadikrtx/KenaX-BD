/**
 * Per-visitor browser-only Recently Viewed products helper.
 * Stored strictly in the visitor's own localStorage — never written to the store database.
 */
const RECENTLY_VIEWED_STORAGE_KEY = 'kenax_recently_viewed_product_ids';
const MAX_STORED_ITEMS = 12;

function readRawIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENTLY_VIEWED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      .map((id) => id.trim());
  } catch {
    return [];
  }
}

export function getRecentlyViewedProductIds(
  excludeProductId?: string,
  limit: number = 10
): string[] {
  const ids = readRawIds();
  const excluded = (excludeProductId || '').trim();
  const filtered = excluded ? ids.filter((id) => id !== excluded) : ids;
  return filtered.slice(0, Math.max(0, limit));
}

export function recordRecentlyViewedProduct(productId: string): void {
  if (typeof window === 'undefined') return;
  const cleanId = (productId || '').trim();
  if (!cleanId) return;
  try {
    const existing = readRawIds().filter((id) => id !== cleanId);
    const updated = [cleanId, ...existing].slice(0, MAX_STORED_ITEMS);
    window.localStorage.setItem(RECENTLY_VIEWED_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}
