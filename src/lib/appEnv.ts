/**
 * KenaX BD — Single Central Environment & Dual Firebase Config Selector.
 *
 * HARD ENVIRONMENT GUARD (Owner Decision — Fail-Safe to TEST):
 * - PRODUCTION_HOSTS = ['kenaxbd.web.app'] (exact lowercase hostname match ONLY).
 * - Future custom domains can be added to PRODUCTION_HOSTS in this single file.
 * - EVERY other hostname (AI Studio preview ais-dev-*, ais-pre-*, *.run.app,
 *   localhost, 127.0.0.1, gen-lang-client-0077501500.web.app, unknown/empty,
 *   SSR/Node without explicit production host) MUST resolve to 'test'.
 * - There is NO user toggle, NO query-param override to production, and NO
 *   fallback from test to production.
 */

export type AppEnv = 'test' | 'production';

export interface FirebaseProjectConfig {
  readonly apiKey: string;
  readonly authDomain: string;
  readonly projectId: string;
  readonly storageBucket: string;
  readonly messagingSenderId: string;
  readonly appId: string;
  readonly measurementId?: string;
}

/**
 * Exact allow-list of production hostnames (lowercase).
 * Add future custom production domains (e.g. 'kenaxbd.com', 'www.kenaxbd.com')
 * ONLY to this list when they are ready to serve live production traffic.
 */
export const PRODUCTION_HOSTS: readonly string[] = Object.freeze([
  'kenaxbd.web.app',
]);

const PRODUCTION_HOST_SET: ReadonlySet<string> = new Set(
  PRODUCTION_HOSTS.map((h) => h.trim().toLowerCase())
);

/**
 * TEST Firebase project (gen-lang-client-0077501500) — current config stays TEST forever.
 * Used by AI Studio preview, localhost, test orders, PayVerify test mode, and test alerts.
 */
export const TEST_FIREBASE_CONFIG: FirebaseProjectConfig = Object.freeze({
  apiKey: 'AIzaSyAELJu6mjFPUhRVcztOaTbORD1Mi0FGtU0',
  authDomain: 'gen-lang-client-0077501500.firebaseapp.com',
  projectId: 'gen-lang-client-0077501500',
  storageBucket: 'gen-lang-client-0077501500.firebasestorage.app',
  messagingSenderId: '719824276905',
  appId: '1:719824276905:web:5ec96c62855c44a98848b8',
  measurementId: 'G-9HXD9RQJBT',
});

/**
 * PRODUCTION Firebase project (kenaxbd) — live frontend https://kenaxbd.web.app ONLY.
 * Unreachable from preview/localhost hostnames.
 */
export const PRODUCTION_FIREBASE_CONFIG: FirebaseProjectConfig = Object.freeze({
  apiKey: 'AIzaSyBo1bXFGLSaQBNzRmrD5ZgODrEfEdZIqlE',
  authDomain: 'kenaxbd.firebaseapp.com',
  projectId: 'kenaxbd',
  storageBucket: 'kenaxbd.firebasestorage.app',
  messagingSenderId: '1079625057952',
  appId: '1:1079625057952:web:f66d8fc82bcc94d2ff6bc5',
  measurementId: 'G-EGLY5V9WKY',
});

/**
 * Extracts and normalizes a bare lowercase hostname from a hostname, host:port, or URL string.
 * Returns empty string on any malformed/empty input (which fail-safely maps to 'test').
 */
export function normalizeHostname(rawInput?: string | null): string {
  const raw = String(rawInput || '').trim();
  if (!raw) return '';
  try {
    if (raw.includes('://')) {
      const parsed = new URL(raw);
      return parsed.hostname.trim().toLowerCase().replace(/\.+$/, '');
    }
    // Strip path/query if accidentally present, then strip :port
    const withoutPath = raw.split('/')[0].split('?')[0].split('#')[0].trim();
    // IPv6 literal like [::1]:3000
    if (withoutPath.startsWith('[')) {
      const endBracket = withoutPath.indexOf(']');
      if (endBracket > 0) {
        return withoutPath.slice(0, endBracket + 1).toLowerCase();
      }
    }
    const bareHost = withoutPath.split(':')[0].trim().toLowerCase().replace(/\.+$/, '');
    return bareHost;
  } catch {
    return '';
  }
}

