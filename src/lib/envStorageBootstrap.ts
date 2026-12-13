/**
 * Browser localStorage Environment Namespace Bootstrap.
 *
 * Installs a lightweight, idempotent wrapper on `window.localStorage` methods
 * so EVERY application key (carts, customer/staff sessions, caches, preferences)
 * is strictly namespaced by `APP_ENV` (`test:<key>` or `production:<key>`).
 *
 * - Firebase SDK internal keys (`firebase:*`) are passed through untouched because
 *   Firebase already namespaces them by `apiKey` / `appName`.
 * - Already-namespaced keys (`test:*` or `production:*`) are never double-prefixed.
 */

import { APP_ENV, getEnvStorageKey, prefixTitleForEnv } from './appEnv.ts';

const BOOTSTRAP_FLAG = '__kenaxEnvStorageBootstrapped';

export function shouldNamespaceLocalStorageKey(key: string): boolean {
  if (!key) return false;
  if (key.startsWith('firebase:') || key.startsWith('firebaseLocalStorage')) return false;
  if (key.startsWith('test:') || key.startsWith('production:')) return false;
  return true;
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

    const proto = Storage.prototype;
    const origGetItem = proto.getItem;
    const origSetItem = proto.setItem;
    const origRemoveItem = proto.removeItem;

    proto.getItem = function patchedGetItem(key: string): string | null {
      if (this === nativeLocalStorage && shouldNamespaceLocalStorageKey(String(key))) {
        return origGetItem.call(this, getEnvStorageKey(String(key), APP_ENV));
      }
      return origGetItem.call(this, key);
    };

    proto.setItem = function patchedSetItem(key: string, value: string): void {
      if (this === nativeLocalStorage && shouldNamespaceLocalStorageKey(String(key))) {
        return origSetItem.call(this, getEnvStorageKey(String(key), APP_ENV), value);
      }
      return origSetItem.call(this, key, value);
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
