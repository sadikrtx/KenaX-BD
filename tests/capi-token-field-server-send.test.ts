import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getMetaConfig, getMetaConnectionStatus } from '../src/lib/metaAdsService.ts';

function main() {
  // 1. KeyManagementModal must derive fields from CATALOGUE_BY_ID (never dead-end when secretMeta is empty)
  const keyModalSrc = fs.readFileSync(
    path.resolve('src/components/admin/integrations/IntegrationKeyModals.tsx'),
    'utf8'
  );
  assert.ok(keyModalSrc.includes('CATALOGUE_BY_ID[integration.id]?.fields'), 'KeyManagementModal must load secret fields from catalogue');
  assert.ok(keyModalSrc.includes('baseIntegrationId'), 'KeyManagementModal must strip _test/_production suffixes');
  assert.ok(keyModalSrc.includes("placeholder: 'CAPI Access Token'") || keyModalSrc.includes("'CAPI Access Token'"), 'Exact placeholder "CAPI Access Token" required');
  assert.ok(keyModalSrc.includes('<span>Save Key</span>'), 'Save Key button label required');
  assert.equal(keyModalSrc.includes('কোনো গোপন Key সংরক্ষিত নেই।'), false, 'Broken dead-end message must be removed');
  assert.ok(keyModalSrc.includes('saveMetaCapiToken'), 'KeyManagementModal must route meta_ads capiToken through server vault endpoint');
  assert.ok(keyModalSrc.includes('autoComplete="new-password"'), 'Secret inputs must use password autocomplete protection');
  assert.ok(keyModalSrc.includes('hasAnyConfiguredSecret && ('), 'Revoke section must only appear when a secret is stored');
  const intSettingsSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminIntegrationSettings.tsx'),
    'utf8'
  );
  assert.ok(intSettingsSrc.includes("metaExisting.status === 'connected'") && intSettingsSrc.includes("integration-replace-key-"), 'AdminIntegrationSettings must prevent false Connected without token and expose Replace Key on partial cards');
  console.log('✓ 1. Replace Key modal renders CAPI Access Token password input + Save Key + Delete only when saved');

  // 2. AdminFacebookAds Setup Row 2 has full Password + Save + Replace + Delete + gated Server CAPI toggle
  const adminFbSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminFacebookAds.tsx'),
    'utf8'
  );
  assert.ok(adminFbSrc.includes('handleSaveCapiToken'), 'AdminFacebookAds must handle inline CAPI token save/replace');
  assert.ok(adminFbSrc.includes('handleDeleteCapiToken'), 'AdminFacebookAds must handle 2-step CAPI token delete');
  assert.ok(adminFbSrc.includes('handleToggleServerCapi'), 'AdminFacebookAds must provide Server CAPI toggle handler');
  assert.ok(adminFbSrc.includes('disabled={!canManageMeta || !savedHasToken}'), 'Server CAPI toggle must be disabled when no token is saved');
  assert.ok(adminFbSrc.includes('••••••••••••{vaultCapiMeta.last4'), 'Stored token must be masked to last4 only');
  assert.ok(adminFbSrc.includes("t('সেট আছে', 'Set')") && adminFbSrc.includes("t('সেট নেই', 'Not set')"), 'Honest Set/Not set badge required');
  assert.ok(adminFbSrc.includes('delete (nextMeta as any).capiToken;'), 'Raw token must never persist into client siteSettings');
  console.log('✓ 2. AdminFacebookAds Setup CAPI token flow & gated Server CAPI toggle verified');

  // 3. Server route validates, protects with Super Admin, stores in vault, redacts token
  const routesSrc = fs.readFileSync(path.resolve('src/server/integrationRoutes.ts'), 'utf8');
  assert.ok(routesSrc.includes("app.post('/api/admin/integrations/meta_ads/capi-token', deps.requireSuperAdminStaff"), 'Dedicated Super Admin capi-token endpoint required');
  assert.ok(routesSrc.includes('store.setSecrets(storageId, mergedSecrets)'), 'Token must persist only in server secret vault');
  assert.ok(!routesSrc.includes('token: cleanToken'), 'Raw token must never be returned in API response');
  assert.ok(routesSrc.includes('Authorization: `Bearer ${cleanToken}`'), 'Graph API check must use Authorization Bearer header');
  console.log('✓ 3. Server vault route security & token redaction verified');

  // 4. metaAdsService uses Authorization header (never ?access_token=), honors capiEnabled, redacts errors
  const metaSvcSrc = fs.readFileSync(path.resolve('src/lib/metaAdsService.ts'), 'utf8');
  assert.equal(metaSvcSrc.includes('?access_token='), false, 'Never put access_token in URL query string');
  assert.ok(metaSvcSrc.includes('Authorization: `Bearer ${accessToken}`'), 'Must pass token via Authorization header');
  assert.ok(metaSvcSrc.includes('Server CAPI toggle is OFF'), 'Must skip send when capiEnabled toggle is OFF');
  assert.ok(metaSvcSrc.includes("normalizedCustomData.currency = 'BDT'"), 'Default currency must be BDT when value is present');
  assert.ok(metaSvcSrc.includes('redactSecret('), 'Errors and logs must redact token substrings');
  assert.ok(metaSvcSrc.includes('sha256Node(u.email)') && metaSvcSrc.includes('sha256Node(normalizeBdPhoneForMeta(u.phone))'), 'Email & BD phone must be SHA-256 hashed');

  const cfg = getMetaConfig(true);
  if (!cfg.accessToken) {
    assert.equal(cfg.capiEnabled, false, 'capiEnabled must be false when no token is stored');
  }
  const st = getMetaConnectionStatus(true);
  assert.equal((st as any).accessToken, undefined, 'Status endpoint must never expose accessToken');
  if (!st.hasToken) {
    assert.equal(st.capiEnabled, false, 'Status capiEnabled must be false without token');
  }
  console.log('✓ 4. metaAdsService Bearer auth, BDT/content_ids, hashing, redaction & honest status verified');

  // 5. pixelTracker dispatches all 5 funnel events with same eventId, testEventCode, and respects capiEnabled
  const ptSrc = fs.readFileSync(path.resolve('src/utils/pixelTracker.ts'), 'utf8');
  assert.ok(ptSrc.includes('settings?.advertiserSettings?.meta?.capiEnabled === false'), 'dispatchServerCAPI must respect capiEnabled === false');
  assert.ok(ptSrc.includes('getActiveCustomerMetaUserData()'), 'dispatchServerCAPI must pass customer data for server-side SHA-256 hashing');
  for (const ev of ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase']) {
    assert.ok(ptSrc.includes(`dispatchServerCAPI('${ev}',`), `${ev} must dispatch to CAPI with matching eventId`);
  }
  console.log('✓ 5. pixelTracker dispatches PageView/ViewContent/AddToCart/InitiateCheckout/Purchase with dedup event_id');

  console.log('\nALL 5 CAPI TOKEN FIELD & SERVER SEND CHECKS PASSED!');
}

main();
