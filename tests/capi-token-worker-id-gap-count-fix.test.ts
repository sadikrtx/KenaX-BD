import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handleAdminApiRequest } from '../cloudflare-worker/admin-api-routes.js';
import { buildOrderIdGapReport } from '../src/utils/orderIntegrityAudit.ts';
import type { Order, StockLog, IncompleteOrderRecord, CartActivity, ActivityLog } from '../src/types/index.ts';

function createMockKv() {
  const store = new Map<string, string>();
  let simulateReadLag = false;
  return {
    setReadLag(flag: boolean) {
      simulateReadLag = flag;
    },
    dump() {
      return Array.from(store.entries());
    },
    async get(key: string, opts?: { type?: string }) {
      if (simulateReadLag && (key.includes('meta_ads_secret') || key.includes('meta_ads_meta'))) {
        return null;
      }
      const val = store.get(key);
      if (val === undefined) return null;
      if (opts?.type === 'json') return JSON.parse(val);
      return val;
    },
    async put(key: string, value: string) {
      store.set(key, String(value));
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

async function runTests() {
  console.log('--- Running Prompt 36: CAPI Token Worker + ID Gap Consistency Tests ---');

  // 1. Worker capi-token -> KV lag -> status & capi-event still work via in-isolate encrypted cache -> revoke-key clears
  {
    const kv = createMockKv();
    const adminToken = 'test-admin-secret-token-36';
    const workerEnv = {
      ADMIN_API_TOKEN: adminToken,
      INTEGRATIONS_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      INTEGRATIONS_KV: kv,
    };
    const metaGraphCalls: Array<{ url: string; method: string; auth: string; body?: string }> = [];
    const mockFetch = async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      metaGraphCalls.push({
        url: String(url),
        method: String(init.method || 'GET'),
        auth: headers.get('Authorization') || '',
        body: init.body ? String(init.body) : undefined,
      });
      if (String(url).includes('/events')) {
        return new Response(JSON.stringify({ events_received: 1 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ id: '1860090335274653', name: 'KenaX Pixel' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    // Unauthenticated save must return 401
    const unauthRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'EAA_TEST_UNAUTH_TOKEN_123456', pixelId: '1860090335274653' }),
      }),
      workerEnv,
      mockFetch as any
    );
    assert.equal(unauthRes?.status, 401, 'Unauthorized capi-token save must return 401');

    // Authorized save in TEST env stores encrypted secret (never plaintext) + updates in-isolate cache
    const rawTestToken = 'EAA_TEST_SAVED_SECRET_TOKEN_9876';
    const saveRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ token: rawTestToken, pixelId: '1860090335274653' }),
      }),
      workerEnv,
      mockFetch as any
    );
    assert.equal(saveRes?.status, 200);
    const saveJson = await saveRes!.json();
    assert.equal(saveJson.ok, true);
    assert.equal(saveJson.configured, true);
    assert.equal(saveJson.verified, true);
    assert.equal(saveJson.status, 'connected');
    assert.equal(saveJson.last4, '9876');
    assert.ok(typeof saveJson.updatedAt === 'string' && saveJson.updatedAt.length > 0);
    assert.ok(!kv.dump().some(([, v]) => v.includes(rawTestToken)), 'KV must never store plaintext CAPI token');

    // Simulate Cloudflare KV eventual-consistency lag (reads return null right after write)
    kv.setReadLag(true);

    const statusDuringLagRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/meta/status', { method: 'GET' }),
      workerEnv,
      mockFetch as any
    );
    const statusDuringLag = await statusDuringLagRes!.json();
    assert.equal(statusDuringLag.configured, true, 'GET /api/meta/status must NOT report token-not-set during KV lag');
    assert.equal(statusDuringLag.last4, '9876');

    // Immediate CAPI event MUST use cached encrypted secret and succeed
    const eventDuringLagRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: {
            event_name: 'Purchase',
            event_id: 'KB-LAG-TEST-01',
            custom_data: { value: 1250, currency: 'BDT', content_ids: ['SKU-001'] },
          },
          pixelId: '1860090335274653',
          test_event_code: 'TEST999',
        }),
      }),
      workerEnv,
      mockFetch as any
    );
    const eventDuringLag = await eventDuringLagRes!.json();
    assert.equal(eventDuringLagRes?.status, 200);
    assert.equal(eventDuringLag.ok, true, 'capi-event must succeed immediately after token save even during KV lag');

    // Env isolation: production must NOT read test cached token
    const prodStatusRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/production/api/meta/status', { method: 'GET' }),
      workerEnv,
      mockFetch as any
    );
    const prodStatus = await prodStatusRes!.json();
    assert.equal(prodStatus.configured, false, 'Production must stay isolated from test cached token');

    // Revoke key endpoint (DELETE) requires auth and clears both KV and in-isolate cache
    kv.setReadLag(false);
    const unauthRevokeRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/revoke-key', {
        method: 'DELETE',
      }),
      workerEnv,
      mockFetch as any
    );
    assert.equal(unauthRevokeRes?.status, 401, 'Unauthorized revoke-key must return 401');

    const revokeRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/revoke-key', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      workerEnv,
      mockFetch as any
    );
    assert.equal(revokeRes?.status, 200);
    const revokeJson = await revokeRes!.json();
    assert.equal(revokeJson.ok, true);
    assert.equal(revokeJson.revoked, true);

    const statusAfterRevoke = await (
      await handleAdminApiRequest(
        new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/meta/status', { method: 'GET' }),
        workerEnv,
        mockFetch as any
      )
    )!.json();
    assert.equal(statusAfterRevoke.configured, false, 'Status must be not configured immediately after revoke');

    const eventAfterRevoke = await (
      await handleAdminApiRequest(
        new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            event: {
              event_name: 'Purchase',
              event_id: 'KB-AFTER-REVOKE-01',
              custom_data: { value: 900, currency: 'BDT', content_ids: ['SKU-002'] },
            },
          }),
        }),
        workerEnv,
        mockFetch as any
      )
    )!.json();
    assert.equal(eventAfterRevoke.ok, false);
    assert.equal(eventAfterRevoke.error, 'capi_token_not_configured');
    console.log('✓ Test 1 passed: Worker capi-token, KV-lag cache, env isolation, and revoke-key');
  }

  // 2. Worker kv_binding_missing guard stays intact
  {
    const res = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-admin-no-kv-token-36' },
        body: JSON.stringify({ token: 'EAA_NO_KV_TOKEN_123456', pixelId: '1860090335274653' }),
      }),
      { ADMIN_API_TOKEN: 'test-admin-no-kv-token-36', INTEGRATIONS_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef' },
      fetch
    );
    assert.equal(res?.status, 503);
    const json = await res!.json();
    assert.equal(json.error, 'kv_binding_missing');
    console.log('✓ Test 2 passed: Worker still returns 503 kv_binding_missing when KV unbound');
  }

  // 3. ID Gap Report anchors strictly to real (non-test) orders, skips test logs, exposes unified counts
  {
    const orders: Order[] = [
      { id: 'KB-404100', siteOrderNumber: 'KB-404100', customerName: 'Real A', isTest: false } as Order,
      { id: 'KB-404103', siteOrderNumber: 'KB-404103', customerName: 'Real B', isTest: false } as Order,
      // Test order far above real sequence must NOT inflate min/max range
      { id: 'KB-404500', siteOrderNumber: 'KB-404500', customerName: 'Test Order', isTest: true, isTestOrder: true } as any,
    ];
    const stockLogs: StockLog[] = [
      // Real reference to missing in-range order KB-404101
      { id: 'st-1', orderId: 'KB-404101', productName: 'Shoe', quantityChanged: -1, movementType: 'order_reserved' } as StockLog,
      // Test-marked reference to KB-404102 must be ignored
      { id: 'st-2', orderId: 'KB-404102', reason: 'test order reserved', quantityChanged: -1 } as any,
      // Reference to known test order KB-404500 must be ignored
      { id: 'st-3', orderId: 'KB-404500', productName: 'Shoe', quantityChanged: -1 } as StockLog,
      // Stray out-of-range real reference KB-404999 must NOT inflate maxOrderId
      { id: 'st-4', orderId: 'KB-404999', productName: 'Hat', quantityChanged: -1 } as StockLog,
    ];
    const incompleteOrders: IncompleteOrderRecord[] = [
      { id: 'inc-test', convertedOrderId: 'KB-404102', isTest: true } as any,
    ];
    const cartActivities: CartActivity[] = [
      { id: 'cart-test', notes: 'test order KB-404102' } as any,
    ];
    const activityLogs: ActivityLog[] = [
      { id: 'act-test', targetId: 'KB-404102', details: 'টেস্ট অর্ডার তৈরি' } as any,
    ];

    const report = buildOrderIdGapReport({
      orders,
      stockLogs,
      incompleteOrders,
      cartActivities,
      activityLogs,
    });

    assert.equal(report.minOrderId, 'KB-404100', 'minOrderId must anchor to real orders only');
    assert.equal(report.maxOrderId, 'KB-404103', 'maxOrderId must NOT inflate from test order KB-404500 or log KB-404999');
    assert.equal(report.existingKbOrderCount, 2, 'Only real KB orders counted');
    assert.equal(report.missingCount, 2, 'In-range missing: KB-404101, KB-404102');
    assert.equal(report.missingWithReferencesCount, 1, 'Only KB-404101 has a non-test reference');
    assert.equal(report.otherMissingReferencedIds.length, 1, 'Only KB-404999 is non-test out-of-range referenced');
    assert.equal(report.totalMissingCount, 3, 'Unified total missing = 2 in-range + 1 out-of-range');
    assert.equal(report.totalReferencedCount, 2, 'Unified total referenced = 1 in-range + 1 out-of-range');
    console.log('✓ Test 3 passed: ID Gap anchors to real orders, ignores test records, unified counts match');
  }

  // 4. Static audits for AdminFacebookAds, IntegrationSetupModal, and AdminOrders
  {
    const fbSrc = fs.readFileSync(path.resolve('src/components/admin/AdminFacebookAds.tsx'), 'utf8');
    assert.ok(!fbSrc.includes('savedHasToken ? stat.serverCount : 0'), 'Table must not zero confirmed serverCount when status poll lags');
    assert.ok(!fbSrc.includes('if (!savedHasToken) {\n        bucket.serverCount = 0;'), 'perEventStats must not zero confirmed serverCount');
    assert.ok(!fbSrc.includes("isSavedSet && res.verified !== false ? 'connected' : 'not_configured'"), 'Saved token must never be marked not_configured');
    assert.ok(!fbSrc.includes("next.configured && next.verified !== false ? 'connected' : 'not_configured'"), 'Key modal save must never mark saved token as not_configured');
    assert.ok(!fbSrc.includes('fetchIntegrationsSummary'), 'AdminFacebookAds must not call 404ing fetchIntegrationsSummary');

    const modalSrc = fs.readFileSync(path.resolve('src/components/admin/integrations/IntegrationSetupModal.tsx'), 'utf8');
    assert.ok(!modalSrc.includes("isSet && tokenRes.verified !== false ? 'connected' : 'not_configured'"), 'IntegrationSetupModal must mark saved unverified token as partial');

    const ordersSrc = fs.readFileSync(path.resolve('src/components/admin/AdminOrders.tsx'), 'utf8');
    assert.ok(!ordersSrc.includes('gapReport.missingCount'), 'AdminOrders must use unified gapReport.totalMissingCount everywhere');
    assert.ok(!ordersSrc.includes('gapReport.missingWithReferencesCount'), 'AdminOrders must use unified gapReport.totalReferencedCount everywhere');
    assert.ok(ordersSrc.includes('gapReport.totalMissingCount') && ordersSrc.includes('gapReport.totalReferencedCount'), 'AdminOrders must display unified totalMissingCount and totalReferencedCount');
    console.log('✓ Test 4 passed: Static audit clean across AdminFacebookAds, IntegrationSetupModal, AdminOrders');
  }

  console.log('ALL PROMPT 36 TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
