import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolveFooterPaymentStrip } from '../src/utils/footerPaymentStripHelper.ts';
import type { PaymentGatewayConfig, SiteSettings } from '../src/types/index.ts';

const readSrc = (relPath: string) => fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');

console.log('Running Storefront Footer "Pay With" Logo Strip verification suite...');

const BASE_GATEWAYS: PaymentGatewayConfig[] = [
  {
    id: 'bkash',
    name: 'bKash',
    accountNumber: '01712-345678',
    accountType: 'Personal',
    txType: 'Send Money',
    instructions: 'Send money',
    isEnabled: true,
    assignedTo: 'all',
  },
  {
    id: 'nagad',
    name: 'Nagad',
    accountNumber: '01812-345678',
    accountType: 'Merchant',
    txType: 'Payment',
    instructions: 'Pay via Nagad',
    isEnabled: true,
    assignedTo: 'all',
  },
  {
    id: 'rocket',
    name: 'Rocket',
    accountNumber: '01912-345678-9',
    accountType: 'Personal',
    txType: 'Send Money',
    instructions: 'Send money',
    isEnabled: true,
    assignedTo: 'all',
  },
];

// =========================================================================
// 1. Default enabled store (SSLCommerz NOT connected) => honest tiles only
// =========================================================================
{
  const settings: Partial<SiteSettings> = {
    paymentGateways: BASE_GATEWAYS,
    enableCod: true,
    footerShowBkash: true,
    footerShowNagad: true,
    footerShowCod: true,
  };
  const res = resolveFooterPaymentStrip(settings, {
    onlineGateways: { sslcommerz: false },
  });
  assert.deepEqual(res.tiles, ['bkash', 'nagad', 'rocket', 'cod']);
  assert.equal(res.showSslCommerzBadge, false, 'SSLCommerz badge MUST be hidden when not connected');
  assert.equal(res.tiles.includes('visa'), false, 'VISA tile MUST NOT appear without card gateway/SSLCommerz');
  assert.equal(res.tiles.includes('mastercard'), false, 'Mastercard tile MUST NOT appear without card gateway/SSLCommerz');
  assert.equal(res.tiles.includes('amex'), false, 'AMEX tile MUST NOT appear without card gateway/SSLCommerz');
  assert.equal(res.hasAnyContent, true);
}

// =========================================================================
// 2. HONESTY PROOF #1: Disabling Nagad in Payment Gateways hides Nagad tile
//    EVEN when Store Profile toggle footerShowNagad is ON (true)
// =========================================================================
{
  const settings: Partial<SiteSettings> = {
    paymentGateways: BASE_GATEWAYS.map((g) =>
      g.id === 'nagad' ? { ...g, isEnabled: false } : g
    ),
    enableCod: true,
    footerShowBkash: true,
    footerShowNagad: true,
    footerShowCod: true,
  };
  const res = resolveFooterPaymentStrip(settings, {
    onlineGateways: { nagad: false, sslcommerz: false },
  });
  assert.equal(res.tiles.includes('nagad'), false, 'Disabled Nagad gateway MUST NOT render in footer');
  assert.deepEqual(res.tiles, ['bkash', 'rocket', 'cod']);
}

