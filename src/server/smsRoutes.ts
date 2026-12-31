import type express from 'express';
import type {
  SMSBalanceSnapshot,
  SMSLog,
  SMSPermissionsConfig,
  SMSServiceProvider,
  SMSSettings,
  UserRole,
} from '../types/index.ts';
import { integrationsStore } from '../db/integrationsStore.ts';
import { appendActivityLogToStore } from '../db/activityLogs.ts';
import { getAllOrdersFromStore } from '../db/orders.ts';
import {
  appendServerSmsLog,
  clearAllSmsLogs,
  deleteSmsLogsByIds,
  drainSmsQuietQueue,
  enqueueSmsQuietItem,
  fetchProviderRealBalance,
  getServerSmsLogs,
  getServerSmsSettings,
  getSmsLogRetentionConfig,
  getSmsPermissionsFromStore,
  getSmsQuietQueue,
  getStoredSmsBalanceSnapshot,
  hasSmsDispatchedOrderEvent,
  markSmsDispatchedOrderEvent,
  runSmsLogRetentionCleanup,
  saveServerSmsSettings,
  saveSmsLogRetentionConfig,
  saveSmsPermissionsToStore,
  saveStoredSmsBalanceSnapshot,
  sendRawProviderSms,
} from '../db/sms.ts';
import {
  buildNumberResearchProfile,
  computeBalanceHealthState,
  computeSmsLogFigures,
  computeSmsMonthlyTally,
  computeSmsSegmentsAndCost,
  evaluateSmsSendGuard,
  getSmsProviderMeta,
  maskSmsPhoneNumber,
  normalizeBDPhoneComparable,
  OWNER_AUTHORIZED_ALERT_MOBILE,
  SMS_TEMPLATE_LABELS_BN,
} from '../lib/smsAutomationHelpers.ts';

import {
  getSendXRecordKeyForEnv,
  resolveServerRequestEnv,
  type AppEnv,
} from '../lib/appEnv.ts';
import {
  fetchSendxSenderIds,
  fetchSendxSmsStatus,
  SENDX_API_BASE,
  testSendxWebhook,
} from '../db/sms.ts';

export interface SmsIntegrationRuntimeSnapshot {
  connected: boolean;
  integrationId: 'sendx_bd' | 'sms_gateway';
  storageId: string;
  appEnv: AppEnv;
  provider: SMSServiceProvider;
  providerNameBn: string;
  senderId: string;
  apiUrl: string;
  perSmsRateBdt: number | null;
  hasApiKey: boolean;
  isSandbox: boolean;
  gatewayOnline: boolean | null;
  gatewayDeviceLabel: string | null;
  remainingSms: number | null;
  planName: string | null;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessageBn: string | null;
}

export function getSmsIntegrationSnapshot(appEnv: AppEnv = 'test'): SmsIntegrationRuntimeSnapshot {
  // Prefer dedicated SendX BD integration (env-isolated: sendx_bd_test vs sendx_bd)
  const sendxStorageId = getSendXRecordKeyForEnv(appEnv);
  const sendxRec = integrationsStore.getRecord(sendxStorageId);
  const sendxDisconnected = integrationsStore.isDisconnected(sendxStorageId);
  const sendxApiKey = String(integrationsStore.getSecret(sendxStorageId, 'apiKey') || '').trim();
  if (!sendxDisconnected && sendxRec?.status === 'connected' && sendxApiKey) {
    const pub = sendxRec.publicConfig || {};
    const isSandbox = Boolean(pub.isSandbox);
    return {
      connected: true,
      integrationId: 'sendx_bd',
      storageId: sendxStorageId,
      appEnv,
      provider: 'sendx_bd',
      providerNameBn: 'SendX BD',
      senderId: String(pub.senderId || '').trim(),
      apiUrl: SENDX_API_BASE,
      perSmsRateBdt: null,
      hasApiKey: true,
      isSandbox,
      gatewayOnline: typeof pub.gatewayOnline === 'boolean' ? pub.gatewayOnline : null,
      gatewayDeviceLabel:
        typeof pub.gatewayDeviceLabel === 'string' && pub.gatewayDeviceLabel.trim()
          ? pub.gatewayDeviceLabel.trim()
          : null,
      remainingSms:
        typeof pub.remainingSms === 'number' && Number.isFinite(pub.remainingSms)
          ? pub.remainingSms
          : null,
      planName:
        typeof pub.planName === 'string' && pub.planName.trim() ? pub.planName.trim() : null,
      lastTestedAt: sendxRec.lastTestedAt || null,
      lastTestOk: typeof sendxRec.lastTestOk === 'boolean' ? sendxRec.lastTestOk : null,
      lastTestMessageBn: sendxRec.lastTestMessageBn || null,
    };
  }

  // Fallback to legacy generic sms_gateway integration
  const rec = integrationsStore.getRecord('sms_gateway');
  const disconnected = integrationsStore.isDisconnected('sms_gateway');
  const apiKey = String(integrationsStore.getSecret('sms_gateway', 'apiKey') || '').trim();
  const pub = rec?.publicConfig || {};
  const provider = String(pub.provider || 'greenweb') as SMSServiceProvider;
  const meta = getSmsProviderMeta(provider);
  const connected = !disconnected && rec?.status === 'connected' && Boolean(apiKey || pub.apiUrl);
  const rawRate = pub.perSmsRateBdt !== undefined ? Number(pub.perSmsRateBdt) : NaN;
  const perSmsRateBdt = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : null;

  return {
    connected,
    integrationId: 'sms_gateway',
    storageId: 'sms_gateway',
    appEnv,
    provider: meta.id,
    providerNameBn: meta.nameBn,
    senderId: String(pub.senderId || 'KenaX BD').trim() || 'KenaX BD',
    apiUrl: String(pub.apiUrl || meta.defaultEndpoint || '').trim(),
    perSmsRateBdt,
    hasApiKey: Boolean(apiKey),
    isSandbox: false,
    gatewayOnline: null,
    gatewayDeviceLabel: null,
    remainingSms: null,
    planName: null,
    lastTestedAt: rec?.lastTestedAt || null,
    lastTestOk: typeof rec?.lastTestOk === 'boolean' ? rec.lastTestOk : null,
    lastTestMessageBn: rec?.lastTestMessageBn || null,
  };
}

