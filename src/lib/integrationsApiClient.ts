import { useEffect, useState } from 'react';
import { buildStaffAuthHeaders } from './firebase.ts';
import { APP_ENV, buildBackendApiUrl, getEnvStorageKey, resolveCurrentAppEnv } from './appEnv.ts';
import {
  runClientAlertChannelTest,
  runClientIntegrationTest,
} from './integrationHealthTester.ts';
import type { PayVerifyCheckoutMode, PayVerifyMethodKey, PayVerifyPublicSyncState } from '../utils/payverifySyncHelper.ts';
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

const META_CAPI_BADGE_STORAGE_KEY = getEnvStorageKey('kenax_meta_capi_badge_meta');

export interface CachedMetaCapiBadge {
  configured: boolean;
  last4: string;
  status: string;
  verified?: boolean;
  updatedAt?: string;
}

export function getCachedMetaCapiBadge(): CachedMetaCapiBadge | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(META_CAPI_BADGE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.configured) return null;
    return {
      configured: true,
      last4: String(parsed.last4 || ''),
      status: String(parsed.status || 'partial'),
      verified: Boolean(parsed.verified),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return null;
  }
}

export function setCachedMetaCapiBadge(meta: CachedMetaCapiBadge | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!meta || !meta.configured) {
      window.localStorage.removeItem(META_CAPI_BADGE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        META_CAPI_BADGE_STORAGE_KEY,
        JSON.stringify({
          configured: true,
          last4: String(meta.last4 || '').slice(-4),
          status: String(meta.status || 'partial'),
          verified: Boolean(meta.verified),
          updatedAt: meta.updatedAt || new Date().toISOString(),
        })
      );
    }
  } catch {}
}

export function isJsonApiResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return ct.toLowerCase().includes('application/json');
}

async function buildWorkerSafeHeaders(extra: HeadersInit = {}, forceRefresh = false): Promise<Record<string, string>> {
  const staffHeaders = await buildStaffAuthHeaders({}, forceRefresh);
  const out: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (staffHeaders.Authorization) {
    out.Authorization = staffHeaders.Authorization;
  }
  if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
    for (const [k, v] of Object.entries(extra as Record<string, string>)) {
      if (k.toLowerCase() === 'x-app-env') continue;
      if (v !== undefined && v !== null) out[k] = String(v);
    }
  }
  return out;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const targetUrl = buildBackendApiUrl(path, resolveCurrentAppEnv());
  let headers = await buildWorkerSafeHeaders(init.headers || {});
  let res = await fetch(targetUrl, { ...init, headers });
  if (res.status === 401) {
    // Admin token may be expired/stale: force-refresh Firebase ID token once and retry.
    // First attempt failed auth before any side effect, so retrying is safe.
    const retryHeaders = await buildWorkerSafeHeaders(init.headers || {}, true);
    if (retryHeaders.Authorization && retryHeaders.Authorization !== headers.Authorization) {
      headers = retryHeaders;
      res = await fetch(targetUrl, { ...init, headers });
    }
  }
  if (!isJsonApiResponse(res)) {
    if (res.status >= 200 && res.status < 300) {
      throw new Error(
        `API রাউটটি এই সার্ভারে JSON পাঠায়নি (${targetUrl}) — ব্যাকএন্ড API এন্ডপয়েন্ট কনফিগার বা চালু নেই।`
      );
    }
    throw new Error(`API অনুরোধ ব্যর্থ হয়েছে (HTTP ${res.status})`);
  }
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (res.status === 401 && data && (data.error === 'unauthorized' || data.error === 'Unauthorized')) {
    data.error = 'Admin session মেয়াদ শেষ — আবার login করে চেষ্টা করুন।';
  }
  if (!res.ok && !('tested' in data)) {
    throw new Error(data?.error || data?.messageBn || `অনুরোধ ব্যর্থ হয়েছে (HTTP ${res.status})`);
  }
  return data as T;
}