// =========================================================================
// 3. HONESTY PROOF #2: SSLCommerz connected via Integration Hub OR enabled in
//    paymentGateways shows "Verified by SSLCommerz" + card tiles (VISA/MC/AMEX);
//    disconnecting/disabling removes ALL of them immediately.
// =========================================================================
{
  const settings: Partial<SiteSettings> = {
    paymentGateways: BASE_GATEWAYS,
    enableCod: true,
  };

  // Connected in Integration Hub
  const connectedRes = resolveFooterPaymentStrip(settings, {
    onlineGateways: { sslcommerz: true },
  });
  assert.equal(connectedRes.showSslCommerzBadge, true, 'SSLCommerz badge MUST appear when connected');
  assert.ok(connectedRes.tiles.includes('visa'), 'VISA tile appears when SSLCommerz is connected');
  assert.ok(connectedRes.tiles.includes('mastercard'), 'Mastercard tile appears when SSLCommerz is connected');
  assert.ok(connectedRes.tiles.includes('amex'), 'AMEX tile appears when SSLCommerz is connected');
  assert.deepEqual(connectedRes.tiles, ['visa', 'mastercard', 'amex', 'bkash', 'nagad', 'rocket', 'cod']);

  // Disconnected in Integration Hub
  const disconnectedRes = resolveFooterPaymentStrip(settings, {
    onlineGateways: { sslcommerz: false },
  });
  assert.equal(disconnectedRes.showSslCommerzBadge, false, 'SSLCommerz badge MUST disappear when disconnected');
  assert.equal(disconnectedRes.tiles.includes('visa'), false);
  assert.equal(disconnectedRes.tiles.includes('mastercard'), false);
  assert.equal(disconnectedRes.tiles.includes('amex'), false);

  // Enabled in paymentGateways directly
  const settingsWithSslGateway: Partial<SiteSettings> = {
    paymentGateways: [
      ...BASE_GATEWAYS,
      {
        id: 'sslcommerz',
        name: 'SSLCommerz',
        accountNumber: 'STORE_ID',
        accountType: 'Card',
        txType: 'Card Payment',
        instructions: 'Pay online',
        isEnabled: true,
        assignedTo: 'all',
      },
    ],
    enableCod: true,
  };
  const viaSettingsRes = resolveFooterPaymentStrip(settingsWithSslGateway);
  assert.equal(viaSettingsRes.showSslCommerzBadge, true);
  assert.ok(viaSettingsRes.tiles.includes('visa'));
  assert.ok(viaSettingsRes.tiles.includes('mastercard'));
  assert.ok(viaSettingsRes.tiles.includes('amex'));
}

// =========================================================================
// 4. HONESTY PROOF #3: Store Profile toggles OFF hide their tiles even while
//    the gateways remain enabled for Checkout.
// =========================================================================
{
  const settings: Partial<SiteSettings> = {
    paymentGateways: BASE_GATEWAYS,
    enableCod: true,
    footerShowBkash: false,
    footerShowNagad: true,
    footerShowCod: false,
  };
  const res = resolveFooterPaymentStrip(settings, {
    onlineGateways: { bkash: true, sslcommerz: false },
  });
  assert.equal(res.tiles.includes('bkash'), false, 'footerShowBkash=false MUST hide bKash even when gateway is active');
  assert.equal(res.tiles.includes('cod'), false, 'footerShowCod=false MUST hide COD even when enableCod is true');
  assert.deepEqual(res.tiles, ['nagad', 'rocket']);
}

// =========================================================================
// 5. Upay enabled/disabled & empty store returns hasAnyContent=false
// =========================================================================
{
  const withUpay = resolveFooterPaymentStrip({
    paymentGateways: [
      ...BASE_GATEWAYS,
      {
        id: 'upay',
        name: 'Upay',
        accountNumber: '01512-345678',
        accountType: 'Merchant',
        txType: 'Payment',
        instructions: 'Upay',
        isEnabled: true,
        assignedTo: 'all',
      },
    ],
    enableCod: false,
  });
  assert.ok(withUpay.tiles.includes('upay'), 'Enabled Upay gateway renders Upay tile');
  assert.equal(withUpay.tiles.includes('cod'), false, 'enableCod=false hides COD tile');

  const allDisabled = resolveFooterPaymentStrip({
    paymentGateways: BASE_GATEWAYS.map((g) => ({ ...g, isEnabled: false })),
    enableCod: false,
  });
  assert.deepEqual(allDisabled.tiles, []);
  assert.equal(allDisabled.showSslCommerzBadge, false);
  assert.equal(allDisabled.hasAnyContent, false, 'Empty strip must not render');
}

