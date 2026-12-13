import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  APP_ENV,
  PRODUCTION_HOSTS,
  TEST_FIREBASE_CONFIG,
  PRODUCTION_FIREBASE_CONFIG,
  normalizeHostname,
  resolveAppEnvForHost,
  resolveServerRequestEnv,
  getFirebaseConfigForEnv,
  getEnvStorageKey,
  prefixTitleForEnv,
  prefixAlertMessageForEnv,
  getPayVerifyRecordKeyForEnv,
  getMuseWorkerBaseUrl,
  isCourierSandboxUrl,
  TEST_BANNER_TEXT_BN,
} from '../src/lib/appEnv.ts';
import { IntegrationsStore } from '../src/db/integrationsStore.ts';
import { PRODUCTION_PRODUCTS, getBaselineProducts, INITIAL_PRODUCTS } from '../src/data/initialProducts.ts';
import {
  purgeCrossEnvironmentCaches,
  isLegacyUnscopedCacheKey,
  type StorageLike,
} from '../src/lib/envStorageBootstrap.ts';
import { adminDataCache } from '../src/lib/adminCache.ts';
import {
  countMusePermissions,
  extractTimestampIso,
  normalizeExternalEndpointUrl,
} from '../src/lib/integrationHealthTester.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
}

console.log('Running KenaX BD Production / Test Dual-Config Split verification...');

// 1. Exact Production Hostname List & Strict Hostname Selection
test('PRODUCTION_HOSTS contains only kenaxbd.web.app', () => {
  assert.deepEqual([...PRODUCTION_HOSTS], ['kenaxbd.web.app']);
});

test('Exact production host selects production', () => {
  assert.equal(resolveAppEnvForHost('kenaxbd.web.app'), 'production');
  assert.equal(resolveAppEnvForHost('KENAXBD.WEB.APP'), 'production');
  assert.equal(resolveAppEnvForHost('  kenaxbd.web.app:443  '), 'production');
  assert.equal(normalizeHostname('https://kenaxbd.web.app/admin?x=1'), 'kenaxbd.web.app');
});

test('Every preview, dev, localhost, test, subdomain, lookalike, and empty host selects test', () => {
  const nonProdHosts = [
    'ais-dev-nziktgpe56nlsqktopppvl-693170375322.asia-southeast1.run.app',
    'ais-pre-abc123.asia-southeast1.run.app',
    'anything.run.app',
    'localhost',
    'localhost:3000',
    '127.0.0.1',
    'gen-lang-client-0077501500.web.app',
    'gen-lang-client-0077501500.firebaseapp.com',
    'kenaxbd.firebaseapp.com',
    'sub.kenaxbd.web.app',
    'staging.kenaxbd.web.app',
    'kenaxbd.web.app.evil.com',
    'evil-kenaxbd.web.app',
    '',
    undefined,
    null,
  ];
  for (const host of nonProdHosts) {
    assert.equal(
      resolveAppEnvForHost(host),
      'test',
      `Expected host "${String(host)}" to resolve to 'test'`
    );
  }
});

// 2. Server-side request env cannot be spoofed to production from preview hostnames
test('resolveServerRequestEnv blocks spoofed X-App-Env: production from preview/localhost Origin or Host', () => {
  assert.equal(
    resolveServerRequestEnv({
      headers: {
        origin: 'https://ais-dev-nziktgpe56nlsqktopppvl-693170375322.asia-southeast1.run.app',
        'x-app-env': 'production',
      },
      queryEnv: 'production',
    }),
    'test'
  );
  assert.equal(
    resolveServerRequestEnv({
      headers: {
        host: 'localhost:3000',
        'x-app-env': 'production',
      },
    }),
    'test'
  );
  assert.equal(
    resolveServerRequestEnv({
      headers: {
        referer: 'https://gen-lang-client-0077501500.web.app/admin',
        'x-app-env': 'production',
      },
    }),
    'test'
  );
  assert.equal(
    resolveServerRequestEnv({
      headers: {},
    }),
    'test'
  );
  assert.equal(
    resolveServerRequestEnv({
      headers: {
        origin: 'https://kenaxbd.web.app',
      },
    }),
    'production'
  );
  assert.equal(
    resolveServerRequestEnv({
      headers: {
        'x-forwarded-host': 'kenaxbd.web.app',
      },
    }),
    'production'
  );
});

