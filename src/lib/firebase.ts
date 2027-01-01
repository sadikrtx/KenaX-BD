import {
  setLogLevel,
  doc,
  getDoc,
  getDocFromServer,
  collection,
  collectionGroup,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  runTransaction,
  serverTimestamp,
  Timestamp,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  setPersistence,
  browserLocalPersistence,
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  type User,
} from 'firebase/auth';
import { firebaseApp as app, db, auth, ACTIVE_FIREBASE_CONFIG } from './firebaseClient.ts';
import { safeSetLocalStorage, getIdbItem, setIdbItem, getAllIdbEntries } from './storage.ts';
import { getEnvCollectionName, getEnvApiHeaders, isPreviewEnvironment } from '../utils/envHelper.ts';
import {
  stripStaffSecrets,
  loadStaffSession,
  saveStaffSession,
  clearStaffSession,
  setServerStaffToken,
  getStaffAuthBearerToken,
} from './passwordHash.ts';
import type { Product, Order, OrderStatus, Category, SubCategoryItem, WebsiteSettings, OrderItem, HeroBannerItem, Review, Supplier, SourcingLocation, CustomerStaffNote, BrandRecord, BlockedIpEntry, IpBlockingRule, LandingPageRecord, IncompleteOrderRecord, CourierInvoiceRecord, Coupon } from '../types/index.ts';
import { isIncompleteOrderExpired } from './landingPageRouteUtils.ts';
import { normalizeBDPhoneNumber } from '../utils/phoneUtils.ts';
import { reconcileProductStockFields } from '../utils/stockUtils.ts';
import {
  normalizeStaffClaimLevel,
  meetsStaffFirebaseAccessLevel,
  type StaffFirebaseAccessLevel,
} from '../utils/adminListenerPermissions.ts';
import {
  buildAddressFromOrder,
  buildCustomerDeduplicationMigrationPlan,
  buildPhoneCustomerId,
  cleanCustomerEmail,
  getOrderCanonicalPhone,
  isPseudoStaffCustomerId,
  isRegisteredCustomerAccount,
  normalizePhoneKey,
  upsertCustomerForOrder,
  type CustomerMigrationPlan,
} from '../utils/customerPhoneIdentity.ts';
import {
  CHECKOUT_IP_BLOCKED_MESSAGE_BN,
  DEFAULT_IP_BLOCKING_RULES,
  ipToSafeDocKey,
  normalizeClientIp,
} from '../utils/ipBlockSystem.ts';
import { INITIAL_PRODUCTS, isDemoProductId } from '../data/initialProducts.ts';
import { IS_PRODUCTION_ENV, IS_TEST_ENV } from './appEnv.ts';
import {
  INITIAL_CATEGORIES,
  INITIAL_WEBSITE_SETTINGS,
  INITIAL_DELIVERY_ZONES,
  INITIAL_COUPONS,
} from '../data/initialSettings.ts';
import type {
  StaffUser,
  ActivityLog,
  ActivityLogRetentionDays,
  ActivityLogRetentionSettings,
  StockLog,
  AdminNotification,
  CustomerRecord,
  EmailLog,
  EmailTemplate,
  GmailAlertSettings,
  ExpenseRecord,
  OtherProfitRecord,
  SMSSettings,
  SMSLog,
  NewsletterSubscriber,
  VariantLibraryType,
  StaffPerformanceSettings,
  StaffPerformanceMemberConfig,
  StaffAttendanceRecord,
  StaffLeaveRequest,
} from '../types/index.ts';
import { isDemoOtherProfit } from '../types/index.ts';
import { DEFAULT_VARIANT_TYPES } from '../utils/variantSystem.ts';
import { NEUTRAL_PRODUCT_PLACEHOLDER } from '../utils/imageOptimizer.ts';

// Re-export centralized Firebase App, (default) Firestore, and Auth from ./firebaseClient.ts
export { app, db, auth };

// Set Firestore log level to silent early to prevent benign grpc/stream timeout noise
try {
  setLogLevel('silent');
} catch {}

// Filter benign internal Firestore idle stream recycling & fallback notices from polluting console
if (typeof window !== 'undefined') {
  const shouldSuppressFirestoreLog = (args: any[]): boolean => {
    try {
      const msg = args
        .map((a) => {
          if (a === null || a === undefined) return '';
          if (typeof a === 'string') return a;
          if (a instanceof Error) return a.message + ' ' + (a.stack || '');
          try {
            return JSON.stringify(a);
          } catch {
            return String(a);
          }
        })
        .join(' ');
      if (
        msg.includes('Disconnecting idle stream') ||
        msg.includes('Timed out waiting for new targets') ||
        msg.includes("RPC 'Listen' stream") ||
        msg.includes('GrpcConnection RPC') ||
        (msg.includes('@firebase/firestore') && msg.includes('CANCELLED'))
      ) {
        return true;
      }
    } catch {}
    return false;
  };

  const originalConsoleError = console.error;
  console.error = function (...args: any[]) {
    if (shouldSuppressFirestoreLog(args)) return;
    originalConsoleError.apply(console, args);
  };

  const originalConsoleWarn = console.warn;
  console.warn = function (...args: any[]) {
    if (shouldSuppressFirestoreLog(args)) return;
    originalConsoleWarn.apply(console, args);
  };
}

// Lightweight 60s TTL tombstone caches to prevent nested `getDocs(deleted*)` scans on every onSnapshot emit
const TOMBSTONE_CACHE_TTL_MS = 60_000;
let deletedProductsCache: { ids: string[]; fetchedAt: number } | null = null;
let deletedCategoriesCache: { ids: string[]; fetchedAt: number } | null = null;
let deletedCustomersCache: { ids: string[]; fetchedAt: number } | null = null;

async function getCachedDeletedProductIds(): Promise<string[]> {
  if (deletedProductsCache && Date.now() - deletedProductsCache.fetchedAt < TOMBSTONE_CACHE_TTL_MS) {
    return deletedProductsCache.ids;
  }
  const ids: string[] = [];
  try {
    const deletedSnap = await getDocs(collection(db, 'deletedProducts'));
    if (!deletedSnap.empty) deletedSnap.forEach((d) => ids.push(d.id));
  } catch {}
  deletedProductsCache = { ids: Array.from(new Set(ids)), fetchedAt: Date.now() };
  return deletedProductsCache.ids;
}

async function getCachedDeletedCategoryIds(): Promise<string[]> {
  if (deletedCategoriesCache && Date.now() - deletedCategoriesCache.fetchedAt < TOMBSTONE_CACHE_TTL_MS) {
    return deletedCategoriesCache.ids;
  }
  const ids: string[] = [];
  if (!isQuotaExceededFlag) {
    try {
      const deletedSnap = await getDocs(collection(db, 'deletedCategories'));
      if (!deletedSnap.empty) deletedSnap.forEach((d) => ids.push(d.id));
    } catch {}
  }
  deletedCategoriesCache = { ids: Array.from(new Set(ids)), fetchedAt: Date.now() };
  return deletedCategoriesCache.ids;
}

async function getCachedDeletedCustomerIds(envCollectionName?: string): Promise<string[]> {
  if (deletedCustomersCache && Date.now() - deletedCustomersCache.fetchedAt < TOMBSTONE_CACHE_TTL_MS) {
    return deletedCustomersCache.ids;
  }
  const ids: string[] = [];
  if (!isQuotaExceededFlag) {
    try {
      const deletedSnap = await getDocs(collection(db, envCollectionName || 'deletedCustomers'));
      if (deletedSnap && !deletedSnap.empty) deletedSnap.forEach((d) => ids.push(d.id));
    } catch {}
  }
  deletedCustomersCache = { ids: Array.from(new Set(ids)), fetchedAt: Date.now() };
  return deletedCustomersCache.ids;
}

// Auth is initialized and persisted in ./firebaseClient.ts and re-exported above.

/**
 * Race any async operation against an explicit deadline so stalled network streams
 * or non-responsive backend calls never leave checkout spinning indefinitely.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label = 'Operation'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * Waits for Firebase Auth persistence hydration (`auth.authStateReady()`) and returns
 * the authenticated Firebase User, or `null` if no Firebase Auth session is active.
 */
export async function waitForFirebaseAuthUser(timeoutMs = 2000): Promise<User | null> {
  if (!auth) return null;
  try {
    if (typeof (auth as any).authStateReady === 'function') {
      await Promise.race([
        (auth as any).authStateReady(),
        new Promise((resolve) => setTimeout(resolve, timeoutMs)),
      ]);
    }
  } catch {}
  return auth.currentUser || null;
}

/**
 * Resolves the caller's verified Firebase Auth staff tier (`super_admin` | `admin` | `manager` | `moderator`)
 * from server-minted custom claims (`staffId` + `role`) or verified bootstrap Super Admin email.
 * Returns `null` for customers, anonymous users, or sessions without staff claims.
 */
export async function resolveFirebaseStaffClaimLevel(
  user: User | null | undefined
): Promise<StaffFirebaseAccessLevel | null> {
  if (!user) return null;
  const emailLower = (user.email || '').trim().toLowerCase();
  if (emailLower === 'sadikrtx3060@gmail.com' && user.emailVerified) {
    return 'super_admin';
  }
  try {
    const tokenResult = await user.getIdTokenResult();
    const staffId =
      typeof tokenResult?.claims?.staffId === 'string'
        ? tokenResult.claims.staffId.trim()
        : '';
    const roleClaim =
      typeof tokenResult?.claims?.role === 'string'
        ? tokenResult.claims.role.trim().toLowerCase()
        : '';
    if (!staffId || !roleClaim) return null;
    return normalizeStaffClaimLevel(roleClaim);
  } catch {
    return null;
  }
}

/**
 * Checks whether the current Firebase Auth session meets the requested staff tier.
 */
export async function hasFirebaseStaffAccess(
  required: StaffFirebaseAccessLevel = 'moderator'
): Promise<boolean> {
  const fbUser = await waitForFirebaseAuthUser();
  if (!fbUser) return false;
  const actual = await resolveFirebaseStaffClaimLevel(fbUser);
  return meetsStaffFirebaseAccessLevel(actual, required);
}

/**
 * Attaches a protected Firestore real-time listener ONLY after Firebase Auth has resolved
 * and an authenticated user is present (and optionally meets `minStaffLevel`).
 * Automatically detaches on sign-out and re-attaches when auth state changes.
 */
export function subscribeWhenFirebaseAuthenticated(
  attach: (user: User) => Unsubscribe,
  options?: { minStaffLevel?: StaffFirebaseAccessLevel }
): Unsubscribe {
  if (!auth) return () => {};
  let innerUnsub: Unsubscribe | null = null;
  let disposed = false;
  let authEpoch = 0;

  const detachInner = () => {
    if (innerUnsub) {
      try {
        innerUnsub();
      } catch {}
      innerUnsub = null;
    }
  };

  const authUnsub = onAuthStateChanged(auth, async (user) => {
    const epoch = ++authEpoch;
    if (disposed) return;
    detachInner();
    if (!user) return;
    if (options?.minStaffLevel) {
      const level = await resolveFirebaseStaffClaimLevel(user);
      if (disposed || epoch !== authEpoch) return;
      if (!meetsStaffFirebaseAccessLevel(level, options.minStaffLevel)) return;
    }
    if (disposed || epoch !== authEpoch) return;
    try {
      innerUnsub = attach(user);
    } catch (err) {
      console.warn('[KenaX BD] Authenticated listener setup notice:', err);
    }
  });

  return () => {
    disposed = true;
    authEpoch += 1;
    try {
      authUnsub();
    } catch {}
    detachInner();
  };
}

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const;

export type OperationType = (typeof OperationType)[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Clear any legacy localStorage quota-lock flags that previously disabled Firestore network
export let isQuotaExceededFlag = false;
if (typeof window !== 'undefined') {
  try {
    localStorage.removeItem('kenax_quota_exceeded');
    localStorage.removeItem('preview_kenax_quota_exceeded');
  } catch {}
}

export function isQuotaExceededError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || err.name || '').toLowerCase();
  const msg = String(err.message || err.toString?.() || '');
  // Only true quota exhaustion counts — NEVER disable Firestore on permission-denied or transient errors
  return (
    code === 'resource-exhausted' ||
    code === '429' ||
    msg.includes('resource-exhausted') ||
    msg.includes('Quota limit exceeded') ||
    msg.includes('Quota exceeded') ||
    msg.includes('daily write units')
  );
}

export function markQuotaExceeded(err?: any) {
  // Log quota warning without permanently disconnecting Firestore across sessions
  console.warn('[KenaX BD] Firestore quota warning:', err?.message || err?.code || err);
}

/**
 * Normalize Firestore Timestamp fields into ISO strings so dates/times agree across devices & timezones
 * without breaking existing string-based UI sorting or formatting.
 */
export function normalizeFirestoreTimestampValue(val: any): string | undefined {
  if (!val) return undefined;
  if (typeof val === 'string') return val;
  if (val instanceof Timestamp || typeof val?.toDate === 'function') {
    try {
      return val.toDate().toISOString();
    } catch {
      return undefined;
    }
  }
  if (typeof val === 'object' && typeof val.seconds === 'number') {
    try {
      return new Date(val.seconds * 1000).toISOString();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function normalizeOrderRecord(raw: any, docId?: string): Order {
  const createdAt =
    normalizeFirestoreTimestampValue(raw?.createdAtServer) ||
    normalizeFirestoreTimestampValue(raw?.createdAt) ||
    new Date().toISOString();
  const updatedAt =
    normalizeFirestoreTimestampValue(raw?.updatedAtServer) ||
    normalizeFirestoreTimestampValue(raw?.updatedAt) ||
    createdAt;
  return {
    ...raw,
    id: raw?.id || docId || '',
    createdAt,
    updatedAt,
    isV2Order: true,
  } as Order;
}

/**
 * Generate a globally unique, sequential `KB-######` order number across ALL browsers and devices
 * using an atomic Cloud Firestore transaction on `system/orderCounter`.
 * Verifies the candidate order doc does not already exist to prevent collisions with migrated IDs.
 */
export async function generateNextOrderId(prefix: 'KB' | 'INC' = 'KB'): Promise<string> {
  const counterDocId = prefix === 'INC' ? 'incompleteOrderCounter' : 'orderCounter';
  const counterRef = doc(db, 'system', counterDocId);
  const baseStart = prefix === 'INC' ? 100000 : 404400;

  try {
    const nextNum = await runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      const current = snap.exists() ? Number(snap.data()?.current || baseStart) : baseStart;
      const safeCurrent = Number.isFinite(current) && current >= baseStart ? Math.floor(current) : baseStart;
      const next = safeCurrent + 1;

      tx.set(
        counterRef,
        {
          current: next,
          prefix,
          updatedAt: serverTimestamp(),
          updatedAtServer: serverTimestamp(),
        },
        { merge: true }
      );
      return next;
    });
    return `${prefix}-${String(nextNum).padStart(6, '0')}`;
  } catch (err) {
    console.warn('[KenaX BD] Firestore order counter transaction error:', err);
    throw err;
  }
}

// Test connection on boot according to skill guidelines
let _connectionTestStarted = false;
async function checkFirestoreRestReachable(): Promise<'ok' | 'config_error' | 'network_error'> {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      ACTIVE_FIREBASE_CONFIG.projectId
    )}/databases/(default)/documents/test/connection?key=${encodeURIComponent(
      ACTIVE_FIREBASE_CONFIG.apiKey
    )}`;
    const res = await fetch(url, { method: 'GET', cache: 'no-store' });
    // 200 (doc exists) or 404 (doc absent, e.g. uncreated /test/connection) or 403/permission-denied
    // confirm Firebase project & API endpoint are valid and reachable.
    if (res.status === 200 || res.status === 404) return 'ok';
    if (res.status === 400) return 'config_error';
    const bodyText = await res.text().catch(() => '');
    if (bodyText.includes('PERMISSION_DENIED')) return 'ok';
    return 'config_error';
  } catch {
    return 'network_error';
  }
}

export async function testConnection() {
  if (_connectionTestStarted) return;
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  _connectionTestStarted = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error: any) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      // Allow a brief wait in case WebChannel is finishing auto-detect long-polling negotiation
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        await new Promise((resolve) => setTimeout(resolve, 1800));
        try {
          await getDocFromServer(doc(db, 'test', 'connection'));
          return;
        } catch (retryErr: any) {
          if (retryErr instanceof Error && retryErr.message.includes('the client is offline')) {
            const restStatus = await checkFirestoreRestReachable();
            if (restStatus === 'ok') {
              console.warn('[KenaX BD] Firestore WebChannel stream is delayed; REST fallback is reachable.');
              return;
            }
            console.error('Please check your Firebase configuration.');
          }
          return;
        }
      }
      console.error('Please check your Firebase configuration.');
    } else if (String(error?.code || '').includes('permission-denied')) {
      console.warn('[KenaX BD] Firestore connection check permission notice:', error?.message);
    }
  }
}
testConnection();

// Helper to normalize phone numbers for robust matching (e.g. +88017XXXXXXXX -> 017XXXXXXXX)
export function normalizePhoneNumber(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('880') && digits.length === 13) {
    return digits.slice(2); // '017XXXXXXXX'
  }
  return digits;
}

// Helper to merge and deduplicate orders safely
export function mergeOrdersLists(existing: Order[], incoming: Order[]): Order[] {
  const map = new Map<string, Order>();

  const normalizeOrder = (o: Order): Order => {
    const rawStatus = (o.orderStatus || (o as any).status || 'Pending').toString().trim();
    const lower = rawStatus.toLowerCase();
    const normalizedStatus =
      lower === 'pending'
        ? 'Pending'
        : lower === 'confirmed'
        ? 'Confirmed'
        : lower === 'cancelled'
        ? 'Cancelled'
        : lower === 'delivered'
        ? 'Delivered'
        : lower === 'processing'
        ? 'Processing'
        : lower === 'shipped'
        ? 'Shipped'
        : rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1);

    return {
      ...o,
      orderStatus: normalizedStatus as OrderStatus,
      status: normalizedStatus as any,
      isV2Order: true,
    };
  };

  const isValidOrder = (o: Order) => {
    if (!o || !o.id) return false;
    return true;
  };

  // 1. Put existing
  (existing || []).forEach((o) => {
    if (o && isValidOrder(o)) map.set(o.id, normalizeOrder(o));
  });
  // 2. Put incoming (overwrites with fresher version if present)
  (incoming || []).forEach((o) => {
    if (o && isValidOrder(o)) {
      const prev = map.get(o.id);
      const normalizedIncoming = normalizeOrder(o);
      if (!prev) {
        map.set(o.id, normalizedIncoming);
      } else {
        // Compare updated timestamps if available
        const prevTime = new Date(prev.updatedAt || prev.createdAt || 0).getTime();
        const nextTime = new Date(o.updatedAt || o.createdAt || 0).getTime();
        if (nextTime >= prevTime) {
          map.set(o.id, { ...prev, ...normalizedIncoming });
        }
      }
    }
  });
  const result = Array.from(map.values());
  result.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  return result;
}

// Helper to merge and deduplicate cart items safely
export function mergeCartItems(local: OrderItem[] = [], remote: OrderItem[] = []): OrderItem[] {
  const map = new Map<string, OrderItem>();
  const getKey = (i: OrderItem) => `${i.productId}_${i.selectedSize || ''}_${i.selectedColor || ''}`;
  (remote || []).forEach((item) => {
    if (item && item.productId) map.set(getKey(item), { ...item });
  });
  (local || []).forEach((item) => {
    if (item && item.productId) {
      const key = getKey(item);
      if (map.has(key)) {
        const existing = map.get(key)!;
        map.set(key, { ...existing, quantity: Math.max(existing.quantity, item.quantity) });
      } else {
        map.set(key, { ...item });
      }
    }
  });
  return Array.from(map.values());
}

// Helper to merge and deduplicate wishlist items safely
export function mergeWishlist(local: Product[] = [], remote: Product[] = []): Product[] {
  const map = new Map<string, Product>();
  (remote || []).forEach((p) => {
    if (p && p.id) map.set(p.id, { ...p });
  });
  (local || []).forEach((p) => {
    if (p && p.id) map.set(p.id, { ...p });
  });
  return Array.from(map.values());
}

// Helper to merge and deduplicate customers lists safely without dropping valid guests or merging distinct phones by email
export function mergeCustomersLists(base: CustomerRecord[] = [], incoming: CustomerRecord[] = []): CustomerRecord[] {
  const byId = new Map<string, CustomerRecord>();

  const isExcludedPseudoCustomer = (cust: CustomerRecord) => {
    if (!cust || !cust.id) return true;
    if (isPseudoStaffCustomerId(cust.id)) return true;
    return false;
  };

  const upsertOne = (c: CustomerRecord) => {
    if (!c || isExcludedPseudoCustomer(c)) return;
    const normPhone = normalizePhoneKey(c.mobile || c.phone || c.normalizedPhone);
    const isReg = isRegisteredCustomerAccount(c);
    const normalized: CustomerRecord = {
      ...c,
      mobile: normPhone || c.mobile || '',
      phone: normPhone || c.phone || c.mobile || '',
      normalizedPhone: normPhone || c.normalizedPhone || '',
      customerType: isReg ? 'registered' : 'guest',
      isGuest: !isReg,
      isGuestAccount: !isReg,
      isV2Account: true,
    };

    const existing = byId.get(normalized.id);
    if (existing) {
      const mergedReg = isRegisteredCustomerAccount(existing) || isReg;
      byId.set(normalized.id, {
        ...existing,
        ...normalized,
        customerType: mergedReg ? 'registered' : 'guest',
        isGuest: !mergedReg,
        isGuestAccount: !mergedReg,
        orderIds: Array.from(new Set([...(existing.orderIds || []), ...(normalized.orderIds || [])])),
      });
    } else {
      byId.set(normalized.id, normalized);
    }
  };

  (base || []).forEach(upsertOne);
  (incoming || []).forEach(upsertOne);

  const result = Array.from(byId.values());
  result.sort(
    (a, b) =>
      new Date(b.updatedAt || b.registeredAt || b.createdAt || 0).getTime() -
      new Date(a.updatedAt || a.registeredAt || a.createdAt || 0).getTime()
  );
  return result;
}

// Helper to merge and deduplicate categories safely so all store categories always show
export function mergeCategoriesLists(
  baseList: Category[] = [],
  incomingList: Category[] = [],
  explicitDeletedSet?: Set<string>
): Category[] {
  const map = new Map<string, Category>();
  const deletedIds = new Set<string>(explicitDeletedSet ? Array.from(explicitDeletedSet) : []);

  // 1. Add base categories ONLY when explicitly passed (never inject hardcoded seed categories)
  (baseList || []).forEach((c) => {
    if (c && c.id && !deletedIds.has(c.id)) {
      map.set(c.id, { ...c });
    }
  });

  // 2. Add or update incoming categories (from Firestore or local cache) - User edits take full priority
  (incomingList || []).forEach((c) => {
    if (c && c.id && !deletedIds.has(c.id)) {
      const normalizedSubs: SubCategoryItem[] = (c.subcategories || []).map((subItem: any, sIdx: number) => {
        if (typeof subItem === 'string') {
          return {
            id: `sub-${c.id}-${sIdx}`,
            name: subItem,
            icon: 'Layers',
            subSubcategories: [],
          };
        }
        return {
          ...subItem,
          id: subItem.id || `sub-${c.id}-${sIdx}`,
          name: subItem.name || '',
          icon: subItem.icon || 'Layers',
          subSubcategories: Array.isArray(subItem.subSubcategories) ? subItem.subSubcategories : [],
          children: Array.isArray(subItem.children) ? subItem.children : undefined,
        };
      });

      const existing = map.get(c.id);
      map.set(c.id, {
        ...(existing || {}),
        ...c,
        subcategories: normalizedSubs,
      });
    }
  });

  const list = Array.from(map.values());
  list.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
  return list;
}

// Helper to process and preserve high-performance, crystal-clear base64 data URLs without quality loss
export function compressImage(input: File | string, maxWidth = 2560, maxHeight = 2560, quality = 0.95): Promise<string> {
  return new Promise((resolve) => {
    if (!input) {
      resolve('');
      return;
    }

    const processDataUrl = (dataUrl: string) => {
      if (!dataUrl || !dataUrl.startsWith('data:image')) {
        resolve(dataUrl || '');
        return;
      }

      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        // Only scale down if image exceeds ultra-HD 2560px dimensions
        if (width > maxWidth || height > maxHeight) {
          if (width > height) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }

        // Enable high-quality smoothing algorithms for sharp edges and color precision
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        // Convert to high-fidelity JPEG maintaining maximum clarity
        const compressed = canvas.toDataURL('image/jpeg', quality);
        resolve(compressed);
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    };

    if (typeof input === 'string') {
      processDataUrl(input);
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const result = (e.target?.result as string) || '';
      processDataUrl(result);
    };
    reader.onerror = () => resolve('');
    reader.readAsDataURL(input);
  });
}

// Helper to merge and deduplicate products safely without losing any products
export function mergeProductsLists(
  baseList?: Product[],
  incomingList: Product[] = [],
  explicitDeletedSet?: Set<string>
): Product[] {
  const effectiveBase = baseList !== undefined ? baseList : [];
  const map = new Map<string, Product>();
  const deletedIds = new Set<string>(explicitDeletedSet ? Array.from(explicitDeletedSet) : []);

  const isProduction = IS_PRODUCTION_ENV || !isPreviewEnvironment();

  // 1. Add base products if not explicitly deleted
  (effectiveBase || []).forEach((p) => {
    if (p && p.id && !deletedIds.has(p.id)) {
      if (isProduction && isDemoProductId(p.id)) return; // Strictly isolate demo products from production website
      map.set(p.id, { ...p });
    }
  });

  // 2. Add or update incoming products (from Firestore, Cloud SQL, or local cache)
  (incomingList || []).forEach((p) => {
    if (p && p.id && !deletedIds.has(p.id)) {
      if (isProduction && isDemoProductId(p.id)) return; // Strictly isolate demo products from production website
      const existing = map.get(p.id);
      if (!existing) {
        map.set(p.id, { ...p });
      } else {
        const prevTime = new Date(existing.updatedAt || existing.createdAt || '2000-01-01').getTime();
        const nextTime = new Date(p.updatedAt || p.createdAt || '2000-01-01').getTime();
        const validPrev = isNaN(prevTime) ? 0 : prevTime;
        const validNext = isNaN(nextTime) ? 0 : nextTime;

        // When incoming p is newer or has updatedAt, p is the authoritative product state.
        // We set p directly so deleted fields (like cleared videoUrl, deleted sizes/colors) are not resurrected from existing.
        if (validNext >= validPrev || (!existing.updatedAt && p.updatedAt)) {
          map.set(p.id, { ...p });
        } else {
          map.set(p.id, { ...existing });
        }
      }
    }
  });

  return Array.from(map.values());
}

// Clean any legacy demo items from visitor's per-browser cart/wishlist only (never mutates shared Firestore on anonymous boot)
export function purgeDemoProducts() {
  if (typeof window === 'undefined' || isPreviewEnvironment()) return;
  try {
    const isDemo = (id: string) => isDemoProductId(id);

    // 1. Clean visitor cart
    const rawCart = localStorage.getItem('kenax_cart');
    if (rawCart) {
      const parsed = JSON.parse(rawCart);
      if (Array.isArray(parsed)) {
        const filtered = parsed.filter((item: any) => item && !isDemo(item.productId));
        safeSetLocalStorage('kenax_cart', JSON.stringify(filtered));
      }
    }

    // 2. Clean visitor wishlist
    const rawWish = localStorage.getItem('kenax_wishlist');
    if (rawWish) {
      const parsed = JSON.parse(rawWish);
      if (Array.isArray(parsed)) {
        const filtered = parsed.filter((p: any) => p && !isDemo(p.id || p.productId));
        safeSetLocalStorage('kenax_wishlist', JSON.stringify(filtered));
      }
    }
  } catch (err) {
    if (isQuotaExceededError(err)) markQuotaExceeded(err);
  }
}
purgeDemoProducts();

// Explicit owner-triggered TEST-ONLY catalog seeding.
// HARD GUARD: NEVER runs in production and NEVER auto-seeds unless explicitly triggered (force === true) in TEST mode.
export async function seedAllDataToFirestore(force = false): Promise<{ success: boolean; message: string }> {
  if (IS_PRODUCTION_ENV || !IS_TEST_ENV || !isPreviewEnvironment()) {
    return {
      success: false,
      message: 'Production এনভায়রনমেন্টে টেস্ট/সিড ডেটা লোড করা নিষিদ্ধ।',
    };
  }
  if (!force) {
    return {
      success: false,
      message: 'অটো-সিড নিষ্ক্রিয় করা হয়েছে। শুধুমাত্র TEST মোডে ম্যানুয়াল বাটন থেকে সিড করা যাবে।',
    };
  }
  try {
    const fbUser = await waitForFirebaseAuthUser();
    if (!fbUser) {
      return { success: false, message: 'Firebase Auth session not active; skipped Firestore seeding.' };
    }

    // 1. Seed TEST Products ONLY when Firestore products collection is empty
    const existingSnap = await getDocs(query(collection(db, 'products'), limit(1)));
    let seededProductsCount = 0;
    if (existingSnap.empty) {
      const deletedSet = new Set<string>(await getCachedDeletedProductIds());
      for (const product of INITIAL_PRODUCTS) {
        if (deletedSet.has(product.id)) continue;
        await setDoc(doc(db, 'products', product.id), {
          ...cleanFirestoreData(product),
          updatedAtServer: serverTimestamp(),
        }, { merge: true });
        seededProductsCount += 1;
      }
    }

    // 2. Seed TEST Categories ONLY if empty
    const catSnap = await getDocs(query(collection(db, 'categories'), limit(1)));
    if (catSnap.empty) {
      for (const cat of INITIAL_CATEGORIES) {
        await setDoc(doc(db, 'categories', cat.id), cleanFirestoreData(cat), { merge: true });
      }
    }

    // 3. Seed Website Settings ONLY if missing
    const settingsRef = doc(db, 'websiteSettings', INITIAL_WEBSITE_SETTINGS.id);
    const settingsDoc = await getDoc(settingsRef);
    if (!settingsDoc.exists()) {
      await setDoc(settingsRef, cleanFirestoreData(INITIAL_WEBSITE_SETTINGS), { merge: true });
    }

    // 4. Seed TEST Delivery Zones & Coupons ONLY if empty
    const zonesSnap = await getDocs(query(collection(db, 'deliveryZones'), limit(1)));
    if (zonesSnap.empty) {
      for (const zone of INITIAL_DELIVERY_ZONES) {
        await setDoc(doc(db, 'deliveryZones', zone.id), cleanFirestoreData(zone), { merge: true });
      }
    }

    const couponsSnap = await getDocs(query(collection(db, 'coupons'), limit(1)));
    if (couponsSnap.empty) {
      for (const coupon of INITIAL_COUPONS) {
        await setDoc(doc(db, 'coupons', coupon.id), cleanFirestoreData(coupon), { merge: true });
      }
    }

    // 5. Ensure owner Super Admin doc exists
    await ensureInitialStaffSeeded();

    await setDoc(doc(db, 'system', 'seedInfo'), { seeded: true, seededAt: new Date().toISOString(), env: 'test' }, { merge: true });

    return {
      success: true,
      message: `TEST ডেটাবেসে ${seededProductsCount}টি টেস্ট পণ্য লোড হয়েছে।`,
    };
  } catch (error: any) {
    console.error('[KenaX BD] Cloud Firestore TEST seeding error:', error);
    return {
      success: false,
      message: error?.message || 'TEST ডেটা লোড করতে সমস্যা হয়েছে।',
    };
  }
}

// Memory cache for resolved image media strings
const imageMediaMemoryCache = new Map<string, string>();
// Memory cache for resolved uploaded product video media strings
const videoMediaMemoryCache = new Map<string, string>();

// Preload any key media into memory cache asynchronously from IndexedDB
if (typeof window !== 'undefined') {
  try {
    // Also warm up imageMediaMemoryCache from localStorage keys
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('kenax_img_media_')) {
        const id = k.replace('kenax_img_media_', '');
        const val = localStorage.getItem(k);
        if (val && val.startsWith('data:image')) {
          imageMediaMemoryCache.set(id, val);
        }
      }
    }
  } catch {}
}


// v34 media-sync: staff-session admin has no Firebase user, client Firestore
// media writes were permission-denied silently -> dead media:// refs.
// Route through Worker (TEST service account); surface failure honestly.
// v40: failure was invisible (boolean swallow, console only) so a failed /
// never-started POST looked like success. Now: visible status toast with
// found/synced/failed counts + real HTTP/error, retry button (force re-sync),
// 0-found warning (wrong browser/profile/storage), per-item timeout.
const MEDIA_SYNC_URL = 'https://kenax-bd.sadikrtx3060.workers.dev/api/admin/media-sync';
type MediaSyncResult = { ok: boolean; error?: string };
async function syncMediaViaWorker(mediaId: string, base64Data: string): Promise<MediaSyncResult> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 90000) : null;
  try {
    const r = await fetch(MEDIA_SYNC_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ mediaId, data: base64Data }] }), signal: ctrl?.signal });
    const d: any = await r.json().catch(() => null);
    if (r.ok && d?.ok) return { ok: true };
    const detail = d?.results?.[0]?.error || d?.error || '';
    return { ok: false, error: `HTTP ${r.status}${detail ? ' ' + detail : ''}` };
  } catch (e: any) {
    return { ok: false, error: e?.name === 'AbortError' ? 'timeout 90s' : String(e?.message || 'network error') };
  } finally { if (timer) clearTimeout(timer); }
}
function showMediaSyncToast(text: string, kind: 'info' | 'ok' | 'error', onRetry?: () => void) {
  if (typeof document === 'undefined') return;
  let el = document.getElementById('kenax-media-sync-toast');
  if (!el) {
    el = document.createElement('div'); el.id = 'kenax-media-sync-toast';
    el.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:2147483647;max-width:min(92vw,420px);padding:12px 14px;border-radius:14px;font:14px/1.5 system-ui,sans-serif;color:#fff;box-shadow:0 10px 30px rgba(0,0,0,.35);display:flex;gap:10px;align-items:center';
    document.body.appendChild(el);
  }
  el.style.background = kind === 'ok' ? '#15803d' : kind === 'error' ? '#b91c1c' : '#1f2937';
  el.textContent = '';
  const span = document.createElement('span'); span.textContent = text; el.appendChild(span);
  if (onRetry) {
    const b = document.createElement('button'); b.textContent = 'আবার চেষ্টা';
    b.style.cssText = 'flex:none;background:#fff;color:#111;border:0;border-radius:9px;padding:6px 10px;font-weight:700;cursor:pointer';
    b.onclick = () => { el?.remove(); onRetry(); }; el.appendChild(b);
  }
  if (kind === 'ok') setTimeout(() => el?.remove(), 8000);
}
let _mediaAutoSyncRunning = false;
export async function autoSyncIndexedDbMedia(force = false): Promise<void> {
  if (_mediaAutoSyncRunning || typeof window === 'undefined') return;
  if (!['gen-lang-client-0077501500.web.app','localhost','127.0.0.1'].includes(window.location.hostname)) return;
  _mediaAutoSyncRunning = true;
  try {
    const doneKey = 'kenax_media_synced_v39';
    const done = new Set<string>(force ? [] : JSON.parse(localStorage.getItem(doneKey) || '[]'));
    const byId = new Map<string, string>();
    let idbCount = 0, lsCount = 0;
    try { for (const e of await getAllIdbEntries()) { const v = typeof e?.value === 'string' ? e.value : ''; if (String(e?.key||'').startsWith('kenax_img_media_') && v.startsWith('data:image') && v.length !== 13075) { byId.set(String(e.key).replace('kenax_img_media_',''), v); idbCount++; } } } catch {}
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); const v = k ? localStorage.getItem(k) : ''; if (k && k.startsWith('kenax_img_media_') && v && v.startsWith('data:image') && v.length !== 13075) { byId.set(k.replace('kenax_img_media_',''), v); lsCount++; } } } catch {}
    try { for (const [id, v] of imageMediaMemoryCache.entries()) { if (v && v.startsWith('data:image') && v.length !== 13075) byId.set(id, v); } } catch {}
    const pendingIds = [...byId.keys()].filter(id => !done.has(id));
    console.info('[KenaX BD] media sync v40 found', byId.size, 'idb', idbCount, 'localStorage', lsCount, 'pending', pendingIds.length);
    if (!byId.size) {
      showMediaSyncToast('ছবি sync: এই browser-এ কোনো product ছবি পাওয়া যায়নি (0)। যে browser/profile-এ ছবি upload করেছিলেন, সেই TEST admin খুলুন।', 'error', () => autoSyncIndexedDbMedia(true));
      return;
    }
    if (!pendingIds.length) {
      showMediaSyncToast(`ছবি sync সম্পন্ন: ${byId.size}টি ছবি server-এ আছে।`, 'ok');
      return;
    }
    let okCount = 0; const errors: string[] = [];
    for (let i = 0; i < pendingIds.length; i++) {
      const id = pendingIds[i];
      showMediaSyncToast(`ছবি sync চলছে… ${i + 1}/${pendingIds.length} (মোট ${byId.size}টি পাওয়া গেছে)`, 'info');
      const res = await syncMediaViaWorker(id, byId.get(id)!);
      if (res.ok) { okCount++; done.add(id); try { localStorage.setItem(doneKey, JSON.stringify([...done])); } catch {} }
      else errors.push(`${id}: ${res.error}`);
    }
    if (errors.length) {
      console.warn('[KenaX BD] media sync v40 failures', errors);
      showMediaSyncToast(`ছবি sync ব্যর্থ: ${okCount}টি হয়েছে, ${errors.length}টি হয়নি। ${errors[0]}`, 'error', () => autoSyncIndexedDbMedia(true));
    } else {
      showMediaSyncToast(`ছবি sync সম্পন্ন: ${okCount}টি ছবি server-এ উঠেছে। এখন Messenger-এ test করুন।`, 'ok');
    }
  } catch (err: any) {
    console.warn('[KenaX BD] media sync v40 failed', err);
    showMediaSyncToast(`ছবি sync ব্যর্থ: ${String(err?.message || err)}`, 'error', () => autoSyncIndexedDbMedia(true));
  } finally { _mediaAutoSyncRunning = false; }
}
if (typeof window !== 'undefined') setTimeout(() => { autoSyncIndexedDbMedia(); }, 1500);

// Helper to save 100% original base64 image data to Firestore (chunked into 600KB pieces if >600KB)
export async function saveOriginalImageMedia(mediaId: string, base64Data: string): Promise<string> {
  if (!base64Data || !base64Data.startsWith('data:image')) {
    return base64Data;
  }

  // 1. In-memory cache
  imageMediaMemoryCache.set(mediaId, base64Data);

  // 2. High-capacity IndexedDB storage (Multi-GB capability, unaffected by localStorage quotas)
  try {
    await setIdbItem(`kenax_img_media_${mediaId}`, base64Data);
  } catch {}

  const CHUNK_SIZE = 600000; // ~600KB
  if (base64Data.length <= CHUNK_SIZE) {
    try {
      await setDoc(doc(db, getEnvCollectionName('productImageMedia'), mediaId), {
        id: mediaId,
        data: base64Data,
        isChunked: false,
        updatedAt: new Date().toISOString(),
      });
      return `media://productImageMedia/${mediaId}`;
    } catch (err) {
      if ((await syncMediaViaWorker(mediaId, base64Data)).ok) return `media://productImageMedia/${mediaId}`;
      console.error('[KenaX BD] Image media save FAILED (Firestore + Worker):', err);
      throw new Error('ছবি server-এ save হয়নি — আবার চেষ্টা করুন');
    }
  }

  // Chunked upload for heavy/4K high-res images (> 600KB base64)
  const totalChunks = Math.ceil(base64Data.length / CHUNK_SIZE);
  try {
    const metaRef = doc(db, getEnvCollectionName('productImageMedia'), mediaId);
    await setDoc(metaRef, {
      id: mediaId,
      isChunked: true,
      totalChunks,
      length: base64Data.length,
      updatedAt: new Date().toISOString(),
    });

    for (let i = 0; i < totalChunks; i++) {
      const chunkStr = base64Data.substring(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      const chunkRef = doc(db, getEnvCollectionName('productImageMedia'), mediaId, 'chunks', `chunk_${i}`);
      await setDoc(chunkRef, {
        index: i,
        data: chunkStr,
      });
    }
    return `media://productImageMedia/${mediaId}`;
  } catch (err) {
    if ((await syncMediaViaWorker(mediaId, base64Data)).ok) return `media://productImageMedia/${mediaId}`;
    console.error('[KenaX BD] Chunked image media save FAILED (Firestore + Worker):', err);
    throw new Error('ছবি server-এ save হয়নি — আবার চেষ্টা করুন');
  }
}