export interface SendxStatusResponse {
  ok: boolean;
  connected: boolean;
  status: string;
  isSandbox: boolean;
  remainingSms: number | null;
  lastBalanceBdt: number | null;
  planName: string;
  gatewayOnline: boolean | null;
  last4: string;
  baseUrl: string;
}

export async function fetchSendxStatus(): Promise<SendxStatusResponse> {
  return apiRequest<SendxStatusResponse>('/api/admin/sendx/status');
}

export async function sendSendxTestSms(to: string, message: string): Promise<any> {
  return apiRequest<any>('/api/admin/sendx/test-sms', { method: 'POST', body: JSON.stringify({ to, message }) });
}

export async function fetchIntegrationsHub(): Promise<IntegrationsHubSnapshot> {
  return apiRequest<IntegrationsHubSnapshot>('/api/admin/integrations');
}

export async function fetchIntegrationsSummary(): Promise<IntegrationsSummaryResponse> {
  const res = await apiRequest<IntegrationsSummaryResponse>('/api/admin/integrations/summary');
  // Anti auto-disconnect: transient summary must not downgrade a known
  // connected integration; only explicit disconnected flag/status does.
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('kenax_integrations_public_snapshot_v1') : null;
    const prev = raw ? JSON.parse(raw)?.integrations : null;
    if (Array.isArray(prev) && Array.isArray((res as any)?.integrations)) {
      const prevById = new Map(prev.filter((i: any) => i?.id).map((i: any) => [i.id, i]));
      (res as any).integrations = (res as any).integrations.map((n: any) => {
        const p0 = prevById.get(n.id);
        const explicit = Boolean(n.disconnected) || String(n.status || '').toLowerCase() === 'disconnected';
        if (!p0 || p0.disconnected || p0.status !== 'connected' || explicit || n.status === 'connected') return n;
        const secretMeta: Record<string, any> = { ...(n.secretMeta || {}) };
        for (const [k, v] of Object.entries(p0.secretMeta || {})) if ((v as any)?.configured && !secretMeta[k]?.configured) secretMeta[k] = v;
        return { ...n, status: 'connected', disconnected: false, secretMeta, publicConfig: { ...(p0.publicConfig || {}), ...(n.publicConfig || {}) } };
      });
    }
  } catch {}
  return res;
}

export async function fetchGatedTabs(): Promise<GatedTabsSnapshot> {
  return apiRequest<GatedTabsSnapshot>('/api/integrations/gated-tabs');
}

export async function connectIntegration(
  id: string,
  publicConfig: Record<string, any>,
  secrets: Record<string, string>
): Promise<ConnectorActionResponse> {
  const cleanId = String(id || '').replace(/_(test|production)$/i, '');
  if (cleanId === 'meta_ads' && String(secrets?.capiToken || '').trim()) {
    const tokenRes = await saveMetaCapiToken(
      String(secrets.capiToken).trim(),
      String(publicConfig?.pixelId || '').trim() || undefined
    );
    return {
      ok: Boolean(tokenRes.ok),
      tested: true,
      error: tokenRes.error,
      result: {
        ok: Boolean(tokenRes.ok),
        status: tokenRes.status || (tokenRes.verified ? 'connected' : 'partial'),
        messageBn:
          tokenRes.messageBn ||
          (tokenRes.ok ? 'CAPI টোকেন সংরক্ষিত হয়েছে।' : 'CAPI টোকেন সেভ করা যায়নি।'),
        extraMetrics: {
          configured: Boolean(tokenRes.configured),
          last4: tokenRes.last4 || '',
          verified: Boolean(tokenRes.verified),
        },
      },
    };
  }
  const res = await apiRequest<ConnectorActionResponse>(
    `/api/admin/integrations/${encodeURIComponent(cleanId)}/connect`,
    {
      method: 'POST',
      body: JSON.stringify({ publicConfig, secrets, appEnv: resolveCurrentAppEnv(), isTestEnv: resolveCurrentAppEnv() === 'test' }),
    }
  );
  if (res.ok) dispatchIntegrationsUpdated();
  return res;
}

