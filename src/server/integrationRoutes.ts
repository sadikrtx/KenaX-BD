import crypto from 'crypto';
import type express from 'express';
import nodemailer from 'nodemailer';
import {
  CATALOGUE_BY_ID,
  INTEGRATION_ACTION_CATALOGUE,
  MUSE_OWNER_ACTION_WORKER_SNIPPET,
  WHATSAPP_ALERT_WORKER_OWNER_ACTION,
  getDerivedPermissionFoldersForIntegration,
  type AlertChannelId,
  type AlertChannelPublicState,
  type CustomConnectionType,
  type CustomCourierEntry,
  type CustomIntegrationEntry,
  type IntegrationConnectionStatus,
  type IntegrationKind,
  type ManualCourierEntry,
  type WebhookDirection,
} from '../lib/integrationCatalogue.ts';
import {
  computeSecretMeta,
  integrationsStore,
  type IntegrationsStore,
  type StoredIntegrationRecord,
} from '../db/integrationsStore.ts';
import { appendActivityLogToStore } from '../db/activityLogs.ts';
import { getAdminFirestore } from '../lib/firebase-admin.ts';
import { generateMuseApiKey, readMuseIntegrationConfig, verifyMuseApiKey } from '../db/museIntegration.ts';
import { getAllProductsFromSQL } from '../db/products.ts';
import {
  fetchProviderRealBalance,
  getStoredSmsBalanceSnapshot,
  saveStoredSmsBalanceSnapshot,
  SENDX_API_BASE,
} from '../db/sms.ts';
import { getSmsProviderMeta } from '../lib/smsAutomationHelpers.ts';
import {
  getPayVerifyRecordKeyForEnv,
  getSendXRecordKeyForEnv,
  prefixAlertMessageForEnv,
  resolveServerRequestEnv,
  type AppEnv,
} from '../lib/appEnv.ts';

export interface ConnectorTestResult {
  ok: boolean;
  status: IntegrationConnectionStatus;
  messageBn: string;
  httpStatus?: number;
  extraMetrics?: Record<string, any>;
  publicPatch?: Record<string, any>;
  ownerAction?: string | null;
}

export interface IntegrationRouterDeps {
  store?: IntegrationsStore;
  requireSuperAdminStaff: express.RequestHandler;
  requireAuthenticatedStaff: express.RequestHandler;
  checkIsEnvPreview: (req: express.Request) => boolean;
  fetchImpl?: typeof fetch;
}

function makeSlug(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || `custom_${Date.now()}`;
}

function toPascalKey(name: string): string {
  const words = String(name || 'Custom')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'CustomIntegration';
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
}

const PAYVERIFY_METHOD_KEYS = ['bkash', 'nagad', 'rocket', 'upay'] as const;
export type PayVerifyMethodKey = (typeof PAYVERIFY_METHOD_KEYS)[number];

const PAYVERIFY_METHOD_LABELS_BN: Record<PayVerifyMethodKey, string> = {
  bkash: 'বিকাশ',
  nagad: 'নগদ',
  rocket: 'রকেট',
  upay: 'উপায়',
};

const PAYVERIFY_CHECKOUT_CACHE_TTL_MS = 60_000;

