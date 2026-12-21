/**
 * Browser localStorage Environment Namespace & Cross-Env Cache Guard Bootstrap.
 *
 * 1. Installs a lightweight, idempotent wrapper on `window.localStorage` methods
 *    so EVERY application key (carts, customer/staff sessions, caches, preferences)
 *    is strictly namespaced by `APP_ENV` (`test:<key>` or `production:<key>`).
 * 2. On boot, inspects raw `localStorage` BEFORE React mounts:
 *    - Purges any legacy unscoped cache keys (`kenax_products*`, `kenax_swr_*`,
 *      `kenax_orders*`, `kenax_categories*`, `kenax_coupons`, `preview_*`, etc.)
 *      when running in production or after an environment change so stale/test data
 *      from a previous session can NEVER render in production.
 *    - If the stored `kenax_last_active_env` differs from the current `APP_ENV`,
 *      clears stale SWR/catalog caches belonging to the other environment.
 * 3. Firebase SDK internal keys (`firebase:*`) are passed through untouched because
 *    Firebase already namespaces them by `apiKey` / `appName`.
 */

import { APP_ENV, IS_PRODUCTION_ENV, getEnvStorageKey, prefixTitleForEnv, type AppEnv } from './appEnv.ts';

const BOOTSTRAP_FLAG = '__kenaxEnvStorageBootstrapped';
const ENV_MARKER_KEY = 'kenax_last_active_env';

const LEGACY_UNSCOPED_DATA_CACHE_PREFIXES = [
  'kenax_swr_',
  'kenax_products',
  'kenax_orders',
  'kenax_categories',
  'kenax_customers',
  'kenax_staff_cache',
  'kenax_expenses',
  'kenax_other_profits',
  'kenax_reviews',
  'kenax_suppliers',
  'kenax_sourcing_locations',
  'kenax_settings_cache',
  'kenax_coupons',
  'kenax_deleted_',
  'kenax_cart_activities',
  'kenax_activity_logs',
  'kenax_stock_logs',
  'kenax_notifs',
  'preview_',
  'prod_kenax_',
] as const;

export function isFirestoreInternalKey(key: string): boolean {
  if (!key) return false;
  return (
    key.startsWith('firebase:') ||
    key.startsWith('firebaseLocalStorage') ||
    key.startsWith('firestore_')
  );
}

function isBloatedLocalStorageImageKey(key: string): boolean {
  if (!key) return false;
  return (
    key.startsWith('kenax_img_media_') ||
    key.startsWith('test:kenax_img_media_') ||
    key.startsWith('production:kenax_img_media_')
  );
}

function isOrphanedPrefixedFirestoreKey(key: string): boolean {
  if (!key) return false;
  return key.startsWith('test:firestore_') || key.startsWith('production:firestore_');
}

function isQuotaExceededStorageError(err: any): boolean {
  if (!err) return false;
  return (
    err.name === 'QuotaExceededError' ||
    err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err.code === 22 ||
    err.code === 1014 ||
    err.number === -2147024882
  );
}

function isVolatileReclaimableKey(key: string): boolean {
  if (!key) return false;
  const unprefixed = key.startsWith('test:')
    ? key.slice(5)
    : key.startsWith('production:')
      ? key.slice(11)
      : key;
  return (
    isBloatedLocalStorageImageKey(key) ||
    isOrphanedPrefixedFirestoreKey(key) ||
    unprefixed.startsWith('kenax_swr_') ||
    unprefixed === 'kenax_cart_activities_cache' ||
    unprefixed === 'kenax_activity_logs_cache' ||
    unprefixed === 'kenax_stock_logs_cache' ||
    unprefixed === 'kenax_notifs_cache' ||
    unprefixed === 'kenax_orders_cache' ||
    unprefixed === 'kenax_customers_cache'
  );
}

function reclaimLocalStorageSpace(
  storage: StorageLike,
  removeFn: (key: string) => void
): number {
  const keysToRemove: string[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && isVolatileReclaimableKey(k)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      try {
        removeFn(k);
      } catch {}
    }
  } catch {}
  return keysToRemove.length;
}

export function shouldNamespaceLocalStorageKey(key: string): boolean {
  if (!key) return false;
  if (key === ENV_MARKER_KEY) return false;
  if (isFirestoreInternalKey(key)) return false;
  if (key.startsWith('test:') || key.startsWith('production:')) return false;
  return true;
}

