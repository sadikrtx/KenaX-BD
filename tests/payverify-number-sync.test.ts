import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { IntegrationsStore } from '../src/db/integrationsStore.ts';
import { mountIntegrationRoutes } from '../src/server/integrationRoutes.ts';
import {
  getCheckoutEligibleGateways,
  resolveEffectivePaymentGateways,
} from '../src/utils/payverifySyncHelper.ts';
import { DEFAULT_PAYMENT_GATEWAYS } from '../src/data/initialSettings.ts';

function startHttpServer(app: express.Express): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function reqJson(
  baseUrl: string,
  route: string,
  options: { method?: string; headers?: Record<string, string>; body?: any } = {}
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kenax-payverify-sync-'));
  const previewLogPath = path.join(process.cwd(), 'data', 'preview_server_activity_logs.json');
  const hadPreviewLogs = fs.existsSync(previewLogPath);
  const originalPreviewLogs = hadPreviewLogs ? fs.readFileSync(previewLogPath, 'utf-8') : null;

  let server: http.Server | null = null;

  try {
    const store = new IntegrationsStore(tmpDir);
    const app = express();
    app.use(express.json());

    const requireSuperAdminStaff: express.RequestHandler = (req: any, res, next) => {
      const role = String(req.headers['x-test-role'] || 'super_admin');
      if (role !== 'super_admin') {
        return res.status(403).json({ ok: false, error: 'super_admin_only' });
      }
      req.verifiedStaff = { staffId: 'staff-sa', name: 'Owner', role: 'super_admin' };
      next();
    };
    const requireAuthenticatedStaff: express.RequestHandler = (req: any, _res, next) => {
      req.verifiedStaff = { staffId: 'staff-mgr', name: 'Manager', role: 'manager' };
      next();
    };

    // Mocked PayVerify Worker state
    let workerReachable = true;
    let workerHealthCalls = 0;
    let workerNumbers: Record<string, string> = {
      bkash: '01711112222',
      nagad: '01822223333',
      rocket: '',
      upay: '',
    };
    const workerStoreName = 'KenaX Official PayVerify';
    const workerAccountUrl = 'https://payverify.example.com/merchant';

    const mockedFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const hdrs = (init?.headers || {}) as Record<string, string>;

      if (url.startsWith('https://payverify.example.workers.dev/health')) {
        workerHealthCalls += 1;
        if (!workerReachable) {
          throw new Error('ECONNREFUSED');
        }
        assert.equal(hdrs['x-store-key'], 'pv_live_secret_9876', 'Worker must receive server-side storeKey');
        return new Response(
          JSON.stringify({
            ok: true,
            storeName: workerStoreName,
            accountUrl: workerAccountUrl,
            numbers: workerNumbers,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.startsWith('https://payverify.example.workers.dev/verify')) {
        if (!workerReachable) {
          throw new Error('ECONNREFUSED');
        }
        assert.equal(hdrs['x-store-key'], 'pv_live_secret_9876', 'Verify call must send server-side storeKey');
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        return new Response(
          JSON.stringify({
            ok: true,
            verified: body.transactionId === 'TRX998877',
            messageBn:
              body.transactionId === 'TRX998877'
                ? 'PayVerify পেমেন্ট যাচাই হয়েছে'
                : 'TrxID অপেক্ষমাণ আছে',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      throw new Error(`Unexpected outbound URL: ${url}`);
    };

    mountIntegrationRoutes(app, {
      store,
      requireSuperAdminStaff,
      requireAuthenticatedStaff,
      checkIsEnvPreview: () => true,
      fetchImpl: mockedFetch,
    });

    const started = await startHttpServer(app);
    server = started.server;
    const baseUrl = started.baseUrl;

    console.log('1. Connected state: PayVerify numbers identical across Tab, Checkout, and PayVerify page...');
    const connRes = await reqJson(baseUrl, '/api/admin/integrations/payverify/connect', {
      method: 'POST',
      body: {
        publicConfig: { workerUrl: 'https://payverify.example.workers.dev' },
        secrets: { storeKey: 'pv_live_secret_9876' },
      },
    });
    assert.equal(connRes.status, 200);
    assert.equal(connRes.data.ok, true);

    const adminSync1 = await reqJson(baseUrl, '/api/admin/payverify/sync-state');
    assert.equal(adminSync1.status, 200);
    assert.equal(adminSync1.data.connected, true);
    assert.equal(adminSync1.data.stale, false);
    assert.equal(adminSync1.data.storeName, workerStoreName);
    assert.equal(adminSync1.data.methods.bkash, '01711112222');
    assert.equal(adminSync1.data.methods.nagad, '01822223333');
    assert.deepEqual(adminSync1.data.emptyMethods.sort(), ['rocket', 'upay']);
    assert.ok(adminSync1.data.lastSyncedAt, 'lastSyncedAt must be set');
    assert.equal(JSON.stringify(adminSync1.data).includes('pv_live_secret_9876'), false, 'storeKey must NEVER leak to admin UI');

    // Public checkout endpoint uses cache on repeat calls and hides storeKey
    const callsBeforePublic = workerHealthCalls;
    const pubSync1 = await reqJson(baseUrl, '/api/public/payverify-numbers');
    assert.equal(pubSync1.status, 200);
    assert.equal(pubSync1.data.methods.bkash, '01711112222');
    assert.equal(pubSync1.data.methods.nagad, '01822223333');
    assert.equal(JSON.stringify(pubSync1.data).includes('pv_live_secret_9876'), false, 'storeKey must NEVER leak to storefront');
    assert.equal(workerHealthCalls, callsBeforePublic, 'Public checkout endpoint must hit 60s server cache right after sync');

    // Effective gateway resolution (Admin Tab & Customer Checkout)
    const manualGateways = DEFAULT_PAYMENT_GATEWAYS.map((g) => ({ ...g }));
    const effectiveTab1 = resolveEffectivePaymentGateways(manualGateways, adminSync1.data);
    const checkoutEligible1 = getCheckoutEligibleGateways(effectiveTab1);

    assert.equal(effectiveTab1.find((g) => g.id === 'bkash')?.accountNumber, '01711112222');
    assert.equal(effectiveTab1.find((g) => g.id === 'nagad')?.accountNumber, '01822223333');
    assert.equal(effectiveTab1.find((g) => g.id === 'bkash')?.payverifyLocked, true);
    assert.equal(effectiveTab1.find((g) => g.id === 'rocket')?.payverifyHasNumber, false);
    assert.equal(checkoutEligible1.some((g) => g.id === 'rocket'), false, 'Unset method in PayVerify MUST NOT appear at checkout');
    assert.equal(checkoutEligible1.some((g) => g.id === 'upay'), false, 'Unset Upay MUST NOT appear at checkout');

    // Create PayVerify payment page sessions for bKash & Nagad and verify numbers match identically
    const pvSessionBkash = await reqJson(baseUrl, '/api/public/payverify/create-payment', {
      method: 'POST',
      body: { method: 'bkash', methodName: 'bKash', amount: 1500 },
    });
    assert.equal(pvSessionBkash.status, 200);
    assert.equal(pvSessionBkash.data.receivingNumber, '01711112222');

    const pvSessionNagad = await reqJson(baseUrl, '/api/public/payverify/create-payment', {
      method: 'POST',
      body: { method: 'nagad', methodName: 'Nagad', amount: 120 },
    });
    assert.equal(pvSessionNagad.status, 200);
    assert.equal(pvSessionNagad.data.receivingNumber, '01822223333');

    // Verify server-side checkout verification call
    const verifyRes = await reqJson(baseUrl, '/api/public/payverify/verify-payment', {
      method: 'POST',
      body: {
        sessionId: pvSessionBkash.data.sessionId,
        method: 'bkash',
        receivingNumber: pvSessionBkash.data.receivingNumber,
        senderMobile: '01755556666',
        transactionId: 'TRX998877',
        amount: 1500,
      },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.verified, true);
    assert.equal(verifyRes.data.receivingNumber, '01711112222');

    console.log('2. Change test + Auto-add Upay + Activity Log + Pre-change checkout/order snapshot immutability...');
    // Open checkout snapshot BEFORE owner changes number on PayVerify
    const preChangeCheckoutSession = await reqJson(baseUrl, '/api/public/payverify/create-payment', {
      method: 'POST',
      body: {
        method: 'bkash',
        methodName: 'bKash',
        amount: 850,
        snapshotReceivingNumber: '01711112222',
      },
    });
    assert.equal(preChangeCheckoutSession.data.receivingNumber, '01711112222');

    // Owner changes bKash number AND adds Upay on PayVerify
    workerNumbers = {
      bkash: '01799998888',
      nagad: '01822223333',
      rocket: '',
      upay: '01644445555',
    };

    const syncNowRes = await reqJson(baseUrl, '/api/admin/payverify/sync', { method: 'POST', body: {} });
    assert.equal(syncNowRes.status, 200);
    assert.equal(syncNowRes.data.methods.bkash, '01799998888');
    assert.equal(syncNowRes.data.methods.upay, '01644445555');

    // Check Activity Log entry recorded the number update
    const savedLogs = JSON.parse(fs.readFileSync(previewLogPath, 'utf-8')) as any[];
    assert.ok(
      savedLogs.some((l) => String(l.action || '').includes('PayVerify সিঙ্ক: বিকাশ নম্বর আপডেট হয়েছে')),
      'Activity Log must record bKash sync number change'
    );
    assert.ok(
      savedLogs.some((l) => String(l.action || '').includes('PayVerify সিঙ্ক: উপায় নম্বর আপডেট হয়েছে')),
      'Activity Log must record newly added Upay number'
    );

    // New checkouts & Admin tab immediately see new bKash + newly auto-added Upay
    const pubAfterChange = await reqJson(baseUrl, '/api/public/payverify-numbers');
    assert.equal(pubAfterChange.data.methods.bkash, '01799998888');
    assert.equal(pubAfterChange.data.methods.upay, '01644445555');
    const checkoutEligible2 = getCheckoutEligibleGateways(
      resolveEffectivePaymentGateways(manualGateways, pubAfterChange.data)
    );
    assert.equal(checkoutEligible2.find((g) => g.id === 'bkash')?.accountNumber, '01799998888');
    assert.equal(checkoutEligible2.find((g) => g.id === 'upay')?.accountNumber, '01644445555', 'New Upay method auto-appears without manual entry');

    const postChangeNewSession = await reqJson(baseUrl, '/api/public/payverify/create-payment', {
      method: 'POST',
      body: { method: 'bkash', methodName: 'bKash', amount: 850 },
    });
    assert.equal(postChangeNewSession.data.receivingNumber, '01799998888');

    // Pre-change open checkout & pre-change session STILL keep old number (Part C.3)
    const preChangeLookup = await reqJson(
      baseUrl,
      `/api/public/payverify/session/${preChangeCheckoutSession.data.sessionId}`
    );
    assert.equal(preChangeLookup.status, 200);
    assert.equal(
      preChangeLookup.data.receivingNumber,
      '01711112222',
      'Open pre-change checkout session MUST preserve original receivingNumber'
    );
    const preChangeRetryCreate = await reqJson(baseUrl, '/api/public/payverify/create-payment', {
      method: 'POST',
      body: {
        method: 'bkash',
        methodName: 'bKash',
        amount: 850,
        snapshotReceivingNumber: '01711112222',
      },
    });
    assert.equal(
      preChangeRetryCreate.data.receivingNumber,
      '01711112222',
      'Mid-checkout snapshot from pre-change open modal stays locked to 01711112222'
    );

    console.log('3. Outage fallback test: returns last synced numbers + lastSyncedAt + stale=true (never blank or invented)...');
    workerReachable = false;
    const outageSync = await reqJson(baseUrl, '/api/admin/payverify/sync', { method: 'POST', body: {} });
    assert.equal(outageSync.status, 200);
    assert.equal(outageSync.data.connected, true);
    assert.equal(outageSync.data.stale, true);
    assert.equal(outageSync.data.methods.bkash, '01799998888', 'Must keep last synced bKash number during outage');
    assert.equal(outageSync.data.methods.nagad, '01822223333', 'Must keep last synced Nagad number during outage');
    assert.ok(outageSync.data.lastSyncedAt, 'Must preserve lastSyncedAt during outage');
    assert.ok(outageSync.data.errorMessageBn, 'Must expose clear outage warning');

    const pubOutage = await reqJson(baseUrl, '/api/public/payverify-numbers');
    assert.equal(pubOutage.data.connected, true);
    assert.equal(pubOutage.data.stale, true);
    assert.equal(pubOutage.data.methods.bkash, '01799998888');

    console.log('4. Disconnected state: manual KenaX numbers immediately resume untouched...');
    const discRes = await reqJson(baseUrl, '/api/admin/integrations/payverify/disconnect', {
      method: 'POST',
      body: {},
    });
    assert.equal(discRes.status, 200);

    const pubAfterDisc = await reqJson(baseUrl, '/api/public/payverify-numbers');
    assert.equal(pubAfterDisc.data.connected, false);
    assert.deepEqual(pubAfterDisc.data.methods, {});

    const restoredManual = resolveEffectivePaymentGateways(manualGateways, pubAfterDisc.data);
    assert.equal(restoredManual.find((g) => g.id === 'bkash')?.accountNumber, '01719143897');
    assert.equal(restoredManual.find((g) => g.id === 'nagad')?.accountNumber, '01887713212');
    assert.equal(restoredManual.find((g) => g.id === 'rocket')?.accountNumber, '01912-345678-9');
    assert.equal(restoredManual.every((g) => g.payverifySynced === false), true);

    console.log('✅ All PayVerify ONE Number Everywhere sync tests passed!');
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (hadPreviewLogs && originalPreviewLogs !== null) {
      fs.writeFileSync(previewLogPath, originalPreviewLogs, 'utf-8');
    } else if (!hadPreviewLogs && fs.existsSync(previewLogPath)) {
      fs.unlinkSync(previewLogPath);
    }
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