function extractActorFromReq(req: express.Request): {
  actorName: string;
  actorRole: UserRole;
  actorEmail?: string;
} {
  const staff = (req as any).authenticatedStaff || (req as any).staff || null;
  if (staff) {
    return {
      actorName: String(staff.name || staff.email || 'Admin'),
      actorRole: (staff.role || 'admin') as UserRole,
      actorEmail: staff.email,
    };
  }
  const bodyActor = req.body?.actorName || req.headers['x-actor-name'];
  const bodyRole = req.body?.actorRole || req.headers['x-actor-role'] || 'super_admin';
  return {
    actorName: String(bodyActor || 'Admin'),
    actorRole: bodyRole as UserRole,
  };
}

// ---------------------------------------------------------------------------
// PURE TESTABLE DISPATCH ENGINE:
// Enforces: Integration Connected → Dedupe (o) → Permissions (§1) →
// Balance Guard (t) → Monthly Cost Cap (m) → Customer Quiet Hours (r) →
// Single Automatic Retry on Failure (q) → Honest Logging!
// ---------------------------------------------------------------------------

export interface ServerSmsDispatchInput {
  to: string;
  message: string;
  eventType: SMSLog['eventType'];
  orderId?: string;
  recipientName?: string;
  templateLabelBn?: string;
  isTest?: boolean;
  isManual?: boolean;
  isAdminAlert?: boolean;
  bypassDedupe?: boolean;
  now?: Date;
}

export interface ServerSmsDispatchDeps {
  dataDir?: string;
  appEnv?: AppEnv;
  connected?: boolean;
  provider?: SMSServiceProvider;
  senderId?: string;
  apiUrl?: string;
  apiKey?: string;
  apiSecret?: string;
  isSandbox?: boolean;
  perSmsRateBdt?: number | null;
  balanceSnapshot?: SMSBalanceSnapshot | null;
  sendFn?: (args: {
    provider: SMSServiceProvider | string;
    apiKey: string;
    apiSecret?: string;
    senderId: string;
    apiUrl?: string;
    to: string;
    message: string;
    category?: string;
    idempotencyKey?: string;
  }) => Promise<{
    ok: boolean;
    gatewayResponse: string;
    errorReasonBn?: string;
    externalMessageId?: string;
    isSandbox?: boolean;
  }>;
  onRecordActivity?: (summary: string) => void;
  onBalanceWarning?: (messageBn: string, details?: string) => void;
}

