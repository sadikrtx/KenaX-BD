import type { User as FirebaseAuthUser } from 'firebase/auth';

type FirebaseMod = typeof import('./firebase');

let fbPromise: Promise<FirebaseMod> | null = null;
let cachedAuth: FirebaseMod['auth'] | null = null;

export function loadFirebaseModule(): Promise<FirebaseMod> {
  if (!fbPromise) {
    fbPromise = import('./firebase').then((m) => {
      cachedAuth = m.auth;
      return m;
    });
  }
  return fbPromise;
}

export function getLoadedFirebaseAuth(): FirebaseMod['auth'] | null {
  return cachedAuth;
}

export function subscribeAuthStateLazy(
  cb: (user: FirebaseAuthUser | null) => void
): () => void {
  let cancelled = false;
  let unsub: (() => void) | null = null;
  Promise.all([loadFirebaseModule(), import('firebase/auth')])
    .then(([fbMod, authMod]) => {
      if (cancelled) return;
      unsub = authMod.onAuthStateChanged(fbMod.auth, cb);
    })
    .catch((err) => {
      console.warn('[firebaseLazy] Failed to load Firebase Auth:', err);
      if (!cancelled) cb(null);
    });
  return () => {
    cancelled = true;
    try {
      unsub?.();
    } catch {}
  };
}

function makeLazyAsync<K extends keyof FirebaseMod>(
  key: K
): FirebaseMod[K] {
  return ((...args: any[]) =>
    loadFirebaseModule().then((m) => (m[key] as any)(...args))) as unknown as FirebaseMod[K];
}

function makeLazySub<K extends keyof FirebaseMod>(
  key: K
): FirebaseMod[K] {
  return ((...args: any[]) => {
    let cancelled = false;
    let unsub: (() => void) | null = null;
    loadFirebaseModule()
      .then((m) => {
        if (cancelled) return;
        const ret = (m[key] as any)(...args);
        if (typeof ret === 'function') unsub = ret;
      })
      .catch((err) => {
        console.warn(`[firebaseLazy] Subscription ${String(key)} failed:`, err);
      });
    return () => {
      cancelled = true;
      try {
        unsub?.();
      } catch {}
    };
  }) as unknown as FirebaseMod[K];
}

export const ensureInitialStaffSeeded = makeLazyAsync('ensureInitialStaffSeeded');
export const getProductsFromDB = makeLazyAsync('getProductsFromDB');
export const getOrdersFromDB = makeLazyAsync('getOrdersFromDB');
export const saveOrderToDB = makeLazyAsync('saveOrderToDB');
export const createOrderTransactionallyInDB = makeLazyAsync('createOrderTransactionallyInDB');
export const saveProductToDB = makeLazyAsync('saveProductToDB');
export const updateProductStockInDB = makeLazyAsync('updateProductStockInDB');
export const deleteProductFromDB = makeLazyAsync('deleteProductFromDB');
export const logStockAdjustmentToDB = makeLazyAsync('logStockAdjustmentToDB');
export const logActivityToDB = makeLazyAsync('logActivityToDB');
export const subscribeToProducts = makeLazySub('subscribeToProducts');
export const updateOrderInDB = makeLazyAsync('updateOrderInDB');
export const getCartActivitiesFromDB = makeLazyAsync('getCartActivitiesFromDB');
export const subscribeToCartActivities = makeLazySub('subscribeToCartActivities');
export const saveCartActivityToDB = makeLazyAsync('saveCartActivityToDB');
export const updateCartActivityStatusInDB = makeLazyAsync('updateCartActivityStatusInDB');
export const subscribeToOrders = makeLazySub('subscribeToOrders');
export const fetchCustomerOrdersFromDB = makeLazyAsync('fetchCustomerOrdersFromDB');
export const fetchCustomerRecordFromDB = makeLazyAsync('fetchCustomerRecordFromDB');
export const saveCustomerToDB = makeLazyAsync('saveCustomerToDB');
export const getStaffFromDB = makeLazyAsync('getStaffFromDB');
export const subscribeToStaff = makeLazySub('subscribeToStaff');
export const subscribeToOwnStaffDoc = makeLazySub('subscribeToOwnStaffDoc');
export const getSettingsFromDB = makeLazyAsync('getSettingsFromDB');
export const saveSettingsToDB = makeLazyAsync('saveSettingsToDB');
export const subscribeToSettings = makeLazySub('subscribeToSettings');
export const getCategoriesFromDB = makeLazyAsync('getCategoriesFromDB');
export const saveCategoryToDB = makeLazyAsync('saveCategoryToDB');
export const deleteCategoryFromDB = makeLazyAsync('deleteCategoryFromDB');
export const subscribeToCategories = makeLazySub('subscribeToCategories');
export const testConnection = makeLazyAsync('testConnection');
export const signOutStaffAuth = makeLazyAsync('signOutStaffAuth');
export const revalidateStaffSessionFromDB = makeLazyAsync('revalidateStaffSessionFromDB');
export const ensureDefaultVariantTypesSeeded = makeLazyAsync('ensureDefaultVariantTypesSeeded');
export const getVariantTypesFromDB = makeLazyAsync('getVariantTypesFromDB');
export const saveVariantTypeToDB = makeLazyAsync('saveVariantTypeToDB');
export const deleteVariantTypeFromDB = makeLazyAsync('deleteVariantTypeFromDB');
export const subscribeToVariantTypes = makeLazySub('subscribeToVariantTypes');
export const subscribeToLandingPages = makeLazySub('subscribeToLandingPages');
export const getLandingPagesFromDB = makeLazyAsync('getLandingPagesFromDB');
export const saveLandingPageToDB = makeLazyAsync('saveLandingPageToDB');
export const subscribeToReviews = makeLazySub('subscribeToReviews');
export const clearCustomerSessionToken = makeLazyAsync('clearCustomerSessionToken');
export const getCouponsFromDB = makeLazyAsync('getCouponsFromDB');
export const recordCouponUsageInDB = makeLazyAsync('recordCouponUsageInDB');