// Helper to synchronously get resolved image media if already cached in memory or localStorage
export function getSynchronouslyResolvedMedia(mediaUrl: string): string | null {
  if (!mediaUrl || typeof mediaUrl !== 'string' || !mediaUrl.startsWith('media://')) {
    return mediaUrl || null;
  }
  const mediaId = mediaUrl.replace('media://productImageMedia/', '').replace('media://', '');
  if (imageMediaMemoryCache.has(mediaId)) {
    return imageMediaMemoryCache.get(mediaId)!;
  }
  try {
    const cached = localStorage.getItem(`kenax_img_media_${mediaId}`);
    if (cached) {
      imageMediaMemoryCache.set(mediaId, cached);
      return cached;
    }
  } catch {}
  return null;
}

// Helper to resolve a media reference e.g. "media://productImageMedia/{mediaId}" or "media://{mediaId}" to 100% original base64
export async function resolveOriginalImageMedia(mediaUrl: string, productId?: string): Promise<string> {
  if (!mediaUrl || typeof mediaUrl !== 'string' || !mediaUrl.startsWith('media://')) {
    return mediaUrl || NEUTRAL_PRODUCT_PLACEHOLDER;
  }

  const mediaId = mediaUrl.replace('media://productImageMedia/', '').replace('media://', '');

  // 1. Memory Cache
  if (imageMediaMemoryCache.has(mediaId)) {
    return imageMediaMemoryCache.get(mediaId)!;
  }

  // 2. LocalStorage Cache
  try {
    const cached = localStorage.getItem(`kenax_img_media_${mediaId}`);
    if (cached && cached.startsWith('data:image')) {
      imageMediaMemoryCache.set(mediaId, cached);
      return cached;
    }
  } catch {}

  // 3. IndexedDB Cache (High capacity client-side storage)
  try {
    const idbCached = await getIdbItem(`kenax_img_media_${mediaId}`);
    if (idbCached && idbCached.startsWith('data:image')) {
      imageMediaMemoryCache.set(mediaId, idbCached);
      return idbCached;
    }
  } catch {}

  // 4. Firestore Cloud Fetch
  if (!isQuotaExceededFlag) {
    try {
      const docRef = doc(db, getEnvCollectionName('productImageMedia'), mediaId);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const data = snap.data();
        let fullBase64 = '';
        if (!data.isChunked) {
          fullBase64 = data.data || '';
        } else {
          const totalChunks = data.totalChunks || 0;
          const chunks: string[] = [];
          for (let i = 0; i < totalChunks; i++) {
            const chunkRef = doc(db, getEnvCollectionName('productImageMedia'), mediaId, 'chunks', `chunk_${i}`);
            const chunkSnap = await getDoc(chunkRef);
            if (chunkSnap.exists()) {
              chunks.push(chunkSnap.data().data || '');
            }
          }
          fullBase64 = chunks.join('');
        }

        if (fullBase64) {
          imageMediaMemoryCache.set(mediaId, fullBase64);
          try {
            setIdbItem(`kenax_img_media_${mediaId}`, fullBase64);
          } catch {}
          return fullBase64;
        }
      }
    } catch (err) {
      console.warn(`[KenaX BD] Failed to fetch image media ${mediaId} from Firestore:`, err);
    }
  }

  // 5. Ultimate Fallback: return neutral placeholder
  return NEUTRAL_PRODUCT_PLACEHOLDER;
}

// Helper to store uploaded product videos in chunked Firestore docs + IndexedDB (never bloats product doc > 1MB)
export async function saveProductVideoMedia(mediaId: string, base64Data: string): Promise<string> {
  if (!base64Data || !base64Data.startsWith('data:video')) {
    return base64Data;
  }

  videoMediaMemoryCache.set(mediaId, base64Data);
  try {
    await setIdbItem(`kenax_vid_media_${mediaId}`, base64Data);
  } catch {}

  const CHUNK_SIZE = 600000;
  const colName = getEnvCollectionName('productVideoMedia');
  if (base64Data.length <= CHUNK_SIZE) {
    try {
      await setDoc(doc(db, colName, mediaId), {
        id: mediaId,
        data: base64Data,
        isChunked: false,
        updatedAt: new Date().toISOString(),
      });
      return `media://productVideoMedia/${mediaId}`;
    } catch (err) {
      console.warn('[KenaX BD] Error saving product video media to Firestore:', err);
      return `media://productVideoMedia/${mediaId}`;
    }
  }

  const totalChunks = Math.ceil(base64Data.length / CHUNK_SIZE);
  try {
    const metaRef = doc(db, colName, mediaId);
    await setDoc(metaRef, {
      id: mediaId,
      isChunked: true,
      totalChunks,
      length: base64Data.length,
      updatedAt: new Date().toISOString(),
    });

    for (let i = 0; i < totalChunks; i++) {
      const chunkStr = base64Data.substring(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      const chunkRef = doc(db, colName, mediaId, 'chunks', `chunk_${i}`);
      await setDoc(chunkRef, {
        index: i,
        data: chunkStr,
      });
    }
    return `media://productVideoMedia/${mediaId}`;
  } catch (err) {
    console.warn('[KenaX BD] Error saving chunked product video media to Firestore:', err);
    return `media://productVideoMedia/${mediaId}`;
  }
}

export function getSynchronouslyResolvedVideoMedia(mediaUrl: string): string | null {
  if (!mediaUrl || typeof mediaUrl !== 'string' || !mediaUrl.startsWith('media://productVideoMedia/')) {
    return mediaUrl || null;
  }
  const mediaId = mediaUrl.replace('media://productVideoMedia/', '').trim();
  return videoMediaMemoryCache.get(mediaId) || null;
}

export async function resolveProductVideoMedia(mediaUrl: string): Promise<string> {
  if (!mediaUrl || typeof mediaUrl !== 'string' || !mediaUrl.startsWith('media://productVideoMedia/')) {
    return mediaUrl || '';
  }

  const mediaId = mediaUrl.replace('media://productVideoMedia/', '').trim();
  if (!mediaId) return '';

  if (videoMediaMemoryCache.has(mediaId)) {
    return videoMediaMemoryCache.get(mediaId)!;
  }

  try {
    const idbCached = await getIdbItem(`kenax_vid_media_${mediaId}`);
    if (idbCached && idbCached.startsWith('data:video')) {
      videoMediaMemoryCache.set(mediaId, idbCached);
      return idbCached;
    }
  } catch {}

  if (!isQuotaExceededFlag) {
    try {
      const colName = getEnvCollectionName('productVideoMedia');
      const docRef = doc(db, colName, mediaId);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const data = snap.data();
        let fullBase64 = '';
        if (!data.isChunked) {
          fullBase64 = data.data || '';
        } else {
          const totalChunks = data.totalChunks || 0;
          const chunkPromises = [];
          for (let i = 0; i < totalChunks; i++) {
            chunkPromises.push(getDoc(doc(db, colName, mediaId, 'chunks', `chunk_${i}`)));
          }
          const chunkSnaps = await Promise.all(chunkPromises);
          fullBase64 = chunkSnaps.map((c) => (c.exists() ? c.data().data || '' : '')).join('');
        }
        if (fullBase64) {
          videoMediaMemoryCache.set(mediaId, fullBase64);
          try {
            setIdbItem(`kenax_vid_media_${mediaId}`, fullBase64);
          } catch {}
          return fullBase64;
        }
      }
    } catch (err) {
      console.warn(`[KenaX BD] Failed to fetch product video media ${mediaId} from Firestore:`, err);
    }
  }

  return '';
}

// Synchronously swap any already-cached media:// URLs so UI can render in 0ms without awaiting Firestore
export function applySyncCachedProductImages(product: Product): Product {
  if (!product) return product;
  let changed = false;

  const images = Array.isArray(product.images)
    ? product.images.map((img) => {
        if (typeof img === 'string' && img.startsWith('media://')) {
          const cached = getSynchronouslyResolvedMedia(img);
          if (cached) {
            changed = true;
            return cached;
          }
        }
        return img;
      })
    : product.images;

  const colors = Array.isArray(product.colors)
    ? product.colors.map((c) => {
        if (c?.imageUrl && c.imageUrl.startsWith('media://')) {
          const cached = getSynchronouslyResolvedMedia(c.imageUrl);
          if (cached) {
            changed = true;
            return { ...c, imageUrl: cached };
          }
        }
        return c;
      })
    : product.colors;

  return changed ? { ...product, images, colors } : product;
}

// Fast catalog-list resolver: resolves ONLY the primary thumbnail (images[0]) so grids paint rapidly
// Full gallery images (images[1..N] & color swatches) resolve on demand when opening ProductPageView / Editor.
export async function resolveProductPrimaryThumbnail(product: Product): Promise<Product> {
  if (!product) return product;
  const syncProduct = applySyncCachedProductImages(product);
  const firstImg = Array.isArray(syncProduct.images) ? syncProduct.images[0] : undefined;
  if (typeof firstImg === 'string' && firstImg.startsWith('media://')) {
    const resolvedFirst = await resolveOriginalImageMedia(firstImg, syncProduct.id);
    if (resolvedFirst && resolvedFirst !== firstImg) {
      const nextImages = [...(syncProduct.images || [])];
      nextImages[0] = resolvedFirst;
      return { ...syncProduct, images: nextImages };
    }
  }
  return syncProduct;
}

// Batch resolve all media URLs in a product object (used on Product Page / Landing Page / Product Editor)
export async function resolveProductOriginalImages(product: Product): Promise<Product> {
  if (!product) return product;

  let resolvedImages = product.images;
  if (Array.isArray(product.images)) {
    resolvedImages = await Promise.all(
      product.images.map(async (img) => {
        if (typeof img === 'string' && img.startsWith('media://')) {
          return await resolveOriginalImageMedia(img, product.id);
        }
        return img || NEUTRAL_PRODUCT_PLACEHOLDER;
      })
    );
  }

  let resolvedColors = product.colors;
  if (Array.isArray(product.colors)) {
    resolvedColors = await Promise.all(
      product.colors.map(async (c) => {
        if (c.imageUrl && c.imageUrl.startsWith('media://')) {
          const resolvedUrl = await resolveOriginalImageMedia(c.imageUrl, product.id);
          return { ...c, imageUrl: resolvedUrl };
        }
        return c;
      })
    );
  }

  return {
    ...product,
    images: resolvedImages,
    colors: resolvedColors,
  };
}

export async function fetchServerProducts(): Promise<Product[]> {
  try {
    const res = await fetch('/api/products', { headers: getEnvApiHeaders() });
    if (res.ok) {
      const serverProducts = await res.json();
      if (Array.isArray(serverProducts) && serverProducts.length > 0) {
        return serverProducts;
      }
    }
  } catch (e) {
    console.warn('[KenaX BD] Could not fetch products from server /api/products:', e);
  }
  return [];
}

export async function fetchServerDeletedIds(): Promise<string[]> {
  try {
    const res = await fetch('/api/products/deleted-ids', { headers: getEnvApiHeaders() });
    if (res.ok) {
      const ids = await res.json();
      if (Array.isArray(ids)) return ids;
    }
  } catch (e) {}
  return [];
}

function dedupeRecordsById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (!item || !item.id) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

// Fetch products directly from Cloud Firestore (Single Source of Truth)
export async function getProductsFromDB(): Promise<Product[]> {
  const firestoreItems: Product[] = [];
  let deletedSet = new Set<string>(deletedProductsCache?.ids || []);
  try {
    const colRef = collection(db, 'products');
    const [snapshot, firestoreDeletedIds] = await Promise.all([
      getDocs(colRef),
      getCachedDeletedProductIds().catch(() => deletedProductsCache?.ids || []),
    ]);
    deletedSet = new Set<string>(firestoreDeletedIds);
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as Product;
      const id = data?.id || docSnap.id;
      if (data && id && !deletedSet.has(id)) {
        firestoreItems.push(applySyncCachedProductImages({ ...data, id }));
      }
    });
  } catch (err) {
    console.error('[KenaX BD] Firestore getProductsFromDB error:', err);
    throw err;
  }

  const dedupedItems = dedupeRecordsById(firestoreItems);

  // Honest empty state: empty Firestore products collection MUST return [] in BOTH production and test.
  // Never auto-seed or inject bundled INITIAL_PRODUCTS on read.
  if (dedupedItems.length === 0) {
    return [];
  }

  const resolved = await Promise.all(dedupedItems.map((p) => resolveProductPrimaryThumbnail(p)));
  return resolved.sort(
    (a, b) => new Date(b.createdAt || b.updatedAt || 0).getTime() - new Date(a.createdAt || a.updatedAt || 0).getTime()
  );
}

// Save or Update Product directly in Cloud Firestore
export async function saveProductToDB(product: Product): Promise<void> {
  const productId = product.id;
  if (!productId) return;

  // Process images: preserve high quality base64 directly or chunk if large
  let cloudImages = product.images || [];
  if (Array.isArray(product.images)) {
    cloudImages = await Promise.all(
      product.images.map(async (img, idx) => {
        if (!img) return '';
        if (typeof img === 'string' && img.startsWith('data:image')) {
          const highRes = await compressImage(img, 2048, 2048, 0.94);
          if (highRes.length < 450000) {
            return highRes;
          }
          const mediaId = `img_${productId}_${idx}_${Math.random().toString(36).substring(2, 7)}`;
          return await saveOriginalImageMedia(mediaId, highRes);
        }
        return img;
      })
    );
  }

  let cloudColors = product.colors;
  if (Array.isArray(product.colors)) {
    cloudColors = await Promise.all(
      product.colors.map(async (color, idx) => {
        if (color.imageUrl && color.imageUrl.startsWith('data:image')) {
          const highRes = await compressImage(color.imageUrl, 2048, 2048, 0.94);
          if (highRes.length < 450000) {
            return { ...color, imageUrl: highRes };
          }
          const mediaId = `img_${productId}_color_${idx}_${Math.random().toString(36).substring(2, 7)}`;
          const mediaUrl = await saveOriginalImageMedia(mediaId, highRes);
          return { ...color, imageUrl: mediaUrl };
        }
        return color;
      })
    );
  }

  let cloudVideoUrl = product.videoUrl;
  let cloudVideoSourceType = product.videoSourceType;
  if (typeof cloudVideoUrl === 'string' && cloudVideoUrl.startsWith('data:video')) {
    const vidMediaId = `vid_${productId}_${Math.random().toString(36).substring(2, 7)}`;
    cloudVideoUrl = await saveProductVideoMedia(vidMediaId, cloudVideoUrl);
    if (!cloudVideoSourceType) cloudVideoSourceType = 'upload';
  }

  const nowIso = new Date().toISOString();
  const cloudProduct: Product = reconcileProductStockFields({
    ...product,
    id: productId,
    images: cloudImages,
    colors: cloudColors,
    ...(cloudVideoUrl !== undefined ? { videoUrl: cloudVideoUrl } : {}),
    ...(cloudVideoSourceType ? { videoSourceType: cloudVideoSourceType } : {}),
    createdAt: product.createdAt || nowIso,
    updatedAt: nowIso,
  });

  // Non-blocking mirror to Express backend if running
  try {
    fetch('/api/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
      body: JSON.stringify(cloudProduct),
    }).catch(() => {});
  } catch {}

  const cleaned = cleanFirestoreData(cloudProduct);
  deletedProductsCache = null;

  try {
    await setDoc(doc(db, 'products', cloudProduct.id), {
      ...cleaned,
      updatedAtServer: serverTimestamp(),
    });
    await deleteDoc(doc(db, 'deletedProducts', cloudProduct.id)).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `products/${cloudProduct.id}`);
  }
}

/**
 * Lightweight stock-only Firestore update used when a storefront customer places an order.
 * Only touches the strictly allowed stock fields (`stock`, `variants`, `stockStatus`,
 * `lastStockUpdatedAt`, `updatedAt`, `updatedAtServer`) so Firestore rules can validate
 * monotonic stock decrements without requiring staff auth.
 */
export async function updateProductStockInDB(product: Product): Promise<void> {
  if (!product?.id) return;
  const reconciled = reconcileProductStockFields(product);
  const nowIso = reconciled.updatedAt || new Date().toISOString();
  const stockPatch: Record<string, any> = {
    stock: reconciled.stock,
    stockStatus: reconciled.stockStatus || (reconciled.stock > 0 ? 'in_stock' : 'out_of_stock'),
    lastStockUpdatedAt: reconciled.lastStockUpdatedAt || nowIso,
    updatedAt: nowIso,
    updatedAtServer: serverTimestamp(),
  };
  if (Array.isArray(reconciled.variants)) {
    stockPatch.variants = cleanFirestoreData(reconciled.variants);
  }
  try {
    await updateDoc(doc(db, 'products', reconciled.id), stockPatch);
  } catch (err) {
    console.warn(`[Stock Sync] updateProductStockInDB warning for ${reconciled.id}:`, err);
  }
}

// Delete Product directly from Cloud Firestore
export async function deleteProductFromDB(productId: string): Promise<void> {
  if (!productId) return;

  // Remove deleted item from visitor's local cart/wishlist if present
  try {
    const cartRaw = localStorage.getItem('kenax_cart');
    if (cartRaw) {
      const cartItems: any[] = JSON.parse(cartRaw);
      safeSetLocalStorage('kenax_cart', JSON.stringify(cartItems.filter((it) => it && it.productId !== productId)));
    }
    const wishRaw = localStorage.getItem('kenax_wishlist');
    if (wishRaw) {
      const wishItems: any[] = JSON.parse(wishRaw);
      safeSetLocalStorage('kenax_wishlist', JSON.stringify(wishItems.filter((it) => it && it.id !== productId && it.productId !== productId)));
    }
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('kenax_product_deleted', { detail: productId }));
    } catch {}
  }

  fetch(`/api/products/${encodeURIComponent(productId)}`, { method: 'DELETE', headers: getEnvApiHeaders() }).catch(() => {});

  deletedProductsCache = null;
  try {
    await deleteDoc(doc(db, 'products', productId));
    await setDoc(doc(db, 'deletedProducts', productId), {
      id: productId,
      deletedAt: new Date().toISOString(),
      deletedAtServer: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `products/${productId}`);
  }
}

// Subscribe to real-time products updates directly from Cloud Firestore (Single Source of Truth)
// SPEED PASS: emits snapshot IMMEDIATELY (<5ms) with cached thumbnails, then resolves tombstones
// and primary thumbnails (images[0] only) non-blockingly in the background.
export function subscribeToProducts(onProductsChanged: (products: Product[]) => void): Unsubscribe {
  try {
    const colRef = collection(db, 'products');
    let snapshotSeq = 0;
    return onSnapshot(
      colRef,
      (snapshot) => {
        const seq = ++snapshotSeq;
        const cachedDeletedSet = new Set<string>(deletedProductsCache?.ids || []);

        const rawItems: Product[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Product;
          const id = data?.id || docSnap.id;
          if (data && id && !cachedDeletedSet.has(id)) {
            rawItems.push(applySyncCachedProductImages({ ...data, id }));
          }
        });
        const immediateItems = dedupeRecordsById(rawItems).sort(
          (a, b) => new Date(b.createdAt || b.updatedAt || 0).getTime() - new Date(a.createdAt || a.updatedAt || 0).getTime()
        );

        // 1. Immediate non-blocking emit so storefront paints products right away
        onProductsChanged(immediateItems);

        // 2. Background pass: reconcile deletion tombstones + resolve primary thumbnails (images[0])
        const hasUnresolvedPrimary = immediateItems.some(
          (p) => typeof p.images?.[0] === 'string' && p.images[0].startsWith('media://')
        );
        const tombstonesStale =
          !deletedProductsCache || Date.now() - deletedProductsCache.fetchedAt >= TOMBSTONE_CACHE_TTL_MS;

        if (!hasUnresolvedPrimary && !tombstonesStale) return;

        Promise.all([
          tombstonesStale ? getCachedDeletedProductIds().catch(() => []) : Promise.resolve(deletedProductsCache?.ids || []),
          hasUnresolvedPrimary
            ? Promise.all(immediateItems.map((p) => resolveProductPrimaryThumbnail(p)))
            : Promise.resolve(immediateItems),
        ])
          .then(([deletedIds, thumbResolved]) => {
            if (seq !== snapshotSeq) return;
            const deletedSet = new Set<string>(deletedIds);
            const filtered =
              deletedSet.size > 0 ? thumbResolved.filter((p) => !deletedSet.has(p.id)) : thumbResolved;
            const changed =
              filtered.length !== immediateItems.length ||
              filtered.some((p, i) => p !== immediateItems[i]);
            if (changed) {
              onProductsChanged(filtered);
            }
          })
          .catch(() => {});
      },
      (error) => {
        console.error('[KenaX BD] Products real-time listener error:', error);
      }
    );
  } catch (e) {
    console.warn('[KenaX BD] subscribeToProducts setup failed:', e);
    return () => {};
  }
}

// ----------------------------------------------------
// ORDERS OPERATIONS (PERSISTENCE & CLOUD SYNC)
// ----------------------------------------------------

// Central Server Orders Helper
export async function fetchServerOrders(): Promise<Order[]> {
  try {
    const res = await fetch('/api/orders', { headers: getEnvApiHeaders() });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) return data;
    }
  } catch (err) {}
  return [];
}

function buildCanonicalOrderDoc(order: Order, assignedOrderNumber: string, nowIso: string): Record<string, any> {
  const fullAddressParts = [
    order.fullAddress || order.deliveryAddress || order.shippingAddress || (order as any).address || '',
    order.upazila || '',
    order.district || '',
    order.division || '',
  ]
    .map((p) => String(p || '').trim())
    .filter(Boolean);

  // Avoid duplicating district/division if already present in fullAddress
  const baseAddress = String(
    order.deliveryAddress || order.fullAddress || order.shippingAddress || (order as any).address || ''
  ).trim();
  const extraGeo = [order.upazila, order.district, order.division]
    .map((p) => String(p || '').trim())
    .filter((p) => p && !baseAddress.toLowerCase().includes(p.toLowerCase()));
  const composedDeliveryAddress = baseAddress
    ? [baseAddress, ...extraGeo].join(', ')
    : fullAddressParts.join(', ');

  const normalizedItems = (Array.isArray(order.items) ? order.items : []).map((it: any) => ({
    ...it,
    productId: it?.productId || it?.id || '',
    name: it?.name || it?.productName || 'Product',
    productName: it?.productName || it?.name || 'Product',
    sku: it?.sku || it?.productSku || it?.productId || '',
    variant: it?.variant || it?.selectedColor || it?.selectedVariation || null,
    color: it?.selectedColor || it?.color || null,
    size: it?.selectedSize || it?.size || null,
    price: Number(it?.price ?? 0),
    quantity: Number(it?.quantity ?? 1),
  }));

  const subtotalVal = Number(order.subtotal ?? 0);
  const deliveryChargeVal = Number(order.deliveryCharge ?? 0);
  const totalVal = Number(order.totalAmount ?? (order as any).total ?? subtotalVal + deliveryChargeVal);

  const rawPaymentStatus = String(order.paymentStatus || '').trim();
  const canonicalPaymentStatus =
    rawPaymentStatus && rawPaymentStatus !== 'Paid on Delivery'
      ? rawPaymentStatus
      : 'unpaid';

  const rawStatus = String(order.orderStatus || (order as any).status || 'Pending').trim();
  const canonicalOrderStatus = rawStatus || 'Pending';
  const canonicalStatusLower = canonicalOrderStatus.toLowerCase();

  const cleanedBase = cleanFirestoreData({
    ...order,
    id: assignedOrderNumber,
    orderNumber: assignedOrderNumber,
    items: normalizedItems,
    subtotal: subtotalVal,
    deliveryCharge: deliveryChargeVal,
    total: totalVal,
    totalAmount: totalVal,
    customerName: String(order.customerName || order.deliveryName || 'Customer').trim(),
    customerPhone: String(order.customerPhone || order.customerMobile || order.deliveryMobile || '').trim(),
    customerMobile: String(order.customerMobile || order.customerPhone || order.deliveryMobile || '').trim(),
    customerEmail: String(order.customerEmail || '').trim(),
    deliveryAddress: composedDeliveryAddress,
    fullAddress: baseAddress || composedDeliveryAddress,
    note: String((order as any).note ?? order.customerNotes ?? order.deliveryInstructions ?? order.notes ?? '').trim(),
    paymentMethod: String(order.paymentMethod || 'COD').trim(),
    paymentStatus: canonicalPaymentStatus,
    orderStatus: canonicalOrderStatus,
    status: canonicalStatusLower === 'pending' ? 'pending' : canonicalOrderStatus,
    fulfillmentStatus: String((order as any).fulfillmentStatus || 'unfulfilled'),
    sourceChannel: String(order.sourceChannel || order.source || 'website'),
    orderDate: order.orderDate || nowIso,
    isV2Order: true,
  });

  return {
    ...cleanedBase,
    assignedTo: (order as any).assignedTo ?? null,
    courier: (order as any).courier ?? order.courierName ?? null,
    trackingNumber: order.trackingNumber ?? null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdAtServer: serverTimestamp(),
    updatedAtServer: serverTimestamp(),
  };
}

function resolveOrderCustomerIdSync(orderInput: Order): string {
  const normalizedPhone = getOrderCanonicalPhone(orderInput);
  const rawCustomerId = String(orderInput.customerId || '').trim();
  if (
    rawCustomerId &&
    !isPseudoStaffCustomerId(rawCustomerId) &&
    rawCustomerId !== 'cust-guest' &&
    rawCustomerId !== 'cust-unknown'
  ) {
    return rawCustomerId;
  }
  return normalizedPhone ? buildPhoneCustomerId(normalizedPhone) : 'cust-unknown';
}

/**
 * Post-order customer record sync helper:
 * Upserts the real phone-keyed customer record cleanly without blocking checkout submission.
 */
async function ensureCustomerForOrderBeforeWrite(
  orderInput: Order,
  nowIso: string
): Promise<string> {
  const normalizedPhone = getOrderCanonicalPhone(orderInput);
  if (!normalizedPhone) {
    return resolveOrderCustomerIdSync(orderInput);
  }

  const fallbackPhoneId = buildPhoneCustomerId(normalizedPhone);
  const orderAddr = buildAddressFromOrder(orderInput);

  // Path 1: Authenticated staff (can list & update Firestore customers directly)
  if (auth.currentUser) {
    try {
      const custSnap = await withTimeout(getDocs(collection(db, 'customers')), 2500, 'Customers list');
      const existingCustomers: CustomerRecord[] = [];
      custSnap.forEach((d) => {
        const data = d.data() as CustomerRecord;
        const id = data?.id || d.id;
        if (id && !isPseudoStaffCustomerId(id)) {
          existingCustomers.push({ ...data, id });
        }
      });

      const upserted = upsertCustomerForOrder(existingCustomers, orderInput, {
        nowIso,
      });

      if (upserted?.customer) {
        const cleaned = cleanFirestoreData({
          ...upserted.customer,
          isV2Account: true,
          updatedAt: nowIso,
        });
        await deleteDoc(doc(db, 'deletedCustomers', upserted.customer.id)).catch(() => {});
        await withTimeout(
          setDoc(
            doc(db, 'customers', upserted.customer.id),
            {
              ...cleaned,
              ...(upserted.isNew ? { createdAtServer: serverTimestamp() } : {}),
              updatedAtServer: serverTimestamp(),
            },
            { merge: true }
          ),
          2500,
          'Customer upsert'
        );
        // Clean up any merged duplicates if authorized
        for (const dupId of upserted.mergedDuplicateIds) {
          deleteDoc(doc(db, 'customers', dupId)).catch(() => {});
        }
        return upserted.customer.id;
      }
    } catch {
      // Not staff or insufficient list permission -> fall through to public-safe path below
    }
  }

  // Path 2: Storefront guest / non-staff customer
  // 2a. Upsert via server endpoint (returns ONLY canonical customerId & type — zero PII leak, bounded timeout)
  let resolvedId = fallbackPhoneId;
  {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    try {
      const res = await fetch('/api/customers/upsert-from-order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...getEnvApiHeaders(),
        },
        body: JSON.stringify({
          mobile: normalizedPhone,
          name: String(orderInput.customerName || orderInput.deliveryName || 'Guest Customer').trim(),
          email: cleanCustomerEmail(orderInput.customerEmail),
          address: orderAddr,
          isTest: Boolean((orderInput as any).isTest),
        }),
        signal: controller.signal,
      });
      const contentType = res.headers?.get?.('content-type') || '';
      if (!contentType || contentType.toLowerCase().includes('application/json')) {
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.ok && data?.customerId && !isPseudoStaffCustomerId(data.customerId)) {
          resolvedId = String(data.customerId);
        }
      }
    } catch {
      // Silent non-blocking fallback
    } finally {
      clearTimeout(timer);
    }
  }

  // 2b. Ensure the customer doc exists in Cloud Firestore directly via `isValidPublicCustomerCreate`
  // (succeeds if doc does not yet exist; silently ignored if doc already exists under zero-trust rules)
  try {
    const publicGuestDoc = cleanFirestoreData({
      id: resolvedId,
      name: String(orderInput.customerName || orderInput.deliveryName || 'Guest Customer').trim() || 'Guest Customer',
      email: cleanCustomerEmail(orderInput.customerEmail),
      mobile: normalizedPhone,
      phone: normalizedPhone,
      normalizedPhone,
      customerType: 'guest',
      isGuest: true,
      isGuestAccount: true,
      aliases: [],
      previousNames: [],
      orderIds: [],
      totalOrders: 0,
      ordersCount: 0,
      totalSpent: 0,
      addresses: orderAddr ? [orderAddr] : [],
      savedAddresses: orderAddr ? [orderAddr] : [],
      wishlist: [],
      cart: [],
      isBlocked: false,
      status: 'active',
      ...(Boolean((orderInput as any).isTest) ? { isTest: true } : {}),
      registeredAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
      isV2Account: true,
    });
    await withTimeout(
      setDoc(doc(db, 'customers', resolvedId), {
        ...publicGuestDoc,
        createdAtServer: serverTimestamp(),
        updatedAtServer: serverTimestamp(),
      }),
      2500,
      'Public guest customer create'
    );
  } catch {
    // Existing customer doc in Firestore cannot be overwritten by unauthenticated client — expected & safe.
  }

  return resolvedId;
}

/**
 * Atomically increment `system/orderCounter` (or `incompleteOrderCounter`) AND write `orders/{KB-######}`
 * inside ONE single Cloud Firestore transaction in the `(default)` database, bounded by strict timeouts.
 * Customer sync & notifications run strictly AFTER order write succeeds so checkout never hangs.
 */
