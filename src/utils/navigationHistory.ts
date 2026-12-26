import { useEffect, useRef } from 'react';

export interface KnxHistoryState {
  __knxNavId?: string;
  __knxModalId?: string;
  __knxModalDepth?: number;
  __knxRoute?: string;
  __knxLoggedOutAt?: number;
  [key: string]: any;
}

export interface NavViewSnapshot {
  scrollY?: number;
  mainScrollTop?: number;
  view?: string;
  tab?: string;
  category?: string;
  subcategory?: string;
  subSubcategory?: string;
  tag?: string;
  searchQuery?: string;
  sortBy?: string;
  shopPriceRange?: 'all' | 'under-1000' | '1000-2500' | 'over-2500';
  shopSelectedSize?: string;
  shopSelectedColor?: string;
  shopInStockOnly?: boolean;
  shopFilterState?: {
    minPrice: number | null;
    maxPrice: number | null;
    selectedSizes: string[];
    selectedColors: string[];
    inStockOnly: boolean;
    discountedOnly: boolean;
  };
  policySlug?: string;
  productId?: string | null;
  lpSlug?: string | null;
  orderId?: string | null;
  orderMode?: string | null;
  lpId?: string | null;
  lpTab?: string | null;
  ptab?: string | null;
  pRange?: string | null;
  ordersState?: Record<string, any>;
  productsState?: Record<string, any>;
  customersState?: Record<string, any>;
  lpListState?: Record<string, any>;
  updatedAt?: number;
}

export interface NavTrailEntry {
  navId: string;
  url: string;
  routeKey: string;
}

interface ModalStackItem {
  token: string;
  modalId: string;
  onClose: () => void;
}

const SNAPSHOT_STORAGE_KEY = 'kenax_nav_snapshots_v1';
const ROUTE_FALLBACK_STORAGE_KEY = 'kenax_route_fallback_v1';
const MAX_SNAPSHOTS = 60;

let navIdCounter = 0;
let modalCounter = 0;
let activeNavId: string = '';
let popStateRestoreUntil = 0;
let listenersInstalled = false;
let pendingProgrammaticModalPops = 0;
let scrollSaveTimer: number | null = null;

const snapshotMemoryCache = new Map<string, NavViewSnapshot>();
const routeFallbackCache = new Map<string, Record<string, any>>();
const modalStack: ModalStackItem[] = [];
const closedByPopStateTokens = new Set<string>();
const pendingModalCleanups = new Map<string, () => void>();

let navTrail: NavTrailEntry[] = [];
let navTrailIndex = -1;

function hasWindow(): boolean {
  return typeof window !== 'undefined';
}

function generateNavId(): string {
  navIdCounter += 1;
  return `knx_nav_${Date.now()}_${navIdCounter}`;
}

function generateModalToken(modalId: string): string {
  modalCounter += 1;
  return `knx_modal_${modalId}_${Date.now()}_${modalCounter}`;
}

export function normalizeInternalUrl(rawUrl: string): string {
  try {
    const base = hasWindow() ? window.location.origin : 'https://kenax.local';
    const parsed = new URL(rawUrl, base);
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return rawUrl || '/';
  }
}

export function captureCurrentScrollPositions(): { scrollY: number; mainScrollTop: number } {
  if (!hasWindow()) return { scrollY: 0, mainScrollTop: 0 };
  const scrollY = Math.max(
    0,
    window.scrollY || window.pageYOffset || document.documentElement?.scrollTop || 0
  );
  const mainEl = typeof document !== 'undefined' ? document.querySelector('main') : null;
  const mainScrollTop = mainEl ? Math.max(0, mainEl.scrollTop || 0) : 0;
  return { scrollY, mainScrollTop };
}

function hydrateSnapshotsFromStorage(): void {
  if (!hasWindow() || snapshotMemoryCache.size > 0) return;
  try {
    const raw = window.sessionStorage?.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      Object.entries(parsed).forEach(([k, v]) => {
        if (v && typeof v === 'object') {
          snapshotMemoryCache.set(k, v as NavViewSnapshot);
        }
      });
    }
  } catch {}
}

