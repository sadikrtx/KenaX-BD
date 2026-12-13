/**
 * Environment isolation helper for KenaX BD.
 * Delegates strictly to the single central hostname-only environment guard in `src/lib/appEnv.ts`.
 */

import {
  APP_ENV,
  IS_TEST_ENV,
  IS_PRODUCTION_ENV,
  PRODUCTION_HOSTS,
  ACTIVE_FIREBASE_CONFIG,
  getEnvStorageKey as buildEnvStorageKey,
  resolveAppEnvForHost,
  prefixTitleForEnv,
  prefixAlertMessageForEnv,
  type AppEnv,
} from '../lib/appEnv.ts';

export {
  APP_ENV,
  IS_TEST_ENV,
  IS_PRODUCTION_ENV,
  PRODUCTION_HOSTS,
  ACTIVE_FIREBASE_CONFIG,
  resolveAppEnvForHost,
  prefixTitleForEnv,
  prefixAlertMessageForEnv,
  type AppEnv,
};

/**
 * Returns true whenever the app is running in TEST mode (AI Studio preview, localhost,
 * staging, or any host not strictly in PRODUCTION_HOSTS).
 */
export function isPreviewEnvironment(): boolean {
  return IS_TEST_ENV;
}

/**
 * Returns the canonical Cloud Firestore collection name inside the active environment's
 * own Firebase project (`gen-lang-client-0077501500` in test, `kenaxbd` in production).
 */
export function getEnvCollectionName(baseName: string): string {
  return baseName;
}

/**
 * Returns an environment-namespaced browser storage key (`test:<key>` or `production:<key>`)
 * so test and production sessions, carts, and caches can never mix in one browser.
 */
export function getEnvStorageKey(baseKey: string): string {
  return buildEnvStorageKey(baseKey, APP_ENV);
}

/**
 * Returns default headers for API fetch requests passing the active APP_ENV ('test' | 'production').
 */
export function getEnvApiHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'X-App-Env': APP_ENV,
  };
}