export async function createOrderTransactionallyInDB(
  orderInput: Order,
  prefix: 'KB' | 'INC' = 'KB'
): Promise<Order> {
  const counterDocId = prefix === 'INC' ? 'incompleteOrderCounter' : 'orderCounter';
  const counterRef = doc(db, 'system', counterDocId);
  const baseStart = prefix === 'INC' ? 100000 : 404400;
  const nowIso = orderInput.createdAt || new Date().toISOString();

  // Resolve canonical phone-keyed customer ID synchronously so order creation never blocks on customer upserts
  const normalizedPhone = getOrderCanonicalPhone(orderInput);
  const resolvedCustomerId = resolveOrderCustomerIdSync(orderInput);
  const preparedInput: Order = {
    ...orderInput,
    customerId: resolvedCustomerId,
    ...(normalizedPhone
      ? {
          customerMobile: normalizedPhone,
          deliveryMobile: orderInput.deliveryMobile
            ? normalizePhoneKey(orderInput.deliveryMobile) || normalizedPhone
            : normalizedPhone,
        }
      : {}),
  };

  let assignedOrderNumber = '';
  try {
    assignedOrderNumber = await withTimeout(
      runTransaction(db, async (tx) => {
        const counterSnap = await tx.get(counterRef);
        const rawCurrent = counterSnap.exists() ? Number(counterSnap.data()?.current) : baseStart;
        // Strictly increment existing integer counter so firestore.rules (`incoming().current == resource.data.current + 1`) always holds
        const next =
          counterSnap.exists() && Number.isFinite(rawCurrent) && Number.isInteger(rawCurrent)
            ? rawCurrent + 1
            : baseStart + 1;
        const orderNumber = `${prefix}-${String(next).padStart(6, '0')}`;

        const orderDocPayload = buildCanonicalOrderDoc(preparedInput, orderNumber, nowIso);

        tx.set(
          counterRef,
          {
            prefix,
            current: next,
            updatedAt: serverTimestamp(),
            updatedAtServer: serverTimestamp(),
          },
          { merge: true }
        );

        tx.set(doc(db, 'orders', orderNumber), orderDocPayload);
        return orderNumber;
      }),
      6000,
      'Order creation transaction'
    );
  } catch (txErr) {
    // Fallback direct write to `orders/{prefix-...}` if the counter transaction stalled/timed out or counter rules blocked
    const fallbackSeq = `${String(baseStart + 100000 + (Date.now() % 800000))}${String(Math.floor(Math.random() * 90 + 10))}`;
    const fallbackOrderNumber = `${prefix}-${fallbackSeq}`;
    try {
      const fallbackPayload = buildCanonicalOrderDoc(preparedInput, fallbackOrderNumber, nowIso);
      await withTimeout(
        setDoc(doc(db, 'orders', fallbackOrderNumber), fallbackPayload),
        6000,
        'Order direct save'
      );
      assignedOrderNumber = fallbackOrderNumber;
    } catch (fallbackErr) {
      handleFirestoreError(
        fallbackErr || txErr,
        OperationType.CREATE,
        `orders/${assignedOrderNumber || fallbackOrderNumber || prefix}`
      );
    }
  }

  const confirmedOrder: Order = {
    ...preparedInput,
    id: assignedOrderNumber,
    orderNumber: assignedOrderNumber,
    customerId: resolvedCustomerId,
    total: Number(preparedInput.totalAmount ?? (preparedInput as any).total ?? 0),
    totalAmount: Number(preparedInput.totalAmount ?? (preparedInput as any).total ?? 0),
    assignedTo: (preparedInput as any).assignedTo ?? null,
    courier: (preparedInput as any).courier ?? preparedInput.courierName ?? null,
    trackingNumber: preparedInput.trackingNumber ?? null,
    createdAt: nowIso,
    updatedAt: nowIso,
    isV2Order: true,
  } as Order;

  // Non-blocking post-write side effects (customer upsert, backend mirror, email, same-tab event)
  runPostOrderSaveEffects(confirmedOrder, nowIso, { ensureCustomer: true }).catch(() => {});

  return confirmedOrder;
}

async function runPostOrderSaveEffects(
  order: Order,
  nowIso: string,
  options?: { ensureCustomer?: boolean }
): Promise<void> {
  // 1. Non-blocking customer upsert in Firestore & Express backend
  if (options?.ensureCustomer) {
    ensureCustomerForOrderBeforeWrite(order, nowIso).catch(() => {});
  }

  // 2. Non-blocking mirror to Express backend (bounded timeout)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
      body: JSON.stringify(order),
      signal: controller.signal,
    })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
  } catch {}

  // 3. Link finalized order ID onto the customer record in Cloud Firestore when authorized
  if (auth.currentUser && order.customerId && !isPseudoStaffCustomerId(order.customerId)) {
    try {
      const custRef = doc(db, 'customers', order.customerId);
      const custSnap = await withTimeout(getDoc(custRef), 2500, 'Customer fetch');
      if (custSnap.exists()) {
        const existing = { ...(custSnap.data() as CustomerRecord), id: custSnap.id };
        const upserted = upsertCustomerForOrder([existing], order, { nowIso });
        if (upserted?.customer) {
          const existingOrderIds = Array.isArray(existing.orderIds) ? existing.orderIds : [];
          const nextOrderIds = existingOrderIds.includes(order.id)
            ? existingOrderIds
            : [order.id, ...existingOrderIds];
          const cleaned = cleanFirestoreData({
            ...upserted.customer,
            orderIds: nextOrderIds,
            lastOrderDate: nowIso,
            updatedAt: nowIso,
            isV2Account: true,
          });
          await withTimeout(
            setDoc(
              custRef,
              { ...cleaned, updatedAtServer: serverTimestamp() },
              { merge: true }
            ),
            2500,
            'Customer order link'
          );
        }
      }
    } catch (err) {
      console.warn('[KenaX BD] Linking finalized orderId to customer record notice:', err);
    }
  }

  // 4. Dispatch custom event for immediate UI update in same tab
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('kenax_order_placed', { detail: order }));
    }
  } catch {}

  // 5. Trigger background order confirmation email (bounded timeout)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    fetch('/api/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
      body: JSON.stringify({
        to: order.customerEmail,
        subject: `Order Confirmed #${order.id} - KenaX BD`,
        template: 'Order Confirmation',
        data: order,
      }),
      signal: controller.signal,
    })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
  } catch {}
}

// Create or save an Order directly in Cloud Firestore `(default)` database with canonical fields & server timestamps
export async function saveOrderToDB(order: Order): Promise<void> {
  order.isV2Order = true;
  const nowIso = order.createdAt || new Date().toISOString();

  // Resolve real phone-keyed customer ID synchronously BEFORE saving the order
  const normalizedPhone = getOrderCanonicalPhone(order);
  const resolvedCustomerId = resolveOrderCustomerIdSync(order);
  order.customerId = resolvedCustomerId;
  if (normalizedPhone) {
    order.customerMobile = normalizedPhone;
    if (!order.deliveryMobile) order.deliveryMobile = normalizedPhone;
  }

  const payload = buildCanonicalOrderDoc(order, order.id, nowIso);

  // 1. Write authoritatively to Cloud Firestore `orders` collection with serverTimestamp()
  try {
    await withTimeout(setDoc(doc(db, 'orders', order.id), payload), 7000, 'Order save');
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orders/${order.id}`);
  }

  runPostOrderSaveEffects(order, nowIso, { ensureCustomer: true }).catch(() => {});
}

// Permanently delete a stamped test order from Cloud Firestore (Admin/Super Admin only)
export async function deleteOrderFromDB(orderId: string): Promise<void> {
  if (!orderId) return;
  try {
    await deleteDoc(doc(db, 'orders', orderId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `orders/${orderId}`);
  }
}

// Fetch all Orders directly from Cloud Firestore (Single Source of Truth — never localStorage)
export async function getOrdersFromDB(): Promise<Order[]> {
  const hasAccess = await hasFirebaseStaffAccess('moderator');
  if (!hasAccess) return [];
  try {
    const colRef = collection(db, 'orders');
    const snapshot = await getDocs(colRef);
    const remoteItems: Order[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      if (data && (data.isV2Order || data.id || docSnap.id)) {
        remoteItems.push(normalizeOrderRecord(data, docSnap.id));
      }
    });
    return mergeOrdersLists([], remoteItems);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders');
  }
}

// Subscribe to real-time order updates directly from Cloud Firestore (Single Source of Truth)
export function subscribeToOrders(onOrdersChanged: (orders: Order[]) => void): Unsubscribe {
  let hasServerSnapshot = false;
  let lastDeliveredCount = 0;

  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const colRef = collection(db, 'orders');
      return onSnapshot(
        colRef,
        (snapshot) => {
          const remoteOrders: Order[] = [];
          snapshot.forEach((docSnap) => {
            const data = docSnap.data();
            if (data && (data.isV2Order || data.id || docSnap.id)) {
              remoteOrders.push(normalizeOrderRecord(data, docSnap.id));
            }
          });
          const merged = mergeOrdersLists([], remoteOrders);
          const isFromCache = Boolean(snapshot.metadata?.fromCache);

          // Never let a partial local cache snapshot shrink an already-loaded fuller order list
          if (isFromCache && (hasServerSnapshot || merged.length < lastDeliveredCount)) {
            return;
          }
          if (!isFromCache) {
            hasServerSnapshot = true;
          }
          lastDeliveredCount = merged.length;
          onOrdersChanged(merged);
        },
        (error) => {
          console.error('[KenaX BD] Orders real-time listener error:', error);
        }
      );
    } catch (e) {
      console.warn('[KenaX BD] subscribeToOrders setup failed:', e);
      return () => {};
    }
  }, { minStaffLevel: 'moderator' });
}

// Fetch specific Customer's Orders — reads via verified server endpoint first (same orders collection as Track Order),
// then merges any Firestore queries when authenticated.
export async function fetchCustomerOrdersFromDB(
  customer: Partial<CustomerRecord> | { id?: string; email?: string; mobile?: string }
): Promise<Order[]> {
  const cId = customer.id;
  const cEmail = customer.email ? customer.email.trim().toLowerCase() : '';
  const cPhone = normalizePhoneNumber(customer.mobile);
  const custOrderIds: string[] = Array.isArray((customer as any)?.orderIds) ? (customer as any).orderIds : [];
  const candidateMap = new Map<string, Order>();

  // 1. Primary authoritative source: server customer orders endpoint (works on live Hosting & local Express)
  try {
    const serverOrders = await fetchCustomerOrdersViaServer();
    if (Array.isArray(serverOrders)) {
      for (const ord of serverOrders) {
        if (ord?.id) candidateMap.set(ord.id, ord);
      }
    }
  } catch {}

  const matchesCustomer = (o: Order): boolean => {
    if (!o) return false;
    if (custOrderIds.includes(o.id)) return true;
    if (cId && cId !== 'cust-guest' && o.customerId === cId) return true;
    if (cEmail && o.customerEmail && o.customerEmail.trim().toLowerCase() === cEmail) return true;
    if (cPhone) {
      const oPhone = normalizePhoneNumber(o.customerMobile || (o as any).customerPhone);
      const dPhone = normalizePhoneNumber(o.deliveryMobile);
      if (oPhone === cPhone || dPhone === cPhone) return true;
      if (cPhone.length >= 10 && (oPhone.endsWith(cPhone.slice(-10)) || dPhone.endsWith(cPhone.slice(-10)))) return true;
    }
    return false;
  };

  const colRef = collection(db, 'orders');
  const queryTasks: Promise<void>[] = [];

  const addFromSnap = (snap: any) => {
    if (!snap || snap.empty) return;
    snap.forEach((docSnap: any) => {
      const normalized = normalizeOrderRecord(docSnap.data(), docSnap.id);
      if (normalized.id) candidateMap.set(normalized.id, normalized);
    });
  };

  if (cId && cId !== 'cust-guest') {
    queryTasks.push(
      getDocs(query(colRef, where('customerId', '==', cId), limit(100)))
        .then(addFromSnap)
        .catch(() => {})
    );
  }

  if (cEmail) {
    queryTasks.push(
      getDocs(query(colRef, where('customerEmail', '==', cEmail), limit(100)))
        .then(addFromSnap)
        .catch(() => {})
    );
    if (customer.email && customer.email.trim() !== cEmail) {
      queryTasks.push(
        getDocs(query(colRef, where('customerEmail', '==', customer.email.trim()), limit(100)))
          .then(addFromSnap)
          .catch(() => {})
      );
    }
  }

  if (cPhone) {
    const local11 = cPhone.startsWith('880') && cPhone.length >= 13 ? '0' + cPhone.slice(3, 13) : cPhone;
    const phoneVariants = Array.from(
      new Set([customer.mobile?.trim() || '', cPhone, local11, `+88${local11}`].filter(Boolean))
    );
    for (const variant of phoneVariants) {
      queryTasks.push(
        getDocs(query(colRef, where('customerMobile', '==', variant), limit(100)))
          .then(addFromSnap)
          .catch(() => {})
      );
      queryTasks.push(
        getDocs(query(colRef, where('deliveryMobile', '==', variant), limit(100)))
          .then(addFromSnap)
          .catch(() => {})
      );
    }
  }

  const directIds = Array.from(new Set(custOrderIds)).slice(0, 25);
  for (const orderId of directIds) {
    if (!orderId || candidateMap.has(orderId)) continue;
    queryTasks.push(
      getDoc(doc(db, 'orders', orderId))
        .then((snap) => {
          if (snap.exists()) {
            const normalized = normalizeOrderRecord(snap.data(), snap.id);
            if (normalized.id) candidateMap.set(normalized.id, normalized);
          }
        })
        .catch(() => {})
    );
  }

  await Promise.allSettled(queryTasks);

  return Array.from(candidateMap.values())
    .filter(matchesCustomer)
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
}

// Fetch single order directly from Cloud Firestore (never localStorage)
export async function fetchSingleOrderFromDB(orderIdOrQuery: string): Promise<Order | null> {
  const rawQ = orderIdOrQuery.trim();
  const cleanQ = rawQ.toUpperCase();
  const digitsQ = rawQ.replace(/\D/g, '');

  const isOrderMatch = (o: Order): boolean => {
    const oId = (o.id || '').toUpperCase();
    const trk = (o.trackingNumber || '').toUpperCase();
    const oPhone = normalizePhoneNumber(o.customerMobile || (o as any).customerPhone);
    const dPhone = normalizePhoneNumber(o.deliveryMobile);
    return (
      oId === cleanQ ||
      oId === `KB-${cleanQ}` ||
      cleanQ === oId.replace(/^KB-/, '') ||
      trk === cleanQ ||
      (digitsQ.length >= 7 && (oPhone.includes(digitsQ) || dPhone.includes(digitsQ)))
    );
  };

  const colRef = collection(db, 'orders');

  // 1. Direct Firestore document lookups by exact ID & KB-prefixed ID
  const idCandidates = Array.from(new Set([rawQ, cleanQ, cleanQ.startsWith('KB-') ? cleanQ : `KB-${cleanQ}`]));
  for (const candidateId of idCandidates) {
    try {
      const snap = await getDoc(doc(db, 'orders', candidateId));
      if (snap.exists()) {
        return normalizeOrderRecord(snap.data(), snap.id);
      }
    } catch {}
  }

  // 2. Targeted single-field Firestore queries (trackingNumber, customerMobile, deliveryMobile)
  try {
    const targetedQueries: Promise<any>[] = [
      getDocs(query(colRef, where('trackingNumber', '==', rawQ), limit(10))).catch(() => null),
    ];
    if (cleanQ !== rawQ) {
      targetedQueries.push(getDocs(query(colRef, where('trackingNumber', '==', cleanQ), limit(10))).catch(() => null));
    }
    if (digitsQ.length >= 10) {
      const local11 = digitsQ.startsWith('880') && digitsQ.length >= 13
        ? '0' + digitsQ.slice(3, 13)
        : digitsQ.length === 10
        ? '0' + digitsQ
        : digitsQ.slice(-11);
      const phoneVariants = Array.from(new Set([rawQ, local11, `+88${local11}`]));
      for (const variant of phoneVariants) {
        targetedQueries.push(getDocs(query(colRef, where('customerMobile', '==', variant), limit(10))).catch(() => null));
        targetedQueries.push(getDocs(query(colRef, where('deliveryMobile', '==', variant), limit(10))).catch(() => null));
      }
    }

    const snapshots = await Promise.all(targetedQueries);
    for (const snap of snapshots) {
      if (snap && !snap.empty) {
        const foundDoc = snap.docs[0];
        if (foundDoc) return normalizeOrderRecord(foundDoc.data(), foundDoc.id);
      }
    }
  } catch (err) {
    console.warn('[KenaX BD] fetchSingleOrderFromDB targeted query error:', err);
  }

  // 3. Bounded recent orders fallback
  try {
    const recentSnap = await getDocs(query(colRef, orderBy('createdAt', 'desc'), limit(100)));
    if (!recentSnap.empty) {
      for (const d of recentSnap.docs) {
        const o = normalizeOrderRecord(d.data(), d.id);
        if (isOrderMatch(o)) return o;
      }
    }
  } catch (err) {
    console.warn('[KenaX BD] fetchSingleOrderFromDB bounded fallback error:', err);
  }

  return null;
}

/**
 * Verified public Track Order lookup via server endpoint (requires BOTH Order ID AND matching phone).
 * Keeps Firestore `orders` collection closed to unauthenticated public reads while allowing guest tracking.
 */
export async function trackOrderViaServer(
  orderId: string,
  phone: string,
  customerContext?: {
    accountPhone?: string;
    customerId?: string;
    customerEmail?: string;
  }
): Promise<Order | null> {
  try {
    const normalizedId = orderId.trim().toUpperCase();
    const custToken = getCustomerSessionToken();
    const res = await fetch('/api/staff-auth/track-order', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(custToken ? { Authorization: `Bearer ${custToken}` } : {}),
        ...getEnvApiHeaders(),
      },
      body: JSON.stringify({
        orderId: normalizedId,
        phone: phone.trim(),
        ...(customerContext?.accountPhone ? { accountPhone: customerContext.accountPhone.trim() } : {}),
        ...(customerContext?.customerId ? { customerId: customerContext.customerId.trim() } : {}),
        ...(customerContext?.customerEmail ? { customerEmail: customerContext.customerEmail.trim() } : {}),
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.ok && data?.order) {
      return normalizeOrderRecord(data.order, data.order.id || normalizedId);
    }
  } catch {}
  return null;
}

// ============================================================================
// CUSTOMER AUTH & ORDERS SERVER API HELPERS (Central Firestore / Express DB)
// ============================================================================
const CUSTOMER_TOKEN_STORAGE_KEY = 'kenax_customer_session_token';

export function getCustomerSessionToken(): string {
  try {
    return localStorage.getItem(CUSTOMER_TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setCustomerSessionToken(token: string): void {
  try {
    if (token) {
      localStorage.setItem(CUSTOMER_TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(CUSTOMER_TOKEN_STORAGE_KEY);
    }
  } catch {}
}

export function clearCustomerSessionToken(): void {
  try {
    localStorage.removeItem(CUSTOMER_TOKEN_STORAGE_KEY);
  } catch {}
}

export interface CustomerAuthResponse {
  ok: boolean;
  customer?: CustomerRecord;
  token?: string;
  error?: string;
  message?: string;
  canClaim?: boolean;
  mobile?: string;
}

export async function registerCustomerViaServer(payload: {
  name: string;
  email: string;
  mobile: string;
  password: string;
}): Promise<CustomerAuthResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch('/api/staff-auth/customer/register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getEnvApiHeaders(),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok && data?.customer) {
      if (data.token) setCustomerSessionToken(data.token);
      // Mirror newly registered record to Firestore if permitted (new doc create or authenticated session)
      const registeredCust = {
        ...(data.customer as CustomerRecord),
        customerType: 'registered' as const,
        isGuest: false,
        isGuestAccount: false,
        isV2Account: true,
      };
      try {
        const cleaned = cleanFirestoreData(registeredCust);
        await withTimeout(
          setDoc(
            doc(db, 'customers', registeredCust.id),
            {
              ...cleaned,
              updatedAtServer: serverTimestamp(),
              ...(data.attachedFromGuest ? {} : { createdAtServer: serverTimestamp() }),
            },
            auth.currentUser ? { merge: true } : undefined
          ),
          2500,
          'Customer registration Firestore sync'
        );
      } catch {
        // Unauthenticated client cannot overwrite an existing guest doc in Firestore; server store & admin migration handle sync
      }
      return { ok: true, customer: registeredCust, token: data.token };
    }
    return {
      ok: false,
      error: data?.error || 'register_failed',
      message: data?.message || 'অ্যাকাউন্ট তৈরি করতে সমস্যা হয়েছে।',
    };
  } catch {
    return {
      ok: false,
      error: 'network_error',
      message: 'সার্ভারের সাথে সংযোগ করা যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function loginCustomerViaServer(payload: {
  identifier: string;
  password: string;
}): Promise<CustomerAuthResponse> {
  try {
    const res = await fetch('/api/staff-auth/customer/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getEnvApiHeaders(),
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok && data?.customer) {
      if (data.token) setCustomerSessionToken(data.token);
      return { ok: true, customer: data.customer as CustomerRecord, token: data.token };
    }
    return {
      ok: false,
      error: data?.error || 'login_failed',
      message: data?.message || 'লগইন করতে সমস্যা হয়েছে।',
      canClaim: Boolean(data?.canClaim),
      mobile: data?.mobile,
    };
  } catch {
    return {
      ok: false,
      error: 'network_error',
      message: 'সার্ভারের সাথে সংযোগ করা যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
    };
  }
}

export async function claimGuestAccountViaServer(payload: {
  mobile: string;
  newPassword: string;
  orderId?: string;
  name?: string;
  email?: string;
}): Promise<CustomerAuthResponse> {
  try {
    const res = await fetch('/api/staff-auth/customer/claim', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getEnvApiHeaders(),
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok && data?.customer) {
      if (data.token) setCustomerSessionToken(data.token);
      const claimedCust = {
        ...(data.customer as CustomerRecord),
        customerType: 'registered' as const,
        isGuest: false,
        isGuestAccount: false,
        isV2Account: true,
      };
      try {
        const cleaned = cleanFirestoreData(claimedCust);
        await setDoc(
          doc(db, 'customers', claimedCust.id),
          { ...cleaned, updatedAtServer: serverTimestamp() },
          auth.currentUser ? { merge: true } : undefined
        );
      } catch {
        // Expected if doc already exists and browser is not Firebase-authenticated
      }
      return { ok: true, customer: claimedCust, token: data.token };
    }
    return {
      ok: false,
      error: data?.error || 'claim_failed',
      message: data?.message || 'অ্যাকাউন্ট চালু করতে সমস্যা হয়েছে।',
    };
  } catch {
    return {
      ok: false,
      error: 'network_error',
      message: 'সার্ভারের সাথে সংযোগ করা যাচ্ছে না।',
    };
  }
}

export async function resetCustomerPasswordViaServer(payload: {
  identifier: string;
  newPassword: string;
  verifyMobile?: string;
}): Promise<{ ok: boolean; error?: string; message: string }> {
  try {
    const res = await fetch('/api/staff-auth/customer/reset-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getEnvApiHeaders(),
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok) {
      return { ok: true, message: data.message || 'পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে!' };
    }
    return {
      ok: false,
      error: data?.error || 'reset_failed',
      message: data?.message || 'পাসওয়ার্ড রিসেট করতে সমস্যা হয়েছে।',
    };
  } catch {
    return { ok: false, error: 'network_error', message: 'সার্ভারের সাথে সংযোগ করা যাচ্ছে না।' };
  }
}

export async function syncGuestCustomerViaServer(payload: {
  mobile: string;
  orderId?: string;
  name?: string;
  email?: string;
  address?: any;
}): Promise<{ ok: boolean; customerId?: string; alreadyRegistered?: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1800);
  try {
    const res = await fetch('/api/staff-auth/customer/guest-order-link', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getEnvApiHeaders(),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const contentType = res.headers?.get?.('content-type') || '';
    if (contentType && !contentType.toLowerCase().includes('application/json')) {
      return { ok: false };
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok) {
      return { ok: true, customerId: data.customerId, alreadyRegistered: Boolean(data.alreadyRegistered) };
    }
  } catch {} finally {
    clearTimeout(timer);
  }
  return { ok: false };
}

export async function fetchCustomerOrdersViaServer(): Promise<Order[]> {
  const token = getCustomerSessionToken();
  if (!token) return [];
  try {
    const res = await fetch('/api/staff-auth/customer/orders', {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...getEnvApiHeaders(),
      },
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    if (data?.ok && Array.isArray(data.orders)) {
      return data.orders.map((ord: any) => normalizeOrderRecord(ord, ord.id));
    }
  } catch {}
  return [];
}

// Update Order status and tracking directly in Cloud Firestore with serverTimestamp()
export async function updateOrderInDB(orderId: string, updates: Partial<Order>): Promise<void> {
  const nowIso = new Date().toISOString();
  const cleanedUpdates = cleanFirestoreData({
    ...updates,
    updatedAt: nowIso,
    isV2Order: true,
  });

  // 0. Data-layer Order Lock Enforcement: reject mutations if another staff holds an active lock
  const activeSession = loadStaffSession();
  const actorStaffId = activeSession?.id || '';
  if (auth?.currentUser && actorStaffId) {
    try {
      const currentSnap = await getDoc(doc(db, 'orders', orderId));
      if (currentSnap.exists()) {
        const cur = currentSnap.data() as Partial<Order>;
        const expMs = cur?.lockExpiresAt ? Date.parse(cur.lockExpiresAt) : NaN;
        if (
          cur?.lockByStaffId &&
          Number.isFinite(expMs) &&
          expMs > Date.now() &&
          cur.lockByStaffId !== actorStaffId
        ) {
          const holderName = cur.lockByStaffName || 'অন্য স্টাফ';
          const lockErr = new Error(`অর্ডারটি এখন ${holderName}-এর কাছে লক করা আছে`);
          lockErr.name = 'OrderLockedError';
          (lockErr as any).holderId = cur.lockByStaffId;
          (lockErr as any).holderName = holderName;
          (lockErr as any).orderId = orderId;
          throw lockErr;
        }
      }
    } catch (lockCheckErr: any) {
      if (lockCheckErr?.name === 'OrderLockedError') {
        throw lockCheckErr;
      }
    }
  }

  // 1. Authoritative Cloud Firestore update with serverTimestamp()
  try {
    await setDoc(
      doc(db, 'orders', orderId),
      {
        ...cleanedUpdates,
        updatedAtServer: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err: any) {
    // If Firestore security rule blocked due to concurrent lock, surface exact Bangla lock error
    if (err?.code === 'permission-denied' && auth?.currentUser) {
      try {
        const snap = await getDoc(doc(db, 'orders', orderId));
        if (snap.exists()) {
          const cur = snap.data() as Partial<Order>;
          const expMs = cur?.lockExpiresAt ? Date.parse(cur.lockExpiresAt) : NaN;
          if (
            cur?.lockByStaffId &&
            Number.isFinite(expMs) &&
            expMs > Date.now() &&
            cur.lockByStaffId !== actorStaffId
          ) {
            const holderName = cur.lockByStaffName || 'অন্য স্টাফ';
            const lockErr = new Error(`অর্ডারটি এখন ${holderName}-এর কাছে লক করা আছে`);
            lockErr.name = 'OrderLockedError';
            (lockErr as any).holderId = cur.lockByStaffId;
            (lockErr as any).holderName = holderName;
            (lockErr as any).orderId = orderId;
            throw lockErr;
          }
        }
      } catch (reErr: any) {
        if (reErr?.name === 'OrderLockedError') throw reErr;
      }
    }
    handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
  }

  // 2. Non-blocking mirror to Express backend if running
  try {
    fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
      body: JSON.stringify(cleanedUpdates),
    }).catch(() => {});
  } catch {}
}

// ----------------------------------------------------
// STAFF OPERATIONS (Server-Verified Firebase Auth + RBAC)
// ----------------------------------------------------
export async function buildStaffAuthHeaders(extra: Record<string, string> = {}, forceRefresh = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...getEnvApiHeaders(),
    ...extra,
  };
  const token = await getStaffAuthBearerToken(auth, forceRefresh);
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function fetchServerStaff(): Promise<StaffUser[]> {
  try {
    const headers = await buildStaffAuthHeaders();
    if (!headers['Authorization']) return [];
    const res = await fetch('/api/staff-auth/staff', { headers });
    if (res.ok) {
      const data = await res.json();
      if (data?.ok && Array.isArray(data.staff)) {
        return data.staff.map((s: any) => stripStaffSecrets(s) as StaffUser);
      }
    }
  } catch {}
  return [];
}

/**
 * Normalize login identifier so `sadikrtx3060` or legacy `super@kenaxbd.com` resolves to `sadikrtx3060@gmail.com`.
 */
function normalizeStaffLoginIdentifier(raw: string): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'sadikrtx3060' || clean === 'super@kenaxbd.com') {
    return 'sadikrtx3060@gmail.com';
  }
  return clean;
}

const STAFF_ROLE_SORT_RANK: Record<string, number> = {
  super_admin: 0,
  admin: 1,
  manager: 2,
  moderator: 3,
};

export function sortStaffListDeterministically(list: StaffUser[]): StaffUser[] {
  return [...list].sort((a, b) => {
    const remA = a.isRemoved ? 1 : 0;
    const remB = b.isRemoved ? 1 : 0;
    if (remA !== remB) return remA - remB;

    const suspA = a.isActive === false || a.status === 'suspended' ? 1 : 0;
    const suspB = b.isActive === false || b.status === 'suspended' ? 1 : 0;
    if (suspA !== suspB) return suspA - suspB;

    const rankA = STAFF_ROLE_SORT_RANK[String(a.role || '').toLowerCase()] ?? 9;
    const rankB = STAFF_ROLE_SORT_RANK[String(b.role || '').toLowerCase()] ?? 9;
    if (rankA !== rankB) return rankA - rankB;

    const timeA = a.createdAt ? Date.parse(a.createdAt) : Number.MAX_SAFE_INTEGER;
    const timeB = b.createdAt ? Date.parse(b.createdAt) : Number.MAX_SAFE_INTEGER;
    const safeA = Number.isFinite(timeA) ? timeA : Number.MAX_SAFE_INTEGER;
    const safeB = Number.isFinite(timeB) ? timeB : Number.MAX_SAFE_INTEGER;
    if (safeA !== safeB) return safeA - safeB;

    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

/**
 * Build a strictly sanitized Firestore `staff/{staffId}` payload:
 * - Strips password / passwordHash and all `undefined` / `null` fields (Firestore rejects `undefined`)
 * - Keeps strictly allowlisted keys (<= 17 keys, always complying with `firestore.rules` `keys().size() <= 25`)
 * - Guarantees `id === staffId` and normalized email/status fields
 */
export function buildCleanFirestoreStaffDoc(
  staff: Partial<StaffUser>,
  staffId: string,
  nowIso: string = new Date().toISOString()
): Record<string, any> {
  const safe = stripStaffSecrets(staff) as Partial<StaffUser>;
  const rawEmail = String(safe.email || '').trim().toLowerCase();
  const cleanEmail =
    rawEmail === 'super@kenaxbd.com' || rawEmail === 'superadmin@kenaxbd.com'
      ? 'sadikrtx3060@gmail.com'
      : rawEmail;
  const isSuspended = safe.isActive === false || safe.status === 'suspended';
  const docData: Record<string, any> = {
    id: staffId,
    name: String(safe.name || '').trim() || 'Staff Member',
    email: cleanEmail,
    phone: typeof safe.phone === 'string' ? safe.phone.trim() : '',
    role: String(safe.role || 'moderator').trim().toLowerCase(),
    permissions: Array.isArray(safe.permissions) ? safe.permissions.filter((p) => typeof p === 'string') : [],
    status: isSuspended ? 'suspended' : 'active',
    isActive: !isSuspended,
    isRemoved: Boolean(safe.isRemoved),
    createdAt: typeof safe.createdAt === 'string' && safe.createdAt.trim() ? safe.createdAt : nowIso,
    updatedAt: nowIso,
  };
  if (typeof safe.avatar === 'string' && safe.avatar.trim()) {
    docData.avatar = safe.avatar;
  }
  if (typeof safe.ownerNote === 'string' && safe.ownerNote.trim()) {
    docData.ownerNote = safe.ownerNote.slice(0, 2000);
  }
  if (typeof safe.lastLogin === 'string' && safe.lastLogin.trim()) {
    docData.lastLogin = safe.lastLogin;
  }
  if (typeof safe.createdBy === 'string' && safe.createdBy.trim()) {
    docData.createdBy = safe.createdBy;
  }
  if (safe.isRemoved && typeof safe.removedAt === 'string' && safe.removedAt.trim()) {
    docData.removedAt = safe.removedAt;
  }
  if (safe.isRemoved && typeof safe.removedBy === 'string' && safe.removedBy.trim()) {
    docData.removedBy = safe.removedBy;
  }
  return docData;
}

/**
 * Find any active, non-tombstoned Super Admin documents for `sadikrtx3060@gmail.com` in `(default)` Firestore.
 * Used by seeding & sign-in sync so an existing surviving owner doc is ALWAYS reused and `staff-super-2`
 * is NEVER resurrected after being merged away.
 */
async function findActiveOwnerStaffDocsInFirestore(): Promise<{
  activeOwnerDocs: StaffUser[];
  deletedIds: Set<string>;
}> {
  const deletedIds = new Set<string>();
  try {
    const delSnap = await getDocs(collection(db, 'deletedStaff'));
    delSnap.forEach((d) => deletedIds.add(d.id));
  } catch {}

  const activeOwnerDocs: StaffUser[] = [];
  try {
    const snap = await getDocs(
      query(collection(db, 'staff'), where('email', '==', 'sadikrtx3060@gmail.com'))
    );
    snap.forEach((docSnap) => {
      const raw = docSnap.data() as StaffUser;
      const id = raw?.id || docSnap.id;
      if (!id || deletedIds.has(id) || raw?.isRemoved) return;
      activeOwnerDocs.push(
        stripStaffSecrets({
          ...raw,
          id,
          email: 'sadikrtx3060@gmail.com',
          isActive: raw.isActive !== false && raw.status !== 'suspended',
          status: raw.status || (raw.isActive === false ? 'suspended' : 'active'),
          createdAt:
            normalizeFirestoreTimestampValue((raw as any).createdAtServer) ||
            normalizeFirestoreTimestampValue(raw.createdAt) ||
            new Date().toISOString(),
          lastLogin:
            normalizeFirestoreTimestampValue((raw as any).lastLoginServer) ||
            normalizeFirestoreTimestampValue(raw.lastLogin),
        }) as StaffUser
      );
    });
  } catch {}

  return {
    activeOwnerDocs: sortStaffListDeterministically(activeOwnerDocs),
    deletedIds,
  };
}

/**
 * Ensure at least one Super Admin document for `sadikrtx3060@gmail.com` exists in `(default)` Firestore
 * ONLY when zero active owner records exist. Never resurrects `staff-super-2` if another surviving
 * owner record exists or if `staff-super-2` was tombstoned by a duplicate merge.
 */
export async function ensureInitialStaffSeeded(): Promise<void> {
  try {
    const fbUser = await waitForFirebaseAuthUser();
    const currentEmail = fbUser?.email?.trim().toLowerCase();
    if (currentEmail !== 'sadikrtx3060@gmail.com') return;

    const { activeOwnerDocs, deletedIds } = await findActiveOwnerStaffDocsInFirestore();
    if (activeOwnerDocs.length > 0) {
      // An active owner Super Admin record already exists (under ANY ID) — never seed a duplicate!
      return;
    }

    // If `staff-super-2` was explicitly merged away and no doc was returned (e.g., transient read), do not resurrect it
    if (deletedIds.has('staff-super-2')) {
      return;
    }

    const nowIso = new Date().toISOString();
    const superRef = doc(db, 'staff', 'staff-super-2');
    const snap = await getDoc(superRef).catch(() => null);
    const existing = snap?.exists() ? (snap.data() as Record<string, any>) : null;

    if (!existing || String(existing.email || '').trim().toLowerCase() !== 'sadikrtx3060@gmail.com') {
      const sanitizedSuperDoc = buildCleanFirestoreStaffDoc(
        {
          id: 'staff-super-2',
          name: existing?.name || auth.currentUser?.displayName || 'Super Admin',
          email: 'sadikrtx3060@gmail.com',
          phone: existing?.phone || '+880 1887713212',
          role: 'super_admin',
          permissions: ['*'],
          isActive: true,
          status: 'active',
          isRemoved: false,
          createdAt: existing?.createdAt || nowIso,
          lastLogin: nowIso,
          createdBy: 'System Root',
        },
        'staff-super-2',
        nowIso
      );
      await setDoc(superRef, sanitizedSuperDoc, { merge: true });
    }
  } catch {}
}

async function fetchRawStaffDocsFromFirestore(): Promise<{
  docs: StaffUser[];
  deletedIds: Set<string>;
  deletedEmails: Set<string>;
}> {
  const deletedIds = new Set<string>();
  const deletedEmails = new Set<string>();

  try {
    const delSnap = await getDocs(collection(db, 'deletedStaff'));
    delSnap.forEach((docSnap) => {
      deletedIds.add(docSnap.id);
      const d = docSnap.data();
      // Merge tombstones (`mergedIntoId`) are strictly ID-only — NEVER hide the surviving record's shared email!
      if (d?.email && !d?.mergedIntoId) {
        deletedEmails.add(String(d.email).trim().toLowerCase());
      }
    });
  } catch {}

  const snap = await getDocs(collection(db, 'staff'));
  const docs: StaffUser[] = [];
  snap.forEach((docSnap) => {
    const raw = docSnap.data() as StaffUser;
    const id = raw?.id || docSnap.id;
    const rawEmailLower = (raw?.email || '').trim().toLowerCase();
    const emailLower = rawEmailLower === 'super@kenaxbd.com' ? 'sadikrtx3060@gmail.com' : rawEmailLower;
    if (!id) return;
    if (deletedIds.has(id) || (emailLower && deletedEmails.has(emailLower))) return;
    docs.push(
      stripStaffSecrets({
        ...raw,
        id,
        email: emailLower || raw.email,
        isActive: raw.isActive !== false && raw.status !== 'suspended',
        status: raw.status || (raw.isActive === false ? 'suspended' : 'active'),
        createdAt:
          normalizeFirestoreTimestampValue((raw as any).createdAtServer) ||
          normalizeFirestoreTimestampValue(raw.createdAt) ||
          new Date().toISOString(),
        lastLogin:
          normalizeFirestoreTimestampValue((raw as any).lastLoginServer) ||
          normalizeFirestoreTimestampValue(raw.lastLogin),
      }) as StaffUser
    );
  });

  return { docs: sortStaffListDeterministically(docs), deletedIds, deletedEmails };
}

// Fetch all Staff (Super Admin only — strips secrets, falls back to server API if needed)
export async function getStaffFromDB(): Promise<StaffUser[]> {
  try {
    const hasSuperAccess = await hasFirebaseStaffAccess('super_admin');
    if (hasSuperAccess) {
      const { docs } = await fetchRawStaffDocsFromFirestore();
      if (docs.length > 0) return docs.map((s) => stripStaffSecrets(s) as StaffUser);
    }
    const serverStaff = await fetchServerStaff();
    if (serverStaff.length > 0) return sortStaffListDeterministically(serverStaff);
    return [];
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'staff');
  }
}

/**
 * Helper to resolve & sync the verified Super Admin StaffUser record in `(default)` Firestore
 * after Firebase Auth verification for `sadikrtx3060@gmail.com`.
 * Always reuses the existing surviving owner document ID if one exists (never resurrects `staff-super-2`).
 */
async function buildAndSyncVerifiedSuperAdminStaff(): Promise<StaffUser> {
  const nowIso = new Date().toISOString();
  const { activeOwnerDocs } = await findActiveOwnerStaffDocsInFirestore();

  if (activeOwnerDocs.length > 0) {
    const existingOwner = activeOwnerDocs[0];
    const updatedOwner: StaffUser = stripStaffSecrets({
      ...existingOwner,
      email: 'sadikrtx3060@gmail.com',
      role: 'super_admin',
      isActive: true,
      status: 'active',
      isRemoved: false,
      lastLogin: nowIso,
      updatedAt: nowIso,
    }) as StaffUser;

    try {
      await setDoc(
        doc(db, 'staff', updatedOwner.id),
        buildCleanFirestoreStaffDoc(updatedOwner, updatedOwner.id, nowIso),
        { merge: true }
      );
    } catch {}

    saveStaffSession(updatedOwner);
    return updatedOwner;
  }

  const superStaff: StaffUser = {
    id: 'staff-super-2',
    name: auth?.currentUser?.displayName || 'Super Admin',
    email: 'sadikrtx3060@gmail.com',
    phone: '+880 1887713212',
    role: 'super_admin',
    permissions: ['*'],
    isActive: true,
    status: 'active',
    createdAt: nowIso,
    lastLogin: nowIso,
    createdBy: 'System Root',
  };

  try {
    await setDoc(
      doc(db, 'staff', 'staff-super-2'),
      buildCleanFirestoreStaffDoc(superStaff, 'staff-super-2', nowIso),
      { merge: true }
    );
  } catch {}

  const safeStaff = stripStaffSecrets(superStaff) as StaffUser;
  saveStaffSession(safeStaff);
  return safeStaff;
}

/**
 * Authenticate Super Admin via Firebase Google Sign-In (`sadikrtx3060@gmail.com`).
 * Works seamlessly on published Firebase Hosting as well as Cloud Run preview because
 * `firestore.rules` recognizes verified `sadikrtx3060@gmail.com` via `isBootstrapSuperAdmin()`.
 */
export async function authenticateSuperAdminWithGoogle(): Promise<{
  success: boolean;
  staff?: StaffUser;
  error?: string;
}> {
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({
      prompt: 'select_account',
      login_hint: 'sadikrtx3060@gmail.com',
    });

    await setPersistence(auth, browserLocalPersistence).catch(() => {});
    const cred = await signInWithPopup(auth, provider);
    const signedInEmail = cred.user?.email?.trim().toLowerCase() || '';

    if (signedInEmail !== 'sadikrtx3060@gmail.com') {
      // Check if this Google account matches another active staff member in Firestore
      try {
        const snap = await getDocs(
          query(collection(db, 'staff'), where('email', '==', signedInEmail), limit(1))
        );
        if (!snap.empty) {
          const staffDoc = snap.docs[0].data() as StaffUser;
          if (staffDoc && staffDoc.isRemoved) {
            await signOut(auth).catch(() => {});
            return {
              success: false,
              error: 'এই স্টাফ অ্যাকাউন্টটি অপসারণ করা হয়েছে। সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।',
            };
          }
          if (staffDoc && (staffDoc.isActive === false || staffDoc.status === 'suspended')) {
            await signOut(auth).catch(() => {});
            return {
              success: false,
              error: 'আপনার স্টাফ অ্যাকাউন্টটি স্থগিত করা হয়েছে। পুনরায় সক্রিয় করতে সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।',
            };
          }
          if (staffDoc) {
            const safeStaff = stripStaffSecrets({
              ...staffDoc,
              id: staffDoc.id || snap.docs[0].id,
              email: signedInEmail,
              lastLogin: new Date().toISOString(),
            }) as StaffUser;
            saveStaffSession(safeStaff);
            return { success: true, staff: safeStaff };
          }
        }
      } catch {}

      await signOut(auth).catch(() => {});
      return {
        success: false,
        error: `Access denied for "${signedInEmail}". Only sadikrtx3060@gmail.com is authorized for Super Admin Google login.`,
      };
    }

    await cred.user.getIdToken(true);
    const safeStaff = await buildAndSyncVerifiedSuperAdminStaff();
    return { success: true, staff: safeStaff };
  } catch (err: any) {
    console.error('[KenaX BD] Super Admin Google login error:', err);
    return {
      success: false,
      error: err?.message || 'Google Sign-In was cancelled or failed. Please try again.',
    };
  }
}

/**
 * Authenticate Staff via server-side `/api/staff-auth/login` (salted scrypt + Firebase Custom Token),
 * with automatic Firebase Authentication fallback on static Firebase Hosting deployments.
 * NEVER downloads password hashes to the browser or verifies passwords against stored hashes client-side.
 */
export async function authenticateStaffFromDB(
  identifier: string,
  plainPassword: string
): Promise<{ success: boolean; staff?: StaffUser; error?: string }> {
  const cleanInput = normalizeStaffLoginIdentifier(identifier);
  if (!cleanInput || !plainPassword) {
    return { success: false, error: 'Please enter both Email/Mobile and Password.' };
  }

  // 1. Primary path: Server-side `/api/staff-auth/login` (Express / Cloud Run / Cloud Functions)
  try {
    const res = await fetch('/api/staff-auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getEnvApiHeaders(),
      },
      body: JSON.stringify({
        identifier: cleanInput,
        password: plainPassword,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;

    if (res.ok && data?.ok && data?.staff) {
      // Complete Firebase Auth sign-in with Custom Claims when server returns a Firebase Custom Token
      if (data.customToken && auth) {
        try {
          await setPersistence(auth, browserLocalPersistence).catch(() => {});
          await signInWithCustomToken(auth, data.customToken);
          await auth.currentUser?.getIdToken(true);
        } catch (firebaseAuthErr) {
          console.warn('[KenaX BD] Custom token sign-in notice:', firebaseAuthErr);
        }
      } else if (auth?.currentUser) {
        // Clear any leftover Customer or mismatched Firebase Auth session so it cannot
        // fire privileged staff Firestore listeners without matching staff claims.
        try {
          const currentFbUser = auth.currentUser;
          const staffEmailLower = String(data.staff.email || '').trim().toLowerCase();
          const currentEmailLower = (currentFbUser.email || '').trim().toLowerCase();
          const isMatchingBootstrap =
            staffEmailLower === 'sadikrtx3060@gmail.com' &&
            currentEmailLower === 'sadikrtx3060@gmail.com' &&
            Boolean(currentFbUser.emailVerified);
          let hasMatchingStaffClaim = false;
          if (!isMatchingBootstrap) {
            const tokenRes = await currentFbUser.getIdTokenResult().catch(() => null);
            hasMatchingStaffClaim =
              typeof tokenRes?.claims?.staffId === 'string' &&
              tokenRes.claims.staffId === data.staff.id;
          }
          if (!isMatchingBootstrap && !hasMatchingStaffClaim) {
            await signOut(auth).catch(() => {});
          }
        } catch {
          await signOut(auth).catch(() => {});
        }
      }

      // Store server-signed token if provided
      if (data.token) {
        setServerStaffToken(data.token);
      }

      const normalizedStaff = {
        ...data.staff,
        email:
          String(data.staff.email || '').trim().toLowerCase() === 'super@kenaxbd.com'
            ? 'sadikrtx3060@gmail.com'
            : data.staff.email,
      };
      const safeStaff = stripStaffSecrets(normalizedStaff) as StaffUser;
      saveStaffSession(safeStaff);
      return { success: true, staff: safeStaff };
    }

    // Immediately enforce suspension / removal refusal — NEVER fall through when the server confirms account is blocked
    if (res.status === 403 && (data?.error === 'staff_suspended' || data?.error === 'staff_removed')) {
      return {
        success: false,
        error:
          data?.message ||
          (data?.error === 'staff_removed'
            ? 'এই স্টাফ অ্যাকাউন্টটি অপসারণ করা হয়েছে। সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।'
            : 'আপনার স্টাফ অ্যাকাউন্টটি স্থগিত করা হয়েছে। পুনরায় সক্রিয় করতে সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।'),
      };
    }

    // If the server explicitly responded with JSON error (and it wasn't an unseeded/missing backend on static Hosting),
    // try Firebase Auth fallback before returning an error.
  } catch (err) {
    console.warn('[KenaX BD] /api/staff-auth/login unreachable, trying Firebase Auth fallback:', err);
  }

  // 2. Fallback path for Firebase Hosting: Firebase Authentication (`signInWithEmailAndPassword`)
  if (cleanInput.includes('@')) {
    try {
      await setPersistence(auth, browserLocalPersistence).catch(() => {});
      const cred = await signInWithEmailAndPassword(auth, cleanInput, plainPassword);
      const authedEmail = cred.user?.email?.trim().toLowerCase() || cleanInput;
      await cred.user.getIdToken(true);

      if (authedEmail === 'sadikrtx3060@gmail.com') {
        const safeStaff = await buildAndSyncVerifiedSuperAdminStaff();
        return { success: true, staff: safeStaff };
      }

      // Look up the authenticated staff member's own document in `(default)` Firestore
      const staffSnap = await getDocs(
        query(collection(db, 'staff'), where('email', '==', authedEmail), limit(1))
      );
      if (!staffSnap.empty) {
        const docSnap = staffSnap.docs[0];
        const rawStaff = docSnap.data() as StaffUser;
        if (rawStaff.isRemoved) {
          await signOut(auth).catch(() => {});
          return {
            success: false,
            error: 'এই স্টাফ অ্যাকাউন্টটি অপসারণ করা হয়েছে। সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।',
          };
        }
        if (rawStaff.isActive === false || rawStaff.status === 'suspended') {
          await signOut(auth).catch(() => {});
          return {
            success: false,
            error: 'আপনার স্টাফ অ্যাকাউন্টটি স্থগিত করা হয়েছে। পুনরায় সক্রিয় করতে সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।',
          };
        }
        const safeStaff = stripStaffSecrets({
          ...rawStaff,
          id: rawStaff.id || docSnap.id,
          email: authedEmail,
          lastLogin: new Date().toISOString(),
        }) as StaffUser;
        saveStaffSession(safeStaff);
        return { success: true, staff: safeStaff };
      }
    } catch (firebaseEmailErr: any) {
      // If user is trying to log in as Super Admin (`sadikrtx3060@gmail.com`) on static Firebase Hosting
      // where Email/Password isn't enabled in Firebase Auth console, check if they are already signed in
      // with Google as `sadikrtx3060@gmail.com` or prompt Google Sign-In popup automatically!
      if (cleanInput === 'sadikrtx3060@gmail.com') {
        if (auth?.currentUser?.email?.trim().toLowerCase() === 'sadikrtx3060@gmail.com') {
          const safeStaff = await buildAndSyncVerifiedSuperAdminStaff();
          return { success: true, staff: safeStaff };
        }
        const googleRes = await authenticateSuperAdminWithGoogle();
        if (googleRes.success && googleRes.staff) {
          return googleRes;
        }
      }
    }
  }

  return {
    success: false,
    error:
      cleanInput === 'sadikrtx3060@gmail.com'
        ? 'পাসওয়ার্ড যাচাই করা যায়নি অথবা ফায়ারবেস হোস্টিংয়ে Google ভেরিফিকেশন প্রয়োজন। নিচের "Google দিয়ে সুপার অ্যাডমিন লগইন (sadikrtx3060@gmail.com)" বাটনে ক্লিক করুন।'
        : 'Invalid staff credentials. Access denied.',
  };
}

export async function signOutStaffAuth(): Promise<void> {
  clearStaffSession();
  try {
    if (auth?.currentUser) {
      await signOut(auth);
    }
  } catch {}
}

/**
 * Re-validate a restored 3-day staff session against server/Firestore on app load or reload.
 * - Waits for Firebase Auth initial state hydration (`auth.authStateReady()`).
 * - Checks that the staff account still exists, is active, and has the current role/permissions.
 * - Never extends the fixed 3-day `expiresAt` timestamp.
 * - Only returns `{ valid: false }` when the server or Firestore explicitly confirms the account
 *   was deleted, removed, or suspended.
 */
export async function revalidateStaffSessionFromDB(
  sessionStaff: StaffUser
): Promise<{ valid: boolean; staff?: StaffUser }> {
  if (!sessionStaff || (!sessionStaff.id && !sessionStaff.email)) {
    return { valid: false };
  }

  // Wait for Firebase Auth browserLocalPersistence rehydration before hitting Firestore
  try {
    if (typeof (auth as any)?.authStateReady === 'function') {
      await Promise.race([
        (auth as any).authStateReady(),
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ]);
    }
  } catch {}

  const staffId = sessionStaff.id;
  const rawEmail = (sessionStaff.email || '').trim().toLowerCase();
  const emailLower = rawEmail === 'super@kenaxbd.com' ? 'sadikrtx3060@gmail.com' : rawEmail;
  const isBootstrapSuper = emailLower === 'sadikrtx3060@gmail.com' || staffId === 'staff-super-2';

  // 1. Check Firestore `(default)` database FIRST when Firebase Auth is signed in (authoritative source of truth)
  try {
    if (auth?.currentUser) {
      // Check deletedStaff tombstone for non-bootstrap staff
      if (!isBootstrapSuper && staffId) {
        try {
          const delSnap = await getDoc(doc(db, 'deletedStaff', staffId));
          if (delSnap.exists()) {
            return { valid: false };
          }
        } catch {}
      }

      if (staffId) {
        const docSnap = await getDoc(doc(db, 'staff', staffId));
        if (docSnap.exists()) {
          const raw = docSnap.data() as StaffUser;
          if (raw.isRemoved === true || raw.isActive === false || raw.status === 'suspended') {
            return { valid: false };
          }
          const cleanStaff = stripStaffSecrets({
            ...sessionStaff,
            ...raw,
            id: raw.id || docSnap.id,
            email: (raw.email || emailLower).trim().toLowerCase(),
            isActive: true,
            status: 'active',
          }) as StaffUser;
          return { valid: true, staff: cleanStaff };
        }
      }

      // If the owner's previous ID (e.g. `staff-super-2`) was merged into another surviving owner doc,
      // seamlessly resolve to that surviving doc instead of resurrecting `staff-super-2`!
      if (isBootstrapSuper && auth.currentUser.email?.trim().toLowerCase() === 'sadikrtx3060@gmail.com') {
        const { activeOwnerDocs } = await findActiveOwnerStaffDocsInFirestore();
        if (activeOwnerDocs.length > 0) {
          return { valid: true, staff: activeOwnerDocs[0] };
        }
        await ensureInitialStaffSeeded().catch(() => {});
        return {
          valid: true,
          staff: stripStaffSecrets({
            ...sessionStaff,
            id: sessionStaff.id || 'staff-super-2',
            email: 'sadikrtx3060@gmail.com',
            role: 'super_admin',
            isActive: true,
            status: 'active',
          }) as StaffUser,
        };
      }
    }
  } catch {}

  // 2. Fallback: Check server `/api/staff-auth/me` if a Bearer token is available
  try {
    const headers = await buildStaffAuthHeaders();
    if (headers['Authorization']) {
      const res = await fetch('/api/staff-auth/me', {
        method: 'GET',
        headers,
      });
      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
      if (res.ok && data?.ok && data?.staff) {
        const srv = data.staff;
        if (srv.isRemoved === true || srv.isActive === false || srv.status === 'suspended') {
          return { valid: false };
        }
        const cleanStaff = stripStaffSecrets({
          ...sessionStaff,
          ...srv,
          email:
            String(srv.email || emailLower).trim().toLowerCase() === 'super@kenaxbd.com'
              ? 'sadikrtx3060@gmail.com'
              : srv.email || emailLower,
        }) as StaffUser;
        return { valid: true, staff: cleanStaff };
      }
      if ((res.status === 401 || res.status === 403) && data?.error && !isBootstrapSuper) {
        const msg = String(data.message || data.error || '').toLowerCase();
        if (msg.includes('suspended') || msg.includes('removed') || msg.includes('not found') || msg.includes('revoked')) {
          return { valid: false };
        }
      }
    }
  } catch {}

  // If offline or Firebase Auth client token is not used (e.g. local Express token mode),
  // preserve the unexpired 3-day session rather than kicking the admin out on reload.
  return { valid: true, staff: stripStaffSecrets(sessionStaff) as StaffUser };
}

/**
 * Create or Update Staff via server-verified Super Admin endpoint (`/api/staff-auth/staff`),
 * with direct Firestore fallback on static Firebase Hosting when signed in as verified Super Admin (`sadikrtx3060@gmail.com`).
 */
export async function saveStaffToDB(staff: StaffUser, isNew = false): Promise<void> {
  if (!staff || (!staff.id && !staff.email)) return;

  const staffId = staff.id || 'staff-' + Date.now();
  const rawEmail = (staff.email || '').trim().toLowerCase();
  const cleanEmail = rawEmail === 'super@kenaxbd.com' ? 'sadikrtx3060@gmail.com' : rawEmail;
  const headers = await buildStaffAuthHeaders();

  const payload: Record<string, any> = {
    id: staffId,
    name: staff.name,
    email: cleanEmail,
    phone: staff.phone || '',
    role: staff.role,
    permissions: Array.isArray(staff.permissions) ? staff.permissions : [],
    status: staff.isActive === false || staff.status === 'suspended' ? 'suspended' : 'active',
    isActive: staff.isActive !== false && staff.status !== 'suspended',
    isRemoved: Boolean(staff.isRemoved),
  };
  if (staff.avatar !== undefined) {
    payload.avatar = staff.avatar;
  }
  if (staff.ownerNote !== undefined) {
    payload.ownerNote = staff.ownerNote;
  }
  if (staff.password && staff.password.trim().length > 0) {
    payload.password = staff.password.trim();
  }

  let savedOnServer = false;
  let serverStaffData: any = null;

  if (headers['Authorization']) {
    try {
      let res: Response;
      if (isNew) {
        res = await fetch('/api/staff-auth/staff', {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
      } else {
        res = await fetch(`/api/staff-auth/staff/${encodeURIComponent(staffId)}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify(payload),
        });
        if (res.status === 404) {
          res = await fetch('/api/staff-auth/staff', {
            method: 'POST',
            headers,
            body: JSON.stringify(payload),
          });
        }
      }

      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
      if (res.ok && data?.ok) {
        savedOnServer = true;
        serverStaffData = data.staff;
      } else if (data?.error && res.status >= 400 && res.status < 500 && res.status !== 404) {
        throw new Error(data.message || data.error);
      }
    } catch (err: any) {
      if (err?.message && !err.message.includes('Failed to fetch') && !err.message.includes('NetworkError')) {
        // Allow fallback if Super Admin is authenticated in Firebase Auth
        if (auth?.currentUser?.email?.trim().toLowerCase() !== 'sadikrtx3060@gmail.com') {
          throw err;
        }
      }
    }
  }

  const fbUser = await waitForFirebaseAuthUser();
  let persistedToFirestore = false;

  // ALWAYS persist to Cloud Firestore when authenticated in Firebase Auth (never skip just because
  // server disk sync succeeded — server uses unauthenticated client SDK and cannot write Firestore!)
  if (fbUser || !savedOnServer) {
    const nowIso = new Date().toISOString();
    const sanitizedFirestoreDoc = buildCleanFirestoreStaffDoc(
      {
        ...staff,
        id: staffId,
        email: cleanEmail,
      },
      staffId,
      nowIso
    );
    await setDoc(doc(db, 'staff', staffId), sanitizedFirestoreDoc, { merge: true });
    if (!sanitizedFirestoreDoc.isRemoved) {
      await deleteDoc(doc(db, 'deletedStaff', staffId)).catch(() => {});
    }
    persistedToFirestore = true;
    serverStaffData = serverStaffData || sanitizedFirestoreDoc;
  }

  if (!savedOnServer && !persistedToFirestore) {
    throw new Error('স্টাফ তথ্য সংরক্ষণ করা যায়নি। পুনরায় লগইন করে চেষ্টা করুন।');
  }

  // Refresh active browser session metadata (WITHOUT any secrets) if this is the logged-in user
  try {
    const activeSessionRaw = localStorage.getItem('kenax_staff_session');
    if (activeSessionRaw && serverStaffData) {
      const parsed = JSON.parse(activeSessionRaw);
      if (parsed?.id === staffId) {
        saveStaffSession(stripStaffSecrets(serverStaffData) as StaffUser, { preserveExpiry: true });
      }
    }
  } catch {}
}

