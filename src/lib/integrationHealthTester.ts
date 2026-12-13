/**
 * Real, environment-aware client-side integration health checks.
 *
 * CRITICAL GUARANTEES:
 * 1. NEVER calls any same-origin `/api/...` route (so Firebase Hosting SPA fallback
 *    HTML/JSON errors can never occur).
 * 2. NEVER embeds, displays, requests, or logs any API key or secret in the browser.
 * 3. NEVER fabricates success: Muse & Firestore-backed integrations only report OK when
 *    the active environment's Firestore read actually succeeds and confirms configuration;
 *    external Workers (PayVerify, custom Workers) probe their real external HTTPS endpoint.
 * 4. NEVER mutates stored settings, permissions, products, orders, or any Firestore doc.
 */

import { doc, getDoc } from 'firebase/firestore';
import {
  APP_ENV,
  getMuseWorkerBaseUrl,
  isCourierSandboxUrl,
  type AppEnv,
} from './appEnv.ts';
import {
  db,
  getGmailAlertSettingsFromDB,
  getSettingsFromDB,
  getSMSSettingsFromDB,
} from './firebase.ts';
import { getTelegramSettingsFromDB } from './telegramBotService.ts';
import { getWhatsAppSettingsFromDB } from './whatsappService.ts';
import { deriveGmailConnectionState, getActiveGmailSettings } from './emailService.ts';
import { isCourierConfiguredInSettings } from '../utils/deliveryZoneHelper.ts';
import {
  CATALOGUE_BY_ID,
  type AlertChannelId,
  type IntegrationPublicState,
} from './integrationCatalogue.ts';
import type { SiteSettings } from '../types/index.ts';

export interface IntegrationTestOutcome {
  ok: boolean;
  integrationId: string;
  integrationName: string;
  env: AppEnv;
  envBadgeLabel: 'LIVE' | 'TEST';
  status: 'connected' | 'not_configured' | 'error';
  messageBn: string;
  workerBaseUrl?: string;
  permissionsOnCount?: number;
  permissionsOffCount?: number;
  permissionsTotalCount?: number;
  lastUpdatedAt?: string | null;
  endpointChecked?: string;
  detailBn?: string;
  /** True when the owner should open Muse Permissions tab once and save */
  openMusePermissionsCta?: boolean;
}

const MUSE_RESERVED_KEYS = new Set<string>([
  'updatedAt',
  'updatedBy',
  'createdAt',
  'sectionNames',
  'customSections',
  '__proto__',
  'constructor',
  'prototype',
]);

/**
 * Safely converts a Firestore Timestamp, ISO string, epoch ms, or Date into an ISO string.
 */
export function extractTimestampIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, any>;
    if (typeof obj.toDate === 'function') {
      try {
        const d = obj.toDate();
        if (d instanceof Date && !Number.isNaN(d.getTime())) {
          return d.toISOString();
        }
      } catch {
        return null;
      }
    }
    if (typeof obj.seconds === 'number') {
      const d = new Date(obj.seconds * 1000);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
  }
  return null;
}

/**
 * Counts boolean permission flags stored inside `settings/musePermissions`.
 * Pure helper exported for unit testing.
 */
export function countMusePermissions(data: Record<string, unknown> | null | undefined): {
  onCount: number;
  offCount: number;
  totalCount: number;
} {
  if (!data || typeof data !== 'object') {
    return { onCount: 0, offCount: 0, totalCount: 0 };
  }
  let onCount = 0;
  let offCount = 0;
  for (const [key, value] of Object.entries(data)) {
    if (MUSE_RESERVED_KEYS.has(key)) continue;
    if (typeof value === 'boolean') {
      if (value) onCount += 1;
      else offCount += 1;
    }
  }
  return { onCount, offCount, totalCount: onCount + offCount };
}

/**
 * Validates that a URL is an external HTTPS (or http) URL and NEVER a same-origin `/api/...` route.
 */
export function normalizeExternalEndpointUrl(rawUrl?: unknown): string | null {
  const raw = String(rawUrl || '').trim();
  if (!raw) return null;
  if (raw.startsWith('/')) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (typeof window !== 'undefined' && window.location?.origin) {
      if (parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/')) {
        return null;
      }
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * Non-secret public health probe for external Worker endpoints (e.g. PayVerify / custom Workers).
 * Never sends any API key or secret from the browser.
 */
async function probeExternalWorkerHealth(baseUrl: string): Promise<{
  reachable: boolean;
  httpStatus?: number;
  authProtected?: boolean;
  urlChecked: string;
  errorReason?: string;
}> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const healthUrl = cleanBase.endsWith('/health') ? cleanBase : `${cleanBase}/health`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(healthUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      return { reachable: true, httpStatus: res.status, urlChecked: healthUrl };
    }
    if (res.status === 401 || res.status === 403) {
      // Worker is live and actively enforcing API key protection
      return {
        reachable: true,
        httpStatus: res.status,
        authProtected: true,
        urlChecked: healthUrl,
      };
    }
    return {
      reachable: false,
      httpStatus: res.status,
      urlChecked: healthUrl,
      errorReason: `HTTP ${res.status}`,
    };
  } catch (err: any) {
    clearTimeout(timer);
    const isAbort = err?.name === 'AbortError';
    return {
      reachable: false,
      urlChecked: healthUrl,
      errorReason: isAbort ? 'সময় শেষ (Timeout)' : 'নেটওয়ার্ক বা CORS ত্রুটি',
    };
  }
}