// 3. Exact Firebase Config Verification
test('TEST_FIREBASE_CONFIG and PRODUCTION_FIREBASE_CONFIG match verified IDs', () => {
  assert.equal(TEST_FIREBASE_CONFIG.projectId, 'gen-lang-client-0077501500');
  assert.equal(TEST_FIREBASE_CONFIG.appId, '1:719824276905:web:5ec96c62855c44a98848b8');
  assert.equal(TEST_FIREBASE_CONFIG.authDomain, 'gen-lang-client-0077501500.firebaseapp.com');

  assert.equal(PRODUCTION_FIREBASE_CONFIG.projectId, 'kenaxbd');
  assert.equal(PRODUCTION_FIREBASE_CONFIG.apiKey, 'AIzaSyBo1bXFGLSaQBNzRmrD5ZgODrEfEdZIqlE');
  assert.equal(PRODUCTION_FIREBASE_CONFIG.authDomain, 'kenaxbd.firebaseapp.com');
  assert.equal(PRODUCTION_FIREBASE_CONFIG.storageBucket, 'kenaxbd.firebasestorage.app');
  assert.equal(PRODUCTION_FIREBASE_CONFIG.messagingSenderId, '1079625057952');
  assert.equal(PRODUCTION_FIREBASE_CONFIG.appId, '1:1079625057952:web:f66d8fc82bcc94d2ff6bc5');
  assert.equal(PRODUCTION_FIREBASE_CONFIG.measurementId, 'G-EGLY5V9WKY');

  assert.deepEqual(getFirebaseConfigForEnv('test'), TEST_FIREBASE_CONFIG);
  assert.deepEqual(getFirebaseConfigForEnv('production'), PRODUCTION_FIREBASE_CONFIG);
});

// 4. Static Codebase Audit: Single Firebase Init & Zero Named Firestore DB References
test('Codebase has no duplicate initializeApp calls, no firebase-applet-config imports, and zero firestoreDatabaseId references', () => {
  const root = process.cwd();
  const files: string[] = [];

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'dist', '.git', '.aistudio'].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) files.push(full);
    }
  };
  walk(path.join(root, 'src'));
  files.push(path.join(root, 'server.ts'));

  const allowedInitFiles = new Set([
    path.normalize(path.join(root, 'src/lib/firebaseClient.ts')),
    path.normalize(path.join(root, 'src/lib/firebase-admin.ts')),
  ]);

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(root, file);

    assert.equal(
      /firestoreDatabaseId/.test(content),
      false,
      `Found forbidden firestoreDatabaseId reference in ${rel}`
    );

    assert.equal(
      /from\s+['"][^'"]*firebase-applet-config\.json['"]|readFileSync\([^)]*firebase-applet-config\.json/.test(content),
      false,
      `Found forbidden runtime firebase-applet-config.json import/read in ${rel}`
    );

    if (/\binitializeApp\s*\(/.test(content)) {
      assert.equal(
        allowedInitFiles.has(path.normalize(file)),
        true,
        `Found duplicate initializeApp() call outside central Firebase modules in ${rel}`
      );
    }
  }
});

// 5. Tab Title, Test Banner Text, and Alert Prefixing
test('prefixTitleForEnv prefixes [TEST] in test mode without duplicating and never prefixes in production', () => {
  assert.equal(TEST_BANNER_TEXT_BN, 'টেস্ট মোড — আসল অর্ডার নয়');
  assert.equal(prefixTitleForEnv('KenaX BD', 'test'), '[TEST] KenaX BD');
  assert.equal(prefixTitleForEnv('[TEST] KenaX BD', 'test'), '[TEST] KenaX BD');
  assert.equal(prefixTitleForEnv('KenaX BD', 'production'), 'KenaX BD');
  assert.equal(prefixTitleForEnv('[TEST] KenaX BD', 'production'), 'KenaX BD');
});

