import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildAccountTypeSplitSlices,
  computeCollectionsByGateway,
  evaluateGatewayCompleteness,
  hasNonStandardBDMobileWarning,
  maskGatewayAccountNumber,
  summarizeGatewayScopes,
} from '../src/utils/paymentGatewaysHelpers.ts';
import { DEFAULT_PAYMENT_GATEWAYS } from '../src/data/initialSettings.ts';
import type { Order, PaymentGatewayConfig } from '../src/types/index.ts';

const componentPath = path.resolve('src/components/admin/AdminPaymentGateways.tsx');
const componentSrc = fs.readFileSync(componentPath, 'utf8');

// 1. Fix 1: Account number masking shows only last 3 digits
assert.equal(maskGatewayAccountNumber('01719143897'), '01••• •••897', 'bKash 11-digit masked to last 3 digits');
assert.equal(maskGatewayAccountNumber('01887713212'), '01••• •••212', 'Nagad 11-digit masked to last 3 digits');
assert.equal(maskGatewayAccountNumber('01912-345678-9'), '01••• •••789', 'Rocket hyphenated 12-digit masked to last 3 digits');
assert.equal(maskGatewayAccountNumber(''), '—', 'Empty number renders em dash');

// 2. Fix 2: Non-blocking BD 11-digit mobile check
assert.equal(hasNonStandardBDMobileWarning(DEFAULT_PAYMENT_GATEWAYS[0]), false, 'bKash valid 11-digit passes without warning');
assert.equal(hasNonStandardBDMobileWarning(DEFAULT_PAYMENT_GATEWAYS[1]), false, 'Nagad valid 11-digit passes without warning');
assert.equal(hasNonStandardBDMobileWarning(DEFAULT_PAYMENT_GATEWAYS[2]), true, 'Rocket 01912-345678-9 (12 digits) triggers non-blocking warning');
assert.equal(
  hasNonStandardBDMobileWarning({ id: 'visa', name: 'Visa Card', accountType: 'Card', accountNumber: '4111-XXXX-XXXX-1111' }),
  false,
  'Card account type does not trigger BD mobile warning'
);

// 3. Fix 3 / C3: Checkout Scope Coverage bar chart deleted & scope summary accurate
assert.ok(!componentSrc.includes('SaasBarChart'), 'SaasBarChart must be removed');
assert.ok(!componentSrc.includes('Checkout Scope Coverage'), 'Checkout Scope Coverage chart must be removed');
const scopeRes = summarizeGatewayScopes(DEFAULT_PAYMENT_GATEWAYS);
assert.equal(scopeRes.allVisibleEverywhere, true, 'Default gateways all have assignedTo=all');

// 4. Fix 4: Single Deep Teal Save button (no duplicate footer save button)
const handleSaveButtons = componentSrc.match(/onClick=\{\(\) => handleSave\(\)\}/g) || [];
assert.equal(handleSaveButtons.length, 1, 'Exactly ONE Save button must exist on the Payment Gateways tab');
assert.ok(!componentSrc.includes('Apply & Save All Changes'), 'Duplicate footer Save button removed');

// 5. Fix 5: No Live Syncing badge or unverifiable Firestore sync claim
assert.ok(!componentSrc.includes('Live Syncing'), 'Fake Live Syncing badge removed');
assert.ok(
  !componentSrc.includes('permanently saved to Firestore & synced real-time'),
  'Unverifiable Firestore sync claim removed'
);
assert.ok(componentSrc.includes('paymentGatewaysUpdatedAt'), 'Real saved timestamp supported via paymentGatewaysUpdatedAt');

// 6. Fix 6: Full Advance Payment copy names ONLY configured methods — never "or Card"
assert.ok(!componentSrc.includes('or Card'), 'Full Advance Payment must not mention Card when only MFS configured');

// 7. Fix 7: Clear customer instruction help text
assert.ok(
  componentSrc.includes('ক্রেতার জন্য নির্দেশনা — চেকআউট পেজে দেখানো হয়') &&
    componentSrc.includes('Customer instructions — shown on the checkout page'),
  'Customer instructions help text present in BN and EN'
);

// 8. Fix 8: High contrast label for General Payment Notice
assert.ok(
  componentSrc.includes('General Payment Notice / Instructions Banner') &&
    componentSrc.includes('text-slate-800 dark:text-slate-100'),
  'General Payment Notice label has dark-slate readable contrast'
);

// 9. Fix 9 & C1/C2: No decorative SaasDonutChart repeating 3x; palette-only C2 donut
assert.ok(!componentSrc.includes('SaasDonutChart'), 'SaasDonutChart replaced by C1 status summary and C2 palette donut');
const slices = buildAccountTypeSplitSlices(DEFAULT_PAYMENT_GATEWAYS);
assert.equal(slices.length, 2, 'Two account types (Personal, Merchant)');
assert.equal(slices[0].value, 2);
assert.equal(slices[1].value, 1);
assert.ok(
  slices.every((s) => s.color !== '#F2A007' && s.color !== '#EA580C'),
  'Marigold/Orange never used as a chart series'
);