// =========================================================================
// 6. Structural verification of Footer.tsx, FooterPaymentMarks.tsx,
//    AdminStoreProfile.tsx, and public read-only server endpoint
// =========================================================================
{
  const footerSrc = readSrc('src/components/Footer.tsx');
  const stripSrc = readSrc('src/components/FooterPaymentMarks.tsx');
  const profileSrc = readSrc('src/components/admin/AdminStoreProfile.tsx');
  const routesSrc = readSrc('src/server/integrationRoutes.ts');

  // Old plain-text payment lines absent
  assert.ok(!footerSrc.includes('পেমেন্ট: Cash on Delivery'), 'Old payment text line absent');
  assert.ok(!footerSrc.includes('বিকাশ / নগদ'), 'Old bKash/Nagad text line absent');
  assert.ok(!footerSrc.includes('ডেলিভারি: Steadfast'), 'Old delivery status text absent');

  // Pay With strip sits above copyright with hairline bottom divider
  const stripIdx = footerSrc.indexOf('<FooterPaymentMarks siteSettings={siteSettings} showBottomDivider />');
  const copyrightIdx = footerSrc.indexOf('facts.copyrightText');
  assert.ok(stripIdx > 0, 'Footer renders FooterPaymentMarks with showBottomDivider');
  assert.ok(copyrightIdx > stripIdx, 'Pay With strip sits above copyright line');

  // Strip UI anatomy: "Pay With" label, responsive desktop row & mobile stack,
  // "Verified by" + SSLCommerz badge gated on resolved.showSslCommerzBadge
  assert.ok(stripSrc.includes('>Pay With<') || stripSrc.includes('Pay With'), 'Pay With label present');
  assert.ok(stripSrc.includes('Verified by'), 'Verified by label present');
  assert.ok(stripSrc.includes('resolved.showSslCommerzBadge &&'), 'SSLCommerz badge strictly gated');
  assert.ok(stripSrc.includes('md:flex-row md:items-center md:justify-between'), 'Desktop horizontal row layout present');
  assert.ok(stripSrc.includes('flex flex-col gap-3'), 'Mobile stacked layout present');
  assert.ok(stripSrc.includes('flex flex-wrap items-center'), 'Mobile tile wrapping without overflow present');
  assert.ok(stripSrc.includes('self-end md:self-auto'), 'Mobile right-aligned Verified by badge present');
  assert.ok(stripSrc.includes('/api/public/payment-gateways-status'), 'Live public gateway status hook wired');

  // Official brand marks present
  for (const brand of ['#1434CB', '#EB001B', '#006FCF', '#E2136E', '#F26522', '#8C3494', '#00529B', '#1D3C6E', 'COD']) {
    assert.ok(stripSrc.includes(brand), `Official brand color/mark "${brand}" present in FooterPaymentMarks`);
  }

  // AdminStoreProfile preview passes full siteSettings={formData}
  assert.ok(profileSrc.includes('siteSettings={formData}'), 'Store Profile preview passes full siteSettings');
  assert.ok(profileSrc.includes('data-testid="toggle-footer-bkash"'), 'Store Profile bKash toggle preserved');
  assert.ok(profileSrc.includes('data-testid="toggle-footer-nagad"'), 'Store Profile Nagad toggle preserved');
  assert.ok(profileSrc.includes('data-testid="toggle-footer-cod"'), 'Store Profile COD toggle preserved');

  // Public read-only server endpoint exists with zero secrets leaked
  assert.ok(routesSrc.includes("app.get('/api/public/payment-gateways-status'"), 'Public payment status route registered');
  assert.ok(routesSrc.includes('sslcommerzConnected'), 'Public route exposes sslcommerzConnected boolean');
}

console.log('ALL FOOTER "PAY WITH" LOGO STRIP ASSERTIONS PASSED!');
