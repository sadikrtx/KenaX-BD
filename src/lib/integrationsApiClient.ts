import { useEffect, useState } from 'react';
import { buildStaffAuthHeaders } from './firebase.ts';
import { APP_ENV } from './appEnv.ts';
import {
  runClientAlertChannelTest,
  runClientIntegrationTest,
} from './integrationHealthTester.ts';
import type { PayVerifyMethodKey, PayVerifyPublicSyncState } from '../utils/payverifySyncHelper.ts';
import type {
  AlertChannelId,
  AlertChannelPublicState,
  AlertWarningEntry,
  CustomConnectionType,
  CustomCourierEntry,
  CustomIntegrationEntry,
  CustomPermissionFolderDef,
  CustomPermissionItemDef,
  CustomPermissionSectionDef,
  IntegrationActionOption,
  IntegrationKind,
  IntegrationPermissionFolderDef,
  IntegrationPublicState,
  ManualCourierEntry,
  PermissionEnforcementState,
} from './integrationCatalogue.ts';

export const INTEGRATIONS_UPDATED_EVENT = 'kenax_integrations_updated';
export const PERMISSIONS_UPDATED_EVENT = 'kenax_permissions_updated';

export function dispatchIntegrationsUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(INTEGRATIONS_UPDATED_EVENT));
  }
}

export interface GatedTabsSnapshot {
  ok: boolean;
  gatedTabs: {
    chatBot: boolean;
    whatsapp: boolean;
    telegram: boolean;
    sms: boolean;
    gmail: boolean;
    resend?: boolean;
    metaAds?: boolean;
    tiktokAds?: boolean;
    googleAds?: boolean;
    turnstile?: boolean;
  };
  customCouriers: Array<{
    id: string;
    name: string;
    mode: 'api_key' | 'client_credentials' | 'webhook';
    status: string;
    disconnected: boolean;
  }>;
  manualCouriers: ManualCourierEntry[];
}

export interface IntegrationsHubSnapshot {
  ok: boolean;
  integrations: IntegrationPublicState[];
  customCouriers: CustomCourierEntry[];
  manualCouriers: ManualCourierEntry[];
  alertWarnings: AlertWarningEntry[];
  gatedTabs: GatedTabsSnapshot['gatedTabs'];
  museWorkerSnippet: string;
}

export interface IntegrationsSummaryResponse {
  ok: boolean;
  integrations: Array<{
    id: string;
    name: string;
    kind: IntegrationKind;
    status: string;
    disconnected: boolean;
    publicConfig: Record<string, any>;
    secretMeta: Record<string, { configured: boolean; last4: string; updatedAt?: string }>;
    extraMetrics?: Record<string, any>;
  }>;
  customCouriers: CustomCourierEntry[];
  manualCouriers: ManualCourierEntry[];
}

export interface ConnectorActionResponse {
  ok: boolean;
  tested?: boolean;
  error?: string;
  ownerAction?: string | null;
  syncedCount?: number;
  campaignId?: string;
  result?: {
    ok: boolean;
    status: string;
    messageBn: string;
    httpStatus?: number;
    extraMetrics?: Record<string, any>;
  };
  snapshot?: Omit<IntegrationsHubSnapshot, 'ok' | 'museWorkerSnippet'>;
}

export function isJsonApiResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return ct.toLowerCase().includes('application/json');
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const authHeaders = await buildStaffAuthHeaders({});
  const res = await fetch(path, {
    ...init,
    headers: {
      'X-App-Env': APP_ENV,
      ...authHeaders,
      ...(init.headers || {}),
    },
  });
  if (!isJsonApiResponse(res)) {
    if (res.status >= 200 && res.status < 300) {
      throw new Error(
        `API রাউটটি এই সার্ভারে JSON পাঠায়নি (${path}) — ব্যাকএন্ড API এন্ডপয়েন্ট কনফিগার বা চালু নেই।`
      );
    }
    throw new Error(`API অনুরোধ ব্যর্থ হয়েছে (HTTP ${res.status})`);
  }
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok && !('tested' in data)) {
    throw new Error(data?.error || data?.messageBn || `অনুরোধ ব্যর্থ হয়েছে (HTTP ${res.status})`);
  }
  return data as T;
}