export async function testIntegration(
  id: string,
  _override?: { publicConfig?: Record<string, any>; secrets?: Record<string, string> }
): Promise<ConnectorActionResponse> {
  const outcome = (id === 'pathao' || id === 'carrybee' || id === 'redx') ? await (async () => { let server: any; try { server = await apiRequest<any>((id === 'carrybee' ? '/api/admin/integrations/carrybee/test' : id === 'redx' ? '/api/admin/integrations/redx/test' : '/api/admin/integrations/pathao/connect'), { method: 'POST', body: JSON.stringify(_override ? { publicConfig: _override.publicConfig || {}, secrets: _override.secrets || {}, appEnv: resolveCurrentAppEnv(), isTestEnv: resolveCurrentAppEnv() === 'test' } : { useStoredServerConfig: true, appEnv: resolveCurrentAppEnv(), isTestEnv: resolveCurrentAppEnv() === 'test' }) }); if (server?.ok) return { ok: true, status: 'pass', messageBn: 'Pathao server config PASS', env: server.env || 'server', envBadgeLabel: 'PASS', workerBaseUrl: server.baseUrl, endpointChecked: (id === 'carrybee' ? '/api/admin/integrations/carrybee/test' : id === 'redx' ? '/api/admin/integrations/redx/test' : '/api/admin/integrations/pathao/connect'), detailBn: String(server.storeName || server.storeId || '') } as any; } catch (e: any) { return { ok: false, status: 'error', messageBn: String(e?.message || e) }; } return { ok: false, status: 'error', messageBn: String(server?.messageBn || server?.error || 'Pathao server test failed') }; })() : await runClientIntegrationTest(id);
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
  const cleanId = String(id || '').replace(/_(test|production)$/i, '');
  if (cleanId === 'meta_ads' && String(secrets?.capiToken || '').trim()) {
    const tokenRes = await saveMetaCapiToken(String(secrets.capiToken).trim());
    return {
      ok: Boolean(tokenRes.ok),
      tested: true,
      error: tokenRes.error,
      result: {
        ok: Boolean(tokenRes.ok),
        status: tokenRes.status || (tokenRes.verified ? 'connected' : 'partial'),
        messageBn:
          tokenRes.messageBn ||
          (tokenRes.ok ? 'CAPI টোকেন সংরক্ষিত হয়েছে।' : 'CAPI টোকেন সেভ করা যায়নি।'),
      },
    };
  }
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
  const cleanId = String(id || '').replace(/_(test|production)$/i, '');
  const res = await apiRequest<ConnectorActionResponse>(
    `/api/admin/integrations/${encodeURIComponent(id)}/revoke-key`,
    { method: 'DELETE' }
  );
  if (res.ok) {
    if (cleanId === 'meta_ads') setCachedMetaCapiBadge(null);
    dispatchIntegrationsUpdated();
  }
  return res;
}

