import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withTimeout } from '../src/lib/firebase.ts';
import {
  evaluateOrderProtectionOnServer,
  recordInvalidCheckoutAttemptOnServer,
} from '../src/lib/orderProtectionClient.ts';
import {
  detectCustomerPublicIp,
  getCachedCustomerPublicIp,
} from '../src/utils/ipBlockSystem.ts';
import { verifyTurnstileToken } from '../src/components/TurnstileWidget.tsx';

const ROOT = process.cwd();
const readSrc = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

async function main() {
  console.log('Running Guest COD Checkout Hang & Order Create Fix verification...');

  // 1. withTimeout resolves fast promises and rejects hanging promises cleanly
  {
    const fast = await withTimeout(Promise.resolve('KB-404401'), 500, 'Fast op');
    assert.equal(fast, 'KB-404401');

    let rejected = false;
    try {
      await withTimeout(new Promise<string>(() => {}), 40, 'Stalled Firestore op');
    } catch (err: any) {
      rejected = true;
      assert.match(err?.message || '', /Stalled Firestore op timed out after 40ms/);
    }
    assert.equal(rejected, true, 'withTimeout must reject stalled promises instead of hanging');
    console.log('  PASS 1: withTimeout resolves fast ops and fails stalled promises cleanly');
  }

  // 2. Order Protection endpoints must fail-open on slow/stalled/HTML responses using AbortController
  {
    const originalFetch = globalThis.fetch;
    try {
      // Case A: Non-JSON HTML fallback (e.g. Firebase Hosting rewrite) -> fail-open null immediately
      globalThis.fetch = (async () =>
        new Response('<!doctype html><html></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })) as typeof fetch;

      const htmlEval = await evaluateOrderProtectionOnServer({
        phone: '01711223344',
        customerName: 'Guest Test',
        fullAddress: 'House 10, Road 5, Dhanmondi, Dhaka',
      });
      assert.equal(htmlEval, null, 'HTML rewrite response must fail-open to null');

      // Case B: Hanging fetch -> aborts cleanly via signal without hanging checkout
      let abortFired = false;
      globalThis.fetch = ((_: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            abortFired = true;
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })) as typeof fetch;

      const start = Date.now();
      const stalledEval = await evaluateOrderProtectionOnServer({
        phone: '01711223344',
      });
      const elapsed = Date.now() - start;
      assert.equal(stalledEval, null, 'Stalled Order Protection call must fail-open to null');
      assert.equal(abortFired, true, 'evaluateOrderProtectionOnServer must pass and trigger AbortSignal');
      assert.ok(elapsed < 2500, `Expected aborted eval under 2500ms, got ${elapsed}ms`);

      await recordInvalidCheckoutAttemptOnServer({
        phone: '017',
        reason: 'invalid_phone',
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
    console.log('  PASS 2: Order Protection calls fail-open with AbortController on HTML/hanging responses');
  }

  // 3. detectCustomerPublicIp respects short AbortController timeouts & populates getCachedCustomerPublicIp
  {
    const originalFetch = globalThis.fetch;
    try {
      // Simulate server returning private IP, then ipify returning public IP
      let callCount = 0;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        callCount += 1;
        const url = String(input);
        if (url.includes('/api/ip-management/client-ip')) {
          return new Response(JSON.stringify({ clientIp: '127.0.0.1' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ ip: '103.10.20.30' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const ip = await detectCustomerPublicIp(true);
      assert.equal(ip, '103.10.20.30');
      assert.equal(getCachedCustomerPublicIp(), '103.10.20.30');
      assert.equal(callCount, 2);

      // Simulate hanging IP endpoints -> resolves '' cleanly in bounded time
      globalThis.fetch = ((_: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })) as typeof fetch;

      const start = Date.now();
      const emptyIp = await detectCustomerPublicIp(true);
      const elapsed = Date.now() - start;
      assert.equal(emptyIp, '');
      assert.ok(elapsed < 2500, `IP timeout took too long: ${elapsed}ms`);
    } finally {
      globalThis.fetch = originalFetch;
    }
    console.log('  PASS 3: detectCustomerPublicIp caches public IP and bounds hanging lookups under 2.5s');
  }

  // 4. verifyTurnstileToken fails cleanly when verification hangs
  {
    const originalFetch = globalThis.fetch;
    try {
      let aborted = false;
      globalThis.fetch = ((_: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            aborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })) as typeof fetch;

      const res = await verifyTurnstileToken('test-token');
      assert.equal(res.ok, false);
      assert.equal(aborted, true, 'verifyTurnstileToken must abort hanging requests');
    } finally {
      globalThis.fetch = originalFetch;
    }
    console.log('  PASS 4: verifyTurnstileToken aborts hanging verification requests');
  }

  // 5. Structural verification of src/lib/firebase.ts order-first architecture
  {
    const firebaseSrc = readSrc('src/lib/firebase.ts');
    const txFnStart = firebaseSrc.indexOf('export async function createOrderTransactionallyInDB');
    const txFnEnd = firebaseSrc.indexOf('async function runPostOrderSaveEffects');
    const txFnBody = firebaseSrc.slice(txFnStart, txFnEnd);

    assert.ok(
      txFnBody.includes('resolveOrderCustomerIdSync(orderInput)'),
      'createOrderTransactionallyInDB must resolve customerId synchronously before writing order'
    );
    assert.ok(
      !txFnBody.includes('await ensureCustomerForOrderBeforeWrite'),
      'createOrderTransactionallyInDB must NOT await ensureCustomerForOrderBeforeWrite before order creation'
    );
    assert.ok(
      txFnBody.includes('withTimeout(\n      runTransaction'),
      'createOrderTransactionallyInDB must bound runTransaction with withTimeout'
    );
    assert.ok(
      txFnBody.includes('rawCurrent + 1'),
      'orderCounter transaction must increment existing integer counter strictly by +1 to satisfy firestore.rules'
    );
    assert.ok(
      txFnBody.includes('Order direct save'),
      'createOrderTransactionallyInDB must include a bounded direct order save fallback if counter transaction stalls'
    );
    assert.ok(
      txFnBody.includes('runPostOrderSaveEffects(confirmedOrder, nowIso, { ensureCustomer: true })'),
      'createOrderTransactionallyInDB must trigger customer upsert in non-blocking post-order effects'
    );

    const postEffectsEnd = firebaseSrc.indexOf('export async function saveOrderToDB');
    const postEffectsBody = firebaseSrc.slice(txFnEnd, postEffectsEnd);
    assert.ok(
      postEffectsBody.includes('ensureCustomerForOrderBeforeWrite(order, nowIso).catch'),
      'runPostOrderSaveEffects must run customer upsert non-blockingly'
    );
    console.log('  PASS 5: firebase.ts creates order first without blocking on customer/network sync');
  }

  // 6. Structural verification of CheckoutModal, ProductLandingPageView, and App.tsx
  {
    const checkoutSrc = readSrc('src/components/CheckoutModal.tsx');
    const lpSrc = readSrc('src/components/ProductLandingPageView.tsx');
    const appSrc = readSrc('src/App.tsx');

    // CheckoutModal: must NOT await syncGuestCustomerViaServer before onOrderPlaced
    const preOrderBlockStart = checkoutSrc.indexOf('if (!finalCustomerId) {');
    const preOrderBlockEnd = checkoutSrc.indexOf('const effectiveReceivingNumber');
    const preOrderBlock = checkoutSrc.slice(preOrderBlockStart, preOrderBlockEnd);
    assert.ok(
      !preOrderBlock.includes('syncGuestCustomerViaServer'),
      'CheckoutModal must NOT await syncGuestCustomerViaServer before calling onOrderPlaced'
    );
    assert.ok(
      checkoutSrc.includes('syncGuestCustomerViaServer({'),
      'CheckoutModal must still call syncGuestCustomerViaServer non-blockingly after order succeeds'
    );

    // Neither CheckoutModal nor LandingPage debounce should await detectCustomerPublicIp before saving abandoned lead
    const modalDebounceStart = checkoutSrc.indexOf('Quietly capture abandoned/partial Store Checkout leads');
    const modalDebounceEnd = checkoutSrc.indexOf('useEffect(() => {', modalDebounceStart + 60);
    const modalDebounceBlock = checkoutSrc.slice(modalDebounceStart, modalDebounceEnd);
    assert.ok(
      !modalDebounceBlock.includes('await detectCustomerPublicIp'),
      'CheckoutModal incomplete lead capture must not block on detectCustomerPublicIp'
    );

    const lpDebounceStart = lpSrc.indexOf('const timer = window.setTimeout(() => {');
    const lpDebounceEnd = lpSrc.indexOf('return () => window.clearTimeout(timer);', lpDebounceStart);
    const lpDebounceBlock = lpSrc.slice(lpDebounceStart, lpDebounceEnd);
    assert.ok(
      !lpDebounceBlock.includes('await detectCustomerPublicIp'),
      'ProductLandingPageView incomplete lead capture must not block on detectCustomerPublicIp'
    );
    assert.ok(
      lpDebounceBlock.includes('incompleteSessionRef.current.hasCaptured = true;'),
      'ProductLandingPageView must set hasCaptured=true when capturing abandoned lead'
    );

    // App.tsx: handleOrderPlaced creates order first, validates id !== 'KB-PENDING', clears cart outside setCart updater, does not await updateCartActivityStatusInDB
    const orderHandlerStart = appSrc.indexOf('const handleOrderPlaced = async (incomingOrder: Order): Promise<Order> => {');
    const orderHandlerEnd = appSrc.indexOf('const handleCustomerLogout = () => {');
    const orderHandlerBody = appSrc.slice(orderHandlerStart, orderHandlerEnd);

    const createIdx = orderHandlerBody.indexOf('const newOrder = await createOrderTransactionallyInDB(preparedOrder, \'KB\');');
    const clearCheckoutIdx = orderHandlerBody.indexOf('setCheckoutItems([]);');
    const clearCartIdx = orderHandlerBody.indexOf('setCart(remainingCart);');
    const pixelIdx = orderHandlerBody.indexOf('trackPixelPurchase(newOrder, siteSettings);');

    assert.ok(createIdx > 0, 'handleOrderPlaced must call createOrderTransactionallyInDB');
    assert.ok(clearCheckoutIdx > createIdx, 'checkoutItems must be cleared strictly AFTER order create succeeds');
    assert.ok(clearCartIdx > createIdx, 'cart must be cleared strictly AFTER order create succeeds');
    assert.ok(pixelIdx > createIdx, 'Meta Purchase pixel must fire strictly AFTER order create succeeds');
    assert.ok(
      orderHandlerBody.includes("newOrder.id === 'KB-PENDING'"),
      'handleOrderPlaced must verify confirmed order id before clearing cart'
    );
    assert.ok(
      !orderHandlerBody.includes('await updateCartActivityStatusInDB'),
      'handleOrderPlaced must NOT await updateCartActivityStatusInDB before returning confirmed order'
    );
    assert.ok(
      appSrc.includes('kenax_pending_checkout_items'),
      'App.tsx must persist checkoutItems in sessionStorage during active /checkout sessions'
    );
    console.log('  PASS 6: CheckoutModal, LandingPage, and App.tsx order-first & cart-safe flows verified');
  }

  console.log('\nALL GUEST COD CHECKOUT HANG & ORDER CREATE FIX CHECKS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
