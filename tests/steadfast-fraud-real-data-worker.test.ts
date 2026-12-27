import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handleAdminApiRequest } from '../cloudflare-worker/admin-api-routes.js';
import { checkCourierFraud } from '../src/lib/courierFraudService.ts';

let passed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
}

async function run() {
  console.log('\n=== Steadfast Fraud Check — Real Worker Data Only Tests ===\n');

  await test('Worker ignores client-supplied apiKey/secretKey and returns honest 503 when server env keys missing', async () => {
    let upstreamCalled = false;
    const res = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/courier/fraud-check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          phone: '01711223344',
          apiKey: 'client_should_be_ignored',
          secretKey: 'client_secret_ignored',
        }),
      }),
      {},
      async () => {
        upstreamCalled = true;
        return new Response('{}', { status: 200 });
      }
    );
    assert.equal(res.status, 503);
    assert.equal(upstreamCalled, false);
    const json: any = await res.json();
    assert.equal(json.ok, false);
    assert.equal(json.success, false);
    assert.equal(json.error, 'steadfast_keys_not_configured');
  });

  await test('Worker rejects invalid BD phone with honest 400', async () => {
    const res = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/courier/fraud-check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: '12345' }),
      }),
      { STEADFAST_API_KEY: 'srv_key_12345', STEADFAST_SECRET_KEY: 'srv_sec_12345' }
    );
    assert.equal(res.status, 400);
    const json: any = await res.json();
    assert.equal(json.error, 'invalid_phone');
  });

  await test('Worker uses server env keys and returns distinct delivered/returned/cancelled/successRate', async () => {
    let receivedHeaders: Record<string, string> = {};
    const res = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/courier/fraud-check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: '+8801711223344' }),
      }),
      { STEADFAST_API_KEY: 'real_server_api_key', STEADFAST_SECRET_KEY: 'real_server_secret' },
      async (url: string, init?: RequestInit) => {
        receivedHeaders = (init?.headers || {}) as Record<string, string>;
        assert.ok(url.includes('/api/v1/fraud_check/score/01711223344'));
        return new Response(
          JSON.stringify({
            total_parcels: 20,
            total_delivered: 15,
            total_returned: 3,
            total_cancelled: 2,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
    );
    assert.equal(res.status, 200);
    assert.equal(receivedHeaders['Api-Key'], 'real_server_api_key');
    assert.equal(receivedHeaders['Secret-Key'], 'real_server_secret');
    const json: any = await res.json();
    assert.equal(json.ok, true);
    assert.equal(json.success, true);
    assert.equal(json.totalOrders, 20);
    assert.equal(json.deliveredOrders, 15);
    assert.equal(json.returnedOrders, 3);
    assert.equal(json.cancelledOrders, 2);
    assert.equal(json.successRate, 75);
    assert.equal(json.returnedRate, 15);
    assert.equal(json.cancelledRate, 10);
    assert.equal(json.riskLevel, 'moderate');
    assert.ok(json.checkedAt);
  });

  await test('Worker returns honest redacted upstream error on auth failure and 502 on outage', async () => {
    const authRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/courier/fraud-check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: '01711223344' }),
      }),
      { STEADFAST_API_KEY: 'bad_api_key_999', STEADFAST_SECRET_KEY: 'bad_secret_999' },
      async () => new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 })
    );
    assert.equal(authRes.status, 401);
    const authJson: any = await authRes.json();
    assert.equal(authJson.ok, false);
    assert.equal(authJson.error, 'steadfast_auth_failed');

    const failRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/courier/fraud-check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: '01711223344' }),
      }),
      { STEADFAST_API_KEY: 'secret_key_xyz', STEADFAST_SECRET_KEY: 'secret_val_xyz' },
      async () =>
        new Response(JSON.stringify({ message: 'Gateway down for secret_key_xyz' }), {
          status: 500,
        })
    );
    assert.equal(failRes.status, 502);
    const failJson: any = await failRes.json();
    assert.equal(failJson.ok, false);
    assert.equal(failJson.message.includes('secret_key_xyz'), false);
    assert.ok(failJson.message.includes('[REDACTED]'));
  });

  await test('checkCourierFraud sends clean {phone} to Worker, separates return/cancel, and never caches failures', async () => {
    const origFetch = globalThis.fetch;
    const calls: Array<{ url: string; body: any }> = [];
    let attempt = 0;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      attempt += 1;
      calls.push({
        url: String(input),
        body: JSON.parse(String(init?.body || '{}')),
      });
      if (attempt === 1) {
        return new Response(
          JSON.stringify({
            success: false,
            ok: false,
            error: 'steadfast_keys_not_configured',
            message: 'Steadfast credentials are not configured on the Worker server.',
          }),
          { status: 503, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          ok: true,
          phone: '01811223344',
          totalOrders: 10,
          deliveredOrders: 7,
          returnedOrders: 2,
          cancelledOrders: 1,
          successRate: 70,
          returnedRate: 20,
          cancelledRate: 10,
          courierSource: 'Steadfast Live Courier API',
          checkedAt: '2026-12-27T08:00:00.000Z',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const failRep = await checkCourierFraud('01811223344');
      assert.equal(failRep.checkFailed, true);
      assert.equal(failRep.checkedAt, '');
      assert.equal(failRep.httpStatus, 503);
      assert.ok(failRep.riskReason?.includes('503'));
      assert.deepEqual(calls[0].body, { phone: '01811223344' });
      assert.ok(calls[0].url.endsWith('/api/admin/courier/fraud-check'));

      // Second call without forceFresh MUST hit Worker again (failure was NOT cached)
      const okRep = await checkCourierFraud('01811223344');
      assert.equal(attempt, 2);
      assert.equal(okRep.checkFailed, false);
      assert.equal(okRep.deliveredOrders, 7);
      assert.equal(okRep.returnedOrders, 2);
      assert.equal(okRep.cancelledOrders, 1);
      assert.equal(okRep.successRate, 70);
      assert.equal(okRep.returnedRate, 20);
      assert.equal(okRep.cancelledRate, 10);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await test('Static audit: AdminCourierFraudChecker calls Worker even with 0 local couriers and renders 4 distinct metrics', () => {
    const checkerSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/admin/AdminCourierFraudChecker.tsx'),
      'utf8'
    );
    assert.equal(checkerSrc.includes('configuredCount === 0'), false);
    assert.ok(checkerSrc.includes('Delivered'));
    assert.ok(checkerSrc.includes('Returned'));
    assert.ok(checkerSrc.includes('Cancelled'));
    assert.ok(checkerSrc.includes('Success Rate'));
    assert.ok(checkerSrc.includes('POST /api/admin/courier/fraud-check'));
    assert.ok(checkerSrc.includes('isLiveWorkerReport'));
    assert.ok(checkerSrc.includes('Retry'));
  });

  console.log(`\nALL ${passed} STEADFAST FRAUD REAL-DATA WORKER TESTS PASSED!\n`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
assert.equal(fs.readFileSync('cloudflare-worker/admin-api-routes.js','utf8').includes('portal.steadfast.com.bd'), false);
assert.match(fs.readFileSync('cloudflare-worker/admin-api-routes.js','utf8'), /portal.packzy.com.api.v1.fraud_check.score/);
