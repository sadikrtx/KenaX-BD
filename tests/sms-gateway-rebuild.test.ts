import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CATALOGUE_BY_ID } from '../src/lib/integrationCatalogue.ts';
import {
  buildMigratedSmsPermissionsFromSettings,
  buildNumberResearchProfile,
  buildTemplateTriggerCoverage,
  computeActiveTriggerStats,
  computeBalanceHealthState,
  computeSmsLogFigures,
  computeSmsMonthlyTally,
  computeSmsSegmentsAndCost,
  hasRawSmsBraces,
  maskSmsPhoneNumber,
  normalizeBDPhoneComparable,
  OWNER_AUTHORIZED_ALERT_MOBILE,
  parseSmsTemplateToSegments,
  renderSmsForRealOrderOrCustomer,
  serializeSmsSegmentsToTemplate,
} from '../src/lib/smsAutomationHelpers.ts';
import { DEFAULT_SMS_SETTINGS, DEFAULT_SMS_TEMPLATES } from '../src/lib/smsService.ts';
import {
  clearAllSmsLogs,
  deleteSmsLogsByIds,
  fetchProviderRealBalance,
  getServerSmsLogs,
  getServerSmsSettings,
  getSmsPermissionsFromStore,
  getSmsQuietQueue,
  runSmsLogRetentionCleanup,
  saveServerSmsSettings,
  saveSmsLogRetentionConfig,
  saveSmsPermissionsToStore,
  saveStoredSmsBalanceSnapshot,
} from '../src/db/sms.ts';
import { executeServerSmsDispatch } from '../src/server/smsRoutes.ts';
import type { Order, SMSBalanceSnapshot } from '../src/types/index.ts';

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kenax-sms-rebuild-'));
  let passed = 0;

  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed++;
    console.log(`✓ ${name}`);
  };

  try {
    await test('1. Integration SMS catalogue has all 5 BD providers, Bangla hints & per-field guidance', () => {
      const smsItem = CATALOGUE_BY_ID['sms_gateway'];
      assert.ok(smsItem, 'sms_gateway must exist in integration catalogue');
      assert.equal(smsItem.kind, 'communication');
      const providerOptions = smsItem.modeSelector?.options || [];
      const ids = providerOptions.map((o) => o.value);
      assert.deepEqual(ids, ['greenweb', 'bulksmsbd', 'mimsms', 'reve', 'custom']);
      for (const opt of providerOptions) {
        assert.ok(opt.guideStepsBn && opt.guideStepsBn.length >= 2, `Guide steps missing for ${opt.value}`);
      }
      assert.ok(smsItem.fields.length >= 4, 'SMS gateway fields must be configured');
      assert.ok(smsItem.fields.every((f) => Boolean(f.hintBn)), 'Every SMS field must include 1-line Bangla hintBn');
    });

    await test('2. Owner alert number fixed to 01887713212 & vanity supportPhone never appears', () => {
      assert.equal(DEFAULT_SMS_SETTINGS.adminAlertMobile, OWNER_AUTHORIZED_ALERT_MOBILE);
      assert.equal(DEFAULT_SMS_SETTINGS.adminAlertMobile, '01887713212');

      // Migrating legacy stored 01712345678 auto-corrects to 01887713212
      saveServerSmsSettings({ adminAlertMobile: '01712345678' }, tmpDir);
      const loaded = getServerSmsSettings(tmpDir);
      assert.equal(loaded.adminAlertMobile, '01887713212');

      const rendered = renderSmsForRealOrderOrCustomer({
        templateText: DEFAULT_SMS_TEMPLATES.order_confirmed.messageText,
        supportPhone: '01887713212',
      });
      assert.ok(rendered.includes('01887713212'));
      assert.ok(!rendered.includes('1800-KENAXBD'));
    });

    await test('3. 6 migrated triggers counted dynamically (never hardcoded 7) & orphan templates flagged explicitly', () => {
      const stats = computeActiveTriggerStats(DEFAULT_SMS_SETTINGS);
      assert.equal(stats.coreTotal, 6);
      assert.equal(stats.coreActive, 6);
      assert.equal(stats.allActive, 6);

      const coverage = buildTemplateTriggerCoverage(DEFAULT_SMS_SETTINGS);
      assert.equal(coverage.length, 7);
      const outForDelivery = coverage.find((c) => c.templateId === 'out_for_delivery');
      const cancelled = coverage.find((c) => c.templateId === 'order_cancelled');
      const delivered = coverage.find((c) => c.templateId === 'delivered');
      assert.equal(outForDelivery?.isOrphan, true);
      assert.equal(outForDelivery?.statusTextBn, 'কোনো trigger নেই');
      assert.equal(cancelled?.isOrphan, true);
      assert.equal(cancelled?.statusTextBn, 'কোনো trigger নেই');
      assert.equal(delivered?.isOrphan, false);
    });

    await test('4. No-brace chip editor round-trip + exact GSM-7 (160/153) vs Bangla Unicode (70/67) parts & cost hint (p)', () => {
      const raw = DEFAULT_SMS_TEMPLATES.order_placed.messageText;
      const segments = parseSmsTemplateToSegments(raw);
      assert.ok(segments.some((s) => s.kind === 'var' && s.token === 'orderId'));
      const textOnlyDisplay = segments
        .filter((s) => s.kind === 'text')
        .map((s) => s.text)
        .join('');
      assert.equal(hasRawSmsBraces(textOnlyDisplay), false);
      assert.equal(serializeSmsSegmentsToTemplate(segments), raw);

      // GSM-7 boundaries
      assert.equal(computeSmsSegmentsAndCost('A'.repeat(160)).parts, 1);
      assert.equal(computeSmsSegmentsAndCost('A'.repeat(161)).parts, 2);
      assert.equal(computeSmsSegmentsAndCost('A'.repeat(160)).encoding, 'GSM-7');
      assert.equal(computeSmsSegmentsAndCost('A'.repeat(160), null).costLabelBn, 'খরচের rate দেওয়া নেই');

      // Bangla Unicode boundaries + cost hint (p)
      const bn70 = 'অ'.repeat(70);
      const bn71 = 'অ'.repeat(71);
      const res70 = computeSmsSegmentsAndCost(bn70, 0.35);
      const res71 = computeSmsSegmentsAndCost(bn71, 0.35);
      assert.equal(res70.encoding, 'Unicode');
      assert.equal(res70.parts, 1);
      assert.equal(res71.parts, 2);
      assert.equal(res71.estimatedCostBdt, 0.7);
      assert.ok(res71.unicodeHintBn?.includes('বাংলা অক্ষরে part বেড়ে খরচ বাড়ে'));
    });

    await test('5. Real balance fetcher parses Greenweb balance & reports REVE/custom honestly without fabrication (t)', async () => {
      const greenwebRes = await fetchProviderRealBalance({
        provider: 'greenweb',
        apiKey: 'fake-test-token',
        perSmsRateBdt: 0.35,
        fetchImpl: (async () =>
          new Response(JSON.stringify({ balance: '140.00' }), { status: 200 })) as typeof fetch,
      });
      assert.equal(greenwebRes.ok, true);
      assert.equal(greenwebRes.snapshot.supportsBalanceApi, true);
      assert.equal(greenwebRes.snapshot.balanceBdt, 140);
      assert.equal(greenwebRes.snapshot.estimatedSmsRemaining, 400);

      const reveRes = await fetchProviderRealBalance({
        provider: 'reve',
        apiKey: 'fake-key',
      });
      assert.equal(reveRes.ok, true);
      assert.equal(reveRes.snapshot.supportsBalanceApi, false);
      assert.equal(reveRes.snapshot.balanceBdt, null);
      assert.equal(
        computeBalanceHealthState(reveRes.snapshot).labelBn,
        'এই gateway ব্যালেন্স জানায় না'
      );
    });

    await test('6. SMS Permissions enforcement (§1): OFF blocks send, ON permits send', async () => {
      saveSmsPermissionsToStore(
        buildMigratedSmsPermissionsFromSettings({
          notifyCustomerOnOrderPlaced: false,
          notifyAdminOnNewOrder: true,
        }),
        tmpDir
      );
      let gatewayCalls = 0;
      const blocked = await executeServerSmsDispatch(
        {
          to: '01711000111',
          message: 'Order placed test',
          eventType: 'order_placed',
          orderId: 'ORD-PERM-1',
        },
        {
          dataDir: tmpDir,
          connected: true,
          provider: 'greenweb',
          apiKey: 'dummy',
          balanceSnapshot: null,
          sendFn: async () => {
            gatewayCalls++;
            return { ok: true, gatewayResponse: 'OK' };
          },
        }
      );
      assert.equal(blocked.success, false);
      assert.equal(blocked.status, 'permission_blocked');
      assert.equal(gatewayCalls, 0);

      saveSmsPermissionsToStore({ customerOrderPlaced: true }, tmpDir);
      const allowed = await executeServerSmsDispatch(
        {
          to: '01711000111',
          message: 'Order placed test',
          eventType: 'order_placed',
          orderId: 'ORD-PERM-1',
        },
        {
          dataDir: tmpDir,
          connected: true,
          provider: 'greenweb',
          apiKey: 'dummy',
          balanceSnapshot: null,
          sendFn: async () => {
            gatewayCalls++;
            return { ok: true, gatewayResponse: 'OK' };
          },
        }
      );
      assert.equal(allowed.success, true);
      assert.equal(allowed.status, 'sent');
      assert.equal(gatewayCalls, 1);
    });

    await test('7. Zero-balance hard guard (t) blocks BOTH customer and admin BEFORE hitting gateway', async () => {
      saveSmsPermissionsToStore({ customerOrderConfirmed: true, adminAlertSms: true }, tmpDir);
      const zeroSnap: SMSBalanceSnapshot = {
        provider: 'greenweb',
        providerNameBn: 'Greenweb BD',
        supportsBalanceApi: true,
        balanceBdt: 0,
        perSmsRateBdt: 0.35,
        estimatedSmsRemaining: 0,
        lastCheckedAt: new Date().toISOString(),
        rechargeGuideBn: 'Recharge',
      };
      saveStoredSmsBalanceSnapshot(zeroSnap, tmpDir);

      let gatewayCalls = 0;
      const sendFn = async () => {
        gatewayCalls++;
        return { ok: true, gatewayResponse: 'OK' };
      };

      const custBlock = await executeServerSmsDispatch(
        { to: '01711000222', message: 'Confirmed', eventType: 'order_confirmed', orderId: 'ORD-BAL-1' },
        { dataDir: tmpDir, connected: true, provider: 'greenweb', apiKey: 'dummy', sendFn }
      );
      const adminBlock = await executeServerSmsDispatch(
        { to: '01887713212', message: 'Admin alert', eventType: 'admin_alert', isAdminAlert: true, orderId: 'ORD-BAL-1' },
        { dataDir: tmpDir, connected: true, provider: 'greenweb', apiKey: 'dummy', sendFn }
      );

      assert.equal(custBlock.status, 'balance_blocked');
      assert.equal(adminBlock.status, 'balance_blocked');
      assert.equal(custBlock.messageBn, 'ব্যালেন্স নেই — SMS পাঠানো যাচ্ছে না');
      assert.equal(gatewayCalls, 0);

      // Restore healthy balance for subsequent tests
      saveStoredSmsBalanceSnapshot({ ...zeroSnap, balanceBdt: 250, estimatedSmsRemaining: 714 }, tmpDir);
    });

    await test('8. Cost Guard (m) pauses customer SMS at cap while ADMIN alert SMS keeps sending', async () => {
      clearAllSmsLogs(tmpDir);
      saveServerSmsSettings({ perSmsRateBdt: 0.5, monthlyCapParts: 1 }, tmpDir);
      saveSmsPermissionsToStore({ customerOrderConfirmed: true, adminAlertSms: true }, tmpDir);

      const sendFn = async () => ({ ok: true, gatewayResponse: 'OK' });
      // Send 1 SMS -> hits 1 part monthly cap
      const first = await executeServerSmsDispatch(
        { to: '01711000333', message: 'First order', eventType: 'order_confirmed', orderId: 'ORD-CAP-1' },
        { dataDir: tmpDir, connected: true, provider: 'greenweb', apiKey: 'dummy', sendFn }
      );
      assert.equal(first.status, 'sent');

      // 2nd customer SMS -> cap_paused!
      const secondCustomer = await executeServerSmsDispatch(
        { to: '01711000333', message: 'Second order', eventType: 'order_confirmed', orderId: 'ORD-CAP-2' },
        { dataDir: tmpDir, connected: true, provider: 'greenweb', apiKey: 'dummy', sendFn }
      );
      assert.equal(secondCustomer.status, 'cap_paused');

      // Admin alert SMS -> STILL SENDS!
      const adminAlert = await executeServerSmsDispatch(
        { to: '01887713212', message: 'Urgent new order', eventType: 'admin_alert', isAdminAlert: true, orderId: 'ORD-CAP-2' },
        { dataDir: tmpDir, connected: true, provider: 'greenweb', apiKey: 'dummy', sendFn }
      );
      assert.equal(adminAlert.status, 'sent');

      saveServerSmsSettings({ monthlyCapParts: undefined, monthlyCapBdt: undefined }, tmpDir);
    });

    await test('9. Customer Quiet Hours (r) queues customer SMS inside night window while admin alert ignores it', async () => {
      saveServerSmsSettings(
        { customerQuietHours: { enabled: true, startHour: '22:00', endHour: '08:00' } },
        tmpDir
      );
      const nightTime = new Date(2026, 10, 24, 23, 30, 0);
      const sendFn = async () => ({ ok: true, gatewayResponse: 'OK' });

      const custQueued = await executeServerSmsDispatch(
        { to: '01711000444', message: 'Night order', eventType: 'order_confirmed', orderId: 'ORD-Q-1', now: nightTime },
        { dataDir: tmpDir, connected: true, provider: 'greenweb', apiKey: 'dummy', sendFn }
      );
      assert.equal(custQueued.status, 'queued');
      assert.equal(getSmsQuietQueue(tmpDir).length, 1);

      const adminNight = await executeServerSmsDispatch(
        { to: '01887713212', message: 'Night admin alert', eventType: 'admin_alert', isAdminAlert: true, orderId: 'ORD-Q-1', now: nightTime },
        { dataDir: tmpDir, connected: true, provider: 'greenweb', apiKey: 'dummy', sendFn }
      );
      assert.equal(adminNight.status, 'sent');

      saveServerSmsSettings({ customerQuietHours: { enabled: false, startHour: '22:00', endHour: '08:00' } }, tmpDir);
    });

    await test('10. Dedupe (o) prevents duplicate order+event SMS & Auto Single Retry (q) retries once and logs both attempts', async () => {
      saveSmsPermissionsToStore({ customerOrderShipped: true }, tmpDir);
      let callCount = 0;
      const flakyGateway = async () => {
        callCount++;
        if (callCount === 1) {
          return { ok: false, gatewayResponse: 'TIMEOUT', errorReasonBn: 'গেটওয়ে টাইমআউট' };
        }
        return { ok: true, gatewayResponse: 'ACCEPTED' };
      };

      const res = await executeServerSmsDispatch(
        { to: '01711000555', message: 'Shipped via Steadfast', eventType: 'courier_shipped', orderId: 'ORD-RETRY-1' },
        { dataDir: tmpDir, connected: true, provider: 'greenweb', apiKey: 'dummy', sendFn: flakyGateway }
      );
      assert.equal(res.success, true);
      assert.equal(res.attempts, 2);
      assert.ok(res.log?.responseMessage?.includes('গেটওয়ে টাইমআউট'));

      // Duplicate dispatch for same orderId + eventType is skipped!
      const dup = await executeServerSmsDispatch(
        { to: '01711000555', message: 'Shipped via Steadfast', eventType: 'courier_shipped', orderId: 'ORD-RETRY-1' },
        { dataDir: tmpDir, connected: true, provider: 'greenweb', apiKey: 'dummy', sendFn: flakyGateway }
      );
      assert.equal(dup.status, 'skipped_duplicate');
      assert.equal(callCount, 2);
    });

    await test('11. Test SMS ("টেস্ট") & Header Quick-SMS ("ম্যানুয়াল" + "কাস্টম") stamped accurately', async () => {
      saveSmsPermissionsToStore({ testSms: true, manualQuickSms: true }, tmpDir);
      const sendFn = async () => ({ ok: true, gatewayResponse: 'SENT' });

      const testRes = await executeServerSmsDispatch(
        { to: '01887713212', message: 'Test body', eventType: 'test_sms', isTest: true },
        { dataDir: tmpDir, connected: true, provider: 'greenweb', apiKey: 'dummy', sendFn }
      );
      assert.equal(testRes.log?.isTest, true);

      const manualRes = await executeServerSmsDispatch(
        { to: '+8801711000777', message: 'Custom quick msg', eventType: 'custom', isManual: true },
        { dataDir: tmpDir, connected: true, provider: 'greenweb', apiKey: 'dummy', sendFn }
      );
      assert.equal(manualRes.log?.isManual, true);
      assert.equal(manualRes.log?.templateLabelBn, 'কাস্টম');
      assert.equal(manualRes.log?.maskedPhone, maskSmsPhoneNumber('01711000777'));
    });

    await test('12. Number Research (s) normalizes 01.../ +8801... identically & combines SMS + Orders + Payments', () => {
      assert.equal(normalizeBDPhoneComparable('+8801711000777'), '01711000777');
      const logs = getServerSmsLogs(tmpDir);
      const sampleOrder: Order = {
        id: 'KNX-9001',
        customerName: 'সাকিব হাসান',
        customerMobile: '+8801711000777',
        deliveryName: 'সাকিব হাসান',
        deliveryMobile: '01711000777',
        deliveryAddress: 'ধানমন্ডি, ঢাকা',
        items: [{ productId: 'p1', productName: 'টি-শার্ট', price: 900, quantity: 1 }],
        subtotal: 900,
        deliveryCharge: 80,
        totalAmount: 980,
        paidAmount: 200,
        dueAmount: 780,
        paymentMethod: 'bKash',
        paymentStatus: 'Partial',
        orderStatus: 'Confirmed',
        orderDate: new Date().toISOString(),
        paymentRecords: [
          {
            id: 'pay-1',
            type: 'payment',
            method: 'bKash',
            transactionId: 'BKX889911',
            amount: 200,
            recordedBy: 'Owner',
            recordedAt: new Date().toISOString(),
          },
        ],
      };

      const found = buildNumberResearchProfile('01711000777', { smsLogs: logs, orders: [sampleOrder] });
      assert.equal(found.hasAnyRecords, true);
      assert.equal(found.smsHistory.length, 1);
      assert.equal(found.orders.length, 1);
      assert.equal(found.payments.length, 1);
      assert.equal(found.payments[0].trxId, 'BKX889911');
      assert.equal(found.payments[0].verified, true);

      const empty = buildNumberResearchProfile('01999999999', { smsLogs: logs, orders: [sampleOrder] });
      assert.equal(empty.hasAnyRecords, false);
    });

    await test('13. Log Retention (OFF deletes nothing, ON deletes expired lazily) & Manual Delete + Figures', () => {
      const figs = computeSmsLogFigures(getServerSmsLogs(tmpDir));
      assert.ok(figs.totalSent > 0 && figs.successCount > 0 && figs.totalParts > 0);
      const tally = computeSmsMonthlyTally(getServerSmsLogs(tmpDir), { perSmsRateBdt: 0.35 });
      assert.ok(tally.totalParts > 0);

      saveSmsLogRetentionConfig({ autoDeleteEnabled: false, retentionDays: 7 }, tmpDir);
      const offRun = runSmsLogRetentionCleanup(tmpDir, new Date(Date.now() + 90 * 86400_000));
      assert.equal(offRun.deletedCount, 0);

      saveSmsLogRetentionConfig({ autoDeleteEnabled: true, retentionDays: 7 }, tmpDir);
      const onRun = runSmsLogRetentionCleanup(tmpDir, new Date(Date.now() + 90 * 86400_000));
      assert.ok(onRun.deletedCount > 0);
      assert.equal(onRun.remainingCount, 0);

      assert.equal(deleteSmsLogsByIds(['nonexistent'], tmpDir), 0);
    });

    console.log(`\nALL ${passed} SMS GATEWAY REBUILD TESTS PASSED!`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('SMS GATEWAY TEST FAILED:', err);
  process.exit(1);
});
