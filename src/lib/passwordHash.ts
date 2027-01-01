import type { Auth } from 'firebase/auth';
import type { StaffUser, UserRole } from '../types/index.ts';
import { getEnvStorageKey } from './appEnv.ts';

export const STAFF_SESSION_KEY = getEnvStorageKey('kenax_staff_session');
export const SERVER_STAFF_TOKEN_KEY = getEnvStorageKey('kenax_staff_server_token');
export const ADMIN_SESSION_TTL_MS = 3 * 24 * 60 * 60 * 1000; // Fixed 3 days (259,200,000 ms)
const DEFAULT_SESSION_TTL_MS = ADMIN_SESSION_TTL_MS;

// In-memory bearer token fallback for local Express dev mode (cleared on logout)
let inMemoryServerStaffToken: string | null = null;

/**
 * Store a server-issued signed staff token in memory + sessionStorage + localStorage
 * so the 3-day admin session survives tab close/reopen and page reload.
 * Note: This is an HMAC bearer token, NEVER a password or passwordHash.
 */
export function setServerStaffToken(token: string | null): void {
  inMemoryServerStaffToken = token ? token.trim() : null;
  if (typeof window !== 'undefined') {
    try {
      if (inMemoryServerStaffToken) {
        window.sessionStorage.setItem(SERVER_STAFF_TOKEN_KEY, inMemoryServerStaffToken);
        window.localStorage.setItem(SERVER_STAFF_TOKEN_KEY, inMemoryServerStaffToken);
      } else {
        window.sessionStorage.removeItem(SERVER_STAFF_TOKEN_KEY);
        window.localStorage.removeItem(SERVER_STAFF_TOKEN_KEY);
      }
    } catch {}
  }
}

export function getServerStaffToken(): string | null {
  if (inMemoryServerStaffToken) return inMemoryServerStaffToken;
  if (typeof window !== 'undefined') {
    try {
      const stored =
        window.localStorage.getItem(SERVER_STAFF_TOKEN_KEY) ||
        window.sessionStorage.getItem(SERVER_STAFF_TOKEN_KEY);
      if (stored) {
        inMemoryServerStaffToken = stored;
        return stored;
      }
    } catch {}
  }
  return null;
}

/**
 * Resolve the authoritative Bearer token for protected staff API requests.
 * Prefers a live Firebase Auth ID token (with Custom Claims), falling back to a
 * server-issued HMAC staff token when running against the local Express dev server.
 * NEVER sends spoofable `x-staff-role` or `x-staff-email` headers.
 */