/**
 * Authenticated staff self-service password change (verifies currentPassword on server).
 */
export async function changeStaffPasswordInDB(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const headers = await buildStaffAuthHeaders();
  if (!headers['Authorization']) {
    throw new Error('Unauthorized: Please sign in again to change your password.');
  }
  const res = await fetch('/api/staff-auth/change-password', {
    method: 'POST',
    headers,
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.message || data?.error || 'Failed to update password.');
  }
  if (data.token) {
    setServerStaffToken(data.token);
  }
}

/**
 * Delete Staff via server-verified Super Admin endpoint (`DELETE /api/staff-auth/staff/:staffId`),
 * with direct Firestore fallback on static Firebase Hosting when signed in as verified Super Admin.
 */
export async function deleteStaffFromDB(staffId: string, staffEmail?: string): Promise<void> {
  const lowerEmail = staffEmail ? staffEmail.trim().toLowerCase() : '';
  const headers = await buildStaffAuthHeaders();

  let deletedOnServer = false;
  if (headers['Authorization']) {
    try {
      const res = await fetch(`/api/staff-auth/staff/${encodeURIComponent(staffId)}`, {
        method: 'DELETE',
        headers,
      });
      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
      if (res.ok && data?.ok) {
        deletedOnServer = true;
      }
    } catch {}
  }

  const fbUser = await waitForFirebaseAuthUser();
  let deletedInFirestore = false;

  if (fbUser || !deletedOnServer) {
    await setDoc(doc(db, 'deletedStaff', staffId), {
      id: staffId,
      email: lowerEmail,
      deletedAt: new Date().toISOString(),
    });
    await deleteDoc(doc(db, 'staff', staffId));
    deletedInFirestore = true;
  }

  if (!deletedOnServer && !deletedInFirestore) {
    throw new Error('স্টাফ অ্যাকাউন্ট মুছে ফেলা যায়নি। পুনরায় লগইন করে চেষ্টা করুন।');
  }

  // Clear active browser session if the deleted staff member was signed in on this browser
  try {
    const activeRaw = localStorage.getItem('kenax_staff_session');
    if (activeRaw) {
      const active = JSON.parse(activeRaw);
      if (active && active.id === staffId) {
        await signOutStaffAuth();
      }
    }
  } catch {}
}

/**
 * Owner-operated duplicate merge: saves the surviving staff record, migrates any server
 * credential from the duplicate ID if the survivor lacks one, and permanently removes ONLY
 * the duplicate document ID in BOTH server store AND Cloud Firestore (writing an ID-only
 * tombstone WITHOUT email so the surviving record's shared email is never filtered out).
 * Never swallows persistence errors.
 */
export async function mergeDuplicateStaffInDB(
  keepStaff: StaffUser,
  removeStaffId: string
): Promise<{
  ok: boolean;
  staff: StaffUser;
  credentialMigrated?: boolean;
  usedServer?: boolean;
  persistedToFirestore?: boolean;
}> {
  if (!keepStaff?.id || !removeStaffId || keepStaff.id === removeStaffId) {
    throw new Error('দুটি ভিন্ন স্টাফ রেকর্ড নির্বাচন করা আবশ্যক।');
  }

  const nowIso = new Date().toISOString();
  const headers = await buildStaffAuthHeaders();
  const rawEmail = (keepStaff.email || '').trim().toLowerCase();
  const cleanEmail =
    rawEmail === 'super@kenaxbd.com' || rawEmail === 'superadmin@kenaxbd.com'
      ? 'sadikrtx3060@gmail.com'
      : rawEmail;

  const safeKeep: StaffUser = stripStaffSecrets({
    ...keepStaff,
    email: cleanEmail,
    status: keepStaff.isActive === false || keepStaff.status === 'suspended' ? 'suspended' : 'active',
    isActive: keepStaff.isActive !== false && keepStaff.status !== 'suspended',
    isRemoved: false,
    updatedAt: nowIso,
  }) as StaffUser;

  const cleanFirestoreKeep = buildCleanFirestoreStaffDoc(safeKeep, safeKeep.id, nowIso);

  let mergedOnServer = false;
  let serverResult: any = null;
  let serverErrorMessage = '';

  // 1. Server credential migration + server staff store sync
  if (headers['Authorization']) {
    try {
      const res = await fetch('/api/staff-auth/merge', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          keepStaff: cleanFirestoreKeep,
          removeStaffId,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
      if (res.ok && data?.ok) {
        mergedOnServer = true;
        serverResult = data;
        if (data.token) {
          setServerStaffToken(data.token);
        }
      } else if (data?.error && res.status >= 400 && res.status < 500 && res.status !== 404) {
        throw new Error(data.message || data.error);
      } else if (!res.ok) {
        serverErrorMessage = data?.message || data?.error || `HTTP ${res.status}`;
      }
    } catch (err: any) {
      if (err?.message && !err.message.includes('Failed to fetch') && !err.message.includes('NetworkError')) {
        if (auth?.currentUser?.email?.trim().toLowerCase() !== 'sadikrtx3060@gmail.com') {
          throw err;
        }
        serverErrorMessage = err.message;
      }
    }
  }

  // 2. Authoritative Cloud Firestore write/delete (ALWAYS executed when Firebase Auth is signed in,
  // never skipped when `mergedOnServer === true`, and errors are NEVER swallowed!)
  const fbUser = await waitForFirebaseAuthUser();
  let persistedToFirestore = false;

  if (fbUser) {
    try {
      // Save surviving record cleanly (full overwrite without any `undefined` or secret fields)
      await setDoc(doc(db, 'staff', safeKeep.id), cleanFirestoreKeep);
      // Tombstone ONLY the removed duplicate ID — NEVER include `email` on a merge tombstone!
      await setDoc(doc(db, 'deletedStaff', removeStaffId), {
        id: removeStaffId,
        mergedIntoId: safeKeep.id,
        deletedAt: nowIso,
      });
      // Permanently delete the duplicate record from `/staff`
      await deleteDoc(doc(db, 'staff', removeStaffId));
      // Ensure the surviving ID is not blocked by any stale tombstone
      await deleteDoc(doc(db, 'deletedStaff', safeKeep.id)).catch(() => {});
      persistedToFirestore = true;
    } catch (firestoreErr: any) {
      const code = firestoreErr?.code ? ` (${firestoreErr.code})` : '';
      throw new Error(
        `মার্জ Firestore ডাটাবেসে সেভ করা যায়নি${code}। অনুগ্রহ করে পুনরায় লগইন করে আবার চেষ্টা করুন।`
      );
    }
  }

  if (!mergedOnServer && !persistedToFirestore) {
    throw new Error(
      serverErrorMessage ||
        'সার্ভার বা Firestore সংযোগ না থাকায় মার্জ সেভ করা যায়নি। পুনরায় লগইন করে চেষ্টা করুন।'
    );
  }

  const finalSurvivor = stripStaffSecrets(
    serverResult?.staff ? { ...safeKeep, ...serverResult.staff, id: safeKeep.id } : safeKeep
  ) as StaffUser;

  // 3. Keep the surviving owner's active browser session & custom token intact (never lock out the owner)
  try {
    const activeRaw = localStorage.getItem('kenax_staff_session');
    if (activeRaw) {
      const parsed = JSON.parse(activeRaw);
      if (
        parsed?.id === removeStaffId ||
        parsed?.id === finalSurvivor.id ||
        (parsed?.email && cleanEmail && String(parsed.email).trim().toLowerCase() === cleanEmail)
      ) {
        saveStaffSession(finalSurvivor, { preserveExpiry: true });
      }
    }
  } catch {}

  if (
    serverResult?.customToken &&
    auth?.currentUser &&
    auth.currentUser.uid === removeStaffId &&
    auth.currentUser.email?.trim().toLowerCase() !== 'sadikrtx3060@gmail.com'
  ) {
    try {
      await signInWithCustomToken(auth, serverResult.customToken);
      await auth.currentUser?.getIdToken(true);
    } catch {}
  }

  return {
    ok: true,
    staff: finalSurvivor,
    credentialMigrated: Boolean(serverResult?.credentialMigrated),
    usedServer: mergedOnServer,
    persistedToFirestore,
  };
}

// Real-time Firestore listener for Staff collection (Single Source of Truth — strips secrets)
export function subscribeToStaff(callback: (staff: StaffUser[]) => void): () => void {
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      // Ensure initial Super Admin exists ONLY if zero active owner records exist
      ensureInitialStaffSeeded().catch(() => {});

      const unsub = onSnapshot(
        collection(db, 'staff'),
        async (snapshot) => {
          const deletedIds = new Set<string>();
          const deletedEmails = new Set<string>();
          try {
            const delSnap = await getDocs(collection(db, 'deletedStaff'));
            delSnap.forEach((d) => {
              deletedIds.add(d.id);
              const data = d.data();
              // Defensive guard: merge tombstones (`mergedIntoId`) are strictly ID-only
              if (data?.email && !data?.mergedIntoId) {
                deletedEmails.add(String(data.email).trim().toLowerCase());
              }
            });
          } catch {}

          const list: StaffUser[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as StaffUser;
            const id = raw?.id || docSnap.id;
            const rawEmailLower = (raw?.email || '').trim().toLowerCase();
            const emailLower =
              rawEmailLower === 'super@kenaxbd.com' ? 'sadikrtx3060@gmail.com' : rawEmailLower;
            if (!id) return;
            if (deletedIds.has(id) || (emailLower && deletedEmails.has(emailLower))) return;
            list.push(
              stripStaffSecrets({
                ...raw,
                id,
                email: emailLower || raw.email,
                isActive: raw.isActive !== false && raw.status !== 'suspended',
                status: raw.status || (raw.isActive === false ? 'suspended' : 'active'),
                createdAt:
                  normalizeFirestoreTimestampValue((raw as any).createdAtServer) ||
                  normalizeFirestoreTimestampValue(raw.createdAt) ||
                  new Date().toISOString(),
                lastLogin:
                  normalizeFirestoreTimestampValue((raw as any).lastLoginServer) ||
                  normalizeFirestoreTimestampValue(raw.lastLogin),
                lastSeenAt:
                  normalizeFirestoreTimestampValue((raw as any).lastSeenAtServer) ||
                  normalizeFirestoreTimestampValue(raw.lastSeenAt),
                isOnline: raw.isOnline,
              }) as StaffUser
            );
          });
          callback(sortStaffListDeterministically(list));
        },
        (err) => {
          console.error('[KenaX BD] Staff real-time listener error:', err);
        }
      );
      return unsub;
    } catch {
      return () => {};
    }
  }, { minStaffLevel: 'super_admin' });
}

// Real-time Firestore listener for a single staff member's own document (used by Moderator/Manager/Admin)
export function subscribeToOwnStaffDoc(
  staffId: string,
  callback: (staff: StaffUser | null) => void
): () => void {
  if (!staffId) return () => {};
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      return onSnapshot(
        doc(db, 'staff', staffId),
        (docSnap) => {
          if (!docSnap.exists()) {
            callback(null);
            return;
          }
          const raw = docSnap.data() as StaffUser;
          const id = raw?.id || docSnap.id;
          callback(
            stripStaffSecrets({
              ...raw,
              id,
              email: (raw?.email || '').trim().toLowerCase() || raw.email,
              isActive: raw.isActive !== false && raw.status !== 'suspended',
              status: raw.status || (raw.isActive === false ? 'suspended' : 'active'),
              createdAt:
                normalizeFirestoreTimestampValue((raw as any).createdAtServer) ||
                normalizeFirestoreTimestampValue(raw.createdAt) ||
                new Date().toISOString(),
              lastLogin:
                normalizeFirestoreTimestampValue((raw as any).lastLoginServer) ||
                normalizeFirestoreTimestampValue(raw.lastLogin),
            }) as StaffUser
          );
        },
        (err) => {
          console.warn('[KenaX BD] Own staff doc real-time listener notice:', err);
        }
      );
    } catch {
      return () => {};
    }
  }, { minStaffLevel: 'moderator' });
}

// ----------------------------------------------------
// CUSTOMERS OPERATIONS (Cloud Firestore Single Source of Truth)
// ----------------------------------------------------
// Fetch single customer record directly from Cloud Firestore (never localStorage)
export async function fetchCustomerRecordFromDB(customerId: string): Promise<CustomerRecord | null> {
  if (!customerId) return null;

  try {
    const deletedIds = await getCachedDeletedCustomerIds('deletedCustomers');
    if (deletedIds.includes(customerId)) {
      return null;
    }
  } catch {}

  try {
    const docRef = doc(db, 'customers', customerId);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const data = snap.data() as CustomerRecord;
      if (data && data.isV2Account) {
        return data;
      } else {
        deleteDoc(docRef).catch(() => {});
        return null;
      }
    }
  } catch (err) {
    console.warn('[KenaX BD] fetchCustomerRecordFromDB notice:', err);
  }

  return null;
}

// Central Server Customers Helper
export async function fetchServerCustomers(): Promise<CustomerRecord[]> {
  try {
    const res = await fetch('/api/customers', { headers: getEnvApiHeaders() });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) return data;
    }
  } catch (err) {}
  return [];
}

export async function getCustomersFromDB(): Promise<CustomerRecord[]> {
  const hasAccess = await hasFirebaseStaffAccess('moderator');
  if (!hasAccess) return [];
  const deletedCustomerIds = new Set<string>();
  try {
    const cachedDeletedIds = await getCachedDeletedCustomerIds('deletedCustomers');
    cachedDeletedIds.forEach((id) => deletedCustomerIds.add(id));
  } catch {}

  try {
    const colRef = collection(db, 'customers');
    const snapshot = await getDocs(colRef);
    const dbItems: CustomerRecord[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as CustomerRecord;
      const id = data?.id || docSnap.id;
      if (isPseudoStaffCustomerId(docSnap.id) || isPseudoStaffCustomerId(id)) {
        deleteDoc(doc(db, 'customers', docSnap.id)).catch(() => {});
      } else if (deletedCustomerIds.has(docSnap.id) || (id && deletedCustomerIds.has(id))) {
        deleteDoc(doc(db, 'customers', docSnap.id)).catch(() => {});
      } else if (data && (id || data.email || data.mobile)) {
        dbItems.push({ ...data, id });
      }
    });
    return mergeCustomersLists([], dbItems).filter((c) => c && c.id && !deletedCustomerIds.has(c.id));
  } catch (err) {
    console.error('[KenaX BD] Firestore getCustomersFromDB error:', err);
    return [];
  }
}

