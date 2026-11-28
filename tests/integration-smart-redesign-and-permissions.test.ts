import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {
  INTEGRATION_CATALOGUE,
  STEADFAST_PERMISSION_FOLDERS,
  createDefaultBuiltInPermissionsMap,
  getDerivedPermissionFoldersForIntegration,
} from '../src/lib/integrationCatalogue.ts';
import { IntegrationsStore } from '../src/db/integrationsStore.ts';
import { getAllActivityLogsFromStore } from '../src/db/activityLogs.ts';
import { mountIntegrationRoutes } from '../src/server/integrationRoutes.ts';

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
  console.log('1. Verifying SteadFast exact 5 folders & 12 keys + derived folders for all 24 connectors...');
  assert.equal(STEADFAST_PERMISSION_FOLDERS.length, 5);
  assert.deepEqual(
    STEADFAST_PERMISSION_FOLDERS.map((f) => f.labelBn),
    ['বুকিং', 'ট্র্যাকিং', 'ফ্রড চেক', 'টাকা', 'ডেটা যা যাবে']
  );

  const steadfastKeys = STEADFAST_PERMISSION_FOLDERS.flatMap((f) => f.items.map((i) => i.key));
  assert.deepEqual(steadfastKeys, [
    'book_parcel',
    'bulk_booking',
    'cancel_booking',
    'webhook_status_updates',
    'view_tracking',
    'fraud_check',
    'cod_settlement',
    'courier_khata_sync',
    'send_customer_name',
    'send_customer_phone',
    'send_customer_address',
    'send_order_amount',
  ]);

  for (const item of INTEGRATION_CATALOGUE) {
    const folders = getDerivedPermissionFoldersForIntegration(item.id, { name: item.name });
    assert.ok(folders.length >= 2, `${item.id} should have at least 2 derived permission folders`);
    for (const f of folders) {
      assert.ok(f.items.length >= 1, `${item.id}.${f.id} should have at least 1 permission item`);
    }
    const defaults = createDefaultBuiltInPermissionsMap(item.id);
    assert.ok(Object.keys(defaults).length >= 2);
  }

  console.log('2. Verifying Payment catalogue ONLY has API gateways / automated PayVerify & zero manual MFS phone numbers...');
  const paymentItems = INTEGRATION_CATALOGUE.filter((i) => i.kind === 'payment');
  assert.deepEqual(
    paymentItems.map((p) => p.id).sort(),
    ['aamarpay', 'bkash', 'nagad', 'payverify', 'rocket', 'shurjopay', 'sslcommerz']
  );

  console.log('3. Testing IntegrationsStore + HTTP permissions APIs (custom folders/items/sections + enforcement)...');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kenax-smart-redesign-'));
  const store = new IntegrationsStore(tmpDir);
  const previewLogsPath = path.join(process.cwd(), 'data', 'preview_server_activity_logs.json');
  const hadPreviewLogs = fs.existsSync(previewLogsPath);
  const origPreviewLogs = hadPreviewLogs ? fs.readFileSync(previewLogsPath, 'utf-8') : null;

  const app = express();
  app.use(express.json());
  const requireSuperAdminStaff: express.RequestHandler = (req: any, res, next) => {
    const role = String(req.headers['x-test-role'] || '');
    if (role !== 'super_admin') {
      return res.status(403).json({ ok: false, error: 'Super Admin required' });
    }
    req.verifiedStaff = { staffId: 'sa_1', name: 'Owner', role: 'super_admin' };
    next();
  };
  const requireAuthenticatedStaff: express.RequestHandler = (req: any, res, next) => {
    const role = String(req.headers['x-test-role'] || '');
    if (!role) return res.status(401).json({ ok: false, error: 'Unauthorized' });
    req.verifiedStaff = { staffId: 'st_1', name: 'Staff', role };
    next();
  };

  mountIntegrationRoutes(app, {
    store,
    requireSuperAdminStaff,
    requireAuthenticatedStaff,
    checkIsEnvPreview: () => true,
  });

  const { server, baseUrl } = await startHttpServer(app);
  try {
    // Unauthorized check
    const unauth = await reqJson(baseUrl, '/api/admin/permissions/overview');
    assert.equal(unauth.status, 403);

    // Fetch SteadFast permissions
    const sfGet = await reqJson(baseUrl, '/api/admin/integrations/steadfast/permissions', {
      headers: { 'x-test-role': 'super_admin' },
    });
    assert.equal(sfGet.status, 200);
    assert.equal(sfGet.data.derivedFolders.length, 5);
    assert.equal(sfGet.data.permissions.book_parcel, true);

    // Toggle built-in SteadFast permissions off and verify enforcement helper
    const sfPut = await reqJson(baseUrl, '/api/admin/integrations/steadfast/permissions', {
      method: 'PUT',
      headers: { 'x-test-role': 'super_admin' },
      body: { permissions: { send_customer_phone: false, fraud_check: false } },
    });
    assert.equal(sfPut.status, 200);
    assert.equal(store.isIntegrationPermissionAllowed('steadfast', 'send_customer_phone'), false);
    assert.equal(store.isIntegrationPermissionAllowed('steadfast', 'fraud_check'), false);
    assert.equal(store.isIntegrationPermissionAllowed('steadfast', 'book_parcel'), true);

    // Create custom permission section
    const secCreate = await reqJson(baseUrl, '/api/admin/permissions/custom-sections', {
      method: 'POST',
      headers: { 'x-test-role': 'super_admin' },
      body: {
        nameBn: 'কাস্টম কুরিয়ার কন্ট্রোল',
        iconKey: 'steadfast',
        linkedIntegrationId: 'steadfast',
      },
    });
    assert.equal(secCreate.status, 200);
    const customSecId = secCreate.data.section.id;
    assert.ok(customSecId);

    // Create custom folder inside custom section
    const folderCreate = await reqJson(
      baseUrl,
      `/api/admin/integrations/${customSecId}/permissions/folders`,
      {
        method: 'POST',
        headers: { 'x-test-role': 'super_admin' },
        body: { labelBn: 'জরুরি অনুমোদন' },
      }
    );
    assert.equal(folderCreate.status, 200);
    const customFolderId = folderCreate.data.folder.id;

    // Create custom permission inside that folder bound to steadfast -> book_parcel
    const permCreate = await reqJson(
      baseUrl,
      `/api/admin/integrations/${customSecId}/permissions/custom`,
      {
        method: 'POST',
        headers: { 'x-test-role': 'super_admin' },
        body: {
          labelBn: 'পার্সেল বুক অনুমোদন',
          folderId: customFolderId,
          targetIntegrationId: 'steadfast',
          targetActionKey: 'book_parcel',
          enabled: false,
        },
      }
    );
    assert.equal(permCreate.status, 200);
    const customItem = permCreate.data.item;
    assert.equal(store.isIntegrationPermissionAllowed('steadfast', 'book_parcel'), false);

    // Turn the bound custom permission ON -> book_parcel becomes allowed again
    const toggleCustomOn = await reqJson(
      baseUrl,
      `/api/admin/integrations/${customSecId}/permissions`,
      {
        method: 'PUT',
        headers: { 'x-test-role': 'super_admin' },
        body: { permissions: { [customItem.key]: true } },
      }
    );
    assert.equal(toggleCustomOn.status, 200);
    assert.equal(store.isIntegrationPermissionAllowed('steadfast', 'book_parcel'), true);

    // Built-in folder / built-in permission CANNOT be deleted
    const delBuiltInFolder = await reqJson(
      baseUrl,
      '/api/admin/integrations/steadfast/permissions/folders/booking',
      {
        method: 'DELETE',
        headers: { 'x-test-role': 'super_admin' },
      }
    );
    assert.equal(delBuiltInFolder.status, 400);
    assert.throws(() => store.deleteCustomPermissionFolder('steadfast', 'booking'));
    assert.throws(() => store.deleteCustomPermissionItem('steadfast', 'book_parcel'));

    // Delete custom item, custom folder, custom section
    const delCustomItem = await reqJson(
      baseUrl,
      `/api/admin/integrations/${customSecId}/permissions/custom/${customItem.id}`,
      { method: 'DELETE', headers: { 'x-test-role': 'super_admin' } }
    );
    assert.equal(delCustomItem.status, 200);

    const delCustomFolder = await reqJson(
      baseUrl,
      `/api/admin/integrations/${customSecId}/permissions/folders/${customFolderId}`,
      { method: 'DELETE', headers: { 'x-test-role': 'super_admin' } }
    );
    assert.equal(delCustomFolder.status, 200);

    const delCustomSec = await reqJson(
      baseUrl,
      `/api/admin/permissions/custom-sections/${customSecId}`,
      { method: 'DELETE', headers: { 'x-test-role': 'super_admin' } }
    );
    assert.equal(delCustomSec.status, 200);
    assert.equal(store.getCustomPermissionSections().length, 0);

    // Verify activity logs recorded create, toggle, delete
    const auditLogs = getAllActivityLogsFromStore(true);
    assert.ok(auditLogs.some((l) => l.action === 'Custom Permission Section Created'));
    assert.ok(auditLogs.some((l) => l.action === 'Custom Permission Added'));
    assert.ok(auditLogs.some((l) => l.action === 'Integration Permissions Updated'));
    assert.ok(auditLogs.some((l) => l.action === 'Custom Permission Section Deleted'));

    // Verify secrets masking in getAllPublicStates()
    const sfMeta = store.setSecrets('steadfast', {
      apiKey: 'secret_api_9876',
      secretKey: 'secret_sk_4321',
    });
    store.upsertRecord({
      id: 'steadfast',
      status: 'connected',
      disconnected: false,
      publicConfig: {},
      secretMeta: sfMeta,
      updatedAt: new Date().toISOString(),
    });
    const pubStates = store.getAllPublicStates();
    const sfPub = pubStates.integrations.find((i) => i.id === 'steadfast')!;
    assert.equal(sfPub.secretMeta.apiKey.configured, true);
    assert.equal(sfPub.secretMeta.apiKey.last4, '9876');
    assert.equal(JSON.stringify(pubStates).includes('secret_api_9876'), false);
    assert.equal(JSON.stringify(pubStates).includes('secret_sk_4321'), false);
  } finally {
    server.close();
    if (hadPreviewLogs && origPreviewLogs !== null) {
      fs.writeFileSync(previewLogsPath, origPreviewLogs, 'utf-8');
    } else if (fs.existsSync(previewLogsPath)) {
      fs.unlinkSync(previewLogsPath);
    }
  }

  console.log('4. Verifying source invariants across Integration & Permissions UI + server.ts...');
  const integrationUi = fs.readFileSync('src/components/admin/AdminIntegrationSettings.tsx', 'utf-8');
  const setupModalUi = fs.readFileSync('src/components/admin/integrations/IntegrationSetupModal.tsx', 'utf-8');
  const logoUi = fs.readFileSync('src/components/admin/integrations/IntegrationLogo.tsx', 'utf-8');
  const musePermUi = fs.readFileSync('src/components/admin/AdminMusePermissions.tsx', 'utf-8');
  const intPermUi = fs.readFileSync('src/components/admin/IntegrationPermissionSection.tsx', 'utf-8');
  const gmailPermUi = fs.readFileSync('src/components/admin/GmailPermissionsSection.tsx', 'utf-8');
  const tgPermUi = fs.readFileSync('src/components/admin/TelegramPermissionsSection.tsx', 'utf-8');
  const smsPermUi = fs.readFileSync('src/components/admin/SmsPermissionsSection.tsx', 'utf-8');
  const folderPermUi = fs.readFileSync('src/components/admin/permissions/FolderPermissionSection.tsx', 'utf-8');
  const serverCode = fs.readFileSync('server.ts', 'utf-8');

  // Zero window.confirm / window.alert / window.open
  for (const [name, src] of [
    ['AdminIntegrationSettings', integrationUi],
    ['IntegrationSetupModal', setupModalUi],
    ['FolderPermissionSection', folderPermUi],
    ['IntegrationPermissionSection', intPermUi],
    ['GmailPermissionsSection', gmailPermUi],
    ['TelegramPermissionsSection', tgPermUi],
    ['SmsPermissionsSection', smsPermUi],
  ]) {
    assert.equal(src.includes('window.confirm'), false, `${name} must not use window.confirm`);
    assert.equal(src.includes('window.alert'), false, `${name} must not use window.alert`);
    assert.equal(src.includes('window.open'), false, `${name} must not use window.open`);
  }

  // Clean Integration UI checks
  assert.ok(integrationUi.includes('সংযুক্ত'));
  assert.ok(integrationUi.includes('কানেক্ট'));
  assert.ok(integrationUi.includes('নিজস্ব ইন্টিগ্রেশন'));
  assert.ok(
    integrationUi.includes('key ব') ||
      integrationUi.includes('Key বদলান') ||
      integrationUi.includes('কী বদলান')
  );
  assert.equal(integrationUi.includes('sendManualSmsPhone'), false);
  assert.equal(integrationUi.includes('CourierIntegrationsGroup'), false);
  assert.equal(setupModalUi.includes('whereToFindBn'), false, 'No tutorial walls in connect modal');
  assert.equal(setupModalUi.includes('গোপনীয় কী শুধু সার্ভারে এনক্রিপ্টেড'), false);

  // Official logos & zero letter-tile initials
  assert.ok(logoUi.includes('react-icons/si'));
  assert.equal(logoUi.includes('SiOpenai'), false);

  // Muse Permissions preserved byte-level stores + unified FolderPermissionSection adoption
  assert.ok(musePermUi.includes("'settings', 'musePermissions'"));
  assert.ok(musePermUi.includes("'settings', 'musePermissionMeta'"));
  assert.ok(musePermUi.includes('SIDEBAR_TREE_SCHEMA'));
  assert.ok(musePermUi.includes('BUILT_IN_MUSE_PERMISSIONS'));
  assert.ok(musePermUi.includes('নতুন সেকশন'));
  assert.ok(intPermUi.includes('FolderPermissionSection'));
  assert.ok(gmailPermUi.includes('FolderPermissionSection'));
  assert.ok(tgPermUi.includes('FolderPermissionSection'));
  assert.ok(smsPermUi.includes('FolderPermissionSection'));

  // Server enforcement invariants
  for (const key of [
    'book_parcel',
    'bulk_booking',
    'cancel_booking',
    'fraud_check',
    'view_tracking',
    'webhook_status_updates',
    'cod_settlement',
    'send_customer_name',
    'send_customer_phone',
    'send_customer_address',
    'send_order_amount',
  ]) {
    assert.ok(serverCode.includes(`'${key}'`) || serverCode.includes(`"${key}"`), `server.ts enforces ${key}`);
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('ALL TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