// v27: authStateReady() may never settle in some browser profiles (blocked
// IndexedDB persistence). Racing it 3s on EVERY call made each inbox load
// wait 3s x3 (initial headers + backendFetch 401 retry + caller 401 retry),
// slower than the panel's 5-6s poll, so the request-sequence guard
// discarded every load and the pre-pic cached snapshot stayed forever
// (comment S initial + unknown post). Wait at most once per minute.
let authReadyWaitUntil = 0;
export async function getStaffAuthBearerToken(
  firebaseAuth?: Auth | null,
  forceRefresh = false
): Promise<string | null> {
  try {
    // Wait for Firebase Auth persistence hydration before deciding there is
    // no signed-in user: on a fresh page load `currentUser` is still null
    // for a moment, and giving up here sent admin API calls with no (or a
    // stale server) bearer, so the Worker answered 401 — knowledge never
    // loaded and the inbox poll/profile-pic backfill never triggered.
    // Bounded so a genuinely signed-out session is not blocked for long;
    // after the first resolution authStateReady() settles immediately.
    if (firebaseAuth && !firebaseAuth.currentUser && Date.now() >= authReadyWaitUntil) {
      const authStateReady = (firebaseAuth as any).authStateReady;
      if (typeof authStateReady === 'function') {
        authReadyWaitUntil = Date.now() + 60_000;
        await Promise.race([
          authStateReady.call(firebaseAuth),
          new Promise((resolve) => setTimeout(resolve, 3000)),
        ]).catch(() => {});
      }
    }
    if (firebaseAuth?.currentUser) {
      try {
        const idToken = await firebaseAuth.currentUser.getIdToken(forceRefresh);
        if (idToken) return idToken;
      } catch {
        if (!forceRefresh) {
          const refreshed = await firebaseAuth.currentUser.getIdToken(true);
          if (refreshed) return refreshed;
        }
      }
    }
  } catch {
    // Fall through to local dev server-signed token if Firebase Auth is not signed in
  }
  const serverToken = getServerStaffToken();
  if (serverToken) {
    try {
      const payload = JSON.parse(atob(serverToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (Number(payload?.exp) && Number(payload.exp) * 1000 <= Date.now()) {
        setServerStaffToken(null);
        return null;
      }
    } catch { /* opaque token: let server decide */ }
  }
  return serverToken;
}

/**
 * Remove sensitive password fields before exposing staff records to UI state or browser session storage.
 */
export function stripStaffSecrets<T extends Partial<StaffUser>>(
  staff: T
): Omit<T, 'password' | 'passwordHash'> & {
  password?: undefined;
  passwordHash?: undefined;
} {
  if (!staff) return staff as any;
  const copy: any = { ...staff };
  delete copy.password;
  delete copy.passwordHash;
  return copy;
}

export interface StaffSessionData {
  id: string;
  staffId: string;
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
  permissions: string[];
  avatar?: string;
  isActive?: boolean;
  status?: 'active' | 'suspended';
  firebaseUid?: string;
  createdAt: string;
  lastLogin?: string;
  loginAt: string;
  expiresAt: string;
  expiresAtMs?: number;
}

export interface SaveStaffSessionOptions {
  ttlMs?: number;
  preserveExpiry?: boolean;
}

/**
 * Persist ONLY non-secret staff session metadata in localStorage (staffId, role, loginAt, expiresAt).
 * - Fixed 3-day expiry from sign-in (`ADMIN_SESSION_TTL_MS`).
 * - When `options.preserveExpiry` is true (e.g., during Firestore profile/role re-validation),
 *   the existing `loginAt` and `expiresAt` are preserved so activity or page reloads NEVER
 *   silently extend the 3-day window.
 * - NEVER stores password, passwordHash, or secrets in localStorage.
 */
export function saveStaffSession(
  staff: StaffUser,
  optionsOrTtl: number | SaveStaffSessionOptions = DEFAULT_SESSION_TTL_MS
): StaffSessionData {
  const now = Date.now();
  const clean = stripStaffSecrets(staff);

  const opts: SaveStaffSessionOptions =
    typeof optionsOrTtl === 'number'
      ? { ttlMs: optionsOrTtl, preserveExpiry: false }
      : optionsOrTtl || {};

  const ttlMs = typeof opts.ttlMs === 'number' && opts.ttlMs > 0 ? opts.ttlMs : DEFAULT_SESSION_TTL_MS;

  let loginAtIso = new Date(now).toISOString();
  let expiresAtMs = now + ttlMs;

  if (opts.preserveExpiry && typeof window !== 'undefined') {
    try {
      const existingRaw = localStorage.getItem(STAFF_SESSION_KEY);
      if (existingRaw) {
        const existing = JSON.parse(existingRaw);
        if (
          existing &&
          (existing.id === clean.id ||
            (typeof existing.email === 'string' &&
              typeof clean.email === 'string' &&
              existing.email.toLowerCase() === clean.email.toLowerCase()))
        ) {
          const parsedExp =
            typeof existing.expiresAtMs === 'number'
              ? existing.expiresAtMs
              : existing.expiresAt
                ? new Date(existing.expiresAt).getTime()
                : NaN;
          if (Number.isFinite(parsedExp) && parsedExp > now) {
            expiresAtMs = parsedExp;
            if (typeof existing.loginAt === 'string') {
              loginAtIso = existing.loginAt;
            }
          }
        }
      }
    } catch {}
  }

  const session: StaffSessionData = {
    id: clean.id,
    staffId: clean.id,
    name: clean.name,
    email: clean.email,
    phone: clean.phone,
    role: clean.role,
    permissions: Array.isArray(clean.permissions) ? clean.permissions : [],
    avatar: clean.avatar,
    isActive: clean.isActive !== false,
    status: clean.status || (clean.isActive === false ? 'suspended' : 'active'),
    firebaseUid: (clean as any).firebaseUid,
    createdAt: clean.createdAt || new Date(now).toISOString(),
    lastLogin: clean.lastLogin || new Date(now).toISOString(),
    loginAt: loginAtIso,
    expiresAt: new Date(expiresAtMs).toISOString(),
    expiresAtMs,
  };

  if (typeof window !== 'undefined') {
    try {
      const serialized = JSON.stringify(session);
      localStorage.setItem(STAFF_SESSION_KEY, serialized);
      localStorage.setItem(getEnvStorageKey('kenax_authenticated_role'), session.role);
      // Remove legacy password-containing session keys so secrets never linger in browser storage
      localStorage.removeItem('kenax_current_staff');
      localStorage.removeItem('kenax_authenticated_staff');
      localStorage.removeItem('preview_kenax_current_staff');
      localStorage.removeItem('preview_kenax_authenticated_staff');
      localStorage.removeItem('kenax_admin_session');
      localStorage.removeItem('preview_kenax_admin_session');
    } catch {}
  }

  return session;
}

/**
 * Returns the remaining milliseconds before the active staff session expires (0 if expired or none).
 */
export function getStaffSessionRemainingMs(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(STAFF_SESSION_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    if (!parsed || (!parsed.id && !parsed.email)) return 0;
    const expMs =
      typeof parsed.expiresAtMs === 'number'
        ? parsed.expiresAtMs
        : parsed.expiresAt
          ? new Date(parsed.expiresAt).getTime()
          : NaN;
    if (!Number.isFinite(expMs)) return 0;
    const remaining = expMs - Date.now();
    return remaining > 0 ? remaining : 0;
  } catch {
    return 0;
  }
}

/**
 * Load active non-expired staff session from localStorage (automatically sanitizes legacy keys).
 * Clears the session immediately if the 3-day expiry timestamp has passed.
 */
export function loadStaffSession(): StaffUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      localStorage.getItem(STAFF_SESSION_KEY) ||
      localStorage.getItem('kenax_current_staff') ||
      localStorage.getItem('kenax_authenticated_staff') ||
      localStorage.getItem('preview_kenax_current_staff');

    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || (!parsed.id && !parsed.email)) return null;

    if (parsed.isRemoved === true || parsed.isActive === false || parsed.status === 'suspended') {
      clearStaffSession();
      return null;
    }

    const expMs =
      typeof parsed.expiresAtMs === 'number'
        ? parsed.expiresAtMs
        : parsed.expiresAt
          ? new Date(parsed.expiresAt).getTime()
          : NaN;

    if (!Number.isFinite(expMs) || Date.now() >= expMs) {
      clearStaffSession();
      return null;
    }

    const sanitized = stripStaffSecrets(parsed) as StaffUser;
    if (!localStorage.getItem(STAFF_SESSION_KEY)) {
      saveStaffSession(sanitized, { preserveExpiry: true });
    }
    return sanitized;
  } catch {
    return null;
  }
}

export function clearStaffSession(): void {
  setServerStaffToken(null);
  if (typeof window === 'undefined') return;
  try {
    [
      STAFF_SESSION_KEY,
      SERVER_STAFF_TOKEN_KEY,
      getEnvStorageKey('kenax_authenticated_role'),
      'kenax_current_staff',
      'kenax_authenticated_staff',
      'preview_kenax_current_staff',
      'preview_kenax_authenticated_staff',
      'kenax_admin_session',
      'preview_kenax_admin_session',
      'kenax_authenticated_role',
    ].forEach((k) => localStorage.removeItem(k));
  } catch {}
}