function persistSnapshotsToStorage(): void {
  if (!hasWindow()) return;
  try {
    if (snapshotMemoryCache.size > MAX_SNAPSHOTS) {
      const sorted = Array.from(snapshotMemoryCache.entries()).sort(
        (a, b) => (a[1].updatedAt || 0) - (b[1].updatedAt || 0)
      );
      const excess = sorted.length - MAX_SNAPSHOTS;
      for (let i = 0; i < excess; i++) {
        snapshotMemoryCache.delete(sorted[i][0]);
      }
    }
    const obj: Record<string, NavViewSnapshot> = {};
    snapshotMemoryCache.forEach((v, k) => {
      obj[k] = v;
    });
    window.sessionStorage?.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(obj));
  } catch {}
}

let storageFlushHandle: number | null = null;
let storageFlushScheduled = false;

function scheduleDeferredSnapshotPersist(): void {
  if (!hasWindow() || storageFlushScheduled) return;
  storageFlushScheduled = true;
  const run = () => {
    storageFlushScheduled = false;
    storageFlushHandle = null;
    persistSnapshotsToStorage();
  };
  const w = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
  };
  if (typeof w.requestIdleCallback === 'function') {
    storageFlushHandle = w.requestIdleCallback(run, { timeout: 1500 });
  } else {
    storageFlushHandle = window.setTimeout(run, 300);
  }
}

export function saveNavViewSnapshot(
  navId: string | undefined | null,
  partial: Partial<NavViewSnapshot>,
  options?: { deferStorage?: boolean }
): void {
  const id = navId || activeNavId;
  if (!id) return;
  hydrateSnapshotsFromStorage();
  const prev = snapshotMemoryCache.get(id) || {};
  const next: NavViewSnapshot = {
    ...prev,
    ...partial,
    updatedAt: Date.now(),
  };
  snapshotMemoryCache.set(id, next);
  if (options?.deferStorage) {
    scheduleDeferredSnapshotPersist();
  } else {
    persistSnapshotsToStorage();
  }
}

export function loadNavViewSnapshot(navId?: string | null): NavViewSnapshot | null {
  const id = navId || getCurrentNavId();
  if (!id) return null;
  hydrateSnapshotsFromStorage();
  return snapshotMemoryCache.get(id) || null;
}