// 10. Fix 10: "Cash Out" removed from descriptive copy and modal quick-fill tags
assert.ok(!componentSrc.includes('Cash Out'), 'Cash Out removed from tab copy and quick tags');

// 11. Part B: Completeness, Quick Add "Not Configured", Inactive section conditional
assert.equal(evaluateGatewayCompleteness(DEFAULT_PAYMENT_GATEWAYS[0]).isComplete, true);
assert.equal(
  evaluateGatewayCompleteness({ accountNumber: '01712345678', txType: 'Send Money', instructions: '' }).isComplete,
  false
);
assert.ok(componentSrc.includes('কনফিগার করা হয়নি') && componentSrc.includes('Not Configured'));
assert.ok(componentSrc.includes('disabledGateways.length > 0'), 'Inactive section renders only when disabled gateways exist');

// 12. Part C4: Real Collections by Gateway summary (0 usage for MFS with COD-only/empty orders, COD listed separately)
const sampleOrders: Partial<Order>[] = [
  { id: '1', paymentMethod: 'Cash on Delivery', paymentOptionType: 'cod', orderStatus: 'Delivered', paymentStatus: 'Paid', totalAmount: 1200 },
  { id: '2', paymentMethod: 'Cash on Delivery', paymentOptionType: 'cod', orderStatus: 'Cancelled', paymentStatus: 'Pending', totalAmount: 900 },
  { id: '3', paymentMethod: 'bKash', paymentOptionType: 'full', orderStatus: 'Pending', paymentStatus: 'Pending Verification', totalAmount: 1500, paidAmount: 0 },
  { id: '4', paymentMethod: 'Nagad', paymentOptionType: 'delivery_only', orderStatus: 'Confirmed', paymentStatus: 'Verified', deliveryCharge: 120, totalAmount: 1020 },
  { id: '5', paymentMethod: 'bKash', paymentOptionType: 'full', orderStatus: 'Rejected', paymentStatus: 'Rejected', totalAmount: 800, paidAmount: 800 },
];
const summary = computeCollectionsByGateway(DEFAULT_PAYMENT_GATEWAYS, sampleOrders as Order[], true);
const bkashRow = summary.rows.find((r) => r.gatewayId === 'bkash')!;
const nagadRow = summary.rows.find((r) => r.gatewayId === 'nagad')!;
const rocketRow = summary.rows.find((r) => r.gatewayId === 'rocket')!;
assert.equal(bkashRow.ordersCount, 1, 'Rejected bKash order excluded');
assert.equal(bkashRow.amountCollected, 0, 'Pending unverified bKash order shows 0 collected');
assert.equal(nagadRow.ordersCount, 1);
assert.equal(nagadRow.amountCollected, 120, 'Verified delivery_only Nagad order counts delivery fee');
assert.equal(rocketRow.ordersCount, 0);
assert.equal(rocketRow.amountCollected, 0);
assert.equal(summary.codRow.ordersCount, 1, 'Cancelled COD order excluded');
assert.equal(summary.codRow.amountCollected, 1200, 'Delivered COD order collected counted separately');

// Empty orders produces honest zeros
const emptySummary = computeCollectionsByGateway(DEFAULT_PAYMENT_GATEWAYS, [], true);
assert.equal(emptySummary.rows.every((r) => r.ordersCount === 0 && r.amountCollected === 0), true);
assert.equal(emptySummary.codRow.ordersCount, 0);

// 13. Part D: accountHolderName optional & no window.confirm
assert.ok(componentSrc.includes('accountHolderName'), 'Optional accountHolderName supported');
assert.ok(!/\bconfirm\s*\(/.test(componentSrc), 'window.confirm replaced by in-app delete confirmation modal');

// 14. Zero subtitles
assert.ok(!componentSrc.includes('Active vs disabled methods'));
assert.ok(!componentSrc.includes('Configured account categories'));
assert.ok(!componentSrc.includes('Active vs configured per checkout rule'));
assert.ok(!componentSrc.includes('Click Edit on any card'));
assert.ok(!componentSrc.includes('Set up payment account details for checkout'));

// 15. Stored defaults untouched
const sampleGateway: PaymentGatewayConfig = DEFAULT_PAYMENT_GATEWAYS[2];
assert.equal(sampleGateway.accountNumber, '01912-345678-9');
assert.equal(sampleGateway.assignedTo, 'all');

console.log('ALL payment-gateways-rebuild tests passed!');