test('prefixAlertMessageForEnv prefixes [TEST] in test mode only', () => {
  assert.equal(prefixAlertMessageForEnv('New Order #101', 'test'), '[TEST] New Order #101');
  assert.equal(prefixAlertMessageForEnv('[TEST] New Order #101', 'test'), '[TEST] New Order #101');
  assert.equal(prefixAlertMessageForEnv('New Order #101', 'production'), 'New Order #101');
});

// 6. Browser Storage Key Isolation
test('getEnvStorageKey namespaces keys cleanly by environment without double prefixing', () => {
  assert.equal(getEnvStorageKey('kenax_cart', 'test'), 'test:kenax_cart');
  assert.equal(getEnvStorageKey('kenax_cart', 'production'), 'production:kenax_cart');
  assert.equal(getEnvStorageKey('test:kenax_cart', 'test'), 'test:kenax_cart');
  assert.equal(getEnvStorageKey('production:kenax_cart', 'production'), 'production:kenax_cart');
});

// 7. PayVerify Environment Record Isolation (Test vs Production)
test('PayVerify records and secrets are strictly separated between test (payverify_test) and production (payverify)', () => {
  assert.equal(getPayVerifyRecordKeyForEnv('test'), 'payverify_test');
  assert.equal(getPayVerifyRecordKeyForEnv('production'), 'payverify');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kenax-env-split-'));
  try {
    const store = new IntegrationsStore(tmpDir);
    const now = new Date().toISOString();

    // Save TEST PayVerify record
    const testSecretMeta = store.setSecrets('payverify_test', { storeKey: 'test-key-1111' });
    store.upsertRecord({
      id: 'payverify_test',
      status: 'connected',
      disconnected: false,
      lastTestedAt: now,
      lastTestOk: true,
      lastTestMessageBn: 'Test Worker OK',
      lastActivityAt: now,
      lastActivitySummary: 'Test PayVerify connected',
      publicConfig: { workerUrl: 'https://test-worker.example.workers.dev', environment: 'test' },
      secretMeta: testSecretMeta,
      updatedAt: now,
    });

    // Production must still appear disconnected and have NO access to test secrets!
    const prodSnap = store.getAllPublicStates('production');
    const prodPv = prodSnap.integrations.find((i) => i.id === 'payverify');
    assert.ok(prodPv);
    assert.equal(prodPv.status, 'not_connected');
    assert.equal(prodPv.publicConfig?.workerUrl, undefined);
    assert.equal(store.getSecret('payverify', 'storeKey'), '');

    // Test snapshot must show the saved test worker + masked last4
    const testSnap = store.getAllPublicStates('test');
    const testPv = testSnap.integrations.find((i) => i.id === 'payverify');
    assert.ok(testPv);
    assert.equal(testPv.status, 'connected');
    assert.equal(testPv.publicConfig?.workerUrl, 'https://test-worker.example.workers.dev');
    assert.equal(testPv.secretMeta?.storeKey?.last4, '1111');
    assert.equal(testPv.extraMetrics?.environment, 'test');

    // Now save Production PayVerify record separately
    const prodSecretMeta = store.setSecrets('payverify', { storeKey: 'prod-key-9999' });
    store.upsertRecord({
      id: 'payverify',
      status: 'connected',
      disconnected: false,
      lastTestedAt: now,
      lastTestOk: true,
      lastTestMessageBn: 'Live Worker OK',
      lastActivityAt: now,
      lastActivitySummary: 'Live PayVerify connected',
      publicConfig: { workerUrl: 'https://live-worker.example.workers.dev', environment: 'production' },
      secretMeta: prodSecretMeta,
      updatedAt: now,
    });

    const prodSnap2 = store.getAllPublicStates('production');
    const prodPv2 = prodSnap2.integrations.find((i) => i.id === 'payverify');
    assert.equal(prodPv2?.publicConfig?.workerUrl, 'https://live-worker.example.workers.dev');
    assert.equal(prodPv2?.secretMeta?.storeKey?.last4, '9999');

    const testSnap2 = store.getAllPublicStates('test');
    const testPv2 = testSnap2.integrations.find((i) => i.id === 'payverify');
    assert.equal(testPv2?.publicConfig?.workerUrl, 'https://test-worker.example.workers.dev');
    assert.equal(testPv2?.secretMeta?.storeKey?.last4, '1111');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// 8. Courier Sandbox Guard
test('isCourierSandboxUrl allows explicit sandbox URLs and blocks live courier URLs', () => {
  assert.equal(isCourierSandboxUrl('https://hermes-sandbox.pathao.com'), true);
  assert.equal(isCourierSandboxUrl('https://sandbox.steadfast.com.bd/api/v1'), true);
  assert.equal(isCourierSandboxUrl('https://portal.packzy.com/api/v1'), false);
  assert.equal(isCourierSandboxUrl('https://api-hermes.pathao.com'), false);
  assert.equal(isCourierSandboxUrl('https://openapi.redx.com.bd/v1.0.0-beta'), false);
  assert.equal(isCourierSandboxUrl(''), false);
});

// 9. Production-Empty State & Zero Seed Leakage Guards
function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & { dump(): Record<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
    removeItem(k: string) {
      map.delete(k);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

test('PRODUCTION_PRODUCTS and getBaselineProducts(false) are strictly empty (no bundled seed products in production)', () => {
  assert.equal(INITIAL_PRODUCTS.length, 13);
  assert.deepEqual(PRODUCTION_PRODUCTS, []);
  assert.deepEqual(getBaselineProducts(false), []);
  assert.equal(getBaselineProducts(true).length, 13);
});

test('purgeCrossEnvironmentCaches clears legacy unscoped keys and test:* keys in production while preserving firebase:* and production:* keys', () => {
  const storage = createMemoryStorage({
    kenax_last_active_env: 'test',
    kenax_products: '[{"id":"prod-test-1"}]',
    kenax_swr_v1_products: '[{"id":"prod-test-2"}]',
    kenax_categories: '[{"id":"cat-1"}]',
    kenax_coupons: '[{"code":"TEST"}]',
    preview_kenax_orders_cache: '[{"id":"ord-1"}]',
    'test:kenax_swr_v2_products': '{"env":"test","data":[{"id":"prod-test-3"}]}',
    'test:kenax_cart': '[{"id":"prod-test-4"}]',
    'production:kenax_swr_v2_products': '{"env":"production","data":[{"id":"stale"}]}',
    'production:kenax_theme_pref': 'light',
    'firebase:authUser:key:[DEFAULT]': '{"uid":"abc"}',
  });

  assert.equal(isLegacyUnscopedCacheKey('kenax_products'), true);
  assert.equal(isLegacyUnscopedCacheKey('kenax_swr_v1_products'), true);
  assert.equal(isLegacyUnscopedCacheKey('preview_kenax_orders_cache'), true);
  assert.equal(isLegacyUnscopedCacheKey('production:kenax_products'), false);
  assert.equal(isLegacyUnscopedCacheKey('firebase:authUser:x'), false);

  const removed = purgeCrossEnvironmentCaches(storage, 'production');
  const remaining = storage.dump();

  assert.equal(remaining.kenax_last_active_env, 'production');
  assert.equal(remaining['firebase:authUser:key:[DEFAULT]'], '{"uid":"abc"}');
  assert.equal(remaining['production:kenax_theme_pref'], 'light');

  // Legacy unscoped, test:*, and stale production SWR (on env switch) must all be purged
  assert.equal('kenax_products' in remaining, false);
  assert.equal('kenax_swr_v1_products' in remaining, false);
  assert.equal('kenax_categories' in remaining, false);
  assert.equal('kenax_coupons' in remaining, false);
  assert.equal('preview_kenax_orders_cache' in remaining, false);
  assert.equal('test:kenax_swr_v2_products' in remaining, false);
  assert.equal('test:kenax_cart' in remaining, false);
  assert.equal('production:kenax_swr_v2_products' in remaining, false);
  assert.ok(removed.length >= 8);
});

test('adminDataCache.makeScope prefixes cache scopes with APP_ENV so test/prod admin caches never collide', () => {
  const scope = adminDataCache.makeScope('staff-1', 'super_admin');
  assert.ok(
    scope.startsWith(`${APP_ENV}:`),
    `Expected admin cache scope "${scope}" to start with "${APP_ENV}:"`
  );
});

test('Static audit: App.tsx never auto-seeds on login, db/products.ts never auto-seeds INITIAL_PRODUCTS, and AdminProducts gates TEST seed UI strictly on IS_TEST_ENV', () => {
  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  const dbProductsSrc = fs.readFileSync(path.join(root, 'src/db/products.ts'), 'utf8');
  const firebaseSrc = fs.readFileSync(path.join(root, 'src/lib/firebase.ts'), 'utf8');
  const adminProductsSrc = fs.readFileSync(path.join(root, 'src/components/admin/AdminProducts.tsx'), 'utf8');
  const badgeSrc = fs.readFileSync(path.join(root, 'src/components/TestEnvironmentBanner.tsx'), 'utf8');

  // App.tsx must NOT auto-call seedAllDataToFirestore on login or mount
  assert.equal(
    /\bseedAllDataToFirestore\s*\(/.test(appSrc),
    false,
    'App.tsx must never auto-call seedAllDataToFirestore'
  );

  // src/db/products.ts must NOT import or write INITIAL_PRODUCTS
  assert.equal(
    /import[^;]*INITIAL_PRODUCTS/.test(dbProductsSrc),
    false,
    'src/db/products.ts must not import INITIAL_PRODUCTS'
  );

  // seedAllDataToFirestore must require explicit force=true AND block production
  assert.ok(
    firebaseSrc.includes('export async function seedAllDataToFirestore(force = false)') &&
      firebaseSrc.includes('if (IS_PRODUCTION_ENV || !IS_TEST_ENV || !isPreviewEnvironment())') &&
      firebaseSrc.includes('if (!force)'),
    'seedAllDataToFirestore must block production and require explicit force=true'
  );

  // AdminProducts must render Bangla empty state "কোনো পণ্য নেই" and gate TEST seed button on IS_TEST_ENV
  assert.ok(
    adminProductsSrc.includes('কোনো পণ্য নেই'),
    'AdminProducts must display honest Bangla empty state "কোনো পণ্য নেই"'
  );
  assert.ok(
    adminProductsSrc.includes('IS_TEST_ENV && isSuperAdmin') &&
      adminProductsSrc.includes('seedAllDataToFirestore(true)'),
    'AdminProducts explicit TEST seed action must be gated on IS_TEST_ENV && isSuperAdmin'
  );

  // Admin header badge: TEST only on test, returns null on production (NO LIVE badge anywhere)
  assert.ok(
    badgeSrc.includes('if (!IS_TEST_ENV) return null;') &&
      badgeSrc.includes('TEST') &&
      !badgeSrc.includes("'LIVE'") &&
      !badgeSrc.includes('"LIVE"'),
    'EnvironmentBadge must render amber TEST on test and return null (no LIVE badge) on production'
  );
});

// 10. Integration Tab Test Button (Muse + All Cards) & Zero Same-Origin /api/.../test Calls
test('getMuseWorkerBaseUrl returns environment-prefixed Cloudflare Worker URLs', () => {
  assert.equal(
    getMuseWorkerBaseUrl('production'),
    'https://kenax-bd.sadikrtx3060.workers.dev/production'
  );
  assert.equal(
    getMuseWorkerBaseUrl('test'),
    'https://kenax-bd.sadikrtx3060.workers.dev/test'
  );
});

test('countMusePermissions counts ON/OFF booleans accurately and ignores metadata keys', () => {
  const counts = countMusePermissions({
    viewOrders: true,
    viewProducts: true,
    manageProducts: false,
    updateStock: true,
    updatedAt: '2026-12-13T10:00:00.000Z',
    updatedBy: 'sadikrtx3060@gmail.com',
    sectionNames: { Orders: 'Orders' },
  });
  assert.deepEqual(counts, { onCount: 3, offCount: 1, totalCount: 4 });
  assert.equal(
    extractTimestampIso({ toDate: () => new Date('2026-12-13T10:00:00.000Z') }),
    '2026-12-13T10:00:00.000Z'
  );
});

test('normalizeExternalEndpointUrl accepts external HTTPS endpoints and rejects same-origin /api paths', () => {
  assert.equal(
    normalizeExternalEndpointUrl('https://payverify.example.workers.dev/'),
    'https://payverify.example.workers.dev'
  );
  assert.equal(normalizeExternalEndpointUrl('/api/admin/integrations/muse/test'), null);
  assert.equal(normalizeExternalEndpointUrl(''), null);
});

test('Static audit: ZERO same-origin /api/.../test calls remain in client integration/chatbot/alert code and no key reveal in XadikAiCard', () => {
  const root = process.cwd();
  const filesToCheck = [
    'src/lib/integrationsApiClient.ts',
    'src/lib/integrationHealthTester.ts',
    'src/lib/chatBotApiClient.ts',
    'src/components/admin/AdminIntegrationSettings.tsx',
    'src/components/admin/integrations/XadikAiCard.tsx',
    'src/components/admin/AdminWhatsAppAutomation.tsx',
  ];

  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.equal(
      /\/api\/admin\/integrations?\/[^'"]*\/test/.test(content),
      false,
      `Found forbidden same-origin /api/admin/integration.../test call in ${rel}`
    );
    assert.equal(
      /\/api\/admin\/alert-channels\/[^'"]*\/test/.test(content),
      false,
      `Found forbidden same-origin /api/admin/alert-channels/.../test call in ${rel}`
    );
    assert.equal(
      /\/api\/admin\/ai-brains\/[^'"]*\/test/.test(content),
      false,
      `Found forbidden same-origin /api/admin/ai-brains/.../test call in ${rel}`
    );
  }

  const xadikSrc = fs.readFileSync(
    path.join(root, 'src/components/admin/integrations/XadikAiCard.tsx'),
    'utf8'
  );
  assert.equal(
    /revealXadikIntegrationKey/.test(xadikSrc),
    false,
    'XadikAiCard must never reveal or display raw Integration API keys in the browser'
  );

  const integrationUiSrc = fs.readFileSync(
    path.join(root, 'src/components/admin/AdminIntegrationSettings.tsx'),
    'utf8'
  );
  const setupModalSrc = fs.readFileSync(
    path.join(root, 'src/components/admin/integrations/IntegrationSetupModal.tsx'),
    'utf8'
  );
  const testerSrc = fs.readFileSync(
    path.join(root, 'src/lib/integrationHealthTester.ts'),
    'utf8'
  );

  assert.ok(
    integrationUiSrc.includes('integration-test-result') &&
      integrationUiSrc.includes('integration-test-env-badge') &&
      integrationUiSrc.includes('integration-test-worker-url') &&
      integrationUiSrc.includes('integration-test-permissions-count'),
    'AdminIntegrationSettings must display structured test result with TEST badge, Worker URL, and permission counts'
  );

  // Production must NEVER render any LIVE badge or "LIVE মোডে" text anywhere
  for (const [label, src] of [
    ['AdminIntegrationSettings.tsx', integrationUiSrc],
    ['XadikAiCard.tsx', xadikSrc],
    ['IntegrationSetupModal.tsx', setupModalSrc],
    ['integrationHealthTester.ts', testerSrc],
  ] as const) {
    assert.equal(
      /['"]LIVE['"]|LIVE মোডে|\[LIVE\]/.test(src),
      false,
      `Found forbidden LIVE badge/label in ${label}`
    );
  }

  // Exact Bangla production message for Muse without LIVE word/badge
  assert.ok(
    testerSrc.includes('সংযোগ ঠিক আছে — Muse এই store পড়তে পারছে।'),
    'Muse production test message must read cleanly in Bangla without LIVE wording'
  );
});

console.log(`\nAll ${passed} dual-environment split tests passed!`);