export function saveRouteStateFallback(routeKey: string, state: Record<string, any>): void {
  if (!routeKey) return;
  routeFallbackCache.set(routeKey, state);
  if (!hasWindow()) return;
  try {
    const raw = window.sessionStorage?.getItem(ROUTE_FALLBACK_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const next = parsed && typeof parsed === 'object' ? parsed : {};
    next[routeKey] = state;
    window.sessionStorage?.setItem(ROUTE_FALLBACK_STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

export function loadRouteStateFallback<T extends Record<string, any> = Record<string, any>>(
  routeKey: string
): T | null {
  if (!routeKey) return null;
  if (routeFallbackCache.has(routeKey)) {
    return (routeFallbackCache.get(routeKey) as T) || null;
  }
  if (!hasWindow()) return null;
  try {
    const raw = window.sessionStorage?.getItem(ROUTE_FALLBACK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed[routeKey]) {
      routeFallbackCache.set(routeKey, parsed[routeKey]);
      return parsed[routeKey] as T;
    }
  } catch {}
  return null;
}

export function clearRouteStateFallbacks(): void {
  routeFallbackCache.clear();
  if (!hasWindow()) return;
  try {
    window.sessionStorage?.removeItem(ROUTE_FALLBACK_STORAGE_KEY);
  } catch {}
}

export function getCurrentNavId(): string {
  if (!hasWindow()) return activeNavId;
  try {
    const state = window.history.state as KnxHistoryState | null;
    if (state && typeof state.__knxNavId === 'string' && state.__knxNavId) {
      activeNavId = state.__knxNavId;
      return activeNavId;
    }
  } catch {}
  return activeNavId;
}

export function ensureInitialHistoryId(routeKey = 'init'): string {
  installGlobalHistoryListeners();
  if (!hasWindow()) {
    if (!activeNavId) activeNavId = generateNavId();
    return activeNavId;
  }
  try {
    const state = (window.history.state || {}) as KnxHistoryState;
    if (typeof state.__knxNavId === 'string' && state.__knxNavId) {
      activeNavId = state.__knxNavId;
    } else {
      activeNavId = generateNavId();
      const currentUrl = normalizeInternalUrl(window.location.href);
      window.history.replaceState(
        { ...state, __knxNavId: activeNavId, __knxRoute: state.__knxRoute || routeKey },
        '',
        currentUrl
      );
    }
    if (navTrail.length === 0) {
      navTrail = [
        {
          navId: activeNavId,
          url: normalizeInternalUrl(window.location.href),
          routeKey: (window.history.state as KnxHistoryState | null)?.__knxRoute || routeKey,
        },
      ];
      navTrailIndex = 0;
    }
  } catch {}
  return activeNavId;
}

export function markPopStateRestoreActive(durationMs = 350): void {
  popStateRestoreUntil = Date.now() + durationMs;
}

export function isPopStateRestoreActive(): boolean {
  return Date.now() < popStateRestoreUntil;
}

export function restoreNavScroll(scrollY = 0, mainScrollTop = 0): void {
  if (!hasWindow()) return;
  const targetY = Math.max(0, Number(scrollY) || 0);
  const targetMainTop = Math.max(0, Number(mainScrollTop) || 0);

  const apply = () => {
    try {
      window.scrollTo({ top: targetY, left: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      window.scrollTo(0, targetY);
    }
    try {
      const mainEl = document.querySelector('main');
      if (mainEl) mainEl.scrollTop = targetMainTop;
    } catch {}
  };

  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(apply);
  } else {
    apply();
  }
  window.setTimeout(apply, 60);
  window.setTimeout(apply, 180);
}

export function pushNavHistory(
  nextUrl: string,
  options?: {
    routeKey?: string;
    extraState?: Record<string, any>;
    forcePush?: boolean;
    preserveScroll?: boolean;
    snapshotBeforeLeave?: Partial<NavViewSnapshot>;
  }
): string {
  installGlobalHistoryListeners();
  const prevNavId = ensureInitialHistoryId();
  const normalizedNext = normalizeInternalUrl(nextUrl);
  const currentNormalized = hasWindow() ? normalizeInternalUrl(window.location.href) : '/';

  // Always persist current page's scroll + optional caller snapshot before leaving
  const { scrollY, mainScrollTop } = captureCurrentScrollPositions();
  saveNavViewSnapshot(prevNavId, {
    scrollY,
    mainScrollTop,
    ...(options?.snapshotBeforeLeave || {}),
  });

  if (normalizedNext === currentNormalized && !options?.forcePush) {
    return prevNavId;
  }

  const nextNavId = generateNavId();
  activeNavId = nextNavId;

  // Any forward page navigation invalidates open modal stack tokens so unmount cleanup never pops the new route
  modalStack.length = 0;

  const routeKey = options?.routeKey || normalizedNext;
  if (hasWindow()) {
    try {
      const nextState: KnxHistoryState = {
        ...(options?.extraState || {}),
        __knxNavId: nextNavId,
        __knxRoute: routeKey,
      };
      delete nextState.__knxModalId;
      delete nextState.__knxModalDepth;
      window.history.pushState(nextState, '', normalizedNext);
    } catch {}
  }

  // Update in-session trail (truncate forward branch if any)
  if (navTrailIndex >= 0 && navTrailIndex < navTrail.length - 1) {
    navTrail = navTrail.slice(0, navTrailIndex + 1);
  }
  navTrail.push({ navId: nextNavId, url: normalizedNext, routeKey });
  navTrailIndex = navTrail.length - 1;

  if (!options?.preserveScroll && hasWindow() && !isPopStateRestoreActive()) {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      const mainEl = document.querySelector('main');
      if (mainEl) mainEl.scrollTop = 0;
    } catch {}
  }

  return nextNavId;
}

export function replaceNavHistory(
  nextUrl: string,
  options?: {
    routeKey?: string;
    extraState?: Record<string, any>;
    newNavId?: boolean;
    snapshotPatch?: Partial<NavViewSnapshot>;
  }
): string {
  installGlobalHistoryListeners();
  let navId = ensureInitialHistoryId();
  if (options?.newNavId) {
    navId = generateNavId();
    activeNavId = navId;
  }
  const normalizedNext = normalizeInternalUrl(nextUrl);
  const routeKey = options?.routeKey || normalizedNext;

  if (options?.snapshotPatch) {
    saveNavViewSnapshot(navId, options.snapshotPatch);
  }

  if (hasWindow()) {
    try {
      const prevState = (window.history.state || {}) as KnxHistoryState;
      const nextState: KnxHistoryState = {
        ...prevState,
        ...(options?.extraState || {}),
        __knxNavId: navId,
        __knxRoute: routeKey,
      };
      if (options?.newNavId) {
        delete nextState.__knxModalId;
        delete nextState.__knxModalDepth;
      }
      window.history.replaceState(nextState, '', normalizedNext);
    } catch {}
  }

  if (navTrailIndex >= 0 && navTrail[navTrailIndex]) {
    navTrail[navTrailIndex] = { navId, url: normalizedNext, routeKey };
  } else if (navTrail.length === 0) {
    navTrail = [{ navId, url: normalizedNext, routeKey }];
    navTrailIndex = 0;
  }

  return navId;
}

export function clearAdminSessionHistoryTrail(redirectUrl = '/'): void {
  clearRouteStateFallbacks();
  // Remove admin snapshots from memory & sessionStorage so back/forward cannot hydrate stale admin filters
  try {
    hydrateSnapshotsFromStorage();
    for (const [id, snap] of snapshotMemoryCache.entries()) {
      if (snap.tab || snap.view === 'admin-dashboard' || snap.view === 'admin') {
        snapshotMemoryCache.delete(id);
      }
    }
    persistSnapshotsToStorage();
  } catch {}

  const cleanUrl = normalizeInternalUrl(redirectUrl);
  const nextNavId = generateNavId();
  activeNavId = nextNavId;
  modalStack.length = 0;
  navTrail = [{ navId: nextNavId, url: cleanUrl, routeKey: 'home' }];
  navTrailIndex = 0;

  if (hasWindow()) {
    try {
      window.history.replaceState(
        {
          __knxNavId: nextNavId,
          __knxRoute: 'home',
          __knxLoggedOutAt: Date.now(),
        },
        '',
        cleanUrl
      );
    } catch {}
  }
}

export function getInAppTrailDepth(): number {
  return Math.max(0, navTrailIndex);
}

export function getPreviousInAppTrailEntry(): NavTrailEntry | null {
  if (navTrailIndex <= 0) return null;
  return navTrail[navTrailIndex - 1] || null;
}

/**
 * Navigates back via native browser history ONLY when we know the previous entry
 * in this session's trail satisfies `parentMatches`; otherwise executes `fallbackNavigate`
 * (e.g. when user opened a detail link directly or refreshed on a deep link).
 */
export function navigateBackOrFallback(
  parentMatches: (prevEntry: NavTrailEntry) => boolean,
  fallbackNavigate: () => void
): void {
  const prev = getPreviousInAppTrailEntry();
  if (prev && parentMatches(prev) && hasWindow()) {
    window.history.back();
    return;
  }
  fallbackNavigate();
}

function handleCapturePopState(event: PopStateEvent): void {
  // 1. Absorb synthetic popstate triggered when closing a modal via UI button / backdrop
  if (pendingProgrammaticModalPops > 0) {
    pendingProgrammaticModalPops -= 1;
    event.stopImmediatePropagation();
    return;
  }

  const incomingState = (event.state || null) as KnxHistoryState | null;
  const incomingModalId = incomingState?.__knxModalId;

  // 2. If a modal is open on top of the LIFO stack and was just popped by Browser Back,
  //    close ONLY that top modal and suppress page-level route handlers completely.
  if (modalStack.length > 0) {
    const top = modalStack[modalStack.length - 1];
    if (incomingModalId !== top.token) {
      modalStack.pop();
      closedByPopStateTokens.add(top.token);
      event.stopImmediatePropagation();
      try {
        top.onClose();
      } catch {}
      return;
    }
  }

  // 3. Regular page Back / Forward transition:
  markPopStateRestoreActive(400);

  // Sync active navId and in-session trail index
  const targetNavId = incomingState?.__knxNavId;
  if (typeof targetNavId === 'string' && targetNavId) {
    activeNavId = targetNavId;
    const idx = navTrail.findIndex((e) => e.navId === targetNavId);
    if (idx >= 0) {
      navTrailIndex = idx;
    }
  } else {
    // Fallback URL matching when popping to an initial entry created before navId existed
    const currentUrl = hasWindow() ? normalizeInternalUrl(window.location.href) : '/';
    const idx = navTrail.findIndex((e) => e.url === currentUrl);
    if (idx >= 0) {
      navTrailIndex = idx;
      activeNavId = navTrail[idx].navId;
    }
  }

  // Clear any orphaned modal entries if user jumped across multiple history entries
  if (!incomingModalId && modalStack.length > 0) {
    while (modalStack.length > 0) {
      const orphaned = modalStack.pop()!;
      closedByPopStateTokens.add(orphaned.token);
      try {
        orphaned.onClose();
      } catch {}
    }
  }
}

function handlePassiveScrollCapture(event?: Event): void {
  if (!hasWindow() || isPopStateRestoreActive()) return;
  // Ignore horizontal sliders, dropdowns, and inner scrollable strips so they never trigger scroll snapshot timers
  const target = event?.target;
  if (
    target &&
    target !== window &&
    target !== document &&
    target !== document.documentElement &&
    target !== document.body &&
    !(target instanceof HTMLElement && target.hasAttribute('data-admin-main-scroll'))
  ) {
    return;
  }
  const currentId = getCurrentNavId();
  if (!currentId) return;
  if (scrollSaveTimer !== null) {
    window.clearTimeout(scrollSaveTimer);
  }
  scrollSaveTimer = window.setTimeout(() => {
    scrollSaveTimer = null;
    if (isPopStateRestoreActive()) return;
    const { scrollY, mainScrollTop } = captureCurrentScrollPositions();
    saveNavViewSnapshot(currentId, { scrollY, mainScrollTop }, { deferStorage: true });
  }, 400);
}

function handlePageHideFlush(): void {
  if (storageFlushScheduled) {
    storageFlushScheduled = false;
    if (storageFlushHandle !== null) {
      const w = window as unknown as { cancelIdleCallback?: (id: number) => void };
      if (typeof w.cancelIdleCallback === 'function') {
        try {
          w.cancelIdleCallback(storageFlushHandle);
        } catch {}
      } else {
        window.clearTimeout(storageFlushHandle);
      }
      storageFlushHandle = null;
    }
    persistSnapshotsToStorage();
  }
}

export function installGlobalHistoryListeners(): void {
  if (listenersInstalled || !hasWindow()) return;
  listenersInstalled = true;
  window.addEventListener('popstate', handleCapturePopState, true);
  window.addEventListener('scroll', handlePassiveScrollCapture, { passive: true, capture: true });
  window.addEventListener('pagehide', handlePageHideFlush, { passive: true });
}

export function mountHistoryModalToken(
  modalId: string,
  onClose: () => void,
  existingToken?: string | null
): string {
  installGlobalHistoryListeners();
  if (!hasWindow()) return existingToken || generateModalToken(modalId);

  const alreadyInStack = existingToken ? modalStack.some((m) => m.token === existingToken) : false;
  if (alreadyInStack && existingToken) {
    const existing = modalStack.find((m) => m.token === existingToken);
    if (existing) existing.onClose = onClose;
    return existingToken;
  }

  const token = generateModalToken(modalId);
  const baseNavId = ensureInitialHistoryId();
  modalStack.push({
    token,
    modalId,
    onClose,
  });
  try {
    const currentState = (window.history.state || {}) as KnxHistoryState;
    const currentUrl = normalizeInternalUrl(window.location.href);
    window.history.pushState(
      {
        ...currentState,
        __knxNavId: baseNavId,
        __knxModalId: token,
        __knxModalDepth: modalStack.length,
      },
      '',
      currentUrl
    );
  } catch {}
  return token;
}

export function unmountHistoryModalToken(closingToken: string): void {
  const idx = modalStack.findIndex((m) => m.token === closingToken);
  if (idx >= 0) {
    modalStack.splice(idx, 1);
  }

  if (closedByPopStateTokens.has(closingToken)) {
    closedByPopStateTokens.delete(closingToken);
    return;
  }

  if (hasWindow()) {
    try {
      const topState = window.history.state as KnxHistoryState | null;
      if (topState?.__knxModalId === closingToken) {
        pendingProgrammaticModalPops += 1;
        window.history.back();
      }
    } catch {}
  }
}

/**
 * Registers a modal/drawer/preview with the browser history LIFO stack so that:
 * - Pressing Android/Browser Back closes ONLY the topmost open modal/drawer without leaving the page.
 * - Closing via UI `✕`, backdrop click, or submit cleanly pops the dummy modal entry.
 * - Immune to React 18/19 StrictMode double-mount effects.
 */
export function useHistoryModal(
  isOpen: boolean,
  onClose: () => void,
  modalId: string
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const activeTokenRef = useRef<string | null>(null);

  useEffect(() => {
    installGlobalHistoryListeners();
    if (!isOpen || !hasWindow()) return;

    // Cancel pending microtask cleanup if React StrictMode remounted immediately
    const pendingCancel = pendingModalCleanups.get(modalId);
    if (pendingCancel) {
      pendingCancel();
      pendingModalCleanups.delete(modalId);
    }

    activeTokenRef.current = mountHistoryModalToken(
      modalId,
      () => onCloseRef.current(),
      activeTokenRef.current
    );

    return () => {
      const closingToken = activeTokenRef.current;
      if (!closingToken) return;

      let cancelled = false;
      pendingModalCleanups.set(modalId, () => {
        cancelled = true;
      });

      queueMicrotask(() => {
        pendingModalCleanups.delete(modalId);
        if (cancelled) return;

        activeTokenRef.current = null;
        unmountHistoryModalToken(closingToken);
      });
    };
  }, [isOpen, modalId]);
}

export interface BuildStorefrontUrlOptions {
  productId?: string | null;
  lpSlug?: string | null;
  tag?: string | null;
  productSlug?: string | null;
  category?: string | null;
  subcategory?: string | null;
  subSubcategory?: string | null;
  searchQuery?: string | null;
  policySlug?: string | null;
  authTab?: 'login' | 'register';
  tab?: string | null;
}

function cleanRouteSlug(raw?: string | null, fallback = 'item'): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/['"`’‘“”]+/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\u0980-\u09FF\s-]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) return fallback;
  return cleaned.slice(0, 96).replace(/-+$/g, '') || fallback;
}

export function buildStorefrontUrl(
  currentHref: string,
  targetView: string,
  opts?: BuildStorefrontUrlOptions
): string {
  const url = new URL(currentHref || '/', 'https://kenax.local');
  const lowerView = (targetView || 'home').trim();

  // Clear cross-route query params cleanly (preserving UTM/click IDs)
  const staleKeys = [
    'view',
    'product',
    'p',
    'id',
    'lp',
    'landing',
    'offer',
    'tag',
    'cat',
    'category',
    'sub',
    'subcategory',
    'subsub',
    'q',
    'policy',
    'slug',
    'tab',
    'orderId',
    'orderMode',
    'lpId',
    'lpTab',
    'ptab',
    'customer',
    'brand',
    'section',
    'portal',
  ];
  staleKeys.forEach((k) => url.searchParams.delete(k));
  const preservedQs = url.searchParams.toString();
  const withQs = (path: string) => `${path}${preservedQs ? `?${preservedQs}` : ''}`;

  if (lowerView === 'order-success') {
    return '/order-success';
  }
  if (lowerView === 'home') {
    return withQs('/');
  }
  if (lowerView === 'product') {
    const slug = opts?.productSlug
      ? cleanRouteSlug(opts.productSlug, 'product')
      : opts?.productId
        ? cleanRouteSlug(opts.productId, 'product')
        : '';
    return slug ? withQs(`/product/${encodeURIComponent(slug)}`) : withQs('/');
  }
  if (lowerView === 'landing-page' || lowerView === 'lp') {
    if (opts?.lpSlug) {
      return withQs(`/lp/${encodeURIComponent(opts.lpSlug)}`);
    }
    return withQs('/');
  }
  if (lowerView.startsWith('tag:')) {
    const tagVal = opts?.tag || lowerView.replace(/^tag:/i, '').trim();
    if (tagVal) url.searchParams.set('tag', tagVal);
    return `/${url.searchParams.toString() ? `?${url.searchParams.toString()}` : ''}`;
  }
  if (lowerView === 'shop') {
    if (opts?.subcategory && opts.subcategory !== 'All') {
      url.searchParams.set('sub', opts.subcategory);
    }
    if (opts?.subSubcategory && opts.subSubcategory !== 'All') {
      url.searchParams.set('subsub', opts.subSubcategory);
    }
    if (opts?.searchQuery && opts.searchQuery.trim()) {
      url.searchParams.set('q', opts.searchQuery.trim());
    }
    const qs = url.searchParams.toString();
    if (opts?.category && opts.category !== 'All') {
      const catSlug = cleanRouteSlug(opts.category, 'category');
      return `/category/${encodeURIComponent(catSlug)}${qs ? `?${qs}` : ''}`;
    }
    return `/shop${qs ? `?${qs}` : ''}`;
  }
  if (lowerView === 'auth' || lowerView === 'login' || lowerView === 'register') {
    const mode = opts?.authTab === 'register' || lowerView === 'register' ? 'register' : 'login';
    return withQs(`/${mode}`);
  }
  if (lowerView === 'cart') {
    return withQs('/cart');
  }
  if (lowerView === 'checkout') {
    return withQs('/checkout');
  }
  if (lowerView === 'track' || lowerView === 'track-order') {
    return withQs('/track');
  }
  if (lowerView === 'about') {
    return withQs('/about');
  }
  if (lowerView === 'contact') {
    return withQs('/contact');
  }
  if (
    lowerView === 'policy' ||
    lowerView === 'policies' ||
    lowerView === 'return' ||
    lowerView === 'exchange' ||
    lowerView === 'privacy' ||
    lowerView === 'terms' ||
    lowerView === 'refund' ||
    lowerView === 'faq' ||
    lowerView === 'help'
  ) {
    const slug =
      opts?.policySlug ||
      (lowerView === 'policy' || lowerView === 'policies'
        ? 'return'
        : lowerView === 'help'
          ? 'faq'
          : lowerView);
    return withQs(`/policy/${encodeURIComponent(slug)}`);
  }
  if (lowerView === 'customer-dashboard') {
    if (opts?.tab && opts.tab !== 'orders') {
      url.searchParams.set('tab', opts.tab);
    }
    const qs = url.searchParams.toString();
    return `/account${qs ? `?${qs}` : ''}`;
  }
  if (lowerView === 'admin' || lowerView === 'admin-dashboard') {
    const adminTab = String(opts?.tab || '').trim().toLowerCase();
    return adminTab && adminTab !== 'overview'
      ? `/admin/${encodeURIComponent(adminTab)}`
      : '/admin';
  }
  url.searchParams.set('view', lowerView);
  if (opts?.tab) {
    url.searchParams.set('tab', opts.tab);
  }
  return `/?${url.searchParams.toString()}`;
}

/**
 * Test-only reset helper so Node tests can verify clean state across test cases.
 */
export function __resetNavigationHistoryForTests(): void {
  navIdCounter = 0;
  modalCounter = 0;
  activeNavId = '';
  popStateRestoreUntil = 0;
  listenersInstalled = false;
  pendingProgrammaticModalPops = 0;
  snapshotMemoryCache.clear();
  routeFallbackCache.clear();
  modalStack.length = 0;
  closedByPopStateTokens.clear();
  pendingModalCleanups.clear();
  navTrail = [];
  navTrailIndex = -1;
}

export function __getNavigationDebugState() {
  return {
    activeNavId,
    modalStackCount: modalStack.length,
    modalIds: modalStack.map((m) => m.modalId),
    navTrail: [...navTrail],
    navTrailIndex,
    pendingProgrammaticModalPops,
  };
}
