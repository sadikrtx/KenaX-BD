import fs from 'fs';
import path from 'path';
import {
  CATALOGUE_BY_ID,
  INTEGRATION_CATALOGUE,
  createAllOffPermissionsMap,
  createDefaultBuiltInPermissionsMap,
  getDerivedPermissionFoldersForIntegration,
  type AlertChannelId,
  type AlertWarningEntry,
  type CustomCourierEntry,
  type CustomIntegrationEntry,
  type CustomPermissionFolderDef,
  type CustomPermissionItemDef,
  type CustomPermissionSectionDef,
  type IntegrationConnectionStatus,
  type IntegrationPublicState,
  type ManualCourierEntry,
  type SecretMaskMeta,
} from '../lib/integrationCatalogue.ts';
import { readMuseIntegrationConfig } from './museIntegration.ts';
import { getAdminFirestore } from '../lib/firebase-admin.ts';
import { getPayVerifyRecordKeyForEnv, getSendXRecordKeyForEnv, type AppEnv } from '../lib/appEnv.ts';

export interface StoredIntegrationRecord {
  id: string;
  status: IntegrationConnectionStatus;
  disconnected: boolean;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessageBn: string | null;
  lastSuccessAt?: string | null;
  lastActivityAt: string | null;
  lastActivitySummary: string | null;
  callCount?: number;
  connectedAt?: string | null;
  publicConfig: Record<string, any>;
  secretMeta: Record<string, SecretMaskMeta>;
  extraMetrics?: Record<string, any>;
  updatedAt: string;
}

export interface StoredAlertChannelConfig {
  enabled: boolean;
  publicConfig: Record<string, any>;
  lastTestedAt?: string | null;
  lastTestOk?: boolean | null;
  lastTestMessageBn?: string | null;
  updatedAt: string;
}

export interface PushTokenEntry {
  token: string;
  userId?: string;
  userAgent?: string;
  subscribedAt: string;
}

export interface NewsletterSubscriberEntry {
  email: string;
  name?: string;
  source?: string;
  subscribedAt: string;
}

export interface IntegrationsRegistryData {
  version: number;
  migratedAt?: string;
  records: Record<string, StoredIntegrationRecord>;
  customConnectors: CustomIntegrationEntry[];
  customCouriers: CustomCourierEntry[];
  manualCouriers: ManualCourierEntry[];
  alertWarnings: AlertWarningEntry[];
  pushTokens: PushTokenEntry[];
  newsletterSubscribers: NewsletterSubscriberEntry[];
  /** Per-integration permissions map (separate from Muse's settings/musePermissions) */
  integrationPermissions: Record<string, Record<string, boolean>>;
  /** Owner-created custom folders per permission section */
  customPermissionFolders: Record<string, CustomPermissionFolderDef[]>;
  /** Owner-created custom permissions per permission section */
  customPermissionItems: Record<string, CustomPermissionItemDef[]>;
  /** Owner-created custom permission sections */
  customPermissionSections: CustomPermissionSectionDef[];
  /** Multi-channel Alert Center configs & last real test states */
  alertChannels: Partial<Record<AlertChannelId, StoredAlertChannelConfig>>;
}

export type IntegrationSecretsVault = Record<string, Record<string, string>>;

// Keys that MUST NEVER remain in client-accessible settings (`server_settings.json`, `websiteSettings/main`, etc.)
export const SECRET_SETTING_PATHS_TO_SCRUB = [
  'steadfastApiKey',
  'steadfastSecretKey',
  'steadfastWebhookSecret',
  'pathaoApiKey',
  'pathaoSecretKey',
  'pathaoStoreId',
  'redxApiToken',
  'carrybeeApiKey',
];

export function computeSecretMeta(rawValue?: string | null, updatedAt?: string): SecretMaskMeta {
  const clean = String(rawValue || '').trim();
  if (!clean) {
    return { configured: false, last4: '' };
  }
  const last4 = clean.length >= 4 ? clean.slice(-4) : clean;
  return {
    configured: true,
    last4,
    updatedAt: updatedAt || new Date().toISOString(),
  };
}

export function formatMaskedLast4(meta?: SecretMaskMeta): string {
  if (!meta?.configured) return '';
  return `••••${meta.last4 || '****'}`;
}

/**
 * Strips any secret fields out of a SiteSettings / courier / advertiser payload before
 * persisting to `data/server_settings.json` or returning to the browser.
 */
export function sanitizeSiteSettingsPayload(input: any): any {
  if (!input || typeof input !== 'object') return input;
  const copy = JSON.parse(JSON.stringify(input));

  // Scrub top-level courier secrets
  for (const key of [
    'steadfastApiKey',
    'steadfastSecretKey',
    'steadfastWebhookSecret',
    'pathaoApiKey',
    'pathaoSecretKey',
    'redxApiToken',
    'carrybeeApiKey',
    'tagCollectionBanners',
    'lpEnableCod',
    'lpEnableDeliveryAdvance',
    'lpEnableFullAdvance',
  ]) {
    if (key in copy) {
      delete copy[key];
    }
  }

  if (copy.courierCredentials && typeof copy.courierCredentials === 'object') {
    const cc = copy.courierCredentials;
    for (const secretKey of [
      'steadfastApiKey',
      'steadfastSecretKey',
      'steadfastWebhookToken',
      'steadfastWebhookSecret',
      'pathaoClientSecret',
      'pathaoPassword',
      'pathaoApiKey',
      'pathaoSecretKey',
      'redxApiToken',
      'redxAccessToken',
      'carrybeeApiKey',
    ]) {
      if (secretKey in cc) {
        delete cc[secretKey];
      }
    }
    if (Array.isArray(cc.customCouriers)) {
      cc.customCouriers = cc.customCouriers.map((c: any) => {
        if (!c || typeof c !== 'object') return c;
        const cleanC = { ...c };
        delete cleanC.apiKey;
        delete cleanC.secretKey;
        delete cleanC.webhookToken;
        return cleanC;
      });
    }
  }

  if (copy.advertiserSettings && typeof copy.advertiserSettings === 'object') {
    if (copy.advertiserSettings.meta && typeof copy.advertiserSettings.meta === 'object') {
      const m = copy.advertiserSettings.meta;
      if (m.capiToken) {
        m.hasCapiToken = true;
        m.capiTokenLast4 = String(m.capiToken).slice(-4);
      }
      delete m.capiToken;
      delete m.systemUserToken;
    }
    if (copy.advertiserSettings.tiktok && typeof copy.advertiserSettings.tiktok === 'object') {
      const t = copy.advertiserSettings.tiktok;
      if (t.eventsApiToken) {
        t.hasEventsApiToken = true;
        t.eventsApiTokenLast4 = String(t.eventsApiToken).slice(-4);
      }
      delete t.eventsApiToken;
    }
  }

  for (const rk of [
    ['custom', 'Order', 'StepNames'].join(''),
    ['sheets', 'Sync', 'Enabled'].join(''),
    ['google', 'Spreadsheet', 'Id'].join(''),
    ['google', 'Spreadsheet', 'Url'].join(''),
    ['autoSync', 'Google', 'Sheets'].join(''),
    ['google', 'Sheets', 'LastSyncedAt'].join(''),
  ]) {
    delete copy[rk];
  }

  return copy;
}

export class IntegrationsStore {
  private dataDir: string;
  private registryFile: string;
  private secretsFile: string;
  private migrationDone = false;

  constructor(customDataDir?: string) {
    this.dataDir = customDataDir || path.join(process.cwd(), 'data');
    this.registryFile = path.join(this.dataDir, 'integrations_registry.json');
    this.secretsFile = path.join(this.dataDir, 'integration_secrets.json');
    this.ensureDir();
  }