/**
 * Pure, deterministic hostname-only environment selector.
 * FAIL-SAFE: Returns 'production' ONLY when normalized hostname is an EXACT match
 * in PRODUCTION_HOSTS. Everything else — including ais-dev-*, ais-pre-*, *.run.app,
 * localhost, 127.0.0.1, gen-lang-client-0077501500.web.app, subdomains, lookalike
 * domains, empty, or undefined — ALWAYS returns 'test'.
 */
export function resolveAppEnvForHost(rawHost?: string | null): AppEnv {
  const host = normalizeHostname(rawHost);
  if (!host) return 'test';
  return PRODUCTION_HOST_SET.has(host) ? 'production' : 'test';
}

/**
 * Resolves the active environment for the current runtime (browser or Node server).
 * Fail-safe: defaults to 'test' whenever hostname is missing or not in PRODUCTION_HOSTS.
 */
export function resolveCurrentAppEnv(): AppEnv {
  if (typeof window !== 'undefined' && window.location && typeof window.location.hostname === 'string') {
    return resolveAppEnvForHost(window.location.hostname);
  }
  // Server-side (Node / Express): ONLY allow 'production' when explicitly hosted on a PRODUCTION_HOSTS domain.
  if (typeof process !== 'undefined' && process.env) {
    const serverHost =
      process.env.PRODUCTION_RUNTIME_HOST ||
      process.env.APP_PUBLIC_HOST ||
      process.env.APP_URL ||
      '';
    if (serverHost && resolveAppEnvForHost(serverHost) === 'production') {
      return 'production';
    }
  }
  return 'test';
}

/**
 * Resolves the authoritative environment for an incoming Express HTTP request.
 * Fail-safe:
 * - Never allows a preview/localhost/non-production Origin or Referer to escalate to 'production',
 *   even if a client spoofs `X-App-Env: production`.
 * - Returns 'production' ONLY when the request's actual Origin/Referer/Host resolves to PRODUCTION_HOSTS
 *   and does not explicitly mark itself as 'test' or 'preview'.
 */
export function resolveServerRequestEnv(input: {
  headers?: Record<string, string | string[] | undefined>;
  queryEnv?: unknown;
  runtimeHost?: string;
}): AppEnv {
  const headers = input.headers || {};
  const firstHeader = (key: string): string => {
    const val = headers[key] ?? headers[key.toLowerCase()];
    if (Array.isArray(val)) return String(val[0] || '').trim();
    return String(val || '').trim();
  };

  const envHeader = firstHeader('x-app-env').toLowerCase();
  const queryEnv = String(input.queryEnv || '').trim().toLowerCase();
  if (envHeader === 'test' || envHeader === 'preview' || queryEnv === 'test' || queryEnv === 'preview') {
    return 'test';
  }

  // Check Origin and Referer first — if present, they MUST match PRODUCTION_HOSTS
  const origin = firstHeader('origin');
  if (origin) {
    return resolveAppEnvForHost(origin);
  }

  const referer = firstHeader('referer');
  if (referer) {
    return resolveAppEnvForHost(referer);
  }

  // Next check forwarded host / host header
  const forwardedHost = firstHeader('x-forwarded-host').split(',')[0]?.trim();
  if (forwardedHost) {
    return resolveAppEnvForHost(forwardedHost);
  }

  const hostHeader = firstHeader('host');
  if (hostHeader) {
    return resolveAppEnvForHost(hostHeader);
  }

  if (input.runtimeHost) {
    return resolveAppEnvForHost(input.runtimeHost);
  }

  return 'test';
}

export function getFirebaseConfigForEnv(env: AppEnv): FirebaseProjectConfig {
  return env === 'production' ? PRODUCTION_FIREBASE_CONFIG : TEST_FIREBASE_CONFIG;
}

/**
 * Active runtime environment constants.
 */
export const APP_ENV: AppEnv = resolveCurrentAppEnv();
export const IS_TEST_ENV: boolean = APP_ENV === 'test';
export const IS_PRODUCTION_ENV: boolean = APP_ENV === 'production';
export const ACTIVE_FIREBASE_CONFIG: FirebaseProjectConfig = getFirebaseConfigForEnv(APP_ENV);

/**
 * Environment-namespaced localStorage / sessionStorage key builder.
 * Guarantees test and production carts, sessions, and caches NEVER collide in the same browser.
 */
export function getEnvStorageKey(baseKey: string, env: AppEnv = APP_ENV): string {
  const cleanKey = String(baseKey || '').trim();
  if (!cleanKey) return cleanKey;
  const prefix = `${env}:`;
  if (cleanKey.startsWith('test:') || cleanKey.startsWith('production:')) {
    return cleanKey;
  }
  return `${prefix}${cleanKey}`;
}

