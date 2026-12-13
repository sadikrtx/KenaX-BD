/**
 * Stale-While-Revalidate (SWR) Session/Local Cache for KenaX BD
 *
 * Purpose:
 * - Instant (<50ms) first paint on repeat visits & page reloads for Storefront
 *   (products, categories, siteSettings, landingPages) and staff-scoped Admin orders.
 * - Real-time Firestore listeners still run immediately in the background to keep
 *   data fresh and overwrite any stale cache entry automatically.
 * - Strictly isolates staff-scoped data (orders) by `${staffId}:${role}` and wipes
 *   it immediately on logout or role switch.
 * - Strips huge inline base64 data URLs before persisting to localStorage so it
 *   never hits quota limits (IndexedDB handles binary media separately).
 */

import type { Category, LandingPageRecord, Order, Product, SiteSettings } from '../types';
import { getEnvStorageKey } from '../utils/envHelper';
import { APP_ENV, type AppEnv } from './appEnv.ts';

const CACHE_VERSION = 'v2';

interface CachedEnvelope<T> {
  v: string;
  env: AppEnv;
  ts: number;
  data: T;
}

function safeKey(name: string): string {
  return getEnvStorageKey(`kenax_swr_${CACHE_VERSION}_${name}`);
}

function isHeavyInlineDataUrl(val: unknown): boolean {
  return typeof val === 'string' && val.startsWith('data:image/') && val.length > 16_000;
}

function compactProductForCache(p: Product): Product {
  if (!p) return p;
  const images = Array.isArray(p.images)
    ? p.images.map((img) => (isHeavyInlineDataUrl(img) ? '' : img))
    : [];
  const colors = Array.isArray(p.colors)
    ? p.colors.map((c) =>
        c && isHeavyInlineDataUrl(c.imageUrl) ? { ...c, imageUrl: '' } : c
      )
    : p.colors;
  return {
    ...p,
    images,
    colors,
  };
}

function compactOrderForCache(o: Order): Order {
  if (!o) return o;
  const items = Array.isArray(o.items)
    ? o.items.map((it) =>
        it && isHeavyInlineDataUrl(it.image) ? { ...it, image: '' } : it
      )
    : o.items;
  return {
    ...o,
    items,
  };
}

function readEnvelope<T>(key: string, maxAgeMs: number): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const fullKey = safeKey(key);
    const raw = window.localStorage.getItem(fullKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedEnvelope<T>;
    if (
      !parsed ||
      parsed.v !== CACHE_VERSION ||
      parsed.env !== APP_ENV ||
      typeof parsed.ts !== 'number'
    ) {
      // Drop stale or cross-environment cache entry immediately
      window.localStorage.removeItem(fullKey);
      return null;
    }
    if (Date.now() - parsed.ts > maxAgeMs) {
      window.localStorage.removeItem(fullKey);
      return null;
    }
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

function writeEnvelope<T>(key: string, data: T): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: CachedEnvelope<T> = {
      v: CACHE_VERSION,
      env: APP_ENV,
      ts: Date.now(),
      data,
    };
    const serialized = JSON.stringify(payload);
    // Never write single cache entries > 1.2 MB to keep localStorage fast & safe
    if (serialized.length > 1_200_000) return;
    window.localStorage.setItem(safeKey(key), serialized);
  } catch {
    // Quota exceeded or private browsing — silently skip cache write
  }
}

function removeEnvelope(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(safeKey(key));
  } catch {}
}

// 24h max age for SWR bootstrap (Firestore live snapshot refreshes immediately in background)
const STOREFRONT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const STAFF_ORDERS_MAX_AGE_MS = 4 * 60 * 60 * 1000;

export function readCachedProducts(): Product[] | null {
  const list = readEnvelope<Product[]>('products', STOREFRONT_MAX_AGE_MS);
  return Array.isArray(list) && list.length > 0 ? list : null;
}

export function writeCachedProducts(products: Product[]): void {
  if (!Array.isArray(products) || products.length === 0) {
    removeEnvelope('products');
    return;
  }
  writeEnvelope('products', products.map(compactProductForCache));
}

export function readCachedCategories(): Category[] | null {
  const list = readEnvelope<Category[]>('categories', STOREFRONT_MAX_AGE_MS);
  return Array.isArray(list) && list.length > 0 ? list : null;
}

export function writeCachedCategories(categories: Category[]): void {
  if (!Array.isArray(categories) || categories.length === 0) {
    removeEnvelope('categories');
    return;
  }
  writeEnvelope('categories', categories);
}

export function readCachedSiteSettings(): Partial<SiteSettings> | null {
  return readEnvelope<Partial<SiteSettings>>('settings', STOREFRONT_MAX_AGE_MS);
}

export function writeCachedSiteSettings(settings: SiteSettings): void {
  if (!settings || typeof settings !== 'object') return;
  // Strip any oversized base64 images inside settings before caching
  const clone: Record<string, any> = { ...settings };
  if (isHeavyInlineDataUrl(clone.customLogo)) clone.customLogo = '';
  if (Array.isArray(clone.heroBanners)) {
    clone.heroBanners = clone.heroBanners.map((b: any) =>
      b
        ? {
            ...b,
            image: isHeavyInlineDataUrl(b.image) ? '' : b.image,
            mobileImage: isHeavyInlineDataUrl(b.mobileImage) ? '' : b.mobileImage,
          }
        : b
    );
  }
  writeEnvelope('settings', clone);
}

export function readCachedLandingPages(): LandingPageRecord[] | null {
  const list = readEnvelope<LandingPageRecord[]>('landing_pages', STOREFRONT_MAX_AGE_MS);
  return Array.isArray(list) ? list : null;
}

export function writeCachedLandingPages(pages: LandingPageRecord[]): void {
  if (!Array.isArray(pages)) return;
  const compact = pages.map((p) => {
    if (!p) return p;
    const hero = p.hero
      ? {
          ...p.hero,
          galleryImages: Array.isArray(p.hero.galleryImages)
            ? p.hero.galleryImages.map((img) => (isHeavyInlineDataUrl(img) ? '' : img))
            : p.hero.galleryImages,
        }
      : p.hero;
    return { ...p, hero };
  });
  writeEnvelope('landing_pages', compact);
}

export function readCachedStaffOrders(staffScopeKey: string): Order[] | null {
  if (!staffScopeKey) return null;
  const list = readEnvelope<Order[]>(`orders_${staffScopeKey}`, STAFF_ORDERS_MAX_AGE_MS);
  return Array.isArray(list) ? list : null;
}

export function writeCachedStaffOrders(staffScopeKey: string, orders: Order[]): void {
  if (!staffScopeKey || !Array.isArray(orders)) return;
  // Keep up to 250 most recent orders in SWR snapshot for instant reload
  const slice = orders.slice(0, 250).map(compactOrderForCache);
  writeEnvelope(`orders_${staffScopeKey}`, slice);
}

export function clearAllCachedStaffOrders(): void {
  if (typeof window === 'undefined') return;
  try {
    const prefix = safeKey('orders_');
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {}
}