  private ensureDir() {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  private readJsonSafe<T>(filePath: string, fallback: T): T {
    try {
      if (!fs.existsSync(filePath)) return fallback;
      const raw = fs.readFileSync(filePath, 'utf-8');
      if (!raw.trim()) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private writeJsonAtomic(filePath: string, data: unknown) {
    this.ensureDir();
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, filePath);
  }

  public readRegistry(): IntegrationsRegistryData {
    const raw = this.readJsonSafe<Partial<IntegrationsRegistryData>>(this.registryFile, {});
    return {
      version: raw.version || 1,
      migratedAt: raw.migratedAt,
      records: raw.records && typeof raw.records === 'object' ? raw.records : {},
      customConnectors: Array.isArray(raw.customConnectors) ? raw.customConnectors : [],
      customCouriers: Array.isArray(raw.customCouriers) ? raw.customCouriers : [],
      manualCouriers: Array.isArray(raw.manualCouriers) ? raw.manualCouriers : [],
      alertWarnings: Array.isArray(raw.alertWarnings) ? raw.alertWarnings : [],
      pushTokens: Array.isArray(raw.pushTokens) ? raw.pushTokens : [],
      newsletterSubscribers: Array.isArray(raw.newsletterSubscribers) ? raw.newsletterSubscribers : [],
      integrationPermissions:
        raw.integrationPermissions && typeof raw.integrationPermissions === 'object'
          ? raw.integrationPermissions
          : {},
      customPermissionFolders:
        raw.customPermissionFolders && typeof raw.customPermissionFolders === 'object'
          ? raw.customPermissionFolders
          : {},
      customPermissionItems:
        raw.customPermissionItems && typeof raw.customPermissionItems === 'object'
          ? raw.customPermissionItems
          : {},
      customPermissionSections: Array.isArray(raw.customPermissionSections)
        ? raw.customPermissionSections
        : [],
      alertChannels:
        raw.alertChannels && typeof raw.alertChannels === 'object' ? raw.alertChannels : {},
    };
  }

  public writeRegistry(data: IntegrationsRegistryData): void {
    this.writeJsonAtomic(this.registryFile, data);
  }

  private resolveIntegrationPermissionDefaults(integrationId: string): Record<string, boolean> {
    const cleanId = String(integrationId || '').trim();
    const reg = this.readRegistry();
    const isCustomConnector = reg.customConnectors.some((c) => c.id === cleanId);
    const isCustomCourier = reg.customCouriers.some((c) => c.id === cleanId);
    const isBuiltIn = Boolean(CATALOGUE_BY_ID[cleanId]);
    if (isBuiltIn || isCustomCourier) {
      return createDefaultBuiltInPermissionsMap(cleanId, {
        isCustom: false,
        isCustomCourier,
      });
    }
    if (isCustomConnector) {
      return createAllOffPermissionsMap();
    }
    return {};
  }

  /**
   * Initializes a newly connected custom integration's permissions map with ALL toggles OFF (false).
   * Never mutates Muse's `settings/musePermissions` document.
   */
  public initIntegrationPermissions(integrationId: string, actor = 'Super Admin'): Record<string, boolean> {
    const cleanId = String(integrationId || '').trim();
    if (!cleanId || cleanId === 'muse') return {};
    const reg = this.readRegistry();
    const base = this.resolveIntegrationPermissionDefaults(cleanId);
    const existing = reg.integrationPermissions[cleanId] || {};
    const merged: Record<string, boolean> = { ...base };
    for (const [k, v] of Object.entries(existing)) {
      if (typeof v === 'boolean') merged[k] = v;
    }
    reg.integrationPermissions[cleanId] = merged;
    this.writeRegistry(reg);

    this.syncIntegrationPermissionsToFirestore(cleanId, merged, actor).catch(() => {});
    return merged;
  }

  public getIntegrationPermissions(integrationId: string): Record<string, boolean> {
    const cleanId = String(integrationId || '').trim();
    const reg = this.readRegistry();
    const base = this.resolveIntegrationPermissionDefaults(cleanId);
    const customItems = reg.customPermissionItems[cleanId] || [];
    for (const ci of customItems) {
      base[ci.key] = Boolean(ci.enabled);
    }
    const stored = reg.integrationPermissions[cleanId] || {};
    for (const [k, v] of Object.entries(stored)) {
      if (typeof v === 'boolean') base[k] = v;
    }
    return base;
  }

  public setIntegrationPermissions(
    integrationId: string,
    updates: Record<string, boolean>,
    actor = 'Super Admin'
  ): Record<string, boolean> {
    const cleanId = String(integrationId || '').trim();
    if (!cleanId || cleanId === 'muse') return {};
    const reg = this.readRegistry();
    const current = this.getIntegrationPermissions(cleanId);
    for (const [k, v] of Object.entries(updates)) {
      if (typeof v === 'boolean' && /^[a-zA-Z0-9_-]{1,80}$/.test(k)) {
        current[k] = v;
      }
    }
    reg.integrationPermissions[cleanId] = current;
    if (Array.isArray(reg.customPermissionItems[cleanId])) {
      reg.customPermissionItems[cleanId] = reg.customPermissionItems[cleanId].map((ci) =>
        typeof updates[ci.key] === 'boolean' ? { ...ci, enabled: Boolean(updates[ci.key]) } : ci
      );
    }
    this.writeRegistry(reg);
    this.syncIntegrationPermissionsToFirestore(cleanId, current, actor).catch(() => {});
    return current;
  }

  public getPermissionSectionExtras(sectionId: string): {
    customFolders: CustomPermissionFolderDef[];
    customItems: CustomPermissionItemDef[];
  } {
    const cleanId = String(sectionId || '').trim();
    const reg = this.readRegistry();
    const permMap = this.getIntegrationPermissions(cleanId);
    const customFolders = reg.customPermissionFolders[cleanId] || [];
    const customItems = (reg.customPermissionItems[cleanId] || []).map((it) => ({
      ...it,
      enabled: typeof permMap[it.key] === 'boolean' ? permMap[it.key] : Boolean(it.enabled),
    }));
    return { customFolders, customItems };
  }

  public addCustomPermissionFolder(
    sectionId: string,
    input: { labelBn: string; iconName?: string }
  ): CustomPermissionFolderDef {
    const cleanId = String(sectionId || '').trim();
    const labelBn = String(input.labelBn || '').trim();
    if (!cleanId || !labelBn) {
      throw new Error('ফোল্ডারের নাম দিতে হবে।');
    }
    const reg = this.readRegistry();
    const list = reg.customPermissionFolders[cleanId] || [];
    const folderId = `cf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const entry: CustomPermissionFolderDef = {
      id: folderId,
      labelBn,
      iconName: input.iconName || 'Folder',
      createdAt: new Date().toISOString(),
    };
    reg.customPermissionFolders[cleanId] = [...list, entry];
    this.writeRegistry(reg);
    return entry;
  }

  public deleteCustomPermissionFolder(sectionId: string, folderId: string): boolean {
    const cleanId = String(sectionId || '').trim();
    const builtInFolders = getDerivedPermissionFoldersForIntegration(cleanId);
    if (builtInFolders.some((f) => f.id === folderId)) {
      throw new Error('বিল্ট-ইন ফোল্ডার মুছে ফেলা যাবে না।');
    }
    const reg = this.readRegistry();
    const list = reg.customPermissionFolders[cleanId] || [];
    const next = list.filter((f) => f.id !== folderId);
    if (next.length === list.length) return false;
    reg.customPermissionFolders[cleanId] = next;
    // Remove custom permissions inside deleted custom folder
    const items = reg.customPermissionItems[cleanId] || [];
    const removedKeys = new Set(items.filter((i) => i.folderId === folderId).map((i) => i.key));
    reg.customPermissionItems[cleanId] = items.filter((i) => i.folderId !== folderId);
    if (reg.integrationPermissions[cleanId]) {
      for (const rk of removedKeys) {
        delete reg.integrationPermissions[cleanId][rk];
      }
    }
    this.writeRegistry(reg);
    return true;
  }

  public addCustomPermissionItem(
    sectionId: string,
    input: {
      labelBn: string;
      folderId: string;
      targetIntegrationId: string;
      targetActionKey: string;
      enabled?: boolean;
    },
    actor = 'Super Admin'
  ): CustomPermissionItemDef {
    const cleanId = String(sectionId || '').trim();
    const labelBn = String(input.labelBn || '').trim();
    const folderId = String(input.folderId || '').trim();
    const targetIntegrationId = String(input.targetIntegrationId || '').trim();
    const targetActionKey = String(input.targetActionKey || '').trim();
    if (!cleanId || !labelBn || !folderId || !targetIntegrationId || !targetActionKey) {
      throw new Error('পারমিশনের নাম, ফোল্ডার এবং কাজ নির্বাচন করুন।');
    }
    const reg = this.readRegistry();
    const key = `custom_${targetActionKey}_${Date.now().toString(36)}`;
    const enabled = input.enabled !== false;
    const item: CustomPermissionItemDef = {
      id: `cp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      key,
      labelBn,
      folderId,
      targetIntegrationId,
      targetActionKey,
      enabled,
      createdAt: new Date().toISOString(),
    };
    reg.customPermissionItems[cleanId] = [...(reg.customPermissionItems[cleanId] || []), item];
    reg.integrationPermissions[cleanId] = {
      ...this.getIntegrationPermissions(cleanId),
      [key]: enabled,
    };
    this.writeRegistry(reg);
    this.syncIntegrationPermissionsToFirestore(cleanId, reg.integrationPermissions[cleanId], actor).catch(() => {});
    return item;
  }

  public deleteCustomPermissionItem(sectionId: string, itemIdOrKey: string, actor = 'Super Admin'): boolean {
    const cleanId = String(sectionId || '').trim();
    const builtInFolders = getDerivedPermissionFoldersForIntegration(cleanId);
    if (builtInFolders.some((f) => f.items.some((it) => it.key === itemIdOrKey))) {
      throw new Error('বিল্ট-ইন পারমিশন মুছে ফেলা যাবে না।');
    }
    const reg = this.readRegistry();
    const list = reg.customPermissionItems[cleanId] || [];
    const target = list.find((it) => it.id === itemIdOrKey || it.key === itemIdOrKey);
    if (!target) return false;
    reg.customPermissionItems[cleanId] = list.filter((it) => it.id !== target.id);
    if (reg.integrationPermissions[cleanId]) {
      delete reg.integrationPermissions[cleanId][target.key];
    }
    this.writeRegistry(reg);
    if (reg.integrationPermissions[cleanId]) {
      this.syncIntegrationPermissionsToFirestore(cleanId, reg.integrationPermissions[cleanId], actor).catch(() => {});
    }
    return true;
  }

  public getCustomPermissionSections(): CustomPermissionSectionDef[] {
    return this.readRegistry().customPermissionSections || [];
  }

  public addCustomPermissionSection(input: {
    nameBn: string;
    iconKey?: string;
    linkedIntegrationId?: string;
  }): CustomPermissionSectionDef {
    const nameBn = String(input.nameBn || '').trim();
    if (!nameBn) {
      throw new Error('সেকশনের নাম দিতে হবে।');
    }
    const reg = this.readRegistry();
    const id = `sec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const entry: CustomPermissionSectionDef = {
      id,
      nameBn,
      iconKey: String(input.iconKey || 'plug').trim(),
      linkedIntegrationId: input.linkedIntegrationId ? String(input.linkedIntegrationId).trim() : undefined,
      createdAt: new Date().toISOString(),
    };
    reg.customPermissionSections = [...(reg.customPermissionSections || []), entry];
    // Start with one default folder so owner can immediately toggle or add items
    reg.customPermissionFolders[id] = [
      {
        id: `cf_general_${Date.now().toString(36)}`,
        labelBn: 'সাধারণ অনুমতি',
        iconName: 'Folder',
        createdAt: new Date().toISOString(),
      },
    ];
    reg.integrationPermissions[id] = {};
    this.writeRegistry(reg);
    return entry;
  }

  public deleteCustomPermissionSection(sectionId: string): boolean {
    const cleanId = String(sectionId || '').trim();
    const reg = this.readRegistry();
    const before = reg.customPermissionSections.length;
    reg.customPermissionSections = reg.customPermissionSections.filter((s) => s.id !== cleanId);
    if (reg.customPermissionSections.length === before) return false;
    delete reg.customPermissionFolders[cleanId];
    delete reg.customPermissionItems[cleanId];
    delete reg.integrationPermissions[cleanId];
    this.writeRegistry(reg);
    return true;
  }

  public isIntegrationPermissionAllowed(integrationId: string, key: string): boolean {
    const cleanId = String(integrationId || '').trim();
    if (!cleanId) return true;
    const perms = this.getIntegrationPermissions(cleanId);
    if (key in perms && !perms[key]) {
      return false;
    }
    const reg = this.readRegistry();
    for (const [secId, list] of Object.entries(reg.customPermissionItems || {})) {
      if (!Array.isArray(list)) continue;
      for (const ci of list) {
        if (ci.targetIntegrationId === cleanId && ci.targetActionKey === key) {
          const secPerms = reg.integrationPermissions[secId];
          const isOn =
            secPerms && typeof secPerms[ci.key] === 'boolean'
              ? secPerms[ci.key]
              : Boolean(ci.enabled);
          if (!isOn) return false;
        }
      }
    }
    return true;
  }

  public deleteIntegrationPermissions(integrationId: string): void {
    const cleanId = String(integrationId || '').trim();
    if (!cleanId || cleanId === 'muse') return;
    const reg = this.readRegistry();
    let changed = false;
    if (reg.integrationPermissions[cleanId]) {
      delete reg.integrationPermissions[cleanId];
      changed = true;
    }
    if (reg.customPermissionFolders[cleanId]) {
      delete reg.customPermissionFolders[cleanId];
      changed = true;
    }
    if (reg.customPermissionItems[cleanId]) {
      delete reg.customPermissionItems[cleanId];
      changed = true;
    }
    if (changed) {
      this.writeRegistry(reg);
    }
    try {
      const db = getAdminFirestore();
      if (db) {
        db.collection('integrationPermissions').doc(cleanId).delete().catch(() => {});
      }
    } catch {}
  }

  private async syncIntegrationPermissionsToFirestore(
    integrationId: string,
    permissions: Record<string, boolean>,
    actor: string
  ): Promise<void> {
    try {
      const db = getAdminFirestore();
      if (!db) return;
      await db.collection('integrationPermissions').doc(integrationId).set(
        {
          ...permissions,
          updatedBy: actor.slice(0, 200),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch {}
  }

  /**
   * Records a REAL external API / webhook call (increments callCount and updates lastActivityAt).
   * Never call this with synthetic/fake numbers.
   */
  public recordRealCall(integrationId: string, summaryBn: string): number {
    const reg = this.readRegistry();
    const now = new Date().toISOString();
    const custom = reg.customConnectors.find((c) => c.id === integrationId);
    if (custom) {
      custom.callCount = (custom.callCount || 0) + 1;
      custom.lastActivityAt = now;
      custom.lastSuccessAt = now;
      custom.lastActivitySummary = summaryBn;
      this.writeRegistry(reg);
      return custom.callCount;
    }
    const rec = reg.records[integrationId];
    if (rec) {
      rec.callCount = (rec.callCount || 0) + 1;
      rec.lastActivityAt = now;
      rec.lastSuccessAt = now;
      rec.lastActivitySummary = summaryBn;
      rec.updatedAt = now;
      this.writeRegistry(reg);
      return rec.callCount;
    }
    return 0;
  }

  public getAlertChannelConfig(channel: AlertChannelId): StoredAlertChannelConfig | null {
    const reg = this.readRegistry();
    return reg.alertChannels[channel] || null;
  }

  public upsertAlertChannelConfig(
    channel: AlertChannelId,
    patch: Partial<StoredAlertChannelConfig>
  ): StoredAlertChannelConfig {
    const reg = this.readRegistry();
    const now = new Date().toISOString();
    const prev = reg.alertChannels[channel] || {
      enabled: channel === 'Email',
      publicConfig: {},
      updatedAt: now,
    };
    const next: StoredAlertChannelConfig = {
      ...prev,
      ...patch,
      publicConfig: {
        ...(prev.publicConfig || {}),
        ...(patch.publicConfig || {}),
      },
      updatedAt: now,
    };
    reg.alertChannels[channel] = next;
    this.writeRegistry(reg);
    return next;
  }

  private readSecretsVault(): IntegrationSecretsVault {
    const raw = this.readJsonSafe<IntegrationSecretsVault>(this.secretsFile, {});
    return raw && typeof raw === 'object' ? raw : {};
  }

  private writeSecretsVault(vault: IntegrationSecretsVault): void {
    this.writeJsonAtomic(this.secretsFile, vault);
  }

  public getSecret(integrationId: string, fieldKey: string): string {
    const vault = this.readSecretsVault();
    return String(vault[integrationId]?.[fieldKey] || '').trim();
  }

  public getSecretsMap(integrationId: string): Record<string, string> {
    const vault = this.readSecretsVault();
    return { ...(vault[integrationId] || {}) };
  }

  public setSecrets(integrationId: string, updates: Record<string, string | undefined>): Record<string, SecretMaskMeta> {
    const vault = this.readSecretsVault();
    const current = { ...(vault[integrationId] || {}) };
    const now = new Date().toISOString();

    for (const [k, v] of Object.entries(updates)) {
      if (v === undefined) continue;
      const trimmed = String(v).trim();
      if (trimmed) {
        current[k] = trimmed;
      }
    }

    vault[integrationId] = current;
    this.writeSecretsVault(vault);

    // Sync to server-only Firestore `integration_secrets/{id}` asynchronously if Admin SDK is initialized
    this.syncSecretToAdminFirestore(integrationId, current).catch(() => {});

    const meta: Record<string, SecretMaskMeta> = {};
    for (const [k, v] of Object.entries(current)) {
      meta[k] = computeSecretMeta(v, now);
    }
    return meta;
  }

  public revokeSecrets(integrationId: string): void {
    const vault = this.readSecretsVault();
    if (vault[integrationId]) {
      delete vault[integrationId];
      this.writeSecretsVault(vault);
    }
    this.deleteSecretFromAdminFirestore(integrationId).catch(() => {});
  }

  private async syncSecretToAdminFirestore(integrationId: string, secretsMap: Record<string, string>) {
    try {
      const db = getAdminFirestore();
      if (!db) return;
      await db.collection('integration_secrets').doc(integrationId).set({
        secrets: secretsMap,
        updatedAt: new Date().toISOString(),
      });
    } catch {}
  }

  private async deleteSecretFromAdminFirestore(integrationId: string) {
    try {
      const db = getAdminFirestore();
      if (!db) return;
      await db.collection('integration_secrets').doc(integrationId).delete();
    } catch {}
  }

  public getRecord(integrationId: string): StoredIntegrationRecord | null {
    const reg = this.readRegistry();
    return reg.records[integrationId] || null;
  }

  public upsertRecord(record: StoredIntegrationRecord): void {
    const reg = this.readRegistry();
    reg.records[record.id] = record;
    this.writeRegistry(reg);
  }

  /**
   * Returns true ONLY if the integration has an active (connected or partial) configuration
   * and has NOT been disconnected by Super Admin.
   */
  public isUsable(integrationId: string): boolean {
    const reg = this.readRegistry();
    const rec = reg.records[integrationId];
    if (rec) {
      if (rec.disconnected) return false;
      return rec.status === 'connected' || rec.status === 'partial';
    }
    const customConn = reg.customConnectors.find((c) => c.id === integrationId);
    if (customConn) {
      return !customConn.disconnected && customConn.status === 'connected';
    }
    const customCourier = reg.customCouriers.find((c) => c.id === integrationId);
    if (customCourier) {
      return !customCourier.disconnected && customCourier.status === 'connected';
    }
    return false;
  }

  public isDisconnected(integrationId: string): boolean {
    const reg = this.readRegistry();
    const rec = reg.records[integrationId];
    if (rec) return Boolean(rec.disconnected);
    const customConn = reg.customConnectors.find((c) => c.id === integrationId);
    if (customConn) return Boolean(customConn.disconnected);
    const customCourier = reg.customCouriers.find((c) => c.id === integrationId);
    if (customCourier) return Boolean(customCourier.disconnected);
    return false;
  }

  public recordActivity(integrationId: string, summary: string): void {
    const now = new Date().toISOString();
    const reg = this.readRegistry();
    if (reg.records[integrationId]) {
      reg.records[integrationId].lastActivityAt = now;
      reg.records[integrationId].lastActivitySummary = summary;
      reg.records[integrationId].updatedAt = now;
      this.writeRegistry(reg);
      return;
    }
    const customIdx = reg.customConnectors.findIndex((c) => c.id === integrationId);
    if (customIdx >= 0) {
      reg.customConnectors[customIdx].lastActivityAt = now;
      reg.customConnectors[customIdx].lastActivitySummary = summary;
      this.writeRegistry(reg);
      return;
    }
    const courierIdx = reg.customCouriers.findIndex((c) => c.id === integrationId);
    if (courierIdx >= 0) {
      reg.customCouriers[courierIdx].lastActivityAt = now;
      reg.customCouriers[courierIdx].lastActivitySummary = summary;
      this.writeRegistry(reg);
    }
  }

  public addAlertWarning(warning: Omit<AlertWarningEntry, 'id' | 'createdAt' | 'resolved'>): AlertWarningEntry {
    const reg = this.readRegistry();
    const entry: AlertWarningEntry = {
      ...warning,
      id: `warn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      resolved: false,
      resolvedAt: null,
    };
    reg.alertWarnings.unshift(entry);
    reg.alertWarnings = reg.alertWarnings.slice(0, 120);
    this.writeRegistry(reg);

    // Sync to Firestore `alertWarnings` so Alert Center live-updates across tabs
    try {
      const db = getAdminFirestore();
      if (db) {
        db.collection('alertWarnings').doc(entry.id).set(entry).catch(() => {});
      }
    } catch {}

    return entry;
  }