export function isLegacyUnscopedCacheKey(key: string): boolean {
  if (!key) return false;
  if (key.startsWith('test:') || key.startsWith('production:')) return false;
  if (isFirestoreInternalKey(key)) return false;
  return LEGACY_UNSCOPED_DATA_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Pure, testable cross-environment cache sanitizer.
 * - Always clears orphaned prefixed `test:firestore_*` / `production:firestore_*` keys
 *   and bloated `kenax_img_media_*` base64 image entries (stored in IndexedDB/Firestore).
 * - Always clears legacy unscoped data cache keys in production (or on env switch).
 * - In production, also purges any `test:*` keys from localStorage so zero test data lingers.
 * - On an environment switch (`prevEnv !== currentEnv`), purges stale SWR caches for the current env
 *   so the app hydrates cleanly from its active Firestore project.
 */
export function purgeCrossEnvironmentCaches(
  storage: StorageLike,
  currentEnv: AppEnv = APP_ENV
): string[] {
  const removed: string[] = [];
  try {
    const prevEnv = storage.getItem(ENV_MARKER_KEY);
    const envChanged = Boolean(prevEnv && prevEnv !== currentEnv);
    const otherEnvPrefix = currentEnv === 'production' ? 'test:' : 'production:';
    const currentSwrPrefix = `${currentEnv}:kenax_swr_`;

    const keysToCheck: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k) keysToCheck.push(k);
    }

    for (const k of keysToCheck) {
      const shouldPurgeOrphanedFirestore = isOrphanedPrefixedFirestoreKey(k);
      const shouldPurgeImageBlob = isBloatedLocalStorageImageKey(k);
      const shouldPurgeLegacy =
        (currentEnv === 'production' || envChanged) && isLegacyUnscopedCacheKey(k);
      const shouldPurgeOppositeEnv =
        (currentEnv === 'production' || envChanged) && k.startsWith(otherEnvPrefix);
      const shouldPurgeStaleSwrOnSwitch = envChanged && k.startsWith(currentSwrPrefix);

      if (
        shouldPurgeOrphanedFirestore ||
        shouldPurgeImageBlob ||
        shouldPurgeLegacy ||
        shouldPurgeOppositeEnv ||
        shouldPurgeStaleSwrOnSwitch
      ) {
        storage.removeItem(k);
        removed.push(k);
      }
    }

    storage.setItem(ENV_MARKER_KEY, currentEnv);
  } catch {
    // Non-fatal in restricted storage contexts
  }
  return removed;
}

export function installEnvStorageNamespace(): void {
  if (typeof window === 'undefined') return;
  try {
    document.documentElement.setAttribute('data-app-env', APP_ENV);
    if (document.title) {
      document.title = prefixTitleForEnv(document.title, APP_ENV);
    }
  } catch {}

  try {
    if ((window as any)[BOOTSTRAP_FLAG]) return;
    const nativeLocalStorage = window.localStorage;
    if (!nativeLocalStorage || typeof Storage === 'undefined') return;

    // Run cross-env purge on RAW localStorage BEFORE installing namespace wrapper
    purgeCrossEnvironmentCaches(nativeLocalStorage, IS_PRODUCTION_ENV ? 'production' : 'test');

    const proto = Storage.prototype;
    const origGetItem = proto.getItem;
    const origSetItem = proto.setItem;
    const origRemoveItem = proto.removeItem;
    let firestoreQuotaWarningLogged = false;

    proto.getItem = function patchedGetItem(key: string): string | null {
      if (this === nativeLocalStorage && shouldNamespaceLocalStorageKey(String(key))) {
        return origGetItem.call(this, getEnvStorageKey(String(key), APP_ENV));
      }
      return origGetItem.call(this, key);
    };

    proto.setItem = function patchedSetItem(key: string, value: string): void {
      const strKey = String(key);
      const targetKey =
        this === nativeLocalStorage && shouldNamespaceLocalStorageKey(strKey)
          ? getEnvStorageKey(strKey, APP_ENV)
          : strKey;

      try {
        return origSetItem.call(this, targetKey, value);
      } catch (err) {
        if (
          this === nativeLocalStorage &&
          isFirestoreInternalKey(strKey) &&
          isQuotaExceededStorageError(err)
        ) {
          reclaimLocalStorageSpace(this, (k) => origRemoveItem.call(this, k));
          try {
            return origSetItem.call(this, targetKey, value);
          } catch {
            // Do NOT rethrow QuotaExceededError into Firestore's multi-tab WebStorage state
            // manager, which triggers fatal INTERNAL ASSERTION FAILED (ID: b815).
            if (!firestoreQuotaWarningLogged) {
              firestoreQuotaWarningLogged = true;
              console.warn(
                `[KenaX BD] Skipped persisting Firestore tab state key "${strKey}" after localStorage quota recovery.`
              );
            }
            return;
          }
        }
        throw err;
      }
    };

    proto.removeItem = function patchedRemoveItem(key: string): void {
      if (this === nativeLocalStorage && shouldNamespaceLocalStorageKey(String(key))) {
        return origRemoveItem.call(this, getEnvStorageKey(String(key), APP_ENV));
      }
      return origRemoveItem.call(this, key);
    };

    (window as any)[BOOTSTRAP_FLAG] = true;
  } catch {
    // Non-fatal in restricted storage contexts (e.g. private browsing)
  }
}