export async function fetchIntegrationsHub(): Promise<IntegrationsHubSnapshot> {
  return apiRequest<IntegrationsHubSnapshot>('/api/admin/integrations');
}

export async function fetchIntegrationsSummary(): Promise<IntegrationsSummaryResponse> {
  return apiRequest<IntegrationsSummaryResponse>('/api/admin/integrations/summary');
}

export async function fetchGatedTabs(): Promise<GatedTabsSnapshot> {
  return apiRequest<GatedTabsSnapshot>('/api/integrations/gated-tabs');
}

export async function connectIntegration(
  id: string,
  publicConfig: Record<string, any>,
  secrets: Record<string, string>
): Promise<ConnectorActionResponse> {
  const res = await apiRequest<ConnectorActionResponse>(
    `/api/admin/integrations/${encodeURIComponent(id)}/connect`,
    {
      method: 'POST',
      body: JSON.stringify({ publicConfig, secrets }),
    }
  );
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function testIntegration(
  id: string,
  _override?: { publicConfig?: Record<string, any>; secrets?: Record<string, string> }
): Promise<ConnectorActionResponse> {
  const outcome = await runClientIntegrationTest(id);
  dispatchIntegrationsUpdated();
  return {
    ok: outcome.ok,
    tested: true,
    error: outcome.ok ? undefined : outcome.messageBn,
    result: {
      ok: outcome.ok,
      status: outcome.status,
      messageBn: outcome.messageBn,
      extraMetrics: {
        env: outcome.env,
        envBadgeLabel: outcome.envBadgeLabel,
        workerBaseUrl: outcome.workerBaseUrl,
        permissionsOnCount: outcome.permissionsOnCount,
        permissionsOffCount: outcome.permissionsOffCount,
        permissionsTotalCount: outcome.permissionsTotalCount,
        lastUpdatedAt: outcome.lastUpdatedAt,
        endpointChecked: outcome.endpointChecked,
        detailBn: outcome.detailBn,
      },
    },
  };
}

export async function disconnectIntegration(id: string): Promise<ConnectorActionResponse> {
  const res = await apiRequest<ConnectorActionResponse>(
    `/api/admin/integrations/${encodeURIComponent(id)}/disconnect`,
    { method: 'POST', body: JSON.stringify({}) }
  );
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function reconnectIntegration(id: string): Promise<ConnectorActionResponse> {
  const res = await apiRequest<ConnectorActionResponse>(
    `/api/admin/integrations/${encodeURIComponent(id)}/reconnect`,
    { method: 'POST', body: JSON.stringify({}) }
  );
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function replaceIntegrationKey(
  id: string,
  secrets: Record<string, string>
): Promise<ConnectorActionResponse> {
  const res = await apiRequest<ConnectorActionResponse>(
    `/api/admin/integrations/${encodeURIComponent(id)}/replace-key`,
    {
      method: 'POST',
      body: JSON.stringify({ secrets }),
    }
  );
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function revokeIntegrationKey(id: string): Promise<ConnectorActionResponse> {
  const res = await apiRequest<ConnectorActionResponse>(
    `/api/admin/integrations/${encodeURIComponent(id)}/revoke-key`,
    { method: 'DELETE' }
  );
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function saveMetaCapiToken(
  token: string,
  pixelId?: string
): Promise<{
  ok: boolean;
  configured?: boolean;
  last4?: string;
  verified?: boolean;
  status?: string;
  messageBn?: string;
  error?: string;
}> {
  const res = await apiRequest<{
    ok: boolean;
    configured?: boolean;
    last4?: string;
    verified?: boolean;
    status?: string;
    messageBn?: string;
    error?: string;
  }>('/api/admin/integrations/meta_ads/capi-token', {
    method: 'POST',
    body: JSON.stringify({ token, pixelId }),
  });
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function addCustomCourier(
  payload:
    | { entryType: 'manual'; name: string; phone: string; hubAddress: string }
    | {
        mode: 'api_key' | 'client_credentials' | 'webhook';
        name: string;
        baseUrl?: string;
        webhookUrl?: string;
        clientId?: string;
        apiKey?: string;
        clientSecret?: string;
        webhookSecret?: string;
      }
): Promise<ConnectorActionResponse> {
  const res = await apiRequest<ConnectorActionResponse>('/api/admin/couriers/custom', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function deleteManualCourier(id: string): Promise<{ ok: boolean }> {
  const res = await apiRequest<{ ok: boolean }>(`/api/admin/couriers/manual/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function createCustomIntegration(payload: {
  name: string;
  kind: IntegrationKind;
  connectionType: CustomConnectionType;
  publicConfig: Record<string, any>;
  secrets: Record<string, string>;
}): Promise<ConnectorActionResponse & { integration?: CustomIntegrationEntry }> {
  const res = await apiRequest<ConnectorActionResponse & { integration?: CustomIntegrationEntry }>(
    '/api/admin/integrations/custom',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function deleteCustomIntegration(id: string): Promise<ConnectorActionResponse> {
  const res = await apiRequest<ConnectorActionResponse>(
    `/api/admin/integrations/custom/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function syncMailchimpSubscribers(): Promise<ConnectorActionResponse> {
  const res = await apiRequest<ConnectorActionResponse>('/api/admin/integrations/mailchimp/sync', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function sendMailchimpBulkOffer(payload: {
  subject: string;
  html: string;
  replyTo?: string;
  fromName?: string;
  confirmed: boolean;
}): Promise<ConnectorActionResponse> {
  const res = await apiRequest<ConnectorActionResponse>(
    '/api/admin/integrations/mailchimp/send-offer',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function fetchAlertWarnings(): Promise<{ ok: boolean; warnings: AlertWarningEntry[] }> {
  return apiRequest<{ ok: boolean; warnings: AlertWarningEntry[] }>('/api/admin/alert-warnings');
}

export async function resolveAlertWarning(
  id: string
): Promise<{ ok: boolean; warnings: AlertWarningEntry[] }> {
  return apiRequest<{ ok: boolean; warnings: AlertWarningEntry[] }>(
    `/api/admin/alert-warnings/${encodeURIComponent(id)}/resolve`,
    { method: 'POST', body: JSON.stringify({}) }
  );
}

export async function deleteAlertWarning(
  id: string
): Promise<{ ok: boolean; warnings: AlertWarningEntry[] }> {
  return apiRequest<{ ok: boolean; warnings: AlertWarningEntry[] }>(
    `/api/admin/alert-warnings/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}

// =========================================================================
// PART 2 — PER-INTEGRATION PERMISSIONS API (Folders + Custom Creation)
// =========================================================================
export function dispatchPermissionsUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PERMISSIONS_UPDATED_EVENT));
  }
}

export async function fetchPermissionsOverview(): Promise<{
  ok: boolean;
  customSections: CustomPermissionSectionDef[];
  customFoldersBySection: Record<string, CustomPermissionFolderDef[]>;
  customItemsBySection: Record<string, CustomPermissionItemDef[]>;
  actionCatalogue: IntegrationActionOption[];
}> {
  return apiRequest('/api/admin/permissions/overview');
}

export async function createCustomPermissionSection(payload: {
  nameBn: string;
  iconKey?: string;
  linkedIntegrationId?: string;
}): Promise<{
  ok: boolean;
  section: CustomPermissionSectionDef;
  customSections: CustomPermissionSectionDef[];
}> {
  const res = await apiRequest<{
    ok: boolean;
    section: CustomPermissionSectionDef;
    customSections: CustomPermissionSectionDef[];
  }>('/api/admin/permissions/custom-sections', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) dispatchPermissionsUpdated();
  return res;
}

export async function deleteCustomPermissionSection(sectionId: string): Promise<{
  ok: boolean;
  customSections: CustomPermissionSectionDef[];
}> {
  const res = await apiRequest<{
    ok: boolean;
    customSections: CustomPermissionSectionDef[];
  }>(`/api/admin/permissions/custom-sections/${encodeURIComponent(sectionId)}`, {
    method: 'DELETE',
  });
  if (res.ok) dispatchPermissionsUpdated();
  return res;
}

export async function fetchIntegrationPermissions(id: string): Promise<{
  ok: boolean;
  integrationId: string;
  permissions: Record<string, boolean>;
  derivedFolders?: IntegrationPermissionFolderDef[];
  customFolders?: CustomPermissionFolderDef[];
  customItems?: CustomPermissionItemDef[];
  enforcementState: PermissionEnforcementState;
}> {
  return apiRequest(`/api/admin/integrations/${encodeURIComponent(id)}/permissions`);
}

export async function updateIntegrationPermissions(
  id: string,
  permissions: Record<string, boolean>
): Promise<{
  ok: boolean;
  integrationId: string;
  permissions: Record<string, boolean>;
  customFolders?: CustomPermissionFolderDef[];
  customItems?: CustomPermissionItemDef[];
}> {
  const res = await apiRequest<{
    ok: boolean;
    integrationId: string;
    permissions: Record<string, boolean>;
    customFolders?: CustomPermissionFolderDef[];
    customItems?: CustomPermissionItemDef[];
  }>(`/api/admin/integrations/${encodeURIComponent(id)}/permissions`, {
    method: 'PUT',
    body: JSON.stringify({ permissions }),
  });
  if (res.ok) dispatchPermissionsUpdated();
  return res;
}

export async function createCustomPermissionFolder(
  sectionId: string,
  payload: { labelBn: string; iconName?: string }
): Promise<{
  ok: boolean;
  folder: CustomPermissionFolderDef;
  customFolders: CustomPermissionFolderDef[];
  customItems: CustomPermissionItemDef[];
}> {
  const res = await apiRequest<{
    ok: boolean;
    folder: CustomPermissionFolderDef;
    customFolders: CustomPermissionFolderDef[];
    customItems: CustomPermissionItemDef[];
  }>(`/api/admin/integrations/${encodeURIComponent(sectionId)}/permissions/folders`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) dispatchPermissionsUpdated();
  return res;
}

export async function deleteCustomPermissionFolder(
  sectionId: string,
  folderId: string
): Promise<{
  ok: boolean;
  permissions: Record<string, boolean>;
  customFolders: CustomPermissionFolderDef[];
  customItems: CustomPermissionItemDef[];
}> {
  const res = await apiRequest<{
    ok: boolean;
    permissions: Record<string, boolean>;
    customFolders: CustomPermissionFolderDef[];
    customItems: CustomPermissionItemDef[];
  }>(
    `/api/admin/integrations/${encodeURIComponent(sectionId)}/permissions/folders/${encodeURIComponent(folderId)}`,
    { method: 'DELETE' }
  );
  if (res.ok) dispatchPermissionsUpdated();
  return res;
}

export async function createCustomPermissionItem(
  sectionId: string,
  payload: {
    labelBn: string;
    folderId?: string;
    newFolderName?: string;
    targetIntegrationId: string;
    targetActionKey: string;
    enabled?: boolean;
  }
): Promise<{
  ok: boolean;
  item: CustomPermissionItemDef;
  permissions: Record<string, boolean>;
  customFolders: CustomPermissionFolderDef[];
  customItems: CustomPermissionItemDef[];
}> {
  const res = await apiRequest<{
    ok: boolean;
    item: CustomPermissionItemDef;
    permissions: Record<string, boolean>;
    customFolders: CustomPermissionFolderDef[];
    customItems: CustomPermissionItemDef[];
  }>(`/api/admin/integrations/${encodeURIComponent(sectionId)}/permissions/custom`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) dispatchPermissionsUpdated();
  return res;
}

export async function deleteCustomPermissionItem(
  sectionId: string,
  permId: string
): Promise<{
  ok: boolean;
  permissions: Record<string, boolean>;
  customFolders: CustomPermissionFolderDef[];
  customItems: CustomPermissionItemDef[];
}> {
  const res = await apiRequest<{
    ok: boolean;
    permissions: Record<string, boolean>;
    customFolders: CustomPermissionFolderDef[];
    customItems: CustomPermissionItemDef[];
  }>(
    `/api/admin/integrations/${encodeURIComponent(sectionId)}/permissions/custom/${encodeURIComponent(permId)}`,
    { method: 'DELETE' }
  );
  if (res.ok) dispatchPermissionsUpdated();
  return res;
}

// =========================================================================
// PART 3 — ALERT CENTER MULTI-CHANNEL API
// =========================================================================
export async function fetchAlertChannels(): Promise<{
  ok: boolean;
  channels: AlertChannelPublicState[];
  whatsappWorkerSnippet: string;
}> {
  return apiRequest('/api/admin/alert-channels');
}

export async function configureAlertChannel(
  channel: AlertChannelId,
  payload: {
    publicConfig?: Record<string, any>;
    secrets?: Record<string, string>;
    enabled?: boolean;
  }
): Promise<{ ok: boolean; channels: AlertChannelPublicState[] }> {
  return apiRequest(`/api/admin/alert-channels/${encodeURIComponent(channel)}/configure`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function toggleAlertChannel(
  channel: AlertChannelId,
  enabled: boolean
): Promise<{ ok: boolean; channels: AlertChannelPublicState[]; error?: string }> {
  return apiRequest(`/api/admin/alert-channels/${encodeURIComponent(channel)}/toggle`, {
    method: 'POST',
    body: JSON.stringify({ enabled }),
  });
}

export async function testAlertChannel(
  channel: AlertChannelId,
  _recipient?: string
): Promise<{
  ok: boolean;
  tested?: boolean;
  result?: { ok: boolean; messageBn: string; detail?: string; ownerAction?: string | null };
  channels?: AlertChannelPublicState[];
  warnings?: AlertWarningEntry[];
  error?: string;
}> {
  const outcome = await runClientAlertChannelTest(channel);
  return {
    ok: outcome.ok,
    tested: true,
    error: outcome.ok ? undefined : outcome.messageBn,
    result: {
      ok: outcome.ok,
      messageBn: outcome.messageBn,
      detail: outcome.detailBn,
    },
  };
}

export async function dispatchAlertRule(payload: {
  ruleName: string;
  eventType: string;
  channels: AlertChannelId[];
  recipients?: Partial<Record<AlertChannelId, string>>;
}): Promise<{
  ok: boolean;
  partial?: boolean;
  deliveries: Array<{ channel: AlertChannelId; ok: boolean; messageBn: string }>;
  warnings?: AlertWarningEntry[];
}> {
  return apiRequest('/api/admin/alert-rules/dispatch', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// =========================================================================
// STEADFAST WEBHOOK LOGS & SAMPLE TEST EVENT (§2 — NO TOKEN ROTATION)
// =========================================================================
export interface SteadfastWebhookLogEntry {
  id: string;
  consignment_id: string;
  invoice: string;
  status: string;
  eventType: string;
  httpStatus: number;
  phone: string;
  amount: number;
  note: string;
  ownerAction?: string | null;
  isSample?: boolean;
  timestamp: string;
}

export async function fetchSteadfastWebhookLogs(): Promise<{
  success: boolean;
  total: number;
  webhookSecretConfigured?: boolean;
  webhookSecretLast4?: string;
  ownerAction?: string | null;
  logs: SteadfastWebhookLogEntry[];
}> {
  return apiRequest('/api/courier/webhook-logs');
}

export async function triggerSteadfastWebhookTest(payload: {
  consignment_id?: string;
  invoice?: string;
  status?: string;
  testSecret?: string;
} = {}): Promise<{
  success: boolean;
  httpStatus: number;
  webhookSecretConfigured?: boolean;
  webhookSecretLast4?: string;
  ownerAction?: string | null;
  message: string;
  event: SteadfastWebhookLogEntry;
}> {
  const authHeaders = await buildStaffAuthHeaders({});
  const res = await fetch('/api/courier/webhook-test', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(payload),
  });
  return res.json().catch(() => ({
    success: false,
    httpStatus: res.status,
    message: `টেস্ট ইভেন্ট ব্যর্থ হয়েছে (HTTP ${res.status})`,
    event: {
      id: `err_${Date.now()}`,
      consignment_id: 'N/A',
      invoice: 'N/A',
      status: 'error',
      eventType: 'error',
      httpStatus: res.status,
      phone: 'N/A',
      amount: 0,
      note: `HTTP ${res.status}`,
      timestamp: new Date().toISOString(),
    },
  }));
}

// =========================================================================
// XADIK AI STORE CONNECT & STOREFRONT WIDGET API
// =========================================================================
export async function revealXadikIntegrationKey(): Promise<{
  ok: boolean;
  apiKey?: string;
  error?: string;
  messageBn?: string;
}> {
  return apiRequest('/api/admin/integrations/xadik_ai/reveal-key', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function issueXadikIntegrationKey(): Promise<{
  ok: boolean;
  apiKey?: string;
  keyMeta?: { configured: boolean; last4: string; revealable: boolean };
  snapshot?: Omit<IntegrationsHubSnapshot, 'ok' | 'museWorkerSnippet'>;
}> {
  const res = await apiRequest<{
    ok: boolean;
    apiKey?: string;
    keyMeta?: { configured: boolean; last4: string; revealable: boolean };
    snapshot?: Omit<IntegrationsHubSnapshot, 'ok' | 'museWorkerSnippet'>;
  }>('/api/admin/integrations/xadik_ai/issue-key', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function updateXadikWidgetConfig(payload: {
  widgetId: string;
  widgetEnabled: boolean;
}): Promise<ConnectorActionResponse> {
  const res = await apiRequest<ConnectorActionResponse>(
    '/api/admin/integrations/xadik_ai/widget',
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function fetchStorefrontXadikWidgetConfig(): Promise<{
  ok: boolean;
  enabled: boolean;
  widgetId: string;
}> {
  const res = await fetch('/api/storefront/xadik-widget', {
    method: 'GET',
    cache: 'no-store',
  });
  if (!res.ok) {
    return { ok: false, enabled: false, widgetId: '' };
  }
  const data = await res.json().catch(() => null);
  return {
    ok: Boolean(data?.ok),
    enabled: Boolean(data?.enabled),
    widgetId: typeof data?.widgetId === 'string' ? data.widgetId : '',
  };
}

// =========================================================================
// PAYVERIFY NUMBER SYNC & CHECKOUT PAYMENT SESSION API
// =========================================================================

const PUBLIC_PAYVERIFY_CLIENT_CACHE_TTL_MS = 45_000;
let cachedPublicPayverify: { state: PayVerifyPublicSyncState; fetchedAt: number } | null = null;
let inflightPublicPayverify: Promise<PayVerifyPublicSyncState | null> | null = null;

export function invalidatePublicPayVerifyCache(): void {
  cachedPublicPayverify = null;
}

export async function fetchAdminPayVerifySyncState(
  useCached = false
): Promise<PayVerifyPublicSyncState> {
  const res = await apiRequest<PayVerifyPublicSyncState>(
    `/api/admin/payverify/sync-state${useCached ? '?cached=1' : ''}`
  );
  cachedPublicPayverify = { state: res, fetchedAt: Date.now() };
  return res;
}

export async function syncAdminPayVerifyNow(): Promise<PayVerifyPublicSyncState> {
  const res = await apiRequest<PayVerifyPublicSyncState>('/api/admin/payverify/sync', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  cachedPublicPayverify = { state: res, fetchedAt: Date.now() };
  dispatchIntegrationsUpdated();
  return res;
}

export async function fetchPublicPayVerifyNumbers(
  forceRefresh = false
): Promise<PayVerifyPublicSyncState | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;

  if (
    !forceRefresh &&
    cachedPublicPayverify &&
    Date.now() - cachedPublicPayverify.fetchedAt < PUBLIC_PAYVERIFY_CLIENT_CACHE_TTL_MS
  ) {
    return cachedPublicPayverify.state;
  }

  if (!forceRefresh && inflightPublicPayverify) {
    return inflightPublicPayverify;
  }

  inflightPublicPayverify = fetch('/api/public/payverify-numbers', {
    method: 'GET',
    headers: { Accept: 'application/json', 'X-App-Env': APP_ENV },
    cache: 'no-store',
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json().catch(() => null)) as PayVerifyPublicSyncState | null;
      if (!json?.ok) return null;
      const normalized: PayVerifyPublicSyncState = {
        ok: true,
        connected: Boolean(json.connected),
        stale: Boolean(json.stale),
        storeName: String(json.storeName || ''),
        accountUrl: '',
        methods: json.methods && typeof json.methods === 'object' ? json.methods : {},
        emptyMethods: Array.isArray(json.emptyMethods) ? json.emptyMethods : [],
        lastSyncedAt: json.lastSyncedAt || null,
        errorMessageBn: json.errorMessageBn || null,
      };
      cachedPublicPayverify = { state: normalized, fetchedAt: Date.now() };
      return normalized;
    })
    .catch(() => null)
    .finally(() => {
      inflightPublicPayverify = null;
    });

  return inflightPublicPayverify;
}

export function usePayVerifyPublicNumbers(): {
  payverifyState: PayVerifyPublicSyncState | null;
  refreshPayVerifyNumbers: () => Promise<PayVerifyPublicSyncState | null>;
} {
  const [payverifyState, setPayverifyState] = useState<PayVerifyPublicSyncState | null>(
    () => cachedPublicPayverify?.state ?? null
  );

  useEffect(() => {
    let active = true;
    fetchPublicPayVerifyNumbers().then((st) => {
      if (active && st) setPayverifyState(st);
    });
    const onUpdated = () => {
      invalidatePublicPayVerifyCache();
      fetchPublicPayVerifyNumbers(true).then((st) => {
        if (active && st) setPayverifyState(st);
      });
    };
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, onUpdated);
    };
  }, []);

  const refreshPayVerifyNumbers = async () => {
    const st = await fetchPublicPayVerifyNumbers(true);
    if (st) setPayverifyState(st);
    return st;
  };

  return { payverifyState, refreshPayVerifyNumbers };
}

export interface PayVerifyCheckoutSessionResponse {
  ok: boolean;
  sessionId: string;
  method: PayVerifyMethodKey;
  methodName: string;
  receivingNumber: string;
  accountType: string;
  txType: string;
  amount: number;
  storeName: string;
  lastSyncedAt: string | null;
  createdAt: string;
}

export async function createPayVerifyCheckoutSession(payload: {
  method: PayVerifyMethodKey;
  methodName?: string;
  accountType?: string;
  txType?: string;
  amount: number;
  customerPhone?: string;
  snapshotReceivingNumber?: string;
  sessionId?: string;
}): Promise<PayVerifyCheckoutSessionResponse> {
  const res = await fetch('/api/public/payverify/create-payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-App-Env': APP_ENV },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'PayVerify পেমেন্ট সেশন তৈরি করা যায়নি।');
  }
  return data as PayVerifyCheckoutSessionResponse;
}

export async function verifyPayVerifyCheckoutPayment(payload: {
  sessionId?: string;
  method: PayVerifyMethodKey;
  receivingNumber?: string;
  senderMobile: string;
  transactionId: string;
  amount: number;
}): Promise<{
  ok: boolean;
  verified?: boolean;
  pendingVerification?: boolean;
  rejected?: boolean;
  receivingNumber?: string;
  sessionId?: string;
  messageBn?: string;
}> {
  const res = await fetch('/api/public/payverify/verify-payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-App-Env': APP_ENV },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({ ok: false, messageBn: `HTTP ${res.status}` }));
  return data;
}