/**
 * Prefixes browser tab title with "[TEST] " in test mode ONLY.
 * Idempotent: never produces "[TEST] [TEST] ...".
 * In production mode, strips any accidental "[TEST] " prefix.
 */
export function prefixTitleForEnv(title: string, env: AppEnv = APP_ENV): string {
  const clean = String(title || '').replace(/^(\[TEST\]\s*)+/i, '').trim();
  if (!clean) return env === 'test' ? '[TEST] KenaX BD' : 'KenaX BD';
  return env === 'test' ? `[TEST] ${clean}` : clean;
}

/**
 * Prefixes alert subjects/messages with "[TEST] " in test mode ONLY.
 * Idempotent and never alters production alert text.
 */
export function prefixAlertMessageForEnv(message: string, env: AppEnv = APP_ENV): string {
  const raw = String(message || '');
  if (env !== 'test') return raw;
  if (/^\s*\[TEST\]/i.test(raw)) return raw;
  return `[TEST] ${raw}`;
}

/**
 * Per-environment storage ID for PayVerify inside the integrations vault & registry.
 * In test mode: 'payverify_test' (test credentials/endpoints ONLY).
 * In production mode: 'payverify' (production credentials/endpoints ONLY).
 */
export function getPayVerifyRecordKeyForEnv(env: AppEnv = APP_ENV): 'payverify' | 'payverify_test' {
  return env === 'production' ? 'payverify' : 'payverify_test';
}

/**
 * Per-environment storage ID for SendX BD inside the integrations vault & registry.
 * In test mode: 'sendx_bd_test' (sandbox/test API key ONLY).
 * In production mode: 'sendx_bd' (live production API key ONLY).
 */
export function getSendXRecordKeyForEnv(env: AppEnv = APP_ENV): 'sendx_bd' | 'sendx_bd_test' {
  return env === 'production' ? 'sendx_bd' : 'sendx_bd_test';
}

/**
 * Checks whether a courier API base URL explicitly targets a sandbox/test/staging endpoint.
 * Used to guarantee test environment NEVER creates a real courier consignment.
 */
export function isCourierSandboxUrl(rawUrl?: string | null): boolean {
  const host = normalizeHostname(rawUrl);
  if (!host) return false;
  return (
    host.includes('sandbox') ||
    host.includes('staging') ||
    host.includes('hermes-sandbox') ||
    host.includes('api-sandbox') ||
    host.includes('test.') ||
    host.includes('.test') ||
    host.includes('-test') ||
    host.includes('dev.')
  );
}

/**
 * External Cloudflare Worker origin for Muse & XADIK Store Connect.
 * Production uses `/production`; test/preview/localhost uses `/test`.
 */
export const MUSE_CLOUDFLARE_WORKER_ORIGIN = 'https://kenax-bd.sadikrtx3060.workers.dev';
export const BACKEND_WORKER_ORIGIN = MUSE_CLOUDFLARE_WORKER_ORIGIN;

export function getMuseWorkerBaseUrl(env: AppEnv = APP_ENV): string {
  return `${MUSE_CLOUDFLARE_WORKER_ORIGIN}/${env === 'production' ? 'production' : 'test'}`;
}

/**
 * Resolves the Cloudflare Worker backend base URL:
 * - TEST (preview, localhost, test hosts): https://kenax-bd.sadikrtx3060.workers.dev
 * - PRODUCTION (kenaxbd.web.app):          https://kenax-bd.sadikrtx3060.workers.dev/production
 */
export function getBackendWorkerBaseUrl(env: AppEnv = APP_ENV): string {
  return env === 'production'
    ? `${BACKEND_WORKER_ORIGIN}/production`
    : BACKEND_WORKER_ORIGIN;
}

export function buildBackendApiUrl(path: string, env: AppEnv = APP_ENV): string {
  const raw = String(path || '').trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  const cleanPath = raw.startsWith('/') ? raw : `/${raw}`;
  return `${getBackendWorkerBaseUrl(env)}${cleanPath}`;
}

/**
 * Environment display metadata for badges and banners.
 */
export const TEST_BANNER_TEXT_BN = 'টেস্ট মোড — আসল অর্ডার নয়';
export const ENV_BADGE_LABEL: 'TEST' | 'LIVE' = IS_PRODUCTION_ENV ? 'LIVE' : 'TEST';

