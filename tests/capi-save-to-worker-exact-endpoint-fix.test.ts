import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  saveMetaCapiToken,
  getCachedMetaCapiBadge,
  setCachedMetaCapiBadge,
} from '../src/lib/integrationsApiClient.ts';
import { buildBackendApiUrl } from '../src/lib/appEnv.ts';

function createMockStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, String(v)),
    removeItem: (k: string) => map.delete(k),
    clear: () => map.clear(),
  };
}

async function runTests() {
  console.log('--- Running Prompt 37: CAPI Save to Exact Worker Endpoint Tests ---');

  const origFetch = globalThis.fetch;
  const origWindow = (globalThis as any).window;
  const origStorage = (globalThis as any).localStorage;

  const storage = createMockStorage();
  const mockWindow = {
    location: {
      hostname: 'ais-dev-test.run.app',
      href: 'https://ais-dev-test.run.app/admin',
    },
    localStorage: storage,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  (globalThis as any).window = mockWindow;
  (globalThis as any).localStorage = storage;

  try {
    // 1. Exact endpoint URLs match Worker specification
    assert.equal(
      buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-token', 'test'),
      'https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token'
    );
    assert.equal(
      buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-event', 'test'),
      'https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-event'
    );
    assert.equal(
      buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-token', 'production'),
      'https://kenax-bd.sadikrtx3060.workers.dev/production/api/admin/integrations/meta_ads/capi-token'
    );
    console.log('✓ Test 1 passed: Exact Worker capi-token & capi-event endpoints verified');

    // 2. When Worker returns HTTP 200 with ok:false (or missing ok), saveMetaCapiToken MUST NOT cache or report saved
    const captured: Array<{ url: string; method: string; body: any }> = [];
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      captured.push({
        url: String(url),
        method: String(init.method || 'GET'),
        body: init.body ? JSON.parse(String(init.body)) : null,
      });
      return new Response(
        JSON.stringify({ ok: false, error: 'kv_binding_missing', messageBn: 'KV missing' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;

    setCachedMetaCapiBadge(null);
    const failRes = await saveMetaCapiToken('EAA_FAIL_TEST_TOKEN_123456');
    assert.equal(captured.length, 1);
    assert.equal(
      captured[0].url,
      'https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token'
    );
    assert.equal(captured[0].method, 'POST');
    assert.deepEqual(captured[0].body, { token: 'EAA_FAIL_TEST_TOKEN_123456' });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.configured, false);
    assert.equal(getCachedMetaCapiBadge(), null, 'Cache MUST stay empty when Worker does not return ok:true');
    console.log('✓ Test 2 passed: Rejects non-ok Worker responses without caching locally');

    // 3. When Worker returns non-boolean ok ("true"), saveMetaCapiToken MUST reject strictly
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: 'true', configured: true, last4: '9999' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as any;

    const nonBoolRes = await saveMetaCapiToken('EAA_NONBOOL_TOKEN_9999');
    assert.equal(nonBoolRes.ok, false);
    assert.equal(nonBoolRes.configured, false);
    assert.equal(getCachedMetaCapiBadge(), null, 'Non-boolean ok must never be treated as saved');
    console.log('✓ Test 3 passed: Strict ok === true validation enforced');

    // 4. When Worker returns HTTP 200 with ok:true, saveMetaCapiToken caches badge & returns configured:true
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      captured.push({
        url: String(url),
        method: String(init.method || 'GET'),
        body: init.body ? JSON.parse(String(init.body)) : null,
      });
      return new Response(
        JSON.stringify({
          ok: true,
          set: true,
          configured: true,
          verified: true,
          status: 'connected',
          last4: '4321',
          updatedAt: new Date().toISOString(),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;

    const okRes = await saveMetaCapiToken('EAA_VALID_TOKEN_00004321', '1860090335274653');
    assert.equal(okRes.ok, true);
    assert.equal(okRes.configured, true);
    assert.equal(okRes.last4, '4321');
    assert.equal(okRes.status, 'connected');
    assert.equal(okRes.endpointUrl, 'https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token');
    const cached = getCachedMetaCapiBadge();
    assert.ok(cached && cached.configured === true && cached.last4 === '4321');
    console.log('✓ Test 4 passed: Verified ok:true response saves badge and returns endpoint metadata');

    // 5. Static audit: no local-only CAPI token ghost in AdminFacebookAds, AdminIntegrationSettings, SetupModal, KeyModal
    const fbSrc = fs.readFileSync(path.resolve('src/components/admin/AdminFacebookAds.tsx'), 'utf8');
    assert.ok(!fbSrc.includes('if (savedMeta.hasCapiToken)'), 'AdminFacebookAds must NOT fall back to local-only savedMeta.hasCapiToken');
    assert.ok(fbSrc.includes('res.ok !== true || res.configured !== true'), 'AdminFacebookAds must strictly verify Worker ok:true');
    assert.ok(fbSrc.includes("buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-token')"));
    assert.ok(fbSrc.includes("buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-event')"));

    const intSrc = fs.readFileSync(path.resolve('src/components/admin/AdminIntegrationSettings.tsx'), 'utf8');
    assert.ok(intSrc.includes("buildBackendApiUrl('/api/meta/status')"), 'AdminIntegrationSettings must verify Meta CAPI token from Worker /api/meta/status');
    assert.ok(intSrc.includes('const hasAnyMetaCapi = workerMetaStatus.configured === true;'), 'Integrations tab must trust Worker status only');
    assert.ok(!intSrc.includes('metaCfg?.capiToken && metaCfg.capiToken.trim()'), 'Integrations tab must not trust local capiToken');

    const setupSrc = fs.readFileSync(path.resolve('src/components/admin/integrations/IntegrationSetupModal.tsx'), 'utf8');
    assert.ok(setupSrc.includes('tokenRes.ok !== true || tokenRes.configured !== true'));
    assert.ok(setupSrc.includes("buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-token')"));

    const keySrc = fs.readFileSync(path.resolve('src/components/admin/integrations/IntegrationKeyModals.tsx'), 'utf8');
    assert.ok(keySrc.includes('const ok = res.ok === true && res.configured === true;'));
    assert.ok(keySrc.includes("buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-token')"));
    console.log('✓ Test 5 passed: Static audit confirms no local-only save fallbacks anywhere');

    console.log('ALL PROMPT 37 TESTS PASSED!');
  } finally {
    globalThis.fetch = origFetch;
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origStorage;
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