/**
 * Idempotent one-time Firestore migration for KenaX BD Phone-Identity V1:
 * - Removes `staff-cust-*` pseudo-customers from `customers`
 * - Merges duplicate `customers` docs sharing a normalized phone into ONE surviving record
 * - Drops orphaned/non-existent order references and recomputes counters strictly from real orders
 * - Creates missing guest customer records for any real orders without a customer doc
 * - Repairs `order.customerId` on every real order so no order points to a missing/broken/pseudo doc
 */
export async function runCustomerPhoneIdentityMigrationInDB(options?: {
  canDelete?: boolean;
}): Promise<{
  migrated: boolean;
  summary: CustomerMigrationPlan['summary'] | null;
  survivingCustomers?: CustomerRecord[];
}> {
  const fbUser = await waitForFirebaseAuthUser();
  if (!fbUser) return { migrated: false, summary: null };

  try {
    const [custSnap, orderSnap] = await Promise.all([
      getDocs(collection(db, 'customers')),
      getDocs(collection(db, 'orders')),
    ]);

    const rawCustomers: CustomerRecord[] = [];
    custSnap.forEach((d) => {
      const data = d.data() as CustomerRecord;
      if (data) {
        rawCustomers.push({ ...data, id: d.id });
      }
    });

    const rawOrders: Order[] = [];
    orderSnap.forEach((d) => {
      const data = d.data();
      if (data) {
        rawOrders.push(normalizeOrderRecord(data, d.id));
      }
    });

    const nowIso = new Date().toISOString();
    const plan = buildCustomerDeduplicationMigrationPlan(rawCustomers, rawOrders, nowIso);

    if (!plan.needsMigration) {
      return {
        migrated: false,
        summary: plan.summary,
        survivingCustomers: plan.survivingCustomers,
      };
    }

    // 1. Upsert surviving / newly created customer docs (clean full overwrite so stale counters/refs disappear)
    for (const cust of plan.customersToUpsert) {
      const cleaned = cleanFirestoreData({
        ...cust,
        isV2Account: true,
        updatedAt: nowIso,
      });
      await deleteDoc(doc(db, 'deletedCustomers', cust.id)).catch(() => {});
      await setDoc(doc(db, 'customers', cust.id), {
        ...cleaned,
        updatedAtServer: serverTimestamp(),
      });
    }

    // 2. Repair order.customerId on every real order pointing to missing/broken/pseudo/duplicate doc
    for (const repair of plan.orderRepairs) {
      await updateDoc(doc(db, 'orders', repair.orderId), {
        customerId: repair.nextCustomerId,
        updatedAt: nowIso,
        updatedAtServer: serverTimestamp(),
      }).catch((err) => {
        console.warn(`[Customer Phone Migration] Order ${repair.orderId} relink notice:`, err);
      });
    }

    // 3. Delete merged duplicate docs & staff-cust-* pseudo-customers (Admin / Super Admin)
    if (options?.canDelete !== false) {
      const idsToDelete = Array.from(
        new Set([...plan.duplicateIdsToDelete, ...plan.staffPseudoIdsToDelete])
      );
      for (const dupId of idsToDelete) {
        await deleteDoc(doc(db, 'customers', dupId)).catch((err) => {
          console.warn(`[Customer Phone Migration] Delete duplicate ${dupId} notice:`, err);
        });
      }
    }

    // 4. Mirror migration trigger to local server store (non-blocking)
    try {
      const token = getStaffAuthBearerToken();
      if (token) {
        fetch('/api/customers/migrate-phone-identity', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            ...getEnvApiHeaders(),
          },
        }).catch(() => {});
      }
    } catch {}

    deletedCustomersCache = null;

    return {
      migrated: true,
      summary: plan.summary,
      survivingCustomers: plan.survivingCustomers,
    };
  } catch (err) {
    console.warn('[Customer Phone Migration] Firestore migration notice:', err);
    return { migrated: false, summary: null };
  }
}

export async function updateCustomerInDB(
  customerId: string,
  updates: Partial<CustomerRecord>
): Promise<void> {
  if (!customerId) return;
  if (customerId.startsWith('staff-cust-')) return;

  const cleaned = cleanFirestoreData({
    ...updates,
    isV2Account: true,
    updatedAt: new Date().toISOString(),
  });

  try {
    await setDoc(
      doc(db, 'customers', customerId),
      { ...cleaned, updatedAtServer: serverTimestamp() },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `customers/${customerId}`);
  }

  fetch('/api/customers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
    body: JSON.stringify({ id: customerId, ...cleaned }),
  }).catch(() => {});

  // Keep active logged-in customer session in sync if ID matches
  try {
    const activeCustomerRaw = localStorage.getItem('kenax_current_customer');
    if (activeCustomerRaw) {
      const activeCust: CustomerRecord = JSON.parse(activeCustomerRaw);
      if (activeCust.id === customerId) {
        const mergedActive: any = { ...activeCust, ...cleaned };
        delete mergedActive.password;
        safeSetLocalStorage('kenax_current_customer', JSON.stringify(mergedActive));
      }
    }
  } catch {}
}

export async function deleteCustomerFromDB(customerId: string): Promise<void> {
  fetch(`/api/customers/${encodeURIComponent(customerId)}`, {
    method: 'DELETE',
    headers: getEnvApiHeaders(),
  }).catch(() => {});

  // Clear active customer session if it matches
  try {
    const activeRaw = localStorage.getItem('kenax_current_customer');
    if (activeRaw) {
      const activeCust = JSON.parse(activeRaw);
      if (activeCust.id === customerId) {
        localStorage.removeItem('kenax_current_customer');
      }
    }
  } catch {}

  deletedCustomersCache = null;
  try {
    await deleteDoc(doc(db, 'customers', customerId));
    await setDoc(doc(db, 'deletedCustomers', customerId), {
      id: customerId,
      deletedAt: new Date().toISOString(),
      deletedAtServer: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `customers/${customerId}`);
  }
}

export async function saveCustomerToDB(
  customer: CustomerRecord,
  options?: { isNewRegistration?: boolean }
): Promise<void> {
  if (!customer || !customer.id) return;
  if (customer.id.startsWith('staff-cust-')) return;

  const customerWithV2 = {
    ...customer,
    isV2Account: true,
    updatedAt: new Date().toISOString(),
  };
  const cleaned: any = cleanFirestoreData(customerWithV2);

  if (cleaned && Array.isArray(cleaned.cart)) {
    cleaned.cart = cleaned.cart.map((item: any) => ({
      ...item,
      productImage: item.productImage && item.productImage.startsWith('data:') ? '' : item.productImage,
    }));
  }

  deletedCustomersCache = null;

  // Under zero-trust Firestore rules, direct updates to existing /customers/{id} docs require
  // Firebase Auth (staff or matching customer UID). Unauthenticated clients can only CREATE
  // brand-new customer registrations/guest records; background cart/wishlist/address updates
  // for non-Firebase-authenticated sessions sync via /api/customers instead of triggering a
  // client-side Firestore permission denial.
  if (auth.currentUser) {
    try {
      await deleteDoc(doc(db, 'deletedCustomers', customer.id)).catch(() => {});
      await setDoc(
        doc(db, 'customers', customer.id),
        { ...cleaned, updatedAtServer: serverTimestamp() },
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `customers/${customer.id}`);
    }
  } else if (options?.isNewRegistration) {
    try {
      await setDoc(doc(db, 'customers', customer.id), {
        ...cleaned,
        createdAtServer: serverTimestamp(),
        updatedAtServer: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `customers/${customer.id}`);
    }
  }

  fetch('/api/customers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
    body: JSON.stringify(cleaned),
  }).catch(() => {});
}

// Helper to clean object for Firestore to avoid "Unsupported field value: undefined" errors
export function cleanFirestoreData<T>(obj: T): T {
  if (obj === null || obj === undefined) {
    return null as unknown as T;
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => cleanFirestoreData(item)) as unknown as T;
  }
  if (typeof obj === 'object') {
    const cleaned: any = {};
    for (const [key, value] of Object.entries(obj)) {
      if (value !== undefined) {
        cleaned[key] = cleanFirestoreData(value);
      }
    }
    return cleaned;
  }
  return obj;
}

// ----------------------------------------------------
// ACTIVITY LOGS (PERMANENT AUDIT TRAIL)
// ----------------------------------------------------

/**
 * Flushes any pending activity logs queued during offline or connection disruptions
 */
export async function syncPendingActivityLogs(): Promise<void> {
  try {
    const pendingRaw = localStorage.getItem('kenax_pending_activity_logs');
    if (!pendingRaw) return;
    const pendingLogs: ActivityLog[] = JSON.parse(pendingRaw);
    if (!Array.isArray(pendingLogs) || pendingLogs.length === 0) return;

    const remaining: ActivityLog[] = [];
    for (const log of pendingLogs) {
      try {
        const cleaned = cleanFirestoreData(log);
        await setDoc(doc(db, 'activityLogs', log.id), cleaned, { merge: true });
      } catch (err) {
        console.warn(`[KenaX BD] Failed to flush pending log #${log.id} to Firestore:`, err);
        remaining.push(log);
      }
    }
    if (remaining.length > 0) {
      safeSetLocalStorage('kenax_pending_activity_logs', JSON.stringify(remaining));
    } else {
      localStorage.removeItem('kenax_pending_activity_logs');
    }
  } catch (err) {
    console.warn('[KenaX BD] syncPendingActivityLogs error:', err);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    syncPendingActivityLogs().catch(() => {});
  });
}

const LEGACY_SAMPLE_ACTIVITY_IDS = new Set(['log-101', 'log-102', 'log-103', 'log-104', 'log-105']);

export function isLegacyFakeActivityLog(log: Partial<ActivityLog> | any): boolean {
  if (!log) return true;
  if (log.id && LEGACY_SAMPLE_ACTIVITY_IDS.has(String(log.id))) return true;
  const details = String(log.details || '').toLowerCase();
  const target = String(log.targetId || '').toLowerCase();
  const ts = String(log.timestamp || '');
  if (
    ts.startsWith('2025-02-') &&
    (details.includes('redmi note 13') ||
      details.includes('xiaomi redmi buds 5') ||
      details.includes('iphone 15') ||
      details.includes('galaxy s24') ||
      details.includes('bk9a77218x') ||
      details.includes('pth-ctg-9821') ||
      target === 'kb-89242' ||
      target === 'xia-rn13-8-256')
  ) {
    return true;
  }
  return false;
}

function mergeActivityLogLists(primary: ActivityLog[], secondary: ActivityLog[]): ActivityLog[] {
  const byId = new Map<string, ActivityLog>();
  [...primary, ...secondary].forEach((item) => {
    if (!item || isLegacyFakeActivityLog(item)) return;
    if (item.id) {
      byId.set(item.id, { ...(byId.get(item.id) || {}), ...item });
    }
  });
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
}

let cachedClientNetworkInfo: { ip?: string; device?: string } | null = null;
let pendingClientNetworkPromise: Promise<{ ip?: string; device?: string }> | null = null;

export function getClientDeviceSummary(): string | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const ua = navigator.userAgent || '';
  if (!ua) return undefined;
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = '';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return os ? `${browser} · ${os}` : browser;
}

export async function resolveRealClientNetworkInfo(): Promise<{ ip?: string; device?: string }> {
  if (cachedClientNetworkInfo) return cachedClientNetworkInfo;
  if (pendingClientNetworkPromise) return pendingClientNetworkPromise;
  const fallbackDevice = getClientDeviceSummary();
  if (typeof window === 'undefined') {
    return { device: fallbackDevice };
  }
  pendingClientNetworkPromise = fetch('/api/client-ip', { headers: getEnvApiHeaders() })
    .then(async (res) => {
      if (!res.ok) return { device: fallbackDevice };
      const data = await res.json().catch(() => ({}));
      const ip = typeof data?.ip === 'string' && data.ip.trim() ? data.ip.trim() : undefined;
      const device =
        typeof data?.device === 'string' && data.device.trim()
          ? data.device.trim()
          : fallbackDevice;
      cachedClientNetworkInfo = { ip, device };
      return cachedClientNetworkInfo;
    })
    .catch(() => ({ device: fallbackDevice }))
    .finally(() => {
      pendingClientNetworkPromise = null;
    });
  return pendingClientNetworkPromise;
}

export async function fetchServerActivityLogs(): Promise<ActivityLog[]> {
  try {
    const headers = await buildStaffAuthHeaders();
    if (!headers['Authorization']) return [];
    const res = await fetch('/api/activity-logs', { headers });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !ct.includes('application/json')) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data.filter((item) => item && !isLegacyFakeActivityLog(item));
  } catch {
    return [];
  }
}

export async function getActivityLogsFromDB(maxLimit: number = 1000): Promise<ActivityLog[]> {
  const hasAccess = await hasFirebaseStaffAccess('moderator');
  if (!hasAccess) return [];
  await syncPendingActivityLogs().catch(() => {});

  try {
    const colRef = collection(db, 'activityLogs');
    let snapshot = await getDocs(query(colRef, orderBy('timestamp', 'desc'), limit(maxLimit)));
    if (snapshot.empty) {
      snapshot = await getDocs(query(colRef, limit(maxLimit)));
    }
    const items: ActivityLog[] = [];
    snapshot.forEach((docSnap) => {
      const raw = docSnap.data() as ActivityLog;
      if (!isLegacyFakeActivityLog(raw)) {
        items.push({
          ...raw,
          id: raw.id || docSnap.id,
          _firestoreDocId: docSnap.id,
          timestamp:
            normalizeFirestoreTimestampValue((raw as any).timestampServer) ||
            normalizeFirestoreTimestampValue(raw.timestamp) ||
            new Date().toISOString(),
        } as ActivityLog);
      }
    });
    return mergeActivityLogLists([], items);
  } catch (err) {
    console.error('[KenaX BD] Firestore getActivityLogsFromDB error:', err);
    return [];
  }
}

export async function logActivityToDB(
  log: Omit<ActivityLog, 'id' | 'timestamp'> | ActivityLog
): Promise<ActivityLog> {
  const logId = (log as ActivityLog).id || `log-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const timestamp = (log as ActivityLog).timestamp || new Date().toISOString();
  const netInfo: { ip?: string; device?: string } =
    cachedClientNetworkInfo || (await resolveRealClientNetworkInfo().catch(() => ({} as { ip?: string; device?: string })));
  const resolvedIp = (log as any).ipAddress || (log as any).ip || netInfo.ip || undefined;
  const resolvedDevice = (log as any).device || netInfo.device || getClientDeviceSummary() || undefined;

  const newLog: ActivityLog = {
    ...log,
    staffEmail: log.staffEmail ? log.staffEmail.trim().toLowerCase() : undefined,
    id: logId,
    timestamp,
    ...(resolvedIp ? { ipAddress: resolvedIp } : {}),
    ...(resolvedDevice ? { device: resolvedDevice } : {}),
  };

  const cleaned = cleanFirestoreData(newLog);

  try {
    buildStaffAuthHeaders()
      .then((headers) => {
        if (!headers['Authorization']) return;
        return fetch('/api/activity-logs', {
          method: 'POST',
          headers,
          body: JSON.stringify(newLog),
        });
      })
      .catch(() => {});
  } catch {}

  try {
    await setDoc(
      doc(db, 'activityLogs', newLog.id),
      { ...cleaned, timestampServer: serverTimestamp() },
      { merge: true }
    );
    syncPendingActivityLogs().catch(() => {});
  } catch (err) {
    console.warn('[KenaX BD] Firestore logActivityToDB error:', err);
  }

  return newLog;
}

export function subscribeToActivityLogs(
  onLogsChanged: (logs: ActivityLog[]) => void,
  maxLimit: number = 50
): Unsubscribe {
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const colRef = collection(db, 'activityLogs');
      const boundedQuery = query(colRef, orderBy('timestamp', 'desc'), limit(maxLimit));
      return onSnapshot(
        boundedQuery,
        (snapshot) => {
          const items: ActivityLog[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as ActivityLog;
            if (!isLegacyFakeActivityLog(raw)) {
              items.push({
                ...raw,
                id: raw.id || docSnap.id,
                _firestoreDocId: docSnap.id,
                timestamp:
                  normalizeFirestoreTimestampValue((raw as any).timestampServer) ||
                  normalizeFirestoreTimestampValue(raw.timestamp) ||
                  new Date().toISOString(),
              } as ActivityLog);
            }
          });
          onLogsChanged(mergeActivityLogLists([], items));
        },
        (error) => {
          console.error('[KenaX BD] Activity logs real-time listener error:', error);
        }
      );
    } catch (e) {
      console.warn('[KenaX BD] subscribeToActivityLogs setup failed:', e);
      return () => {};
    }
  }, { minStaffLevel: 'moderator' });
}

// ----------------------------------------------------
// ACTIVITY LOG RETENTION SETTINGS & SUPER-ADMIN PURGE
// ----------------------------------------------------
const ACTIVITY_RETENTION_DOC_ID = 'activityLogRetention';
const VALID_RETENTION_DAYS = new Set<ActivityLogRetentionDays>([0, 7, 10, 30]);

export async function getActivityLogRetentionSettingsFromDB(): Promise<ActivityLogRetentionSettings> {
  const fallback: ActivityLogRetentionSettings = { retentionDays: 0 };
  try {
    const fbUser = await waitForFirebaseAuthUser();
    if (!fbUser) return fallback;
    const snap = await getDoc(doc(db, 'system_settings', ACTIVITY_RETENTION_DOC_ID));
    if (!snap.exists()) return fallback;
    const data = snap.data() as Partial<ActivityLogRetentionSettings>;
    const rawDays = Number(data.retentionDays) as ActivityLogRetentionDays;
    return {
      retentionDays: VALID_RETENTION_DAYS.has(rawDays) ? rawDays : 0,
      lastAutoCleanupAt: typeof data.lastAutoCleanupAt === 'string' ? data.lastAutoCleanupAt : undefined,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
      updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
      updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : undefined,
    };
  } catch (err) {
    console.warn('[KenaX BD] getActivityLogRetentionSettingsFromDB error:', err);
    return fallback;
  }
}

export async function saveActivityLogRetentionSettingsToDB(
  settings: ActivityLogRetentionSettings
): Promise<ActivityLogRetentionSettings> {
  const cleanDays: ActivityLogRetentionDays = VALID_RETENTION_DAYS.has(settings.retentionDays)
    ? settings.retentionDays
    : 0;
  const payload: ActivityLogRetentionSettings = {
    retentionDays: cleanDays,
    ...(settings.lastAutoCleanupAt ? { lastAutoCleanupAt: settings.lastAutoCleanupAt } : {}),
    updatedAt: settings.updatedAt || new Date().toISOString(),
    ...(settings.updatedBy ? { updatedBy: settings.updatedBy } : {}),
    ...(settings.updatedByEmail ? { updatedByEmail: settings.updatedByEmail.trim().toLowerCase() } : {}),
  };
  await setDoc(
    doc(db, 'system_settings', ACTIVITY_RETENTION_DOC_ID),
    cleanFirestoreData(payload),
    { merge: true }
  );
  return payload;
}

export function prunePendingActivityLogsQueue(options: {
  deletedIds?: string[];
  cutoffIso?: string;
  deleteAll?: boolean;
}): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (options.deleteAll) {
      localStorage.removeItem('kenax_pending_activity_logs');
      return;
    }
    const pendingRaw = localStorage.getItem('kenax_pending_activity_logs');
    if (!pendingRaw) return;
    const pendingLogs: ActivityLog[] = JSON.parse(pendingRaw);
    if (!Array.isArray(pendingLogs)) {
      localStorage.removeItem('kenax_pending_activity_logs');
      return;
    }
    const idSet = new Set((options.deletedIds || []).map(String));
    const cutoffMs = options.cutoffIso ? Date.parse(options.cutoffIso) : NaN;
    const kept = pendingLogs.filter((entry) => {
      if (!entry || !entry.id) return false;
      if (entry.isTombstone) return true;
      if (idSet.has(String(entry.id))) return false;
      if (!Number.isNaN(cutoffMs)) {
        const ts = Date.parse(entry.timestamp || '');
        if (!Number.isNaN(ts) && ts < cutoffMs) return false;
      }
      return true;
    });
    if (kept.length === 0) {
      localStorage.removeItem('kenax_pending_activity_logs');
    } else {
      safeSetLocalStorage('kenax_pending_activity_logs', JSON.stringify(kept));
    }
  } catch (err) {
    console.warn('[KenaX BD] Failed to prune pending activity logs queue:', err);
  }
}

export async function deleteActivityLogsFromDB(
  targetLogs: ActivityLog[],
  tombstone: ActivityLog,
  options?: { cutoffIso?: string; deleteAll?: boolean }
): Promise<{ deletedCount: number; tombstone: ActivityLog }> {
  // Defense-in-depth: tombstones are NEVER included in deletion targets
  const deletable = targetLogs.filter((l) => l && l.id && !l.isTombstone);
  const deletableIds = Array.from(
    new Set(
      deletable.flatMap((l) => {
        const fsId = (l as any)._firestoreDocId;
        return fsId && fsId !== l.id ? [String(l.id), String(fsId)] : [String(l.id)];
      })
    )
  );
  const targetIdSet = new Set(deletableIds);
  const cutoffMs = options?.cutoffIso ? Date.parse(options.cutoffIso) : NaN;

  // 1. Prune any pending offline localStorage queue so deleted logs can NEVER flush back
  prunePendingActivityLogsQueue({
    deletedIds: deletableIds,
    cutoffIso: options?.cutoffIso,
    deleteAll: options?.deleteAll,
  });

  const netInfo: { ip?: string; device?: string } =
    cachedClientNetworkInfo || (await resolveRealClientNetworkInfo().catch(() => ({} as { ip?: string; device?: string })));
  const finalTombstone: ActivityLog = {
    ...tombstone,
    isTombstone: true,
    ...(tombstone.ipAddress || netInfo.ip ? { ipAddress: tombstone.ipAddress || netInfo.ip } : {}),
    ...(tombstone.device || netInfo.device ? { device: tombstone.device || netInfo.device } : {}),
  };

  let firestoreDeletedCount = 0;
  let serverDeletedCount = 0;

  // 2. Delete ONLY genuinely existing non-tombstone documents from Cloud Firestore
  //    (avoids resource == null rule errors on server-only IDs AND captures >1000 docs / mismatched docIds)
  const fbUser = await waitForFirebaseAuthUser();
  if (fbUser) {
    const existingSnap = await getDocs(collection(db, 'activityLogs'));
    const firestoreDocIdsToDelete: string[] = [];
    existingSnap.forEach((docSnap) => {
      const raw = docSnap.data() as ActivityLog | undefined;
      if (!raw || raw.isTombstone === true) return;
      const docId = docSnap.id;
      const rawId = raw.id ? String(raw.id) : '';
      let matches = false;
      if (options?.deleteAll) {
        matches = true;
      } else if (targetIdSet.has(docId) || (rawId && targetIdSet.has(rawId))) {
        matches = true;
      } else if (!Number.isNaN(cutoffMs)) {
        const resolvedTs =
          normalizeFirestoreTimestampValue((raw as any).timestampServer) ||
          normalizeFirestoreTimestampValue(raw.timestamp) ||
          '';
        const tsMs = Date.parse(resolvedTs);
        if (!Number.isNaN(tsMs) && tsMs < cutoffMs) {
          matches = true;
        }
      }
      if (matches) {
        firestoreDocIdsToDelete.push(docId);
      }
    });

    const CHUNK_SIZE = 400;
    for (let i = 0; i < firestoreDocIdsToDelete.length; i += CHUNK_SIZE) {
      const chunk = firestoreDocIdsToDelete.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const docId of chunk) {
        batch.delete(doc(db, 'activityLogs', docId));
      }
      await batch.commit();
      firestoreDeletedCount += chunk.length;
    }

    // Write the single permanent tombstone entry into Cloud Firestore
    await setDoc(
      doc(db, 'activityLogs', finalTombstone.id),
      { ...cleanFirestoreData(finalTombstone), timestampServer: serverTimestamp() },
      { merge: false }
    );
  }

  // 3. Mirror deletion + tombstone to persistent Express JSON store and FAIL LOUDLY on HTTP error
  const headers = await buildStaffAuthHeaders();
  if (headers['Authorization']) {
    const res = await fetch('/api/activity-logs', {
      method: 'DELETE',
      headers,
      body: JSON.stringify({
        ids: deletableIds,
        cutoffIso: options?.cutoffIso,
        deleteAll: options?.deleteAll,
        tombstone: finalTombstone,
      }),
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok || (payload && payload.ok === false)) {
      throw new Error(payload?.message || payload?.error || `সার্ভার লগ মুছা ব্যর্থ (${res.status})`);
    }
    if (typeof payload?.deletedCount === 'number') {
      serverDeletedCount = payload.deletedCount;
    }
  } else if (!fbUser) {
    throw new Error('লগ মুছতে সুপার অ্যাডমিন সেশন যাচাই প্রয়োজন।');
  }

  // 4. Notify live AdminPortal listeners & closures immediately so deleted items cannot return on focus/snapshot
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('kenax:activityLogsDeleted', {
          detail: {
            deletedIds: deletableIds,
            cutoffIso: options?.cutoffIso,
            deleteAll: options?.deleteAll,
            tombstone: finalTombstone,
          },
        })
      );
    } catch {}
  }

  return {
    deletedCount: Math.max(deletable.length, firestoreDeletedCount, serverDeletedCount),
    tombstone: finalTombstone,
  };
}

// ----------------------------------------------------
// INVENTORY LOGS (STOCK ADJUSTMENTS)
// ----------------------------------------------------
export async function getStockLogsFromDB(maxLimit: number = 100): Promise<StockLog[]> {
  const hasAccess = await hasFirebaseStaffAccess('moderator');
  if (!hasAccess) return [];
  try {
    const colRef = collection(db, 'inventoryLogs');
    let snapshot = await getDocs(query(colRef, orderBy('timestamp', 'desc'), limit(maxLimit)));
    if (snapshot.empty) {
      snapshot = await getDocs(query(colRef, limit(maxLimit)));
    }
    const items: StockLog[] = [];
    snapshot.forEach((docSnap) => {
      const raw = docSnap.data() as StockLog;
      if (raw) {
        items.push({
          ...raw,
          id: raw.id || docSnap.id,
          timestamp:
            normalizeFirestoreTimestampValue((raw as any).timestampServer) ||
            normalizeFirestoreTimestampValue(raw.timestamp) ||
            new Date().toISOString(),
        });
      }
    });
    items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    return items;
  } catch (err) {
    console.error('[KenaX BD] Firestore getStockLogsFromDB error:', err);
    return [];
  }
}

export async function logStockAdjustmentToDB(
  log: Omit<StockLog, 'id' | 'timestamp'>
): Promise<StockLog> {
  const newLog: StockLog = {
    ...log,
    id: `stk-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    timestamp: new Date().toISOString(),
  };

  try {
    await setDoc(doc(db, 'inventoryLogs', newLog.id), {
      ...cleanFirestoreData(newLog),
      timestampServer: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `inventoryLogs/${newLog.id}`);
  }

  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('kenax_stock_logs_updated', { detail: newLog }));
    }
  } catch {}
  return newLog;
}

// ----------------------------------------------------
// ADMIN NOTIFICATIONS (Cloud Firestore Single Source of Truth)
// ----------------------------------------------------
export async function getNotificationsFromDB(maxLimit: number = 100): Promise<AdminNotification[]> {
  const hasAccess = await hasFirebaseStaffAccess('moderator');
  if (!hasAccess) return [];
  try {
    const colRef = collection(db, 'notifications');
    let snap = await getDocs(query(colRef, orderBy('createdAt', 'desc'), limit(maxLimit)));
    if (snap.empty) {
      snap = await getDocs(query(colRef, limit(maxLimit)));
    }
    const items: AdminNotification[] = [];
    snap.forEach((docSnap) => {
      const raw = docSnap.data() as AdminNotification;
      if (raw) {
        items.push({
          ...raw,
          id: raw.id || docSnap.id,
          createdAt:
            normalizeFirestoreTimestampValue((raw as any).createdAtServer) ||
            normalizeFirestoreTimestampValue(raw.createdAt) ||
            new Date().toISOString(),
        });
      }
    });
    items.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    return items;
  } catch (err) {
    console.warn('[KenaX BD] getNotificationsFromDB error:', err);
    return [];
  }
}

export async function markNotificationReadInDB(notifId: string): Promise<void> {
  if (!notifId) return;
  try {
    await setDoc(
      doc(db, 'notifications', notifId),
      { isRead: true, updatedAt: new Date().toISOString(), updatedAtServer: serverTimestamp() },
      { merge: true }
    );
  } catch (err) {
    console.warn('[KenaX BD] markNotificationReadInDB error:', err);
  }
}

export async function addNotificationToDB(
  notif: Omit<AdminNotification, 'id' | 'createdAt'>
): Promise<AdminNotification> {
  const newNotif: AdminNotification = {
    ...notif,
    id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    createdAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'notifications', newNotif.id), {
      ...cleanFirestoreData(newNotif),
      createdAtServer: serverTimestamp(),
    });
  } catch (err) {
    console.warn('[KenaX BD] addNotificationToDB error:', err);
  }
  return newNotif;
}

export function subscribeToNotifications(
  onNotificationsChanged: (notifs: AdminNotification[]) => void,
  maxLimit: number = 100
): Unsubscribe {
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const q = query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(maxLimit));
      return onSnapshot(
        q,
        (snap) => {
          const items: AdminNotification[] = [];
          snap.forEach((docSnap) => {
            const raw = docSnap.data() as AdminNotification;
            if (raw) {
              items.push({
                ...raw,
                id: raw.id || docSnap.id,
                createdAt:
                  normalizeFirestoreTimestampValue((raw as any).createdAtServer) ||
                  normalizeFirestoreTimestampValue(raw.createdAt) ||
                  new Date().toISOString(),
              });
            }
          });
          items.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
          onNotificationsChanged(items);
        },
        (err) => {
          console.warn('[KenaX BD] subscribeToNotifications error:', err);
        }
      );
    } catch {
      return () => {};
    }
  }, { minStaffLevel: 'moderator' });
}

// ----------------------------------------------------
// CART ACTIVITIES (LIVE CART TRACKING — Cloud Firestore Single Source of Truth)
// ----------------------------------------------------
export async function getCartActivitiesFromDB(maxLimit: number = 100): Promise<import('../types').CartActivity[]> {
  const hasAccess = await hasFirebaseStaffAccess('moderator');
  if (!hasAccess) return [];
  try {
    const colRef = collection(db, 'cartActivities');
    let snapshot = await getDocs(query(colRef, orderBy('updatedAt', 'desc'), limit(maxLimit)));
    if (snapshot.empty) {
      snapshot = await getDocs(query(colRef, limit(maxLimit)));
    }
    const items: import('../types').CartActivity[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as import('../types').CartActivity;
      if (data && data.items && data.items.length > 0) {
        items.push({ ...data, id: data.id || docSnap.id });
      }
    });
    items.sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
    return items;
  } catch (err) {
    console.warn('[KenaX BD] Firestore getCartActivitiesFromDB error:', err);
    return [];
  }
}

export function subscribeToCartActivities(
  onData: (items: import('../types').CartActivity[]) => void,
  onError?: (err: any) => void,
  maxLimit: number = 50
): () => void {
  if (isQuotaExceededFlag) return () => {};
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const colRef = collection(db, 'cartActivities');
      const boundedQuery = query(colRef, orderBy('updatedAt', 'desc'), limit(maxLimit));
      const unsub = onSnapshot(
        boundedQuery,
        (snapshot) => {
          const items: import('../types').CartActivity[] = [];
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as import('../types').CartActivity;
            if (data && data.items && data.items.length > 0) {
              items.push({ ...data, id: data.id || docSnap.id });
            }
          });
          items.sort(
            (a, b) =>
              new Date(b.updatedAt || b.createdAt).getTime() -
              new Date(a.updatedAt || a.createdAt).getTime()
          );
          onData(items);
        },
        (error) => {
          if (isQuotaExceededError(error)) markQuotaExceeded(error);
          console.warn('[KenaX BD] subscribeToCartActivities onSnapshot error:', error);
          if (onError) onError(error);
        }
      );
      return unsub;
    } catch (err) {
      console.warn('[KenaX BD] subscribeToCartActivities init error:', err);
      return () => {};
    }
  }, { minStaffLevel: 'moderator' });
}

export async function saveCartActivityToDB(cart: import('../types').CartActivity): Promise<void> {
  cart.isV2Activity = true;
  try {
    await setDoc(doc(db, 'cartActivities', cart.id), {
      ...cleanFirestoreData(cart),
      updatedAtServer: serverTimestamp(),
    });
  } catch (err) {
    console.warn('[KenaX BD] Firestore saveCartActivityToDB error:', err);
  }
}

export async function updateCartActivityStatusInDB(
  cartId: string,
  status: 'active' | 'converted' | 'abandoned' | 'contacted',
  extra?: { notes?: string; lastFollowUpBy?: string; lastFollowUpAt?: string }
): Promise<void> {
  const updateData: any = {
    status,
    updatedAt: new Date().toISOString(),
    updatedAtServer: serverTimestamp(),
    ...(extra || {}),
  };
  try {
    await withTimeout(
      updateDoc(doc(db, 'cartActivities', cartId), updateData),
      3000,
      'Cart activity status update'
    );
  } catch (err) {
    console.warn('[KenaX BD] Firestore updateCartActivityStatusInDB error:', err);
  }
}

export async function deleteCartActivityFromDB(cartId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'cartActivities', cartId));
  } catch (err) {
    console.warn('[KenaX BD] Firestore deleteCartActivityFromDB error:', err);
  }
}

// ----------------------------------------------------
// HERO BANNER VIDEO CHUNKED FIRESTORE STORAGE
// ----------------------------------------------------
const VIDEO_CHUNK_SIZE = 700000; // ~700KB per chunk to safely stay within Firestore 1MB document limit

export async function saveHeroVideoToFirestore(slideId: string, videoDataUrl: string): Promise<void> {
  if (!slideId || !videoDataUrl) return;
  try {
    const totalChunks = Math.ceil(videoDataUrl.length / VIDEO_CHUNK_SIZE);
    
    // 1. Write meta document
    const metaRef = doc(db, 'heroBannerVideos', slideId);
    await setDoc(metaRef, {
      slideId,
      totalChunks,
      length: videoDataUrl.length,
      updatedAt: new Date().toISOString(),
    });

    // 2. Write chunk sub-documents
    for (let i = 0; i < totalChunks; i++) {
      const chunkData = videoDataUrl.substring(i * VIDEO_CHUNK_SIZE, (i + 1) * VIDEO_CHUNK_SIZE);
      const chunkRef = doc(db, 'heroBannerVideos', slideId, 'chunks', `chunk_${i}`);
      await setDoc(chunkRef, {
        index: i,
        data: chunkData,
      });
    }
  } catch (err) {
    console.error(`[KenaX BD] Error saving hero video to Firestore for slide ${slideId}:`, err);
  }
}

export async function loadHeroVideoFromFirestore(slideId: string): Promise<string | null> {
  if (!slideId) return null;
  try {
    const metaRef = doc(db, 'heroBannerVideos', slideId);
    const metaSnap = await getDoc(metaRef);
    if (!metaSnap.exists()) return null;

    const { totalChunks } = metaSnap.data();
    if (!totalChunks || totalChunks <= 0) return null;

    const chunkPromises = [];
    for (let i = 0; i < totalChunks; i++) {
      const chunkRef = doc(db, 'heroBannerVideos', slideId, 'chunks', `chunk_${i}`);
      chunkPromises.push(getDoc(chunkRef));
    }

    const chunkSnaps = await Promise.all(chunkPromises);
    let fullDataUrl = '';
    for (const cSnap of chunkSnaps) {
      if (cSnap.exists()) {
        fullDataUrl += cSnap.data().data || '';
      }
    }

    return fullDataUrl || null;
  } catch (err) {
    console.error(`[KenaX BD] Error loading hero video from Firestore for slide ${slideId}:`, err);
    return null;
  }
}