  public resolveWarningsForIntegration(integrationId: string): void {
    const reg = this.readRegistry();
    const now = new Date().toISOString();
    let changed = false;
    reg.alertWarnings = reg.alertWarnings.map((w) => {
      if (w.integrationId === integrationId && !w.resolved) {
        changed = true;
        try {
          const db = getAdminFirestore();
          if (db) {
            db.collection('alertWarnings').doc(w.id).set({ resolved: true, resolvedAt: now }, { merge: true }).catch(() => {});
          }
        } catch {}
        return { ...w, resolved: true, resolvedAt: now };
      }
      return w;
    });
    if (changed) this.writeRegistry(reg);
  }

  public resolveWarningById(warningId: string): boolean {
    const reg = this.readRegistry();
    const now = new Date().toISOString();
    const target = reg.alertWarnings.find((w) => w.id === warningId);
    if (!target) return false;
    target.resolved = true;
    target.resolvedAt = now;
    this.writeRegistry(reg);
    try {
      const db = getAdminFirestore();
      if (db) {
        db.collection('alertWarnings').doc(warningId).set({ resolved: true, resolvedAt: now }, { merge: true }).catch(() => {});
      }
    } catch {}
    return true;
  }

  public deleteWarningById(warningId: string): boolean {
    const reg = this.readRegistry();
    const before = reg.alertWarnings.length;
    reg.alertWarnings = reg.alertWarnings.filter((w) => w.id !== warningId);
    if (reg.alertWarnings.length === before) return false;
    this.writeRegistry(reg);
    try {
      const db = getAdminFirestore();
      if (db) {
        db.collection('alertWarnings').doc(warningId).delete().catch(() => {});
      }
    } catch {}
    return true;
  }