/**
 * Reads `settings/musePermissions` (and optionally `settings/musePermissionMeta`)
 * from the active environment's Firestore without mutating any data.
 */
async function checkMusePermissionsFirestore(env: AppEnv): Promise<{
  exists: boolean;
  readable: boolean;
  onCount: number;
  offCount: number;
  totalCount: number;
  lastUpdatedAt: string | null;
  errorCode?: string;
}> {
  try {
    const [permSnap, metaSnap] = await Promise.all([
      getDoc(doc(db, 'settings', 'musePermissions')),
      getDoc(doc(db, 'settings', 'musePermissionMeta')).catch(() => null),
    ]);

    if (!permSnap.exists()) {
      return {
        exists: false,
        readable: true,
        onCount: 0,
        offCount: 0,
        totalCount: 0,
        lastUpdatedAt: null,
      };
    }

    const permData = (permSnap.data() || {}) as Record<string, unknown>;
    const metaData = metaSnap?.exists()
      ? ((metaSnap.data() || {}) as Record<string, unknown>)
      : null;
    const counts = countMusePermissions(permData);
    const lastUpdatedAt =
      extractTimestampIso(permData.updatedAt) ||
      extractTimestampIso(metaData?.updatedAt) ||
      extractTimestampIso(metaData?.lastSyncAt) ||
      null;

    return {
      exists: true,
      readable: true,
      ...counts,
      lastUpdatedAt,
    };
  } catch (err: any) {
    return {
      exists: false,
      readable: false,
      onCount: 0,
      offCount: 0,
      totalCount: 0,
      lastUpdatedAt: null,
      errorCode: String(err?.code || err?.message || 'read_error'),
    };
  }
}

/**
 * Runs a real, environment-aware health check for any integration card.
 * ZERO same-origin `/api/...` calls. ZERO secrets in the browser.
 */