export async function deleteHeroVideoFromFirestore(slideId: string): Promise<void> {
  if (!slideId) return;
  try {
    const metaRef = doc(db, 'heroBannerVideos', slideId);
    const metaSnap = await getDoc(metaRef);
    if (metaSnap.exists()) {
      const { totalChunks } = metaSnap.data();
      if (totalChunks && totalChunks > 0) {
        for (let i = 0; i < totalChunks; i++) {
          const chunkRef = doc(db, 'heroBannerVideos', slideId, 'chunks', `chunk_${i}`);
          await deleteDoc(chunkRef);
        }
      }
      await deleteDoc(metaRef);
    }
  } catch (err) {
    console.error(`[KenaX BD] Error deleting hero video from Firestore for slide ${slideId}:`, err);
  }
}

export async function hydrateHeroVideosInSettings(settings: WebsiteSettings): Promise<WebsiteSettings> {
  if (!settings || !settings.heroBanners || !Array.isArray(settings.heroBanners)) {
    return settings;
  }

  const updatedBanners = [...settings.heroBanners];
  let changed = false;

  for (let i = 0; i < updatedBanners.length; i++) {
    const slide = updatedBanners[i];
    if (slide.mediaType === 'video') {
      if (
        slide.videoUrl?.startsWith('firestore_video:') ||
        slide.videoUrl === 'data_video_stored_in_db' ||
        !slide.videoUrl ||
        !slide.videoUrl.startsWith('data:video')
      ) {
        const fullVideo = await loadHeroVideoFromFirestore(slide.id);
        if (fullVideo) {
          updatedBanners[i] = { ...slide, videoUrl: fullVideo };
          changed = true;
        }
      }
    }
  }

  return changed ? { ...settings, heroBanners: updatedBanners } : settings;
}

// ----------------------------------------------------
// WEBSITE SETTINGS OPERATIONS (Cloud Firestore Single Source of Truth)
// ----------------------------------------------------
async function fetchServerSettingsFallback(): Promise<WebsiteSettings | null> {
  if (typeof window === 'undefined' && typeof fetch === 'undefined') return null;
  try {
    const res = await fetch('/api/settings', {
      method: 'GET',
      headers: { Accept: 'application/json', ...getEnvApiHeaders() },
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (data && typeof data === 'object' && Object.keys(data).length > 0) {
      return data as WebsiteSettings;
    }
  } catch {}
  return null;
}

function getLatestSettingsTimestampMs(s?: Partial<WebsiteSettings> | null): number {
  if (!s) return 0;
  let maxMs = 0;
  for (const raw of [
    s.paymentGatewaysUpdatedAt,
    (s as any).storeProfileUpdatedAt,
    (s as any).updatedAt,
  ]) {
    if (typeof raw === 'string' && raw) {
      const parsed = Date.parse(raw);
      if (Number.isFinite(parsed) && parsed > maxMs) maxMs = parsed;
    }
  }
  return maxMs;
}

export async function getSettingsFromDB(): Promise<WebsiteSettings> {
  let firestoreData: WebsiteSettings | null = null;
  let firestoreErr: unknown = null;
  try {
    const docRef = doc(db, 'websiteSettings', INITIAL_WEBSITE_SETTINGS.id);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      let data = snap.data() as WebsiteSettings;
      if ('tagCollectionBanners' in (data as Record<string, unknown>)) {
        delete (data as Record<string, unknown>).tagCollectionBanners;
        updateDoc(docRef, { tagCollectionBanners: deleteField() }).catch(() => {});
      }
      data = await hydrateHeroVideosInSettings(data);
      firestoreData = data;
    }
  } catch (err) {
    firestoreErr = err;
  }

  const serverData = await fetchServerSettingsFallback();

  if (firestoreErr) {
    const errMsg = firestoreErr instanceof Error ? firestoreErr.message : String(firestoreErr);
    const errCode = String((firestoreErr as any)?.code || '').toLowerCase();
    const isOfflineErr = errCode === 'unavailable' || errMsg.includes('the client is offline');
    if (isOfflineErr && serverData) {
      console.warn('[KenaX BD] Firestore offline during settings load; using server fallback.');
    } else {
      console.error('[KenaX BD] Firestore getSettingsFromDB error:', firestoreErr);
    }
  }

  if (firestoreData && serverData) {
    const fsPgTs = Date.parse(String(firestoreData.paymentGatewaysUpdatedAt || '')) || 0;
    const srvPgTs = Date.parse(String(serverData.paymentGatewaysUpdatedAt || '')) || 0;
    // If server settings has a newer saved paymentGateways timestamp (e.g. saved when client lacked Firebase custom token), merge it cleanly
    if (srvPgTs > fsPgTs && Array.isArray(serverData.paymentGateways) && serverData.paymentGateways.length > 0) {
      return {
        ...firestoreData,
        paymentGateways: serverData.paymentGateways,
        paymentGatewaysUpdatedAt: serverData.paymentGatewaysUpdatedAt,
        bkashNumber: serverData.bkashNumber ?? firestoreData.bkashNumber,
        bkashType: serverData.bkashType ?? firestoreData.bkashType,
        nagadNumber: serverData.nagadNumber ?? firestoreData.nagadNumber,
        nagadType: serverData.nagadType ?? firestoreData.nagadType,
        rocketNumber: serverData.rocketNumber ?? firestoreData.rocketNumber,
        paymentInstructionsNotice:
          serverData.paymentInstructionsNotice ?? firestoreData.paymentInstructionsNotice,
        enableCod: serverData.enableCod ?? firestoreData.enableCod,
        enableFullPayment: serverData.enableFullPayment ?? firestoreData.enableFullPayment,
        enableDeliveryOnlyPayment:
          serverData.enableDeliveryOnlyPayment ?? firestoreData.enableDeliveryOnlyPayment,
      };
    }
    const fsMax = getLatestSettingsTimestampMs(firestoreData);
    const srvMax = getLatestSettingsTimestampMs(serverData);
    if (srvMax > fsMax) {
      return { ...firestoreData, ...serverData };
    }
    return firestoreData;
  }

  if (firestoreData) return firestoreData;
  if (serverData) return { ...INITIAL_WEBSITE_SETTINGS, ...serverData };
  return INITIAL_WEBSITE_SETTINGS;
}

const RETIRED_SETTINGS_KEYS = [
  'tagCollectionBanners',
  'lpEnableCod',
  'lpEnableDeliveryAdvance',
  'lpEnableFullAdvance',
  ['custom', 'Order', 'StepNames'].join(''),
  ['sheets', 'Sync', 'Enabled'].join(''),
  ['google', 'Spreadsheet', 'Id'].join(''),
  ['google', 'Spreadsheet', 'Url'].join(''),
  ['autoSync', 'Google', 'Sheets'].join(''),
  ['google', 'Sheets', 'LastSyncedAt'].join(''),
];

function sanitizeSiteSettingsForFirestore(input: any): any {
  if (!input || typeof input !== 'object') return input;
  const copy = JSON.parse(JSON.stringify(input));
  for (const key of [
    'steadfastApiKey',
    'steadfastSecretKey',
    'steadfastWebhookSecret',
    'pathaoApiKey',
    'pathaoSecretKey',
    'redxApiToken',
    'carrybeeApiKey',
    ...RETIRED_SETTINGS_KEYS,
  ]) {
    if (key in copy) delete copy[key];
  }
  if (copy.courierCredentials && typeof copy.courierCredentials === 'object') {
    const cc = copy.courierCredentials;
    for (const k of [
      'steadfastApiKey',
      'steadfastSecretKey',
      'steadfastWebhookToken',
      'steadfastWebhookSecret',
      'pathaoClientSecret',
      'pathaoPassword',
      'pathaoApiKey',
      'pathaoSecretKey',
      'redxApiToken',
      'redxAccessToken',
      'carrybeeApiKey',
      'carrybeeClientSecret',
    ]) {
      if (k in cc) delete cc[k];
    }
    if (Array.isArray(cc.customCouriers)) {
      cc.customCouriers = cc.customCouriers.map((c: any) => {
        if (!c || typeof c !== 'object') return c;
        const cleanC = { ...c };
        delete cleanC.apiKey;
        delete cleanC.secretKey;
        delete cleanC.webhookToken;
        return cleanC;
      });
    }
  }
  if (copy.advertiserSettings && typeof copy.advertiserSettings === 'object') {
    if (copy.advertiserSettings.meta && typeof copy.advertiserSettings.meta === 'object') {
      const m = copy.advertiserSettings.meta;
      if (m.capiToken) {
        m.hasCapiToken = true;
        m.capiTokenLast4 = String(m.capiToken).slice(-4);
      }
      delete m.capiToken;
      delete m.systemUserToken;
    }
    if (copy.advertiserSettings.tiktok && typeof copy.advertiserSettings.tiktok === 'object') {
      const t = copy.advertiserSettings.tiktok;
      if (t.eventsApiToken) {
        t.hasEventsApiToken = true;
        t.eventsApiTokenLast4 = String(t.eventsApiToken).slice(-4);
      }
      delete t.eventsApiToken;
    }
  }
  return copy;
}

export async function saveSettingsToDB(settings: any): Promise<void> {
  const currentSettings = await getSettingsFromDB().catch(() => INITIAL_WEBSITE_SETTINGS);
  const fullMergedSettings = sanitizeSiteSettingsForFirestore({
    ...currentSettings,
    ...settings,
    id: settings?.id || currentSettings?.id || INITIAL_WEBSITE_SETTINGS.id,
    updatedAt: new Date().toISOString(),
  });

  // Synchronize top-level bkashNumber / nagadNumber / rocketNumber with paymentGateways
  if (Array.isArray(fullMergedSettings.paymentGateways) && fullMergedSettings.paymentGateways.length > 0) {
    for (const gw of fullMergedSettings.paymentGateways) {
      if (!gw || typeof gw !== 'object') continue;
      const idLower = String(gw.id || '').trim().toLowerCase();
      const nameLower = String(gw.name || '').trim().toLowerCase();
      if (idLower === 'bkash' || nameLower.includes('bkash') || nameLower.includes('বিকাশ')) {
        if (gw.accountNumber) fullMergedSettings.bkashNumber = String(gw.accountNumber).trim();
        if (gw.accountType) fullMergedSettings.bkashType = gw.accountType;
      } else if (idLower === 'nagad' || nameLower.includes('nagad') || nameLower.includes('নগদ')) {
        if (gw.accountNumber) fullMergedSettings.nagadNumber = String(gw.accountNumber).trim();
        if (gw.accountType) fullMergedSettings.nagadType = gw.accountType;
      } else if (idLower === 'rocket' || nameLower.includes('rocket') || nameLower.includes('রকেট')) {
        if (gw.accountNumber) fullMergedSettings.rocketNumber = String(gw.accountNumber).trim();
      }
    }
  }

  let firestoreSaved = false;
  let firestoreErr: unknown = null;
  let serverSaved = false;

  // 1. Persist to server /api/settings immediately so both server store and fallback stay in sync
  try {
    const srvRes = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
      body: JSON.stringify(fullMergedSettings),
    });
    if (srvRes.ok) {
      serverSaved = true;
    }
  } catch {}

  // 2. Persist to Cloud Firestore `websiteSettings/site-settings-main`
  try {
    const settingsToSave = JSON.parse(JSON.stringify(fullMergedSettings));

    if (settingsToSave.heroBanners && Array.isArray(settingsToSave.heroBanners)) {
      for (const slide of settingsToSave.heroBanners) {
        if (slide.mediaType === 'video' && slide.videoUrl && slide.videoUrl.startsWith('data:video')) {
          await saveHeroVideoToFirestore(slide.id, slide.videoUrl);
          slide.videoUrl = `firestore_video:${slide.id}`;
        }
      }
    }

    const cleaned = cleanFirestoreData(settingsToSave);
    const docId = settingsToSave.id || INITIAL_WEBSITE_SETTINGS.id;
    const retiredFieldDeletes: Record<string, unknown> = {};
    for (const rk of RETIRED_SETTINGS_KEYS) {
      retiredFieldDeletes[rk] = deleteField();
    }
    await setDoc(
      doc(db, 'websiteSettings', docId),
      { ...cleaned, ...retiredFieldDeletes, updatedAtServer: serverTimestamp() },
      { merge: true }
    );
    firestoreSaved = true;
  } catch (err) {
    firestoreErr = err;
  }

  if (!firestoreSaved && !serverSaved && firestoreErr) {
    handleFirestoreError(firestoreErr, OperationType.WRITE, `websiteSettings/${INITIAL_WEBSITE_SETTINGS.id}`);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('kenax_settings_updated', { detail: fullMergedSettings }));
  }
}

export async function saveHeroBannersToDB(heroBanners: HeroBannerItem[]): Promise<void> {
  const baseSettings = await getSettingsFromDB().catch(() => INITIAL_WEBSITE_SETTINGS);
  await saveSettingsToDB({ ...baseSettings, heroBanners });
}

export async function saveOfferPopupSettingsToDB(offerPopup: any): Promise<void> {
  const baseSettings = await getSettingsFromDB().catch(() => INITIAL_WEBSITE_SETTINGS);
  await saveSettingsToDB({ ...baseSettings, offerPopup });
}

export function subscribeToSettings(onSettingsChanged: (settings: WebsiteSettings) => void): Unsubscribe {
  try {
    const docRef = doc(db, 'websiteSettings', INITIAL_WEBSITE_SETTINGS.id);
    return onSnapshot(
      docRef,
      async (snap) => {
        if (snap.exists()) {
          let data = snap.data() as WebsiteSettings;
          if ('tagCollectionBanners' in (data as Record<string, unknown>)) {
            delete (data as Record<string, unknown>).tagCollectionBanners;
            updateDoc(docRef, { tagCollectionBanners: deleteField() }).catch(() => {});
          }
          data = await hydrateHeroVideosInSettings(data);
          const serverData = await fetchServerSettingsFallback();
          if (serverData) {
            const fsPgTs = Date.parse(String(data.paymentGatewaysUpdatedAt || '')) || 0;
            const srvPgTs = Date.parse(String(serverData.paymentGatewaysUpdatedAt || '')) || 0;
            if (
              srvPgTs > fsPgTs &&
              Array.isArray(serverData.paymentGateways) &&
              serverData.paymentGateways.length > 0
            ) {
              data = {
                ...data,
                paymentGateways: serverData.paymentGateways,
                paymentGatewaysUpdatedAt: serverData.paymentGatewaysUpdatedAt,
                bkashNumber: serverData.bkashNumber ?? data.bkashNumber,
                bkashType: serverData.bkashType ?? data.bkashType,
                nagadNumber: serverData.nagadNumber ?? data.nagadNumber,
                nagadType: serverData.nagadType ?? data.nagadType,
                rocketNumber: serverData.rocketNumber ?? data.rocketNumber,
                paymentInstructionsNotice:
                  serverData.paymentInstructionsNotice ?? data.paymentInstructionsNotice,
                enableCod: serverData.enableCod ?? data.enableCod,
                enableFullPayment: serverData.enableFullPayment ?? data.enableFullPayment,
                enableDeliveryOnlyPayment:
                  serverData.enableDeliveryOnlyPayment ?? data.enableDeliveryOnlyPayment,
              };
            }
          }
          onSettingsChanged(data);
        } else {
          const serverData = await fetchServerSettingsFallback();
          if (serverData) {
            onSettingsChanged({ ...INITIAL_WEBSITE_SETTINGS, ...serverData });
          }
        }
      },
      (error) => {
        console.error('[KenaX BD] Settings real-time listener error:', error);
      }
    );
  } catch (e) {
    console.warn('[KenaX BD] subscribeToSettings setup failed:', e);
    return () => {};
  }
}

// ----------------------------------------------------
// CATEGORIES OPERATIONS (Cloud Firestore Single Source of Truth)
// ----------------------------------------------------
export async function getCategoriesFromDB(): Promise<Category[]> {
  const firestoreDeletedIds = await getCachedDeletedCategoryIds();
  const deletedSet = new Set<string>(firestoreDeletedIds);

  const firestoreItems: Category[] = [];
  try {
    const snapshot = await getDocs(collection(db, 'categories'));
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as Category;
      const id = data?.id || docSnap.id;
      if (data && id && !deletedSet.has(id)) {
        firestoreItems.push({ ...data, id });
      }
    });
  } catch (err) {
    console.error('[KenaX BD] Firestore getCategoriesFromDB error:', err);
  }

  // Honest empty state: never auto-seed or return hardcoded INITIAL_CATEGORIES when Firestore is empty.
  return dedupeRecordsById(firestoreItems).sort((a, b) => ((a as any).order ?? (a as any).sortOrder ?? 999) - ((b as any).order ?? (b as any).sortOrder ?? 999));
}

export async function saveCategoryToDB(category: Category): Promise<void> {
  const cleaned = cleanFirestoreData(category);
  deletedCategoriesCache = null;
  try {
    await setDoc(doc(db, 'categories', category.id), { ...cleaned, updatedAtServer: serverTimestamp() }, { merge: true });
    await deleteDoc(doc(db, 'deletedCategories', category.id)).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `categories/${category.id}`);
  }
}

export async function deleteCategoryFromDB(categoryId: string): Promise<void> {
  deletedCategoriesCache = null;
  try {
    await deleteDoc(doc(db, 'categories', categoryId));
    await setDoc(doc(db, 'deletedCategories', categoryId), {
      id: categoryId,
      deletedAt: new Date().toISOString(),
      deletedAtServer: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `categories/${categoryId}`);
  }
}

export function subscribeToCategories(onCategoriesChanged: (categories: Category[]) => void): Unsubscribe {
  try {
    const colRef = collection(db, 'categories');
    return onSnapshot(
      colRef,
      async (snapshot) => {
        const firestoreDeletedIds = await getCachedDeletedCategoryIds();
        const deletedSet = new Set<string>(firestoreDeletedIds);

        const firestoreItems: Category[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Category;
          const id = data?.id || docSnap.id;
          if (data && id && !deletedSet.has(id)) {
            firestoreItems.push({ ...data, id });
          }
        });

        const deduped = dedupeRecordsById(firestoreItems).sort((a, b) => ((a as any).order ?? (a as any).sortOrder ?? 999) - ((b as any).order ?? (b as any).sortOrder ?? 999));
        onCategoriesChanged(deduped);
      },
      (error) => {
        console.error('[KenaX BD] Categories real-time listener error:', error);
      }
    );
  } catch (e) {
    console.warn('[KenaX BD] subscribeToCategories setup failed:', e);
    return () => {};
  }
}

// ----------------------------------------------------
// VARIANT LIBRARY TYPES (Cloud Firestore Single Source of Truth)
// ----------------------------------------------------
let variantDefaultsSeedPromise: Promise<void> | null = null;

export async function ensureDefaultVariantTypesSeeded(): Promise<void> {
  if (IS_PRODUCTION_ENV) return;
  if (variantDefaultsSeedPromise) return variantDefaultsSeedPromise;
  variantDefaultsSeedPromise = (async () => {
    try {
      const colRef = collection(db, 'variantTypes');
      const snap = await getDocs(colRef);
      if (!snap.empty) return;
      if (!auth.currentUser) return;
      const nowIso = new Date().toISOString();
      await Promise.allSettled(
        DEFAULT_VARIANT_TYPES.map((vt) =>
          setDoc(
            doc(db, 'variantTypes', vt.id),
            cleanFirestoreData({
              ...vt,
              createdAt: nowIso,
              updatedAt: nowIso,
              updatedAtServer: serverTimestamp(),
            }),
            { merge: true }
          )
        )
      );
    } catch (err) {
      console.warn('[KenaX BD] ensureDefaultVariantTypesSeeded warning:', err);
    }
  })();
  return variantDefaultsSeedPromise;
}

export async function getVariantTypesFromDB(): Promise<VariantLibraryType[]> {
  try {
    const snap = await getDocs(collection(db, 'variantTypes'));
    if (snap.empty) {
      await ensureDefaultVariantTypesSeeded().catch(() => {});
      return DEFAULT_VARIANT_TYPES;
    }
    const items: VariantLibraryType[] = [];
    snap.forEach((d) => {
      const data = d.data() as VariantLibraryType;
      if (data && (data.id || d.id)) {
        items.push({
          ...data,
          id: data.id || d.id,
          values: Array.isArray(data.values) ? data.values : [],
        });
      }
    });
    return items.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  } catch (err) {
    console.warn('[KenaX BD] getVariantTypesFromDB error:', err);
    return DEFAULT_VARIANT_TYPES;
  }
}

export async function saveVariantTypeToDB(variantType: VariantLibraryType): Promise<void> {
  const nowIso = new Date().toISOString();
  const cleaned = cleanFirestoreData({
    ...variantType,
    createdAt: variantType.createdAt || nowIso,
    updatedAt: nowIso,
  });
  try {
    await setDoc(
      doc(db, 'variantTypes', variantType.id),
      { ...cleaned, updatedAtServer: serverTimestamp() },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `variantTypes/${variantType.id}`);
  }
}

export async function deleteVariantTypeFromDB(typeId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'variantTypes', typeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `variantTypes/${typeId}`);
  }
}

export function subscribeToVariantTypes(
  onVariantTypesChanged: (types: VariantLibraryType[]) => void
): Unsubscribe {
  try {
    const colRef = collection(db, 'variantTypes');
    return onSnapshot(
      colRef,
      (snapshot) => {
        if (snapshot.empty) {
          onVariantTypesChanged(DEFAULT_VARIANT_TYPES);
          ensureDefaultVariantTypesSeeded().catch(() => {});
          return;
        }
        const items: VariantLibraryType[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as VariantLibraryType;
          const id = data?.id || docSnap.id;
          if (data && id) {
            items.push({
              ...data,
              id,
              values: Array.isArray(data.values) ? data.values : [],
            });
          }
        });
        const deduped = dedupeRecordsById(items).sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
        onVariantTypesChanged(deduped);
      },
      (error) => {
        console.warn('[KenaX BD] VariantTypes real-time listener notice:', error);
      }
    );
  } catch (e) {
    console.warn('[KenaX BD] subscribeToVariantTypes setup failed:', e);
    return () => {};
  }
}

// ----------------------------------------------------
// BRANDS MASTER LIBRARY (Cloud Firestore Single Source of Truth + Local Cache)
// ----------------------------------------------------
const BRANDS_CACHE_KEY = 'kenax_brands_library_v1';

function readCachedBrands(): BrandRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(BRANDS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCachedBrands(items: BrandRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(BRANDS_CACHE_KEY, JSON.stringify(items));
  } catch {}
}

export async function getBrandsFromDB(): Promise<BrandRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'brands'));
    const items: BrandRecord[] = [];
    snap.forEach((d) => {
      const data = d.data() as BrandRecord;
      const id = data?.id || d.id;
      if (data && id && data.name) {
        items.push({
          ...data,
          id,
          name: String(data.name).trim(),
          isActive: data.isActive !== false,
        });
      }
    });
    const deduped = dedupeRecordsById(items).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    writeCachedBrands(deduped);
    return deduped;
  } catch (err) {
    console.warn('[KenaX BD] getBrandsFromDB fallback to cache:', err);
    return readCachedBrands();
  }
}

export async function saveBrandToDB(brand: BrandRecord): Promise<void> {
  const nowIso = new Date().toISOString();
  const payload: BrandRecord = {
    id: brand.id,
    name: brand.name.trim(),
    isActive: brand.isActive !== false,
    ...(brand.logoUrl ? { logoUrl: brand.logoUrl } : {}),
    createdAt: brand.createdAt || nowIso,
    updatedAt: nowIso,
  };

  // Update local cache immediately for responsive UX
  const cached = readCachedBrands();
  const nextCache = [...cached.filter((b) => b.id !== payload.id), payload].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
  writeCachedBrands(nextCache);

  try {
    await setDoc(
      doc(db, 'brands', payload.id),
      cleanFirestoreData({
        ...payload,
        updatedAtServer: serverTimestamp(),
      }),
      { merge: true }
    );
  } catch (err) {
    console.warn('[KenaX BD] saveBrandToDB Firestore notice:', err);
    handleFirestoreError(err, OperationType.WRITE, `brands/${payload.id}`);
  }
}

export async function deleteBrandFromDB(brandId: string): Promise<void> {
  const cached = readCachedBrands().filter((b) => b.id !== brandId);
  writeCachedBrands(cached);

  try {
    await deleteDoc(doc(db, 'brands', brandId));
  } catch (err) {
    console.warn('[KenaX BD] deleteBrandFromDB Firestore notice:', err);
    handleFirestoreError(err, OperationType.DELETE, `brands/${brandId}`);
  }
}

export async function seedMissingBrandsToDB(brandsToSeed: BrandRecord[]): Promise<void> {
  if (!Array.isArray(brandsToSeed) || brandsToSeed.length === 0) return;
  if (!auth.currentUser) return;
  const nowIso = new Date().toISOString();
  await Promise.allSettled(
    brandsToSeed.map((b) =>
      setDoc(
        doc(db, 'brands', b.id),
        cleanFirestoreData({
          id: b.id,
          name: b.name.trim(),
          isActive: b.isActive !== false,
          ...(b.logoUrl ? { logoUrl: b.logoUrl } : {}),
          createdAt: b.createdAt || nowIso,
          updatedAt: nowIso,
          updatedAtServer: serverTimestamp(),
        }),
        { merge: true }
      )
    )
  );
}

export function subscribeToBrands(
  onBrandsChanged: (brands: BrandRecord[]) => void
): Unsubscribe {
  const cached = readCachedBrands();
  if (cached.length > 0) {
    onBrandsChanged(cached);
  }
  try {
    const colRef = collection(db, 'brands');
    return onSnapshot(
      colRef,
      (snapshot) => {
        const items: BrandRecord[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as BrandRecord;
          const id = data?.id || docSnap.id;
          if (data && id && data.name) {
            items.push({
              ...data,
              id,
              name: String(data.name).trim(),
              isActive: data.isActive !== false,
            });
          }
        });
        const deduped = dedupeRecordsById(items).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
        writeCachedBrands(deduped);
        onBrandsChanged(deduped);
      },
      (error) => {
        console.warn('[KenaX BD] Brands real-time listener notice:', error);
      }
    );
  } catch (e) {
    console.warn('[KenaX BD] subscribeToBrands setup failed:', e);
    return () => {};
  }
}

export function subscribeToCustomers(onCustomersChanged: (customers: CustomerRecord[]) => void): Unsubscribe {
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const colRef = collection(db, 'customers');
      return onSnapshot(
        colRef,
        async (snapshot) => {
          const deletedCustomerIds = new Set<string>();
          try {
            const cachedRemoteDeleted = await getCachedDeletedCustomerIds('deletedCustomers');
            cachedRemoteDeleted.forEach((id) => deletedCustomerIds.add(id));
          } catch {}

          const dbItems: CustomerRecord[] = [];
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as CustomerRecord;
            const id = data?.id || docSnap.id;
            if (deletedCustomerIds.has(docSnap.id) || (id && deletedCustomerIds.has(id))) {
              deleteDoc(doc(db, 'customers', docSnap.id)).catch(() => {});
            } else if (data && id) {
              dbItems.push({ ...data, id });
            }
          });

          try {
            const activeRaw = localStorage.getItem('kenax_current_customer');
            if (activeRaw) {
              const activeCust = JSON.parse(activeRaw);
              if (activeCust && deletedCustomerIds.has(activeCust.id)) {
                localStorage.removeItem('kenax_current_customer');
              }
            }
          } catch {}

          onCustomersChanged(mergeCustomersLists([], dbItems).filter((c) => c && c.id && !deletedCustomerIds.has(c.id)));
        },
        (error) => {
          console.error('[KenaX BD] Customers real-time listener error:', error);
        }
      );
    } catch (e) {
      console.warn('[KenaX BD] subscribeToCustomers setup failed:', e);
      return () => {};
    }
  }, { minStaffLevel: 'moderator' });
}

// ----------------------------------------------------
// EMAIL LOGS & GMAIL ALERTS FIRESTORE STORAGE
// ----------------------------------------------------

/**
 * Flushes any pending email logs queued during offline or connection disruptions
 */
export async function syncPendingEmailLogs(): Promise<void> {
  try {
    const pendingRaw = localStorage.getItem('kenax_pending_email_logs');
    if (!pendingRaw) return;
    const pendingLogs: EmailLog[] = JSON.parse(pendingRaw);
    if (!Array.isArray(pendingLogs) || pendingLogs.length === 0) return;

    const remaining: EmailLog[] = [];
    for (const log of pendingLogs) {
      try {
        const cleaned = cleanFirestoreData(log);
        await setDoc(doc(db, 'emailLogs', log.id), cleaned, { merge: true });
      } catch (err) {
        console.warn(`[KenaX BD] Failed to flush pending email log #${log.id} to Firestore:`, err);
        remaining.push(log);
      }
    }
    if (remaining.length > 0) {
      safeSetLocalStorage('kenax_pending_email_logs', JSON.stringify(remaining));
    } else {
      localStorage.removeItem('kenax_pending_email_logs');
    }
  } catch (err) {
    console.warn('[KenaX BD] syncPendingEmailLogs error:', err);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    syncPendingEmailLogs().catch(() => {});
  });
}

export async function getEmailLogsFromDB(maxLimit: number = 150): Promise<EmailLog[]> {
  const hasAccess = await hasFirebaseStaffAccess('moderator');
  if (!hasAccess) return [];
  await syncPendingEmailLogs().catch(() => {});

  try {
    const colRef = collection(db, 'emailLogs');
    let snap = await getDocs(query(colRef, orderBy('timestamp', 'desc'), limit(maxLimit)));
    if (snap.empty) {
      snap = await getDocs(query(colRef, limit(maxLimit)));
    }
    const list: EmailLog[] = [];
    snap.forEach((d) => {
      const data = d.data() as EmailLog;
      if (data && (data.id || d.id)) list.push({ ...data, id: data.id || d.id });
    });
    list.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
    return list;
  } catch (err) {
    console.warn('[KenaX BD] getEmailLogsFromDB error:', err);
    return [];
  }
}

export async function saveEmailLogToDB(log: EmailLog): Promise<void> {
  try {
    const cleaned = cleanFirestoreData(log);
    const docRef = doc(db, 'emailLogs', log.id);
    await setDoc(docRef, { ...cleaned, timestampServer: serverTimestamp() }, { merge: true });
    syncPendingEmailLogs().catch(() => {});
  } catch (err) {
    console.warn('[KenaX BD] saveEmailLogToDB error:', err);
  }
}

export function subscribeToEmailLogs(callback: (logs: EmailLog[]) => void, maxLimit: number = 150): Unsubscribe {
  if (isQuotaExceededFlag) return () => {};
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const colRef = collection(db, 'emailLogs');
      const boundedQuery = query(colRef, orderBy('timestamp', 'desc'), limit(maxLimit));
      return onSnapshot(
        boundedQuery,
        (snap) => {
          const list: EmailLog[] = [];
          snap.forEach((d) => {
            const data = d.data() as EmailLog;
            if (data && (data.id || d.id)) list.push({ ...data, id: data.id || d.id });
          });
          list.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
          callback(list);
        },
        (err) => {
          if (isQuotaExceededError(err)) markQuotaExceeded(err);
          console.warn('[KenaX BD] subscribeToEmailLogs error:', err);
        }
      );
    } catch (e) {
      console.warn('[KenaX BD] subscribeToEmailLogs setup failed:', e);
      return () => {};
    }
  }, { minStaffLevel: 'moderator' });
}

export async function getEmailTemplatesFromDB(): Promise<Record<string, EmailTemplate> | null> {
  try {
    const docRef = doc(db, 'websiteSettings', 'emailTemplates');
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return snap.data() as Record<string, EmailTemplate>;
    }
    return null;
  } catch (err) {
    console.warn('[KenaX BD] getEmailTemplatesFromDB failed:', err);
    return null;
  }
}

export async function saveEmailTemplatesToDB(templates: Record<string, EmailTemplate>): Promise<void> {
  try {
    const docRef = doc(db, 'websiteSettings', 'emailTemplates');
    await setDoc(docRef, { ...cleanFirestoreData(templates), updatedAtServer: serverTimestamp() }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'websiteSettings/emailTemplates');
  }
}

export async function getGmailAlertSettingsFromDB(): Promise<GmailAlertSettings | null> {
  try {
    const docRef = doc(db, 'websiteSettings', 'gmailAlerts');
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return snap.data() as GmailAlertSettings;
    }
    return null;
  } catch (err) {
    console.warn('[KenaX BD] getGmailAlertSettingsFromDB failed:', err);
    return null;
  }
}

export async function saveGmailAlertSettingsToDB(settings: GmailAlertSettings): Promise<void> {
  try {
    const docRef = doc(db, 'websiteSettings', 'gmailAlerts');
    const safeSettings = {
      ...settings,
      smtpPass: '',
      webhookUrl: '',
    };
    await setDoc(docRef, { ...cleanFirestoreData(safeSettings), updatedAtServer: serverTimestamp() }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'websiteSettings/gmailAlerts');
  }
}

export async function deleteEmailLogFromDB(logId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'emailLogs', logId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `emailLogs/${logId}`);
  }
}

export async function deleteEmailLogsBatchFromDB(logIds: string[]): Promise<number> {
  if (!logIds || logIds.length === 0) return 0;
  let deleted = 0;
  const chunkSize = 400;
  for (let i = 0; i < logIds.length; i += chunkSize) {
    const chunk = logIds.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const id of chunk) {
      batch.delete(doc(db, 'emailLogs', id));
    }
    await batch.commit();
    deleted += chunk.length;
  }
  return deleted;
}

export async function getGmailPermissionsFromDB(): Promise<Record<string, any> | null> {
  try {
    const docRef = doc(db, 'websiteSettings', 'gmailPermissions');
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return snap.data() as Record<string, any>;
    }
    return null;
  } catch (err) {
    console.warn('[KenaX BD] getGmailPermissionsFromDB failed:', err);
    return null;
  }
}

export async function saveGmailPermissionsToDB(config: Record<string, any>): Promise<void> {
  try {
    const docRef = doc(db, 'websiteSettings', 'gmailPermissions');
    await setDoc(docRef, { ...cleanFirestoreData(config), updatedAtServer: serverTimestamp() }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'websiteSettings/gmailPermissions');
  }
}

// ----------------------------------------------------
// EXPENSES & DELIVERY COST ENTRIES
// ----------------------------------------------------
export const INITIAL_EXPENSES: ExpenseRecord[] = [];

export async function getExpensesFromDB(): Promise<ExpenseRecord[]> {
  const hasAccess = await hasFirebaseStaffAccess('manager');
  if (!hasAccess) return [];
  try {
    const colRef = collection(db, 'expenses');
    const snapshot = await getDocs(colRef);
    const items: ExpenseRecord[] = [];
    snapshot.forEach((docSnap) => items.push({ ...(docSnap.data() as ExpenseRecord), id: docSnap.data()?.id || docSnap.id }));
    items.sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
    return items;
  } catch (err) {
    console.error('[KenaX BD] getExpensesFromDB error:', err);
    return [];
  }
}

export async function saveExpenseToDB(expense: ExpenseRecord): Promise<ExpenseRecord> {
  const expenseId = expense.id || `EXP-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
  const nowIso = new Date().toISOString();
  const cleaned: ExpenseRecord = cleanFirestoreData({
    ...expense,
    id: expenseId,
    createdAt: expense.createdAt || nowIso,
    updatedAt: nowIso,
  });

  try {
    await setDoc(doc(db, 'expenses', cleaned.id), { ...cleaned, updatedAtServer: serverTimestamp() }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `expenses/${cleaned.id}`);
  }

  return cleaned;
}

export async function deleteExpenseFromDB(expenseId: string): Promise<boolean> {
  try {
    await deleteDoc(doc(db, 'expenses', expenseId));
    return true;
  } catch (err) {
    console.error('[KenaX BD] deleteExpenseFromDB error:', err);
    return false;
  }
}

export function subscribeToExpenses(onExpensesChanged: (expenses: ExpenseRecord[]) => void): Unsubscribe {
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const colRef = collection(db, 'expenses');
      return onSnapshot(
        colRef,
        (snapshot) => {
          const items: ExpenseRecord[] = [];
          snapshot.forEach((docSnap) => items.push({ ...(docSnap.data() as ExpenseRecord), id: docSnap.data()?.id || docSnap.id }));
          items.sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
          onExpensesChanged(items);
        },
        (error) => {
          console.error('[KenaX BD] subscribeToExpenses error:', error);
        }
      );
    } catch (e) {
      console.warn('[KenaX BD] subscribeToExpenses setup failed:', e);
      return () => {};
    }
  }, { minStaffLevel: 'manager' });
}

// ----------------------------------------------------
// OTHERS PROFIT / EXTRA INCOME OPERATIONS
// ----------------------------------------------------
export async function getOtherProfitsFromDB(): Promise<OtherProfitRecord[]> {
  const hasAccess = await hasFirebaseStaffAccess('manager');
  if (!hasAccess) return [];
  try {
    const colRef = collection(db, 'other_profits');
    const snapshot = await getDocs(colRef);
    const items: OtherProfitRecord[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as OtherProfitRecord;
      if (isDemoOtherProfit(data)) {
        deleteDoc(doc(db, 'other_profits', docSnap.id)).catch(() => {});
      } else {
        items.push({ ...data, id: data.id || docSnap.id });
      }
    });
    items.sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
    return items;
  } catch (err) {
    console.error('[KenaX BD] getOtherProfitsFromDB error:', err);
    return [];
  }
}

export async function saveOtherProfitToDB(record: OtherProfitRecord): Promise<OtherProfitRecord> {
  const profitId = record.id || `PRF-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
  const nowIso = new Date().toISOString();
  const cleaned: OtherProfitRecord = cleanFirestoreData({
    ...record,
    id: profitId,
    createdAt: record.createdAt || nowIso,
    updatedAt: nowIso,
  });

  try {
    await setDoc(doc(db, 'other_profits', cleaned.id), { ...cleaned, updatedAtServer: serverTimestamp() }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `other_profits/${cleaned.id}`);
  }

  return cleaned;
}