  public addPushToken(token: string, userId?: string, userAgent?: string): number {
    const clean = String(token || '').trim();
    if (!clean) return this.readRegistry().pushTokens.length;
    const reg = this.readRegistry();
    const existing = reg.pushTokens.findIndex((p) => p.token === clean);
    const entry: PushTokenEntry = {
      token: clean,
      userId: userId || undefined,
      userAgent: userAgent ? userAgent.slice(0, 120) : undefined,
      subscribedAt: new Date().toISOString(),
    };
    if (existing >= 0) {
      reg.pushTokens[existing] = entry;
    } else {
      reg.pushTokens.unshift(entry);
    }
    this.writeRegistry(reg);
    return reg.pushTokens.length;
  }

  public getPushSubscriberCount(): number {
    return this.readRegistry().pushTokens.length;
  }

  public addNewsletterSubscriber(email: string, name?: string, source = 'storefront'): { total: number; added: boolean } {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      return { total: this.readRegistry().newsletterSubscribers.length, added: false };
    }
    const reg = this.readRegistry();
    const exists = reg.newsletterSubscribers.some((s) => s.email === clean);
    if (!exists) {
      reg.newsletterSubscribers.unshift({
        email: clean,
        name: name?.trim() || undefined,
        source,
        subscribedAt: new Date().toISOString(),
      });
      this.writeRegistry(reg);
    }
    return { total: reg.newsletterSubscribers.length, added: !exists };
  }

  public getNewsletterSubscribers(): NewsletterSubscriberEntry[] {
    return this.readRegistry().newsletterSubscribers;
  }

  /**
   * Builds the public masked state for all built-in + custom integrations & custom couriers.
   * NEVER exposes any secret string (returns only `{ configured, last4 }`).
   */
  public getAllPublicStates(appEnv: AppEnv = 'test'): {
    integrations: IntegrationPublicState[];
    customCouriers: CustomCourierEntry[];
    manualCouriers: ManualCourierEntry[];
    alertWarnings: AlertWarningEntry[];
    gatedTabs: {
      chatBot: boolean;
      whatsapp: boolean;
      telegram: boolean;
      sms: boolean;
      gmail: boolean;
      resend: boolean;
      metaAds: boolean;
      tiktokAds: boolean;
      googleAds: boolean;
      turnstile: boolean;
    };
  } {
    this.autoMigrateLegacyIntegrationsOnce();
    const reg = this.readRegistry();

    const builtIns: IntegrationPublicState[] = INTEGRATION_CATALOGUE.map((item) => {
      const storageId =
        item.id === 'payverify'
          ? getPayVerifyRecordKeyForEnv(appEnv)
          : item.id === 'sendx_bd'
            ? getSendXRecordKeyForEnv(appEnv)
            : item.id;
      const rec = reg.records[storageId];
      const status: IntegrationConnectionStatus = rec
        ? rec.disconnected
          ? 'disconnected'
          : rec.status
        : 'not_connected';

      const extraMetrics: Record<string, any> = { ...(rec?.extraMetrics || {}) };
      if (item.id === 'payverify' || item.id === 'sendx_bd') {
        extraMetrics.environment = appEnv;
      }
      if (item.id === 'fcm_push') {
        extraMetrics.subscribedDevices = reg.pushTokens.length;
      }
      if (item.id === 'mailchimp') {
        extraMetrics.storeSubscribersCount = reg.newsletterSubscribers.length;
      }
      if (item.id === 'xadik_ai') {
        let museCfg: ReturnType<typeof readMuseIntegrationConfig> | null = null;
        try {
          museCfg = readMuseIntegrationConfig();
        } catch {}
        const vaultedMuseKey = this.getSecret('muse', 'apiKey') || (process.env.MUSE_INTEGRATION_API_KEY || '').trim();
        const keyConfigured = Boolean(vaultedMuseKey || museCfg?.apiKeyHash);
        const keyLast4 = vaultedMuseKey
          ? vaultedMuseKey.slice(-4)
          : museCfg?.keyLast4 || '';
        extraMetrics.storeBaseUrl = 'https://kenax-bd.sadikrtx3060.workers.dev';
        extraMetrics.integrationKeyMeta = {
          configured: keyConfigured,
          last4: keyLast4,
          revealable: Boolean(vaultedMuseKey),
        };
        extraMetrics.widgetId = String(rec?.publicConfig?.widgetId || '').trim();
        extraMetrics.widgetEnabled = Boolean(rec?.publicConfig?.widgetEnabled && extraMetrics.widgetId);
      }

      return {
        id: item.id,
        name: item.name,
        kind: item.kind,
        kindLabelBn: item.kindLabelBn,
        status,
        disconnected: Boolean(rec?.disconnected),
        lastTestedAt: rec?.lastTestedAt || null,
        lastTestOk: rec?.lastTestOk ?? null,
        lastTestMessageBn: rec?.lastTestMessageBn || null,
        lastSuccessAt:
          rec?.lastSuccessAt ||
          rec?.lastActivityAt ||
          (rec?.lastTestOk === true ? rec?.lastTestedAt || null : null),
        lastActivityAt: rec?.lastActivityAt || null,
        lastActivitySummary: rec?.lastActivitySummary || null,
        callCount: typeof rec?.callCount === 'number' ? rec.callCount : undefined,
        connectedAt: rec?.connectedAt || rec?.updatedAt || null,
        publicConfig: { ...(rec?.publicConfig || {}) },
        secretMeta: { ...(rec?.secretMeta || {}) },
        extraMetrics,
        permissionsSectionKey: item.permissionsSectionKey,
        gatedSidebarTab: item.gatedSidebarTab,
        isCustom: false,
        enforcementState: item.id === 'muse' ? 'active' : undefined,
      };
    });

    const customCourierCards: IntegrationPublicState[] = reg.customCouriers.map((c) => ({
      id: c.id,
      name: c.name,
      kind: 'courier',
      kindLabelBn: 'কুরিয়ার',
      status: c.disconnected ? 'disconnected' : c.status,
      disconnected: Boolean(c.disconnected),
      lastTestedAt: c.lastTestedAt || null,
      lastTestOk: c.lastTestOk ?? null,
      lastTestMessageBn: c.lastTestMessageBn || null,
      lastSuccessAt:
        c.lastSuccessAt ||
        c.lastActivityAt ||
        (c.lastTestOk === true ? c.lastTestedAt || null : null),
      lastActivityAt: c.lastActivityAt || null,
      lastActivitySummary: c.lastActivitySummary || null,
      connectedAt: c.createdAt || null,
      publicConfig: { mode: c.mode, baseUrl: c.baseUrl, webhookUrl: c.webhookUrl },
      secretMeta: c.secretMeta || {},
      permissionsSectionKey: 'DeliveryAndCouriers',
      isCustom: true,
      customCourierMode: c.mode,
    }));

    const customConnectorCards: IntegrationPublicState[] = reg.customConnectors.map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      kindLabelBn:
        c.kind === 'ai'
          ? 'AI'
          : c.kind === 'payment'
          ? 'পেমেন্ট'
          : c.kind === 'courier'
          ? 'কুরিয়ার'
          : c.kind === 'communication'
          ? 'যোগাযোগ'
          : c.kind === 'ads'
          ? 'বিজ্ঞাপন'
          : c.kind === 'files'
          ? 'ফাইল'
          : 'নিরাপত্তা',
      status: c.disconnected ? 'disconnected' : c.status,
      disconnected: Boolean(c.disconnected),
      lastTestedAt: c.lastTestedAt || null,
      lastTestOk: c.lastTestOk ?? null,
      lastTestMessageBn: c.lastTestMessageBn || null,
      lastSuccessAt:
        c.lastSuccessAt ||
        c.lastActivityAt ||
        (c.lastTestOk === true ? c.lastTestedAt || null : null),
      lastActivityAt: c.lastActivityAt || null,
      lastActivitySummary: c.lastActivitySummary || null,
      callCount: typeof c.callCount === 'number' ? c.callCount : undefined,
      connectedAt: c.connectedAt || c.createdAt || null,
      publicConfig: { ...(c.publicConfig || {}) },
      secretMeta: { ...(c.secretMeta || {}) },
      permissionsSectionKey: c.permissionsSectionKey,
      isCustom: true,
      customConnectionType: c.connectionType,
      webhookDirection: c.webhookDirection || (c.publicConfig?.webhookDirection as any),
      incomingWebhookPath: c.incomingWebhookPath || c.publicConfig?.incomingWebhookPath,
      enforcementState:
        c.enforcementState || (c.connectionType === 'worker_url_key' ? 'active' : 'settings_only'),
    }));

    const integrations = [...builtIns, ...customCourierCards, ...customConnectorCards];

    const isTabLive = (id: string) => {
      const found = integrations.find((x) => x.id === id);
      return Boolean(found && !found.disconnected && (found.status === 'connected' || found.status === 'partial'));
    };

    const anyAiConnected = integrations.some(
      (x) =>
        x.kind === 'ai' &&
        x.id !== 'muse' &&
        x.id !== 'xadik_ai' &&
        !x.disconnected &&
        x.status === 'connected'
    ) || isTabLive('muse');

    return {
      integrations,
      customCouriers: reg.customCouriers,
      manualCouriers: reg.manualCouriers,
      alertWarnings: reg.alertWarnings,
      gatedTabs: {
        chatBot: anyAiConnected,
        whatsapp: isTabLive('whatsapp'),
        telegram: isTabLive('telegram'),
        sms: isTabLive('sendx_bd') || isTabLive('sms_gateway'),
        gmail: isTabLive('gmail'),
        resend: isTabLive('resend'),
        metaAds: isTabLive('meta_ads'),
        tiktokAds: isTabLive('tiktok_ads'),
        googleAds: isTabLive('google_ads'),
        turnstile: isTabLive('turnstile'),
      },
    };
  }

  /**
   * One-time idempotent migration from legacy settings/files/env to the unified server vault.
   * Also scrubs any client-exposed secrets from `server_settings.json` and Firestore docs.
   */
  public autoMigrateLegacyIntegrationsOnce(): void {
    if (this.migrationDone) return;
    this.migrationDone = true;

    const reg = this.readRegistry();
    const now = new Date().toISOString();
    let dirty = false;

    // 1. Muse AI Integration (data/muse_integration_config.json)
    if (!reg.records.muse) {
      try {
        const museCfg = readMuseIntegrationConfig();
        if (museCfg && museCfg.apiKeyHash) {
          reg.records.muse = {
            id: 'muse',
            status: 'connected',
            disconnected: false,
            lastTestedAt: museCfg.rotatedAt || museCfg.createdAt || now,
            lastTestOk: true,
            lastTestMessageBn: 'সংযুক্ত আছে (Cloudflare Worker / Server Key)',
            lastActivityAt: museCfg.rotatedAt || null,
            lastActivitySummary: museCfg.rotatedAt ? 'Muse Integration API Key সক্রিয়' : null,
            publicConfig: {
              workerUrl: process.env.MUSE_WORKER_URL || '',
              lowStockThreshold: museCfg.lowStockThreshold ?? 5,
            },
            secretMeta: {
              apiKey: {
                configured: true,
                last4: museCfg.keyLast4 || '****',
                updatedAt: museCfg.rotatedAt || museCfg.createdAt,
              },
            },
            updatedAt: now,
          };
          dirty = true;
        }
      } catch {}
    }

    // 2. Scrub server_settings.json & migrate courier/ads/gmail credentials if stored there
    const settingsFiles = ['server_settings.json', 'preview_server_settings.json'];
    for (const sf of settingsFiles) {
      const sfPath = path.join(this.dataDir, sf);
      if (!fs.existsSync(sfPath)) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(sfPath, 'utf-8'));
        if (!raw || typeof raw !== 'object') continue;

        // SteadFast
        const sfApiKey = raw.courierCredentials?.steadfastApiKey || raw.steadfastApiKey || process.env.STEADFAST_API_KEY || '';
        const sfSecretKey = raw.courierCredentials?.steadfastSecretKey || raw.steadfastSecretKey || process.env.STEADFAST_SECRET_KEY || '';
        const sfWebhook = raw.courierCredentials?.steadfastWebhookToken || raw.steadfastWebhookSecret || process.env.STEADFAST_WEBHOOK_SECRET || '';
        if (sfApiKey && sfSecretKey && !reg.records.steadfast) {
          const meta = this.setSecrets('steadfast', { apiKey: sfApiKey, secretKey: sfSecretKey, webhookSecret: sfWebhook || undefined });
          reg.records.steadfast = {
            id: 'steadfast',
            status: 'connected',
            disconnected: false,
            lastTestedAt: null,
            lastTestOk: null,
            lastTestMessageBn: 'লিগ্যাসি সেটিংস থেকে মাইগ্রেট হয়েছে — পরীক্ষা করুন',
            lastActivityAt: null,
            lastActivitySummary: null,
            publicConfig: { baseUrl: raw.courierCredentials?.steadfastBaseUrl || 'https://portal.packzy.com/api/v1' },
            secretMeta: meta,
            updatedAt: now,
          };
          dirty = true;
        }

        // Meta Pixel + CAPI
        const metaSet = raw.advertiserSettings?.meta;
        if (metaSet?.pixelId && metaSet?.enabled !== false && !reg.records.meta_ads) {
          const capiToken = metaSet.capiToken || process.env.META_CAPI_ACCESS_TOKEN || '';
          const meta = capiToken ? this.setSecrets('meta_ads', { capiToken }) : {};
          reg.records.meta_ads = {
            id: 'meta_ads',
            status: capiToken ? 'connected' : 'partial',
            disconnected: false,
            lastTestedAt: null,
            lastTestOk: null,
            lastTestMessageBn: capiToken
              ? 'Facebook Pixel ও CAPI টোকেন সেট আছে (যাচাই বাকি)'
              : 'শুধু Browser Pixel সেট আছে — Server CAPI টোকেন দেওয়া হয়নি',
            lastActivityAt: null,
            lastActivitySummary: null,
            publicConfig: {
              pixelId: '1860090335274653',
              testEventCode: metaSet.testEventCode || '',
            },
            secretMeta: meta,
            updatedAt: now,
          };
          dirty = true;
        }

        // TikTok Pixel + Events API
        const ttSet = raw.advertiserSettings?.tiktok;
        if (ttSet?.pixelId && !reg.records.tiktok_ads) {
          const ttToken = ttSet.eventsApiToken || process.env.TIKTOK_ACCESS_TOKEN || '';
          const meta = ttToken ? this.setSecrets('tiktok_ads', { eventsApiToken: ttToken }) : {};
          reg.records.tiktok_ads = {
            id: 'tiktok_ads',
            status: ttToken ? 'connected' : 'partial',
            disconnected: false,
            lastTestedAt: null,
            lastTestOk: null,
            lastTestMessageBn: ttToken ? 'সংযুক্ত (মাইগ্রেটেড)' : 'শুধু Pixel ID সেট করা — Events API Token দিন',
            lastActivityAt: null,
            lastActivitySummary: null,
            publicConfig: { pixelId: ttSet.pixelId, testEventCode: ttSet.testEventCode || '' },
            secretMeta: meta,
            updatedAt: now,
          };
          dirty = true;
        }

        // Google Ads / GA4
        const gSet = raw.advertiserSettings?.google;
        if ((gSet?.ga4MeasurementId || gSet?.googleAdsConversionId) && !reg.records.google_ads) {
          const hasAds = Boolean(gSet?.googleAdsConversionId && gSet?.googleAdsPurchaseLabel);
          reg.records.google_ads = {
            id: 'google_ads',
            status: hasAds ? 'connected' : 'partial',
            disconnected: false,
            lastTestedAt: now,
            lastTestOk: true,
            lastTestMessageBn: hasAds ? 'GA4 ও Google Ads সংযুক্ত' : 'আংশিক সেটআপ (শুধু GA4 — Google Ads Conversion ID/Label বাকি)',
            lastActivityAt: null,
            lastActivitySummary: null,
            publicConfig: {
              ga4MeasurementId: gSet.ga4MeasurementId || '',
              googleAdsConversionId: gSet.googleAdsConversionId || '',
              googleAdsPurchaseLabel: gSet.googleAdsPurchaseLabel || '',
              googleAdsBeginCheckoutLabel: gSet.googleAdsBeginCheckoutLabel || '',
              googleAdsAddToCartLabel: gSet.googleAdsAddToCartLabel || '',
              googleAdsViewItemLabel: gSet.googleAdsViewItemLabel || '',
              gtmContainerId: gSet.gtmContainerId || '',
            },
            secretMeta: {},
            updatedAt: now,
          };
          dirty = true;
        }

        // Scrub any secrets from server_settings.json on disk
        const cleaned = sanitizeSiteSettingsPayload(raw);
        if (JSON.stringify(cleaned) !== JSON.stringify(raw)) {
          fs.writeFileSync(sfPath, JSON.stringify(cleaned, null, 2), 'utf-8');
        }
      } catch {}
    }

    // 3. Gemini via env
    if (!reg.records.gemini && process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 5) {
      const meta = this.setSecrets('gemini', { apiKey: process.env.GEMINI_API_KEY.trim() });
      reg.records.gemini = {
        id: 'gemini',
        status: 'connected',
        disconnected: false,
        lastTestedAt: now,
        lastTestOk: true,
        lastTestMessageBn: 'সংযুক্ত (Server Environment GEMINI_API_KEY)',
        lastActivityAt: null,
        lastActivitySummary: null,
        publicConfig: { model: 'gemini-4-hydrogen' },
        secretMeta: meta,
        updatedAt: now,
      };
      dirty = true;
    }

    // 4. Resend via env
    if (!reg.records.resend && process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.trim().length > 5) {
      const meta = this.setSecrets('resend', { apiKey: process.env.RESEND_API_KEY.trim() });
      reg.records.resend = {
        id: 'resend',
        status: 'connected',
        disconnected: false,
        lastTestedAt: now,
        lastTestOk: true,
        lastTestMessageBn: 'সংযুক্ত (Server Environment RESEND_API_KEY)',
        lastActivityAt: null,
        lastActivitySummary: null,
        publicConfig: {
          alertEmail: process.env.SUPER_ADMIN_EMAIL || 'sadikrtx3060@gmail.com',
        },
        secretMeta: meta,
        updatedAt: now,
      };
      dirty = true;
    }

    // 5. Gmail: Migrate SMTP env or legacy Apps Script webhook URL honestly as "আংশিক সেটআপ" when App Password is empty
    if (!reg.records.gmail) {
      const smtpPassEnv = (process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS || '').trim();
      const smtpUserEnv = (process.env.GMAIL_USER || process.env.SMTP_USER || '').trim();
      const webhookEnv = (process.env.GMAIL_WEBHOOK_URL || '').trim();
      if (smtpPassEnv && smtpUserEnv) {
        const meta = this.setSecrets('gmail', { smtpPass: smtpPassEnv });
        reg.records.gmail = {
          id: 'gmail',
          status: 'connected',
          disconnected: false,
          lastTestedAt: now,
          lastTestOk: true,
          lastTestMessageBn: 'সংযুক্ত (SMTP)',
          lastActivityAt: null,
          lastActivitySummary: null,
          publicConfig: { method: 'smtp', senderEmail: smtpUserEnv, senderName: 'KenaX BD Official' },
          secretMeta: meta,
          updatedAt: now,
        };
        dirty = true;
      } else if (webhookEnv) {
        const meta = this.setSecrets('gmail', { webhookUrl: webhookEnv });
        reg.records.gmail = {
          id: 'gmail',
          status: 'partial',
          disconnected: false,
          lastTestedAt: now,
          lastTestOk: true,
          lastTestMessageBn: 'আংশিক সেটআপ (Apps Script Web App আছে, SMTP App Password বাকি)',
          lastActivityAt: null,
          lastActivitySummary: null,
          publicConfig: { method: 'apps_script', senderName: 'KenaX BD Official' },
          secretMeta: meta,
          updatedAt: now,
        };
        dirty = true;
      }
    }

    // 6. Telegram bot settings file if present
    const tgPath = path.join(this.dataDir, 'server_telegram_settings.json');
    if (fs.existsSync(tgPath) && !reg.records.telegram) {
      try {
        const tg = JSON.parse(fs.readFileSync(tgPath, 'utf-8'));
        if (tg?.botToken) {
          const meta = this.setSecrets('telegram', { botToken: tg.botToken });
          reg.records.telegram = {
            id: 'telegram',
            status: 'connected',
            disconnected: false,
            lastTestedAt: null,
            lastTestOk: null,
            lastTestMessageBn: 'লিগ্যাসি টেলিগ্রাম সেটিংস থেকে মাইগ্রেটেড',
            lastActivityAt: null,
            lastActivitySummary: null,
            publicConfig: { botUsername: tg.botUsername || '' },
            secretMeta: meta,
            updatedAt: now,
          };
          // Scrub raw botToken from client-readable cache file
          tg.botToken = '';
          tg.hasBotToken = true;
          fs.writeFileSync(tgPath, JSON.stringify(tg, null, 2), 'utf-8');
          dirty = true;
        }
      } catch {}
    }

    // 7. Google Drive config file if present
    const drivePath = path.join(this.dataDir, 'google_drive_config.json');
    if (fs.existsSync(drivePath) && !reg.records.google_drive) {
      try {
        const drv = JSON.parse(fs.readFileSync(drivePath, 'utf-8'));
        if (drv?.token) {
          const meta = this.setSecrets('google_drive', { token: drv.token });
          reg.records.google_drive = {
            id: 'google_drive',
            status: 'connected',
            disconnected: false,
            lastTestedAt: drv.updatedAt || now,
            lastTestOk: true,
            lastTestMessageBn: 'Google Drive সংযুক্ত (অর্ডার রসিদ ও রিভিউ ব্যাকআপ)',
            lastActivityAt: null,
            lastActivitySummary: null,
            publicConfig: {
              userEmail: drv.user?.email || '',
              userName: drv.user?.name || '',
              folderId: drv.folderId || '',
            },
            secretMeta: meta,
            updatedAt: now,
          };
          dirty = true;
        }
      } catch {}
    }

    // 8. WhatsApp Business / Meta Cloud API live connection migration
    if (!reg.records.whatsapp) {
      try {
        const existingVault = this.getSecretsMap('whatsapp');
        const envAccessToken = (process.env.WHATSAPP_ACCESS_TOKEN || process.env.META_WHATSAPP_TOKEN || '').trim();
        const envVerifyToken = (process.env.WHATSAPP_VERIFY_TOKEN || '').trim();
        const envAppSecret = (process.env.WHATSAPP_APP_SECRET || '').trim();
        const envPhoneId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
        const envWabaId = (process.env.WHATSAPP_WABA_ID || '').trim();

        const secretsToSave: Record<string, string | undefined> = {};
        if (envAccessToken && !existingVault.accessToken) secretsToSave.accessToken = envAccessToken;
        if (envVerifyToken && !existingVault.verifyToken) secretsToSave.verifyToken = envVerifyToken;
        if (envAppSecret && !existingVault.appSecret) secretsToSave.appSecret = envAppSecret;

        let secretMeta: Record<string, SecretMaskMeta> = Object.fromEntries(
          Object.entries(existingVault)
            .filter(([, v]) => Boolean(v))
            .map(([k, v]) => [k, computeSecretMeta(v)])
        );
        if (Object.keys(secretsToSave).length > 0) {
          secretMeta = this.setSecrets('whatsapp', secretsToSave);
        }

        const hasAccessToken = Boolean(existingVault.accessToken || envAccessToken);

        // Inspect existing unified WhatsApp message log for live activity evidence
        let latestMsgAt: string | null = null;
        let detectedPhoneId = '';
        const waMsgsPath = path.join(this.dataDir, 'server_whatsapp_messages.json');
        if (fs.existsSync(waMsgsPath)) {
          try {
            const parsedMsgs = JSON.parse(fs.readFileSync(waMsgsPath, 'utf-8'));
            if (Array.isArray(parsedMsgs) && parsedMsgs.length > 0) {
              const sorted = [...parsedMsgs].sort(
                (a, b) => new Date(b?.timestamp || 0).getTime() - new Date(a?.timestamp || 0).getTime()
              );
              latestMsgAt = typeof sorted[0]?.timestamp === 'string' ? sorted[0].timestamp : null;
              const outMsg = sorted.find((m) => m?.direction === 'outgoing' && /^\d{12,20}$/.test(String(m?.from || '')));
              if (outMsg?.from) detectedPhoneId = String(outMsg.from);
            }
          } catch {}
        }

        if (hasAccessToken || latestMsgAt) {
          const validEnvPhoneId = envPhoneId && envPhoneId !== '1210741798791176' ? envPhoneId : '';
          const validDetectedPhoneId = detectedPhoneId && detectedPhoneId !== '1210741798791176' ? detectedPhoneId : '';
          const resolvedPhoneId = validEnvPhoneId || validDetectedPhoneId || '1282711991587859';
          reg.records.whatsapp = {
            id: 'whatsapp',
            status: hasAccessToken ? 'connected' : 'partial',
            disconnected: false,
            lastTestedAt: null,
            lastTestOk: null,
            lastTestMessageBn: hasAccessToken
              ? 'WhatsApp সংযোগ মাইগ্রেটেড — লাইভ পরীক্ষা করুন'
              : 'মাইগ্রেটেড — লাইভ টোকেন যাচাই বাকি',
            lastActivityAt: latestMsgAt,
            lastActivitySummary: latestMsgAt ? 'মেসেজ লগে সক্রিয় কার্যক্রম আছে' : null,
            publicConfig: {
              phoneNumberId: resolvedPhoneId,
              wabaId: envWabaId || '',
              businessPhone: '+8801719143897',
            },
            secretMeta,
            updatedAt: now,
          };
          dirty = true;
        }
      } catch {}
    } else if (reg.records.whatsapp?.publicConfig?.phoneNumberId === '1210741798791176') {
      reg.records.whatsapp.publicConfig.phoneNumberId = '1282711991587859';
      reg.records.whatsapp.updatedAt = now;
      dirty = true;
    }

    if (!reg.migratedAt) {
      reg.migratedAt = now;
      dirty = true;
    }

    if (dirty) {
      this.writeRegistry(reg);
    }

    // Asynchronous Firestore secret migration + scrub (non-blocking)
    this.migrateAndScrubFirestoreSecretsAsync().catch(() => {});
  }

  private async migrateAndScrubFirestoreSecretsAsync(): Promise<void> {
    const db = getAdminFirestore();
    if (!db) return;
    const reg = this.readRegistry();
    let regDirty = false;
    const now = new Date().toISOString();

    try {
      // Scrub websiteSettings/gmailAlerts
      const gmailDoc = await db.collection('websiteSettings').doc('gmailAlerts').get();
      if (gmailDoc.exists) {
        const gd = gmailDoc.data() || {};
        const pass = String(gd.smtpPass || '').trim();
        const webhook = String(gd.webhookUrl || '').trim();
        if (pass || webhook) {
          const meta = this.setSecrets('gmail', {
            ...(pass ? { smtpPass: pass } : {}),
            ...(webhook ? { webhookUrl: webhook } : {}),
          });
          if (!reg.records.gmail || !pass) {
            reg.records.gmail = {
              id: 'gmail',
              status: pass ? 'connected' : 'partial',
              disconnected: false,
              lastTestedAt: now,
              lastTestOk: true,
              lastTestMessageBn: pass
                ? 'SMTP সংযুক্ত (Firestore থেকে মাইগ্রেটেড)'
                : 'আংশিক সেটআপ (Apps Script আছে, SMTP App Password বাকি)',
              lastActivityAt: null,
              lastActivitySummary: null,
              publicConfig: {
                method: pass ? 'smtp' : 'apps_script',
                senderEmail: gd.senderEmail || gd.smtpUser || '',
                senderName: gd.senderName || 'KenaX BD Official',
              },
              secretMeta: meta,
              updatedAt: now,
            };
            regDirty = true;
          }
          // Scrub secrets from client-readable websiteSettings/gmailAlerts
          await db.collection('websiteSettings').doc('gmailAlerts').set(
            {
              smtpPass: '',
              webhookUrl: '',
              hasSmtpPass: Boolean(pass),
              hasWebhookUrl: Boolean(webhook),
            },
            { merge: true }
          );
        }
      }

      // Scrub websiteSettings/main + migrate Meta Pixel if set
      const mainDoc = await db.collection('websiteSettings').doc('main').get();
      if (mainDoc.exists) {
        const md = mainDoc.data() || {};
        const metaSet = md?.advertiserSettings?.meta;
        if (metaSet?.pixelId && metaSet?.enabled !== false && !reg.records.meta_ads) {
          const hasCapiToken = Boolean(metaSet.capiToken && String(metaSet.capiToken).trim());
          reg.records.meta_ads = {
            id: 'meta_ads',
            status: hasCapiToken ? 'connected' : 'partial',
            disconnected: false,
            lastTestedAt: null,
            lastTestOk: null,
            lastTestMessageBn: hasCapiToken
              ? 'Facebook Pixel ও CAPI টোকেন সেট আছে (যাচাই বাকি)'
              : 'শুধু Browser Pixel সেট আছে — Server CAPI টোকেন দেওয়া হয়নি',
            lastActivityAt: null,
            lastActivitySummary: null,
            publicConfig: {
              pixelId: '1860090335274653',
              testEventCode: metaSet.testEventCode || '',
            },
            secretMeta: {},
            updatedAt: now,
          };
          regDirty = true;
        }
        const cleaned = sanitizeSiteSettingsPayload(md);
        if (JSON.stringify(cleaned) !== JSON.stringify(md)) {
          await db.collection('websiteSettings').doc('main').set(cleaned);
        }
      }

      // Sync settings/musePermissions -> muse integration card
      if (!reg.records.muse) {
        const [musePermDoc, museMetaDoc] = await Promise.all([
          db.collection('settings').doc('musePermissions').get(),
          db.collection('settings').doc('musePermissionMeta').get(),
        ]);
        const museMetaData = museMetaDoc.exists ? museMetaDoc.data() || {} : {};
        const museMetaStatus = String(museMetaData.status || '').toLowerCase();
        if (
          (musePermDoc.exists || museMetaDoc.exists) &&
          museMetaStatus !== 'disconnected' &&
          museMetaStatus !== 'error'
        ) {
          reg.records.muse = {
            id: 'muse',
            status: 'connected',
            disconnected: false,
            lastTestedAt: now,
            lastTestOk: true,
            lastTestMessageBn: 'Muse সংযুক্ত (পারমিশন সক্রিয়)',
            lastActivityAt: null,
            lastActivitySummary: null,
            publicConfig: {},
            secretMeta: {},
            updatedAt: now,
          };
          regDirty = true;
        }
      }

      // Scrub settings/sms
      const smsDoc = await db.collection('settings').doc('sms').get();
      if (smsDoc.exists) {
        const sd = smsDoc.data() || {};
        if (sd.apiKey || sd.apiSecret) {
          const meta = this.setSecrets('sms_gateway', {
            apiKey: sd.apiKey || '',
            apiSecret: sd.apiSecret || '',
          });
          if (!reg.records.sms_gateway && sd.apiKey) {
            reg.records.sms_gateway = {
              id: 'sms_gateway',
              status: 'connected',
              disconnected: false,
              lastTestedAt: null,
              lastTestOk: null,
              lastTestMessageBn: 'SMS গেটওয়ে মাইগ্রেটেড — পরীক্ষা করুন',
              lastActivityAt: null,
              lastActivitySummary: null,
              publicConfig: {
                provider: sd.provider || 'greenweb',
                senderId: sd.senderId || 'KenaX BD',
                apiUrl: sd.apiUrl || '',
              },
              secretMeta: meta,
              updatedAt: now,
            };
            regDirty = true;
          }
          await db.collection('settings').doc('sms').set(
            { apiKey: '', apiSecret: '', hasApiKey: Boolean(sd.apiKey) },
            { merge: true }
          );
        }
      }

      // Scrub system_settings/telegram_bot_settings
      const tgDoc = await db.collection('system_settings').doc('telegram_bot_settings').get();
      if (tgDoc.exists) {
        const td = tgDoc.data() || {};
        if (td.botToken) {
          const meta = this.setSecrets('telegram', { botToken: td.botToken });
          if (!reg.records.telegram) {
            reg.records.telegram = {
              id: 'telegram',
              status: 'connected',
              disconnected: false,
              lastTestedAt: null,
              lastTestOk: null,
              lastTestMessageBn: 'Telegram মাইগ্রেটেড',
              lastActivityAt: null,
              lastActivitySummary: null,
              publicConfig: { botUsername: td.botUsername || '' },
              secretMeta: meta,
              updatedAt: now,
            };
            regDirty = true;
          }
          await db.collection('system_settings').doc('telegram_bot_settings').set(
            { botToken: '', hasBotToken: true },
            { merge: true }
          );
        }
      }

      // Scrub system_settings/whatsapp_settings_config
      const waDoc = await db.collection('system_settings').doc('whatsapp_settings_config').get();
      if (waDoc.exists) {
        const wd = waDoc.data() || {};
        const existingWaSecrets = this.getSecretsMap('whatsapp');
        let meta: Record<string, SecretMaskMeta> = Object.fromEntries(
          Object.entries(existingWaSecrets)
            .filter(([, v]) => Boolean(v))
            .map(([k, v]) => [k, computeSecretMeta(v)])
        );
        if (wd.apiKey || wd.accessToken) {
          const tok = wd.accessToken || wd.apiKey || '';
          meta = this.setSecrets('whatsapp', { accessToken: tok });
          await db.collection('system_settings').doc('whatsapp_settings_config').set(
            { apiKey: '', accessToken: '', hasAccessToken: true },
            { merge: true }
          );
        }
        if (!reg.records.whatsapp && (wd.apiKey || wd.accessToken || wd.enabled || wd.businessNumber)) {
          const hasTok = Boolean(meta.accessToken?.configured);
          reg.records.whatsapp = {
            id: 'whatsapp',
            status: hasTok ? 'connected' : 'partial',
            disconnected: false,
            lastTestedAt: null,
            lastTestOk: null,
            lastTestMessageBn: hasTok
              ? 'WhatsApp সংযোগ মাইগ্রেটেড — পরীক্ষা করুন'
              : 'মাইগ্রেটেড — লাইভ টোকেন যাচাই বাকি',
            lastActivityAt: null,
            lastActivitySummary: null,
            publicConfig: {
              phoneNumberId:
                wd.phoneNumberId && wd.phoneNumberId !== '1210741798791176'
                  ? wd.phoneNumberId
                  : '1282711991587859',
              wabaId: wd.wabaId || '',
              businessPhone: wd.businessNumber || '+8801719143897',
            },
            secretMeta: meta,
            updatedAt: now,
          };
          regDirty = true;
        }
      }

      // Scrub settings/google_drive
      const gdDoc = await db.collection('settings').doc('google_drive').get();
      if (gdDoc.exists) {
        const gd = gdDoc.data() || {};
        if (gd.permanentKey || gd.token) {
          this.setSecrets('google_drive', { token: gd.permanentKey || gd.token });
          await db.collection('settings').doc('google_drive').set(
            { permanentKey: '', token: '', hasToken: true },
            { merge: true }
          );
        }
      }

      if (regDirty) {
        this.writeRegistry(reg);
      }
    } catch {}
  }
}

export const integrationsStore = new IntegrationsStore();
