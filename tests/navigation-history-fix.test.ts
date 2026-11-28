import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  __getNavigationDebugState,
  __resetNavigationHistoryForTests,
  buildStorefrontUrl,
  clearAdminSessionHistoryTrail,
  ensureInitialHistoryId,
  getCurrentNavId,
  getInAppTrailDepth,
  loadNavViewSnapshot,
  loadRouteStateFallback,
  mountHistoryModalToken,
  navigateBackOrFallback,
  pushNavHistory,
  replaceNavHistory,
  saveNavViewSnapshot,
  saveRouteStateFallback,
  unmountHistoryModalToken,
} from '../src/utils/navigationHistory.ts';
import {
  buildAdminUrlWithDestination,
  resolveAdminPopStateAuth,
} from '../src/utils/adminRoutingGuard.ts';
import type { StaffUser } from '../src/types/index.ts';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

interface HistoryEntry {
  state: any;
  url: string;
}

interface ListenerRecord {
  fn: (ev: any) => void;
  capture: boolean;
}

function installBrowserMock(initialUrl = '/') {
  const origin = 'https://kenaxbd.test';
  const entries: HistoryEntry[] = [{ state: null, url: initialUrl }];
  let index = 0;
  let scrollY = 0;
  const mainEl = { scrollTop: 0 };
  const storage = new Map<string, string>();
  const listeners = new Map<string, ListenerRecord[]>();

  const updateLocation = (rawUrl: string) => {
    const parsed = new URL(rawUrl, origin);
    locationObj.href = parsed.href;
    locationObj.pathname = parsed.pathname;
    locationObj.search = parsed.search;
    locationObj.hash = parsed.hash;
  };

  const locationObj = {
    origin,
    href: `${origin}${initialUrl}`,
    pathname: '/',
    search: '',
    hash: '',
  };
  updateLocation(initialUrl);

  const dispatchPopState = (state: any) => {
    let stoppedImmediate = false;
    const event = {
      type: 'popstate',
      state,
      stopImmediatePropagation: () => {
        stoppedImmediate = true;
      },
    };
    const recs = [...(listeners.get('popstate') || [])];
    // Capture phase first, then bubble phase
    for (const rec of recs.filter((r) => r.capture)) {
      if (stoppedImmediate) break;
      rec.fn(event);
    }
    for (const rec of recs.filter((r) => !r.capture)) {
      if (stoppedImmediate) break;
      rec.fn(event);
    }
  };

  const mockWindow: any = {
    location: locationObj,
    get scrollY() {
      return scrollY;
    },
    get pageYOffset() {
      return scrollY;
    },
    setScrollY(y: number) {
      scrollY = y;
    },
    scrollTo(optsOrX: any, y?: number) {
      if (typeof optsOrX === 'object' && optsOrX !== null) {
        scrollY = Number(optsOrX.top) || 0;
      } else {
        scrollY = Number(y) || 0;
      }
    },
    setTimeout,
    clearTimeout,
    history: {
      get length() {
        return entries.length;
      },
      get state() {
        return entries[index]?.state ?? null;
      },
      pushState(state: any, _title: string, url: string) {
        entries.splice(index + 1);
        entries.push({ state: state ? { ...state } : null, url });
        index = entries.length - 1;
        updateLocation(url);
      },
      replaceState(state: any, _title: string, url: string) {
        entries[index] = { state: state ? { ...state } : null, url };
        updateLocation(url);
      },
      back() {
        if (index <= 0) {
          throw new Error('EXITED_SITE_PAST_BROWSER_ENTRY');
        }
        index -= 1;
        const target = entries[index];
        updateLocation(target.url);
        dispatchPopState(target.state);
      },
      forward() {
        if (index >= entries.length - 1) return;
        index += 1;
        const target = entries[index];
        updateLocation(target.url);
        dispatchPopState(target.state);
      },
    },
    sessionStorage: {
      getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
      clear: () => storage.clear(),
    },
    addEventListener(type: string, fn: any, opts?: any) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      const arr = listeners.get(type) || [];
      arr.push({ fn, capture });
      listeners.set(type, arr);
    },
    removeEventListener(type: string, fn: any, opts?: any) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      const arr = listeners.get(type) || [];
      listeners.set(
        type,
        arr.filter((r) => !(r.fn === fn && r.capture === capture))
      );
    },
  };

  (globalThis as any).window = mockWindow;
  (globalThis as any).document = {
    documentElement: { scrollTop: 0 },
    querySelector: (selector: string) => (selector === 'main' ? mainEl : null),
  };

  return {
    window: mockWindow,
    mainEl,
    getEntries: () => entries.map((e) => ({ ...e })),
    getIndex: () => index,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  __resetNavigationHistoryForTests();
  try {
    fn();
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

test('T1: Storefront multi-step chain preserves history entries, filters, search, and scroll on Back', () => {
  const browser = installBrowserMock('/');
  const homeNavId = ensureInitialHistoryId('home');
  browser.window.setScrollY(420);

  // Home -> Shop with category & query
  const shopUrl = buildStorefrontUrl('/', 'shop', { category: 'Fashion', searchQuery: 'panjabi' });
  const shopNavId = pushNavHistory(shopUrl, { routeKey: 'shop' });
  assert.equal(loadNavViewSnapshot(homeNavId)?.scrollY, 420);
  assert.equal(browser.window.location.search, '?view=shop&cat=Fashion&q=panjabi');
  assert.equal(browser.window.scrollY, 0);

  // User filters & scrolls inside Shop before clicking Product A
  browser.window.setScrollY(860);
  saveNavViewSnapshot(shopNavId, {
    view: 'shop',
    category: 'Fashion',
    searchQuery: 'panjabi',
    sortBy: 'price-asc',
    shopPriceRange: '1000-2500',
    shopInStockOnly: true,
  });

  const prodAUrl = buildStorefrontUrl(browser.window.location.href, 'product', { productId: 'prod-a' });
  const prodANavId = pushNavHistory(prodAUrl, { routeKey: 'product:prod-a' });
  assert.equal(browser.window.location.search, '?product=prod-a');
  assert.equal(loadNavViewSnapshot(shopNavId)?.scrollY, 860);

  // Product A -> Related Product B
  const prodBUrl = buildStorefrontUrl(browser.window.location.href, 'product', { productId: 'prod-b' });
  pushNavHistory(prodBUrl, { routeKey: 'product:prod-b' });
  assert.equal(browser.window.location.search, '?product=prod-b');
  assert.equal(getInAppTrailDepth(), 3);

  // Back -> Product A
  browser.window.history.back();
  assert.equal(browser.window.location.search, '?product=prod-a');
  assert.equal(getCurrentNavId(), prodANavId);

  // Back -> Shop (restores filters + search + scrollY 860)
  browser.window.history.back();
  assert.equal(browser.window.location.search, '?view=shop&cat=Fashion&q=panjabi');
  assert.equal(getCurrentNavId(), shopNavId);
  const restoredShop = loadNavViewSnapshot(shopNavId);
  assert.equal(restoredShop?.scrollY, 860);
  assert.equal(restoredShop?.sortBy, 'price-asc');
  assert.equal(restoredShop?.shopPriceRange, '1000-2500');
  assert.equal(restoredShop?.shopInStockOnly, true);

  // Back -> Home (restores scrollY 420 without exiting site)
  browser.window.history.back();
  assert.equal(browser.window.location.pathname, '/');
  assert.equal(browser.window.location.search, '');
  assert.equal(getCurrentNavId(), homeNavId);
  assert.equal(loadNavViewSnapshot(homeNavId)?.scrollY, 420);
  assert.equal(getInAppTrailDepth(), 0);
});

test('T2 & T3: Admin Orders -> Order Detail (?orderId=) -> Back releases workspace & restores filters/scroll -> Forward returns to Order', () => {
  const browser = installBrowserMock('/?view=admin&tab=orders');
  const ordersNavId = ensureInitialHistoryId('admin:orders');

  browser.mainEl.scrollTop = 540;
  saveNavViewSnapshot(ordersNavId, {
    tab: 'orders',
    ordersState: {
      activeTab: 'Pending',
      searchQuery: '01711',
      currentPage: 3,
      rowsPerPage: 25,
    },
  });

  let workspaceOpen = false;
  let firestoreOrderLockReleased = false;
  const pagePopEvents: string[] = [];

  browser.window.addEventListener('popstate', () => {
    const params = new URLSearchParams(browser.window.location.search);
    const oid = params.get('orderId');
    if (!oid && workspaceOpen) {
      workspaceOpen = false;
      firestoreOrderLockReleased = true;
    } else if (oid) {
      workspaceOpen = true;
    }
    pagePopEvents.push(browser.window.location.search);
  });

  const detailUrl = buildAdminUrlWithDestination(browser.window.location.href, {
    tab: 'orders',
    extraParams: { orderId: 'ORD-555', orderMode: 'view' },
  });
  pushNavHistory(detailUrl, { routeKey: 'admin:orders:ORD-555' });
  workspaceOpen = true;
  assert.equal(browser.window.location.search, '?view=admin&tab=orders&orderId=ORD-555&orderMode=view');
  assert.equal(browser.mainEl.scrollTop, 0);

  // Back -> closes OrderDetailWorkspace & releases Firestore presence lock, restores Orders snapshot
  browser.window.history.back();
  assert.equal(workspaceOpen, false);
  assert.equal(firestoreOrderLockReleased, true);
  assert.equal(browser.window.location.search, '?view=admin&tab=orders');
  const snap = loadNavViewSnapshot(ordersNavId);
  assert.equal(snap?.mainScrollTop, 540);
  assert.equal(snap?.ordersState?.searchQuery, '01711');
  assert.equal(snap?.ordersState?.currentPage, 3);

  // T3: Forward -> returns cleanly to ORD-555
  browser.window.history.forward();
  assert.equal(workspaceOpen, true);
  assert.equal(browser.window.location.search, '?view=admin&tab=orders&orderId=ORD-555&orderMode=view');
  assert.equal(pagePopEvents.length, 2);
});

test('T4 & T8: Products -> ProductPerformance (?ptab=) & LandingPages (?lpId=/lpTab=) sub-tabs replace history, Back returns cleanly, and deep-link UI Back falls back safely', () => {
  const browser = installBrowserMock('/?view=admin&tab=products');
  const productsNavId = ensureInitialHistoryId('admin:products');
  browser.mainEl.scrollTop = 710;
  saveNavViewSnapshot(productsNavId, {
    tab: 'products',
    productsState: {
      searchQuery: 'shirt',
      currentPage: 2,
      pageSize: 25,
      stockFilter: 'in-stock',
    },
  });

  // Open ProductPerformance
  const perfUrl = buildAdminUrlWithDestination(browser.window.location.href, {
    tab: 'product-performance',
    extraParams: { ptab: 'overview' },
  });
  pushNavHistory(perfUrl, { routeKey: 'admin:product-performance:p1' });

  // Switch performance sub-tabs with replaceNavHistory (no history bloat)
  replaceNavHistory(
    buildAdminUrlWithDestination(browser.window.location.href, {
      tab: 'product-performance',
      extraParams: { ptab: 'orders' },
    }),
    { routeKey: 'admin:product-performance:p1', snapshotPatch: { ptab: 'orders' } }
  );
  replaceNavHistory(
    buildAdminUrlWithDestination(browser.window.location.href, {
      tab: 'product-performance',
      extraParams: { ptab: 'profit' },
    }),
    { routeKey: 'admin:product-performance:p1', snapshotPatch: { ptab: 'profit' } }
  );

  // Single Back press goes directly back to Products list (not stuck cycling sub-tabs)
  browser.window.history.back();
  assert.equal(browser.window.location.search, '?view=admin&tab=products');
  const restoredProducts = loadNavViewSnapshot(productsNavId);
  assert.equal(restoredProducts?.mainScrollTop, 710);
  assert.equal(restoredProducts?.productsState?.currentPage, 2);
  assert.equal(restoredProducts?.productsState?.searchQuery, 'shirt');

  // Deep-link entry (trail depth 0): UI Back uses fallback instead of exiting site
  __resetNavigationHistoryForTests();
  const deepLinkBrowser = installBrowserMock('/?view=admin&tab=landing-pages&lpId=lp-42&lpTab=overview');
  ensureInitialHistoryId('admin:landing-pages:lp-42');
  let fallbackUsed = false;
  navigateBackOrFallback(
    (prev) => prev.routeKey === 'admin:landing-pages',
    () => {
      fallbackUsed = true;
      replaceNavHistory('/?view=admin&tab=landing-pages', {
        routeKey: 'admin:landing-pages',
        newNavId: true,
      });
    }
  );
  assert.equal(fallbackUsed, true);
  assert.equal(deepLinkBrowser.window.location.search, '?view=admin&tab=landing-pages');
});

test('T5: LIFO modal stack closes ONLY top modal on Back without triggering route navigation, and programmatic close pops cleanly', () => {
  const browser = installBrowserMock('/?view=shop&cat=Watch');
  const shopNavId = ensureInitialHistoryId('shop');
  let pageRoutePopFired = false;
  browser.window.addEventListener('popstate', () => {
    pageRoutePopFired = true;
  });

  let modal1Open = true;
  let modal2Open = true;

  const tok1 = mountHistoryModalToken('cart-drawer', () => {
    modal1Open = false;
  });
  const tok2 = mountHistoryModalToken('checkout-modal', () => {
    modal2Open = false;
  });

  assert.equal(__getNavigationDebugState().modalStackCount, 2);
  assert.equal(browser.window.history.state.__knxModalId, tok2);

  // Browser Back #1 -> closes ONLY Modal 2 (Checkout), leaves Modal 1 (Cart) & page intact
  browser.window.history.back();
  assert.equal(modal2Open, false);
  assert.equal(modal1Open, true);
  assert.equal(pageRoutePopFired, false);
  assert.equal(__getNavigationDebugState().modalStackCount, 1);
  assert.equal(browser.window.history.state.__knxModalId, tok1);

  // React unmount cleanup after Back-close must NOT double-pop Modal 1
  unmountHistoryModalToken(tok2);
  assert.equal(modal1Open, true);
  assert.equal(browser.window.history.state.__knxModalId, tok1);

  // Programmatic close on Modal 1 (clicking X button) pops dummy entry quietly without firing page route listener
  modal1Open = false;
  unmountHistoryModalToken(tok1);
  assert.equal(__getNavigationDebugState().modalStackCount, 0);
  assert.equal(pageRoutePopFired, false);
  assert.equal(getCurrentNavId(), shopNavId);
  assert.equal(browser.window.location.search, '?view=shop&cat=Watch');
});

test('T6: Auth login replaces login screen so Back returns to storefront instead of login form', () => {
  const browser = installBrowserMock('/');
  ensureInitialHistoryId('home');

  pushNavHistory('/?view=login', { routeKey: 'auth:login' });
  assert.equal(browser.window.location.search, '?view=login');

  // Successful admin login uses replaceNavHistory
  replaceNavHistory('/?view=admin&tab=overview', {
    routeKey: 'admin:overview',
    newNavId: true,
  });
  assert.equal(browser.window.location.search, '?view=admin&tab=overview');

  // Pressing Back goes straight to '/', skipping '?view=login'
  browser.window.history.back();
  assert.equal(browser.window.location.pathname, '/');
  assert.equal(browser.window.location.search, '');
});

test('T7: Canonical Storefront and Admin URL builders handle all route shapes cleanly', () => {
  assert.equal(buildStorefrontUrl('/', 'home'), '/');
  assert.equal(
    buildStorefrontUrl('/?view=admin&tab=orders', 'product', { productId: 'p-10' }),
    '/?product=p-10'
  );
  assert.equal(
    buildStorefrontUrl('/', 'landing-page', { lpSlug: 'ramadan-offer' }),
    '/?lp=ramadan-offer'
  );
  assert.equal(buildStorefrontUrl('/', 'tag:eid'), '/?tag=eid');
  assert.equal(buildStorefrontUrl('/', 'privacy'), '/?view=policy&policy=privacy');
  assert.equal(buildStorefrontUrl('/', 'track'), '/?view=track');
  assert.equal(buildStorefrontUrl('/', 'order-success'), '/order-success');

  assert.equal(
    buildAdminUrlWithDestination('/?view=admin&tab=overview', {
      tab: 'delivery',
      section: 'parcel-tracking',
    }),
    '/?view=admin&tab=delivery&section=parcel-tracking'
  );
  assert.equal(
    buildAdminUrlWithDestination('/?view=admin&tab=delivery&section=parcel-tracking', {
      tab: 'orders',
      extraParams: { orderId: 'ORD-9', orderMode: 'edit' },
    }),
    '/?view=admin&tab=orders&orderId=ORD-9&orderMode=edit'
  );
});

test('T9: Admin logout clears admin history trail, route fallbacks, and snapshots while RBAC revokes access on Back', () => {
  const browser = installBrowserMock('/?view=admin&tab=overview');
  const overviewNavId = ensureInitialHistoryId('admin:overview');
  saveNavViewSnapshot(overviewNavId, { view: 'admin-dashboard', tab: 'overview', mainScrollTop: 300 });
  saveRouteStateFallback('admin:orders', { activeTab: 'Pending', currentPage: 4 });

  const ordersNavId = pushNavHistory('/?view=admin&tab=orders', { routeKey: 'admin:orders' });
  saveNavViewSnapshot(ordersNavId, { tab: 'orders', ordersState: { searchQuery: 'secret' } });

  clearAdminSessionHistoryTrail('/');
  assert.equal(browser.window.location.pathname, '/');
  assert.equal(browser.window.location.search, '');
  assert.equal(getInAppTrailDepth(), 0);
  assert.equal(loadRouteStateFallback('admin:orders'), null);
  assert.equal(loadNavViewSnapshot(overviewNavId), null);
  assert.equal(loadNavViewSnapshot(ordersNavId), null);

  // Even if browser goes back across stale entry after logout, RBAC guard refuses admin auth
  const authAfterLogout = resolveAdminPopStateAuth(null, null);
  assert.equal(authAfterLogout.authenticated, false);
  assert.equal(authAfterLogout.staff, null);

  // Active staff remains authenticated on normal in-session popstate
  const activeStaff: StaffUser = {
    id: 'st-1',
    name: 'Admin',
    email: 'admin@kenax.bd',
    role: 'admin',
    permissions: ['orders.view'],
    isActive: true,
    createdAt: new Date().toISOString(),
  };
  assert.equal(resolveAdminPopStateAuth(activeStaff, null).authenticated, true);
});

test('T10: App, AdminPortal, storefront views, and admin workspaces are wired to unified navigationHistory utilities', () => {
  const appSrc = read('src/App.tsx');
  const portalSrc = read('src/components/AdminPortal.tsx');
  const ordersSrc = read('src/components/admin/AdminOrders.tsx');
  const productsSrc = read('src/components/admin/AdminProducts.tsx');
  const prodPerfSrc = read('src/components/admin/products/ProductPerformancePage.tsx');
  const lpSrc = read('src/components/admin/AdminLandingPages.tsx');
  const custSrc = read('src/components/admin/AdminCustomers.tsx');
  const revSrc = read('src/components/admin/AdminReviews.tsx');
  const rolesSrc = read('src/components/admin/AdminRolesPermissions.tsx');
  const staffSrc = read('src/components/admin/AdminStaff.tsx');
  const deliverySrc = read('src/components/admin/AdminDelivery.tsx');
  const checkoutSrc = read('src/components/CheckoutModal.tsx');

  assert.match(appSrc, /pushNavHistory/);
  assert.match(appSrc, /replaceNavHistory/);
  assert.match(appSrc, /useHistoryModal/);
  assert.match(appSrc, /clearAdminSessionHistoryTrail/);

  assert.match(portalSrc, /pushNavHistory/);
  assert.match(portalSrc, /navigateBackOrFallback/);
  assert.match(portalSrc, /clearAdminSessionHistoryTrail/);

  assert.match(ordersSrc, /saveNavViewSnapshot/);
  assert.match(ordersSrc, /navigateBackOrFallback/);
  assert.match(ordersSrc, /useHistoryModal/);

  assert.match(productsSrc, /didMountProductsFiltersRef/);
  assert.match(productsSrc, /useHistoryModal/);

  assert.match(prodPerfSrc, /replaceNavHistory/);
  assert.match(prodPerfSrc, /useHistoryModal/);

  assert.match(lpSrc, /openLandingPageEditor/);
  assert.match(lpSrc, /handleSelectDetailTab/);
  assert.match(lpSrc, /navigateBackOrFallback/);

  assert.match(custSrc, /didMountCustomersFiltersRef/);
  assert.match(custSrc, /useHistoryModal/);

  assert.match(revSrc, /useHistoryModal/);
  assert.match(rolesSrc, /useHistoryModal/);
  assert.match(staffSrc, /useHistoryModal/);
  assert.match(deliverySrc, /pushNavHistory/);
  assert.match(deliverySrc, /useHistoryModal/);
  assert.match(checkoutSrc, /useHistoryModal/);

  // Ensure AdminDelivery no longer uses raw window.history.pushState bypassing navigationHistory
  assert.equal(deliverySrc.includes('window.history.pushState'), false);
});

console.log(`navigation-history-fix tests passed: ${passed}/8 test suites`);