export async function deleteOtherProfitFromDB(profitId: string): Promise<boolean> {
  try {
    await deleteDoc(doc(db, 'other_profits', profitId));
    return true;
  } catch (err) {
    console.error('[KenaX BD] deleteOtherProfitFromDB error:', err);
    return false;
  }
}

export function subscribeToOtherProfits(onProfitsChanged: (profits: OtherProfitRecord[]) => void): Unsubscribe {
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const colRef = collection(db, 'other_profits');
      return onSnapshot(
        colRef,
        (snapshot) => {
          const items: OtherProfitRecord[] = [];
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as OtherProfitRecord;
            if (isDemoOtherProfit(data)) {
              deleteDoc(doc(db, 'other_profits', docSnap.id)).catch(() => {});
            } else {
              items.push({ ...data, id: data.id || docSnap.id });
            }
          });
          items.sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
          onProfitsChanged(items);
        },
        (error) => {
          console.error('[KenaX BD] subscribeToOtherProfits error:', error);
        }
      );
    } catch (e) {
      console.warn('[KenaX BD] subscribeToOtherProfits setup failed:', e);
      return () => {};
    }
  }, { minStaffLevel: 'manager' });
}

// ==========================================
// SMS Settings & SMS Logs Firestore Helpers (Cloud Firestore Single Source of Truth)
// ==========================================

export async function getSMSSettingsFromDB(): Promise<SMSSettings | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'sms'));
    if (snap.exists()) {
      return snap.data() as SMSSettings;
    }
  } catch (err) {
    console.warn('[KenaX BD] getSMSSettingsFromDB error:', err);
  }
  return null;
}

export async function saveSMSSettingsToDB(settings: SMSSettings): Promise<boolean> {
  try {
    const safeSettings = {
      ...settings,
      apiKey: '',
      apiSecret: '',
    };
    await setDoc(
      doc(db, 'settings', 'sms'),
      { ...cleanFirestoreData(safeSettings), updatedAtServer: serverTimestamp() },
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('[KenaX BD] saveSMSSettingsToDB error:', err);
    return false;
  }
}

export async function getSMSLogsFromDB(maxLimit: number = 100): Promise<SMSLog[]> {
  const hasAccess = await hasFirebaseStaffAccess('moderator');
  if (!hasAccess) return [];
  try {
    const colRef = collection(db, 'sms_logs');
    let snap = await getDocs(query(colRef, orderBy('timestamp', 'desc'), limit(maxLimit)));
    if (snap.empty) {
      snap = await getDocs(query(colRef, limit(maxLimit)));
    }
    const logs: SMSLog[] = [];
    snap.forEach((d) => logs.push({ ...(d.data() as SMSLog), id: d.data()?.id || d.id }));
    logs.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
    return logs;
  } catch (err) {
    console.warn('[KenaX BD] getSMSLogsFromDB error:', err);
    return [];
  }
}

export async function saveSMSLogToDB(log: SMSLog): Promise<boolean> {
  try {
    await setDoc(doc(db, 'sms_logs', log.id), { ...cleanFirestoreData(log), timestampServer: serverTimestamp() });
    return true;
  } catch (err) {
    console.warn('[KenaX BD] saveSMSLogToDB error:', err);
    return false;
  }
}

export function subscribeToSMSLogs(onLogsChanged: (logs: SMSLog[]) => void, maxLimit: number = 100): Unsubscribe {
  if (isQuotaExceededFlag) return () => {};
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const colRef = collection(db, 'sms_logs');
      const boundedQuery = query(colRef, orderBy('timestamp', 'desc'), limit(maxLimit));
      return onSnapshot(
        boundedQuery,
        (snapshot) => {
          const items: SMSLog[] = [];
          snapshot.forEach((docSnap) => {
            items.push({ ...(docSnap.data() as SMSLog), id: docSnap.data()?.id || docSnap.id });
          });
          items.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
          onLogsChanged(items);
        },
        (error) => {
          if (isQuotaExceededError(error)) markQuotaExceeded(error);
          console.warn('[KenaX BD] subscribeToSMSLogs error:', error);
        }
      );
    } catch {
      return () => {};
    }
  }, { minStaffLevel: 'moderator' });
}

// ----------------------------------------------------
// PRODUCT REVIEWS & MODERATION (Cloud Firestore Single Source of Truth)
// ----------------------------------------------------
async function getDeletedReviewIdsFromFirestore(): Promise<Set<string>> {
  const deleted = new Set<string>();
  try {
    const delSnap = await getDocs(collection(db, 'deletedReviews'));
    delSnap.forEach((d) => deleted.add(d.id));
  } catch {}
  return deleted;
}

function normalizeReviewPhotos(reviews: Review[]): Review[] {
  reviews.forEach((r) => {
    if (Array.isArray(r.photos)) {
      r.photos = r.photos.map((p) => {
        if (typeof p === 'string' && p.trim()) {
          const trimmed = p.trim().replace(/^["']|["']$/g, '');
          const matchFileD = trimmed.match(/\/file(?:\/u\/\d+)?\/d\/([a-zA-Z0-9_-]+)/i);
          if (matchFileD && matchFileD[1]) return `https://lh3.googleusercontent.com/d/${matchFileD[1]}`;
          const matchOpenId = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/i);
          if (matchOpenId && matchOpenId[1]) return `https://lh3.googleusercontent.com/d/${matchOpenId[1]}`;
          const matchUc = trimmed.match(/\/uc\?.*id=([a-zA-Z0-9_-]+)/i);
          if (matchUc && matchUc[1]) return `https://lh3.googleusercontent.com/d/${matchUc[1]}`;
          return trimmed;
        }
        return p;
      });
    }
  });
  return reviews;
}

export async function getReviewsFromDB(): Promise<Review[]> {
  const items: Review[] = [];
  const deletedIds = await getDeletedReviewIdsFromFirestore();

  try {
    const snap = await getDocs(collection(db, 'reviews'));
    const seenDocIds = new Set<string>();
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Review;
      const id = data?.id || docSnap.id;
      if (data && id && !deletedIds.has(id) && !seenDocIds.has(id)) {
        seenDocIds.add(id);
        items.push({ ...data, id });
      }
    });
  } catch (err) {
    console.warn('[KenaX BD] Firestore getReviewsFromDB error:', err);
  }

  normalizeReviewPhotos(items);
  items.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  return items;
}

export function subscribeToReviews(
  onReviewsChanged: (reviews: Review[]) => void,
  onError?: (err: any) => void
): Unsubscribe {
  try {
    const colRef = collection(db, 'reviews');
    return onSnapshot(
      colRef,
      async (snapshot) => {
        const deletedIds = await getDeletedReviewIdsFromFirestore();
        const items: Review[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Review;
          const id = data?.id || docSnap.id;
          if (data && id && !deletedIds.has(id)) {
            items.push({ ...data, id });
          }
        });

        const deduped = dedupeRecordsById(items);
        normalizeReviewPhotos(deduped);
        deduped.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        onReviewsChanged(deduped);
      },
      (error) => {
        console.warn('[KenaX BD] subscribeToReviews listener notice:', error);
        if (onError) onError(error);
      }
    );
  } catch (e) {
    console.warn('[KenaX BD] subscribeToReviews setup error:', e);
    return () => {};
  }
}

async function compressImageToSafeSize(dataUri: string): Promise<string> {
  if (!dataUri || !dataUri.startsWith('data:image')) return dataUri;
  if (typeof window === 'undefined' || typeof document === 'undefined') return dataUri;
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const maxDim = 800;
          let width = img.width || 800;
          let height = img.height || 600;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            const compressed = canvas.toDataURL('image/jpeg', 0.7);
            resolve(compressed);
          } else {
            resolve(dataUri);
          }
        } catch {
          resolve(dataUri);
        }
      };
      img.onerror = () => resolve(dataUri);
      img.src = dataUri;
    } catch {
      resolve(dataUri);
    }
  });
}

export async function saveReviewToDB(review: Review): Promise<void> {
  const safeReview = { ...review };
  if (Array.isArray(safeReview.photos)) {
    const processedPhotos: string[] = [];
    for (const p of safeReview.photos) {
      if (typeof p === 'string' && p.trim()) {
        const trimmed = p.trim().replace(/^["']|["']$/g, '');
        if (trimmed.startsWith('data:image')) {
          const comp = await compressImageToSafeSize(trimmed);
          processedPhotos.push(comp);
        } else {
          const matchFileD = trimmed.match(/\/file(?:\/u\/\d+)?\/d\/([a-zA-Z0-9_-]+)/i);
          const matchOpenId = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/i);
          const matchUc = trimmed.match(/\/uc\?.*id=([a-zA-Z0-9_-]+)/i);
          if (matchFileD && matchFileD[1]) {
            processedPhotos.push(`https://lh3.googleusercontent.com/d/${matchFileD[1]}`);
          } else if (matchOpenId && matchOpenId[1]) {
            processedPhotos.push(`https://lh3.googleusercontent.com/d/${matchOpenId[1]}`);
          } else if (matchUc && matchUc[1]) {
            processedPhotos.push(`https://lh3.googleusercontent.com/d/${matchUc[1]}`);
          } else {
            processedPhotos.push(trimmed);
          }
        }
      }
    }
    safeReview.photos = processedPhotos;
  }

  const cleaned = cleanFirestoreData(safeReview);
  try {
    await setDoc(doc(db, 'reviews', review.id), { ...cleaned, updatedAtServer: serverTimestamp() }, { merge: true });
    await deleteDoc(doc(db, 'deletedReviews', review.id)).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `reviews/${review.id}`);
  }
}

export async function updateReviewInDB(review: Review): Promise<void> {
  await saveReviewToDB(review);
}

export async function deleteReviewFromDB(reviewId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'reviews', reviewId));
    await setDoc(
      doc(db, 'deletedReviews', reviewId),
      { id: reviewId, deletedAt: new Date().toISOString(), deletedAtServer: serverTimestamp() },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `reviews/${reviewId}`);
  }
}

// ==========================================
// DROPSHIPPING SUPPLIERS (Cloud Firestore Single Source of Truth)
// ==========================================
async function getDeletedSupplierIdsFromFirestore(): Promise<Set<string>> {
  const deleted = new Set<string>();
  try {
    const delSnap = await getDocs(collection(db, 'deletedSuppliers'));
    delSnap.forEach((d) => deleted.add(d.id));
  } catch {}
  return deleted;
}

export async function getSuppliersFromDB(): Promise<Supplier[]> {
  const hasManagerClaims = await hasFirebaseStaffAccess('manager');
  if (!hasManagerClaims) {
    return [];
  }
  try {
    const [snap, deletedIds] = await Promise.all([
      getDocs(collection(db, 'suppliers')),
      getDeletedSupplierIdsFromFirestore(),
    ]);
    return snap.docs
      .map((d) => ({ ...d.data(), id: d.id } as Supplier))
      .filter((s) => !deletedIds.has(s.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'suppliers');
  }
}

export async function saveSupplierToDB(supplier: Supplier): Promise<void> {
  const cleaned = cleanFirestoreData(supplier);
  try {
    await setDoc(doc(db, 'suppliers', supplier.id), { ...cleaned, updatedAtServer: serverTimestamp() }, { merge: true });
    await deleteDoc(doc(db, 'deletedSuppliers', supplier.id)).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `suppliers/${supplier.id}`);
  }
}

export async function updateSupplierInDB(supplier: Supplier): Promise<void> {
  await saveSupplierToDB(supplier);
}

export async function deleteSupplierFromDB(supplierId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'suppliers', supplierId));
    await setDoc(doc(db, 'deletedSuppliers', supplierId), {
      deletedAt: new Date().toISOString(),
      deletedAtServer: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `suppliers/${supplierId}`);
  }
}

export function subscribeToSuppliers(callback: (suppliers: Supplier[]) => void): Unsubscribe {
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const q = collection(db, 'suppliers');
      return onSnapshot(
        q,
        async (snap) => {
          const deletedIds = await getDeletedSupplierIdsFromFirestore();
          const fetched = snap.docs
            .map((d) => ({ ...d.data(), id: d.id } as Supplier))
            .filter((s) => !deletedIds.has(s.id));
          callback(fetched);
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'suppliers');
        }
      );
    } catch (e) {
      console.warn('[KenaX BD] subscribeToSuppliers setup error:', e);
      return () => {};
    }
  }, { minStaffLevel: 'manager' });
}

// ==========================================
// SOURCING LOCATIONS & WHOLESALERS (Cloud Firestore Single Source of Truth)
// ==========================================
async function getDeletedSourcingLocationIdsFromFirestore(): Promise<Set<string>> {
  const deleted = new Set<string>();
  try {
    const delSnap = await getDocs(collection(db, 'deletedSourcingLocations'));
    delSnap.forEach((d) => deleted.add(d.id));
  } catch {}
  return deleted;
}

export async function getSourcingLocationsFromDB(): Promise<SourcingLocation[]> {
  const hasManagerClaims = await hasFirebaseStaffAccess('manager');
  if (!hasManagerClaims) {
    return [];
  }
  try {
    const [snap, deletedIds] = await Promise.all([
      getDocs(collection(db, 'sourcingLocations')),
      getDeletedSourcingLocationIdsFromFirestore(),
    ]);
    return snap.docs
      .map((d) => ({ ...d.data(), id: d.id } as SourcingLocation))
      .filter((s) => !deletedIds.has(s.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'sourcingLocations');
  }
}

export async function saveSourcingLocationToDB(location: SourcingLocation): Promise<void> {
  const cleaned = cleanFirestoreData(location);
  try {
    await setDoc(doc(db, 'sourcingLocations', location.id), { ...cleaned, updatedAtServer: serverTimestamp() }, { merge: true });
    await deleteDoc(doc(db, 'deletedSourcingLocations', location.id)).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `sourcingLocations/${location.id}`);
  }
}

export async function updateSourcingLocationInDB(location: SourcingLocation): Promise<void> {
  await saveSourcingLocationToDB(location);
}

export async function deleteSourcingLocationFromDB(locationId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'sourcingLocations', locationId));
    await setDoc(doc(db, 'deletedSourcingLocations', locationId), {
      deletedAt: new Date().toISOString(),
      deletedAtServer: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `sourcingLocations/${locationId}`);
  }
}

export function subscribeToSourcingLocations(callback: (locations: SourcingLocation[]) => void): Unsubscribe {
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const q = collection(db, 'sourcingLocations');
      return onSnapshot(
        q,
        async (snap) => {
          const deletedIds = await getDeletedSourcingLocationIdsFromFirestore();
          const fetched = snap.docs
            .map((d) => ({ ...d.data(), id: d.id } as SourcingLocation))
            .filter((s) => !deletedIds.has(s.id));
          callback(fetched);
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'sourcingLocations');
        }
      );
    } catch (e) {
      console.warn('[KenaX BD] subscribeToSourcingLocations setup error:', e);
      return () => {};
    }
  }, { minStaffLevel: 'manager' });
}

// ----------------------------------------------------
// Newsletter Subscribers (Cloud Firestore Single Source of Truth)
// ----------------------------------------------------
export async function saveNewsletterSubscriber(
  email: string,
  source: string = 'footer'
): Promise<{ success: boolean; message: string; subscriber?: NewsletterSubscriber }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { success: false, message: 'একটি সঠিক ইমেইল এড্রেস প্রদান করুন।' };
  }

  const subId = `sub_${cleanEmail.replace(/[^a-z0-9]/g, '_')}`;
  const now = new Date().toISOString();

  const subscriber: NewsletterSubscriber = {
    id: subId,
    email: cleanEmail,
    subscribedAt: now,
    source,
    status: 'active',
  };

  try {
    await setDoc(doc(db, 'newsletter_subscribers', subId), {
      ...subscriber,
      subscribedAtServer: serverTimestamp(),
    });
    return { success: true, message: 'ধন্যবাদ! আপনি সফলভাবে সাবস্ক্রাইব করেছেন।', subscriber };
  } catch (err) {
    console.warn('[KenaX BD] Firestore saveNewsletterSubscriber error:', err);
    return { success: false, message: 'সাবস্ক্রাইব করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।' };
  }
}

export async function deleteNewsletterSubscriber(subscriberId: string): Promise<boolean> {
  try {
    await deleteDoc(doc(db, 'newsletter_subscribers', subscriberId));
    return true;
  } catch (err) {
    console.warn('[KenaX BD] deleteNewsletterSubscriber error:', err);
    return false;
  }
}

export async function getNewsletterSubscribersFromDB(): Promise<NewsletterSubscriber[]> {
  const fbUser = await waitForFirebaseAuthUser();
  if (!fbUser) return [];
  try {
    const colRef = collection(db, 'newsletter_subscribers');
    const snap = await getDocs(colRef);
    const items = snap.docs.map((d) => ({ ...d.data(), id: d.id } as NewsletterSubscriber));
    items.sort((a, b) => new Date(b.subscribedAt || 0).getTime() - new Date(a.subscribedAt || 0).getTime());
    return items;
  } catch (err) {
    console.warn('[KenaX BD] getNewsletterSubscribersFromDB error:', err);
    return [];
  }
}

export function subscribeToNewsletterSubscribers(callback: (subs: NewsletterSubscriber[]) => void): Unsubscribe {
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const colRef = collection(db, 'newsletter_subscribers');
      return onSnapshot(
        colRef,
        (snap) => {
          const items = snap.docs.map((d) => ({ ...d.data(), id: d.id } as NewsletterSubscriber));
          items.sort((a, b) => new Date(b.subscribedAt || 0).getTime() - new Date(a.subscribedAt || 0).getTime());
          callback(items);
        },
        (err) => {
          console.warn('[KenaX BD] subscribeToNewsletterSubscribers snapshot error:', err);
        }
      );
    } catch (err) {
      console.warn('[KenaX BD] subscribeToNewsletterSubscribers setup error:', err);
      return () => {};
    }
  });
}

// ----------------------------------------------------
// Per-Staff UI Preferences (Orders Table Column Layout)
// ----------------------------------------------------
export interface StoredOrdersTableLayout {
  order: string[];
  hidden: string[];
  layoutVersion?: number;
  updatedAt?: string;
}