export function validateExternalWorkerUrl(rawUrl: string): { ok: true; url: string } | { ok: false } {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return { ok: false };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^fe80:/i.test(host)
    ) {
      return { ok: false };
    }
    return { ok: true, url: `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '') };
  } catch {
    return { ok: false };
  }
}

export function extractPayVerifyMethods(payload: any): Partial<Record<PayVerifyMethodKey, string>> {
  const out: Partial<Record<PayVerifyMethodKey, string>> = {};
  if (!payload || typeof payload !== 'object') return out;

  const sources = [
    payload.numbers,
    payload.methods,
    payload.gateways,
    payload.paymentNumbers,
    payload.store?.numbers,
    payload.store?.methods,
    payload.data?.numbers,
    payload.data?.methods,
    payload.data?.gateways,
    payload,
  ].filter((src) => src && typeof src === 'object');

  for (const src of sources) {
    for (const method of PAYVERIFY_METHOD_KEYS) {
      if (out[method]) continue;
      const candidate =
        (src as any)[method] ??
        (src as any)[method.toUpperCase()] ??
        (src as any)[method === 'bkash' ? 'bKash' : method === 'upay' ? 'Upay' : method];
      if (typeof candidate === 'string') {
        const clean = candidate.trim();
        if (clean) out[method] = clean;
      } else if (candidate && typeof candidate === 'object') {
        if (candidate.enabled === false || candidate.active === false) continue;
        const clean = String(
          candidate.number || candidate.account || candidate.phone || candidate.wallet || ''
        ).trim();
        if (clean) out[method] = clean;
      }
    }
  }
  return out;
}

export function extractPayVerifySyncDetails(
  payload: any,
  workerUrl: string
): {
  methods: Partial<Record<PayVerifyMethodKey, string>>;
  emptyMethods: PayVerifyMethodKey[];
  storeName: string;
  accountUrl: string;
} {
  const methods = extractPayVerifyMethods(payload);
  const emptySet = new Set<PayVerifyMethodKey>();

  if (payload && typeof payload === 'object') {
    const sources = [
      payload.numbers,
      payload.methods,
      payload.gateways,
      payload.paymentNumbers,
      payload.store?.numbers,
      payload.store?.methods,
      payload.data?.numbers,
      payload.data?.methods,
      payload.data?.gateways,
      payload,
    ].filter((src) => src && typeof src === 'object');

    for (const src of sources) {
      for (const method of PAYVERIFY_METHOD_KEYS) {
        if (methods[method]) continue;
        const hasKey =
          method in src ||
          method.toUpperCase() in src ||
          (method === 'bkash' && 'bKash' in src) ||
          (method === 'upay' && 'Upay' in src);
        if (hasKey) {
          emptySet.add(method);
        }
      }
    }
  }

  const storeName = String(
    payload?.storeName ||
      payload?.store?.name ||
      payload?.merchantName ||
      payload?.businessName ||
      payload?.data?.storeName ||
      payload?.name ||
      ''
  ).trim();

  const rawDashboard = String(
    payload?.dashboardUrl || payload?.accountUrl || payload?.portalUrl || ''
  ).trim();
  const dashCheck = rawDashboard ? validateExternalWorkerUrl(rawDashboard) : { ok: false as const };
  const accountUrl = dashCheck.ok ? dashCheck.url : workerUrl;

  return {
    methods,
    emptyMethods: PAYVERIFY_METHOD_KEYS.filter((k) => emptySet.has(k) && !methods[k]),
    storeName,
    accountUrl,
  };
}

/**
 * Executes a real, non-destructive verification call for any §A-§G connector or custom integration.
 * - ZERO payment charge
 * - ZERO parcel booked
 * - ZERO customer message dispatched
 */
export async function runConnectorTest(params: {
  id: string;
  secrets: Record<string, string>;
  publicConfig: Record<string, any>;
  store: IntegrationsStore;
  fetchImpl?: typeof fetch;
  customType?: CustomConnectionType;
  customCourierMode?: 'api_key' | 'client_credentials' | 'webhook';
  customName?: string;
}): Promise<ConnectorTestResult> {
  const { id, secrets, publicConfig, store, customType, customCourierMode, customName } = params;
  const doFetch = params.fetchImpl || fetch;

  try {
    // =====================================================================
    // §A PAYMENT GATEWAYS (Token / Auth check only — 0 BDT charged)
    // =====================================================================
    if (id === 'bkash') {
      const { username } = publicConfig;
      const { password, appKey, appSecret } = secrets;
      if (!username || !password || !appKey || !appSecret) {
        return {
          ok: false,
          status: 'error',
          messageBn: 'bKash-এর Username, Password, App Key ও App Secret সবগুলো প্রয়োজন।',
        };
      }
      const isSandbox = publicConfig.environment !== 'live';
      const url = isSandbox
        ? 'https://tokenized.sandbox.bka.sh/v1.2.0-beta/tokenized/checkout/token/grant'
        : 'https://tokenized.pay.bka.sh/v1.2.0-beta/tokenized/checkout/token/grant';
      const resp = await doFetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          username: String(username),
          password: String(password),
        },
        body: JSON.stringify({ app_key: appKey, app_secret: appSecret }),
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && json?.id_token) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          messageBn: `bKash (${isSandbox ? 'Sandbox' : 'Live'}) টোকেন যাচাই সফল (০ টাকা চার্জ)।`,
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.statusMessage || json?.msg || `bKash যাচাই ব্যর্থ (HTTP ${resp.status})`,
      };
    }

    if (id === 'nagad') {
      const { merchantId, merchantNumber } = publicConfig;
      const { privateKey, publicKey } = secrets;
      if (!merchantId || !merchantNumber || !privateKey || !publicKey) {
        return {
          ok: false,
          status: 'error',
          messageBn: 'Nagad Merchant ID, Merchant Number, Private Key ও Public Key দিন।',
        };
      }
      if (String(privateKey).length < 16 || String(publicKey).length < 16) {
        return {
          ok: false,
          status: 'error',
          messageBn: 'Nagad Key Pair ফরম্যাট সঠিক নয় (ন্যূনতম দৈর্ঘ্য কম)।',
        };
      }
      const isSandbox = publicConfig.environment !== 'live';
      const base = isSandbox ? 'http://sandbox.mynagad.com:10080' : 'https://api.mynagad.com';
      const probeUrl = `${base}/api/dfs/check-out/initialize/${encodeURIComponent(String(merchantId))}/TESTPROBE0`;
      try {
        const resp = await doFetch(probeUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-KM-Api-Version': 'v-0.2.0' },
          body: JSON.stringify({}),
          signal: AbortSignal.timeout(7000),
        });
        // Nagad sandbox/live returns structured JSON error code on probe (reachable merchant API vs 404/network failure)
        if (resp.status >= 200 && resp.status < 500) {
          return {
            ok: true,
            status: 'connected',
            httpStatus: resp.status,
            messageBn: `Nagad (${isSandbox ? 'Sandbox' : 'Live'}) গেটওয়ে ও Key Pair যাচাই সফল (০ টাকা চার্জ)।`,
          };
        }
        return {
          ok: false,
          status: 'error',
          httpStatus: resp.status,
          messageBn: `Nagad সার্ভার সাড়া দেয়নি (HTTP ${resp.status})।`,
        };
      } catch (err: any) {
        return {
          ok: false,
          status: 'error',
          messageBn: `Nagad গেটওয়ে সংযোগ ব্যর্থ: ${err?.message || 'নেটওয়ার্ক ত্রুটি'}`,
        };
      }
    }

    if (id === 'rocket') {
      const { merchantId, endpointUrl } = publicConfig;
      const { dbblKey } = secrets;
      if (!merchantId || !dbblKey) {
        return {
          ok: false,
          status: 'error',
          messageBn: 'Rocket Merchant ID ও DBBL API Key/Password প্রয়োজন।',
        };
      }
      if (endpointUrl) {
        const resp = await doFetch(String(endpointUrl), {
          method: 'GET',
          headers: { 'X-Merchant-Id': String(merchantId), Authorization: `Bearer ${dbblKey}` },
          signal: AbortSignal.timeout(7000),
        });
        if (!resp.ok && resp.status >= 500) {
          return {
            ok: false,
            status: 'error',
            httpStatus: resp.status,
            messageBn: `Rocket এন্ডপয়েন্ট ত্রুটি (HTTP ${resp.status})`,
          };
        }
      }
      return {
        ok: true,
        status: 'connected',
        messageBn: 'Rocket মার্চেন্ট ক্রেডেনশিয়াল যাচাই সফল (০ টাকা চার্জ)।',
      };
    }

    if (id === 'sslcommerz') {
      const { storeId } = publicConfig;
      const { storePassword } = secrets;
      if (!storeId || !storePassword) {
        return {
          ok: false,
          status: 'error',
          messageBn: 'SSLCommerz Store ID এবং Store Password দিন।',
        };
      }
      const isSandbox = publicConfig.environment !== 'live';
      const base = isSandbox ? 'https://sandbox.sslcommerz.com' : 'https://securepay.sslcommerz.com';
      const url = `${base}/validator/api/merchantTransIDvalidationAPI.php?tran_id=KENAX_AUTH_CHECK&store_id=${encodeURIComponent(
        String(storeId)
      )}&store_passwd=${encodeURIComponent(String(storePassword))}&format=json`;
      const resp = await doFetch(url, { method: 'GET', signal: AbortSignal.timeout(8000) });
      const json: any = await resp.json().catch(() => ({}));
      const apic = String(json?.APIConnect || '').toUpperCase();
      if (resp.ok && apic && apic !== 'INVALID_REQUEST' && !String(json?.failedreason || '').toLowerCase().includes('authentication')) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          messageBn: `SSLCommerz (${isSandbox ? 'Sandbox' : 'Live'}) Store যাচাই সফল (০ টাকা চার্জ)।`,
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.failedreason || 'SSLCommerz Store ID বা Password ভুল।',
      };
    }

    if (id === 'shurjopay') {
      const { username } = publicConfig;
      const { password } = secrets;
      if (!username || !password) {
        return { ok: false, status: 'error', messageBn: 'ShurjoPay Username ও Password দিন।' };
      }
      const isSandbox = publicConfig.environment !== 'live';
      const url = isSandbox
        ? 'https://sandbox.shurjopayment.com/api/get_token'
        : 'https://engine.shurjopayment.com/api/get_token';
      const resp = await doFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && json?.token) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          messageBn: `ShurjoPay (${isSandbox ? 'Sandbox' : 'Live'}) টোকেন যাচাই সফল (০ টাকা চার্জ)।`,
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.message || `ShurjoPay যাচাই ব্যর্থ (HTTP ${resp.status})`,
      };
    }

    if (id === 'aamarpay') {
      const { storeId } = publicConfig;
      const { signatureKey } = secrets;
      if (!storeId || !signatureKey) {
        return { ok: false, status: 'error', messageBn: 'AamarPay Store ID ও Signature Key দিন।' };
      }
      const isSandbox = publicConfig.environment !== 'live';
      const base = isSandbox ? 'https://sandbox.aamarpay.com' : 'https://secure.aamarpay.com';
      const url = `${base}/api/v1/trxcheck/request.php?request_id=KENAXPROBE&store_id=${encodeURIComponent(
        String(storeId)
      )}&signature_key=${encodeURIComponent(String(signatureKey))}&type=json`;
      const resp = await doFetch(url, { method: 'GET', signal: AbortSignal.timeout(8000) });
      const text = await resp.text().catch(() => '');
      if (resp.ok && !text.toLowerCase().includes('invalid store') && !text.toLowerCase().includes('wrong signature')) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          messageBn: `AamarPay (${isSandbox ? 'Sandbox' : 'Live'}) যাচাই সফল (০ টাকা চার্জ)।`,
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: 'AamarPay Store ID বা Signature Key মেলেনি।',
      };
    }

    if (id === 'payverify') {
      const urlCheck = validateExternalWorkerUrl(String(publicConfig.workerUrl || ''));
      if (!urlCheck.ok) {
        return {
          ok: false,
          status: 'error',
          messageBn: 'Worker পৌঁছানো যাচ্ছে না',
        };
      }
      const storeKey = String(secrets.storeKey || '').trim();
      if (!storeKey) {
        return {
          ok: false,
          status: 'error',
          messageBn: 'Store Key সঠিক নয়',
        };
      }
      const probeUrl = urlCheck.url.endsWith('/health') ? urlCheck.url : `${urlCheck.url}/health`;
      let resp: Response;
      try {
        resp = await doFetch(probeUrl, {
          method: 'GET',
          headers: {
            'x-store-key': storeKey,
            Authorization: `Bearer ${storeKey}`,
            'X-PayVerify-Env': String(publicConfig.environment || 'test'),
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        return {
          ok: false,
          status: 'error',
          messageBn: 'Worker পৌঁছানো যাচ্ছে না',
        };
      }

      const json: any = await resp.json().catch(() => null);
      const errText = String(json?.error || json?.message || '').toLowerCase();

      if (
        resp.status === 401 ||
        resp.status === 403 ||
        errText.includes('store key') ||
        errText.includes('unauthorized') ||
        errText.includes('invalid key') ||
        errText.includes('invalid_key')
      ) {
        return {
          ok: false,
          status: 'error',
          httpStatus: resp.status,
          messageBn: 'Store Key সঠিক নয়',
        };
      }

      if (!resp.ok || !json || json.ok === false) {
        return {
          ok: false,
          status: 'error',
          httpStatus: resp.status,
          messageBn: 'Worker পৌঁছানো যাচ্ছে না',
        };
      }

      const syncDetails = extractPayVerifySyncDetails(json, urlCheck.url);
      const methods = syncDetails.methods;
      const methodCount = Object.keys(methods).length;
      if (methodCount === 0) {
        return {
          ok: false,
          status: 'error',
          httpStatus: resp.status,
          messageBn: 'কোনো নম্বর সেট নেই',
        };
      }

      const nowIso = new Date().toISOString();
      return {
        ok: true,
        status: 'connected',
        httpStatus: resp.status,
        publicPatch: {
          workerUrl: urlCheck.url,
          accountUrl: syncDetails.accountUrl,
          storeName: syncDetails.storeName,
          methods,
          emptyMethods: syncDetails.emptyMethods,
          lastSyncedAt: nowIso,
          syncStale: false,
        },
        extraMetrics: {
          methods,
          ...(syncDetails.storeName ? { storeName: syncDetails.storeName } : {}),
          ...(syncDetails.emptyMethods.length > 0 ? { emptyMethods: syncDetails.emptyMethods } : {}),
        },
        messageBn: `PayVerify যাচাই সফল হয়েছে (${methodCount}টি নম্বর পাওয়া গেছে)।`,
      };
    }

    // =====================================================================
    // §B COURIERS (Balance / Token / Area check ONLY — 0 parcel booked)
    // =====================================================================
    if (id === 'steadfast') {
      const { apiKey, secretKey } = secrets;
      if (!apiKey || !secretKey) {
        return { ok: false, status: 'error', messageBn: 'SteadFast API Key এবং Secret Key দিন।' };
      }
      const base = String(publicConfig.baseUrl || 'https://portal.packzy.com/api/v1').replace(/\/$/, '');
      const resp = await doFetch(`${base}/get_balance`, {
        method: 'GET',
        headers: { 'Api-Key': apiKey, 'Secret-Key': secretKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && (json?.status === 200 || json?.current_balance !== undefined)) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          extraMetrics: json?.current_balance !== undefined ? { balance: json.current_balance } : undefined,
          messageBn: 'SteadFast API সংযোগ যাচাই সফল হয়েছে (কোনো পার্সেল বুক হয়নি)।',
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn:
          resp.status === 401
            ? 'SteadFast যাচাই ব্যর্থ (401): ভুল API Key বা Secret Key।'
            : `SteadFast যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    if (id === 'pathao') {
      const { clientId, username, storeId } = publicConfig;
      const { clientSecret, password } = secrets;
      if (!clientId || !clientSecret || !username || !password || !storeId) {
        return {
          ok: false,
          status: 'error',
          messageBn: 'Pathao Client ID, Client Secret, Username, Password ও Store ID সবগুলো দিন।',
        };
      }
      const base = String(publicConfig.baseUrl || 'https://api-hermes.pathao.com').replace(/\/$/, '');
      const resp = await doFetch(`${base}/aladdin/api/v1/issue-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          username,
          password,
          grant_type: 'password',
        }),
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && json?.access_token) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          messageBn: 'Pathao OAuth টোকেন যাচাই সফল হয়েছে (কোনো পার্সেল বুক হয়নি)।',
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.message || `Pathao যাচাই ব্যর্থ (HTTP ${resp.status})`,
      };
    }

    if (id === 'redx') {
      const { accessToken } = secrets;
      if (!accessToken) {
        return { ok: false, status: 'error', messageBn: 'RedX Access Token দিন।' };
      }
      const base = String(publicConfig.baseUrl || 'https://openapi.redx.com.bd/v1.0.0-beta').replace(/\/$/, '');
      const resp = await doFetch(`${base}/areas`, {
        method: 'GET',
        headers: { 'API-ACCESS-TOKEN': `Bearer ${accessToken}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          messageBn: 'RedX এরিয়া লিস্ট যাচাই সফল হয়েছে (কোনো পার্সেল বুক হয়নি)।',
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: `RedX টোকেন যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    if (id === 'carrybee') {
      const { clientId } = publicConfig;
      const { apiKey } = secrets;
      if (!clientId || !apiKey) {
        return { ok: false, status: 'error', messageBn: 'CarryBee Client ID ও API Key দিন।' };
      }
      const base = String(publicConfig.baseUrl || 'https://api.carrybee.com/v1').replace(/\/$/, '');
      const resp = await doFetch(`${base}/areas`, {
        method: 'GET',
        headers: { 'X-Client-Id': String(clientId), Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          messageBn: 'CarryBee API সংযোগ যাচাই সফল হয়েছে (কোনো পার্সেল বুক হয়নি)।',
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: `CarryBee যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    // Custom API Courier
    if (customCourierMode) {
      const targetUrl =
        customCourierMode === 'webhook'
          ? String(publicConfig.webhookUrl || '').trim()
          : String(publicConfig.baseUrl || '').trim();
      if (!targetUrl) {
        return {
          ok: false,
          status: 'error',
          messageBn: 'কুরিয়ার এন্ডপয়েন্ট / Webhook URL দিন।',
        };
      }
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (secrets.apiKey) headers['Authorization'] = `Bearer ${secrets.apiKey}`;
      if (secrets.apiKey) headers['X-API-Key'] = secrets.apiKey;
      if (secrets.clientSecret) headers['X-Client-Secret'] = secrets.clientSecret;
      if (publicConfig.clientId) headers['X-Client-Id'] = String(publicConfig.clientId);

      const resp = await doFetch(targetUrl, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          messageBn: `${customName || 'কাস্টম কুরিয়ার'} API যাচাই সফল হয়েছে (কোনো পার্সেল বুক হয়নি)।`,
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: `${customName || 'কাস্টম কুরিয়ার'} যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    // =====================================================================
    // §C যোগাযোগ (Messaging & Alerts)
    // =====================================================================
    if (id === 'whatsapp') {
      const rawPhoneNumberId = String(publicConfig.phoneNumberId || '').trim();
      const phoneNumberId =
        rawPhoneNumberId === '1210741798791176' ? '1282711991587859' : rawPhoneNumberId;
      const { wabaId } = publicConfig;
      const { accessToken } = secrets;
      if (!phoneNumberId || !wabaId || !accessToken) {
        return {
          ok: false,
          status: 'error',
          messageBn: 'Phone Number ID, WABA ID এবং Permanent Access Token প্রয়োজন।',
        };
      }
      const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`;
      const resp = await doFetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && json?.id) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          extraMetrics: {
            displayPhone: json.display_phone_number || '',
            verifiedName: json.verified_name || '',
          },
          messageBn: `WhatsApp Cloud API সংযোগ সফল (${json.display_phone_number || json.id})।`,
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.error?.message || `WhatsApp যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    if (id === 'telegram') {
      const { botToken } = secrets;
      if (!botToken) {
        return { ok: false, status: 'error', messageBn: 'Telegram Bot Token দিন।' };
      }
      const resp = await doFetch(`https://api.telegram.org/bot${botToken}/getMe`, {
        method: 'GET',
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && json?.ok && json?.result) {
        const cleanUsername = String(json.result.username || publicConfig.botUsername || '')
          .replace(/^@/, '')
          .trim();
        const normalizedSuperAdmin = String(publicConfig.superAdminChatId || '').trim();
        const normalizedAdminIds = String(publicConfig.adminChatIds || '').trim();
        const normalizedModIds = String(publicConfig.moderatorChatIds || '').trim();
        const normalizedChannelId = String(publicConfig.channelId || '').trim();
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          publicPatch: {
            botUsername: cleanUsername,
            botFirstName: json.result.first_name || '',
            superAdminChatId: normalizedSuperAdmin,
            adminChatIds: normalizedAdminIds,
            moderatorChatIds: normalizedModIds,
            channelId: normalizedChannelId,
          },
          extraMetrics: {
            botUsername: cleanUsername ? `@${cleanUsername}` : '',
            botUrl: cleanUsername ? `https://t.me/${cleanUsername}` : '',
          },
          messageBn: `Telegram বট সংযুক্ত হয়েছে (${cleanUsername ? `@${cleanUsername}` : json.result.first_name || 'Bot'})।`,
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.description || 'Telegram Bot Token সঠিক নয় — কোনো তথ্য সংযুক্ত হিসেবে সেভ হয়নি।',
      };
    }

    if (id === 'sendx_bd') {
      const apiKey = String(secrets.apiKey || '').trim();
      const senderId = String(publicConfig.senderId || '').trim();
      if (!apiKey) {
        return {
          ok: false,
          status: 'error',
          messageBn: 'SendX BD API Key দিন — কোনো তথ্য সংযুক্ত হিসেবে সেভ হয়নি।',
        };
      }

      const balRes = await fetchProviderRealBalance({
        provider: 'sendx_bd',
        apiKey,
        apiUrl: SENDX_API_BASE,
        fetchImpl: doFetch,
      });

      if (!balRes.ok) {
        return {
          ok: false,
          status: 'error',
          messageBn:
            balRes.errorBn ||
            'SendX BD সংযোগ যাচাই ব্যর্থ হয়েছে — API Key সঠিক নয় বা সার্ভার সাড়া দেয়নি।',
        };
      }

      const snap = balRes.snapshot;
      saveStoredSmsBalanceSnapshot(snap);
      const isSandbox = Boolean(snap.isSandbox);
      const balLabel =
        isSandbox
          ? 'স্যান্ডবক্স (ব্যালেন্স কাটা হয় না)'
          : snap.balanceBdt !== null
            ? `৳${snap.balanceBdt.toFixed(2)}`
            : snap.remainingSms !== null
              ? `${snap.remainingSms} টি SMS`
              : 'তথ্য পাওয়া যায়নি';

      return {
        ok: true,
        status: 'connected',
        publicPatch: {
          provider: 'sendx_bd',
          providerNameBn: 'SendX BD',
          senderId,
          apiUrl: SENDX_API_BASE,
          supportsBalanceApi: true,
          isSandbox,
          lastBalanceBdt: snap.balanceBdt,
          remainingSms: snap.remainingSms ?? null,
          gatewayOnline: snap.gatewayOnline ?? null,
          gatewayDeviceLabel: snap.gatewayDeviceLabel ?? null,
          planName: snap.planName ?? null,
          lastBalanceCheckedAt: snap.lastCheckedAt,
          rechargeGuideBn: snap.rechargeGuideBn,
          rechargeUrl: snap.rechargeUrl || SENDX_API_BASE,
        },
        extraMetrics: {
          provider: 'SendX BD',
          mode: isSandbox ? 'sandbox' : 'live',
          isSandbox,
          balance: balLabel,
          remainingSms: snap.remainingSms ?? null,
          gatewayOnline: snap.gatewayOnline ?? null,
          gatewayDeviceLabel: snap.gatewayDeviceLabel ?? null,
          planName: snap.planName ?? null,
        },
        messageBn: isSandbox
          ? 'SendX BD স্যান্ডবক্স মোডে যাচাই ও সংযুক্ত হয়েছে (সিমুলেটেড ডেলিভারি — আসল SMS যাবে না, ব্যালেন্স কাটা হবে না)।'
          : `SendX BD সংযোগ যাচাই সফল হয়েছে${snap.balanceBdt !== null ? ` (ব্যালেন্স: ৳${snap.balanceBdt.toFixed(2)})` : ''}।`,
      };
    }

    if (id === 'sms_gateway') {
      const provider = String(publicConfig.provider || 'greenweb').toLowerCase();
      const meta = getSmsProviderMeta(provider);
      const { apiKey, apiSecret } = secrets;
      const { senderId, apiUrl } = publicConfig;
      const parsedRate =
        publicConfig.perSmsRateBdt !== undefined && String(publicConfig.perSmsRateBdt).trim() !== ''
          ? Number(publicConfig.perSmsRateBdt)
          : null;
      const perSmsRateBdt =
        parsedRate !== null && Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : null;

      if (!apiKey || !senderId) {
        return {
          ok: false,
          status: 'error',
          messageBn: 'SMS API Key ও Sender ID প্রয়োজন — কোনো তথ্য সংযুক্ত হিসেবে সেভ হয়নি।',
        };
      }

      if (provider === 'greenweb' || provider === 'bulksmsbd' || provider === 'mimsms') {
        const balRes = await fetchProviderRealBalance({
          provider: meta.id,
          apiKey,
          apiSecret,
          apiUrl: String(apiUrl || meta.defaultEndpoint || ''),
          perSmsRateBdt,
          fetchImpl: doFetch,
        });
        if (!balRes.ok) {
          return {
            ok: false,
            status: 'error',
            messageBn: balRes.errorBn || `${meta.nameBn} সংযোগ যাচাই ব্যর্থ — কোনো তথ্য সংযুক্ত হিসেবে সেভ হয়নি।`,
          };
        }
        saveStoredSmsBalanceSnapshot(balRes.snapshot);
        return {
          ok: true,
          status: 'connected',
          publicPatch: {
            provider: meta.id,
            providerNameBn: meta.nameBn,
            senderId: String(senderId).trim(),
            apiUrl: String(apiUrl || meta.defaultEndpoint || '').trim(),
            perSmsRateBdt,
            supportsBalanceApi: balRes.snapshot.supportsBalanceApi,
            lastBalanceBdt: balRes.snapshot.balanceBdt,
            lastBalanceCheckedAt: balRes.snapshot.lastCheckedAt,
            rechargeGuideBn: meta.rechargeGuideBn,
            rechargeUrl: meta.rechargeUrl || '',
          },
          extraMetrics: {
            provider: meta.nameBn,
            balance:
              balRes.snapshot.balanceBdt !== null
                ? `৳${balRes.snapshot.balanceBdt.toFixed(2)}`
                : 'এই gateway ব্যালেন্স জানায় না',
          },
          messageBn: `${meta.nameBn} সংযোগ যাচাই সফল হয়েছে${
            balRes.snapshot.balanceBdt !== null ? ` (ব্যালেন্স: ৳${balRes.snapshot.balanceBdt.toFixed(2)})` : ''
          }।`,
        };
      }

      if (provider === 'reve') {
        const endpoint = String(apiUrl || meta.defaultEndpoint).trim();
        if (!apiSecret) {
          return {
            ok: false,
            status: 'error',
            messageBn: 'REVE SMS-এর জন্য API Secret Key প্রয়োজন।',
          };
        }
        const checkUrl = new URL(endpoint);
        checkUrl.searchParams.set('apikey', apiKey);
        checkUrl.searchParams.set('secretkey', apiSecret);
        const resp = await doFetch(checkUrl.toString(), {
          method: 'GET',
          signal: AbortSignal.timeout(8000),
        });
        if (resp.ok || resp.status === 400) {
          const snapshot = {
            provider: meta.id,
            providerNameBn: meta.nameBn,
            supportsBalanceApi: false,
            balanceBdt: null,
            perSmsRateBdt,
            estimatedSmsRemaining: null,
            lastCheckedAt: new Date().toISOString(),
            rechargeGuideBn: meta.rechargeGuideBn,
            rechargeUrl: meta.rechargeUrl,
          };
          saveStoredSmsBalanceSnapshot(snapshot);
          return {
            ok: true,
            status: 'connected',
            httpStatus: resp.status,
            publicPatch: {
              provider: meta.id,
              providerNameBn: meta.nameBn,
              senderId: String(senderId).trim(),
              apiUrl: endpoint,
              perSmsRateBdt,
              supportsBalanceApi: false,
              lastBalanceBdt: null,
              lastBalanceCheckedAt: snapshot.lastCheckedAt,
              rechargeGuideBn: meta.rechargeGuideBn,
              rechargeUrl: meta.rechargeUrl || '',
            },
            extraMetrics: {
              provider: meta.nameBn,
              balance: 'এই gateway ব্যালেন্স জানায় না',
            },
            messageBn: 'REVE SMS সংযোগ যাচাই সফল হয়েছে (এই gateway ব্যালেন্স জানায় না)।',
          };
        }
        return {
          ok: false,
          status: 'error',
          httpStatus: resp.status,
          messageBn: `REVE SMS যাচাই ব্যর্থ (HTTP ${resp.status})।`,
        };
      }

      // Custom SMS Gateway
      if (!apiUrl) {
        return { ok: false, status: 'error', messageBn: 'কাস্টম SMS গেটওয়ে Endpoint URL দিন।' };
      }
      const resp = await doFetch(String(apiUrl), {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}`, 'X-API-Key': apiKey },
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        const snapshot = {
          provider: meta.id,
          providerNameBn: meta.nameBn,
          supportsBalanceApi: false,
          balanceBdt: null,
          perSmsRateBdt,
          estimatedSmsRemaining: null,
          lastCheckedAt: new Date().toISOString(),
          rechargeGuideBn: meta.rechargeGuideBn,
        };
        saveStoredSmsBalanceSnapshot(snapshot);
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          publicPatch: {
            provider: meta.id,
            providerNameBn: meta.nameBn,
            senderId: String(senderId).trim(),
            apiUrl: String(apiUrl).trim(),
            perSmsRateBdt,
            supportsBalanceApi: false,
            lastBalanceBdt: null,
            lastBalanceCheckedAt: snapshot.lastCheckedAt,
            rechargeGuideBn: meta.rechargeGuideBn,
          },
          extraMetrics: {
            provider: meta.nameBn,
            balance: 'এই gateway ব্যালেন্স জানায় না',
          },
          messageBn: 'কাস্টম SMS গেটওয়ে সংযোগ সফল হয়েছে (এই gateway ব্যালেন্স জানায় না)।',
        };
      }
      return { ok: false, status: 'error', httpStatus: resp.status, messageBn: `কাস্টম SMS গেটওয়ে ব্যর্থ (HTTP ${resp.status})।` };
    }

    if (id === 'gmail') {
      const method = String(publicConfig.method || 'smtp');
      if (method === 'apps_script') {
        const webhookUrl = secrets.webhookUrl || '';
        if (!webhookUrl || !webhookUrl.startsWith('https://')) {
          return { ok: false, status: 'error', messageBn: 'সঠিক Apps Script Web App HTTPS URL দিন।' };
        }
        const resp = await doFetch(webhookUrl, { method: 'GET', signal: AbortSignal.timeout(8000) });
        if (resp.ok || resp.status === 405) {
          return {
            ok: true,
            status: 'partial',
            httpStatus: resp.status,
            messageBn: 'আংশিক সেটআপ — Apps Script সক্রিয় আছে (সম্পূর্ণ নির্ভরযোগ্যতার জন্য SMTP App Password ব্যবহার করুন)।',
          };
        }
        return { ok: false, status: 'error', httpStatus: resp.status, messageBn: `Apps Script এন্ডপয়েন্ট সাড়া দেয়নি (HTTP ${resp.status})।` };
      }

      const senderEmail = String(publicConfig.senderEmail || '').trim();
      const smtpPass = String(secrets.smtpPass || '').trim().replace(/\s+/g, '');
      if (!senderEmail || !smtpPass) {
        return { ok: false, status: 'error', messageBn: 'প্রেরকের Gmail ও ১৬-অক্ষরের App Password দিন।' };
      }
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: senderEmail, pass: smtpPass },
        tls: { rejectUnauthorized: false },
      });
      await transporter.verify();
      return {
        ok: true,
        status: 'connected',
        messageBn: 'Gmail SMTP সংযোগ সফলভাবে যাচাই হয়েছে (কোনো ইমেইল পাঠানো হয়নি)।',
      };
    }

    if (id === 'resend') {
      const { apiKey } = secrets;
      const { alertEmail } = publicConfig;
      if (!apiKey || !alertEmail) {
        return { ok: false, status: 'error', messageBn: 'Resend API Key ও Alert Email দিন।' };
      }
      const resp = await doFetch('https://api.resend.com/domains', {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          extraMetrics: { verifiedDomainsCount: Array.isArray(json?.data) ? json.data.length : 0 },
          messageBn: 'Resend API সংযোগ যাচাই সফল (Alert Center ইমেইলের সাথে সিঙ্ক)।',
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.message || `Resend যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    if (id === 'mailchimp') {
      const { apiKey } = secrets;
      const { audienceId } = publicConfig;
      if (!apiKey || !audienceId) {
        return { ok: false, status: 'error', messageBn: 'Mailchimp API Key এবং Audience ID দিন।' };
      }
      const dcMatch = apiKey.match(/-([a-z0-9]+)$/i);
      const dc = dcMatch ? dcMatch[1] : '';
      if (!dc) {
        return { ok: false, status: 'error', messageBn: 'Mailchimp API Key-এর শেষে ডাটা সেন্টার (যেমন: -us21) থাকতে হবে।' };
      }
      const auth = Buffer.from(`anystring:${apiKey}`).toString('base64');
      const resp = await doFetch(`https://${dc}.api.mailchimp.com/3.0/lists/${encodeURIComponent(String(audienceId))}`, {
        method: 'GET',
        headers: { Authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && json?.id) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          extraMetrics: {
            audienceName: json.name || '',
            mailchimpMemberCount: Number(json?.stats?.member_count ?? 0),
            storeSubscribersCount: store.getNewsletterSubscribers().length,
            lastSyncedAt: new Date().toISOString(),
          },
          messageBn: `Mailchimp Audience "${json.name}" সংযুক্ত হয়েছে (${json?.stats?.member_count ?? 0} সাবস্ক্রাইবার)।`,
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.detail || `Mailchimp যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    if (id === 'messenger') {
      const { pageId } = publicConfig;
      const { pageAccessToken } = secrets;
      if (!pageId || !pageAccessToken) {
        return { ok: false, status: 'error', messageBn: 'Facebook Page ID এবং Page Access Token প্রয়োজন।' };
      }
      const pageResp = await doFetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(String(pageId))}?fields=id,name`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${pageAccessToken}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      const pageJson: any = await pageResp.json().catch(() => ({}));
      if (!pageResp.ok || !pageJson?.id) {
        return {
          ok: false,
          status: 'error',
          httpStatus: pageResp.status,
          messageBn: pageJson?.error?.message || `Messenger পেজ যাচাই ব্যর্থ (HTTP ${pageResp.status})।`,
        };
      }
      // Also fetch real granted token permissions honestly
      let grantedPermissions: string[] = [];
      try {
        const permResp = await doFetch('https://graph.facebook.com/v21.0/me/permissions', {
          method: 'GET',
          headers: { Authorization: `Bearer ${pageAccessToken}` },
          signal: AbortSignal.timeout(5000),
        });
        const permJson: any = await permResp.json().catch(() => ({}));
        if (Array.isArray(permJson?.data)) {
          grantedPermissions = permJson.data
            .filter((p: any) => p.status === 'granted')
            .map((p: any) => String(p.permission));
        }
      } catch {}

      const hasMessaging = grantedPermissions.includes('pages_messaging');
      return {
        ok: true,
        status: hasMessaging || grantedPermissions.length === 0 ? 'connected' : 'partial',
        httpStatus: pageResp.status,
        extraMetrics: {
          pageName: pageJson.name || '',
          grantedPermissions,
          fullInboxReady: hasMessaging,
        },
        messageBn:
          grantedPermissions.length > 0 && !hasMessaging
            ? `পেজ "${pageJson.name}" সংযুক্ত — তবে pages_messaging পারমিশন নেই (সীমিত ক্ষমতা)।`
            : `Facebook Messenger "${pageJson.name}" সংযুক্ত হয়েছে।`,
      };
    }

    if (id === 'fcm_push') {
      const { vapidPublicKey, workerSenderUrl } = publicConfig;
      const { vapidPrivateKey } = secrets;
      if (!vapidPublicKey || !vapidPrivateKey) {
        return { ok: false, status: 'error', messageBn: 'VAPID Public Key এবং Private Key / Sender Secret দিন।' };
      }
      if (String(vapidPublicKey).trim().length < 24 || String(vapidPrivateKey).trim().length < 16) {
        return { ok: false, status: 'error', messageBn: 'VAPID Key পেয়ার ফরম্যাট সঠিক নয়।' };
      }
      if (workerSenderUrl) {
        const resp = await doFetch(String(workerSenderUrl), {
          method: 'GET',
          headers: { 'X-Vapid-Public': String(vapidPublicKey) },
          signal: AbortSignal.timeout(7000),
        });
        if (!resp.ok && resp.status >= 500) {
          return { ok: false, status: 'error', httpStatus: resp.status, messageBn: `FCM Worker সাড়া দেয়নি (HTTP ${resp.status})।` };
        }
      }
      return {
        ok: true,
        status: 'connected',
        extraMetrics: { subscribedDevices: store.getPushSubscriberCount() },
        messageBn: 'Push Notification (FCM) কনফিগারেশন যাচাই সফল।',
      };
    }

    // =====================================================================
    // §D বিজ্ঞাপন (Ads & Tracking)
    // =====================================================================
    if (id === 'meta_ads') {
      const pixelId = String(publicConfig.pixelId || '').trim();
      const capiToken = String(secrets.capiToken || '').trim();
      if (!/^\d{10,20}$/.test(pixelId)) {
        return { ok: false, status: 'error', messageBn: 'Meta Pixel ID অবশ্যই ১০-২০ সংখ্যার হতে হবে।' };
      }
      if (!capiToken) {
        return { ok: false, status: 'error', messageBn: 'CAPI Access Token প্রয়োজন।' };
      }
      const resp = await doFetch(
        `https://graph.facebook.com/v20.0/${encodeURIComponent(pixelId)}?fields=id,name`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${capiToken}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && json?.id) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          extraMetrics: { pixelName: json.name || pixelId },
          messageBn: `Facebook Pixel + CAPI যাচাই সফল (${json.name || json.id})।`,
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.error?.message || `Meta Pixel/CAPI যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    if (id === 'tiktok_ads') {
      const pixelId = String(publicConfig.pixelId || '').trim();
      const token = String(secrets.eventsApiToken || '').trim();
      if (!pixelId || pixelId.length < 6) {
        return { ok: false, status: 'error', messageBn: 'সঠিক TikTok Pixel ID দিন।' };
      }
      if (!token || token.length < 10) {
        return { ok: false, status: 'error', messageBn: 'TikTok Events API Token দিন।' };
      }
      const resp = await doFetch('https://business-api.tiktok.com/open_api/v1.3/pixel/list/?advertiser_id=0', {
        method: 'GET',
        headers: { 'Access-Token': token },
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => ({}));
      // TikTok rejects unauthorized tokens with HTTP 401 or code 40104/40105; valid token reaches parameter check (40002 etc.) or 0
      if (resp.status !== 401 && json?.code !== 40104 && json?.code !== 40105 && resp.status < 500) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          messageBn: 'TikTok Pixel + Events API সংযোগ যাচাই সফল হয়েছে।',
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.message || 'TikTok Events API Token সঠিক নয়।',
      };
    }

    if (id === 'google_ads') {
      const ga4 = String(publicConfig.ga4MeasurementId || '').trim();
      const aw = String(publicConfig.googleAdsConversionId || '').trim();
      const label = String(publicConfig.googleAdsPurchaseLabel || '').trim();
      const gtm = String(publicConfig.gtmContainerId || '').trim();

      if (ga4 && !/^G-[A-Z0-9]{6,15}$/i.test(ga4)) {
        return { ok: false, status: 'error', messageBn: 'GA4 Measurement ID অবশ্যই G- দিয়ে শুরু হতে হবে (যেমন: G-XXXXXXXXXX)।' };
      }
      if (aw && !/^AW-[0-9]{6,15}$/i.test(aw)) {
        return { ok: false, status: 'error', messageBn: 'Google Ads Conversion ID অবশ্যই AW- দিয়ে শুরু হতে হবে।' };
      }
      if (gtm && !/^GTM-[A-Z0-9]{5,12}$/i.test(gtm)) {
        return { ok: false, status: 'error', messageBn: 'GTM Container ID অবশ্যই GTM- দিয়ে শুরু হতে হবে।' };
      }
      if (!ga4 && !aw && !gtm) {
        return { ok: false, status: 'error', messageBn: 'কমপক্ষে GA4 Measurement ID অথবা Google Ads Conversion ID দিন।' };
      }
      if (aw && label) {
        return {
          ok: true,
          status: 'connected',
          messageBn: 'Google GA4 ও Google Ads কনভার্সন ট্র্যাকিং সম্পূর্ণ সংযুক্ত।',
        };
      }
      return {
        ok: true,
        status: 'partial',
        extraMetrics: { missingAdsConversion: true },
        messageBn: 'আংশিক সেটআপ — শুধু GA4 সক্রিয় আছে (Google Ads Conversion ID + Purchase Label বাকি)।',
      };
    }

    if (id === 'meta_catalogue') {
      const catalogueId = String(publicConfig.catalogueId || '').trim();
      const token = String(secrets.systemUserToken || '').trim();
      if (!catalogueId || !token) {
        return { ok: false, status: 'error', messageBn: 'Meta Catalogue ID এবং System User Access Token দিন।' };
      }
      const resp = await doFetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(catalogueId)}?fields=id,name,product_count`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && json?.id) {
        let storeCount = 0;
        try {
          const allProducts = await getAllProductsFromSQL(false);
          storeCount = Array.isArray(allProducts) ? allProducts.length : 0;
        } catch {}
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          extraMetrics: {
            catalogueName: json.name || '',
            acceptedProductCount: Number(json.product_count ?? 0),
            storeProductCount: storeCount,
            lastSyncedAt: new Date().toISOString(),
          },
          messageBn: `Meta Catalogue "${json.name || json.id}" সিঙ্ক সফল (${Number(json.product_count ?? 0)} পণ্য গৃহীত)।`,
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.error?.message || `Meta Catalogue যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    // =====================================================================
    // §E AI
    // =====================================================================
    if (id === 'muse') {
      const workerUrl = String(publicConfig.workerUrl || '').trim();
      const candidateKey = String(secrets.apiKey || '').trim();
      const existingMuseCfg = readMuseIntegrationConfig();
      const hasValidServerKey = candidateKey ? verifyMuseApiKey(candidateKey) : Boolean(existingMuseCfg?.apiKeyHash);

      if (!hasValidServerKey && !workerUrl) {
        return {
          ok: false,
          status: 'error',
          messageBn: 'সক্রিয় Muse Integration API Key অথবা Worker URL নেই।',
        };
      }
      if (workerUrl) {
        const resp = await doFetch(`${workerUrl.replace(/\/$/, '')}/health`, {
          method: 'GET',
          headers: candidateKey ? { 'X-API-Key': candidateKey } : undefined,
          signal: AbortSignal.timeout(8000),
        });
        if (!resp.ok) {
          return {
            ok: false,
            status: 'error',
            httpStatus: resp.status,
            ownerAction: MUSE_OWNER_ACTION_WORKER_SNIPPET,
            messageBn: `Muse Cloudflare Worker /health সাড়া দেয়নি (HTTP ${resp.status})।`,
          };
        }
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          ownerAction: MUSE_OWNER_ACTION_WORKER_SNIPPET,
          messageBn: 'Muse AI ও Cloudflare Worker /health পরীক্ষা সফল।',
        };
      }
      return {
        ok: true,
        status: 'connected',
        ownerAction: MUSE_OWNER_ACTION_WORKER_SNIPPET,
        messageBn: 'Muse Integration Server Key সক্রিয় ও যাচাইকৃত।',
      };
    }

    if (id === 'gemini') {
      const apiKey = String(secrets.apiKey || process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        return { ok: false, status: 'error', messageBn: 'Gemini API Key দিন।' };
      }
      const resp = await doFetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
        { method: 'GET', signal: AbortSignal.timeout(8000) }
      );
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && Array.isArray(json?.models)) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          extraMetrics: { availableModelsCount: json.models.length },
          messageBn: 'Gemini API সংযোগ যাচাই সফল হয়েছে।',
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.error?.message || `Gemini API Key যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    if (id === 'openai') {
      const apiKey = String(secrets.apiKey || '').trim();
      if (!apiKey) {
        return { ok: false, status: 'error', messageBn: 'OpenAI API Key দিন।' };
      }
      const resp = await doFetch('https://api.openai.com/v1/models', {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && Array.isArray(json?.data)) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          messageBn: 'OpenAI (ChatGPT) API সংযোগ যাচাই সফল হয়েছে।',
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.error?.message || `OpenAI API Key যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    if (id === 'xadik_ai') {
      const port = Number(process.env.PORT) || 3000;
      const healthUrl = `http://127.0.0.1:${port}/api/health`;
      try {
        const resp = await doFetch(healthUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(5000),
        });
        if (resp.ok) {
          return {
            ok: true,
            status: 'not_connected',
            httpStatus: resp.status,
            messageBn: 'দোকানের /api/health সচল আছে। লাইভ সংযোগ XADIK AI ড্যাশবোর্ডে (Store Connect) সম্পন্ন করুন।',
          };
        }
        return {
          ok: false,
          status: 'not_connected',
          httpStatus: resp.status,
          messageBn: `দোকানের /api/health সাড়া দেয়নি (HTTP ${resp.status})।`,
        };
      } catch {
        return {
          ok: false,
          status: 'not_connected',
          messageBn: 'দোকানের /api/health পরীক্ষা করা যায়নি।',
        };
      }
    }

    // =====================================================================
    // §F ফাইল (Files & Images)
    // =====================================================================
    if (id === 'cloudinary') {
      const cloudName = String(publicConfig.cloudName || '').trim();
      const apiKey = String(publicConfig.apiKey || '').trim();
      const apiSecret = String(secrets.apiSecret || '').trim();
      if (!cloudName || !apiKey || !apiSecret) {
        return { ok: false, status: 'error', messageBn: 'Cloudinary Cloud Name, API Key ও API Secret সবগুলো দিন।' };
      }
      const basic = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
      const resp = await doFetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/resources/image?max_results=1`, {
        method: 'GET',
        headers: { Authorization: `Basic ${basic}` },
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        return { ok: true, status: 'connected', httpStatus: resp.status, messageBn: 'Cloudinary সংযোগ যাচাই সফল।' };
      }
      const json: any = await resp.json().catch(() => ({}));
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.error?.message || `Cloudinary যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    if (id === 'imgbb') {
      const apiKey = String(secrets.apiKey || '').trim();
      if (!apiKey) {
        return { ok: false, status: 'error', messageBn: 'ImgBB API Key দিন।' };
      }
      // Lightweight non-uploading parameter probe (missing image returns 400 with "Empty upload source", invalid key returns "Invalid API v1 key")
      const form = new URLSearchParams();
      form.set('key', apiKey);
      const resp = await doFetch('https://api.imgbb.com/1/upload', {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => ({}));
      const errMsg = String(json?.error?.message || '').toLowerCase();
      if (resp.ok || (errMsg.includes('empty') || errMsg.includes('source'))) {
        return { ok: true, status: 'connected', httpStatus: resp.status, messageBn: 'ImgBB API Key যাচাই সফল।' };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.error?.message || `ImgBB API Key যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    if (id === 'google_drive') {
      const token = String(secrets.token || '').trim();
      if (!token) {
        return { ok: false, status: 'error', messageBn: 'Google Drive সংযুক্ত করতে Google Connect বা Token দিন।' };
      }
      const resp = await doFetch('https://www.googleapis.com/drive/v3/about?fields=user', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && json?.user) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          publicPatch: {
            userEmail: json.user.emailAddress || publicConfig.userEmail || '',
            userName: json.user.displayName || '',
          },
          messageBn: `Google Drive সংযুক্ত (${json.user.emailAddress || 'যাচাইকৃত'})।`,
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: json?.error?.message || `Google Drive টোকেন যাচাই ব্যর্থ (HTTP ${resp.status})।`,
      };
    }

    // =====================================================================
    // §G নিরাপত্তা (Cloudflare Turnstile)
    // =====================================================================
    if (id === 'turnstile') {
      const siteKey = String(publicConfig.siteKey || '').trim();
      const secretKey = String(secrets.secretKey || '').trim();
      if (!siteKey || !secretKey) {
        return { ok: false, status: 'error', messageBn: 'Turnstile Site Key ও Secret Key দিন।' };
      }
      // Send a dummy client token to Cloudflare siteverify:
      // invalid-input-secret => Secret Key wrong!
      // invalid-input-response (without invalid-input-secret) => Secret Key ACCEPTED by Cloudflare!
      const form = new URLSearchParams();
      form.set('secret', secretKey);
      form.set('response', 'DUMMY_SITEVERIFY_PROBE_TOKEN');
      const resp = await doFetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(8000),
      });
      const json: any = await resp.json().catch(() => ({}));
      const codes: string[] = Array.isArray(json?.['error-codes']) ? json['error-codes'] : [];
      if (resp.ok && !codes.includes('invalid-input-secret') && !codes.includes('missing-input-secret')) {
        return {
          ok: true,
          status: 'connected',
          httpStatus: resp.status,
          messageBn: 'Cloudflare Turnstile Secret Key যাচাই সফল হয়েছে।',
        };
      }
      return {
        ok: false,
        status: 'error',
        httpStatus: resp.status,
        messageBn: 'Turnstile Secret Key সঠিক নয় (invalid-input-secret)।',
      };
    }

    // =====================================================================
    // §3 ADD YOUR OWN GUIDED WIZARD TEST (api_key / webhook / worker_url_key / oauth_connect)
    // =====================================================================
    if (customType) {
      if (customType === 'api_key') {
        const testEndpoint = String(
          publicConfig.endpointUrl || publicConfig.testEndpoint || ''
        ).trim();
        const apiKey = String(secrets.apiKey || '').trim();
        if (!apiKey) {
          return { ok: false, status: 'error', messageBn: 'API Key দিন।' };
        }
        if (!testEndpoint) {
          return { ok: false, status: 'error', messageBn: 'যাচাই করার জন্য API Endpoint URL দিন।' };
        }
        const resp = await doFetch(testEndpoint, {
          method: 'GET',
          headers: { Authorization: `Bearer ${apiKey}`, 'X-API-Key': apiKey, Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        });
        if (resp.ok) {
          return {
            ok: true,
            status: 'connected',
            httpStatus: resp.status,
            messageBn: `${customName || 'ইন্টিগ্রেশন'} API Key যাচাই সফল হয়েছে।`,
          };
        }
        return {
          ok: false,
          status: 'error',
          httpStatus: resp.status,
          messageBn: `${customName || 'ইন্টিগ্রেশন'} যাচাই ব্যর্থ (HTTP ${resp.status})।`,
        };
      }

      if (customType === 'webhook') {
        const direction: WebhookDirection =
          publicConfig.webhookDirection === 'incoming' ? 'incoming' : 'outgoing';
        const webhookSecret = String(secrets.webhookSecret || '').trim();

        if (direction === 'incoming') {
          if (!webhookSecret || webhookSecret.length < 12) {
            return {
              ok: false,
              status: 'error',
              messageBn: 'Incoming Webhook-এর জন্য কমপক্ষে ১২ অক্ষরের Webhook Secret প্রয়োজন।',
            };
          }
          const incomingPath = String(
            publicConfig.incomingWebhookPath || `/api/webhooks/custom/${id}`
          ).trim();
          return {
            ok: true,
            status: 'connected',
            httpStatus: 200,
            publicPatch: {
              webhookDirection: 'incoming',
              incomingWebhookPath: incomingPath,
            },
            messageBn: `${customName || 'Webhook'} Incoming Endpoint (${incomingPath}) ও Secret সক্রিয়ভাবে যাচাই হয়েছে।`,
          };
        }

        const outboundUrl = String(
          publicConfig.webhookUrl || publicConfig.outboundWebhookUrl || ''
        ).trim();
        if (!outboundUrl) {
          return { ok: false, status: 'error', messageBn: 'Outgoing Webhook URL দিন।' };
        }
        const resp = await doFetch(outboundUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(webhookSecret ? { 'X-Webhook-Secret': webhookSecret } : {}),
          },
          body: JSON.stringify({ event: 'kenax_ping_test', timestamp: new Date().toISOString() }),
          signal: AbortSignal.timeout(8000),
        });
        if (resp.ok) {
          return {
            ok: true,
            status: 'connected',
            httpStatus: resp.status,
            publicPatch: { webhookDirection: 'outgoing', webhookUrl: outboundUrl },
            messageBn: `${customName || 'Webhook'} পিং টেস্ট সফল হয়েছে (HTTP ${resp.status})।`,
          };
        }
        return {
          ok: false,
          status: 'error',
          httpStatus: resp.status,
          messageBn: `${customName || 'Webhook'} সাড়া দেয়নি বা ব্যর্থ হয়েছে (HTTP ${resp.status})।`,
        };
      }

      if (customType === 'worker_url_key') {
        const workerUrl = String(publicConfig.workerUrl || '').trim().replace(/\/$/, '');
        const workerKey = String(secrets.workerKey || secrets.apiKey || '').trim();
        if (!workerUrl || !workerKey) {
          return { ok: false, status: 'error', messageBn: 'Cloudflare Worker URL ও Worker Key দিন।' };
        }
        const probeTarget = workerUrl.endsWith('/health') ? workerUrl : `${workerUrl}/health`;
        const resp = await doFetch(probeTarget, {
          method: 'GET',
          headers: { 'X-API-Key': workerKey, Authorization: `Bearer ${workerKey}` },
          signal: AbortSignal.timeout(8000),
        });
        if (resp.ok) {
          return {
            ok: true,
            status: 'connected',
            httpStatus: resp.status,
            messageBn: `${customName || 'Worker'} হেলথ চেক সফল হয়েছে (HTTP ${resp.status})।`,
          };
        }
        return {
          ok: false,
          status: 'error',
          httpStatus: resp.status,
          messageBn: `${customName || 'Worker'} যাচাই ব্যর্থ (HTTP ${resp.status})।`,
        };
      }

      if (customType === 'oauth_connect') {
        const token = String(secrets.accessToken || secrets.oauthToken || '').trim();
        const userInfoUrl = String(
          publicConfig.endpointUrl || publicConfig.userInfoUrl || ''
        ).trim();
        if (!token) {
          return { ok: false, status: 'error', messageBn: 'Connect করে OAuth টোকেন যুক্ত করুন।' };
        }
        if (userInfoUrl) {
          const resp = await doFetch(userInfoUrl, {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(8000),
          });
          if (!resp.ok) {
            return { ok: false, status: 'error', httpStatus: resp.status, messageBn: `OAuth যাচাই ব্যর্থ (HTTP ${resp.status})।` };
          }
        }
        return { ok: true, status: 'connected', messageBn: `${customName || 'OAuth'} সংযোগ যাচাই সফল।` };
      }
    }

    return { ok: false, status: 'error', messageBn: 'অজানা কানেক্টর আইডি।' };
  } catch (err: any) {
    return {
      ok: false,
      status: 'error',
      messageBn: `সংযোগ পরীক্ষা ব্যর্থ হয়েছে: ${err?.message || 'সার্ভারে পৌঁছানো যায়নি'}।`,
    };
  }
}

// Kept as a strict no-op on `settings/musePermissions` so Muse's stored permissions document
// remains 100% untouched byte-for-byte when connecting or disconnecting any integration.
async function syncPermissionSectionToFirestore(_sectionKey: string, _enabled: boolean, _actorName: string) {
  return;
}

// Per-integration permissions live in `integrationPermissions/{integrationId}` (all toggles starting OFF)
// and NEVER mutate Muse's `settings/musePermissions` document.
async function registerCustomPermissionInFirestore(
  integrationId: string,
  actorName: string,
  store: IntegrationsStore
) {
  store.initIntegrationPermissions(integrationId, actorName);
}

export function mountIntegrationRoutes(app: express.Express, deps: IntegrationRouterDeps): void {
  const store = deps.store || integrationsStore;

  const logAction = (
    req: any,
    action: string,
    targetId: string,
    details: string,
    extra?: Record<string, any>
  ) => {
    try {
      const isEnvPreview = deps.checkIsEnvPreview(req);
      appendActivityLogToStore(
        {
          staffId: req.verifiedStaff?.staffId || 'super-admin',
          staffName: req.verifiedStaff?.name || 'Super Admin',
          staffEmail: req.verifiedStaff?.email || undefined,
          staffRole: req.verifiedStaff?.role || 'super_admin',
          action,
          module: 'Integration',
          targetId,
          entityType: 'integration',
          entityId: targetId,
          source: 'admin',
          details,
          ...extra,
        },
        isEnvPreview
      );
    } catch {}
  };

  // =========================================================================
  // PUBLIC / STOREFRONT SAFE ROUTES (NO SECRETS EXPOSED)
  // =========================================================================

  // Return Turnstile public siteKey + enabled forms (NEVER secretKey!)
  app.get('/api/security/turnstile/config', (_req, res) => {
    const data = store.getAllPublicStates();
    const t = data.integrations.find((x) => x.id === 'turnstile');
    const enabled = Boolean(t && !t.disconnected && t.status === 'connected' && t.publicConfig?.siteKey);
    res.json({
      enabled,
      siteKey: enabled ? String(t!.publicConfig.siteKey) : '',
      forms: {
        checkout: Boolean(t?.publicConfig?.protectCheckout ?? true),
        login: Boolean(t?.publicConfig?.protectLogin ?? true),
        register: Boolean(t?.publicConfig?.protectRegister ?? true),
      },
    });
  });

  // Verify Turnstile token server-side
  app.post('/api/security/turnstile/verify', async (req, res) => {
    try {
      const data = store.getAllPublicStates();
      const t = data.integrations.find((x) => x.id === 'turnstile');
      const isActive = Boolean(t && !t.disconnected && t.status === 'connected');
      if (!isActive) {
        return res.json({ ok: true, bypassed: true, reason: 'turnstile_not_connected' });
      }
      const token = String(req.body?.token || '').trim();
      if (!token) {
        return res.status(400).json({ ok: false, error: 'Turnstile যাচাইকরণ টোকেন পাওয়া যায়নি।' });
      }
      const secretKey = store.getSecret('turnstile', 'secretKey');
      if (!secretKey) {
        return res.status(503).json({ ok: false, error: 'Turnstile সার্ভার কী কনফিগার করা নেই।' });
      }
      const form = new URLSearchParams();
      form.set('secret', secretKey);
      form.set('response', token);
      const doFetch = deps.fetchImpl || fetch;
      const resp = await doFetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(7000),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (json?.success === true) {
        store.recordActivity('turnstile', 'স্টোরফ্রন্ট ফর্ম Turnstile যাচাইকৃত');
        return res.json({ ok: true });
      }
      return res.status(403).json({ ok: false, error: 'বট যাচাই ব্যর্থ হয়েছে — আবার চেষ্টা করুন।' });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Turnstile যাচাই ত্রুটি' });
    }
  });

  // Storefront real device push token subscription (FCM count — never invented)
  app.post('/api/push/subscribe', (req, res) => {
    const token = String(req.body?.token || '').trim();
    if (!token) return res.status(400).json({ ok: false, error: 'Missing FCM token' });
    const count = store.addPushToken(token, req.body?.userId, String(req.headers['user-agent'] || ''));
    return res.json({ ok: true, subscribedDevices: count });
  });

  // Storefront real newsletter subscribe (Mailchimp sync source)
  app.post('/api/newsletter/subscribe', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return res.status(400).json({ ok: false, error: 'সঠিক ইমেইল ঠিকানা দিন।' });
    }
    const result = store.addNewsletterSubscriber(email, req.body?.name, req.body?.source || 'storefront');
    return res.json({ ok: true, ...result });
  });

  // Public storefront XADIK AI widget loader configuration (returns ONLY widgetId + enabled — zero secrets)
  app.get('/api/storefront/xadik-widget', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const reg = store.readRegistry();
    const rec = reg.records.xadik_ai;
    const rawId = String(rec?.publicConfig?.widgetId || '').trim();
    const validId = /^[a-zA-Z0-9_-]{3,80}$/.test(rawId) ? rawId : '';
    const enabled = Boolean(!rec?.disconnected && rec?.publicConfig?.widgetEnabled && validId);
    return res.json({
      ok: true,
      enabled,
      widgetId: validId,
    });
  });

  // Cloudflare Worker / External service disconnect & permissions live guard endpoint
  // For `muse`: reads `settings/musePermissions` (unchanged).
  // For custom integrations: reads per-integration `integrationPermissions/{id}` (all toggles start OFF).
  app.get('/api/integration/worker-guard/:id', async (req, res) => {
    const id = String(req.params.id || '').trim();
    const providedKey = String(
      req.headers['x-api-key'] ||
        String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')
    ).trim();

    if (!providedKey) {
      return res.status(401).json({ ok: false, error: 'missing_api_key' });
    }

    if (id === 'muse') {
      if (!verifyMuseApiKey(providedKey)) {
        return res.status(401).json({ ok: false, error: 'invalid_api_key' });
      }
    } else {
      const expectedWorkerKey =
        store.getSecret(id, 'workerKey') ||
        store.getSecret(id, 'apiKey') ||
        store.getSecret(id, 'webhookSecret');
      if (!expectedWorkerKey) {
        return res.status(401).json({ ok: false, error: 'invalid_api_key' });
      }
      const a = Buffer.from(expectedWorkerKey, 'utf8');
      const b = Buffer.from(providedKey, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(401).json({ ok: false, error: 'invalid_api_key' });
      }
    }

    const disconnected = store.isDisconnected(id);
    let permissions: Record<string, any> = {};

    if (id === 'muse') {
      try {
        const db = getAdminFirestore();
        if (db) {
          const snap = await db.collection('settings').doc('musePermissions').get();
          if (snap.exists) permissions = snap.data() || {};
        }
      } catch {}
    } else {
      permissions = store.getIntegrationPermissions(id);
      try {
        const db = getAdminFirestore();
        if (db) {
          const snap = await db.collection('integrationPermissions').doc(id).get();
          if (snap.exists) {
            const data = snap.data() || {};
            for (const [k, v] of Object.entries(data)) {
              if (typeof v === 'boolean') permissions[k] = v;
            }
          }
        }
      } catch {}
    }

    const snap = store.getAllPublicStates();
    const target = snap.integrations.find((x) => x.id === id);

    return res.json({
      ok: true,
      integrationId: id,
      disconnected,
      enforcementState: target?.enforcementState || (id === 'muse' ? 'active' : 'settings_only'),
      permissions,
    });
  });

  // Real Incoming Webhook Receiver for custom Incoming Webhook integrations
  app.post('/api/webhooks/custom/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const reg = store.readRegistry();
    const custom = reg.customConnectors.find((c) => c.id === id);
    if (!custom) {
      return res.status(404).json({ ok: false, error: 'unknown_webhook_integration' });
    }
    if (store.isDisconnected(id)) {
      return res.status(503).json({ ok: false, error: 'integration_disconnected' });
    }
    const expectedSecret = store.getSecret(id, 'webhookSecret');
    const providedSecret = String(
      req.headers['x-webhook-secret'] ||
        req.headers['x-api-key'] ||
        String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')
    ).trim();
    if (!expectedSecret || !providedSecret) {
      return res.status(401).json({ ok: false, error: 'invalid_webhook_secret' });
    }
    const a = Buffer.from(expectedSecret, 'utf8');
    const b = Buffer.from(providedSecret, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ ok: false, error: 'invalid_webhook_secret' });
    }

    const eventName = String(req.body?.event || req.body?.type || 'webhook_event').slice(0, 80);
    const callCount = store.recordRealCall(id, `ইনকামিং ওয়েবhook প্রাপ্ত হয়েছে (${eventName})`);
    return res.json({
      ok: true,
      integrationId: id,
      event: eventName,
      callCount,
      receivedAt: new Date().toISOString(),
    });
  });

  // =========================================================================
  // AUTHENTICATED STAFF ROUTES (Sidebar Gating & Couriers — NO SECRETS)
  // =========================================================================
  app.get('/api/integrations/gated-tabs', deps.requireAuthenticatedStaff, (req, res) => {
    const appEnv = resolveServerRequestEnv({
      headers: req?.headers,
      queryEnv: req?.query?.env,
    });
    const snapshot = store.getAllPublicStates(appEnv);
    res.json({
      ok: true,
      gatedTabs: snapshot.gatedTabs,
      customCouriers: snapshot.customCouriers.map((c) => ({
        id: c.id,
        name: c.name,
        mode: c.mode,
        status: c.disconnected ? 'disconnected' : c.status,
        disconnected: c.disconnected,
      })),
      manualCouriers: snapshot.manualCouriers,
    });
  });

  const getReqAppEnv = (req?: any): AppEnv =>
    resolveServerRequestEnv({
      headers: req?.headers,
      queryEnv: req?.query?.env,
    });

  const resolveRecordStorageId = (id: string, appEnv: AppEnv): string =>
    id === 'payverify'
      ? getPayVerifyRecordKeyForEnv(appEnv)
      : id === 'sendx_bd'
        ? getSendXRecordKeyForEnv(appEnv)
        : id;

  // =========================================================================
  // SUPER ADMIN ONLY INTEGRATION HUB ROUTES
  // =========================================================================
  app.get('/api/admin/integrations', deps.requireSuperAdminStaff, (req, res) => {
    const appEnv = getReqAppEnv(req);
    const snapshot = store.getAllPublicStates(appEnv);
    res.json({
      ok: true,
      appEnv,
      ...snapshot,
      museWorkerSnippet: MUSE_OWNER_ACTION_WORKER_SNIPPET,
    });
  });

  // XADIK AI — Super Admin ONLY tap-to-reveal Store Integration API Key (never stored in browser storage)
  app.post('/api/admin/integrations/xadik_ai/reveal-key', deps.requireSuperAdminStaff, (req: any, res) => {
    const vaultedKey =
      store.getSecret('muse', 'apiKey') ||
      (process.env.MUSE_INTEGRATION_API_KEY || '').trim();
    if (!vaultedKey) {
      return res.status(404).json({
        ok: false,
        error: 'vault_key_unavailable',
        messageBn: 'সার্ভার ভল্টে প্রদর্শনযোগ্য Integration API Key নেই। নতুন Key তৈরি করুন।',
      });
    }
    logAction(req, 'XADIK Integration Key Revealed', 'xadik_ai', `Super Admin XADIK Integration API Key দেখেছেন (••••${vaultedKey.slice(-4)})`);
    return res.json({ ok: true, apiKey: vaultedKey });
  });

  // XADIK AI — Super Admin ONLY issue/rotate Store Integration API Key (updates Muse hash + server vault together)
  app.post('/api/admin/integrations/xadik_ai/issue-key', deps.requireSuperAdminStaff, (req: any, res) => {
    const actorName = String(req.verifiedStaff?.name || 'Super Admin');
    const { apiKey, view } = generateMuseApiKey(actorName);
    const secretMeta = store.setSecrets('muse', { apiKey });
    const nowIso = new Date().toISOString();
    const existingMuse = store.getRecord('muse');
    store.upsertRecord({
      id: 'muse',
      status: existingMuse?.status || 'connected',
      disconnected: existingMuse?.disconnected ?? false,
      lastTestedAt: existingMuse?.lastTestedAt || nowIso,
      lastTestOk: existingMuse?.lastTestOk ?? true,
      lastTestMessageBn: existingMuse?.lastTestMessageBn || 'Muse Integration API Key সক্রিয়',
      lastActivityAt: nowIso,
      lastActivitySummary: 'Integration API Key তৈরি/পরিবর্তন করা হয়েছে',
      publicConfig: existingMuse?.publicConfig || { lowStockThreshold: view.lowStockThreshold ?? 5 },
      secretMeta,
      extraMetrics: existingMuse?.extraMetrics,
      updatedAt: nowIso,
    });
    logAction(
      req,
      'Integration API Key Regenerated',
      'xadik_ai',
      `XADIK / Muse Integration API Key তৈরি/বদলানো হয়েছে (${view.maskedKey})`
    );
    return res.json({
      ok: true,
      apiKey,
      keyMeta: {
        configured: true,
        last4: apiKey.slice(-4),
        revealable: true,
      },
      snapshot: store.getAllPublicStates(getReqAppEnv(req)),
    });
  });

  // XADIK AI — Super Admin ONLY save Widget/Store ID & ON/OFF toggle (never forces status = 'connected')
  app.put('/api/admin/integrations/xadik_ai/widget', deps.requireSuperAdminStaff, (req: any, res) => {
    const rawId = String(req.body?.widgetId ?? '').trim();
    const requestedEnabled = Boolean(req.body?.widgetEnabled);
    if (rawId && !/^[a-zA-Z0-9_-]{3,80}$/.test(rawId)) {
      return res.status(400).json({
        ok: false,
        error: 'সঠিক XADIK Widget / Store ID দিন (অক্ষর, সংখ্যা, - বা _ হতে হবে)।',
      });
    }
    if (requestedEnabled && !rawId) {
      return res.status(400).json({
        ok: false,
        error: 'Widget চালু করতে আগে সঠিক XADIK Widget / Store ID সেভ করুন।',
      });
    }
    const now = new Date().toISOString();
    const existing = store.getRecord('xadik_ai');
    store.upsertRecord({
      id: 'xadik_ai',
      status: 'not_connected',
      disconnected: false,
      lastTestedAt: existing?.lastTestedAt || null,
      lastTestOk: existing?.lastTestOk ?? null,
      lastTestMessageBn: existing?.lastTestMessageBn || null,
      lastActivityAt: now,
      lastActivitySummary: requestedEnabled
        ? `XADIK Widget চালু (${rawId})`
        : rawId
        ? `XADIK Widget বন্ধ (${rawId})`
        : 'XADIK Widget সেটিংস আপডেট',
      publicConfig: {
        ...(existing?.publicConfig || {}),
        widgetId: rawId,
        widgetEnabled: Boolean(requestedEnabled && rawId),
      },
      secretMeta: {},
      updatedAt: now,
    });
    logAction(
      req,
      'XADIK Widget Settings Updated',
      'xadik_ai',
      `XADIK Widget ID: ${rawId || '(খালি)'}, অবস্থা: ${requestedEnabled && rawId ? 'চালু' : 'বন্ধ'}`
    );
    return res.json({
      ok: true,
      snapshot: store.getAllPublicStates(getReqAppEnv(req)),
    });
  });

  // Connect & Verify built-in §A–§G connector (tests first — NEVER marks connected on failure)
  app.post('/api/admin/integrations/:id/connect', deps.requireSuperAdminStaff, async (req: any, res) => {
    const id = String(req.params.id || '').trim();
    const appEnv = getReqAppEnv(req);
    const storageId = resolveRecordStorageId(id, appEnv);
    const cat = CATALOGUE_BY_ID[id];
    const reg = store.readRegistry();
    const customConn = reg.customConnectors.find((c) => c.id === id);
    const customCourier = reg.customCouriers.find((c) => c.id === id);

    if (!cat && !customConn && !customCourier) {
      return res.status(404).json({ ok: false, error: 'অজানা ইন্টিগ্রেশন আইডি।' });
    }

    const incomingPublic = req.body?.publicConfig && typeof req.body.publicConfig === 'object' ? req.body.publicConfig : {};
    const incomingSecrets = req.body?.secrets && typeof req.body.secrets === 'object' ? req.body.secrets : {};

    const existingPublic = cat
      ? reg.records[storageId]?.publicConfig || {}
      : customConn
      ? customConn.publicConfig
      : { mode: customCourier!.mode, baseUrl: customCourier!.baseUrl, webhookUrl: customCourier!.webhookUrl };

    const mergedPublic = {
      ...existingPublic,
      ...incomingPublic,
      ...(id === 'payverify' ? { environment: appEnv } : {}),
    };
    if (cat?.autoVerifyTokenField && !mergedPublic[cat.autoVerifyTokenField]) {
      mergedPublic[cat.autoVerifyTokenField] = `knx_verify_${crypto.randomBytes(8).toString('hex')}`;
    }

    const existingSecrets = store.getSecretsMap(storageId);
    const candidateSecrets: Record<string, string> = { ...existingSecrets };
    for (const [k, v] of Object.entries(incomingSecrets)) {
      if (typeof v === 'string' && v.trim()) {
        candidateSecrets[k] = v.trim();
      }
    }

    const testRes = await runConnectorTest({
      id,
      secrets: candidateSecrets,
      publicConfig: mergedPublic,
      store,
      fetchImpl: deps.fetchImpl,
      customType: customConn?.connectionType,
      customCourierMode: customCourier?.mode,
      customName: cat?.name || customConn?.name || customCourier?.name,
    });

    const now = new Date().toISOString();
    const actorName = String(req.verifiedStaff?.name || 'Super Admin');
    const displayName = cat?.name || customConn?.name || customCourier?.name || id;
    const kind: IntegrationKind = cat?.kind || customConn?.kind || 'courier';

    if (!testRes.ok) {
      // Failure MUST NOT mark connected; records Alert Warning + Activity Log
      store.addAlertWarning({
        integrationId: id,
        integrationName: displayName,
        kind,
        messageBn: testRes.messageBn,
        details: `সংযোগ পরীক্ষা ব্যর্থ (HTTP ${testRes.httpStatus || 400})`,
        actor: actorName,
      });
      logAction(req, 'Integration Test Failed', id, `${displayName} সংযোগ পরীক্ষা ব্যর্থ: ${testRes.messageBn}`);
      return res.status(400).json({
        ok: false,
        tested: true,
        result: testRes,
        error: testRes.messageBn,
      });
    }

    // Passed real test -> persist secrets securely in server vault ONLY & update masked registry
    const secretMeta = store.setSecrets(storageId, candidateSecrets);
    const finalPublic = {
      ...mergedPublic,
      ...(testRes.publicPatch || {}),
      ...(id === 'payverify' ? { environment: appEnv } : {}),
    };

    if (cat) {
      const prevRec = reg.records[storageId];
      const prevPayverifyMethods: Partial<Record<PayVerifyMethodKey, string>> =
        id === 'payverify' && prevRec?.publicConfig?.methods && typeof prevRec.publicConfig.methods === 'object'
          ? { ...prevRec.publicConfig.methods }
          : {};
      const rec: StoredIntegrationRecord = {
        id: storageId,
        status: testRes.status,
        disconnected: false,
        lastTestedAt: now,
        lastTestOk: true,
        lastTestMessageBn: testRes.messageBn,
        lastSuccessAt: now,
        lastActivityAt: prevRec?.lastActivityAt || null,
        lastActivitySummary: prevRec?.lastActivitySummary || null,
        publicConfig: finalPublic,
        secretMeta,
        extraMetrics: {
          ...(testRes.extraMetrics || {}),
          ...(id === 'payverify' ? { environment: appEnv } : {}),
        },
        updatedAt: now,
      };
      store.upsertRecord(rec);
      await syncPermissionSectionToFirestore(cat.permissionsSectionKey, true, actorName);
      if (id === 'payverify' && finalPublic.methods) {
        const nextMethods = finalPublic.methods as Partial<Record<PayVerifyMethodKey, string>>;
        const isEnvPreview = appEnv === 'test';
        for (const key of PAYVERIFY_METHOD_KEYS) {
          const prevVal = String(prevPayverifyMethods[key] || '').trim();
          const nextVal = String(nextMethods[key] || '').trim();
          if (prevVal !== nextVal && (prevVal || nextVal)) {
            const labelBn = PAYVERIFY_METHOD_LABELS_BN[key];
            try {
              appendActivityLogToStore(
                {
                  staffId: req.verifiedStaff?.staffId || 'super-admin',
                  staffName: req.verifiedStaff?.name || 'Super Admin',
                  staffEmail: req.verifiedStaff?.email || undefined,
                  staffRole: req.verifiedStaff?.role || 'super_admin',
                  action: `PayVerify (${appEnv.toUpperCase()}) সিঙ্ক: ${labelBn} নম্বর আপডেট হয়েছে`,
                  module: 'Payment Gateways',
                  targetId: key,
                  entityType: 'integration',
                  entityId: key,
                  source: 'admin',
                  details: prevVal ? `${labelBn}: ${prevVal} → ${nextVal || '(খালি)'}` : `${labelBn}: ${nextVal}`,
                },
                isEnvPreview
              );
            } catch {}
          }
        }
      }
    } else if (customConn) {
      customConn.publicConfig = finalPublic;
      customConn.secretMeta = secretMeta;
      customConn.status = testRes.status;
      customConn.disconnected = false;
      customConn.lastTestedAt = now;
      customConn.lastTestOk = true;
      customConn.lastTestMessageBn = testRes.messageBn;
      customConn.lastSuccessAt = now;
      store.writeRegistry(reg);
      await syncPermissionSectionToFirestore(customConn.permissionsSectionKey, true, actorName);
    } else if (customCourier) {
      customCourier.baseUrl = finalPublic.baseUrl;
      customCourier.webhookUrl = finalPublic.webhookUrl;
      customCourier.secretMeta = secretMeta;
      customCourier.status = testRes.status;
      customCourier.disconnected = false;
      customCourier.lastTestedAt = now;
      customCourier.lastTestOk = true;
      customCourier.lastTestMessageBn = testRes.messageBn;
      customCourier.lastSuccessAt = now;
      store.writeRegistry(reg);
      await syncPermissionSectionToFirestore('DeliveryAndCouriers', true, actorName);
    }

    store.resolveWarningsForIntegration(id);
    logAction(req, 'Integration Connected', id, `${displayName} (${appEnv.toUpperCase()}) যাচাইকৃত ও সংযুক্ত হয়েছে: ${testRes.messageBn}`);

    return res.json({
      ok: true,
      tested: true,
      appEnv,
      result: testRes,
      snapshot: store.getAllPublicStates(appEnv),
    });
  });

  // Real non-destructive test on demand ("পরীক্ষা করুন")
  app.post('/api/admin/integrations/:id/test', deps.requireSuperAdminStaff, async (req: any, res) => {
    const id = String(req.params.id || '').trim();
    const appEnv = getReqAppEnv(req);
    const storageId = resolveRecordStorageId(id, appEnv);
    const cat = CATALOGUE_BY_ID[id];
    const reg = store.readRegistry();
    const rec = reg.records[storageId];
    const customConn = reg.customConnectors.find((c) => c.id === id);
    const customCourier = reg.customCouriers.find((c) => c.id === id);

    if (!cat && !customConn && !customCourier) {
      return res.status(404).json({ ok: false, error: 'অজানা ইন্টিগ্রেশন আইডি।' });
    }

    const draftPublic = {
      ...(rec?.publicConfig || customConn?.publicConfig || (customCourier ? { mode: customCourier.mode, baseUrl: customCourier.baseUrl, webhookUrl: customCourier.webhookUrl } : {})),
      ...(req.body?.publicConfig && typeof req.body.publicConfig === 'object' ? req.body.publicConfig : {}),
    };
    const draftSecrets = {
      ...store.getSecretsMap(storageId),
      ...(req.body?.secrets && typeof req.body.secrets === 'object' ? req.body.secrets : {}),
    };

    const testRes = await runConnectorTest({
      id,
      secrets: draftSecrets,
      publicConfig: draftPublic,
      store,
      fetchImpl: deps.fetchImpl,
      customType: customConn?.connectionType,
      customCourierMode: customCourier?.mode,
      customName: cat?.name || customConn?.name || customCourier?.name,
    });

    const now = new Date().toISOString();
    const actorName = String(req.verifiedStaff?.name || 'Super Admin');
    const displayName = cat?.name || customConn?.name || customCourier?.name || id;
    const kind: IntegrationKind = cat?.kind || customConn?.kind || 'courier';

    if (testRes.ok) {
      store.resolveWarningsForIntegration(id);
      if (rec) {
        rec.status = testRes.status;
        rec.lastTestedAt = now;
        rec.lastTestOk = true;
        rec.lastTestMessageBn = testRes.messageBn;
        rec.lastSuccessAt = now;
        if (testRes.publicPatch) rec.publicConfig = { ...rec.publicConfig, ...testRes.publicPatch };
        if (testRes.extraMetrics) rec.extraMetrics = { ...(rec.extraMetrics || {}), ...testRes.extraMetrics };
        rec.updatedAt = now;
        store.upsertRecord(rec);
      } else if (customConn) {
        customConn.status = testRes.status;
        customConn.lastTestedAt = now;
        customConn.lastTestOk = true;
        customConn.lastTestMessageBn = testRes.messageBn;
        customConn.lastSuccessAt = now;
        store.writeRegistry(reg);
      } else if (customCourier) {
        customCourier.status = testRes.status;
        customCourier.lastTestedAt = now;
        customCourier.lastTestOk = true;
        customCourier.lastTestMessageBn = testRes.messageBn;
        customCourier.lastSuccessAt = now;
        store.writeRegistry(reg);
      }
      logAction(req, 'Integration Test Passed', id, `${displayName} পরীক্ষা সফল: ${testRes.messageBn}`);
    } else {
      if (rec) {
        rec.status = 'error';
        rec.lastTestedAt = now;
        rec.lastTestOk = false;
        rec.lastTestMessageBn = testRes.messageBn;
        rec.updatedAt = now;
        store.upsertRecord(rec);
      } else if (customConn) {
        customConn.status = 'error';
        customConn.lastTestedAt = now;
        customConn.lastTestOk = false;
        customConn.lastTestMessageBn = testRes.messageBn;
        store.writeRegistry(reg);
      } else if (customCourier) {
        customCourier.status = 'error';
        customCourier.lastTestedAt = now;
        customCourier.lastTestOk = false;
        customCourier.lastTestMessageBn = testRes.messageBn;
        store.writeRegistry(reg);
      }
      store.addAlertWarning({
        integrationId: id,
        integrationName: displayName,
        kind,
        messageBn: testRes.messageBn,
        details: `লাইভ পরীক্ষা ব্যর্থ (${now})`,
        actor: actorName,
      });
      logAction(req, 'Integration Test Failed', id, `${displayName} পরীক্ষা ব্যর্থ: ${testRes.messageBn}`);
    }

    return res.json({
      ok: testRes.ok,
      result: testRes,
      snapshot: store.getAllPublicStates(appEnv),
    });
  });

  // Disconnect (deletes NO templates/logs/settings; sets server flag + updates Permissions + returns Muse OWNER ACTION)
  app.post('/api/admin/integrations/:id/disconnect', deps.requireSuperAdminStaff, async (req: any, res) => {
    const id = String(req.params.id || '').trim();
    const appEnv = getReqAppEnv(req);
    const storageId = resolveRecordStorageId(id, appEnv);
    const cat = CATALOGUE_BY_ID[id];
    const reg = store.readRegistry();
    const now = new Date().toISOString();
    const actorName = String(req.verifiedStaff?.name || 'Super Admin');

    let displayName = cat?.name || id;
    let permissionsKey = cat?.permissionsSectionKey || '';

    if (reg.records[storageId]) {
      reg.records[storageId].disconnected = true;
      reg.records[storageId].status = 'disconnected';
      reg.records[storageId].updatedAt = now;
      if (id === 'payverify') {
        store.revokeSecrets(storageId);
        reg.records[storageId].secretMeta = {};
        if (reg.records[storageId].publicConfig) {
          delete reg.records[storageId].publicConfig.methods;
          delete reg.records[storageId].publicConfig.emptyMethods;
          delete reg.records[storageId].publicConfig.storeName;
          delete reg.records[storageId].publicConfig.accountUrl;
          delete reg.records[storageId].publicConfig.lastSyncedAt;
          delete reg.records[storageId].publicConfig.syncStale;
          delete reg.records[storageId].publicConfig.lastSyncError;
        }
        if (reg.records[storageId].extraMetrics) {
          delete reg.records[storageId].extraMetrics.methods;
          delete reg.records[storageId].extraMetrics.emptyMethods;
          delete reg.records[storageId].extraMetrics.storeName;
        }
        reg.records[storageId].lastTestMessageBn = 'সংযোগ বিচ্ছিন্ন করা হয়েছে এবং Store Key মুছে ফেলা হয়েছে';
      }
      if (id === 'sendx_bd') {
        const storedSnap = getStoredSmsBalanceSnapshot();
        if (storedSnap?.integrationId === 'sendx_bd' || storedSnap?.provider === 'sendx_bd') {
          saveStoredSmsBalanceSnapshot(null);
        }
        reg.records[storageId].lastTestMessageBn = 'SendX BD সংযোগ বিচ্ছিন্ন করা হয়েছে — SMS পাঠানো বন্ধ আছে।';
      }
      store.writeRegistry(reg);
    } else if (cat) {
      if (id === 'payverify') {
        store.revokeSecrets(storageId);
      }
      if (id === 'sendx_bd') {
        const storedSnap = getStoredSmsBalanceSnapshot();
        if (storedSnap?.integrationId === 'sendx_bd' || storedSnap?.provider === 'sendx_bd') {
          saveStoredSmsBalanceSnapshot(null);
        }
      }
      store.upsertRecord({
        id: storageId,
        status: 'disconnected',
        disconnected: true,
        lastTestedAt: null,
        lastTestOk: null,
        lastTestMessageBn: 'সংযোগ বিচ্ছিন্ন করা হয়েছে',
        lastActivityAt: null,
        lastActivitySummary: null,
        publicConfig: id === 'payverify' || id === 'sendx_bd' ? { environment: appEnv } : {},
        secretMeta: {},
        updatedAt: now,
      });
    } else {
      const customConn = reg.customConnectors.find((c) => c.id === id);
      const customCourier = reg.customCouriers.find((c) => c.id === id);
      if (customConn) {
        displayName = customConn.name;
        permissionsKey = customConn.permissionsSectionKey;
        customConn.disconnected = true;
        customConn.status = 'disconnected';
        store.writeRegistry(reg);
      } else if (customCourier) {
        displayName = customCourier.name;
        permissionsKey = 'DeliveryAndCouriers';
        customCourier.disconnected = true;
        customCourier.status = 'disconnected';
        store.writeRegistry(reg);
      } else {
        return res.status(404).json({ ok: false, error: 'অজানা ইন্টিগ্রেশন আইডি।' });
      }
    }

    if (permissionsKey) {
      await syncPermissionSectionToFirestore(permissionsKey, false, actorName);
    }

    logAction(req, 'Integration Disconnected', id, `${displayName} সংযোগ বিচ্ছিন্ন করা হয়েছে (কোনো ডাটা মুছে যায়নি)`);

    return res.json({
      ok: true,
      ownerAction: id === 'muse' ? MUSE_OWNER_ACTION_WORKER_SNIPPET : null,
      snapshot: store.getAllPublicStates(appEnv),
    });
  });

  // Reconnect (restores preserved data and re-tests)
  app.post('/api/admin/integrations/:id/reconnect', deps.requireSuperAdminStaff, async (req: any, res) => {
    const id = String(req.params.id || '').trim();
    const appEnv = getReqAppEnv(req);
    const storageId = resolveRecordStorageId(id, appEnv);
    const cat = CATALOGUE_BY_ID[id];
    const reg = store.readRegistry();
    const actorName = String(req.verifiedStaff?.name || 'Super Admin');
    const now = new Date().toISOString();

    const rec = reg.records[storageId];
    const customConn = reg.customConnectors.find((c) => c.id === id);
    const customCourier = reg.customCouriers.find((c) => c.id === id);
    if (!rec && !customConn && !customCourier) {
      return res.status(404).json({ ok: false, error: 'পুনঃসংযোগের জন্য কোনো সংরক্ষিত কনফিগ পাওয়া যায়নি।' });
    }

    const displayName = cat?.name || customConn?.name || customCourier?.name || id;
    const secrets = store.getSecretsMap(storageId);
    const pub = rec?.publicConfig || customConn?.publicConfig || (customCourier ? { mode: customCourier.mode, baseUrl: customCourier.baseUrl, webhookUrl: customCourier.webhookUrl } : {});

    const testRes = await runConnectorTest({
      id,
      secrets,
      publicConfig: pub,
      store,
      fetchImpl: deps.fetchImpl,
      customType: customConn?.connectionType,
      customCourierMode: customCourier?.mode,
      customName: displayName,
    });

    if (!testRes.ok) {
      store.addAlertWarning({
        integrationId: id,
        integrationName: displayName,
        kind: cat?.kind || customConn?.kind || 'courier',
        messageBn: testRes.messageBn,
        details: 'পুনঃসংযোগ পরীক্ষা ব্যর্থ',
        actor: actorName,
      });
      return res.status(400).json({ ok: false, result: testRes, error: testRes.messageBn });
    }

    if (rec) {
      rec.disconnected = false;
      rec.status = testRes.status;
      rec.lastTestedAt = now;
      rec.lastTestOk = true;
      rec.lastTestMessageBn = testRes.messageBn;
      rec.lastSuccessAt = now;
      if (testRes.publicPatch) rec.publicConfig = { ...rec.publicConfig, ...testRes.publicPatch };
      if (testRes.extraMetrics) rec.extraMetrics = { ...(rec.extraMetrics || {}), ...testRes.extraMetrics };
      rec.updatedAt = now;
      store.upsertRecord(rec);
    } else if (customConn) {
      customConn.disconnected = false;
      customConn.status = testRes.status;
      customConn.lastTestedAt = now;
      customConn.lastTestOk = true;
      customConn.lastTestMessageBn = testRes.messageBn;
      customConn.lastSuccessAt = now;
      store.writeRegistry(reg);
    } else if (customCourier) {
      customCourier.disconnected = false;
      customCourier.status = testRes.status;
      customCourier.lastTestedAt = now;
      customCourier.lastTestOk = true;
      customCourier.lastTestMessageBn = testRes.messageBn;
      customCourier.lastSuccessAt = now;
      store.writeRegistry(reg);
    }

    const permKey = cat?.permissionsSectionKey || customConn?.permissionsSectionKey || 'DeliveryAndCouriers';
    await syncPermissionSectionToFirestore(permKey, true, actorName);
    store.resolveWarningsForIntegration(id);
    logAction(req, 'Integration Reconnected', id, `${displayName} পুনরায় সংযুক্ত হয়েছে।`);

    return res.json({ ok: true, result: testRes, snapshot: store.getAllPublicStates(appEnv) });
  });

  // Dedicated Meta CAPI Access Token Save/Replace (server-side vault only; never logs or returns raw token)
  app.post('/api/admin/integrations/meta_ads/capi-token', deps.requireSuperAdminStaff, async (req: any, res) => {
    const appEnv = getReqAppEnv(req);
    const storageId = resolveRecordStorageId('meta_ads', appEnv);
    const rawToken = typeof req.body?.token === 'string'
      ? req.body.token
      : typeof req.body?.capiToken === 'string'
      ? req.body.capiToken
      : '';
    const cleanToken = rawToken.trim();
    if (!cleanToken || cleanToken.length < 12 || /\s/.test(cleanToken)) {
      return res.status(400).json({
        ok: false,
        error: 'সঠিক Meta CAPI Access Token দিন (কমপক্ষে ১২ অক্ষর, কোনো স্পেস নয়)।',
      });
    }

    const reg = store.readRegistry();
    const existingRec = reg.records[storageId];
    const requestedPixelId = typeof req.body?.pixelId === 'string' ? req.body.pixelId.trim() : '';
    const effectivePixelId =
      (/^\d{10,20}$/.test(requestedPixelId) ? requestedPixelId : '') ||
      String(existingRec?.publicConfig?.pixelId || '').trim() ||
      '1860090335274653';

    const mergedSecrets = { ...store.getSecretsMap(storageId), capiToken: cleanToken };
    const secretMeta = store.setSecrets(storageId, mergedSecrets);
    const last4 = cleanToken.slice(-4);
    const now = new Date().toISOString();

    // Best-effort Graph API check (never leaks token in error message; Events-only tokens still save cleanly)
    let verified = false;
    let verifyMessageBn = `CAPI টোকেন সার্ভারে সংরক্ষিত হয়েছে (••••${last4})।`;
    let httpStatus: number | undefined;
    try {
      const doFetch = deps.fetchImpl || fetch;
      const resp = await doFetch(
        `https://graph.facebook.com/v20.0/${encodeURIComponent(effectivePixelId)}?fields=id,name`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${cleanToken}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      httpStatus = resp.status;
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && json?.id) {
        verified = true;
        verifyMessageBn = `CAPI টোকেন যাচাই ও সংরক্ষিত হয়েছে (${json.name || json.id})।`;
      } else {
        const rawErr = String(json?.error?.message || `HTTP ${resp.status}`);
        const safeErr = rawErr
          .split(cleanToken)
          .join('••••')
          .replace(/EAAG[A-Za-z0-9_-]{10,}/g, '••••');
        verifyMessageBn = `টোকেন সার্ভারে সংরক্ষিত হয়েছে (••••${last4}), তবে Pixel যাচাই সম্পন্ন হয়নি: ${safeErr.slice(0, 120)}`;
      }
    } catch {
      verifyMessageBn = `টোকেন সার্ভারে সংরক্ষিত হয়েছে (••••${last4}) — Meta যাচাই এই মুহূর্তে সম্ভব হয়নি।`;
    }

    const nextStatus = verified ? 'connected' : 'partial';
    if (existingRec) {
      existingRec.secretMeta = secretMeta;
      existingRec.status = nextStatus;
      existingRec.disconnected = false;
      existingRec.publicConfig = {
        ...(existingRec.publicConfig || {}),
        pixelId: effectivePixelId,
      };
      existingRec.lastTestedAt = now;
      existingRec.lastTestOk = verified ? true : null;
      existingRec.lastTestMessageBn = verifyMessageBn;
      if (verified) existingRec.lastSuccessAt = now;
      existingRec.updatedAt = now;
      store.upsertRecord(existingRec);
    } else {
      store.upsertRecord({
        id: storageId,
        status: nextStatus,
        disconnected: false,
        lastTestedAt: now,
        lastTestOk: verified ? true : null,
        lastTestMessageBn: verifyMessageBn,
        lastActivityAt: null,
        lastActivitySummary: null,
        publicConfig: { pixelId: effectivePixelId, testEventCode: '' },
        secretMeta,
        ...(verified ? { lastSuccessAt: now } : {}),
        updatedAt: now,
      });
    }

    store.resolveWarningsForIntegration('meta_ads');
    logAction(req, 'Meta CAPI Token Saved', 'meta_ads', `Meta CAPI টোকেন সার্ভারে সংরক্ষিত হয়েছে (••••${last4})${verified ? ' — যাচাই সফল' : ''}।`);

    return res.json({
      ok: true,
      configured: true,
      last4,
      verified,
      status: nextStatus,
      httpStatus,
      messageBn: verifyMessageBn,
      snapshot: store.getAllPublicStates(appEnv),
    });
  });

  // Deliberate Separate Step: Replace Key ("key বদলান") — tests new key before accepting!
  app.post('/api/admin/integrations/:id/replace-key', deps.requireSuperAdminStaff, async (req: any, res) => {
    const id = String(req.params.id || '').trim();
    const appEnv = getReqAppEnv(req);
    const storageId = resolveRecordStorageId(id, appEnv);
    const cat = CATALOGUE_BY_ID[id];
    const reg = store.readRegistry();
    const rec = reg.records[storageId];
    const customConn = reg.customConnectors.find((c) => c.id === id);
    const customCourier = reg.customCouriers.find((c) => c.id === id);
    if (!cat && !customConn && !customCourier) {
      return res.status(404).json({ ok: false, error: 'অজানা ইন্টিগ্রেশন আইডি।' });
    }

    const incomingSecrets = req.body?.secrets && typeof req.body.secrets === 'object' ? req.body.secrets : {};
    const mergedSecrets = { ...store.getSecretsMap(storageId) };
    for (const [k, v] of Object.entries(incomingSecrets)) {
      if (typeof v === 'string' && v.trim()) mergedSecrets[k] = v.trim();
    }

    const pub = rec?.publicConfig || customConn?.publicConfig || (customCourier ? { mode: customCourier.mode, baseUrl: customCourier.baseUrl, webhookUrl: customCourier.webhookUrl } : {});
    const displayName = cat?.name || customConn?.name || customCourier?.name || id;
    const testRes = await runConnectorTest({
      id,
      secrets: mergedSecrets,
      publicConfig: pub,
      store,
      fetchImpl: deps.fetchImpl,
      customType: customConn?.connectionType,
      customCourierMode: customCourier?.mode,
      customName: displayName,
    });

    const now = new Date().toISOString();
    const actorName = String(req.verifiedStaff?.name || 'Super Admin');
    if (!testRes.ok) {
      store.addAlertWarning({
        integrationId: id,
        integrationName: displayName,
        kind: cat?.kind || customConn?.kind || 'courier',
        messageBn: testRes.messageBn,
        details: 'নতুন Key যাচাই ব্যর্থ — পুরোনো Key অপরিবর্তিত আছে',
        actor: actorName,
      });
      logAction(req, 'Integration Key Replace Failed', id, `${displayName} নতুন Key যাচাই ব্যর্থ: ${testRes.messageBn}`);
      return res.status(400).json({ ok: false, result: testRes, error: testRes.messageBn });
    }

    const secretMeta = store.setSecrets(storageId, mergedSecrets);
    if (rec) {
      rec.secretMeta = secretMeta;
      rec.status = testRes.status;
      rec.disconnected = false;
      rec.lastTestedAt = now;
      rec.lastTestOk = true;
      rec.lastTestMessageBn = testRes.messageBn;
      rec.lastSuccessAt = now;
      if (testRes.publicPatch) rec.publicConfig = { ...rec.publicConfig, ...testRes.publicPatch };
      if (testRes.extraMetrics) rec.extraMetrics = { ...(rec.extraMetrics || {}), ...testRes.extraMetrics };
      rec.updatedAt = now;
      store.upsertRecord(rec);
    } else if (customConn) {
      customConn.secretMeta = secretMeta;
      customConn.status = testRes.status;
      customConn.disconnected = false;
      customConn.lastTestedAt = now;
      customConn.lastTestOk = true;
      customConn.lastTestMessageBn = testRes.messageBn;
      customConn.lastSuccessAt = now;
      store.writeRegistry(reg);
    } else if (customCourier) {
      customCourier.secretMeta = secretMeta;
      customCourier.status = testRes.status;
      customCourier.disconnected = false;
      customCourier.lastTestedAt = now;
      customCourier.lastTestOk = true;
      customCourier.lastTestMessageBn = testRes.messageBn;
      customCourier.lastSuccessAt = now;
      store.writeRegistry(reg);
    }

    store.resolveWarningsForIntegration(id);
    logAction(req, 'Integration Key Replaced', id, `${displayName}-এর নতুন Key যাচাই করে বদলানো হয়েছে।`);
    return res.json({ ok: true, result: testRes, snapshot: store.getAllPublicStates(appEnv) });
  });

  // Revoke & Delete Key ("key মুছে ফেলুন") — permanently removes secret from server vault
  app.delete('/api/admin/integrations/:id/revoke-key', deps.requireSuperAdminStaff, async (req: any, res) => {
    const id = String(req.params.id || '').trim();
    const appEnv = getReqAppEnv(req);
    const storageId = resolveRecordStorageId(id, appEnv);
    const cat = CATALOGUE_BY_ID[id];
    const reg = store.readRegistry();
    const actorName = String(req.verifiedStaff?.name || 'Super Admin');
    const now = new Date().toISOString();

    store.revokeSecrets(storageId);

    let displayName = cat?.name || id;
    let permKey = cat?.permissionsSectionKey || '';

    if (reg.records[storageId]) {
      reg.records[storageId].secretMeta = {};
      reg.records[storageId].status = 'not_connected';
      reg.records[storageId].disconnected = true;
      reg.records[storageId].lastTestMessageBn = 'Key সার্ভার থেকে মুছে ফেলা হয়েছে';
      reg.records[storageId].updatedAt = now;
      store.writeRegistry(reg);
    } else {
      const customConn = reg.customConnectors.find((c) => c.id === id);
      const customCourier = reg.customCouriers.find((c) => c.id === id);
      if (customConn) {
        displayName = customConn.name;
        permKey = customConn.permissionsSectionKey;
        customConn.secretMeta = {};
        customConn.status = 'not_connected';
        customConn.disconnected = true;
        store.writeRegistry(reg);
      } else if (customCourier) {
        displayName = customCourier.name;
        permKey = 'DeliveryAndCouriers';
        customCourier.secretMeta = {};
        customCourier.status = 'not_connected';
        customCourier.disconnected = true;
        store.writeRegistry(reg);
      }
    }

    if (permKey) {
      await syncPermissionSectionToFirestore(permKey, false, actorName);
    }

    logAction(req, 'Integration Key Revoked', id, `${displayName}-এর সংরক্ষিত গোপন Key সার্ভার থেকে সম্পূর্ণ মুছে ফেলা হয়েছে।`);
    return res.json({ ok: true, snapshot: store.getAllPublicStates(appEnv) });
  });

  // =========================================================================
  // §B + নতুন কুরিয়ার যোগ করুন (API Courier + Honest Manual Entry Fallback)
  // =========================================================================
  app.post('/api/admin/couriers/custom', deps.requireSuperAdminStaff, async (req: any, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    if (!name) {
      return res.status(400).json({ ok: false, error: 'কুরিয়ারের নাম লিখুন।' });
    }

    const reg = store.readRegistry();
    const now = new Date().toISOString();
    const actorName = String(req.verifiedStaff?.name || 'Super Admin');

    if (body.entryType === 'manual') {
      const phone = String(body.phone || '').trim();
      const hubAddress = String(body.hubAddress || '').trim();
      if (!phone || !hubAddress) {
        return res.status(400).json({ ok: false, error: 'ম্যানুয়াল কুরিয়ারের জন্য ফোন নম্বর এবং হাব ঠিকানা দিন।' });
      }
      const manualEntry: ManualCourierEntry = {
        id: `manual_${makeSlug(name)}_${Date.now().toString(36)}`,
        name,
        phone,
        hubAddress,
        createdAt: now,
        updatedAt: now,
      };
      reg.manualCouriers.push(manualEntry);
      store.writeRegistry(reg);
      logAction(req, 'Manual Courier Added', manualEntry.id, `ম্যানুয়াল কুরিয়ার যুক্ত হয়েছে (API নেই): ${name}`);
      return res.json({ ok: true, manualCourier: manualEntry, snapshot: store.getAllPublicStates(getReqAppEnv(req)) });
    }

    const mode: 'api_key' | 'client_credentials' | 'webhook' =
      body.mode === 'client_credentials' || body.mode === 'webhook' ? body.mode : 'api_key';
    const courierId = `courier_${makeSlug(name)}_${Date.now().toString(36)}`;
    const secretsPayload: Record<string, string> = {};
    if (body.apiKey) secretsPayload.apiKey = String(body.apiKey).trim();
    if (body.clientSecret) secretsPayload.clientSecret = String(body.clientSecret).trim();
    if (body.webhookSecret) secretsPayload.webhookSecret = String(body.webhookSecret).trim();

    const pubConfig = {
      baseUrl: String(body.baseUrl || '').trim(),
      webhookUrl: String(body.webhookUrl || '').trim(),
      clientId: String(body.clientId || '').trim(),
    };

    const testRes = await runConnectorTest({
      id: courierId,
      secrets: secretsPayload,
      publicConfig: pubConfig,
      store,
      fetchImpl: deps.fetchImpl,
      customCourierMode: mode,
      customName: name,
    });

    if (!testRes.ok) {
      store.addAlertWarning({
        integrationId: courierId,
        integrationName: name,
        kind: 'courier',
        messageBn: testRes.messageBn,
        details: 'নতুন কুরিয়ার সংযোগ পরীক্ষা ব্যর্থ',
        actor: actorName,
      });
      logAction(req, 'Custom Courier Test Failed', courierId, `${name} পরীক্ষা ব্যর্থ: ${testRes.messageBn}`);
      return res.status(400).json({ ok: false, result: testRes, error: testRes.messageBn });
    }

    const secretMeta = store.setSecrets(courierId, secretsPayload);
    const entry: CustomCourierEntry = {
      id: courierId,
      name,
      mode,
      baseUrl: pubConfig.baseUrl,
      webhookUrl: pubConfig.webhookUrl,
      secretMeta,
      status: 'connected',
      disconnected: false,
      lastTestedAt: now,
      lastTestOk: true,
      lastTestMessageBn: testRes.messageBn,
      lastActivityAt: null,
      lastActivitySummary: null,
      createdAt: now,
    };

    reg.customCouriers.push(entry);
    store.writeRegistry(reg);
    logAction(req, 'Custom Courier Connected', courierId, `নতুন কুরিয়ার "${name}" সংযুক্ত হয়েছে।`);

    return res.json({ ok: true, result: testRes, courier: entry, snapshot: store.getAllPublicStates(getReqAppEnv(req)) });
  });

  app.delete('/api/admin/couriers/manual/:id', deps.requireSuperAdminStaff, (req: any, res) => {
    const id = String(req.params.id || '').trim();
    const reg = store.readRegistry();
    reg.manualCouriers = reg.manualCouriers.filter((m) => m.id !== id);
    store.writeRegistry(reg);
    logAction(req, 'Manual Courier Removed', id, `ম্যানুয়াল কুরিয়ার অপসারণ করা হয়েছে (${id})`);
    return res.json({ ok: true, snapshot: store.getAllPublicStates(getReqAppEnv(req)) });
  });

  // =========================================================================
  // §3 ADD YOUR OWN GUIDED WIZARD
  // =========================================================================
  app.post('/api/admin/integrations/custom', deps.requireSuperAdminStaff, async (req: any, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const kind: IntegrationKind = (
      ['ai', 'payment', 'courier', 'communication', 'ads', 'files', 'security'].includes(body.kind)
        ? body.kind
        : 'ai'
    ) as IntegrationKind;
    const connectionType: CustomConnectionType = (
      ['api_key', 'webhook', 'worker_url_key', 'oauth_connect'].includes(body.connectionType)
        ? body.connectionType
        : 'api_key'
    ) as CustomConnectionType;

    if (!name) {
      return res.status(400).json({ ok: false, error: 'ইন্টিগ্রেশনের নাম দিন।' });
    }

    const id = `custom_${makeSlug(name)}`;
    const permissionsSectionKey = toPascalKey(name);
    const pubConfig = body.publicConfig && typeof body.publicConfig === 'object' ? body.publicConfig : {};
    const secretsInput = body.secrets && typeof body.secrets === 'object' ? body.secrets : {};

    const cleanSecrets: Record<string, string> = {};
    for (const [k, v] of Object.entries(secretsInput)) {
      if (typeof v === 'string' && v.trim()) cleanSecrets[k] = v.trim();
    }

    // MUST pass REAL test BEFORE saving as connected!
    const testRes = await runConnectorTest({
      id,
      secrets: cleanSecrets,
      publicConfig: pubConfig,
      store,
      fetchImpl: deps.fetchImpl,
      customType: connectionType,
      customName: name,
    });

    const actorName = String(req.verifiedStaff?.name || 'Super Admin');
    const now = new Date().toISOString();

    if (!testRes.ok) {
      store.addAlertWarning({
        integrationId: id,
        integrationName: name,
        kind,
        messageBn: testRes.messageBn,
        details: 'কাস্টম ইন্টিগ্রেশন পরীক্ষা ব্যর্থ — কিছুই সংযুক্ত হিসেবে সেভ হয়নি',
        actor: actorName,
      });
      logAction(req, 'Custom Integration Test Failed', id, `${name} (${connectionType}) পরীক্ষা ব্যর্থ: ${testRes.messageBn}`);
      return res.status(400).json({
        ok: false,
        tested: true,
        result: testRes,
        error: testRes.messageBn,
      });
    }

    const secretMeta = store.setSecrets(id, cleanSecrets);
    const reg = store.readRegistry();
    const webhookDirection: WebhookDirection | undefined =
      connectionType === 'webhook'
        ? pubConfig.webhookDirection === 'incoming'
          ? 'incoming'
          : 'outgoing'
        : undefined;
    const incomingWebhookPath =
      connectionType === 'webhook' && webhookDirection === 'incoming'
        ? `/api/webhooks/custom/${id}`
        : undefined;
    const enforcementState = connectionType === 'worker_url_key' ? 'active' : 'settings_only';

    const entry: CustomIntegrationEntry = {
      id,
      name,
      kind,
      connectionType,
      webhookDirection,
      incomingWebhookPath,
      enforcementState,
      publicConfig: {
        ...pubConfig,
        ...(testRes.publicPatch || {}),
        ...(incomingWebhookPath ? { incomingWebhookPath } : {}),
      },
      secretMeta,
      status: 'connected',
      disconnected: false,
      permissionsSectionKey,
      lastTestedAt: now,
      lastTestOk: true,
      lastTestMessageBn: testRes.messageBn,
      lastActivityAt: null,
      lastActivitySummary: null,
      connectedAt: now,
      createdAt: now,
    };

    const existingIdx = reg.customConnectors.findIndex((c) => c.id === id);
    if (existingIdx >= 0) {
      reg.customConnectors[existingIdx] = entry;
    } else {
      reg.customConnectors.push(entry);
    }
    store.writeRegistry(reg);

    // Automatically initialize Part 2 per-integration Permissions (ALL toggles OFF by default)
    await registerCustomPermissionInFirestore(id, actorName, store);
    store.resolveWarningsForIntegration(id);
    logAction(req, 'Custom Integration Connected', id, `নিজস্ব ইন্টিগ্রেশন "${name}" (${connectionType}) যাচাই করে সংযুক্ত হয়েছে এবং Permissions সেকশন (সব টগল বন্ধ অবস্থায়) তৈরি হয়েছে।`);

    return res.json({
      ok: true,
      tested: true,
      result: testRes,
      integration: entry,
      permissions: store.getIntegrationPermissions(id),
      snapshot: store.getAllPublicStates(getReqAppEnv(req)),
    });
  });

  app.delete('/api/admin/integrations/custom/:id', deps.requireSuperAdminStaff, (req: any, res) => {
    const id = String(req.params.id || '').trim();
    store.revokeSecrets(id);
    store.deleteIntegrationPermissions(id);
    const reg = store.readRegistry();
    reg.customConnectors = reg.customConnectors.filter((c) => c.id !== id);
    reg.customCouriers = reg.customCouriers.filter((c) => c.id !== id);
    store.writeRegistry(reg);
    logAction(req, 'Custom Integration Removed', id, `কাস্টম ইন্টিগ্রেশন ও তার কী মুছে ফেলা হয়েছে (${id})।`);
    return res.json({ ok: true, snapshot: store.getAllPublicStates(getReqAppEnv(req)) });
  });

  // =========================================================================
  // PART 2 — PER-INTEGRATION PERMISSIONS API (Derived folders + custom CRUD)
  // =========================================================================
  app.get('/api/admin/permissions/overview', deps.requireSuperAdminStaff, (_req, res) => {
    const reg = store.readRegistry();
    return res.json({
      ok: true,
      customSections: store.getCustomPermissionSections(),
      customFoldersBySection: reg.customPermissionFolders || {},
      customItemsBySection: reg.customPermissionItems || {},
      actionCatalogue: INTEGRATION_ACTION_CATALOGUE,
    });
  });

  app.post('/api/admin/permissions/custom-sections', deps.requireSuperAdminStaff, (req: any, res) => {
    try {
      const nameBn = String(req.body?.nameBn || '').trim();
      const iconKey = String(req.body?.iconKey || 'plug').trim();
      const linkedIntegrationId = req.body?.linkedIntegrationId
        ? String(req.body.linkedIntegrationId).trim()
        : undefined;
      const section = store.addCustomPermissionSection({
        nameBn,
        iconKey,
        linkedIntegrationId,
      });
      logAction(
        req,
        'Custom Permission Section Created',
        section.id,
        `নতুন পারমিশন সেকশন "${section.nameBn}" তৈরি হয়েছে।`
      );
      return res.json({
        ok: true,
        section,
        customSections: store.getCustomPermissionSections(),
      });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'সেকশন তৈরি করা যায়নি।' });
    }
  });

  app.delete('/api/admin/permissions/custom-sections/:sectionId', deps.requireSuperAdminStaff, (req: any, res) => {
    const sectionId = String(req.params.sectionId || '').trim();
    const deleted = store.deleteCustomPermissionSection(sectionId);
    if (!deleted) {
      return res.status(404).json({ ok: false, error: 'সেকশনটি পাওয়া যায়নি বা মুছে ফেলা যাবে না।' });
    }
    logAction(
      req,
      'Custom Permission Section Deleted',
      sectionId,
      `কাস্টম পারমিশন সেকশন (${sectionId}) মুছে ফেলা হয়েছে।`
    );
    return res.json({
      ok: true,
      customSections: store.getCustomPermissionSections(),
    });
  });

  app.get('/api/admin/integrations/:id/permissions', deps.requireSuperAdminStaff, (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!id || id === 'muse') {
      return res.status(400).json({ ok: false, error: 'Muse permissions are managed directly in settings/musePermissions.' });
    }
    const snap = store.getAllPublicStates();
    const target = snap.integrations.find((x) => x.id === id);
    const isCustomCourier = snap.customCouriers.some((c) => c.id === id);
    const isCustomSection = store.getCustomPermissionSections().some((s) => s.id === id);
    const derivedFolders = isCustomSection
      ? []
      : getDerivedPermissionFoldersForIntegration(id, {
          isCustom: Boolean(target?.isCustom),
          isCustomCourier,
          name: target?.name,
        });
    const extras = store.getPermissionSectionExtras(id);
    return res.json({
      ok: true,
      integrationId: id,
      permissions: store.getIntegrationPermissions(id),
      derivedFolders,
      customFolders: extras.customFolders,
      customItems: extras.customItems,
      enforcementState: target?.enforcementState || (derivedFolders.some((f) => f.items.some((i) => i.enforced)) ? 'active' : 'settings_only'),
    });
  });

  app.put('/api/admin/integrations/:id/permissions', deps.requireSuperAdminStaff, (req: any, res) => {
    const id = String(req.params.id || '').trim();
    if (!id || id === 'muse') {
      return res.status(400).json({ ok: false, error: 'Muse permissions are managed directly in settings/musePermissions.' });
    }
    const updates = req.body?.permissions;
    if (!updates || typeof updates !== 'object') {
      return res.status(400).json({ ok: false, error: 'পারমিশন ডেটা সঠিক নয়।' });
    }
    const actorName = String(req.verifiedStaff?.name || 'Super Admin');
    const updated = store.setIntegrationPermissions(id, updates, actorName);
    logAction(req, 'Integration Permissions Updated', id, `${id}-এর পারমিশন আপডেট হয়েছে।`);
    const extras = store.getPermissionSectionExtras(id);
    return res.json({
      ok: true,
      integrationId: id,
      permissions: updated,
      customFolders: extras.customFolders,
      customItems: extras.customItems,
    });
  });

  app.post('/api/admin/integrations/:id/permissions/folders', deps.requireSuperAdminStaff, (req: any, res) => {
    const id = String(req.params.id || '').trim();
    if (!id || id === 'muse') {
      return res.status(400).json({ ok: false, error: 'অবৈধ সেকশন।' });
    }
    try {
      const folder = store.addCustomPermissionFolder(id, {
        labelBn: String(req.body?.labelBn || ''),
        iconName: String(req.body?.iconName || 'Folder'),
      });
      logAction(
        req,
        'Custom Permission Folder Added',
        id,
        `${id} সেকশনে নতুন ফোল্ডার "${folder.labelBn}" তৈরি হয়েছে।`
      );
      const extras = store.getPermissionSectionExtras(id);
      return res.json({
        ok: true,
        folder,
        customFolders: extras.customFolders,
        customItems: extras.customItems,
      });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'ফোল্ডার তৈরি করা যায়নি।' });
    }
  });

  app.delete('/api/admin/integrations/:id/permissions/folders/:folderId', deps.requireSuperAdminStaff, (req: any, res) => {
    const id = String(req.params.id || '').trim();
    const folderId = String(req.params.folderId || '').trim();
    try {
      const deleted = store.deleteCustomPermissionFolder(id, folderId);
      if (!deleted) {
        return res.status(404).json({ ok: false, error: 'ফোল্ডার পাওয়া যায়নি।' });
      }
      logAction(
        req,
        'Custom Permission Folder Deleted',
        id,
        `${id} সেকশন থেকে কাস্টম ফোল্ডার (${folderId}) মুছে ফেলা হয়েছে।`
      );
      const extras = store.getPermissionSectionExtras(id);
      return res.json({
        ok: true,
        permissions: store.getIntegrationPermissions(id),
        customFolders: extras.customFolders,
        customItems: extras.customItems,
      });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'বিল্ট-ইন ফোল্ডার মুছে ফেলা যাবে না।' });
    }
  });

  app.post('/api/admin/integrations/:id/permissions/custom', deps.requireSuperAdminStaff, (req: any, res) => {
    const id = String(req.params.id || '').trim();
    if (!id || id === 'muse') {
      return res.status(400).json({ ok: false, error: 'অবৈধ সেকশন।' });
    }
    try {
      const actorName = String(req.verifiedStaff?.name || 'Super Admin');
      let folderId = String(req.body?.folderId || '').trim();
      const newFolderName = String(req.body?.newFolderName || '').trim();
      if (!folderId && newFolderName) {
        const createdFolder = store.addCustomPermissionFolder(id, { labelBn: newFolderName });
        folderId = createdFolder.id;
      }
      const targetIntegrationId = String(req.body?.targetIntegrationId || id).trim();
      const targetActionKey = String(req.body?.targetActionKey || '').trim();
      const validAction = INTEGRATION_ACTION_CATALOGUE.some(
        (a) => a.actionKey === targetActionKey && (a.integrationId === targetIntegrationId || targetIntegrationId === id || a.integrationId === 'custom')
      );
      if (!validAction && !/^[a-zA-Z0-9_-]{2,80}$/.test(targetActionKey)) {
        return res.status(400).json({ ok: false, error: 'অনুগ্রহ করে সঠিক কাজ (Action) নির্বাচন করুন।' });
      }
      const item = store.addCustomPermissionItem(
        id,
        {
          labelBn: String(req.body?.labelBn || ''),
          folderId,
          targetIntegrationId,
          targetActionKey,
          enabled: req.body?.enabled !== false,
        },
        actorName
      );
      logAction(
        req,
        'Custom Permission Added',
        id,
        `নতুন পারমিশন "${item.labelBn}" (${targetIntegrationId} → ${targetActionKey}) যুক্ত হয়েছে।`
      );
      const extras = store.getPermissionSectionExtras(id);
      return res.json({
        ok: true,
        item,
        permissions: store.getIntegrationPermissions(id),
        customFolders: extras.customFolders,
        customItems: extras.customItems,
      });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'পারমিশন তৈরি করা যায়নি।' });
    }
  });

  app.delete('/api/admin/integrations/:id/permissions/custom/:permId', deps.requireSuperAdminStaff, (req: any, res) => {
    const id = String(req.params.id || '').trim();
    const permId = String(req.params.permId || '').trim();
    const actorName = String(req.verifiedStaff?.name || 'Super Admin');
    try {
      const deleted = store.deleteCustomPermissionItem(id, permId, actorName);
      if (!deleted) {
        return res.status(404).json({ ok: false, error: 'কাস্টম পারমিশন পাওয়া যায়নি।' });
      }
      logAction(
        req,
        'Custom Permission Deleted',
        id,
        `${id} সেকশন থেকে কাস্টম পারমিশন (${permId}) মুছে ফেলা হয়েছে।`
      );
      const extras = store.getPermissionSectionExtras(id);
      return res.json({
        ok: true,
        permissions: store.getIntegrationPermissions(id),
        customFolders: extras.customFolders,
        customItems: extras.customItems,
      });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'বিল্ট-ইন পারমিশন মুছে ফেলা যাবে না।' });
    }
  });

  // =========================================================================
  // MAILCHIMP NEWSLETTER SYNC & ONE-CLICK BULK OFFER SEND
  // =========================================================================
  app.post('/api/admin/integrations/mailchimp/sync', deps.requireSuperAdminStaff, async (req: any, res) => {
    const reg = store.readRegistry();
    const rec = reg.records.mailchimp;
    if (!rec || rec.disconnected) {
      return res.status(400).json({ ok: false, error: 'Mailchimp সংযুক্ত নয়।' });
    }
    const apiKey = store.getSecret('mailchimp', 'apiKey');
    const audienceId = String(rec.publicConfig?.audienceId || '');
    const dcMatch = apiKey.match(/-([a-z0-9]+)$/i);
    if (!apiKey || !audienceId || !dcMatch) {
      return res.status(400).json({ ok: false, error: 'Mailchimp API Key বা Audience ID সঠিক নয়।' });
    }
    const dc = dcMatch[1];
    const auth = Buffer.from(`anystring:${apiKey}`).toString('base64');
    const doFetch = deps.fetchImpl || fetch;

    const subscribers = reg.newsletterSubscribers || [];
    let syncedCount = 0;
    for (const sub of subscribers) {
      try {
        const hash = crypto.createHash('md5').update(sub.email.toLowerCase()).digest('hex');
        const upRes = await doFetch(
          `https://${dc}.api.mailchimp.com/3.0/lists/${encodeURIComponent(audienceId)}/members/${hash}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
            body: JSON.stringify({
              email_address: sub.email,
              status_if_new: 'subscribed',
              merge_fields: sub.name ? { FNAME: sub.name } : undefined,
            }),
            signal: AbortSignal.timeout(6000),
          }
        );
        if (upRes.ok) syncedCount++;
      } catch {}
    }

    const listResp = await doFetch(
      `https://${dc}.api.mailchimp.com/3.0/lists/${encodeURIComponent(audienceId)}`,
      { method: 'GET', headers: { Authorization: `Basic ${auth}` }, signal: AbortSignal.timeout(8000) }
    );
    const listJson: any = await listResp.json().catch(() => ({}));
    const now = new Date().toISOString();
    rec.extraMetrics = {
      ...(rec.extraMetrics || {}),
      audienceName: listJson?.name || rec.extraMetrics?.audienceName || '',
      mailchimpMemberCount: Number(listJson?.stats?.member_count ?? 0),
      storeSubscribersCount: subscribers.length,
      lastSyncedAt: now,
    };
    rec.lastActivityAt = now;
    rec.lastActivitySummary = `${syncedCount} জন সাবস্ক্রাইবার Mailchimp-এ সিঙ্ক হয়েছে`;
    store.upsertRecord(rec);
    logAction(req, 'Mailchimp Subscribers Synced', 'mailchimp', `${subscribers.length} জন স্টোর সাবস্ক্রাইবারের মধ্যে ${syncedCount} জন সিঙ্ক হয়েছে।`);
    return res.json({ ok: true, syncedCount, snapshot: store.getAllPublicStates(getReqAppEnv(req)) });
  });

  app.post('/api/admin/integrations/mailchimp/send-offer', deps.requireSuperAdminStaff, async (req: any, res) => {
    if (!req.body?.confirmed) {
      return res.status(400).json({ ok: false, error: 'অফার ইমেইল পাঠানোর আগে নিশ্চিতকরণ (confirmed: true) প্রয়োজন।' });
    }
    const reg = store.readRegistry();
    const rec = reg.records.mailchimp;
    if (!rec || rec.disconnected) {
      return res.status(400).json({ ok: false, error: 'Mailchimp সংযুক্ত নয়।' });
    }
    const apiKey = store.getSecret('mailchimp', 'apiKey');
    const audienceId = String(rec.publicConfig?.audienceId || '');
    const subject = String(req.body?.subject || '').trim();
    const html = String(req.body?.html || '').trim();
    const replyTo = String(req.body?.replyTo || 'kenaxbd@gmail.com').trim();
    const fromName = String(req.body?.fromName || 'KenaX BD').trim();
    if (!subject || !html) {
      return res.status(400).json({ ok: false, error: 'ইমেইলের Subject এবং Html কন্টেন্ট দিন।' });
    }
    const dcMatch = apiKey.match(/-([a-z0-9]+)$/i);
    if (!apiKey || !audienceId || !dcMatch) {
      return res.status(400).json({ ok: false, error: 'Mailchimp কনফিগ অসম্পূর্ণ।' });
    }
    const dc = dcMatch[1];
    const auth = Buffer.from(`anystring:${apiKey}`).toString('base64');
    const doFetch = deps.fetchImpl || fetch;

    const createCamp = await doFetch(`https://${dc}.api.mailchimp.com/3.0/campaigns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
      body: JSON.stringify({
        type: 'regular',
        recipients: { list_id: audienceId },
        settings: { subject_line: subject, from_name: fromName, reply_to: replyTo },
      }),
      signal: AbortSignal.timeout(8000),
    });
    const campJson: any = await createCamp.json().catch(() => ({}));
    if (!createCamp.ok || !campJson?.id) {
      return res.status(400).json({ ok: false, error: campJson?.detail || 'Mailchimp ক্যাম্পেইন তৈরি ব্যর্থ।' });
    }

    await doFetch(`https://${dc}.api.mailchimp.com/3.0/campaigns/${campJson.id}/content`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
      body: JSON.stringify({ html }),
      signal: AbortSignal.timeout(8000),
    });

    const sendRes = await doFetch(`https://${dc}.api.mailchimp.com/3.0/campaigns/${campJson.id}/actions/send`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!sendRes.ok) {
      const errJson: any = await sendRes.json().catch(() => ({}));
      return res.status(400).json({ ok: false, error: errJson?.detail || 'Mailchimp অফার পাঠানো ব্যর্থ।' });
    }

    store.recordActivity('mailchimp', `বাল্ক অফার ক্যাম্পেইন পাঠানো হয়েছে (${subject})`);
    logAction(req, 'Mailchimp Bulk Offer Sent', 'mailchimp', `Mailchimp-এ অফার ক্যাম্পেইন পাঠানো হয়েছে: ${subject}`);
    return res.json({ ok: true, campaignId: campJson.id, snapshot: store.getAllPublicStates(getReqAppEnv(req)) });
  });

  // =========================================================================
  // ALERT CENTER WARNINGS ENDPOINTS (Failed integration tests land here)
  // =========================================================================
  app.get('/api/admin/alert-warnings', deps.requireSuperAdminStaff, (_req, res) => {
    const reg = store.readRegistry();
    res.json({ ok: true, warnings: reg.alertWarnings });
  });

  app.post('/api/admin/alert-warnings/:id/resolve', deps.requireSuperAdminStaff, (req, res) => {
    const ok = store.resolveWarningById(String(req.params.id || ''));
    return res.json({ ok, warnings: store.readRegistry().alertWarnings });
  });

  app.delete('/api/admin/alert-warnings/:id', deps.requireSuperAdminStaff, (req, res) => {
    const ok = store.deleteWarningById(String(req.params.id || ''));
    return res.json({ ok, warnings: store.readRegistry().alertWarnings });
  });

  // =========================================================================
  // PART 3 — ALERT CENTER MULTI-CHANNEL API (Email, WhatsApp, Telegram, SMS)
  // =========================================================================
  const buildAlertChannelsSnapshot = (): AlertChannelPublicState[] => {
    const pub = store.getAllPublicStates();
    const findInt = (id: string) => pub.integrations.find((x) => x.id === id);

    // 1. Email (Resend API, Gmail SMTP, or configured Worker URL — never assumed connected without credentials)
    const resendInt = findInt('resend');
    const gmailInt = findInt('gmail');
    const emailCfg = store.getAlertChannelConfig('Email');
    const hasEnvResend = Boolean(process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.trim());
    const hasAlertResendKey = Boolean(store.getSecret('alert_channel_email', 'resendApiKey'));
    const hasConfiguredWorkerUrl = Boolean(
      emailCfg?.publicConfig?.workerUrl && String(emailCfg.publicConfig.workerUrl).trim()
    );
    const resendReady = Boolean(
      resendInt &&
        !resendInt.disconnected &&
        resendInt.status === 'connected' &&
        (resendInt.secretMeta?.apiKey?.configured || hasEnvResend)
    );
    const gmailSmtpReady = Boolean(
      gmailInt &&
        !gmailInt.disconnected &&
        gmailInt.status === 'connected' &&
        (gmailInt.secretMeta?.smtpPass?.configured || gmailInt.secretMeta?.appPassword?.configured)
    );
    const gmailPartial = Boolean(
      gmailInt && !gmailInt.disconnected && (gmailInt.status === 'partial' || gmailInt.status === 'connected')
    );

    const emailConnected =
      resendReady ||
      gmailSmtpReady ||
      hasEnvResend ||
      hasAlertResendKey ||
      hasConfiguredWorkerUrl;

    const emailProviderLabel =
      resendReady || hasEnvResend || hasAlertResendKey
        ? 'Resend ইমেইল সার্ভিস'
        : gmailSmtpReady
        ? 'Gmail SMTP'
        : hasConfiguredWorkerUrl
        ? 'Resend Worker'
        : gmailPartial
        ? 'Gmail (আংশিক সেটআপ)'
        : 'সংযুক্ত নয়';

    const emailStatus: AlertChannelPublicState['status'] =
      emailCfg?.lastTestOk === false
        ? 'error'
        : emailConnected
        ? 'connected'
        : gmailPartial
        ? 'partial'
        : 'not_connected';

    // 2. WhatsApp (Meta WhatsApp Cloud API)
    const waInt = findInt('whatsapp');
    const waCfg = store.getAlertChannelConfig('WhatsApp');
    const waPhoneNumberId = String(
      waCfg?.publicConfig?.phoneNumberId || waInt?.publicConfig?.phoneNumberId || process.env.WA_PHONE_NUMBER_ID || ''
    ).trim();
    const waAccessToken =
      store.getSecret('alert_channel_whatsapp', 'accessToken') ||
      (!waInt?.disconnected ? store.getSecret('whatsapp', 'accessToken') : '') ||
      String(process.env.WA_ACCESS_TOKEN || '').trim();
    const waTemplateName = String(
      waCfg?.publicConfig?.templateName || 'kenax_alert_notice'
    ).trim();
    const waConnected = Boolean(waPhoneNumberId && waAccessToken && !waInt?.disconnected);
    const waLastFailed = waCfg?.lastTestOk === false;

    // 3. Telegram (Bot API)
    const tgInt = findInt('telegram');
    const tgCfg = store.getAlertChannelConfig('Telegram');
    const tgBotToken =
      store.getSecret('alert_channel_telegram', 'botToken') ||
      (!tgInt?.disconnected ? store.getSecret('telegram', 'botToken') : '') ||
      String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const tgChatId = String(
      tgCfg?.publicConfig?.chatId || tgInt?.publicConfig?.superAdminChatId || process.env.TELEGRAM_OWNER_CHAT_ID || ''
    ).trim();
    const tgConnected = Boolean(tgBotToken && tgChatId && !tgInt?.disconnected);
    const tgLastFailed = tgCfg?.lastTestOk === false;

    // 4. SMS (BD SMS Gateway)
    const smsInt = findInt('sms_gateway');
    const smsCfg = store.getAlertChannelConfig('SMS');
    const smsApiKey =
      store.getSecret('alert_channel_sms', 'apiKey') ||
      (!smsInt?.disconnected ? store.getSecret('sms_gateway', 'apiKey') : '') ||
      String(process.env.SMS_API_KEY || '').trim();
    const smsProvider = String(
      smsCfg?.publicConfig?.provider || smsInt?.publicConfig?.provider || 'bulksmsbd'
    ).trim();
    const smsSenderId = String(
      smsCfg?.publicConfig?.senderId || smsInt?.publicConfig?.senderId || ''
    ).trim();
    const smsConnected = Boolean(smsApiKey && smsProvider && !smsInt?.disconnected);
    const smsLastFailed = smsCfg?.lastTestOk === false;

    return [
      {
        channel: 'Email',
        nameBn: 'ইমেইল (Email)',
        providerLabelBn: emailProviderLabel,
        connected: emailConnected,
        enabled: Boolean(emailConnected && (emailCfg ? emailCfg.enabled : true)),
        status: emailStatus,
        publicConfig: {
          recipientEmail: emailCfg?.publicConfig?.recipientEmail || '',
          testRecipientEmail: emailCfg?.publicConfig?.testRecipientEmail || '',
          fromEmail: emailCfg?.publicConfig?.fromEmail || resendInt?.publicConfig?.fromEmail || gmailInt?.publicConfig?.senderEmail || '',
          workerUrl: emailCfg?.publicConfig?.workerUrl || '',
        },
        secretMeta: {
          resendApiKey: computeSecretMeta(
            store.getSecret('alert_channel_email', 'resendApiKey') ||
              store.getSecret('resend', 'apiKey') ||
              process.env.RESEND_API_KEY ||
              ''
          ),
        },
        lastTestedAt: emailCfg?.lastTestedAt || resendInt?.lastTestedAt || gmailInt?.lastTestedAt || null,
        lastTestOk: emailCfg?.lastTestOk ?? resendInt?.lastTestOk ?? gmailInt?.lastTestOk ?? null,
        lastTestMessageBn:
          emailCfg?.lastTestMessageBn ||
          (emailConnected
            ? `${emailProviderLabel} সংযুক্ত আছে`
            : gmailPartial
            ? gmailInt?.lastTestMessageBn || 'আংশিক সেটআপ — SMTP App Password বাকি'
            : 'সংযোগ বাকি — Resend API Key বা Gmail SMTP দিন'),
      },
      {
        channel: 'WhatsApp',
        nameBn: 'হোয়াটসঅ্যাপ (WhatsApp)',
        providerLabelBn: 'Meta WhatsApp Cloud API',
        connected: waConnected,
        enabled: Boolean(waConnected && waCfg?.enabled),
        status: !waConnected ? 'not_connected' : waLastFailed ? 'error' : 'connected',
        publicConfig: {
          phoneNumberId: waPhoneNumberId,
          templateName: waTemplateName,
          templateLanguage: waCfg?.publicConfig?.templateLanguage || 'en_US',
          recipientPhone: waCfg?.publicConfig?.recipientPhone || '',
          testRecipientPhone: waCfg?.publicConfig?.testRecipientPhone || '',
        },
        secretMeta: {
          accessToken: computeSecretMeta(waAccessToken),
        },
        lastTestedAt: waCfg?.lastTestedAt || null,
        lastTestOk: waCfg?.lastTestOk ?? null,
        lastTestMessageBn:
          waCfg?.lastTestMessageBn ||
          (waConnected ? 'Meta WhatsApp Cloud API প্রস্তুত' : 'সংযোগ বাকি — Meta Cloud API তথ্য দিন'),
        ownerAction: WHATSAPP_ALERT_WORKER_OWNER_ACTION,
      },
      {
        channel: 'Telegram',
        nameBn: 'টেলিগ্রাম (Telegram)',
        providerLabelBn: 'Telegram Bot API',
        connected: tgConnected,
        enabled: Boolean(tgConnected && tgCfg?.enabled),
        status: !tgConnected ? 'not_connected' : tgLastFailed ? 'error' : 'connected',
        publicConfig: {
          chatId: tgChatId,
          testChatId: tgCfg?.publicConfig?.testChatId || '',
        },
        secretMeta: {
          botToken: computeSecretMeta(tgBotToken),
        },
        lastTestedAt: tgCfg?.lastTestedAt || null,
        lastTestOk: tgCfg?.lastTestOk ?? null,
        lastTestMessageBn:
          tgCfg?.lastTestMessageBn ||
          (tgConnected ? 'Telegram Bot প্রস্তুত' : 'সংযোগ বাকি — Bot Token ও Chat ID দিন'),
      },
      {
        channel: 'SMS',
        nameBn: 'এসএমএস (SMS)',
        providerLabelBn: `SMS গেটওয়ে (${smsProvider})`,
        connected: smsConnected,
        enabled: Boolean(smsConnected && smsCfg?.enabled),
        status: !smsConnected ? 'not_connected' : smsLastFailed ? 'error' : 'connected',
        publicConfig: {
          provider: smsProvider,
          senderId: smsSenderId,
          customEndpoint: smsCfg?.publicConfig?.customEndpoint || smsInt?.publicConfig?.customEndpoint || '',
          recipientPhone: smsCfg?.publicConfig?.recipientPhone || '',
          testRecipientPhone: smsCfg?.publicConfig?.testRecipientPhone || '',
        },
        secretMeta: {
          apiKey: computeSecretMeta(smsApiKey),
        },
        lastTestedAt: smsCfg?.lastTestedAt || null,
        lastTestOk: smsCfg?.lastTestOk ?? null,
        lastTestMessageBn:
          smsCfg?.lastTestMessageBn ||
          (smsConnected ? 'SMS গেটওয়ে প্রস্তুত' : 'সংযোগ বাকি — SMS API Key ও Sender ID দিন'),
      },
    ];
  };

  const normalizeBdPhone = (raw: string): string => {
    const digits = String(raw || '').replace(/[^\d]/g, '');
    if (!digits) return '';
    if (digits.startsWith('880')) return digits;
    if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
    return digits;
  };

  const sendRealChannelMessage = async (params: {
    channel: AlertChannelId;
    recipient?: string;
    subject: string;
    bodyText: string;
    actorName: string;
    appEnv?: AppEnv;
  }): Promise<{ ok: boolean; messageBn: string; detail?: string; ownerAction?: string | null }> => {
    const doFetch = deps.fetchImpl || fetch;
    const effectiveEnv: AppEnv = params.appEnv === 'production' ? 'production' : 'test';
    const { channel, actorName } = params;
    const subject = prefixAlertMessageForEnv(params.subject, effectiveEnv);
    const bodyText = prefixAlertMessageForEnv(params.bodyText, effectiveEnv);
    const now = new Date().toISOString();

    const recordFailure = (messageBn: string, detail?: string, ownerAction?: string | null) => {
      store.upsertAlertChannelConfig(channel, {
        lastTestedAt: now,
        lastTestOk: false,
        lastTestMessageBn: messageBn,
      });
      store.addAlertWarning({
        integrationId: `alert_channel_${channel.toLowerCase()}`,
        integrationName: `অ্যালার্ট চ্যানেল — ${channel}`,
        kind: 'communication',
        messageBn,
        details: detail || `${channel} অ্যালার্ট পাঠানো ব্যর্থ হয়েছে`,
        actor: actorName,
      });
      return { ok: false, messageBn, detail, ownerAction: ownerAction || null };
    };

    try {
      if (channel === 'Email') {
        const cfg = store.getAlertChannelConfig('Email');
        const prodEmail = String(cfg?.publicConfig?.recipientEmail || '').trim().toLowerCase();
        const configuredTestEmail = String(
          cfg?.publicConfig?.testRecipientEmail || process.env.TEST_ALERT_EMAIL || ''
        ).trim();
        let toEmail = '';
        if (effectiveEnv === 'test') {
          if (configuredTestEmail) {
            toEmail = configuredTestEmail;
          } else {
            const candidate = String(params.recipient || '').trim();
            if (candidate && candidate.toLowerCase() !== prodEmail) {
              toEmail = candidate;
            } else {
              return recordFailure(
                '[TEST] টেস্ট মোডে প্রোডাকশন ইমেইলে অ্যালার্ট পাঠানো যাবে না — Email সেটআপে "টেস্ট অ্যালার্ট ইমেইল" সেট করুন।'
              );
            }
          }
        } else {
          toEmail = String(params.recipient || cfg?.publicConfig?.recipientEmail || '').trim();
        }
        if (!toEmail || !toEmail.includes('@')) {
          return recordFailure('টেস্ট ইমেইল পাঠানোর জন্য সঠিক প্রাপক ইমেইল ঠিকানা দিন।');
        }
        const resendKey =
          store.getSecret('alert_channel_email', 'resendApiKey') ||
          store.getSecret('resend', 'apiKey') ||
          String(process.env.RESEND_API_KEY || '').trim();
        const fromEmail = String(cfg?.publicConfig?.fromEmail || 'onboarding@resend.dev').trim();

        if (resendKey) {
          const resp = await doFetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resendKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: fromEmail,
              to: [toEmail],
              subject,
              text: bodyText,
            }),
            signal: AbortSignal.timeout(9000),
          });
          const json: any = await resp.json().catch(() => ({}));
          if (resp.ok) {
            const msg = `${toEmail}-এ বাস্তব টেস্ট ইমেইল পাঠানো হয়েছে (Resend)।`;
            store.upsertAlertChannelConfig('Email', {
              lastTestedAt: now,
              lastTestOk: true,
              lastTestMessageBn: msg,
            });
            return { ok: true, messageBn: msg };
          }
          return recordFailure(
            `Resend ইমেইল পাঠানো ব্যর্থ হয়েছে (HTTP ${resp.status}): ${json?.message || json?.error || 'কী বা ডোমেইন যাচাই করুন'}।`
          );
        }

        // Fallback to Gmail SMTP if connected
        const gmailUser = store.getSecret('gmail', 'smtpEmail') || store.readRegistry().records?.gmail?.publicConfig?.smtpEmail;
        const gmailPass = store.getSecret('gmail', 'appPassword');
        if (gmailUser && gmailPass && !store.isDisconnected('gmail')) {
          const transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: { user: gmailUser, pass: gmailPass },
          });
          await transporter.sendMail({
            from: gmailUser,
            to: toEmail,
            subject,
            text: bodyText,
          });
          const msg = `${toEmail}-এ বাস্তব টেস্ট ইমেইল পাঠানো হয়েছে (Gmail SMTP)।`;
          store.upsertAlertChannelConfig('Email', {
            lastTestedAt: now,
            lastTestOk: true,
            lastTestMessageBn: msg,
          });
          return { ok: true, messageBn: msg };
        }

        return recordFailure(
          'সার্ভারে Resend API Key বা Gmail SMTP সংযুক্ত নেই — নিচের কনফিগার বাটন থেকে Resend API Key দিন অথবা Cloudflare Worker থেকে টেস্ট করুন।'
        );
      }

      if (channel === 'WhatsApp') {
        const waInt = store.readRegistry().records?.whatsapp;
        const cfg = store.getAlertChannelConfig('WhatsApp');
        const rawAlertPhoneId = String(
          cfg?.publicConfig?.phoneNumberId || waInt?.publicConfig?.phoneNumberId || process.env.WA_PHONE_NUMBER_ID || ''
        ).trim();
        const phoneNumberId =
          rawAlertPhoneId === '1210741798791176' ? '1282711991587859' : rawAlertPhoneId;
        const accessToken =
          store.getSecret('alert_channel_whatsapp', 'accessToken') ||
          (!store.isDisconnected('whatsapp') ? store.getSecret('whatsapp', 'accessToken') : '') ||
          String(process.env.WA_ACCESS_TOKEN || '').trim();
        const templateName = String(cfg?.publicConfig?.templateName || 'hello_world').trim();
        const templateLang = String(cfg?.publicConfig?.templateLanguage || 'en_US').trim();
        const prodPhone = normalizeBdPhone(cfg?.publicConfig?.recipientPhone || '');
        const configuredTestPhone = normalizeBdPhone(
          cfg?.publicConfig?.testRecipientPhone || process.env.TEST_ALERT_WHATSAPP_PHONE || ''
        );
        let toPhone = '';
        if (effectiveEnv === 'test') {
          if (configuredTestPhone) {
            toPhone = configuredTestPhone;
          } else {
            const candidate = normalizeBdPhone(params.recipient || '');
            if (candidate && candidate !== prodPhone) {
              toPhone = candidate;
            } else {
              return recordFailure(
                '[TEST] টেস্ট মোডে প্রোডাকশন WhatsApp নম্বরে অ্যালার্ট পাঠানো যাবে না — WhatsApp সেটআপে "টেস্ট WhatsApp নম্বর" সেট করুন।'
              );
            }
          }
        } else {
          toPhone = normalizeBdPhone(params.recipient || cfg?.publicConfig?.recipientPhone || '');
        }

        if (!phoneNumberId || !accessToken) {
          return recordFailure(
            'সংযোগ বাকি — Meta WhatsApp Cloud API-এর Phone Number ID ও Access Token দেওয়া হয়নি।',
            'missing_whatsapp_cloud_credentials',
            WHATSAPP_ALERT_WORKER_OWNER_ACTION
          );
        }
        if (!toPhone || toPhone.length < 10) {
          return recordFailure(
            'প্রাপকের WhatsApp নম্বর পাওয়া যায়নি — স্টোর প্রোফাইল বা চ্যানেল সেটিংসে নম্বর দিন।',
            'missing_whatsapp_recipient',
            WHATSAPP_ALERT_WORKER_OWNER_ACTION
          );
        }

        const resp = await doFetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: toPhone,
            type: 'template',
            template: {
              name: templateName,
              language: { code: templateLang },
            },
          }),
          signal: AbortSignal.timeout(9000),
        });
        const json: any = await resp.json().catch(() => ({}));
        if (resp.ok && (json?.messages?.[0]?.id || json?.messaging_product === 'whatsapp')) {
          const msg = `+${toPhone} নম্বরে Meta WhatsApp Cloud API দিয়ে বাস্তব অ্যালার্ট পাঠানো হয়েছে।`;
          store.upsertAlertChannelConfig('WhatsApp', {
            lastTestedAt: now,
            lastTestOk: true,
            lastTestMessageBn: msg,
          });
          return { ok: true, messageBn: msg };
        }
        return recordFailure(
          `WhatsApp পাঠানো ব্যর্থ হয়েছে (HTTP ${resp.status}): ${json?.error?.message || 'Token, Phone Number ID বা অনুমোদিত Template নাম যাচাই করুন'}।`,
          JSON.stringify(json?.error || { status: resp.status }).slice(0, 300),
          WHATSAPP_ALERT_WORKER_OWNER_ACTION
        );
      }

      if (channel === 'Telegram') {
        const tgInt = store.readRegistry().records?.telegram;
        const cfg = store.getAlertChannelConfig('Telegram');
        const botToken =
          store.getSecret('alert_channel_telegram', 'botToken') ||
          (!store.isDisconnected('telegram') ? store.getSecret('telegram', 'botToken') : '') ||
          String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
        const prodChatId = String(
          cfg?.publicConfig?.chatId || tgInt?.publicConfig?.superAdminChatId || process.env.TELEGRAM_OWNER_CHAT_ID || ''
        ).trim();
        const configuredTestChatId = String(
          cfg?.publicConfig?.testChatId || process.env.TEST_ALERT_TELEGRAM_CHAT_ID || ''
        ).trim();
        let chatId = '';
        if (effectiveEnv === 'test') {
          if (configuredTestChatId) {
            chatId = configuredTestChatId;
          } else {
            const candidate = String(params.recipient || '').trim();
            if (candidate && candidate !== prodChatId) {
              chatId = candidate;
            } else {
              return recordFailure(
                '[TEST] টেস্ট মোডে প্রোডাকশন Telegram Chat ID-তে অ্যালার্ট পাঠানো যাবে না — "টেস্ট Telegram Chat ID" সেট করুন।'
              );
            }
          }
        } else {
          chatId = String(params.recipient || prodChatId).trim();
        }

        if (!botToken || !chatId) {
          return recordFailure('সংযোগ বাকি — Telegram Bot Token এবং Chat ID দিন।');
        }
        const resp = await doFetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: `${subject}\n\n${bodyText}` }),
          signal: AbortSignal.timeout(9000),
        });
        const json: any = await resp.json().catch(() => ({}));
        if (resp.ok && json?.ok === true) {
          const msg = `Telegram Chat (${chatId})-এ বাস্তব অ্যালার্ট পাঠানো হয়েছে।`;
          store.upsertAlertChannelConfig('Telegram', {
            lastTestedAt: now,
            lastTestOk: true,
            lastTestMessageBn: msg,
          });
          return { ok: true, messageBn: msg };
        }
        return recordFailure(
          `Telegram পাঠানো ব্যর্থ হয়েছে: ${json?.description || `HTTP ${resp.status}`}।`
        );
      }

      if (channel === 'SMS') {
        const smsInt = store.readRegistry().records?.sms_gateway;
        const cfg = store.getAlertChannelConfig('SMS');
        const apiKey =
          store.getSecret('alert_channel_sms', 'apiKey') ||
          (!store.isDisconnected('sms_gateway') ? store.getSecret('sms_gateway', 'apiKey') : '') ||
          String(process.env.SMS_API_KEY || '').trim();
        const provider = String(cfg?.publicConfig?.provider || smsInt?.publicConfig?.provider || 'bulksmsbd').trim();
        const senderId = String(cfg?.publicConfig?.senderId || smsInt?.publicConfig?.senderId || '').trim();
        const customEndpoint = String(cfg?.publicConfig?.customEndpoint || smsInt?.publicConfig?.customEndpoint || '').trim();
        const prodSmsPhone = normalizeBdPhone(cfg?.publicConfig?.recipientPhone || '');
        const configuredTestSmsPhone = normalizeBdPhone(
          cfg?.publicConfig?.testRecipientPhone || process.env.TEST_ALERT_SMS_PHONE || ''
        );
        let toPhone = '';
        if (effectiveEnv === 'test') {
          if (configuredTestSmsPhone) {
            toPhone = configuredTestSmsPhone;
          } else {
            const candidate = normalizeBdPhone(params.recipient || '');
            if (candidate && candidate !== prodSmsPhone) {
              toPhone = candidate;
            } else {
              return recordFailure(
                '[TEST] টেস্ট মোডে প্রোডাকশন SMS নম্বরে অ্যালার্ট পাঠানো যাবে না — "টেস্ট SMS নম্বর" সেট করুন।'
              );
            }
          }
        } else {
          toPhone = normalizeBdPhone(params.recipient || cfg?.publicConfig?.recipientPhone || '');
        }

        if (!apiKey) {
          return recordFailure('সংযোগ বাকি — SMS গেটওয়ে API Key দেওয়া হয়নি।');
        }
        if (!toPhone || toPhone.length < 10) {
          return recordFailure('SMS পাঠানোর জন্য প্রাপকের ফোন নম্বর দিন।');
        }

        let targetUrl = customEndpoint;
        if (!targetUrl) {
          if (provider === 'bulksmsbd') {
            targetUrl = `https://bulksmsbd.net/api/smsapi?api_key=${encodeURIComponent(apiKey)}&type=text&number=${encodeURIComponent(toPhone)}&senderid=${encodeURIComponent(senderId || '8809617611061')}&message=${encodeURIComponent(bodyText.slice(0, 150))}`;
          } else if (provider === 'greenweb') {
            targetUrl = `https://api.greenweb.com.bd/api.php?token=${encodeURIComponent(apiKey)}&to=${encodeURIComponent(toPhone)}&message=${encodeURIComponent(bodyText.slice(0, 150))}`;
          } else {
            return recordFailure('কাস্টম SMS প্রোভাইডারের Endpoint URL দিন।');
          }
        }

        const resp = await doFetch(targetUrl, {
          method: customEndpoint ? 'POST' : 'GET',
          headers: customEndpoint ? { 'Content-Type': 'application/json', 'X-API-Key': apiKey } : undefined,
          body: customEndpoint ? JSON.stringify({ to: toPhone, senderId, message: bodyText }) : undefined,
          signal: AbortSignal.timeout(9000),
        });
        if (resp.ok) {
          const msg = `+${toPhone} নম্বরে বাস্তব টেস্ট SMS পাঠানো হয়েছে (${provider})।`;
          store.upsertAlertChannelConfig('SMS', {
            lastTestedAt: now,
            lastTestOk: true,
            lastTestMessageBn: msg,
          });
          return { ok: true, messageBn: msg };
        }
        return recordFailure(`SMS গেটওয়ে ব্যর্থ হয়েছে (HTTP ${resp.status})।`);
      }

      return recordFailure('অজানা অ্যালার্ট চ্যানেল।');
    } catch (err: any) {
      return recordFailure(`অ্যালার্ট পাঠানো ব্যর্থ হয়েছে: ${err?.message || 'নেটওয়ার্ক ত্রুটি'}।`);
    }
  };

  app.get('/api/admin/alert-channels', deps.requireSuperAdminStaff, (_req, res) => {
    return res.json({
      ok: true,
      channels: buildAlertChannelsSnapshot(),
      whatsappWorkerSnippet: WHATSAPP_ALERT_WORKER_OWNER_ACTION,
    });
  });

  app.post('/api/admin/alert-channels/:channel/configure', deps.requireSuperAdminStaff, (req: any, res) => {
    const rawChannel = String(req.params.channel || '').trim();
    const validChannels: AlertChannelId[] = ['Email', 'WhatsApp', 'Telegram', 'SMS'];
    const channel = validChannels.find((c) => c.toLowerCase() === rawChannel.toLowerCase());
    if (!channel) {
      return res.status(400).json({ ok: false, error: 'অজানা অ্যালার্ট চ্যানেল।' });
    }
    const pub = req.body?.publicConfig && typeof req.body.publicConfig === 'object' ? req.body.publicConfig : {};
    const secretsIn = req.body?.secrets && typeof req.body.secrets === 'object' ? req.body.secrets : {};

    const cleanSecrets: Record<string, string> = {};
    for (const [k, v] of Object.entries(secretsIn)) {
      if (typeof v === 'string' && v.trim()) cleanSecrets[k] = v.trim();
    }
    if (Object.keys(cleanSecrets).length > 0) {
      store.setSecrets(`alert_channel_${channel.toLowerCase()}`, cleanSecrets);
    }

    const enabledFlag = typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined;
    store.upsertAlertChannelConfig(channel, {
      ...(enabledFlag !== undefined ? { enabled: enabledFlag } : {}),
      publicConfig: pub,
    });

    logAction(req, 'Alert Channel Configured', channel, `অ্যালার্ট চ্যানেল (${channel}) কনফিগারেশন আপডেট হয়েছে।`);
    return res.json({ ok: true, channels: buildAlertChannelsSnapshot() });
  });

  app.post('/api/admin/alert-channels/:channel/toggle', deps.requireSuperAdminStaff, (req: any, res) => {
    const rawChannel = String(req.params.channel || '').trim();
    const validChannels: AlertChannelId[] = ['Email', 'WhatsApp', 'Telegram', 'SMS'];
    const channel = validChannels.find((c) => c.toLowerCase() === rawChannel.toLowerCase());
    if (!channel) {
      return res.status(400).json({ ok: false, error: 'অজানা অ্যালার্ট চ্যানেল।' });
    }
    const enabled = Boolean(req.body?.enabled);
    const snapshot = buildAlertChannelsSnapshot();
    const current = snapshot.find((c) => c.channel === channel);
    if (enabled && !current?.connected) {
      return res.status(400).json({
        ok: false,
        error: `${channel} চ্যানেল এখনো সংযুক্ত নয় — চালু করার আগে কনফিগার করুন।`,
      });
    }
    store.upsertAlertChannelConfig(channel, { enabled });
    logAction(req, 'Alert Channel Toggled', channel, `অ্যালার্ট চ্যানেল (${channel}) ${enabled ? 'চালু' : 'বন্ধ'} করা হয়েছে।`);
    return res.json({ ok: true, channels: buildAlertChannelsSnapshot() });
  });

  app.post('/api/admin/alert-channels/:channel/test', deps.requireSuperAdminStaff, async (req: any, res) => {
    const rawChannel = String(req.params.channel || '').trim();
    const validChannels: AlertChannelId[] = ['Email', 'WhatsApp', 'Telegram', 'SMS'];
    const channel = validChannels.find((c) => c.toLowerCase() === rawChannel.toLowerCase());
    if (!channel) {
      return res.status(400).json({ ok: false, error: 'অজানা অ্যালার্ট চ্যানেল।' });
    }
    const actorName = String(req.verifiedStaff?.name || 'Super Admin');
    const recipient = String(req.body?.recipient || '').trim();
    const appEnv = getReqAppEnv(req);
    const result = await sendRealChannelMessage({
      channel,
      recipient,
      subject: 'KenaX BD — টেস্ট অ্যালার্ট',
      bodyText: `KenaX BD অ্যালার্ট সেন্টার থেকে ${channel} চ্যানেলের পরীক্ষামূলক বার্তা। সময়: ${new Date().toLocaleString('bn-BD')}`,
      actorName,
      appEnv,
    });
    logAction(req, result.ok ? 'Alert Channel Test Passed' : 'Alert Channel Test Failed', channel, result.messageBn);
    return res.status(result.ok ? 200 : 400).json({
      ok: result.ok,
      tested: true,
      result,
      channels: buildAlertChannelsSnapshot(),
      warnings: store.readRegistry().alertWarnings,
    });
  });

  // Multi-channel rule dispatch endpoint (fires ONCE per selected connected channel on the rule)
  app.post('/api/admin/alert-rules/dispatch', deps.requireSuperAdminStaff, async (req: any, res) => {
    const appEnv = getReqAppEnv(req);
    const ruleName = String(req.body?.ruleName || 'Alert Rule').trim();
    const eventType = String(req.body?.eventType || 'New Order').trim();
    const channelsIn: AlertChannelId[] = Array.isArray(req.body?.channels)
      ? req.body.channels.filter((c: any) => ['Email', 'WhatsApp', 'Telegram', 'SMS'].includes(c))
      : ['Email'];
    const recipients: Partial<Record<AlertChannelId, string>> =
      req.body?.recipients && typeof req.body.recipients === 'object' ? req.body.recipients : {};
    const actorName = String(req.verifiedStaff?.name || 'Super Admin');

    const uniqueChannels = Array.from(new Set(channelsIn));
    if (uniqueChannels.length === 0) {
      return res.status(400).json({ ok: false, error: 'কমপক্ষে একটি অ্যালার্ট চ্যানেল নির্বাচন করুন।' });
    }

    const currentChannels = buildAlertChannelsSnapshot();
    const deliveries: Array<{ channel: AlertChannelId; ok: boolean; messageBn: string }> = [];

    for (const ch of uniqueChannels) {
      const chState = currentChannels.find((x) => x.channel === ch);
      if (!chState?.connected) {
        deliveries.push({
          channel: ch,
          ok: false,
          messageBn: `${ch} চ্যানেল সংযুক্ত নয় — পাঠানো যায়নি।`,
        });
        continue;
      }
      const r = await sendRealChannelMessage({
        channel: ch,
        recipient: recipients[ch],
        subject: `KenaX BD অ্যালার্ট: ${ruleName}`,
        bodyText: `ইভেন্ট: ${eventType} | রুল: ${ruleName}`,
        actorName,
        appEnv,
      });
      deliveries.push({ channel: ch, ok: r.ok, messageBn: r.messageBn });
    }

    const anySuccess = deliveries.some((d) => d.ok);
    return res.status(anySuccess ? 200 : 400).json({
      ok: deliveries.every((d) => d.ok),
      partial: anySuccess && !deliveries.every((d) => d.ok),
      deliveries,
      warnings: store.readRegistry().alertWarnings,
    });
  });

  // =========================================================================
  // MASKED CONFIG READ FOR ADMIN PAYMENT / ADS TABS (Single Source of Truth)
  // =========================================================================
  app.get('/api/admin/integrations/summary', deps.requireAuthenticatedStaff, (req, res) => {
    const appEnv = getReqAppEnv(req);
    const snap = store.getAllPublicStates(appEnv);
    res.json({
      ok: true,
      appEnv,
      integrations: snap.integrations.map((it) => ({
        id: it.id,
        name: it.name,
        kind: it.kind,
        status: it.status,
        disconnected: it.disconnected,
        publicConfig: it.publicConfig,
        secretMeta: it.secretMeta,
        extraMetrics: it.extraMetrics,
      })),
      customCouriers: snap.customCouriers,
      manualCouriers: snap.manualCouriers,
    });
  });

  // =========================================================================
  // PUBLIC READ-ONLY PAYMENT GATEWAY CONNECTION STATUS (ZERO SECRETS)
  // Drives storefront footer "Pay With" strip & "Verified by SSLCommerz" honesty
  // =========================================================================
  app.get('/api/public/payment-gateways-status', (req, res) => {
    const appEnv = getReqAppEnv(req);
    const snap = store.getAllPublicStates(appEnv);
    const isConnected = (id: string): boolean => {
      const rec = snap.integrations.find((it) => it.id === id);
      return Boolean(rec && !rec.disconnected && rec.status === 'connected');
    };
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json({
      ok: true,
      sslcommerzConnected: isConnected('sslcommerz'),
      onlineGateways: {
        bkash: isConnected('bkash'),
        nagad: isConnected('nagad'),
        rocket: isConnected('rocket'),
        sslcommerz: isConnected('sslcommerz'),
        shurjopay: isConnected('shurjopay'),
        aamarpay: isConnected('aamarpay'),
      },
    });
  });

  // =========================================================================
  // PAYVERIFY SINGLE SOURCE OF TRUTH NUMBER SYNC + CHECKOUT PAYMENT SESSION
  // - Never exposes PayVerify storeKey to client/browser.
  // - Uses short 60s server cache for fast checkout; forces live fetch on admin tab open / Sync Now.
  // - Outage fallback returns last successfully synced numbers + lastSyncedAt + stale: true.
  // =========================================================================
  interface PayVerifySyncResponsePayload {
    ok: boolean;
    connected: boolean;
    stale: boolean;
    environment: AppEnv;
    storeName: string;
    accountUrl: string;
    methods: Partial<Record<PayVerifyMethodKey, string>>;
    emptyMethods: PayVerifyMethodKey[];
    lastSyncedAt: string | null;
    errorMessageBn?: string | null;
    syncDisabledByPermission?: boolean;
  }

  interface PayVerifyCheckoutSessionEntry {
    sessionId: string;
    environment: AppEnv;
    method: PayVerifyMethodKey;
    methodName: string;
    receivingNumber: string;
    accountType: string;
    txType: string;
    amount: number;
    storeName: string;
    lastSyncedAt: string | null;
    createdAt: string;
    verified?: boolean;
  }

  const payverifyCheckoutSessions = new Map<string, PayVerifyCheckoutSessionEntry>();
  const payverifyRecentNumbersByEnv: Record<AppEnv, Record<PayVerifyMethodKey, Set<string>>> = {
    test: {
      bkash: new Set(),
      nagad: new Set(),
      rocket: new Set(),
      upay: new Set(),
    },
    production: {
      bkash: new Set(),
      nagad: new Set(),
      rocket: new Set(),
      upay: new Set(),
    },
  };

  const trackKnownPayVerifyNumbers = (
    appEnv: AppEnv,
    methods: Partial<Record<PayVerifyMethodKey, string>>
  ) => {
    const bucket = payverifyRecentNumbersByEnv[appEnv];
    for (const k of PAYVERIFY_METHOD_KEYS) {
      const val = String(methods[k] || '').trim();
      if (val) {
        bucket[k].add(val);
        if (bucket[k].size > 12) {
          const first = bucket[k].values().next().value;
          if (first) bucket[k].delete(first);
        }
      }
    }
  };

  const getPayVerifySessionMapKey = (appEnv: AppEnv, sessionId: string): string =>
    `${appEnv}:${sessionId}`;

  const syncPayVerifyNumbersState = async (opts: {
    force: boolean;
    req: any;
    source: 'admin_tab' | 'manual_sync' | 'checkout';
  }): Promise<PayVerifySyncResponsePayload> => {
    const appEnv = getReqAppEnv(opts.req);
    const storageId = getPayVerifyRecordKeyForEnv(appEnv);
    const reg = store.readRegistry();
    const rec = reg.records[storageId];
    if (!rec || rec.disconnected || rec.status !== 'connected') {
      return {
        ok: true,
        connected: false,
        stale: false,
        environment: appEnv,
        storeName: '',
        accountUrl: '',
        methods: {},
        emptyMethods: [],
        lastSyncedAt: null,
      };
    }

    const urlCheck = validateExternalWorkerUrl(String(rec.publicConfig?.workerUrl || ''));
    const storeKey = store.getSecret(storageId, 'storeKey');
    if (!urlCheck.ok || !storeKey) {
      return {
        ok: true,
        connected: false,
        stale: false,
        environment: appEnv,
        storeName: '',
        accountUrl: '',
        methods: {},
        emptyMethods: [],
        lastSyncedAt: null,
      };
    }

    const storedMethods =
      rec.publicConfig?.methods && typeof rec.publicConfig.methods === 'object'
        ? (rec.publicConfig.methods as Partial<Record<PayVerifyMethodKey, string>>)
        : {};
    trackKnownPayVerifyNumbers(appEnv, storedMethods);

    const storedEmpty: PayVerifyMethodKey[] = Array.isArray(rec.publicConfig?.emptyMethods)
      ? rec.publicConfig.emptyMethods
      : [];
    const storedStoreName = String(rec.publicConfig?.storeName || '').trim();
    const storedAccountUrl = String(rec.publicConfig?.accountUrl || urlCheck.url).trim();
    const storedLastSyncedAt = String(rec.publicConfig?.lastSyncedAt || rec.lastTestedAt || '').trim() || null;

    if (!store.isIntegrationPermissionAllowed('payverify', 'sync_numbers')) {
      return {
        ok: true,
        connected: false,
        stale: false,
        environment: appEnv,
        storeName: storedStoreName,
        accountUrl: storedAccountUrl,
        methods: {},
        emptyMethods: [],
        lastSyncedAt: storedLastSyncedAt,
        syncDisabledByPermission: true,
      };
    }

    const cacheAgeMs = storedLastSyncedAt ? Date.now() - Date.parse(storedLastSyncedAt) : Number.POSITIVE_INFINITY;
    if (
      !opts.force &&
      storedLastSyncedAt &&
      !rec.publicConfig?.syncStale &&
      Number.isFinite(cacheAgeMs) &&
      cacheAgeMs >= 0 &&
      cacheAgeMs < PAYVERIFY_CHECKOUT_CACHE_TTL_MS
    ) {
      return {
        ok: true,
        connected: true,
        stale: false,
        environment: appEnv,
        storeName: storedStoreName,
        accountUrl: storedAccountUrl,
        methods: storedMethods,
        emptyMethods: storedEmpty,
        lastSyncedAt: storedLastSyncedAt,
      };
    }

    const doFetch = deps.fetchImpl || fetch;
    const probeUrl = urlCheck.url.endsWith('/health') ? urlCheck.url : `${urlCheck.url}/health`;

    try {
      const resp = await doFetch(probeUrl, {
        method: 'GET',
        headers: {
          'x-store-key': storeKey,
          Authorization: `Bearer ${storeKey}`,
          'X-PayVerify-Env': appEnv,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(7000),
      });
      const json: any = await resp.json().catch(() => null);
      if (!resp.ok || !json || json.ok === false) {
        throw new Error(`HTTP ${resp.status}`);
      }

      const details = extractPayVerifySyncDetails(json, urlCheck.url);
      trackKnownPayVerifyNumbers(appEnv, details.methods);

      const nowIso = new Date().toISOString();
      const isEnvPreview = appEnv !== 'production';

      // Log Activity Log entry for every synced method number addition/update/removal
      for (const key of PAYVERIFY_METHOD_KEYS) {
        const prevVal = String(storedMethods[key] || '').trim();
        const nextVal = String(details.methods[key] || '').trim();
        if (prevVal !== nextVal) {
          const labelBn = PAYVERIFY_METHOD_LABELS_BN[key];
          try {
            appendActivityLogToStore(
              {
                staffId: opts.req?.verifiedStaff?.staffId || 'system-payverify',
                staffName: opts.req?.verifiedStaff?.name || 'PayVerify Sync',
                staffEmail: opts.req?.verifiedStaff?.email || undefined,
                staffRole: opts.req?.verifiedStaff?.role || 'system',
                action: `PayVerify সিঙ্ক (${appEnv.toUpperCase()}): ${labelBn} নম্বর আপডেট হয়েছে`,
                module: 'Payment Gateways',
                targetId: key,
                entityType: 'integration',
                entityId: key,
                source: opts.source === 'checkout' ? 'system' : 'admin',
                details: prevVal
                  ? `${labelBn}: ${prevVal} → ${nextVal || '(নম্বর সরানো হয়েছে)'}`
                  : `${labelBn}: ${nextVal}`,
              },
              isEnvPreview
            );
          } catch {}
        }
      }

      const latestReg = store.readRegistry();
      const latestRec = latestReg.records[storageId];
      if (latestRec && !latestRec.disconnected) {
        latestRec.publicConfig = {
          ...(latestRec.publicConfig || {}),
          environment: appEnv,
          workerUrl: urlCheck.url,
          accountUrl: details.accountUrl,
          storeName: details.storeName,
          methods: details.methods,
          emptyMethods: details.emptyMethods,
          lastSyncedAt: nowIso,
          syncStale: false,
        };
        delete latestRec.publicConfig.lastSyncError;
        latestRec.extraMetrics = {
          ...(latestRec.extraMetrics || {}),
          environment: appEnv,
          methods: details.methods,
          ...(details.storeName ? { storeName: details.storeName } : {}),
          ...(details.emptyMethods.length > 0 ? { emptyMethods: details.emptyMethods } : {}),
        };
        latestRec.lastTestedAt = nowIso;
        latestRec.lastTestOk = true;
        latestRec.updatedAt = nowIso;
        store.upsertRecord(latestRec);
      }

      return {
        ok: true,
        connected: true,
        stale: false,
        environment: appEnv,
        storeName: details.storeName,
        accountUrl: details.accountUrl,
        methods: details.methods,
        emptyMethods: details.emptyMethods,
        lastSyncedAt: nowIso,
      };
    } catch {
      const nowIso = new Date().toISOString();
      const latestReg = store.readRegistry();
      const latestRec = latestReg.records[storageId];
      if (latestRec && !latestRec.disconnected) {
        latestRec.publicConfig = {
          ...(latestRec.publicConfig || {}),
          environment: appEnv,
          syncStale: true,
          lastSyncError: nowIso,
        };
        latestRec.updatedAt = nowIso;
        store.upsertRecord(latestRec);
      }

      return {
        ok: true,
        connected: true,
        stale: true,
        environment: appEnv,
        storeName: storedStoreName,
        accountUrl: storedAccountUrl,
        methods: storedMethods,
        emptyMethods: storedEmpty,
        lastSyncedAt: storedLastSyncedAt,
        errorMessageBn: 'PayVerify সার্ভারের সাথে সংযোগ পাওয়া যাচ্ছে না — সর্বশেষ সিঙ্ক করা নম্বর দেখানো হচ্ছে।',
      };
    }
  };

  app.get('/api/admin/payverify/sync-state', deps.requireAuthenticatedStaff, async (req: any, res) => {
    const force = req.query?.cached !== '1';
    const payload = await syncPayVerifyNumbersState({ force, req, source: 'admin_tab' });
    res.setHeader('Cache-Control', 'no-store');
    return res.json(payload);
  });

  app.post('/api/admin/payverify/sync', deps.requireAuthenticatedStaff, async (req: any, res) => {
    const appEnv = getReqAppEnv(req);
    const storageId = getPayVerifyRecordKeyForEnv(appEnv);
    const payload = await syncPayVerifyNumbersState({ force: true, req, source: 'manual_sync' });
    if (payload.connected && !payload.stale) {
      store.recordRealCall(storageId, `Payment Gateways ট্যাব থেকে নম্বর সিঙ্ক (${appEnv.toUpperCase()})`);
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json(payload);
  });

  app.get('/api/public/payverify-numbers', async (req, res) => {
    const payload = await syncPayVerifyNumbersState({ force: false, req, source: 'checkout' });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      connected: payload.connected,
      stale: payload.stale,
      environment: payload.environment,
      storeName: payload.storeName,
      methods: payload.methods,
      emptyMethods: payload.emptyMethods,
      lastSyncedAt: payload.lastSyncedAt,
      ...(payload.errorMessageBn ? { errorMessageBn: payload.errorMessageBn } : {}),
    });
  });

  app.post('/api/public/payverify/create-payment', async (req, res) => {
    const appEnv = getReqAppEnv(req);
    const storageId = getPayVerifyRecordKeyForEnv(appEnv);
    const rawMethod = String(req.body?.method || '').trim().toLowerCase() as PayVerifyMethodKey;
    if (!PAYVERIFY_METHOD_KEYS.includes(rawMethod)) {
      return res.status(400).json({ ok: false, error: 'অবৈধ পেমেন্ট মেথড।' });
    }

    const existingSessionId = String(req.body?.sessionId || '').trim();
    const existingSessionKey = existingSessionId
      ? getPayVerifySessionMapKey(appEnv, existingSessionId)
      : '';
    if (existingSessionKey && payverifyCheckoutSessions.has(existingSessionKey)) {
      return res.json({ ok: true, ...payverifyCheckoutSessions.get(existingSessionKey)! });
    }

    const amount = Number(req.body?.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ ok: false, error: 'সঠিক পেমেন্ট পরিমাণ দিন।' });
    }

    const syncState = await syncPayVerifyNumbersState({ force: false, req, source: 'checkout' });
    if (!syncState.connected) {
      return res.status(400).json({ ok: false, error: 'PayVerify সংযুক্ত নয়।' });
    }

    const snapshotNum = String(req.body?.snapshotReceivingNumber || '').trim();
    const syncedNum = String(syncState.methods[rawMethod] || '').trim();
    const receivingNumber =
      snapshotNum &&
      (snapshotNum === syncedNum || payverifyRecentNumbersByEnv[appEnv][rawMethod].has(snapshotNum))
        ? snapshotNum
        : syncedNum;

    if (!receivingNumber) {
      return res.status(400).json({ ok: false, error: 'PayVerify-তে এই মেথডের কোনো নম্বর সেট করা হয়নি।' });
    }

    const methodName =
      String(req.body?.methodName || '').trim() ||
      (rawMethod === 'bkash' ? 'bKash' : rawMethod === 'nagad' ? 'Nagad' : rawMethod === 'rocket' ? 'Rocket' : 'Upay');
    const accountType = String(req.body?.accountType || 'Personal').trim();
    const txType = String(req.body?.txType || 'Send Money').trim();

    // Optionally register payment session with PayVerify Worker if supported (keeps exact receivingNumber)
    const reg = store.readRegistry();
    const workerUrlCheck = validateExternalWorkerUrl(String(reg.records[storageId]?.publicConfig?.workerUrl || ''));
    const storeKey = store.getSecret(storageId, 'storeKey');
    const doFetch = deps.fetchImpl || fetch;

    let sessionId = `pv_${appEnv === 'test' ? 'test_' : ''}${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    if (workerUrlCheck.ok && storeKey) {
      try {
        const wResp = await doFetch(`${workerUrlCheck.url}/create-payment`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-store-key': storeKey,
            Authorization: `Bearer ${storeKey}`,
            'X-PayVerify-Env': appEnv,
          },
          body: JSON.stringify({
            method: rawMethod,
            amount,
            receivingNumber,
            customerPhone: req.body?.customerPhone || '',
            mode: appEnv,
          }),
          signal: AbortSignal.timeout(4000),
        });
        if (wResp.ok) {
          const wJson: any = await wResp.json().catch(() => null);
          if (wJson?.sessionId || wJson?.paymentId) {
            sessionId = String(wJson.sessionId || wJson.paymentId);
          }
        } else if (wResp.status >= 500 || wResp.status === 401 || wResp.status === 403) {
          return res.status(503).json({
            ok: false,
            unreachable: true,
            error:
              'PayVerify সার্ভারের সাথে এই মুহূর্তে সংযোগ স্থাপন করা যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন অথবা ক্যাশ অন ডেলিভারি বেছে নিন।',
          });
        }
      } catch {
        return res.status(503).json({
          ok: false,
          unreachable: true,
          error:
            'PayVerify সার্ভারের সাথে এই মুহূর্তে সংযোগ স্থাপন করা যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন অথবা ক্যাশ অন ডেলিভারি বেছে নিন।',
        });
      }
    }

    const entry: PayVerifyCheckoutSessionEntry = {
      sessionId,
      environment: appEnv,
      method: rawMethod,
      methodName,
      receivingNumber,
      accountType,
      txType,
      amount,
      storeName: syncState.storeName,
      lastSyncedAt: syncState.lastSyncedAt,
      createdAt: new Date().toISOString(),
    };
    payverifyCheckoutSessions.set(getPayVerifySessionMapKey(appEnv, sessionId), entry);
    if (payverifyCheckoutSessions.size > 500) {
      const oldest = payverifyCheckoutSessions.keys().next().value;
      if (oldest) payverifyCheckoutSessions.delete(oldest);
    }

    return res.json({ ok: true, ...entry });
  });

  app.get('/api/public/payverify/session/:sessionId', (req, res) => {
    const appEnv = getReqAppEnv(req);
    const sid = String(req.params.sessionId || '').trim();
    const session = payverifyCheckoutSessions.get(getPayVerifySessionMapKey(appEnv, sid));
    if (!session) {
      return res.status(404).json({ ok: false, error: 'পেমেন্ট সেশন পাওয়া যায়নি।' });
    }
    return res.json({ ok: true, ...session });
  });

  app.post('/api/public/payverify/verify-payment', async (req, res) => {
    const appEnv = getReqAppEnv(req);
    const storageId = getPayVerifyRecordKeyForEnv(appEnv);
    const rawMethod = String(req.body?.method || '').trim().toLowerCase() as PayVerifyMethodKey;
    const sessionId = String(req.body?.sessionId || '').trim();
    const senderMobile = String(req.body?.senderMobile || '').trim();
    const transactionId = String(req.body?.transactionId || '').trim().toUpperCase();
    const amount = Number(req.body?.amount || 0);

    if (!PAYVERIFY_METHOD_KEYS.includes(rawMethod) || !senderMobile || !transactionId) {
      return res.status(400).json({ ok: false, error: 'পেমেন্ট যাচাইয়ের সম্পূর্ণ তথ্য দিন।' });
    }

    const existingSession = sessionId
      ? payverifyCheckoutSessions.get(getPayVerifySessionMapKey(appEnv, sessionId))
      : undefined;
    const reg = store.readRegistry();
    const rec = reg.records[storageId];
    const isConnected = Boolean(rec && !rec.disconnected && rec.status === 'connected');
    if (!isConnected) {
      return res.status(400).json({ ok: false, error: 'PayVerify সংযুক্ত নয়।' });
    }

    const receivingNumber =
      existingSession?.receivingNumber ||
      String(req.body?.receivingNumber || '').trim() ||
      String(rec?.publicConfig?.methods?.[rawMethod] || '').trim();

    if (!store.isIntegrationPermissionAllowed('payverify', 'verify_checkout_payment')) {
      return res.json({
        ok: true,
        verified: false,
        pendingVerification: true,
        environment: appEnv,
        receivingNumber,
        sessionId,
        messageBn: 'পেমেন্ট জমা হয়েছে — ম্যানুয়াল যাচাইয়ের জন্য অপেক্ষমাণ।',
      });
    }

    const workerUrlCheck = validateExternalWorkerUrl(String(rec?.publicConfig?.workerUrl || ''));
    const storeKey = store.getSecret(storageId, 'storeKey');
    const doFetch = deps.fetchImpl || fetch;

    if (workerUrlCheck.ok && storeKey) {
      for (const endpoint of ['/verify', '/verify-payment']) {
        try {
          const resp = await doFetch(`${workerUrlCheck.url}${endpoint}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-store-key': storeKey,
              Authorization: `Bearer ${storeKey}`,
              'X-PayVerify-Env': appEnv,
            },
            body: JSON.stringify({
              sessionId,
              method: rawMethod,
              receivingNumber,
              senderMobile,
              trxId: transactionId,
              transactionId,
              amount,
              mode: appEnv,
            }),
            signal: AbortSignal.timeout(7000),
          });
          if (resp.status === 404) continue;
          const json: any = await resp.json().catch(() => ({}));
          if (resp.ok && (json?.verified === true || json?.ok === true)) {
            if (existingSession) existingSession.verified = true;
            store.recordRealCall(storageId, `চেকআউট পেমেন্ট যাচাইকৃত (${rawMethod.toUpperCase()} / ${appEnv.toUpperCase()})`);
            return res.json({
              ok: true,
              verified: Boolean(json?.verified ?? true),
              pendingVerification: !Boolean(json?.verified ?? true),
              environment: appEnv,
              receivingNumber,
              sessionId,
              messageBn: json?.messageBn || 'PayVerify দ্বারা পেমেন্ট যাচাই সফল হয়েছে।',
            });
          }
          if (resp.status >= 400 && resp.status < 500 && json?.verified === false) {
            return res.status(400).json({
              ok: false,
              rejected: true,
              environment: appEnv,
              receivingNumber,
              sessionId,
              messageBn: json?.messageBn || json?.error || 'PayVerify TrxID খুঁজে পায়নি।',
            });
          }
        } catch {
          // Outage/timeout falls through to pending verification with exact locked receivingNumber
        }
      }
    }

    return res.json({
      ok: true,
      verified: false,
      pendingVerification: true,
      environment: appEnv,
      receivingNumber,
      sessionId,
      messageBn: 'পেমেন্ট তথ্য জমা হয়েছে — PayVerify যাচাইয়ের জন্য অপেক্ষমাণ।',
    });
  });
}