export async function executeServerSmsDispatch(
  input: ServerSmsDispatchInput,
  deps: ServerSmsDispatchDeps = {}
): Promise<{
  success: boolean;
  status: SMSLog['status'] | 'skipped_duplicate';
  messageBn: string;
  log?: SMSLog;
  attempts: number;
  isSandbox?: boolean;
}> {
  const now = input.now || new Date();
  const dataDir = deps.dataDir;
  const appEnv: AppEnv = deps.appEnv || 'test';
  const runtime = deps.connected !== undefined ? null : getSmsIntegrationSnapshot(appEnv);
  const connected = deps.connected !== undefined ? deps.connected : Boolean(runtime?.connected);
  const activeStorageId = runtime?.storageId || 'sms_gateway';
  const activeIntegrationId = runtime?.integrationId || 'sms_gateway';
  const provider = deps.provider || runtime?.provider || 'greenweb';
  const senderId =
    deps.senderId !== undefined
      ? deps.senderId
      : runtime?.senderId ?? (provider === 'sendx_bd' ? '' : 'KenaX BD');
  const apiUrl = deps.apiUrl !== undefined ? deps.apiUrl : runtime?.apiUrl || '';
  const apiKey =
    deps.apiKey !== undefined
      ? deps.apiKey
      : String(
          integrationsStore.getSecret(activeStorageId, 'apiKey') ||
            (activeIntegrationId === 'sms_gateway' ? process.env.SMS_API_KEY || '' : '')
        ).trim();
  const apiSecret =
    deps.apiSecret !== undefined
      ? deps.apiSecret
      : String(
          integrationsStore.getSecret(activeStorageId, 'apiSecret') ||
            (activeIntegrationId === 'sms_gateway' ? process.env.SMS_API_SECRET || '' : '')
        ).trim();
  const runtimeIsSandbox = Boolean(deps.isSandbox ?? runtime?.isSandbox);

  const settings = getServerSmsSettings(dataDir);
  const effectiveRate =
    deps.perSmsRateBdt !== undefined
      ? deps.perSmsRateBdt
      : runtime?.perSmsRateBdt ?? settings.perSmsRateBdt ?? null;

  const seg = computeSmsSegmentsAndCost(input.message, effectiveRate);
  const normalizedPhone = normalizeBDPhoneComparable(input.to) || String(input.to || '').trim();
  const maskedPhone = maskSmsPhoneNumber(normalizedPhone);
  const resolvedLabel =
    input.templateLabelBn ||
    (input.isTest
      ? 'টেস্ট SMS'
      : input.isManual && input.eventType === 'custom'
        ? 'কাস্টম'
        : input.eventType === 'admin_alert'
          ? 'অ্যাডমিন অ্যালার্ট'
          : (SMS_TEMPLATE_LABELS_BN as Record<string, string>)[input.eventType] || 'কাস্টম');

  const makeLog = (
    status: SMSLog['status'],
    responseMessage: string,
    attempts = 1,
    retryReason?: string,
    extras?: { isSandbox?: boolean; externalMessageId?: string }
  ): SMSLog => ({
    id: `sms_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    recipientPhone: normalizedPhone,
    maskedPhone,
    recipientName: input.recipientName || (input.isAdminAlert ? 'Super Admin' : 'Customer'),
    orderId: input.orderId,
    eventType: input.eventType,
    templateLabelBn: resolvedLabel,
    isTest: Boolean(input.isTest || input.eventType === 'test_sms'),
    isManual: Boolean(input.isManual),
    isAdminAlert: Boolean(input.isAdminAlert || input.eventType === 'admin_alert'),
    isSandbox: extras?.isSandbox,
    externalMessageId: extras?.externalMessageId,
    message: input.message,
    parts: Math.max(1, seg.parts),
    chars: seg.chars,
    encoding: seg.encoding,
    estimatedCostBdt: extras?.isSandbox ? 0 : seg.estimatedCostBdt,
    status,
    attemptCount: attempts,
    retryAttempted: attempts > 1,
    retryReason,
    provider,
    responseMessage,
    timestamp: now.toISOString(),
  });

  if (!connected) {
    const msg = 'SMS গেটওয়ে Integration ট্যাবে সংযুক্ত নেই।';
    const log = appendServerSmsLog(makeLog('failed', msg, 0), dataDir);
    return { success: false, status: 'failed', messageBn: msg, log, attempts: 0 };
  }

  // (o) Dedupe: same orderId + same eventType never sends twice (unless test/manual/bypass)
  const isDedupable =
    Boolean(input.orderId) &&
    !input.isTest &&
    !input.isManual &&
    !input.bypassDedupe;
  if (
    isDedupable &&
    hasSmsDispatchedOrderEvent(
      input.orderId!,
      input.eventType,
      Boolean(input.isAdminAlert || input.eventType === 'admin_alert'),
      dataDir
    )
  ) {
    return {
      success: true,
      status: 'skipped_duplicate',
      messageBn: 'এই অর্ডারের জন্য এই ইভেন্টের SMS আগেই পাঠানো হয়েছে (Dedupe)।',
      attempts: 0,
    };
  }

  const permissions = getSmsPermissionsFromStore(dataDir);
  const existingLogs = getServerSmsLogs(dataDir);
  const monthlyTally = computeSmsMonthlyTally(
    existingLogs,
    { ...settings, perSmsRateBdt: effectiveRate },
    now
  );
  const rawBalanceSnapshot =
    deps.balanceSnapshot !== undefined
      ? deps.balanceSnapshot
      : getStoredSmsBalanceSnapshot(dataDir);
  const balanceSnapshot =
    rawBalanceSnapshot &&
    (!rawBalanceSnapshot.integrationId || rawBalanceSnapshot.integrationId === activeIntegrationId)
      ? runtimeIsSandbox && !rawBalanceSnapshot.isSandbox
        ? { ...rawBalanceSnapshot, isSandbox: true }
        : rawBalanceSnapshot
      : runtimeIsSandbox
        ? {
            provider: 'sendx_bd' as SMSServiceProvider,
            providerNameBn: 'SendX BD',
            integrationId: 'sendx_bd' as const,
            supportsBalanceApi: true,
            balanceBdt: null,
            perSmsRateBdt: null,
            estimatedSmsRemaining: null,
            isSandbox: true,
            lastCheckedAt: null,
          }
        : null;

  // Evaluate Permission (§1) → Balance Guard (t) → Monthly Cost Cap (m) → Customer Quiet Hours (r)
  const guard = evaluateSmsSendGuard({
    eventType: input.eventType,
    isTest: input.isTest,
    isManual: input.isManual,
    isAdminAlert: input.isAdminAlert,
    parts: Math.max(1, seg.parts),
    permissions,
    balanceSnapshot,
    settings: { ...settings, perSmsRateBdt: effectiveRate },
    monthlyTally,
    now,
  });

  if (!guard.allowed && guard.blockStatus) {
    if (guard.blockStatus === 'queued') {
      enqueueSmsQuietItem(
        {
          to: normalizedPhone,
          recipientName: input.recipientName,
          orderId: input.orderId,
          eventType: input.eventType,
          templateLabelBn: resolvedLabel,
          message: input.message,
        },
        dataDir
      );
    }
    const log = appendServerSmsLog(
      makeLog(guard.blockStatus, guard.reasonBn || 'SMS ব্লক করা হয়েছে।', 0),
      dataDir
    );
    return {
      success: false,
      status: guard.blockStatus,
      messageBn: guard.reasonBn || 'SMS পাঠানো যায়নি।',
      log,
      attempts: 0,
    };
  }

  // Real gateway dispatch with (q) Automatic Single Retry on failure!
  const dispatcher = deps.sendFn || sendRawProviderSms;
  const idempotencyKey = input.orderId
    ? `kenax-${input.orderId}-${input.eventType}${input.isAdminAlert ? '-admin' : ''}`
    : input.isTest
      ? `kenax-test-${now.getTime()}-${normalizedPhone.slice(-4)}`
      : undefined;

  const attempt1 = await dispatcher({
    provider,
    apiKey,
    apiSecret,
    senderId,
    apiUrl,
    to: normalizedPhone,
    message: input.message,
    category: input.eventType,
    idempotencyKey,
  });

  if (attempt1.ok) {
    const isSimulated = Boolean(attempt1.isSandbox || runtimeIsSandbox);
    if (isDedupable) {
      markSmsDispatchedOrderEvent(
        input.orderId!,
        input.eventType,
        Boolean(input.isAdminAlert || input.eventType === 'admin_alert'),
        dataDir
      );
    }
    const logStatus: SMSLog['status'] = isSimulated ? 'simulated' : 'sent';
    const respText = isSimulated
      ? `স্যান্ডবক্স সিমুলেটেড ডেলিভারি (আসল SMS পাঠানো হয়নি, ব্যালেন্স কাটা হয়নি)${attempt1.externalMessageId ? ` · ID: ${attempt1.externalMessageId}` : ''}`
      : attempt1.gatewayResponse || 'SMS পাঠানো হয়েছে।';
    const log = appendServerSmsLog(
      makeLog(logStatus, respText, 1, undefined, {
        isSandbox: isSimulated,
        externalMessageId: attempt1.externalMessageId,
      }),
      dataDir
    );
    if (deps.onRecordActivity) {
      deps.onRecordActivity(
        isSimulated
          ? `স্যান্ডবক্স টেস্ট SMS সিমুলেটেড (${maskedPhone})`
          : `SMS পাঠানো হয়েছে (${maskedPhone})`
      );
    } else if (!dataDir) {
      integrationsStore.recordActivity(
        activeStorageId,
        isSimulated
          ? `স্যান্ডবক্স SMS সিমুলেটেড (${maskedPhone})`
          : `SMS পাঠানো হয়েছে (${maskedPhone})`
      );
    }
    return {
      success: true,
      status: logStatus,
      isSandbox: isSimulated,
      messageBn: isSimulated
        ? 'স্যান্ডবক্স মোডে সিমুলেটেড হয়েছে — আসল SMS পাঠানো হয়নি এবং ব্যালেন্স কাটা হয়নি।'
        : 'SMS সফলভাবে পাঠানো হয়েছে।',
      log,
      attempts: 1,
    };
  }

  // (q) Failed on attempt 1 → Retry ONCE automatically!
  const firstFailReason = attempt1.errorReasonBn || attempt1.gatewayResponse || 'প্রথম চেষ্টায় গেটওয়ে ত্রুটি';
  const attempt2 = await dispatcher({
    provider,
    apiKey,
    apiSecret,
    senderId,
    apiUrl,
    to: normalizedPhone,
    message: input.message,
    category: input.eventType,
    idempotencyKey,
  });

  if (attempt2.ok) {
    const isSimulated = Boolean(attempt2.isSandbox || runtimeIsSandbox);
    if (isDedupable) {
      markSmsDispatchedOrderEvent(
        input.orderId!,
        input.eventType,
        Boolean(input.isAdminAlert || input.eventType === 'admin_alert'),
        dataDir
      );
    }
    const logStatus: SMSLog['status'] = isSimulated ? 'simulated' : 'sent';
    const retryNote = isSimulated
      ? `১ম চেষ্টা ব্যর্থ (${firstFailReason}) → ২য় রিট্রাইয়ে স্যান্ডবক্স সিমুলেটেড (আসল SMS পাঠানো হয়নি)`
      : `১ম চেষ্টা ব্যর্থ (${firstFailReason}) → ২য় রিট্রাই সফল`;
    const log = appendServerSmsLog(
      makeLog(
        logStatus,
        `${retryNote}${attempt2.externalMessageId ? ` · ID: ${attempt2.externalMessageId}` : attempt2.gatewayResponse ? ` · ${attempt2.gatewayResponse}` : ''}`,
        2,
        firstFailReason,
        { isSandbox: isSimulated, externalMessageId: attempt2.externalMessageId }
      ),
      dataDir
    );
    if (deps.onRecordActivity) {
      deps.onRecordActivity(`SMS রিট্রাই সফল (${maskedPhone})`);
    } else if (!dataDir) {
      integrationsStore.recordActivity(
        activeStorageId,
        isSimulated
          ? `স্যান্ডবক্স SMS রিট্রাই সিমুলেটেড (${maskedPhone})`
          : `SMS রিট্রাই সফল (${maskedPhone})`
      );
    }
    return {
      success: true,
      status: logStatus,
      isSandbox: isSimulated,
      messageBn: isSimulated
        ? 'দ্বিতীয় চেষ্টায় স্যান্ডবক্স সিমুলেটেড হয়েছে (আসল SMS পাঠানো হয়নি)।'
        : 'প্রথম চেষ্টায় ব্যর্থ হলেও স্বয়ংক্রিয় রিট্রাইয়ে SMS সফলভাবে পাঠানো হয়েছে।',
      log,
      attempts: 2,
    };
  }

  const secondFailReason = attempt2.errorReasonBn || attempt2.gatewayResponse || '২য় রিট্রাই ব্যর্থ';
  const combinedError = `১ম চেষ্টা ব্যর্থ: ${firstFailReason} | রিট্রাই ব্যর্থ: ${secondFailReason}`;
  const log = appendServerSmsLog(
    makeLog('failed', combinedError, 2, firstFailReason),
    dataDir
  );
  return {
    success: false,
    status: 'failed',
    messageBn: combinedError,
    log,
    attempts: 2,
  };
}

// ---------------------------------------------------------------------------
// EXPRESS ROUTES REGISTRATION
// ---------------------------------------------------------------------------

export function registerSmsAutomationRoutes(
  app: express.Express,
  options: { requireStaffMiddleware: express.RequestHandler }
): void {
  const { requireStaffMiddleware } = options;

  const getSmsReqAppEnv = (req: express.Request): AppEnv =>
    resolveServerRequestEnv({
      headers: req.headers,
      queryEnv: req.query?.env,
    });

  // 1. Live SMS Status + Real Balance Snapshot + Monthly Tally + Quiet Queue Count
  app.get('/api/sms/status', requireStaffMiddleware, (req, res) => {
    try {
      const appEnv = getSmsReqAppEnv(req);
      const runtime = getSmsIntegrationSnapshot(appEnv);
      const settings = getServerSmsSettings();
      const logs = getServerSmsLogs();
      const effectiveRate = runtime.perSmsRateBdt ?? settings.perSmsRateBdt ?? null;
      const rawStoredBalance = getStoredSmsBalanceSnapshot();
      const storedBalance =
        rawStoredBalance &&
        (!rawStoredBalance.integrationId || rawStoredBalance.integrationId === runtime.integrationId)
          ? rawStoredBalance
          : null;

      // If Integration publicConfig carries a newer real balance, sync snapshot cleanly
      const rec = integrationsStore.getRecord(runtime.storageId);
      let balanceSnapshot = storedBalance;
      if (runtime.connected && !balanceSnapshot) {
        const meta = getSmsProviderMeta(runtime.provider);
        const pubBal = rec?.publicConfig?.lastBalanceBdt;
        const parsedBal =
          typeof pubBal === 'number' && Number.isFinite(pubBal) ? pubBal : null;
        balanceSnapshot = {
          provider: runtime.provider,
          providerNameBn: meta.nameBn,
          integrationId: runtime.integrationId,
          supportsBalanceApi: meta.supportsBalanceApi,
          balanceBdt: meta.supportsBalanceApi ? parsedBal : null,
          remainingSms: runtime.remainingSms,
          isSandbox: runtime.isSandbox,
          gatewayOnline: runtime.gatewayOnline,
          gatewayDeviceLabel: runtime.gatewayDeviceLabel,
          planName: runtime.planName,
          perSmsRateBdt: effectiveRate,
          estimatedSmsRemaining:
            runtime.remainingSms !== null
              ? runtime.remainingSms
              : parsedBal !== null && effectiveRate !== null && effectiveRate > 0
                ? Math.max(0, Math.floor(parsedBal / effectiveRate))
                : null,
          lastCheckedAt: rec?.publicConfig?.lastBalanceCheckedAt || rec?.lastTestedAt || null,
          rechargeGuideBn: meta.rechargeGuideBn,
          rechargeUrl: meta.rechargeUrl,
        };
      } else if (balanceSnapshot && runtime.connected && effectiveRate !== balanceSnapshot.perSmsRateBdt) {
        balanceSnapshot = {
          ...balanceSnapshot,
          perSmsRateBdt: effectiveRate,
          estimatedSmsRemaining:
            balanceSnapshot.remainingSms !== null && balanceSnapshot.remainingSms !== undefined
              ? balanceSnapshot.remainingSms
              : balanceSnapshot.balanceBdt !== null && effectiveRate !== null && effectiveRate > 0
                ? Math.max(0, Math.floor(balanceSnapshot.balanceBdt / effectiveRate))
                : null,
        };
      } else if (!runtime.connected) {
        balanceSnapshot = null;
      }

      const balanceHealth = computeBalanceHealthState(
        balanceSnapshot,
        settings.lowBalanceThresholdBdt
      );
      const monthlyTally = computeSmsMonthlyTally(logs, {
        ...settings,
        perSmsRateBdt: effectiveRate,
      });
      const figures = computeSmsLogFigures(logs);
      const quietQueueCount = getSmsQuietQueue().length;

      return res.json({
        success: true,
        connected: runtime.connected,
        integration: runtime,
        balance: balanceSnapshot,
        balanceHealth,
        monthlyTally,
        figures,
        quietQueueCount,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'SMS স্ট্যাটাস লোড করা যায়নি।' });
    }
  });

  // 2. Refresh Real Balance on Demand (t) + Alert Center Warning on Low/Zero Balance (n)
  app.post('/api/sms/balance/refresh', requireStaffMiddleware, async (req, res) => {
    try {
      const appEnv = getSmsReqAppEnv(req);
      const runtime = getSmsIntegrationSnapshot(appEnv);
      if (!runtime.connected) {
        return res.status(400).json({
          success: false,
          error: 'SMS গেটওয়ে Integration ট্যাবে সংযুক্ত নেই।',
        });
      }
      const settings = getServerSmsSettings();
      const effectiveRate = runtime.perSmsRateBdt ?? settings.perSmsRateBdt ?? null;
      const apiKey = String(integrationsStore.getSecret(runtime.storageId, 'apiKey') || '').trim();
      const apiSecret = String(integrationsStore.getSecret(runtime.storageId, 'apiSecret') || '').trim();

      const result = await fetchProviderRealBalance({
        provider: runtime.provider,
        apiKey,
        apiSecret,
        apiUrl: runtime.apiUrl,
        perSmsRateBdt: effectiveRate,
      });

      if (!result.ok) {
        return res.status(502).json({
          success: false,
          error: result.errorBn || 'ব্যালেন্স যাচাই ব্যর্থ হয়েছে।',
          balance: result.snapshot,
        });
      }

      const enrichedSnapshot: SMSBalanceSnapshot = {
        ...result.snapshot,
        integrationId: runtime.integrationId,
      };
      saveStoredSmsBalanceSnapshot(enrichedSnapshot);
      // Mirror real balance back to Integration publicConfig so Integration SMS card matches!
      const rec = integrationsStore.getRecord(runtime.storageId);
      if (rec) {
        integrationsStore.upsertRecord({
          ...rec,
          publicConfig: {
            ...rec.publicConfig,
            supportsBalanceApi: enrichedSnapshot.supportsBalanceApi,
            isSandbox: Boolean(enrichedSnapshot.isSandbox),
            lastBalanceBdt: enrichedSnapshot.balanceBdt,
            remainingSms: enrichedSnapshot.remainingSms ?? null,
            gatewayOnline: enrichedSnapshot.gatewayOnline ?? null,
            gatewayDeviceLabel: enrichedSnapshot.gatewayDeviceLabel ?? null,
            planName: enrichedSnapshot.planName ?? null,
            lastBalanceCheckedAt: enrichedSnapshot.lastCheckedAt,
            perSmsRateBdt: effectiveRate,
          },
          extraMetrics: {
            ...(rec.extraMetrics || {}),
            ...(runtime.integrationId === 'sendx_bd'
              ? {
                  mode: enrichedSnapshot.isSandbox ? 'sandbox' : 'live',
                  isSandbox: Boolean(enrichedSnapshot.isSandbox),
                  remainingSms: enrichedSnapshot.remainingSms ?? null,
                  gatewayOnline: enrichedSnapshot.gatewayOnline ?? null,
                  gatewayDeviceLabel: enrichedSnapshot.gatewayDeviceLabel ?? null,
                  planName: enrichedSnapshot.planName ?? null,
                }
              : {}),
            balance: enrichedSnapshot.isSandbox
              ? 'স্যান্ডবক্স (ব্যালেন্স কাটা হয় না)'
              : enrichedSnapshot.supportsBalanceApi && enrichedSnapshot.balanceBdt !== null
                ? `৳${enrichedSnapshot.balanceBdt.toFixed(2)}`
                : enrichedSnapshot.remainingSms !== null && enrichedSnapshot.remainingSms !== undefined
                  ? `${enrichedSnapshot.remainingSms} টি SMS`
                  : 'এই gateway ব্যালেন্স জানায় না',
          },
          updatedAt: new Date().toISOString(),
        });
      }

      const health = computeBalanceHealthState(
        enrichedSnapshot,
        settings.lowBalanceThresholdBdt
      );

      // (n) Low or zero balance warning → post to Alert Center (skip in sandbox mode)!
      if (!enrichedSnapshot.isSandbox && (health.tone === 'zero' || health.tone === 'low')) {
        integrationsStore.addAlertWarning({
          integrationId: runtime.integrationId,
          integrationName: runtime.providerNameBn,
          kind: 'communication',
          messageBn:
            health.tone === 'zero'
              ? `SMS ব্যালেন্স শেষ (${runtime.providerNameBn}) — SMS পাঠানো বন্ধ আছে, দ্রুত রিচার্জ করুন।`
              : `SMS ব্যালেন্স কম (${runtime.providerNameBn}: ৳${enrichedSnapshot.balanceBdt?.toFixed(2)}) — রিচার্জ করুন।`,
          details: enrichedSnapshot.rechargeGuideBn,
        });
      } else if (health.tone === 'healthy') {
        integrationsStore.resolveWarningsForIntegration(runtime.integrationId);
      }

      return res.json({
        success: true,
        balance: enrichedSnapshot,
        balanceHealth: health,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'ব্যালেন্স রিফ্রেশ ব্যর্থ হয়েছে।' });
    }
  });

  // 3. Get & Update SMS Settings (Migrated triggers, templates, thresholds, quiet hours, Order Settings sync)
  app.get('/api/sms/settings', requireStaffMiddleware, (req, res) => {
    try {
      const settings = getServerSmsSettings();
      const runtime = getSmsIntegrationSnapshot(getSmsReqAppEnv(req));
      return res.json({
        success: true,
        connected: runtime.connected,
        settings: {
          ...settings,
          provider: runtime.provider,
          senderId: runtime.senderId,
          apiUrl: runtime.apiUrl,
          perSmsRateBdt: settings.perSmsRateBdt ?? runtime.perSmsRateBdt ?? undefined,
          adminAlertMobile: settings.adminAlertMobile || OWNER_AUTHORIZED_ALERT_MOBILE,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message });
    }
  });

  app.put('/api/sms/settings', requireStaffMiddleware, (req, res) => {
    try {
      const incoming = (req.body?.settings || req.body || {}) as Partial<SMSSettings>;
      const saved = saveServerSmsSettings(incoming);
      const actor = extractActorFromReq(req);
      appendActivityLogToStore({
        action: 'SMS Settings Updated',
        module: 'sms_gateway',
        targetId: 'sms_settings',
        details: 'SMS ট্রিগার, টেমপ্লেট বা অ্যালার্ট সেটিংস আপডেট করা হয়েছে',
        staffName: actor.actorName,
        staffRole: actor.actorRole,
      });
      return res.json({ success: true, settings: saved });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message });
    }
  });

  // 4. SMS Permissions (§1) — Visible & Enforced when Connected
  app.get('/api/sms/permissions', requireStaffMiddleware, (req, res) => {
    try {
      const runtime = getSmsIntegrationSnapshot(getSmsReqAppEnv(req));
      const permissions = getSmsPermissionsFromStore();
      return res.json({
        success: true,
        connected: runtime.connected,
        providerNameBn: runtime.providerNameBn,
        permissions,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message });
    }
  });

  app.put('/api/sms/permissions', requireStaffMiddleware, (req, res) => {
    try {
      const patch = (req.body?.permissions || {}) as Partial<SMSPermissionsConfig>;
      const updated = saveSmsPermissionsToStore(patch);
      const actor = extractActorFromReq(req);
      appendActivityLogToStore({
        action: 'SMS Permissions Updated',
        module: 'sms_permissions',
        targetId: 'sms_gateway',
        details: `SMS পারমিশন পরিবর্তন: ${Object.keys(patch).join(', ')}`,
        staffName: actor.actorName,
        staffRole: actor.actorRole,
      });
      return res.json({ success: true, permissions: updated });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message });
    }
  });

  // 5. Delivery Logs Summary + Retention + Delete (§4)
  app.get('/api/sms/logs/summary', requireStaffMiddleware, (_req, res) => {
    try {
      const logs = getServerSmsLogs();
      const retention = getSmsLogRetentionConfig();
      const figures = computeSmsLogFigures(logs);
      return res.json({
        success: true,
        logs,
        retention,
        figures,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message });
    }
  });

  app.put('/api/sms/logs/retention', requireStaffMiddleware, (req, res) => {
    try {
      const { autoDeleteEnabled, retentionDays } = req.body || {};
      saveSmsLogRetentionConfig({
        autoDeleteEnabled: Boolean(autoDeleteEnabled),
        retentionDays,
      });
      const cleanup = runSmsLogRetentionCleanup();
      return res.json({
        success: true,
        retention: cleanup.config,
        deletedCount: cleanup.deletedCount,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message });
    }
  });

  app.delete('/api/sms/logs', requireStaffMiddleware, (req, res) => {
    try {
      const { ids, clearAll } = req.body || {};
      const deletedCount = clearAll
        ? clearAllSmsLogs()
        : deleteSmsLogsByIds(Array.isArray(ids) ? ids : []);
      return res.json({ success: true, deletedCount });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message });
    }
  });

  // 6. Guarded Server-Side SMS Dispatch (Test SMS, Manual Quick-SMS, Automatic Order SMS)
  app.post('/api/sms/dispatch', requireStaffMiddleware, async (req, res) => {
    try {
      const {
        to,
        message,
        eventType,
        orderId,
        recipientName,
        templateLabelBn,
        isTest,
        isManual,
        isAdminAlert,
        bypassDedupe,
      } = req.body || {};

      if (!to || !String(message || '').trim()) {
        return res.status(400).json({
          success: false,
          error: 'প্রাপকের নম্বর ও মেসেজ টেক্সট আবশ্যক।',
        });
      }

      const result = await executeServerSmsDispatch(
        {
          to: String(to),
          message: String(message).trim(),
          eventType: eventType || (isTest ? 'test_sms' : 'custom'),
          orderId: orderId ? String(orderId) : undefined,
          recipientName: recipientName ? String(recipientName) : undefined,
          templateLabelBn: templateLabelBn ? String(templateLabelBn) : undefined,
          isTest: Boolean(isTest),
          isManual: Boolean(isManual),
          isAdminAlert: Boolean(isAdminAlert),
          bypassDedupe: Boolean(bypassDedupe),
        },
        { appEnv: getSmsReqAppEnv(req) }
      );

      return res.status(200).json({
        success: result.success,
        status: result.status,
        isSandbox: Boolean(result.isSandbox),
        message: result.messageBn,
        log: result.log,
        attempts: result.attempts,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'SMS পাঠানো যায়নি।' });
    }
  });

  // 7. Flush Customer Quiet-Hours Queue (r)
  app.post('/api/sms/quiet/flush', requireStaffMiddleware, async (req, res) => {
    try {
      const appEnv = getSmsReqAppEnv(req);
      const queued = drainSmsQuietQueue();
      let sent = 0;
      let failed = 0;
      for (const item of queued) {
        const resItem = await executeServerSmsDispatch(
          {
            to: item.to,
            message: item.message,
            eventType: item.eventType,
            orderId: item.orderId,
            recipientName: item.recipientName,
            templateLabelBn: item.templateLabelBn,
            bypassDedupe: true,
          },
          { appEnv }
        );
        if (resItem.success) sent++;
        else failed++;
      }
      return res.json({ success: true, total: queued.length, sent, failed });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message });
    }
  });

  // 8. Number Research API (s) — Server-backed combined real view
  app.get('/api/sms/research', requireStaffMiddleware, (req, res) => {
    try {
      const phone = String(req.query.phone || '').trim();
      const logs = getServerSmsLogs();
      const orders = getAllOrdersFromStore();
      const profile = buildNumberResearchProfile(phone, { smsLogs: logs, orders });
      return res.json({ success: true, profile });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message });
    }
  });

  // 9. SendX BD Helper Routes (Strictly env-scoped & https://sendxbd.web.app allowlisted)
  app.get('/api/sms/sendx/sender-ids', requireStaffMiddleware, async (req, res) => {
    const appEnv = getSmsReqAppEnv(req);
    const storageId = getSendXRecordKeyForEnv(appEnv);
    const apiKey = String(integrationsStore.getSecret(storageId, 'apiKey') || '').trim();
    if (!apiKey || integrationsStore.isDisconnected(storageId)) {
      return res.status(400).json({ ok: false, error: 'SendX BD সংযুক্ত নয়।' });
    }
    const result = await fetchSendxSenderIds({ apiKey });
    return res.status(result.ok ? 200 : 502).json(result);
  });

  app.get('/api/sms/sendx/status/:messageId', requireStaffMiddleware, async (req, res) => {
    const appEnv = getSmsReqAppEnv(req);
    const storageId = getSendXRecordKeyForEnv(appEnv);
    const apiKey = String(integrationsStore.getSecret(storageId, 'apiKey') || '').trim();
    if (!apiKey || integrationsStore.isDisconnected(storageId)) {
      return res.status(400).json({ ok: false, error: 'SendX BD সংযুক্ত নয়।' });
    }
    const result = await fetchSendxSmsStatus({
      apiKey,
      messageId: String(req.params.messageId || ''),
    });
    return res.status(result.ok ? 200 : 502).json(result);
  });

  app.post('/api/sms/sendx/webhook-test', requireStaffMiddleware, async (req, res) => {
    const appEnv = getSmsReqAppEnv(req);
    const storageId = getSendXRecordKeyForEnv(appEnv);
    const apiKey = String(integrationsStore.getSecret(storageId, 'apiKey') || '').trim();
    if (!apiKey || integrationsStore.isDisconnected(storageId)) {
      return res.status(400).json({ ok: false, error: 'SendX BD সংযুক্ত নয়।' });
    }
    const result = await testSendxWebhook({
      apiKey,
      webhookUrl: req.body?.webhookUrl ? String(req.body.webhookUrl) : undefined,
    });
    return res.status(result.ok ? 200 : 502).json(result);
  });
}