export async function saveMetaCapiToken(
  token: string,
  pixelId?: string
): Promise<{
  ok: boolean;
  set?: boolean;
  configured?: boolean;
  last4?: string;
  verified?: boolean;
  status?: string;
  httpStatus?: number;
  endpointUrl?: string;
  updatedAt?: string;
  messageBn?: string;
  error?: string;
}> {
  const cleanToken = String(token || '').trim();
  const cleanPixelId = String(pixelId || '').trim();
  const endpointUrl = buildBackendApiUrl(
    '/api/admin/integrations/meta_ads/capi-token',
    resolveCurrentAppEnv()
  );
  const bodyPayload: Record<string, string> = { token: cleanToken };
  if (cleanPixelId) bodyPayload.pixelId = cleanPixelId;

  let response: Response;
  try {
    const headers = await buildWorkerSafeHeaders();
    response = await fetch(endpointUrl, {
      method: 'POST',
      headers,
      cache: 'no-store',
      body: JSON.stringify(bodyPayload),
    });
  } catch (err: any) {
    return {
      ok: false,
      set: false,
      configured: false,
      verified: false,
      status: 'not_connected',
      httpStatus: 0,
      endpointUrl,
      error: err?.message || 'Worker endpoint unreachable',
      messageBn: `Worker সার্ভারে সংযোগ করা যায়নি (${err?.message || 'network error'})।`,
    };
  }

  if (!isJsonApiResponse(response)) {
    return {
      ok: false,
      set: false,
      configured: false,
      verified: false,
      status: 'not_connected',
      httpStatus: response.status,
      endpointUrl,
      error: `HTTP ${response.status}: non-JSON response from Worker`,
      messageBn: `Worker JSON উত্তর দেয়নি (HTTP ${response.status})।`,
    };
  }

  const data = await response.json().catch(() => null);
  const strictOk = Boolean(response.ok && data && data.ok === true);
  const isSet = Boolean(strictOk && (data.configured ?? data.set ?? true) === true);

  if (!strictOk || !isSet) {
    const baseErr =
      (data && (data.error || data.messageBn || data.message)) ||
      `HTTP ${response.status}: token save rejected`;
    const reasonSuffix =
      data && typeof data.reason === 'string' && data.reason ? ` (${data.reason})` : '';
    const errText = `${baseErr}${reasonSuffix}`;
    return {
      ok: false,
      set: false,
      configured: false,
      verified: false,
      status: 'not_connected',
      httpStatus: response.status,
      endpointUrl,
      error: String(errText),
      messageBn: String(data && data.messageBn ? `${data.messageBn}${reasonSuffix}` : errText),
    };
  }

  const last4 = String(data.last4 || cleanToken.slice(-4));
  const verified = data.verified === true;
  const status = String(data.status || (verified ? 'connected' : 'partial'));
  const updatedAt =
    typeof data.updatedAt === 'string' && data.updatedAt
      ? data.updatedAt
      : new Date().toISOString();

  setCachedMetaCapiBadge({
    configured: true,
    last4,
    status,
    verified,
    updatedAt,
  });
  dispatchIntegrationsUpdated();

  return {
    ...data,
    ok: true,
    set: true,
    configured: true,
    last4,
    verified,
    status,
    httpStatus: response.status,
    endpointUrl,
    updatedAt,
  };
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
  const headers = await buildWorkerSafeHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(buildBackendApiUrl('/api/courier/webhook-test'), {
    method: 'POST',
    headers,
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

export interface XadikHandshakeResponse extends ConnectorActionResponse {
  confirmed?: boolean;
  pending?: boolean;
  connected?: boolean;
  botOnline?: boolean;
  error?: string;
  remoteDisconnected?: boolean;
  remoteError?: string;
  message?: string;
  widgetId?: string;
  storeId?: string;
  widgetEnabled?: boolean;
  enabled?: boolean;
  xadikConfirmed?: boolean;
  remoteStatus?: string;
  status?: string;
  storeBaseUrl?: string;
  workerBaseUrl?: string;
  apiKeyConfigured?: boolean;
  apiKeyLast4?: string;
  healthChecked?: boolean;
  permissionsChecked?: boolean;
  lastCheckedAt?: string | null;
  lastSyncedAt?: string | null;
  lastConnectedAt?: string | null;
  lastDisconnectedAt?: string | null;
  botName?: string;
  botLogoUrl?: string;
  lastAttemptedUrl?: string;
  calledUrl?: string;
  productsSynced?: number;
  healthScore?: string;
  lastError?: string;
  lastErrorCode?: string;
}

export async function connectXadikTwoWay(widgetId: string): Promise<XadikHandshakeResponse> {
  const headers = await buildWorkerSafeHeaders();
  const targetUrl = buildBackendApiUrl('/api/admin/integrations/xadik_ai/connect', resolveCurrentAppEnv());
  const res = await fetch(targetUrl, {
    method: 'POST',
    headers,
    cache: 'no-store',
    body: JSON.stringify({ widgetId, storeId: widgetId, widgetEnabled: true }),
  });
  const data = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as XadikHandshakeResponse;
  dispatchIntegrationsUpdated();
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    error: data.error || (!res.ok ? data.message || `HTTP ${res.status}` : undefined),
  };
}

export async function fetchXadikHandshakeStatus(refresh = true): Promise<XadikHandshakeResponse> {
  const headers = await buildWorkerSafeHeaders();
  const targetUrl = buildBackendApiUrl(
    `/api/admin/integrations/xadik_ai/status?refresh=${refresh ? '1' : '0'}`,
    resolveCurrentAppEnv()
  );
  const res = await fetch(targetUrl, {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as XadikHandshakeResponse;
  if (refresh) dispatchIntegrationsUpdated();
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    error: data.error || (!res.ok ? data.message || `HTTP ${res.status}` : undefined),
  };
}

export async function disconnectXadikStore(): Promise<XadikHandshakeResponse> {
  const headers = await buildWorkerSafeHeaders();
  const targetUrl = buildBackendApiUrl('/api/admin/integrations/xadik_ai/disconnect', resolveCurrentAppEnv());
  const res = await fetch(targetUrl, {
    method: 'POST',
    headers,
    cache: 'no-store',
    body: JSON.stringify({}),
  });
  const data = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as XadikHandshakeResponse;
  dispatchIntegrationsUpdated();
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    error: data.error || (!res.ok ? data.message || `HTTP ${res.status}` : undefined),
  };
}

export async function updateXadikWidgetConfig(payload: {
  widgetId: string;
  widgetEnabled: boolean;
}): Promise<XadikHandshakeResponse> {
  if (payload.widgetEnabled) {
    return connectXadikTwoWay(payload.widgetId);
  }
  const headers = await buildWorkerSafeHeaders();
  const targetUrl = buildBackendApiUrl('/api/admin/integrations/xadik_ai/widget', resolveCurrentAppEnv());
  const res = await fetch(targetUrl, {
    method: 'PUT',
    headers,
    cache: 'no-store',
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as XadikHandshakeResponse;
  dispatchIntegrationsUpdated();
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    error: data.error || (!res.ok ? data.message || `HTTP ${res.status}` : undefined),
  };
}

export async function fetchStorefrontXadikWidgetConfig(): Promise<{
  ok: boolean;
  enabled: boolean;
  botOff?: boolean;
  connected?: boolean;
  botOnline?: boolean;
  isActiveBrain?: boolean;
  activeProvider?: string;
  activeEngine?: {
    activeProvider: string;
    activeBrainId: string;
    activeLabel: string;
    activeShortLabel: string;
    activeModel: string;
  };
  error?: string | null;
  lastError?: string;
  lastErrorCode?: string;
  widgetId: string;
  xadikConfirmed?: boolean;
  remoteStatus?: string;
  apiKeyConfigured?: boolean;
  apiKeyLast4?: string;
  healthChecked?: boolean;
  permissionsChecked?: boolean;
  lastCheckedAt?: string | null;
  lastSyncedAt?: string | null;
  lastConnectedAt?: string | null;
  lastDisconnectedAt?: string | null;
  lastAttemptedUrl?: string;
  productsSynced?: number;
  healthScore?: string;
  botName?: string;
  botLogoUrl?: string;
}> {
  const res = await fetch(buildBackendApiUrl('/api/storefront/xadik-widget'), {
    method: 'GET',
    cache: 'no-store',
  });
  if (!res.ok) {
    return {
      ok: false,
      enabled: false,
      botOff: false,
      connected: false,
      botOnline: false,
      isActiveBrain: false,
      error: `HTTP ${res.status}`,
      widgetId: '',
      xadikConfirmed: false,
      remoteStatus: 'error',
    };
  }
  const data = await res.json().catch(() => null);
  const resolvedBotName = String(
    data?.botName || data?.merchantBotName || data?.assistantName || data?.activeEngine?.botName || ''
  ).trim();
  const resolvedBotLogoUrl = String(
    data?.botLogoUrl || data?.merchantBotLogoUrl || data?.logoUrl || ''
  ).trim();
  return {
    ok: Boolean(data?.ok),
    enabled: Boolean(data?.enabled),
    botOff: Boolean(data?.botOff || data?.activeProvider === 'off'),
    connected: Boolean(data?.connected ?? data?.xadikConfirmed),
    botOnline: Boolean(data?.botOnline ?? (data?.enabled && data?.xadikConfirmed)),
    isActiveBrain: Boolean(data?.isActiveBrain),
    activeProvider: typeof data?.activeProvider === 'string' ? data.activeProvider : undefined,
    activeEngine: data?.activeEngine && typeof data.activeEngine === 'object' ? data.activeEngine : undefined,
    error: typeof data?.error === 'string' ? data.error : null,
    lastError: typeof data?.lastError === 'string' ? data.lastError : '',
    lastErrorCode: typeof data?.lastErrorCode === 'string' ? data.lastErrorCode : '',
    widgetId: typeof data?.widgetId === 'string' ? data.widgetId : '',
    xadikConfirmed: Boolean(data?.xadikConfirmed),
    remoteStatus: typeof data?.remoteStatus === 'string' ? data.remoteStatus : undefined,
    apiKeyConfigured: Boolean(data?.apiKeyConfigured),
    apiKeyLast4: typeof data?.apiKeyLast4 === 'string' ? data.apiKeyLast4 : '',
    healthChecked: Boolean(data?.healthChecked),
    permissionsChecked: Boolean(data?.permissionsChecked),
    lastCheckedAt: typeof data?.lastCheckedAt === 'string' ? data.lastCheckedAt : null,
    lastSyncedAt: typeof data?.lastSyncedAt === 'string' ? data.lastSyncedAt : null,
    lastConnectedAt: typeof data?.lastConnectedAt === 'string' ? data.lastConnectedAt : null,
    lastDisconnectedAt: typeof data?.lastDisconnectedAt === 'string' ? data.lastDisconnectedAt : null,
    lastAttemptedUrl: typeof data?.lastAttemptedUrl === 'string' ? data.lastAttemptedUrl : '',
    productsSynced: Number.isFinite(Number(data?.productsSynced)) ? Number(data.productsSynced) : undefined,
    healthScore: typeof data?.healthScore === 'string' ? data.healthScore : undefined,
    botName: resolvedBotName || undefined,
    botLogoUrl: resolvedBotLogoUrl || undefined,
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

export async function setAdminPayVerifyCheckoutMode(checkoutMode: PayVerifyCheckoutMode): Promise<PayVerifyPublicSyncState> {
  const res = await apiRequest<PayVerifyPublicSyncState>('/api/admin/payverify/checkout-mode', {
    method: 'POST',
    body: JSON.stringify({ checkoutMode }),
  });
  cachedPublicPayverify = { state: res, fetchedAt: Date.now() };
  dispatchIntegrationsUpdated();
  return res;
}

export async function saveAdminPayVerifyWebhookSecret(webhookSecret: string): Promise<PayVerifyPublicSyncState> {
  const res = await apiRequest<PayVerifyPublicSyncState>('/api/admin/payverify/webhook-secret', {
    method: 'POST',
    body: JSON.stringify({ webhookSecret }),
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

  inflightPublicPayverify = fetch(buildBackendApiUrl('/api/public/payverify-numbers'), {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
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
        accountUrl: String(json.accountUrl || ''),
        methods: json.methods && typeof json.methods === 'object' ? json.methods : {},
        emptyMethods: Array.isArray(json.emptyMethods) ? json.emptyMethods : [],
        lastSyncedAt: json.lastSyncedAt || null,
        errorMessageBn: json.errorMessageBn || null,
        checkoutMode: json.checkoutMode === 'hosted' ? 'hosted' : 'onsite',
        webhookConfigured: Boolean(json.webhookConfigured),
        webhookUrl: String(json.webhookUrl || ''),
        lastWebhookAt: json.lastWebhookAt || null,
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
  expiresAt?: string | null;
  checkoutMode?: PayVerifyCheckoutMode;
  paymentUrl?: string;
  status?: string;
  verified?: boolean;
  trxId?: string | null;
  sender?: string | null;
}

export function cleanPayVerifyPaymentUrl(raw?: string, sessionId?: string): string | undefined {
  const fallback = sessionId ? `https://pay-verify-bd.web.app/pay/${encodeURIComponent(sessionId)}` : undefined;
  if (!raw) return fallback;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password) return fallback;
    url.searchParams.delete('worker');
    return url.toString();
  } catch { return fallback; }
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
  buyerName?: string;
  buyerEmail?: string;
  returnUrl?: string;
}): Promise<PayVerifyCheckoutSessionResponse> {
  const returnUrl = payload.returnUrl || (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}?payverifyReturn=1` : undefined);
  const res = await fetch(buildBackendApiUrl('/api/public/payverify/create-payment'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, returnUrl, successUrl: returnUrl, failUrl: returnUrl }),
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'PayVerify পেমেন্ট সেশন তৈরি করা যায়নি।');
  }
  return { ...data, paymentUrl: cleanPayVerifyPaymentUrl(data.paymentUrl, data.sessionId) } as PayVerifyCheckoutSessionResponse;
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
  const res = await fetch(buildBackendApiUrl('/api/public/payverify/verify-payment'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({ ok: false, messageBn: `HTTP ${res.status}` }));
  return data;
}



export async function fetchPayVerifySessionStatus(sessionId: string): Promise<PayVerifyCheckoutSessionResponse | null> {
  try {
    const res = await fetch(buildBackendApiUrl(`/api/public/payverify/session/${encodeURIComponent(sessionId)}`), { cache: 'no-store' });
    const data = await res.json().catch(() => null);
    return res.ok && data?.ok ? ({ ...data, paymentUrl: cleanPayVerifyPaymentUrl(data.paymentUrl, data.sessionId || sessionId) } as PayVerifyCheckoutSessionResponse) : null;
  } catch { return null; }
}

export const PAYVERIFY_PENDING_KEY = 'kenax_payverify_pending_checkout';
export function savePayVerifyPendingCheckout(data: Record<string, unknown>): void {
  try { sessionStorage.setItem(PAYVERIFY_PENDING_KEY, JSON.stringify(data)); } catch {}
}
export function readPayVerifyPendingCheckout(): Record<string, any> | null {
  try { const raw = sessionStorage.getItem(PAYVERIFY_PENDING_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
export function clearPayVerifyPendingCheckout(): void {
  try { sessionStorage.removeItem(PAYVERIFY_PENDING_KEY); } catch {}
}
export function redirectToHostedPayVerify(session: PayVerifyCheckoutSessionResponse, pending: Record<string, unknown>): boolean {
  const paymentUrl = cleanPayVerifyPaymentUrl(session.paymentUrl, session.sessionId);
  if (session.checkoutMode !== 'hosted' || !paymentUrl) return false;
  savePayVerifyPendingCheckout({ ...pending, sessionId: session.sessionId, method: session.method, methodName: session.methodName, receivingNumber: session.receivingNumber, amount: session.amount, createdAt: Date.now() });
  window.location.assign(paymentUrl);
  return true;
}