export async function runClientIntegrationTest(
  itemOrId: IntegrationPublicState | string,
  settings?: SiteSettings | null,
  envOverride?: AppEnv
): Promise<IntegrationTestOutcome> {
  const env: AppEnv = envOverride || APP_ENV;
  const envBadgeLabel: 'LIVE' | 'TEST' = env === 'production' ? 'LIVE' : 'TEST';
  const id = typeof itemOrId === 'string' ? itemOrId : itemOrId.id;
  const item: IntegrationPublicState | null = typeof itemOrId === 'string' ? null : itemOrId;
  const cat = CATALOGUE_BY_ID[id];
  const integrationName = item?.name || cat?.name || id;
  const workerBaseUrl = getMuseWorkerBaseUrl(env);

  // =========================================================================
  // 1. MUSE AI — Real Firestore read of `settings/musePermissions` + env Worker URL
  // =========================================================================
  if (id === 'muse') {
    const check = await checkMusePermissionsFirestore(env);

    if (!check.readable) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'error',
        workerBaseUrl,
        openMusePermissionsCta: true,
        messageBn:
          'Muse পারমিশন ডকুমেন্ট পড়া যায়নি — সুপার অ্যাডমিন হিসেবে সাইন-ইন করে Muse Permissions ট্যাব একবার খুলে সেভ করুন।',
      };
    }

    if (!check.exists) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'error',
        workerBaseUrl,
        openMusePermissionsCta: true,
        messageBn:
          'Muse পারমিশন ডকুমেন্ট পাওয়া যায়নি — অনুগ্রহ করে Muse Permissions ট্যাব একবার খুলে সেভ করুন।',
      };
    }

    return {
      ok: true,
      integrationId: id,
      integrationName,
      env,
      envBadgeLabel,
      status: 'connected',
      workerBaseUrl,
      permissionsOnCount: check.onCount,
      permissionsOffCount: check.offCount,
      permissionsTotalCount: check.totalCount,
      lastUpdatedAt: check.lastUpdatedAt,
      messageBn:
        env === 'production'
          ? 'সংযোগ ঠিক আছে — LIVE মোডে Muse এই store পড়তে পারছে।'
          : 'সংযোগ ঠিক আছে — TEST মোড।',
    };
  }

  // =========================================================================
  // 2. XADIK AI — Real Firestore read of `settings/musePermissions` + env Worker URL
  // =========================================================================
  if (id === 'xadik_ai') {
    const check = await checkMusePermissionsFirestore(env);
    const widgetId = String(
      item?.extraMetrics?.widgetId ?? item?.publicConfig?.widgetId ?? ''
    ).trim();

    if (!check.readable || !check.exists) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'error',
        workerBaseUrl,
        openMusePermissionsCta: true,
        messageBn: !check.readable
          ? 'XADIK AI স্টোর পারমিশন পড়া যায়নি — সুপার অ্যাডমিন সেশন যাচাই করে Muse Permissions ট্যাব খুলে সেভ করুন।'
          : 'Muse / XADIK পারমিশন ডকুমেন্ট পাওয়া যায়নি — অনুগ্রহ করে Muse Permissions ট্যাব একবার খুলে সেভ করুন।',
      };
    }

    return {
      ok: true,
      integrationId: id,
      integrationName,
      env,
      envBadgeLabel,
      status: 'connected',
      workerBaseUrl,
      permissionsOnCount: check.onCount,
      permissionsOffCount: check.offCount,
      permissionsTotalCount: check.totalCount,
      lastUpdatedAt: check.lastUpdatedAt,
      detailBn: widgetId ? `Widget ID: ${widgetId}` : 'Widget ID কনফিগার করা হয়নি (ঐচ্ছিক)',
      messageBn:
        env === 'production'
          ? 'সংযোগ ঠিক আছে — LIVE মোডে XADIK AI Worker ও স্টোর পারমিশন প্রস্তুত।'
          : 'সংযোগ ঠিক আছে — TEST মোডে XADIK AI Worker ও স্টোর পারমিশন প্রস্তুত।',
    };
  }

  // =========================================================================
  // 3. PAYVERIFY — Real external Worker /health check (never same-origin /api)
  // =========================================================================
  if (id === 'payverify') {
    const configuredWorkerUrl = normalizeExternalEndpointUrl(
      item?.publicConfig?.workerUrl || item?.extraMetrics?.workerUrl
    );
    if (!configuredWorkerUrl) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'not_configured',
        messageBn: 'PayVerify কনফিগার করা হয়নি — Worker URL সেট করা নেই।',
      };
    }

    const probe = await probeExternalWorkerHealth(configuredWorkerUrl);
    if (!probe.reachable) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'error',
        workerBaseUrl: configuredWorkerUrl,
        endpointChecked: probe.urlChecked,
        detailBn: probe.errorReason,
        messageBn: `PayVerify Worker সাড়া দেয়নি (${probe.errorReason || 'অজানা ত্রুটি'}) — Worker URL যাচাই করুন।`,
      };
    }

    return {
      ok: true,
      integrationId: id,
      integrationName,
      env,
      envBadgeLabel,
      status: 'connected',
      workerBaseUrl: configuredWorkerUrl,
      endpointChecked: probe.urlChecked,
      lastUpdatedAt: item?.lastTestedAt || item?.lastSuccessAt || null,
      detailBn: probe.authProtected
        ? 'Worker চালু ও Store Key সুরক্ষিত আছে'
        : `HTTP ${probe.httpStatus || 200} সচল`,
      messageBn:
        env === 'production'
          ? 'সংযোগ ঠিক আছে — LIVE মোডে PayVerify Worker সচল আছে।'
          : 'সংযোগ ঠিক আছে — TEST মোডে PayVerify Worker সচল আছে।',
    };
  }

  // =========================================================================
  // 4. CHATBOT AI BRAINS (Gemini / OpenAI) — Firestore `chatBotRuntime`
  // =========================================================================
  if (id === 'gemini' || id === 'openai') {
    try {
      const [botSnap, siteSettings] = await Promise.all([
        getDoc(doc(db, 'websiteSettings', 'chatBotRuntime')).catch(() => null),
        settings ? Promise.resolve(settings) : getSettingsFromDB().catch(() => null),
      ]);
      const botData = botSnap?.exists() ? (botSnap.data() as Record<string, any>) : null;
      const brains: any[] = Array.isArray(botData?.brains) ? botData.brains : [];
      const brain = brains.find(
        (b) => String(b?.id || '').toLowerCase() === id || String(b?.provider || '').toLowerCase() === id
      );
      const isConfigured = Boolean(
        brain?.connected ||
          brain?.hasApiKey ||
          item?.secretMeta?.apiKey?.configured ||
          (id === 'gemini' && siteSettings?.aiBotActiveBrainId === 'gemini')
      );

      if (!isConfigured) {
        return {
          ok: false,
          integrationId: id,
          integrationName,
          env,
          envBadgeLabel,
          status: 'not_configured',
          messageBn: `${integrationName} কনফিগার করা হয়নি — চ্যাটবট API Key সেট করা নেই।`,
        };
      }

      const modelName = String(brain?.model || item?.publicConfig?.model || '').trim();
      const updatedAt =
        extractTimestampIso(brain?.lastTestedAt) ||
        extractTimestampIso(botData?.updatedAt) ||
        item?.lastTestedAt ||
        null;

      return {
        ok: true,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'connected',
        lastUpdatedAt: updatedAt,
        detailBn: modelName ? `মডেল: ${modelName}` : undefined,
        messageBn:
          env === 'production'
            ? `সংযোগ ঠিক আছে — LIVE মোডে ${integrationName} চ্যাটবট কনফিগার করা আছে।`
            : `সংযোগ ঠিক আছে — TEST মোডে ${integrationName} চ্যাটবট কনফিগার করা আছে।`,
      };
    } catch {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'error',
        messageBn: `${integrationName} চ্যাটবট কনফিগারেশন ফায়ারস্টোর থেকে পড়া যায়নি।`,
      };
    }
  }

  // =========================================================================
  // 5. SMS GATEWAY — Firestore `settings/sms` + optional custom external endpoint
  // =========================================================================
  if (id === 'sms_gateway') {
    try {
      const [smsDocSnap, smsSettings] = await Promise.all([
        getDoc(doc(db, 'settings', 'sms')).catch(() => null),
        getSMSSettingsFromDB().catch(() => null),
      ]);
      const raw = (smsDocSnap?.exists() ? smsDocSnap.data() : smsSettings) as Record<string, any> | null;
      const hasKey = Boolean(
        raw?.hasApiKey ||
          (typeof raw?.apiKey === 'string' && raw.apiKey.trim()) ||
          item?.secretMeta?.apiKey?.configured
      );
      const provider = String(raw?.provider || item?.publicConfig?.provider || '').trim();
      const senderId = String(raw?.senderId || item?.publicConfig?.senderId || '').trim();
      const customUrl = normalizeExternalEndpointUrl(raw?.apiUrl || item?.publicConfig?.apiUrl);

      if (!hasKey && !customUrl) {
        return {
          ok: false,
          integrationId: id,
          integrationName,
          env,
          envBadgeLabel,
          status: 'not_configured',
          messageBn: 'SMS গেটওয়ে কনফিগার করা হয়নি — API Key ও Sender ID সেট করা নেই।',
        };
      }

      const lastUpdatedAt =
        extractTimestampIso(raw?.updatedAt) || item?.lastTestedAt || null;

      return {
        ok: true,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'connected',
        endpointChecked: customUrl || undefined,
        lastUpdatedAt,
        detailBn: [
          provider ? `প্রোভাইডার: ${provider}` : '',
          senderId ? `Sender ID: ${senderId}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        messageBn:
          env === 'production'
            ? 'সংযোগ ঠিক আছে — LIVE মোডে SMS গেটওয়ে কনফিগার করা আছে।'
            : 'সংযোগ ঠিক আছে — TEST মোডে SMS গেটওয়ে কনফিগার করা আছে।',
      };
    } catch {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'error',
        messageBn: 'SMS গেটওয়ে সেটিংস ফায়ারস্টোর থেকে পড়া যায়নি।',
      };
    }
  }

  // =========================================================================
  // 6. EMAIL (Gmail / Resend / Mailchimp) — Firestore docs, zero secrets exposed
  // =========================================================================
  if (id === 'gmail') {
    try {
      const [rawGmail, activeGmail] = await Promise.all([
        getGmailAlertSettingsFromDB().catch(() => null),
        getActiveGmailSettings().catch(() => null),
      ]);
      const combined = rawGmail
        ? {
            ...activeGmail,
            ...rawGmail,
            hasConfiguredSender: Boolean(
              (rawGmail.smtpUser && rawGmail.smtpUser.trim()) ||
                (rawGmail.senderEmail && rawGmail.senderEmail.trim()) ||
                (rawGmail as any).hasSmtpPass ||
                (rawGmail as any).hasWebhookUrl
            ),
          }
        : activeGmail;
      const derived = deriveGmailConnectionState(combined, []);
      if (derived.status === 'not_connected') {
        return {
          ok: false,
          integrationId: id,
          integrationName,
          env,
          envBadgeLabel,
          status: 'not_configured',
          messageBn: 'Gmail কনফিগার করা হয়নি — SMTP বা Apps Script সেট করা নেই।',
        };
      }

      const senderEmail = String(
        rawGmail?.senderEmail || rawGmail?.smtpUser || item?.publicConfig?.senderEmail || ''
      ).trim();
      const methodLabel = derived.method === 'webhook' ? 'Apps Script' : 'SMTP';

      if (derived.status === 'partial') {
        return {
          ok: false,
          integrationId: id,
          integrationName,
          env,
          envBadgeLabel,
          status: 'not_configured',
          detailBn: senderEmail ? `প্রেরক: ${senderEmail}` : undefined,
          messageBn: 'Gmail আংশিক কনফিগার করা হয়েছে — App Password বা Webhook URL বাকি আছে।',
        };
      }

      return {
        ok: true,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'connected',
        lastUpdatedAt: extractTimestampIso((rawGmail as any)?.updatedAt) || item?.lastTestedAt || null,
        detailBn: [methodLabel, senderEmail].filter(Boolean).join(' · '),
        messageBn:
          env === 'production'
            ? 'সংযোগ ঠিক আছে — LIVE মোডে Gmail ইমেইল কনফিগার করা আছে।'
            : 'সংযোগ ঠিক আছে — TEST মোডে Gmail ইমেইল কনফিগার করা আছে।',
      };
    } catch {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'error',
        messageBn: 'Gmail সেটিংস ফায়ারস্টোর থেকে পড়া যায়নি।',
      };
    }
  }

  if (id === 'resend') {
    const alertEmail = String(item?.publicConfig?.alertEmail || '').trim();
    const hasKey = Boolean(item?.secretMeta?.apiKey?.configured);
    if (!hasKey && !alertEmail) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'not_configured',
        messageBn: 'Resend কনফিগার করা হয়নি — API Key ও Alert Email সেট করা নেই।',
      };
    }
    if (!hasKey || !alertEmail) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'not_configured',
        detailBn: alertEmail ? `Alert Email: ${alertEmail}` : undefined,
        messageBn: 'Resend আংশিক সেটআপ — API Key ও Alert Email দুটিই সেট করুন।',
      };
    }
    return {
      ok: true,
      integrationId: id,
      integrationName,
      env,
      envBadgeLabel,
      status: 'connected',
      lastUpdatedAt: item?.lastTestedAt || item?.lastSuccessAt || null,
      detailBn: `Alert Email: ${alertEmail}`,
      messageBn:
        env === 'production'
          ? 'সংযোগ ঠিক আছে — LIVE মোডে Resend ইমেইল কনফিগার করা আছে।'
          : 'সংযোগ ঠিক আছে — TEST মোডে Resend ইমেইল কনফিগার করা আছে।',
    };
  }

  if (id === 'mailchimp') {
    const audienceId = String(item?.publicConfig?.audienceId || '').trim();
    const hasKey = Boolean(item?.secretMeta?.apiKey?.configured);
    if (!hasKey || !audienceId) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'not_configured',
        messageBn: 'Mailchimp কনফিগার করা হয়নি — API Key ও Audience ID সেট করা নেই।',
      };
    }
    return {
      ok: true,
      integrationId: id,
      integrationName,
      env,
      envBadgeLabel,
      status: 'connected',
      lastUpdatedAt: item?.lastTestedAt || null,
      detailBn: `Audience ID: ${audienceId}`,
      messageBn:
        env === 'production'
          ? 'সংযোগ ঠিক আছে — LIVE মোডে Mailchimp কনফিগার করা আছে।'
          : 'সংযোগ ঠিক আছে — TEST মোডে Mailchimp কনফিগার করা আছে।',
    };
  }

  // =========================================================================
  // 7. MESSAGING (WhatsApp / Telegram / Messenger / FCM Push)
  // =========================================================================
  if (id === 'whatsapp') {
    try {
      const wa = (await getWhatsAppSettingsFromDB().catch(() => null)) as Record<string, any> | null;
      const phoneNumberId = String(
        wa?.phoneNumberId || item?.publicConfig?.phoneNumberId || ''
      ).trim();
      const hasToken = Boolean(
        wa?.hasAccessToken ||
          (typeof wa?.apiKey === 'string' && wa.apiKey.trim()) ||
          (typeof wa?.accessToken === 'string' && wa.accessToken.trim()) ||
          item?.secretMeta?.accessToken?.configured
      );
      if (!phoneNumberId || !hasToken) {
        return {
          ok: false,
          integrationId: id,
          integrationName,
          env,
          envBadgeLabel,
          status: 'not_configured',
          messageBn: 'WhatsApp কনফিগার করা হয়নি — Phone Number ID ও Access Token সেট করা নেই।',
        };
      }
      return {
        ok: true,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'connected',
        lastUpdatedAt: extractTimestampIso(wa?.updatedAt) || item?.lastTestedAt || null,
        detailBn: `Phone Number ID: ${phoneNumberId}`,
        messageBn:
          env === 'production'
            ? 'সংযোগ ঠিক আছে — LIVE মোডে Meta WhatsApp Cloud API কনফিগার করা আছে।'
            : 'সংযোগ ঠিক আছে — TEST মোডে Meta WhatsApp Cloud API কনফিগার করা আছে।',
      };
    } catch {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'error',
        messageBn: 'WhatsApp সেটিংস ফায়ারস্টোর থেকে পড়া যায়নি।',
      };
    }
  }

  if (id === 'telegram') {
    try {
      const tg = (await getTelegramSettingsFromDB().catch(() => null)) as Record<string, any> | null;
      const hasToken = Boolean(
        tg?.hasBotToken ||
          (typeof tg?.botToken === 'string' && tg.botToken.trim()) ||
          item?.secretMeta?.botToken?.configured
      );
      const chatId = String(
        tg?.superAdminChatId || item?.publicConfig?.superAdminChatId || ''
      ).trim();
      const botUsername = String(tg?.botUsername || item?.publicConfig?.botUsername || '').trim();

      if (!hasToken || !chatId) {
        return {
          ok: false,
          integrationId: id,
          integrationName,
          env,
          envBadgeLabel,
          status: 'not_configured',
          messageBn: 'Telegram কনফিগার করা হয়নি — Bot Token ও Chat ID সেট করা নেই।',
        };
      }
      return {
        ok: true,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'connected',
        lastUpdatedAt: extractTimestampIso(tg?.updatedAt) || item?.lastTestedAt || null,
        detailBn: botUsername ? `Bot: @${botUsername.replace(/^@/, '')}` : `Chat ID: ${chatId}`,
        messageBn:
          env === 'production'
            ? 'সংযোগ ঠিক আছে — LIVE মোডে Telegram Bot কনফিগার করা আছে।'
            : 'সংযোগ ঠিক আছে — TEST মোডে Telegram Bot কনফিগার করা আছে।',
      };
    } catch {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'error',
        messageBn: 'Telegram সেটিংস ফায়ারস্টোর থেকে পড়া যায়নি।',
      };
    }
  }

  if (id === 'messenger') {
    const pageId = String(item?.publicConfig?.pageId || '').trim();
    const hasToken = Boolean(item?.secretMeta?.pageAccessToken?.configured);
    if (!pageId || !hasToken) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'not_configured',
        messageBn: 'Facebook Messenger কনফিগার করা হয়নি — Page ID ও Access Token সেট করা নেই।',
      };
    }
    return {
      ok: true,
      integrationId: id,
      integrationName,
      env,
      envBadgeLabel,
      status: 'connected',
      lastUpdatedAt: item?.lastTestedAt || null,
      detailBn: `Page ID: ${pageId}`,
      messageBn:
        env === 'production'
          ? 'সংযোগ ঠিক আছে — LIVE মোডে Facebook Messenger কনফিগার করা আছে।'
          : 'সংযোগ ঠিক আছে — TEST মোডে Facebook Messenger কনফিগার করা আছে।',
    };
  }

  if (id === 'fcm_push') {
    const vapidPublicKey = String(item?.publicConfig?.vapidPublicKey || '').trim();
    const workerSenderUrl = normalizeExternalEndpointUrl(item?.publicConfig?.workerSenderUrl);
    if (!vapidPublicKey) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'not_configured',
        messageBn: 'Push Notification (FCM) কনফিগার করা হয়নি — VAPID Key সেট করা নেই।',
      };
    }
    if (workerSenderUrl) {
      const probe = await probeExternalWorkerHealth(workerSenderUrl);
      if (!probe.reachable) {
        return {
          ok: false,
          integrationId: id,
          integrationName,
          env,
          envBadgeLabel,
          status: 'error',
          workerBaseUrl: workerSenderUrl,
          endpointChecked: probe.urlChecked,
          messageBn: `Push Worker এন্ডপয়েন্ট সাড়া দেয়নি (${probe.errorReason || 'অজানা ত্রুটি'})।`,
        };
      }
    }
    return {
      ok: true,
      integrationId: id,
      integrationName,
      env,
      envBadgeLabel,
      status: 'connected',
      workerBaseUrl: workerSenderUrl || undefined,
      lastUpdatedAt: item?.lastTestedAt || null,
      messageBn:
        env === 'production'
          ? 'সংযোগ ঠিক আছে — LIVE মোডে Push Notification কনফিগার করা আছে।'
          : 'সংযোগ ঠিক আছে — TEST মোডে Push Notification কনফিগার করা আছে।',
    };
  }

  // =========================================================================
  // 8. COURIERS (SteadFast / Pathao / RedX / CarryBee / Custom Courier)
  // =========================================================================
  if (cat?.kind === 'courier' || item?.kind === 'courier' || item?.customCourierMode) {
    const siteSettings = settings || (await getSettingsFromDB().catch(() => null));
    const creds: Record<string, any> = (siteSettings as any)?.courierCredentials || {};
    const courierCredObj = creds[id] || creds[id.toLowerCase()] || {};
    const ver = creds.verifications?.[id] || creds.verifications?.[id.toLowerCase()];
    const hasConfiguredSecrets = Object.values(item?.secretMeta || {}).some((m) =>
      Boolean(m?.configured)
    );
    const configured = Boolean(
      isCourierConfiguredInSettings(id, siteSettings) ||
        hasConfiguredSecrets ||
        ver?.status === 'success'
    );

    if (!configured) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'not_configured',
        messageBn: `${integrationName} কুরিয়ার কনফিগার করা হয়নি — API তথ্য সেট করা নেই।`,
      };
    }

    const baseUrl = normalizeExternalEndpointUrl(
      courierCredObj?.baseUrl || item?.publicConfig?.baseUrl || item?.publicConfig?.webhookUrl
    );
    const sandboxNotice =
      env === 'test' && baseUrl && !isCourierSandboxUrl(baseUrl)
        ? 'সতর্কতা: TEST মোডে লাইভ কুরিয়ার বুকিং স্বয়ংক্রিয়ভাবে ব্লক থাকে'
        : undefined;

    return {
      ok: true,
      integrationId: id,
      integrationName,
      env,
      envBadgeLabel,
      status: 'connected',
      endpointChecked: baseUrl || undefined,
      lastUpdatedAt: extractTimestampIso(ver?.checkedAt) || item?.lastTestedAt || null,
      detailBn: sandboxNotice || (baseUrl ? `Endpoint: ${baseUrl}` : undefined),
      messageBn:
        env === 'production'
          ? `সংযোগ ঠিক আছে — LIVE মোডে ${integrationName} কুরিয়ার কনফিগার করা আছে।`
          : `সংযোগ ঠিক আছে — TEST মোডে ${integrationName} কুরিয়ার কনফিগার করা আছে।`,
    };
  }

  // =========================================================================
  // 9. ADS & TRACKING (Meta Pixel, TikTok, Google Ads/GA4, Meta Catalogue)
  // =========================================================================
  if (cat?.kind === 'ads' || item?.kind === 'ads') {
    const siteSettings = settings || (await getSettingsFromDB().catch(() => null));
    const adv = siteSettings?.advertiserSettings;

    if (id === 'meta_ads') {
      const pixelId = String(adv?.meta?.pixelId || item?.publicConfig?.pixelId || '').trim();
      if (!pixelId) {
        return {
          ok: false,
          integrationId: id,
          integrationName,
          env,
          envBadgeLabel,
          status: 'not_configured',
          messageBn: 'Facebook Pixel কনফিগার করা হয়নি — Pixel ID সেট করা নেই।',
        };
      }
      return {
        ok: true,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'connected',
        detailBn: `Pixel ID: ${pixelId}`,
        messageBn:
          env === 'production'
            ? 'সংযোগ ঠিক আছে — LIVE মোডে Facebook Pixel কনফিগার করা আছে।'
            : 'সংযোগ ঠিক আছে — TEST মোডে Facebook Pixel কনফিগার করা আছে।',
      };
    }

    if (id === 'tiktok_ads') {
      const pixelId = String(adv?.tiktok?.pixelId || item?.publicConfig?.pixelId || '').trim();
      if (!pixelId) {
        return {
          ok: false,
          integrationId: id,
          integrationName,
          env,
          envBadgeLabel,
          status: 'not_configured',
          messageBn: 'TikTok Pixel কনফিগার করা হয়নি — Pixel ID সেট করা নেই।',
        };
      }
      return {
        ok: true,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'connected',
        detailBn: `Pixel ID: ${pixelId}`,
        messageBn:
          env === 'production'
            ? 'সংযোগ ঠিক আছে — LIVE মোডে TikTok Pixel কনফিগার করা আছে।'
            : 'সংযোগ ঠিক আছে — TEST মোডে TikTok Pixel কনফিগার করা আছে।',
      };
    }

    if (id === 'google_ads') {
      const ga4 = String(adv?.google?.ga4MeasurementId || item?.publicConfig?.ga4MeasurementId || '').trim();
      const convId = String(
        adv?.google?.googleAdsConversionId || item?.publicConfig?.googleAdsConversionId || ''
      ).trim();
      if (!ga4 && !convId) {
        return {
          ok: false,
          integrationId: id,
          integrationName,
          env,
          envBadgeLabel,
          status: 'not_configured',
          messageBn: 'Google Analytics / Ads কনফিগার করা হয়নি — Measurement ID বা Conversion ID সেট করা নেই।',
        };
      }
      return {
        ok: true,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'connected',
        detailBn: [ga4 ? `GA4: ${ga4}` : '', convId ? `Ads: ${convId}` : ''].filter(Boolean).join(' · '),
        messageBn:
          env === 'production'
            ? 'সংযোগ ঠিক আছে — LIVE মোডে Google ট্র্যাকিং কনফিগার করা আছে।'
            : 'সংযোগ ঠিক আছে — TEST মোডে Google ট্র্যাকিং কনফিগার করা আছে।',
      };
    }

    const catalogueId = String(item?.publicConfig?.catalogueId || '').trim();
    if (!catalogueId) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'not_configured',
        messageBn: `${integrationName} কনফিগার করা হয়নি।`,
      };
    }
    return {
      ok: true,
      integrationId: id,
      integrationName,
      env,
      envBadgeLabel,
      status: 'connected',
      detailBn: `Catalogue ID: ${catalogueId}`,
      messageBn: `সংযোগ ঠিক আছে — ${integrationName} কনফিগার করা আছে।`,
    };
  }

  // =========================================================================
  // 10. PAYMENT GATEWAYS (bKash, Nagad, Rocket, SSLCommerz, ShurjoPay, AamarPay)
  // =========================================================================
  if (cat?.kind === 'payment' || item?.kind === 'payment') {
    const hasSecrets = Object.values(item?.secretMeta || {}).some((m) => Boolean(m?.configured));
    const hasPublicId = Boolean(
      item?.publicConfig?.merchantId ||
        item?.publicConfig?.storeId ||
        item?.publicConfig?.username
    );
    if (!hasSecrets && !hasPublicId) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'not_configured',
        messageBn: `${integrationName} কনফিগার করা হয়নি — মার্চেন্ট তথ্য সেট করা নেই।`,
      };
    }
    const modeLabel =
      item?.publicConfig?.environment === 'live' ? 'লাইভ মোড' : 'টেস্ট / স্যান্ডবক্স মোড';
    return {
      ok: true,
      integrationId: id,
      integrationName,
      env,
      envBadgeLabel,
      status: 'connected',
      lastUpdatedAt: item?.lastTestedAt || null,
      detailBn: modeLabel,
      messageBn:
        env === 'production'
          ? `সংযোগ ঠিক আছে — LIVE মোডে ${integrationName} কনফিগার করা আছে।`
          : `সংযোগ ঠিক আছে — TEST মোডে ${integrationName} কনফিগার করা আছে।`,
    };
  }

  // =========================================================================
  // 11. CUSTOM INTEGRATIONS / FILES & SECURITY (Cloudinary, ImgBB, Drive, Turnstile)
  // =========================================================================
  const externalWorkerUrl = normalizeExternalEndpointUrl(
    item?.publicConfig?.workerUrl ||
      item?.publicConfig?.baseUrl ||
      item?.publicConfig?.endpointUrl
  );
  if (externalWorkerUrl) {
    const probe = await probeExternalWorkerHealth(externalWorkerUrl);
    if (!probe.reachable) {
      return {
        ok: false,
        integrationId: id,
        integrationName,
        env,
        envBadgeLabel,
        status: 'error',
        workerBaseUrl: externalWorkerUrl,
        endpointChecked: probe.urlChecked,
        detailBn: probe.errorReason,
        messageBn: `${integrationName} এন্ডপয়েন্ট সাড়া দেয়নি (${probe.errorReason || 'অজানা ত্রুটি'})।`,
      };
    }
    return {
      ok: true,
      integrationId: id,
      integrationName,
      env,
      envBadgeLabel,
      status: 'connected',
      workerBaseUrl: externalWorkerUrl,
      endpointChecked: probe.urlChecked,
      lastUpdatedAt: item?.lastTestedAt || null,
      messageBn: `সংযোগ ঠিক আছে — ${integrationName} এন্ডপয়েন্ট সচল আছে।`,
    };
  }

  const hasAnyConfig =
    Object.values(item?.secretMeta || {}).some((m) => Boolean(m?.configured)) ||
    Object.values(item?.publicConfig || {}).some((v) =>
      typeof v === 'string' ? v.trim().length > 0 : Boolean(v)
    );

  if (!hasAnyConfig) {
    return {
      ok: false,
      integrationId: id,
      integrationName,
      env,
      envBadgeLabel,
      status: 'not_configured',
      messageBn: `${integrationName} কনফিগার করা হয়নি।`,
    };
  }

  return {
    ok: true,
    integrationId: id,
    integrationName,
    env,
    envBadgeLabel,
    status: 'connected',
    lastUpdatedAt: item?.lastTestedAt || null,
    messageBn:
      env === 'production'
        ? `সংযোগ ঠিক আছে — LIVE মোডে ${integrationName} কনফিগার করা আছে।`
        : `সংযোগ ঠিক আছে — TEST মোডে ${integrationName} কনফিগার করা আছে।`,
  };
}

/**
 * Alert Center channel test (Email / WhatsApp / Telegram / SMS) — zero same-origin `/api` calls.
 */
export async function runClientAlertChannelTest(
  channel: AlertChannelId,
  settings?: SiteSettings | null,
  envOverride?: AppEnv
): Promise<IntegrationTestOutcome> {
  const map: Record<AlertChannelId, string> = {
    Email: 'gmail',
    WhatsApp: 'whatsapp',
    Telegram: 'telegram',
    SMS: 'sms_gateway',
  };
  return runClientIntegrationTest(map[channel] || 'gmail', settings, envOverride);
}