export async function getStaffOrdersTableLayoutFromDB(
  staffId: string
): Promise<StoredOrdersTableLayout | null> {
  if (!staffId || !auth?.currentUser) return null;
  try {
    const snap = await getDoc(doc(db, 'staffPreferences', staffId));
    if (!snap.exists()) return null;
    const data = snap.data();
    const layout = data?.ordersTableLayout;
    if (layout && Array.isArray(layout.order)) {
      return {
        order: layout.order,
        hidden: Array.isArray(layout.hidden) ? layout.hidden : [],
        layoutVersion: typeof layout.layoutVersion === 'number' ? layout.layoutVersion : undefined,
        updatedAt: typeof layout.updatedAt === 'string' ? layout.updatedAt : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveStaffOrdersTableLayoutToDB(
  staffId: string,
  layout: StoredOrdersTableLayout
): Promise<void> {
  if (!staffId || !auth?.currentUser) return;
  try {
    await setDoc(
      doc(db, 'staffPreferences', staffId),
      {
        staffId,
        ordersTableLayout: {
          order: layout.order,
          hidden: layout.hidden,
          ...(typeof layout.layoutVersion === 'number' ? { layoutVersion: layout.layoutVersion } : {}),
          updatedAt: layout.updatedAt || new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Gracefully keep localStorage copy if offline or non-Firebase-Auth local dev
  }
}

export interface StoredStaffOrderSeenState {
  markAllBefore: string | null;
  seenOrderIds: string[];
  updatedAt?: string;
}

export async function getStaffOrderSeenStateFromDB(
  staffId: string
): Promise<StoredStaffOrderSeenState | null> {
  if (!staffId || !auth?.currentUser) return null;
  try {
    const snap = await getDoc(doc(db, 'staffPreferences', staffId));
    if (!snap.exists()) return null;
    const raw = snap.data()?.ordersSeenState;
    if (!raw || typeof raw !== 'object') return null;
    return {
      markAllBefore: typeof raw.markAllBefore === 'string' ? raw.markAllBefore : null,
      seenOrderIds: Array.isArray(raw.seenOrderIds)
        ? raw.seenOrderIds.filter((id: unknown): id is string => typeof id === 'string').slice(-600)
        : [],
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    };
  } catch {
    return null;
  }
}

export async function saveStaffOrderSeenStateToDB(
  staffId: string,
  state: StoredStaffOrderSeenState
): Promise<void> {
  if (!staffId || !auth?.currentUser) return;
  try {
    await setDoc(
      doc(db, 'staffPreferences', staffId),
      {
        staffId,
        ordersSeenState: {
          markAllBefore: state.markAllBefore || null,
          seenOrderIds: (state.seenOrderIds || []).slice(-600),
          updatedAt: state.updatedAt || new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Fallback to server API & localStorage gracefully
  }
}

export function subscribeToStaffOrderSeenState(
  staffId: string,
  callback: (state: StoredStaffOrderSeenState) => void
): Unsubscribe {
  if (!staffId) return () => {};
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      return onSnapshot(
        doc(db, 'staffPreferences', staffId),
        (snap) => {
          if (!snap.exists()) return;
          const raw = snap.data()?.ordersSeenState;
          if (!raw || typeof raw !== 'object') return;
          callback({
            markAllBefore: typeof raw.markAllBefore === 'string' ? raw.markAllBefore : null,
            seenOrderIds: Array.isArray(raw.seenOrderIds)
              ? raw.seenOrderIds.filter((id: unknown): id is string => typeof id === 'string').slice(-600)
              : [],
            updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
          });
        },
        () => {}
      );
    } catch {
      return () => {};
    }
  });
}

export async function getStaffChatSoundPrefFromDB(staffId: string): Promise<boolean | null> {
  if (!staffId || !auth?.currentUser) return null;
  try {
    const snap = await getDoc(doc(db, 'staffPreferences', staffId));
    if (!snap.exists()) return null;
    const raw = snap.data()?.chatSoundEnabled;
    return typeof raw === 'boolean' ? raw : null;
  } catch {
    return null;
  }
}

export async function saveStaffChatSoundPrefToDB(
  staffId: string,
  enabled: boolean
): Promise<void> {
  if (!staffId || !auth?.currentUser) return;
  try {
    await setDoc(
      doc(db, 'staffPreferences', staffId),
      {
        staffId,
        chatSoundEnabled: Boolean(enabled),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Gracefully keep localStorage copy if offline or non-Firebase-Auth local dev
  }
}

// ----------------------------------------------------
// Customer Internal Staff Notes (Staff-Only Collection)
// ----------------------------------------------------
export function subscribeToCustomerStaffNotes(
  callback: (notes: CustomerStaffNote[]) => void
): () => void {
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const colRef = collection(db, 'customerStaffNotes');
      return onSnapshot(
        colRef,
        (snapshot) => {
          const list: CustomerStaffNote[] = snapshot.docs
            .map((d) => ({ id: d.id, ...(d.data() as any) } as CustomerStaffNote))
            .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
          callback(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, 'customerStaffNotes');
        }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'customerStaffNotes');
      return () => {};
    }
  }, { minStaffLevel: 'moderator' });
}

export async function addCustomerStaffNoteToDB(
  note: CustomerStaffNote
): Promise<CustomerStaffNote> {
  const safeId = String(note.id || `cnote_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
    .replace(/[^a-zA-Z0-9_\-]/g, '')
    .slice(0, 160);
  const nowIso = note.createdAt || new Date().toISOString();
  const payload: CustomerStaffNote = {
    id: safeId,
    identityKey: String(note.identityKey || '').trim().slice(0, 200),
    normalizedPhone: note.normalizedPhone ? String(note.normalizedPhone).trim().slice(0, 30) : undefined,
    customerEmail: note.customerEmail ? String(note.customerEmail).trim().toLowerCase().slice(0, 200) : undefined,
    text: String(note.text || '').trim().slice(0, 2000),
    authorId: String(note.authorId || 'staff').trim().slice(0, 160),
    authorName: String(note.authorName || 'Staff').trim().slice(0, 160),
    authorRole: note.authorRole ? String(note.authorRole).trim().slice(0, 40) : undefined,
    createdAt: nowIso.slice(0, 64),
    updatedAt: nowIso.slice(0, 64),
  };

  const cleaned = cleanFirestoreData(payload);
  try {
    await setDoc(doc(db, 'customerStaffNotes', safeId), {
      ...cleaned,
      createdAtServer: serverTimestamp(),
      updatedAtServer: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `customerStaffNotes/${safeId}`);
  }
  return payload;
}

export async function updateCustomerStaffNoteInDB(
  noteId: string,
  text: string
): Promise<void> {
  const safeId = String(noteId || '').trim();
  const safeText = String(text || '').trim().slice(0, 2000);
  if (!safeId || !safeText) return;
  try {
    await updateDoc(doc(db, 'customerStaffNotes', safeId), {
      text: safeText,
      updatedAt: new Date().toISOString().slice(0, 64),
      updatedAtServer: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `customerStaffNotes/${safeId}`);
  }
}

export async function deleteCustomerStaffNoteFromDB(noteId: string): Promise<void> {
  const safeId = String(noteId || '').trim();
  if (!safeId) return;
  try {
    await deleteDoc(doc(db, 'customerStaffNotes', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `customerStaffNotes/${safeId}`);
  }
}

// ============================================================================
// IP MANAGEMENT — SINGLE STORE BLOCK LIST & RULES (Super Admin Only + Zero-PII Checkout Index)
// ============================================================================

export function subscribeToBlockedIps(
  callback: (entries: BlockedIpEntry[]) => void
): Unsubscribe {
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const colRef = collection(db, 'blockedIps');
      return onSnapshot(
        colRef,
        (snap) => {
          const list: BlockedIpEntry[] = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as any) } as BlockedIpEntry))
            .sort(
              (a, b) =>
                new Date(b.updatedAt || b.blockedAt || 0).getTime() -
                new Date(a.updatedAt || a.blockedAt || 0).getTime()
            );
          callback(list);
        },
        (error) => {
          console.warn('[KenaX BD] blockedIps subscription warning:', error?.message || error);
        }
      );
    } catch {
      return () => {};
    }
  }, { minStaffLevel: 'super_admin' });
}

export async function blockIpEntryInDB(params: {
  ip: string;
  customerName?: string;
  reason?: string;
  blockedBy: string;
  blockedById?: string;
  sourceOrderId?: string;
}): Promise<BlockedIpEntry> {
  const normIp = normalizeClientIp(params.ip);
  const safeId = ipToSafeDocKey(normIp);
  if (!normIp || !safeId) {
    throw new Error('অবৈধ IP অ্যাড্রেস');
  }
  const nowIso = new Date().toISOString();
  const payload: BlockedIpEntry = {
    id: safeId,
    ip: normIp,
    ...(params.customerName?.trim()
      ? { customerName: params.customerName.trim().slice(0, 160) }
      : {}),
    ...(params.reason?.trim() ? { reason: params.reason.trim().slice(0, 400) } : {}),
    status: 'blocked',
    blockedBy: String(params.blockedBy || 'Super Admin').trim().slice(0, 120),
    ...(params.blockedById ? { blockedById: String(params.blockedById).slice(0, 120) } : {}),
    blockedAt: nowIso,
    ...(params.sourceOrderId ? { sourceOrderId: String(params.sourceOrderId).slice(0, 80) } : {}),
    updatedAt: nowIso,
  };

  const cleaned = cleanFirestoreData(payload);
  try {
    await setDoc(doc(db, 'blockedIps', safeId), cleaned);
    await setDoc(doc(db, 'blockedIpIndex', safeId), {
      active: true,
      updatedAt: nowIso,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `blockedIps/${safeId}`);
  }

  // Best-effort sync with Express backend IP tracker if running
  try {
    fetch('/api/ip-management/block', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
      body: JSON.stringify({
        ip: normIp,
        reason: payload.reason || 'Blocked via IP Management',
        blockedBy: payload.blockedBy,
      }),
    }).catch(() => {});
  } catch {}

  return payload;
}

export async function unblockIpEntryInDB(params: {
  entryId: string;
  ip: string;
  unblockedBy: string;
}): Promise<void> {
  const safeId = String(params.entryId || ipToSafeDocKey(params.ip)).trim();
  const normIp = normalizeClientIp(params.ip);
  if (!safeId) return;
  const nowIso = new Date().toISOString();

  try {
    await updateDoc(doc(db, 'blockedIps', safeId), {
      status: 'unblocked',
      unblockedBy: String(params.unblockedBy || 'Super Admin').trim().slice(0, 120),
      unblockedAt: nowIso,
      updatedAt: nowIso,
    });
    await setDoc(doc(db, 'blockedIpIndex', safeId), {
      active: false,
      updatedAt: nowIso,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `blockedIps/${safeId}`);
  }

  if (normIp) {
    try {
      fetch('/api/ip-management/unblock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
        body: JSON.stringify({
          ip: normIp,
          unblockedBy: params.unblockedBy || 'Super Admin',
        }),
      }).catch(() => {});
    } catch {}
  }
}

export async function deleteBlockedIpEntryFromDB(entryId: string, ip?: string): Promise<void> {
  const safeId = String(entryId || (ip ? ipToSafeDocKey(ip) : '')).trim();
  if (!safeId) return;
  try {
    await deleteDoc(doc(db, 'blockedIps', safeId));
    await deleteDoc(doc(db, 'blockedIpIndex', safeId)).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `blockedIps/${safeId}`);
  }

  const normIp = ip ? normalizeClientIp(ip) : '';
  if (normIp) {
    try {
      fetch(`/api/ip-management/records/${encodeURIComponent(normIp)}`, {
        method: 'DELETE',
        headers: { ...getEnvApiHeaders() },
      }).catch(() => {});
    } catch {}
  }
}

/**
 * Storefront Checkout Enforcement Check (Part B3):
 * Checks both the zero-PII Firestore `/blockedIpIndex/{safeKey}` doc AND the Express `/api/ip-management/check` endpoint.
 * Never throws — if check fails due to network issue, allows checkout gracefully.
 */
export async function checkIpBlockedForCheckout(rawIp?: string): Promise<{
  isBlocked: boolean;
  ip: string;
  message: string;
}> {
  const normIp = normalizeClientIp(rawIp);

  // 1. Check authoritative Firestore zero-PII active index (single-doc get bounded by 1200ms)
  if (normIp) {
    const safeKey = ipToSafeDocKey(normIp);
    if (safeKey) {
      try {
        const snap = await withTimeout(
          getDoc(doc(db, 'blockedIpIndex', safeKey)),
          1200,
          'blockedIpIndex check'
        );
        if (snap.exists() && snap.data()?.active === true) {
          return {
            isBlocked: true,
            ip: normIp,
            message: CHECKOUT_IP_BLOCKED_MESSAGE_BN,
          };
        }
      } catch {
        // Silent fallback
      }
    }
  }

  // 2. Also check Express server mirror (checks req headers / server store, bounded by 1200ms)
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch('/api/ip-management/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(normIp ? { ip: normIp } : {}),
      signal: controller.signal,
    });
    const contentType = res.headers?.get?.('content-type') || '';
    if (res.ok && (!contentType || contentType.toLowerCase().includes('application/json'))) {
      const data = await res.json().catch(() => ({}));
      const serverIp = normalizeClientIp(data?.ip) || normIp;
      if (data?.isBlocked) {
        return {
          isBlocked: true,
          ip: serverIp,
          message: CHECKOUT_IP_BLOCKED_MESSAGE_BN,
        };
      }
      // If server gave us an IP we hadn't checked in Firestore yet, check Firestore index for that IP too
      if (serverIp && serverIp !== normIp) {
        const serverKey = ipToSafeDocKey(serverIp);
        if (serverKey) {
          try {
            const snap2 = await withTimeout(
              getDoc(doc(db, 'blockedIpIndex', serverKey)),
              1200,
              'blockedIpIndex server IP check'
            );
            if (snap2.exists() && snap2.data()?.active === true) {
              return {
                isBlocked: true,
                ip: serverIp,
                message: CHECKOUT_IP_BLOCKED_MESSAGE_BN,
              };
            }
          } catch {}
        }
      }
    }
  } catch {
    // Silent fallback
  } finally {
    clearTimeout(timer);
  }

  return {
    isBlocked: false,
    ip: normIp,
    message: '',
  };
}

export function subscribeToIpBlockingRules(
  callback: (rules: IpBlockingRule[]) => void
): Unsubscribe {
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const colRef = collection(db, 'ipBlockingRules');
      return onSnapshot(
        colRef,
        (snap) => {
          const list: IpBlockingRule[] = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as any) } as IpBlockingRule))
            .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
          callback(list);
        },
        (error) => {
          console.warn('[KenaX BD] ipBlockingRules subscription warning:', error?.message || error);
        }
      );
    } catch {
      return () => {};
    }
  }, { minStaffLevel: 'super_admin' });
}

export async function saveIpBlockingRuleToDB(rule: IpBlockingRule): Promise<IpBlockingRule> {
  const safeId = String(rule.id || `iprule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`)
    .replace(/[^a-zA-Z0-9_\-]/g, '')
    .slice(0, 120);
  const nowIso = new Date().toISOString();
  const payload: IpBlockingRule = {
    id: safeId,
    title: String(rule.title || '').trim().slice(0, 200),
    description: String(rule.description || '').trim().slice(0, 800),
    sortOrder: Number.isFinite(Number(rule.sortOrder)) ? Number(rule.sortOrder) : 99,
    createdAt: rule.createdAt || nowIso,
    updatedAt: nowIso,
    ...(rule.createdBy ? { createdBy: String(rule.createdBy).slice(0, 120) } : {}),
  };

  try {
    await setDoc(doc(db, 'ipBlockingRules', safeId), cleanFirestoreData(payload));
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `ipBlockingRules/${safeId}`);
  }
  return payload;
}

export async function deleteIpBlockingRuleFromDB(ruleId: string): Promise<void> {
  const safeId = String(ruleId || '').trim();
  if (!safeId) return;
  try {
    await deleteDoc(doc(db, 'ipBlockingRules', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `ipBlockingRules/${safeId}`);
  }
}

export async function seedDefaultIpBlockingRulesIfEmpty(actorName?: string): Promise<void> {
  try {
    const snap = await getDocs(collection(db, 'ipBlockingRules'));
    if (!snap.empty) return;
    const nowIso = new Date().toISOString();
    for (const def of DEFAULT_IP_BLOCKING_RULES) {
      await setDoc(doc(db, 'ipBlockingRules', def.id), {
        ...def,
        createdAt: nowIso,
        updatedAt: nowIso,
        createdBy: actorName || 'System',
      });
    }
  } catch (err) {
    console.warn('[KenaX BD] Default IP rules seed skipped:', err);
  }
}

// ============================================================================
// DEDICATED LANDING PAGES (/landingPages) & INCOMPLETE ORDERS (/incompleteOrders)
// ============================================================================

export function subscribeToLandingPages(
  callback: (pages: LandingPageRecord[]) => void
): Unsubscribe {
  try {
    const colRef = collection(db, 'landingPages');
    return onSnapshot(
      colRef,
      (snap) => {
        const list: LandingPageRecord[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as LandingPageRecord))
          .sort(
            (a, b) =>
              new Date(b.createdAt || b.updatedAt || 0).getTime() -
              new Date(a.createdAt || a.updatedAt || 0).getTime()
          );
        callback(list);
      },
      (error) => {
        console.warn('[KenaX BD] landingPages subscription error:', error?.message || error);
      }
    );
  } catch (err) {
    console.warn('[KenaX BD] subscribeToLandingPages setup failed:', err);
    return () => {};
  }
}

export async function getLandingPagesFromDB(): Promise<LandingPageRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'landingPages'));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as LandingPageRecord))
      .sort(
        (a, b) =>
          new Date(b.createdAt || b.updatedAt || 0).getTime() -
          new Date(a.createdAt || a.updatedAt || 0).getTime()
      );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'landingPages');
    return [];
  }
}

export async function saveLandingPageToDB(page: LandingPageRecord): Promise<LandingPageRecord> {
  const safeId = String(page.id || `lp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`)
    .replace(/[^a-zA-Z0-9_\-]/g, '')
    .slice(0, 120);
  const nowIso = new Date().toISOString();
  const payload: LandingPageRecord = {
    ...page,
    id: safeId,
    name: String(page.name || 'নতুন ল্যান্ডিং পেজ').trim().slice(0, 200),
    slug: String(page.slug || safeId).trim().slice(0, 160),
    viewsCount: Number.isFinite(Number(page.viewsCount)) ? Math.max(0, Number(page.viewsCount)) : 0,
    createdAt: page.createdAt || nowIso,
    updatedAt: nowIso,
  };

  try {
    await setDoc(doc(db, 'landingPages', safeId), cleanFirestoreData(payload));
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `landingPages/${safeId}`);
  }
  return payload;
}

export async function deleteLandingPageFromDB(pageId: string): Promise<void> {
  const safeId = String(pageId || '').trim();
  if (!safeId) return;
  try {
    await deleteDoc(doc(db, 'landingPages', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `landingPages/${safeId}`);
  }
}

export async function incrementLandingPageVisitInDB(pageId: string): Promise<void> {
  const safeId = String(pageId || '').trim();
  if (!safeId) return;
  try {
    await runTransaction(db, async (tx) => {
      const ref = doc(db, 'landingPages', safeId);
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const data = snap.data() as any;
      if (data?.status !== 'active') return;
      const prevViews = Number.isFinite(Number(data?.viewsCount)) ? Number(data.viewsCount) : 0;
      tx.update(ref, {
        viewsCount: prevViews + 1,
        updatedAt: new Date().toISOString(),
      });
    });
  } catch {
    // Silent non-blocking analytics counter update
  }
}

export function subscribeToIncompleteOrders(
  callback: (leads: IncompleteOrderRecord[]) => void
): Unsubscribe {
  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const colRef = collection(db, 'incompleteOrders');
      return onSnapshot(
        colRef,
        (snap) => {
          const list: IncompleteOrderRecord[] = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as any) } as IncompleteOrderRecord))
            .sort(
              (a, b) =>
                new Date(b.updatedAt || b.createdAt || 0).getTime() -
                new Date(a.updatedAt || a.createdAt || 0).getTime()
            );
          callback(list);
        },
        (error) => {
          console.warn('[KenaX BD] incompleteOrders subscription warning:', error?.message || error);
        }
      );
    } catch {
      return () => {};
    }
  }, { minStaffLevel: 'moderator' });
}

export async function upsertIncompleteOrderInDB(
  lead: IncompleteOrderRecord
): Promise<IncompleteOrderRecord> {
  const safeId = String(lead.id || `inc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`)
    .replace(/[^a-zA-Z0-9_\-]/g, '')
    .slice(0, 120);
  const nowIso = new Date().toISOString();
  const normalizedPhone = lead.customerMobile
    ? normalizeBDPhoneNumber(lead.customerMobile)
    : undefined;

  const payload: IncompleteOrderRecord = {
    id: safeId,
    sessionKey: String(lead.sessionKey || safeId).slice(0, 120),
    customerName: String(lead.customerName || '').trim().slice(0, 200),
    customerMobile: String(lead.customerMobile || '').trim().slice(0, 40),
    ...(normalizedPhone ? { normalizedPhone: normalizedPhone.slice(0, 32) } : {}),
    fullAddress: String(lead.fullAddress || '').trim().slice(0, 500),
    ...(lead.division ? { division: String(lead.division).slice(0, 100) } : {}),
    ...(lead.district ? { district: String(lead.district).slice(0, 100) } : {}),
    ...(lead.upazila ? { upazila: String(lead.upazila).slice(0, 100) } : {}),
    ...(lead.zoneId ? { zoneId: String(lead.zoneId).slice(0, 100) } : {}),
    sourceType: lead.sourceType === 'landing_page' ? 'landing_page' : 'store',
    ...(lead.landingPageId ? { landingPageId: String(lead.landingPageId).slice(0, 160) } : {}),
    ...(lead.landingPageSlug ? { landingPageSlug: String(lead.landingPageSlug).slice(0, 160) } : {}),
    landingPageName: String(lead.landingPageName || 'স্টোর').trim().slice(0, 200),
    ...(lead.productId ? { productId: String(lead.productId).slice(0, 160) } : {}),
    ...(lead.productName ? { productName: String(lead.productName).slice(0, 300) } : {}),
    ...(lead.variantSummary ? { variantSummary: String(lead.variantSummary).slice(0, 240) } : {}),
    ...(typeof lead.quantity === 'number' ? { quantity: Math.max(0, lead.quantity) } : {}),
    ...(typeof lead.estimatedTotal === 'number' ? { estimatedTotal: Math.max(0, lead.estimatedTotal) } : {}),
    ...(Array.isArray(lead.items) ? { items: lead.items.slice(0, 50) } : {}),
    ...(lead.customerIp ? { customerIp: String(lead.customerIp).slice(0, 64) } : {}),
    progressStage: lead.progressStage || 'name_only',
    status: lead.status || 'abandoned',
    ...(lead.convertedOrderId ? { convertedOrderId: String(lead.convertedOrderId).slice(0, 120) } : {}),
    ...(lead.convertedAt ? { convertedAt: String(lead.convertedAt).slice(0, 64) } : {}),
    createdAt: lead.createdAt || nowIso,
    updatedAt: nowIso,
  };

  try {
    await withTimeout(
      setDoc(doc(db, 'incompleteOrders', safeId), cleanFirestoreData(payload), { merge: true }),
      4000,
      'Incomplete order save'
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `incompleteOrders/${safeId}`);
  }
  return payload;
}

export async function deleteIncompleteOrderFromDB(leadId: string): Promise<void> {
  const safeId = String(leadId || '').trim();
  if (!safeId) return;
  try {
    await deleteDoc(doc(db, 'incompleteOrders', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `incompleteOrders/${safeId}`);
  }
}

export async function purgeExpiredIncompleteOrdersInDB(
  leads: IncompleteOrderRecord[]
): Promise<number> {
  if (!Array.isArray(leads) || leads.length === 0) return 0;
  const expired = leads.filter((entry) => isIncompleteOrderExpired(entry));
  if (expired.length === 0) return 0;

  let removed = 0;
  try {
    const batch = writeBatch(db);
    for (const item of expired.slice(0, 400)) {
      batch.delete(doc(db, 'incompleteOrders', item.id));
      removed += 1;
    }
    await batch.commit();
  } catch (err) {
    console.warn('[KenaX BD] 30-day incomplete orders purge skipped:', err);
  }
  return removed;
}

// ==========================================
// COURIER INVOICES (Staff-Only Admin Khata Storage)
// ==========================================
const COURIER_INVOICE_CHUNK_SIZE = 550000;

export async function getCourierInvoicesFromDB(): Promise<CourierInvoiceRecord[]> {
  try {
    const colName = getEnvCollectionName('courierInvoices');
    const snap = await getDocs(collection(db, colName));
    const list = snap.docs.map((d) => ({ ...(d.data() as any), id: d.id } as CourierInvoiceRecord));
    return list.sort((a, b) =>
      String(b.createdAt || b.invoiceDate || '').localeCompare(String(a.createdAt || a.invoiceDate || ''))
    );
  } catch (err) {
    console.warn('[KenaX BD] getCourierInvoicesFromDB error:', err);
    return [];
  }
}

export async function saveCourierInvoiceToDB(invoice: CourierInvoiceRecord): Promise<CourierInvoiceRecord> {
  const safeId = String(invoice.id || `inv_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_');
  const colName = getEnvCollectionName('courierInvoices');
  const rawDataUrl = String(invoice.dataUrl || '');
  const isChunked = rawDataUrl.length > COURIER_INVOICE_CHUNK_SIZE;

  try {
    if (!isChunked) {
      const payload: CourierInvoiceRecord = {
        ...invoice,
        id: safeId,
        isChunked: false,
        totalChunks: 0,
      };
      await setDoc(doc(db, colName, safeId), cleanFirestoreData(payload), { merge: true });
      return payload;
    }

    const totalChunks = Math.ceil(rawDataUrl.length / COURIER_INVOICE_CHUNK_SIZE);
    const metaPayload: CourierInvoiceRecord = {
      ...invoice,
      id: safeId,
      dataUrl: '',
      isChunked: true,
      totalChunks,
    };
    await setDoc(doc(db, colName, safeId), cleanFirestoreData(metaPayload), { merge: true });
    for (let i = 0; i < totalChunks; i++) {
      const chunkStr = rawDataUrl.substring(
        i * COURIER_INVOICE_CHUNK_SIZE,
        (i + 1) * COURIER_INVOICE_CHUNK_SIZE
      );
      await setDoc(doc(db, colName, safeId, 'chunks', `chunk_${i}`), {
        index: i,
        data: chunkStr,
      });
    }
    return { ...metaPayload, dataUrl: rawDataUrl };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${colName}/${safeId}`);
    throw err;
  }
}

export async function resolveCourierInvoiceDataUrl(invoice: CourierInvoiceRecord): Promise<string> {
  if (invoice.dataUrl && !invoice.isChunked) return invoice.dataUrl;
  const colName = getEnvCollectionName('courierInvoices');
  const totalChunks = Number(invoice.totalChunks || 0);
  if (!invoice.isChunked || totalChunks <= 0) return invoice.dataUrl || '';
  const parts: string[] = [];
  for (let i = 0; i < totalChunks; i++) {
    const chunkSnap = await getDoc(doc(db, colName, invoice.id, 'chunks', `chunk_${i}`));
    if (chunkSnap.exists()) {
      parts.push(String(chunkSnap.data().data || ''));
    }
  }
  return parts.join('');
}

export async function deleteCourierInvoiceFromDB(invoice: CourierInvoiceRecord): Promise<void> {
  const colName = getEnvCollectionName('courierInvoices');
  try {
    if (invoice.isChunked && Number(invoice.totalChunks || 0) > 0) {
      const total = Number(invoice.totalChunks || 0);
      for (let i = 0; i < total; i++) {
        await deleteDoc(doc(db, colName, invoice.id, 'chunks', `chunk_${i}`)).catch(() => {});
      }
    }
    await deleteDoc(doc(db, colName, invoice.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${colName}/${invoice.id}`);
    throw err;
  }
}

// ==========================================
// STAFF PERFORMANCE, ATTENDANCE & LEAVE HELPERS
// ==========================================

export const DEFAULT_STAFF_PERFORMANCE_SETTINGS: StaffPerformanceSettings = {
  id: 'staffPerformanceConfig',
  weeklyOffDay: 5, // Friday
  workStartTime: '10:00',
  absentAlertCutoffTime: '12:00',
  scoreWeights: {
    deliveryRate: 40,
    attendanceRate: 30,
    targetProgress: 30,
  },
  alerts: {
    pendingThresholdEnabled: false,
    pendingThresholdCount: 10,
    successDropEnabled: false,
    successDropPct: 20,
    absentAlertEnabled: false,
  },
  lastAlertFiredByKey: {},
};

export function toSafeStaffKeyDocId(rawKey: string): string {
  return String(rawKey || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_@.-]/g, '_')
    .slice(0, 120) || 'unknown_staff';
}

export async function getStaffPerformanceSettingsFromDB(): Promise<StaffPerformanceSettings> {
  try {
    const snap = await getDoc(doc(db, 'websiteSettings', 'staffPerformanceConfig'));
    if (!snap.exists()) return { ...DEFAULT_STAFF_PERFORMANCE_SETTINGS };
    const data = snap.data() as Partial<StaffPerformanceSettings>;
    return {
      ...DEFAULT_STAFF_PERFORMANCE_SETTINGS,
      ...data,
      id: 'staffPerformanceConfig',
      scoreWeights: {
        ...DEFAULT_STAFF_PERFORMANCE_SETTINGS.scoreWeights,
        ...(data.scoreWeights || {}),
      },
      alerts: {
        ...DEFAULT_STAFF_PERFORMANCE_SETTINGS.alerts,
        ...(data.alerts || {}),
      },
    };
  } catch {
    return { ...DEFAULT_STAFF_PERFORMANCE_SETTINGS };
  }
}

export function subscribeToStaffPerformanceSettings(
  onUpdate: (settings: StaffPerformanceSettings) => void
): Unsubscribe {
  try {
    return onSnapshot(
      doc(db, 'websiteSettings', 'staffPerformanceConfig'),
      (snap) => {
        if (!snap.exists()) {
          onUpdate({ ...DEFAULT_STAFF_PERFORMANCE_SETTINGS });
          return;
        }
        const data = snap.data() as Partial<StaffPerformanceSettings>;
        onUpdate({
          ...DEFAULT_STAFF_PERFORMANCE_SETTINGS,
          ...data,
          id: 'staffPerformanceConfig',
          scoreWeights: {
            ...DEFAULT_STAFF_PERFORMANCE_SETTINGS.scoreWeights,
            ...(data.scoreWeights || {}),
          },
          alerts: {
            ...DEFAULT_STAFF_PERFORMANCE_SETTINGS.alerts,
            ...(data.alerts || {}),
          },
        });
      },
      () => {
        onUpdate({ ...DEFAULT_STAFF_PERFORMANCE_SETTINGS });
      }
    );
  } catch {
    onUpdate({ ...DEFAULT_STAFF_PERFORMANCE_SETTINGS });
    return () => {};
  }
}

export async function saveStaffPerformanceSettingsToDB(
  settings: Partial<StaffPerformanceSettings>
): Promise<void> {
  const payload: StaffPerformanceSettings = {
    ...DEFAULT_STAFF_PERFORMANCE_SETTINGS,
    ...settings,
    id: 'staffPerformanceConfig',
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(
      doc(db, 'websiteSettings', 'staffPerformanceConfig'),
      cleanFirestoreData(payload),
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'websiteSettings/staffPerformanceConfig');
    throw err;
  }
}

export function subscribeToStaffPerformanceProfiles(
  onUpdate: (profiles: StaffPerformanceMemberConfig[]) => void
): Unsubscribe {
  try {
    const colName = getEnvCollectionName('staffPerformanceProfiles');
    return onSnapshot(
      collection(db, colName),
      (snap) => {
        const list = snap.docs.map(
          (d) => ({ ...(d.data() as any), id: d.id } as StaffPerformanceMemberConfig)
        );
        onUpdate(list);
      },
      () => onUpdate([])
    );
  } catch {
    onUpdate([]);
    return () => {};
  }
}

export async function saveStaffPerformanceProfileToDB(
  profile: StaffPerformanceMemberConfig
): Promise<StaffPerformanceMemberConfig> {
  const colName = getEnvCollectionName('staffPerformanceProfiles');
  const docId = toSafeStaffKeyDocId(profile.id || profile.staffKey);
  const payload: StaffPerformanceMemberConfig = {
    ...profile,
    id: docId,
    staffKey: String(profile.staffKey || docId).trim().toLowerCase(),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, colName, docId), cleanFirestoreData(payload), { merge: true });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${colName}/${docId}`);
    throw err;
  }
}

export function subscribeToStaffAttendance(
  onUpdate: (records: StaffAttendanceRecord[]) => void
): Unsubscribe {
  try {
    const colName = getEnvCollectionName('staffAttendance');
    return onSnapshot(
      collection(db, colName),
      (snap) => {
        const list = snap.docs.map(
          (d) => ({ ...(d.data() as any), id: d.id } as StaffAttendanceRecord)
        );
        onUpdate(list);
      },
      () => onUpdate([])
    );
  } catch {
    onUpdate([]);
    return () => {};
  }
}

export async function saveStaffAttendanceRecordToDB(
  record: StaffAttendanceRecord
): Promise<StaffAttendanceRecord> {
  const colName = getEnvCollectionName('staffAttendance');
  const safeKey = toSafeStaffKeyDocId(record.staffKey);
  const docId = `${safeKey}__${record.dateKey}`;
  const payload: StaffAttendanceRecord = {
    ...record,
    id: docId,
    staffKey: String(record.staffKey || safeKey).trim().toLowerCase(),
    updatedAt: record.updatedAt || new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, colName, docId), cleanFirestoreData(payload), { merge: true });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${colName}/${docId}`);
    throw err;
  }
}

export function subscribeToStaffLeaveRequests(
  onUpdate: (requests: StaffLeaveRequest[]) => void
): Unsubscribe {
  try {
    const colName = getEnvCollectionName('staffLeaveRequests');
    return onSnapshot(
      collection(db, colName),
      (snap) => {
        const list = snap.docs.map(
          (d) => ({ ...(d.data() as any), id: d.id } as StaffLeaveRequest)
        );
        list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
        onUpdate(list);
      },
      () => onUpdate([])
    );
  } catch {
    onUpdate([]);
    return () => {};
  }
}

export async function saveStaffLeaveRequestToDB(
  req: StaffLeaveRequest
): Promise<StaffLeaveRequest> {
  const colName = getEnvCollectionName('staffLeaveRequests');
  const docId = String(req.id || `leave_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_');
  const payload: StaffLeaveRequest = {
    ...req,
    id: docId,
    staffKey: String(req.staffKey || req.staffEmail || req.staffId).trim().toLowerCase(),
    updatedAt: req.updatedAt || new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, colName, docId), cleanFirestoreData(payload), { merge: true });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${colName}/${docId}`);
    throw err;
  }
}

// ==========================================
// SUPER-ADMIN-ONLY STAFF SALARIES HELPERS
// ==========================================

export function subscribeToStaffSalaries(
  onUpdate: (records: import('../types').StaffSalaryRecord[]) => void,
  isSuperAdmin: boolean
): Unsubscribe {
  if (!isSuperAdmin) {
    onUpdate([]);
    return () => {};
  }
  try {
    const colName = getEnvCollectionName('staffSalaries');
    return onSnapshot(
      collection(db, colName),
      (snap) => {
        const list = snap.docs.map(
          (d) => ({ ...(d.data() as any), id: d.id } as import('../types').StaffSalaryRecord)
        );
        onUpdate(list);
      },
      () => onUpdate([])
    );
  } catch {
    onUpdate([]);
    return () => {};
  }
}

export function subscribeToStaffSalaryByKey(
  staffKey: string,
  onUpdate: (record: import('../types').StaffSalaryRecord | null) => void,
  isSuperAdmin: boolean
): Unsubscribe {
  if (!isSuperAdmin || !staffKey) {
    onUpdate(null);
    return () => {};
  }
  try {
    const colName = getEnvCollectionName('staffSalaries');
    const docId = toSafeStaffKeyDocId(staffKey);
    return onSnapshot(
      doc(db, colName, docId),
      (snap) => {
        if (!snap.exists()) {
          onUpdate(null);
          return;
        }
        onUpdate({
          ...(snap.data() as any),
          id: snap.id,
        } as import('../types').StaffSalaryRecord);
      },
      () => onUpdate(null)
    );
  } catch {
    onUpdate(null);
    return () => {};
  }
}

export async function saveStaffSalaryAmountToDB(params: {
  staffKey: string;
  staffId?: string;
  staffName?: string;
  email?: string;
  newSalary: number | null;
  actorName: string;
  actorId?: string;
  existingRecord?: import('../types').StaffSalaryRecord | null;
  legacyPreviousSalary?: number | null;
}): Promise<import('../types').StaffSalaryRecord> {
  const {
    staffKey,
    staffId,
    staffName,
    email,
    newSalary,
    actorName,
    actorId,
    existingRecord,
    legacyPreviousSalary,
  } = params;

  const colName = getEnvCollectionName('staffSalaries');
  const normalizedKey = String(staffKey || email || staffId || '').trim().toLowerCase();
  const docId = toSafeStaffKeyDocId(normalizedKey);
  const nowIso = new Date().toISOString();

  const normalizedNew =
    newSalary !== null && Number.isFinite(Number(newSalary)) && Number(newSalary) > 0
      ? Math.round(Number(newSalary))
      : null;

  const prevSalary =
    existingRecord && existingRecord.monthlySalary !== undefined
      ? existingRecord.monthlySalary
      : legacyPreviousSalary !== undefined && legacyPreviousSalary !== null && legacyPreviousSalary > 0
      ? Math.round(legacyPreviousSalary)
      : null;

  const historyEntry: import('../types').StaffSalaryHistoryEntry = {
    id: `sal_hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    date: nowIso,
    previousSalary: prevSalary,
    newSalary: normalizedNew,
    changedBy: actorName || 'Super Admin',
    ...(actorId ? { changedById: actorId } : {}),
  };

  const prevHistory = Array.isArray(existingRecord?.history) ? existingRecord.history : [];
  const nextHistory = [historyEntry, ...prevHistory].slice(0, 150);

  const payload: import('../types').StaffSalaryRecord = {
    id: docId,
    staffKey: normalizedKey || docId,
    ...(staffId ? { staffId } : existingRecord?.staffId ? { staffId: existingRecord.staffId } : {}),
    ...(staffName ? { staffName } : existingRecord?.staffName ? { staffName: existingRecord.staffName } : {}),
    ...(email ? { email } : existingRecord?.email ? { email: existingRecord.email } : {}),
    monthlySalary: normalizedNew,
    history: nextHistory,
    deductions: Array.isArray(existingRecord?.deductions) ? existingRecord.deductions : [],
    updatedAt: nowIso,
    updatedBy: actorName || 'Super Admin',
  };

  try {
    await setDoc(doc(db, colName, docId), cleanFirestoreData(payload), { merge: true });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${colName}/${docId}`);
    throw err;
  }
}

export async function saveStaffSalaryDeductionToDB(params: {
  staffKey: string;
  staffId?: string;
  staffName?: string;
  email?: string;
  monthKey: string;
  amount: number;
  note: string;
  actorName: string;
  existingRecord?: import('../types').StaffSalaryRecord | null;
}): Promise<import('../types').StaffSalaryRecord> {
  const {
    staffKey,
    staffId,
    staffName,
    email,
    monthKey,
    amount,
    note,
    actorName,
    existingRecord,
  } = params;

  const colName = getEnvCollectionName('staffSalaries');
  const normalizedKey = String(staffKey || email || staffId || '').trim().toLowerCase();
  const docId = toSafeStaffKeyDocId(normalizedKey);
  const nowIso = new Date().toISOString();

  const newDeduction: import('../types').StaffSalaryDeduction = {
    id: `ded_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    monthKey,
    amount: Math.max(1, Math.round(Number(amount) || 0)),
    note: String(note || '').trim().slice(0, 300),
    createdAt: nowIso,
    createdBy: actorName || 'Super Admin',
  };

  const prevDeductions = Array.isArray(existingRecord?.deductions)
    ? existingRecord.deductions
    : [];

  const payload: import('../types').StaffSalaryRecord = {
    id: docId,
    staffKey: normalizedKey || docId,
    ...(staffId ? { staffId } : existingRecord?.staffId ? { staffId: existingRecord.staffId } : {}),
    ...(staffName ? { staffName } : existingRecord?.staffName ? { staffName: existingRecord.staffName } : {}),
    ...(email ? { email } : existingRecord?.email ? { email: existingRecord.email } : {}),
    monthlySalary: existingRecord?.monthlySalary ?? null,
    history: Array.isArray(existingRecord?.history) ? existingRecord.history : [],
    deductions: [newDeduction, ...prevDeductions].slice(0, 400),
    updatedAt: nowIso,
    updatedBy: actorName || 'Super Admin',
  };

  try {
    await setDoc(doc(db, colName, docId), cleanFirestoreData(payload), { merge: true });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${colName}/${docId}`);
    throw err;
  }
}

export async function deleteStaffSalaryDeductionFromDB(params: {
  staffKey: string;
  deductionId: string;
  actorName: string;
  existingRecord: import('../types').StaffSalaryRecord;
}): Promise<import('../types').StaffSalaryRecord> {
  const { staffKey, deductionId, actorName, existingRecord } = params;
  const colName = getEnvCollectionName('staffSalaries');
  const normalizedKey = String(staffKey || existingRecord.staffKey || '').trim().toLowerCase();
  const docId = toSafeStaffKeyDocId(normalizedKey || existingRecord.id);
  const nowIso = new Date().toISOString();

  const nextDeductions = (existingRecord.deductions || []).filter((d) => d.id !== deductionId);

  const payload: import('../types').StaffSalaryRecord = {
    ...existingRecord,
    id: docId,
    staffKey: normalizedKey || docId,
    deductions: nextDeductions,
    updatedAt: nowIso,
    updatedBy: actorName || 'Super Admin',
  };

  try {
    await setDoc(doc(db, colName, docId), cleanFirestoreData(payload), { merge: true });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${colName}/${docId}`);
    throw err;
  }
}

export interface FirestoreStoreSyncEventRecord {
  eventId: string;
  eventType: string;
  conversationId: string;
  customerPhone: string;
  text: string;
  staffName: string;
  timestamp: string;
  widgetId: string;
  storeKey?: string;
  humanTakeover?: boolean;
  aiEnabled?: boolean;
  direction?: string;
  source?: string;
}

export async function fetchStoreSyncEventsFromFirestore(params?: {
  widgetId?: string;
  storeKey?: string;
  storeKeys?: string[];
  conversationId?: string;
  phone?: string;
}): Promise<FirestoreStoreSyncEventRecord[]> {
  if (!isPreviewEnvironment() || !db) return [];
  try {
    const widgetIdFilter = String(params?.widgetId || '').trim();
    const convIdFilter = String(params?.conversationId || '').trim();
    const phoneFilter = normalizeBDPhoneNumber(String(params?.phone || '')) || '';
    const nowIso = new Date().toISOString();

    const candidateKeys = new Set<string>();
    for (const k of [
      params?.storeKey,
      widgetIdFilter,
      ...(Array.isArray(params?.storeKeys) ? params!.storeKeys : []),
      'default',
    ]) {
      if (k && String(k).trim()) candidateKeys.add(String(k).trim());
    }

    const inboundTypes = [
      'merchant_reply',
      'human_reply',
      'human_takeover',
      'ai_resumed',
      'human_release',
      'ai_enabled',
      'conversation_state',
      'state_sync',
    ];

    const scannedDocs: Array<{ docSnap: any; pathStoreKey: string }> = [];
    const seenPaths = new Set<string>();
    const collectDocs = (docs: any[], requireNestedPath = false) => {
      for (const d of docs || []) {
        const path = String(d?.ref?.path || '');
        if (!path || seenPaths.has(path)) continue;
        if (requireNestedPath && !path.startsWith('storeSyncEvents/')) continue;
        seenPaths.add(path);
        const pathStoreKey = path.startsWith('storeSyncEvents/') && path.includes('/events/')
          ? String(d?.ref?.parent?.parent?.id || '')
          : '';
        scannedDocs.push({ docSnap: d, pathStoreKey });
      }
    };

    // 1. Read nested storeSyncEvents/{storeKey}/events for each known candidate key
    for (const key of candidateKeys) {
      try {
        const qFiltered = query(
          collection(db, 'storeSyncEvents', key, 'events'),
          where('eventType', 'in', inboundTypes),
          limit(150)
        );
        const snap = await getDocs(qFiltered);
        collectDocs(snap.docs, true);
      } catch {}
      try {
        const qAll = query(collection(db, 'storeSyncEvents', key, 'events'), limit(150));
        const snap = await getDocs(qAll);
        collectDocs(snap.docs, true);
      } catch {}
    }

    // 2. Collection group fallback for any unknown {storeKey} subcollections
    try {
      const qGroup = query(collectionGroup(db, 'events'), limit(200));
      const snapGroup = await getDocs(qGroup);
      collectDocs(snapGroup.docs, true);
    } catch {}

    // 3. Legacy flat storeSyncEvents/{eventId} fallback
    try {
      const qFlat = query(collection(db, 'storeSyncEvents'), limit(120));
      const snapFlat = await getDocs(qFlat);
      collectDocs(snapFlat.docs, false);
    } catch {}

    const parseDocTimestamp = (data: Record<string, any>): string => {
      const candidates = [data.timestamp, data.createdAt, data.updatedAt, data.sentAt];
      for (const rawTs of candidates) {
        if (typeof rawTs === 'string' && !Number.isNaN(Date.parse(rawTs))) {
          return rawTs;
        }
        if (typeof rawTs === 'number' && Number.isFinite(rawTs) && rawTs > 0) {
          return new Date(rawTs).toISOString();
        }
        if (rawTs && typeof rawTs.toDate === 'function') {
          try {
            return rawTs.toDate().toISOString();
          } catch {}
        }
      }
      return nowIso;
    };

    const out: FirestoreStoreSyncEventRecord[] = [];
    const seenEventIds = new Set<string>();

    for (const { docSnap: d, pathStoreKey } of scannedDocs) {
      const data = d.data() || {};
      const docEnv = String(data.environment || data.env || 'test').toLowerCase();
      if (docEnv === 'production' || docEnv === 'prod') continue;

      const direction = String(data.direction || '').trim().toLowerCase();
      const source = String(data.source || '').trim().toLowerCase();
      if (direction === 'kenax_to_xadik' || source === 'kenax') continue;

      const rawType = String(data.eventType || data.type || data.kind || '')
        .trim()
        .toLowerCase();
      if (!rawType) continue;

      const docWidgetId = String(
        data.widgetId || data.storeId || data.storeKey || pathStoreKey || ''
      ).trim();
      if (widgetIdFilter && docWidgetId && docWidgetId !== widgetIdFilter) continue;

      const convId = String(data.conversationId || data.threadId || '').trim();
      const custPhone =
        normalizeBDPhoneNumber(
          String(data.customerPhone || data.phone || data.mobile || data.customerMobile || '')
        ) || '';
      if (convIdFilter || phoneFilter) {
        const matchesConv = Boolean(convIdFilter && convId && convId === convIdFilter);
        const matchesPhone = Boolean(phoneFilter && custPhone && custPhone === phoneFilter);
        if (!matchesConv && !matchesPhone) continue;
      }

      const text = String(
        data.text ||
          data.replyText ||
          data.botReplyText ||
          data.staffReplyText ||
          data.reply ||
          data.message ||
          ''
      ).trim();
      if ((rawType === 'merchant_reply' || rawType === 'human_reply') && !text) continue;

      const evId = String(data.eventId || data.externalMessageId || d.id).trim();
      if (!evId || seenEventIds.has(evId)) continue;
      seenEventIds.add(evId);

      const tsIso = parseDocTimestamp(data);

      out.push({
        eventId: evId,
        eventType: rawType,
        conversationId: convId || (custPhone ? `cust-${custPhone}` : ''),
        customerPhone: custPhone,
        text,
        staffName: String(data.staffName || data.senderName || data.agentName || 'XADIK').trim(),
        timestamp: tsIso,
        widgetId: docWidgetId,
        ...(pathStoreKey ? { storeKey: pathStoreKey } : {}),
        ...(typeof data.humanTakeover === 'boolean' ? { humanTakeover: data.humanTakeover } : {}),
        ...(typeof data.aiEnabled === 'boolean' ? { aiEnabled: data.aiEnabled } : {}),
        direction: data.direction,
        source: data.source,
      });
    }

    out.sort((a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0));
    return out;
  } catch {
    return [];
  }
}

// ==========================================
// COUPONS PERSISTENCE (Prompt 124)
// ==========================================

export async function getCouponsFromDB(): Promise<Coupon[]> {
  const byId = new Map<string, Coupon>();

  try {
    const res = await fetch('/api/coupons', {
      headers: { Accept: 'application/json', ...getEnvApiHeaders() },
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      const srvRows = Array.isArray(data?.coupons) ? data.coupons : [];
      for (const c of srvRows) {
        if (c && c.id && c.code) byId.set(c.id, c as Coupon);
      }
    }
  } catch {}

  try {
    const snap = await getDocs(query(collection(db, 'coupons'), limit(200)));
    for (const d of snap.docs) {
      const c = { id: d.id, ...(d.data() as Omit<Coupon, 'id'>) } as Coupon;
      if (!c?.code) continue;
      const prev = byId.get(c.id);
      if (!prev) {
        byId.set(c.id, c);
      } else {
        const prevMs = Date.parse(prev.updatedAt || prev.createdAt || '') || 0;
        const nextMs = Date.parse(c.updatedAt || c.createdAt || '') || 0;
        if (nextMs >= prevMs) {
          byId.set(c.id, c);
        }
      }
    }
  } catch (err) {
    if (byId.size === 0) {
      console.warn('[KenaX BD] Firestore getCouponsFromDB warning:', err);
    }
  }

  const rows = Array.from(byId.values());
  rows.sort((a, b) => {
    const aMs = Date.parse(a.createdAt || a.updatedAt || '') || 0;
    const bMs = Date.parse(b.createdAt || b.updatedAt || '') || 0;
    return bMs - aMs;
  });
  return rows;
}

export async function saveCouponToDB(coupon: Coupon): Promise<void> {
  if (!coupon?.id || !coupon?.code) return;

  let serverSaved = false;
  let firestoreSaved = false;
  let firestoreErr: unknown = null;

  try {
    const headers = await buildStaffAuthHeaders();
    if (headers['Authorization']) {
      const res = await fetch('/api/coupons', {
        method: 'POST',
        headers,
        body: JSON.stringify(coupon),
      });
      if (res.ok) {
        serverSaved = true;
      }
    }
  } catch {}

  if (auth?.currentUser) {
    try {
      await setDoc(doc(db, 'coupons', coupon.id), cleanFirestoreData(coupon), { merge: true });
      firestoreSaved = true;
    } catch (err) {
      firestoreErr = err;
    }
  } else if (!serverSaved) {
    try {
      await setDoc(doc(db, 'coupons', coupon.id), cleanFirestoreData(coupon), { merge: true });
      firestoreSaved = true;
    } catch (err) {
      firestoreErr = err;
    }
  }

  if (!serverSaved && !firestoreSaved) {
    if (firestoreErr) {
      handleFirestoreError(firestoreErr, OperationType.WRITE, `coupons/${coupon.id}`);
    }
    throw new Error('Failed to persist coupon.');
  }
}

export async function recordCouponUsageInDB(coupon: Coupon): Promise<void> {
  if (!coupon?.id && !coupon?.code) return;
  try {
    await fetch('/api/coupons/consume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
      body: JSON.stringify({
        id: coupon.id,
        code: coupon.code,
        usedCount: coupon.usedCount ?? coupon.usageCount ?? 1,
        usedOrderId: coupon.usedOrderId,
        usedAt: coupon.usedAt,
      }),
    });
  } catch {}

  if (auth?.currentUser && coupon.id) {
    await setDoc(doc(db, 'coupons', coupon.id), cleanFirestoreData(coupon), { merge: true }).catch(() => {});
  }
}

export async function deleteCouponFromDB(couponId: string): Promise<void> {
  if (!couponId) return;

  let serverDeleted = false;
  let firestoreDeleted = false;
  let firestoreErr: unknown = null;

  try {
    const headers = await buildStaffAuthHeaders();
    if (headers['Authorization']) {
      const res = await fetch(`/api/coupons/${encodeURIComponent(couponId)}`, {
        method: 'DELETE',
        headers,
      });
      if (res.ok) {
        serverDeleted = true;
      }
    }
  } catch {}

  if (auth?.currentUser || !serverDeleted) {
    try {
      await deleteDoc(doc(db, 'coupons', couponId));
      firestoreDeleted = true;
    } catch (err) {
      firestoreErr = err;
    }
  }

  if (!serverDeleted && !firestoreDeleted && firestoreErr) {
    handleFirestoreError(firestoreErr, OperationType.DELETE, `coupons/${couponId}`);
  }
}
