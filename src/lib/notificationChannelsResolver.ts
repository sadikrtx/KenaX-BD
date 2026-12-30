import { doc, getDoc, setDoc } from 'firebase/firestore';
import { IS_PRODUCTION_ENV } from './appEnv.ts';
import {
  db,
  getEmailLogsFromDB,
  getGmailAlertSettingsFromDB,
  getSettingsFromDB,
  getSMSSettingsFromDB,
} from './firebase.ts';
import {
  CATALOGUE_BY_ID,
  INTEGRATION_CATALOGUE,
  type AlertChannelId,
  type AlertChannelPublicState,
  type IntegrationConnectionStatus,
  type IntegrationPublicState,
  type ManualCourierEntry,
} from './integrationCatalogue.ts';
import {
  deriveGmailConnectionState,
  getActiveGmailSettings,
} from './emailService.ts';
import {
  dispatchIntegrationsUpdated,
  fetchAlertChannels,
  fetchGatedTabs,
  fetchIntegrationsHub,
  fetchIntegrationsSummary,
  getCachedMetaCapiBadge,
  type GatedTabsSnapshot,
  type IntegrationsHubSnapshot,
} from './integrationsApiClient.ts';
import { getTelegramSettingsFromDB } from './telegramBotService.ts';
import { getWhatsAppSettingsFromDB } from './whatsappService.ts';
import { isCourierConfiguredInSettings } from '../utils/deliveryZoneHelper.ts';

const PUBLIC_SNAPSHOT_COLLECTION = 'websiteSettings';
const PUBLIC_SNAPSHOT_DOC = 'integrationsPublicSnapshot';
const LOCAL_SNAPSHOT_KEY = 'kenax_integrations_public_snapshot_v1';

const SECRET_CONFIG_KEYS = new Set([
  'apiKey',
  'apiSecret',
  'secretKey',
  'smtpPass',
  'appPassword',
  'password',
  'webhookUrl',
  'webhookSecret',
  'botToken',
  'accessToken',
  'token',
  'permanentKey',
  'capiToken',
  'eventsApiToken',
  'clientSecret',
  'appSecret',
  'verifyToken',
  'resendApiKey',
]);

export interface IntegrationsPublicSnapshotDoc {
  integrations?: IntegrationPublicState[];
  channels?: AlertChannelPublicState[];
  gatedTabs?: GatedTabsSnapshot['gatedTabs'];
  manualCouriers?: ManualCourierEntry[];
  updatedAt?: string;
}

function sanitizePublicConfig(cfg: Record<string, any> | undefined | null): Record<string, any> {
  if (!cfg || typeof cfg !== 'object') return {};
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(cfg)) {
    if (SECRET_CONFIG_KEYS.has(k)) continue;
    if (k.toLowerCase().includes('secret') || k.toLowerCase().includes('password')) continue;
    out[k] = v;
  }
  return out;
}

function sanitizeIntegrationPublicState(item: IntegrationPublicState): IntegrationPublicState {
  return {
    ...item,
    publicConfig: sanitizePublicConfig(item.publicConfig),
    secretMeta: item.secretMeta && typeof item.secretMeta === 'object' ? item.secretMeta : {},
  };
}

function sanitizeChannelPublicState(ch: AlertChannelPublicState): AlertChannelPublicState {
  return {
    ...ch,
    publicConfig: sanitizePublicConfig(ch.publicConfig),
    secretMeta: ch.secretMeta && typeof ch.secretMeta === 'object' ? ch.secretMeta : {},
  };
}

function readLocalSnapshot(): IntegrationsPublicSnapshotDoc | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(LOCAL_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as IntegrationsPublicSnapshotDoc) : null;
  } catch {
    return null;
  }
}

function writeLocalSnapshot(next: IntegrationsPublicSnapshotDoc): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCAL_SNAPSHOT_KEY, JSON.stringify(next));
    }
  } catch {}
}


// Anti auto-disconnect: a transient summary/hub read that merely fails to
// re-confirm must never downgrade a known-connected integration. Only an
// explicit disconnected flag/status (owner/merchant disconnect) downgrades.
function isExplicitDisconnect(item: any): boolean {
  return Boolean(item?.disconnected) || String(item?.status || '').toLowerCase() === 'disconnected';
}
function stickyConnectedMerge(prev: IntegrationPublicState | undefined, next: IntegrationPublicState): IntegrationPublicState {
  if (!prev || prev.disconnected || prev.status !== 'connected') return next;
  if (isExplicitDisconnect(next)) return next;
  if (next.status === 'connected') return next;
  const secretMeta: Record<string, any> = { ...(next.secretMeta || {}) };
  for (const [k, v] of Object.entries(prev.secretMeta || {})) {
    if ((v as any)?.configured && !secretMeta[k]?.configured) secretMeta[k] = v;
  }
  return {
    ...next,
    status: 'connected',
    disconnected: false,
    lastTestOk: prev.lastTestOk ?? next.lastTestOk,
    lastTestedAt: next.lastTestedAt || prev.lastTestedAt,
    lastTestMessageBn: prev.lastTestMessageBn || next.lastTestMessageBn,
    publicConfig: { ...(prev.publicConfig || {}), ...(next.publicConfig || {}) },
    secretMeta,
    extraMetrics: { ...(prev.extraMetrics || {}), ...(next.extraMetrics || {}) },
  };
}
function applyStickyConnected(prevList: IntegrationPublicState[] | undefined, nextList: IntegrationPublicState[]): IntegrationPublicState[] {
  const prevById = new Map((prevList || []).filter((i) => i?.id).map((i) => [i.id, i]));
  return nextList.map((n) => stickyConnectedMerge(prevById.get(n.id), n));
}

// Synchronous last-known snapshot for first paint: known-connected cards must
// render Connected immediately, never flash Not connected while checks run.
export function getCachedIntegrationsSnapshot(): IntegrationPublicState[] {
  const list = readLocalSnapshot()?.integrations;
  return Array.isArray(list) ? list.filter((i) => i?.id) : [];
}

export async function readPublicSnapshotFromStore(): Promise<IntegrationsPublicSnapshotDoc | null> {
  const cached = readLocalSnapshot();
  try {
    const snap = await getDoc(doc(db, PUBLIC_SNAPSHOT_COLLECTION, PUBLIC_SNAPSHOT_DOC));
    if (snap.exists()) {
      const remote = snap.data() as IntegrationsPublicSnapshotDoc;
      const merged: IntegrationsPublicSnapshotDoc = {
        ...cached,
        ...remote,
        // Remote snapshot must never downgrade a locally known-connected
        // integration (that downgrade was re-saved and flashed on next load).
        integrations: Array.isArray(remote.integrations)
          ? applyStickyConnected(cached?.integrations, remote.integrations)
          : cached?.integrations,
      };
      writeLocalSnapshot(merged);
      return merged;
    }
  } catch {
    // Public snapshot unavailable or offline; fallback to local cache
  }
  return cached;
}

export async function savePublicSnapshotToFirestore(
  partial: IntegrationsPublicSnapshotDoc
): Promise<void> {
  const existing = readLocalSnapshot() || {};
  const sanitized: IntegrationsPublicSnapshotDoc = {
    ...existing,
    ...(partial.integrations
      ? {
          integrations: applyStickyConnected(
            existing.integrations,
            partial.integrations.map(sanitizeIntegrationPublicState)
          ),
        }
      : {}),
    ...(partial.channels
      ? { channels: partial.channels.map(sanitizeChannelPublicState) }
      : {}),
    ...(partial.gatedTabs ? { gatedTabs: partial.gatedTabs } : {}),
    ...(partial.manualCouriers ? { manualCouriers: partial.manualCouriers } : {}),
    updatedAt: new Date().toISOString(),
  };

  writeLocalSnapshot(sanitized);

  try {
    await setDoc(doc(db, PUBLIC_SNAPSHOT_COLLECTION, PUBLIC_SNAPSHOT_DOC), sanitized, {
      merge: true,
    });
  } catch {
    // Non-admin or unauthenticated context ignores Firestore write error
  }
}

export function getChannelStatusTone(
  status: string,
  disconnected?: boolean
): 'connected' | 'warning' | 'error' | 'disconnected' {
  if (disconnected || status === 'not_connected' || status === 'disconnected') {
    return 'disconnected';
  }
  if (status === 'error') return 'error';
  if (status === 'partial' || status === 'unverified') return 'warning';
  return 'connected';
}

export function getChannelStatusLabelBn(
  status: string,
  disconnected?: boolean
): string {
  if (disconnected || status === 'disconnected') return 'সংযোগ বিচ্ছিন্ন';
  if (status === 'connected') return 'সংযুক্ত';
  if (status === 'unverified') return 'যাচাই হয়নি';
  if (status === 'partial') return 'আংশিক সেটআপ';
  if (status === 'error') return 'সমস্যা আছে';
  return 'সংযোগ বাকি';
}

async function buildIntegrationsFromFirestoreAndSnapshot(
  storedSnapshot: IntegrationsPublicSnapshotDoc | null
): Promise<IntegrationsHubSnapshot> {
  const prevById = new Map<string, IntegrationPublicState>();
  for (const item of storedSnapshot?.integrations || []) {
    if (item?.id) prevById.set(item.id, item);
  }

  const [
    rawGmail,
    gmailActive,
    emailLogs,
    tgSettings,
    waSettings,
    siteSettings,
    chatBotSnap,
    musePermSnap,
    museMetaSnap,
    smsSettingsSnap,
  ] = await Promise.all([
    getGmailAlertSettingsFromDB().catch(() => null),
    getActiveGmailSettings().catch(() => null),
    getEmailLogsFromDB(40).catch(() => []),
    getTelegramSettingsFromDB().catch(() => null),
    getWhatsAppSettingsFromDB().catch(() => null),
    getSettingsFromDB().catch(() => null),
    getDoc(doc(db, 'websiteSettings', 'chatBotRuntime'))
      .then((s) => (s.exists() ? (s.data() as Record<string, any>) : null))
      .catch(() => null),
    getDoc(doc(db, 'settings', 'musePermissions'))
      .then((s) => (s.exists() ? (s.data() as Record<string, any>) : null))
      .catch(() => null),
    getDoc(doc(db, 'settings', 'musePermissionMeta'))
      .then((s) => (s.exists() ? (s.data() as Record<string, any>) : null))
      .catch(() => null),
    getDoc(doc(db, 'settings', 'sms'))
      .then((s) => (s.exists() ? (s.data() as Record<string, any>) : null))
      .catch(() => null),
  ]);

  // Keep raw sender check accurate for Gmail
  const gmailSettingsForState = rawGmail
    ? {
        ...gmailActive,
        ...rawGmail,
        hasConfiguredSender: Boolean(
          (rawGmail.smtpUser && rawGmail.smtpUser.trim()) ||
            (rawGmail.senderEmail && rawGmail.senderEmail.trim()) ||
            (rawGmail as any).hasSmtpPass ||
            (rawGmail as any).hasWebhookUrl
        ),
      }
    : gmailActive;
  const gmailDerived = deriveGmailConnectionState(gmailSettingsForState, emailLogs);

  const integrations: IntegrationPublicState[] = INTEGRATION_CATALOGUE.map((cat) => {
    const snapRec = prevById.get(cat.id);

    // Base record from snapshot or disconnected default
    let status: IntegrationConnectionStatus = snapRec
      ? snapRec.disconnected
        ? 'disconnected'
        : snapRec.status
      : 'not_connected';
    let disconnected = Boolean(snapRec?.disconnected);
    let lastTestedAt = snapRec?.lastTestedAt || null;
    let lastTestOk = snapRec?.lastTestOk ?? null;
    let lastTestMessageBn = snapRec?.lastTestMessageBn || null;
    let publicConfig: Record<string, any> = { ...(snapRec?.publicConfig || {}) };
    let secretMeta: Record<string, { configured: boolean; last4: string; updatedAt?: string }> = {
      ...(snapRec?.secretMeta || {}),
    };

    if (cat.id === 'gmail') {
      if (!disconnected) {
        if (gmailDerived.status === 'connected') {
          status = 'connected';
          lastTestOk = true;
          lastTestedAt = gmailDerived.lastSuccessAt || lastTestedAt;
          lastTestMessageBn = 'Gmail সংযুক্ত ও যাচাইকৃত';
        } else if (gmailDerived.status === 'unverified') {
          status = 'connected';
          lastTestOk = lastTestOk ?? null;
          lastTestMessageBn = 'সেটআপ সম্পন্ন — টেস্ট ইমেইল যাচাই করুন';
        } else if (gmailDerived.status === 'partial') {
          status = 'partial';
          lastTestMessageBn = 'আংশিক সেটআপ (App Password / Webhook বাকি)';
        } else if (!snapRec) {
          status = 'not_connected';
        }
      }
      if (rawGmail?.senderEmail || rawGmail?.smtpUser) {
        publicConfig = {
          ...publicConfig,
          method: gmailDerived.method,
          senderEmail: rawGmail.senderEmail || rawGmail.smtpUser || publicConfig.senderEmail || '',
          senderName: rawGmail.senderName || publicConfig.senderName || 'KenaX BD Official',
        };
      }
    } else if (cat.id === 'telegram' && tgSettings) {
      const hasToken = Boolean(
        (tgSettings as any).hasBotToken ||
          (tgSettings.botToken && tgSettings.botToken.trim()) ||
          secretMeta.botToken?.configured
      );
      const hasChat = Boolean(
        (tgSettings.superAdminChatId && tgSettings.superAdminChatId.trim()) ||
          (Array.isArray(tgSettings.adminChatIds) && tgSettings.adminChatIds.length > 0) ||
          publicConfig.superAdminChatId
      );
      if (!disconnected) {
        if (hasToken && hasChat) {
          status = 'connected';
          lastTestMessageBn = lastTestMessageBn || 'Telegram Bot কনফিগার করা আছে';
        } else if (hasToken || hasChat) {
          status = 'partial';
          lastTestMessageBn = lastTestMessageBn || 'আংশিক সেটআপ — Bot Token ও Chat ID দিন';
        }
      }
      publicConfig = {
        ...publicConfig,
        botUsername: tgSettings.botUsername || publicConfig.botUsername || '',
        superAdminChatId: tgSettings.superAdminChatId || publicConfig.superAdminChatId || '',
      };
      if (hasToken && !secretMeta.botToken?.configured) {
        secretMeta.botToken = { configured: true, last4: '****' };
      }
    } else if (cat.id === 'whatsapp' && waSettings) {
      const waAny = waSettings as any;
      const hasToken = Boolean(
        waAny.hasAccessToken ||
          (waSettings.apiKey && waSettings.apiKey.trim()) ||
          waAny.accessToken ||
          secretMeta.accessToken?.configured
      );
      const phoneId = String(waAny.phoneNumberId || publicConfig.phoneNumberId || '').trim();
      if (!disconnected) {
        if (hasToken && phoneId) {
          status = 'connected';
          lastTestMessageBn = lastTestMessageBn || 'Meta WhatsApp Cloud API কনফিগার করা আছে';
        } else if (hasToken || phoneId || waAny.businessNumber) {
          status = 'partial';
          lastTestMessageBn = lastTestMessageBn || 'আংশিক সেটআপ — Phone Number ID ও Access Token দিন';
        }
      }
      publicConfig = {
        ...publicConfig,
        ...(phoneId ? { phoneNumberId: phoneId } : {}),
        ...(waAny.businessNumber ? { businessPhone: waAny.businessNumber } : {}),
      };
      if (hasToken && !secretMeta.accessToken?.configured) {
        secretMeta.accessToken = { configured: true, last4: '****' };
      }
    } else if (cat.id === 'meta_ads') {
      const metaCfg = siteSettings?.advertiserSettings?.meta;
      const cachedMetaBadge = getCachedMetaCapiBadge();
      const pixelId = String(metaCfg?.pixelId || publicConfig.pixelId || '').trim();
      const hasCapi = Boolean(
        secretMeta.capiToken?.configured ||
          metaCfg?.hasCapiToken ||
          cachedMetaBadge?.configured ||
          (metaCfg?.capiToken && metaCfg.capiToken.trim())
      );
      if (hasCapi && !secretMeta.capiToken?.configured) {
        secretMeta.capiToken = {
          configured: true,
          last4: cachedMetaBadge?.last4 || metaCfg?.capiTokenLast4 || '',
          updatedAt: cachedMetaBadge?.updatedAt,
        };
      }
      if (!disconnected && (pixelId || hasCapi) && metaCfg?.enabled !== false) {
        status = hasCapi ? 'connected' : 'partial';
        lastTestOk = hasCapi ? lastTestOk : null;
        lastTestMessageBn = hasCapi
          ? 'Facebook Pixel ও CAPI টোকেন সেট আছে'
          : 'শুধু Browser Pixel সেট আছে — Server CAPI টোকেন দেওয়া হয়নি';
        publicConfig = { ...publicConfig, ...(pixelId ? { pixelId } : {}) };
      }
    } else if (cat.id === 'tiktok_ads') {
      const ttCfg = siteSettings?.advertiserSettings?.tiktok;
      const pixelId = String(ttCfg?.pixelId || publicConfig.pixelId || '').trim();
      const hasEvents = Boolean(secretMeta.eventsApiToken?.configured || (ttCfg?.eventsApiToken && ttCfg.eventsApiToken.trim()));
      if (!disconnected && pixelId && ttCfg?.enabled !== false) {
        status = hasEvents ? 'connected' : 'partial';
        publicConfig = { ...publicConfig, pixelId };
      }
    } else if (cat.id === 'google_ads') {
      const gCfg = siteSettings?.advertiserSettings?.google;
      const ga4 = String(gCfg?.ga4MeasurementId || publicConfig.ga4MeasurementId || '').trim();
      const convId = String(gCfg?.googleAdsConversionId || publicConfig.googleAdsConversionId || '').trim();
      const label = String(gCfg?.googleAdsPurchaseLabel || publicConfig.googleAdsPurchaseLabel || '').trim();
      if (!disconnected && (ga4 || convId) && gCfg?.enabled !== false) {
        status = convId && label ? 'connected' : 'partial';
        publicConfig = {
          ...publicConfig,
          ga4MeasurementId: ga4,
          googleAdsConversionId: convId,
          googleAdsPurchaseLabel: label,
        };
      }
    } else if (cat.id === 'muse') {
      const museMetaStatus = String(museMetaSnap?.status || '').toLowerCase();
      const hasMusePermissions = Boolean(musePermSnap || museMetaSnap);
      if (
        !disconnected &&
        hasMusePermissions &&
        museMetaStatus !== 'disconnected' &&
        museMetaStatus !== 'error'
      ) {
        status = 'connected';
        lastTestOk = true;
        lastTestedAt =
          lastTestedAt ||
          (typeof museMetaSnap?.lastSyncAt === 'string' ? museMetaSnap.lastSyncAt : null);
        lastTestMessageBn = lastTestMessageBn || 'Muse সংযুক্ত (পারমিশন সক্রিয়)';
      }
    } else if (cat.id === 'sms_gateway' && smsSettingsSnap) {
      const hasSmsKey = Boolean(
        smsSettingsSnap.hasApiKey ||
          (smsSettingsSnap.apiKey && String(smsSettingsSnap.apiKey).trim()) ||
          secretMeta.apiKey?.configured
      );
      if (!disconnected && hasSmsKey) {
        status = 'connected';
        lastTestMessageBn = lastTestMessageBn || 'SMS গেটওয়ে কনফিগার করা আছে';
        if (!secretMeta.apiKey?.configured) {
          secretMeta.apiKey = { configured: true, last4: '****' };
        }
      }
      publicConfig = {
        ...publicConfig,
        ...(smsSettingsSnap.provider ? { provider: smsSettingsSnap.provider } : {}),
        ...(smsSettingsSnap.senderId ? { senderId: smsSettingsSnap.senderId } : {}),
      };
    } else if (cat.kind === 'courier') {
      const creds: Record<string, any> = (siteSettings as any)?.courierCredentials || {};
      const ver = creds.verifications?.[cat.id] || creds.verifications?.[cat.id.toLowerCase()];
      if (
        !disconnected &&
        (isCourierConfiguredInSettings(cat.id, siteSettings) || ver?.status === 'success')
      ) {
        status = 'connected';
        lastTestOk = ver?.status === 'success' ? true : lastTestOk;
        lastTestedAt = ver?.checkedAt || lastTestedAt;
        lastTestMessageBn = lastTestMessageBn || ver?.message || 'সংযুক্ত আছে';
      }
    } else if (cat.id === 'gemini') {
      const snapBrain = Array.isArray(chatBotSnap?.brains)
        ? chatBotSnap.brains.find((b: any) => b?.id === 'gemini' || b?.provider === 'gemini')
        : null;
      if (!disconnected && (snapBrain?.connected || snapBrain?.isConnected || siteSettings?.aiBotActiveBrainId === 'gemini')) {
        status = 'connected';
        lastTestOk = snapBrain?.lastTestOk ?? lastTestOk;
        lastTestedAt = snapBrain?.lastTestedAt || lastTestedAt;
      }
    }

    return {
      id: cat.id,
      name: cat.name,
      kind: cat.kind,
      kindLabelBn: cat.kindLabelBn,
      status,
      disconnected,
      lastTestedAt,
      lastTestOk,
      lastTestMessageBn,
      lastSuccessAt:
        snapRec?.lastSuccessAt ||
        snapRec?.lastActivityAt ||
        (lastTestOk === true ? lastTestedAt : null) ||
        null,
      lastActivityAt: snapRec?.lastActivityAt || null,
      lastActivitySummary: snapRec?.lastActivitySummary || null,
      callCount: snapRec?.callCount,
      connectedAt: snapRec?.connectedAt || null,
      publicConfig,
      secretMeta,
      extraMetrics: snapRec?.extraMetrics || {},
      permissionsSectionKey: cat.permissionsSectionKey,
      gatedSidebarTab: cat.gatedSidebarTab,
      isCustom: false,
    };
  });

  // Preserve any custom integrations recorded in snapshot
  for (const extra of storedSnapshot?.integrations || []) {
    if (extra?.isCustom && !CATALOGUE_BY_ID[extra.id]) {
      integrations.push(extra);
    }
  }

  const isLive = (id: string) => {
    const rec = integrations.find((x) => x.id === id);
    return Boolean(rec && !rec.disconnected && (rec.status === 'connected' || rec.status === 'partial'));
  };

  const anyAiConnected =
    integrations.some(
      (x) =>
        x.kind === 'ai' &&
        x.id !== 'muse' &&
        x.id !== 'xadik_ai' &&
        !x.disconnected &&
        x.status === 'connected'
    ) ||
    isLive('muse') ||
    Boolean(chatBotSnap && Number(chatBotSnap.connectedCount || 0) > 0);

  const gatedTabs: GatedTabsSnapshot['gatedTabs'] = {
    chatBot: storedSnapshot?.gatedTabs?.chatBot ?? anyAiConnected,
    whatsapp: isLive('whatsapp'),
    telegram: isLive('telegram'),
    sms: isLive('sms_gateway'),
    gmail: isLive('gmail'),
    resend: isLive('resend'),
    metaAds: isLive('meta_ads'),
    tiktokAds: isLive('tiktok_ads'),
    googleAds: isLive('google_ads'),
    turnstile: isLive('turnstile'),
  };

  return {
    ok: true,
    integrations,
    customCouriers: [],
    manualCouriers: storedSnapshot?.manualCouriers || [],
    alertWarnings: [],
    gatedTabs,
    museWorkerSnippet: '',
  };
}

export async function resolveCanonicalIntegrationsHub(): Promise<IntegrationsHubSnapshot> {
  if (!IS_PRODUCTION_ENV) {
    try {
      const res = await fetchIntegrationsHub();
      if (res?.ok && Array.isArray(res.integrations)) {
        res.integrations = applyStickyConnected(readLocalSnapshot()?.integrations, res.integrations);
        savePublicSnapshotToFirestore({
          integrations: res.integrations,
          gatedTabs: res.gatedTabs,
          manualCouriers: res.manualCouriers,
        }).catch(() => {});
        return res;
      }
    } catch {
      // Express API unavailable — derive from Firestore + public snapshot
    }
  }

  const snapshot = await readPublicSnapshotFromStore();
  const hub = await buildIntegrationsFromFirestoreAndSnapshot(snapshot);
  try {
    const summary = await fetchIntegrationsSummary();
    if (summary?.ok && Array.isArray(summary.integrations) && summary.integrations.length > 0) {
      const byId = new Map(hub.integrations.map((it) => [it.id, it]));
      for (const s of summary.integrations) {
        if (!s?.id) continue;
        const raw: Record<string, any> = s as Record<string, any>;
        const existing = byId.get(s.id);
        const mergedStatus: IntegrationConnectionStatus =
          s.status === 'connected'
            ? 'connected'
            : existing?.status === 'connected' && !isExplicitDisconnect(s)
              ? 'connected'
              : s.status === 'partial'
                ? 'partial'
                : existing?.status || 'not_connected';
        if (existing) {
          byId.set(s.id, {
            ...existing,
            status: mergedStatus,
            disconnected: s.status === 'connected' ? false : existing.disconnected,
            lastTestedAt: (typeof raw.lastTestedAt === 'string' && raw.lastTestedAt) || existing.lastTestedAt,
            lastTestOk: s.status === 'connected' ? true : existing.lastTestOk,
            lastTestMessageBn: (typeof raw.lastTestMessageBn === 'string' && raw.lastTestMessageBn) || existing.lastTestMessageBn,
            publicConfig: { ...existing.publicConfig, ...(s.publicConfig || {}) },
            secretMeta: Object.fromEntries([...Object.entries(s.secretMeta || {}), ...Object.entries(existing.secretMeta || {}).filter(([k, v]: any) => v?.configured && !(s.secretMeta as any)?.[k]?.configured)]),
            extraMetrics: { ...(existing.extraMetrics || {}), ...(s.extraMetrics || {}) },
          });
        }
      }
      hub.integrations = Array.from(byId.values());
    }
  } catch {
    // Worker summary unavailable — keep Firestore baseline
  }
  hub.integrations = applyStickyConnected(snapshot?.integrations, hub.integrations);
  return hub;
}

export async function resolveCanonicalAlertChannels(): Promise<{
  ok: boolean;
  channels: AlertChannelPublicState[];
  whatsappWorkerSnippet?: string;
}> {
  if (!IS_PRODUCTION_ENV) {
    try {
      const res = await fetchAlertChannels();
      if (res?.ok && Array.isArray(res.channels)) {
        savePublicSnapshotToFirestore({
          channels: res.channels,
        }).catch(() => {});
        return res;
      }
    } catch {
      // Express API unavailable — derive canonical channels from Firestore + public snapshot
    }
  }

  const [snapshot, hub, rawGmail, gmailActive, emailLogs, tgSettings, waSettings, smsSettings] =
    await Promise.all([
      readPublicSnapshotFromStore(),
      resolveCanonicalIntegrationsHub(),
      getGmailAlertSettingsFromDB().catch(() => null),
      getActiveGmailSettings().catch(() => null),
      getEmailLogsFromDB(40).catch(() => []),
      getTelegramSettingsFromDB().catch(() => null),
      getWhatsAppSettingsFromDB().catch(() => null),
      getSMSSettingsFromDB().catch(() => null),
    ]);

  const snapChannelById = new Map<AlertChannelId, AlertChannelPublicState>();
  for (const c of snapshot?.channels || []) {
    if (c?.channel) snapChannelById.set(c.channel, c);
  }
  const hubById = new Map<string, IntegrationPublicState>();
  for (const it of hub.integrations) {
    hubById.set(it.id, it);
  }

  // 1. Email (Resend or Gmail SMTP/Webhook)
  const resendInt = hubById.get('resend');
  const gmailInt = hubById.get('gmail');
  const prevEmail = snapChannelById.get('Email');
  const gmailForDerived = rawGmail
    ? {
        ...gmailActive,
        ...rawGmail,
        hasConfiguredSender: Boolean(
          (rawGmail.smtpUser && rawGmail.smtpUser.trim()) ||
            (rawGmail.senderEmail && rawGmail.senderEmail.trim()) ||
            (rawGmail as any).hasSmtpPass ||
            (rawGmail as any).hasWebhookUrl
        ),
      }
    : gmailActive;
  const gmailDerived = deriveGmailConnectionState(gmailForDerived, emailLogs);

  const resendReady = Boolean(
    resendInt && !resendInt.disconnected && resendInt.status === 'connected'
  );
  const gmailFullyConfigured =
    !gmailInt?.disconnected &&
    (gmailDerived.status === 'connected' || gmailDerived.status === 'unverified');
  const gmailPartial =
    !gmailInt?.disconnected && gmailDerived.status === 'partial';

  const emailConnected = Boolean(
    resendReady ||
      gmailFullyConfigured ||
      (!rawGmail && !gmailInt?.disconnected && prevEmail?.connected)
  );
  const emailStatus: AlertChannelPublicState['status'] = !emailConnected && !gmailPartial
    ? 'not_connected'
    : prevEmail?.lastTestOk === false
    ? 'error'
    : resendReady || gmailDerived.status === 'connected'
    ? 'connected'
    : gmailDerived.status === 'unverified'
    ? 'unverified'
    : gmailPartial
    ? 'partial'
    : 'connected';

  const emailChannel: AlertChannelPublicState = {
    channel: 'Email',
    nameBn: 'ইমেইল (Email)',
    providerLabelBn: resendReady
      ? 'Resend ইমেইল সার্ভিস'
      : gmailFullyConfigured
      ? 'Gmail SMTP'
      : gmailPartial
      ? 'Gmail (আংশিক সেটআপ)'
      : prevEmail?.providerLabelBn && prevEmail.connected
      ? prevEmail.providerLabelBn
      : 'সংযুক্ত নয়',
    connected: emailConnected,
    enabled: Boolean(
      emailConnected &&
        (resendReady
          ? prevEmail
            ? prevEmail.enabled !== false
            : true
          : rawGmail
          ? rawGmail.enabled !== false
          : prevEmail?.enabled !== false)
    ),
    status: emailStatus,
    publicConfig: {
      ...(prevEmail?.publicConfig || {}),
      senderEmail: rawGmail?.senderEmail || rawGmail?.smtpUser || gmailInt?.publicConfig?.senderEmail || '',
    },
    secretMeta: {
      ...(prevEmail?.secretMeta || {}),
      ...(gmailInt?.secretMeta || {}),
    },
    lastTestedAt: gmailDerived.lastSuccessAt || prevEmail?.lastTestedAt || resendInt?.lastTestedAt || null,
    lastTestOk:
      gmailDerived.status === 'connected'
        ? true
        : prevEmail?.lastTestOk ?? resendInt?.lastTestOk ?? null,
    lastTestMessageBn:
      prevEmail?.lastTestMessageBn ||
      (emailStatus === 'connected'
        ? 'ইমেইল চ্যানেল সংযুক্ত ও সক্রিয়'
        : emailStatus === 'unverified'
        ? 'কনফিগার সম্পন্ন — টেস্ট ইমেইল দিয়ে যাচাই করুন'
        : emailStatus === 'partial'
        ? 'আংশিক সেটআপ — App Password বা Webhook বাকি'
        : 'সংযোগ বাকি — Resend API Key বা Gmail SMTP দিন'),
  };

  // 2. WhatsApp
  const waInt = hubById.get('whatsapp');
  const prevWa = snapChannelById.get('WhatsApp');
  const waAny = (waSettings || {}) as any;
  const waConnected = Boolean(
    !waInt?.disconnected &&
      (waInt?.status === 'connected' ||
        (waAny.hasAccessToken && waAny.phoneNumberId) ||
        (!waSettings && !waInt && prevWa?.connected))
  );
  const waPartial = Boolean(!waConnected && !waInt?.disconnected && waInt?.status === 'partial');
  const waLastTestOk = prevWa?.lastTestOk ?? waInt?.lastTestOk ?? null;
  const waHasLiveEvidence = Boolean(waLastTestOk === true || waInt?.lastActivityAt);
  const waChannel: AlertChannelPublicState = {
    channel: 'WhatsApp',
    nameBn: 'হোয়াটসঅ্যাপ (WhatsApp)',
    providerLabelBn: waConnected
      ? 'Meta WhatsApp Cloud API'
      : waPartial
      ? 'WhatsApp (আংশিক সেটআপ)'
      : 'Meta WhatsApp Cloud API',
    connected: waConnected,
    enabled: Boolean(waConnected && (waSettings ? waSettings.enabled !== false : prevWa?.enabled !== false)),
    status:
      waConnected && waLastTestOk === false
        ? 'error'
        : waConnected && waHasLiveEvidence
        ? 'connected'
        : waConnected
        ? 'unverified'
        : waPartial
        ? 'partial'
        : 'not_connected',
    publicConfig: {
      ...(prevWa?.publicConfig || {}),
      ...(waInt?.publicConfig || {}),
    },
    secretMeta: {
      ...(prevWa?.secretMeta || {}),
      ...(waInt?.secretMeta || {}),
    },
    lastTestedAt: prevWa?.lastTestedAt || waInt?.lastTestedAt || null,
    lastTestOk: prevWa?.lastTestOk ?? waInt?.lastTestOk ?? null,
    lastTestMessageBn:
      prevWa?.lastTestMessageBn ||
      waInt?.lastTestMessageBn ||
      (waConnected
        ? 'Meta WhatsApp Cloud API প্রস্তুত'
        : 'সংযোগ বাকি — Meta Cloud API তথ্য দিন'),
  };

  // 3. Telegram
  const tgInt = hubById.get('telegram');
  const prevTg = snapChannelById.get('Telegram');
  const tgHasToken = Boolean(
    (tgSettings as any)?.hasBotToken ||
      tgInt?.secretMeta?.botToken?.configured ||
      (!tgSettings && prevTg?.secretMeta?.botToken?.configured)
  );
  const tgChatId = String(
    tgSettings?.superAdminChatId ||
      tgInt?.publicConfig?.superAdminChatId ||
      (!tgSettings ? prevTg?.publicConfig?.chatId : '') ||
      ''
  ).trim();
  const tgConnected = Boolean(
    !tgInt?.disconnected &&
      ((tgHasToken && tgChatId) ||
        tgInt?.status === 'connected' ||
        (!tgSettings && !tgInt && prevTg?.connected))
  );
  const tgPartial = Boolean(
    !tgConnected &&
      !tgInt?.disconnected &&
      (tgHasToken || tgChatId || tgInt?.status === 'partial')
  );
  const tgChannel: AlertChannelPublicState = {
    channel: 'Telegram',
    nameBn: 'টেলিগ্রাম (Telegram)',
    providerLabelBn: tgSettings?.botUsername
      ? `Telegram (@${tgSettings.botUsername})`
      : 'Telegram Bot API',
    connected: tgConnected,
    enabled: Boolean(tgConnected && (tgSettings ? tgSettings.enabled !== false : prevTg?.enabled)),
    status:
      tgConnected && prevTg?.lastTestOk === false
        ? 'error'
        : tgConnected
        ? 'connected'
        : tgPartial
        ? 'partial'
        : 'not_connected',
    publicConfig: {
      ...(prevTg?.publicConfig || {}),
      chatId: tgChatId,
      botUsername: tgSettings?.botUsername || tgInt?.publicConfig?.botUsername || '',
    },
    secretMeta: {
      ...(prevTg?.secretMeta || {}),
      ...(tgInt?.secretMeta || {}),
      ...(tgHasToken ? { botToken: { configured: true, last4: '****' } } : {}),
    },
    lastTestedAt: prevTg?.lastTestedAt || tgInt?.lastTestedAt || null,
    lastTestOk: prevTg?.lastTestOk ?? tgInt?.lastTestOk ?? null,
    lastTestMessageBn:
      prevTg?.lastTestMessageBn ||
      tgInt?.lastTestMessageBn ||
      (tgConnected ? 'Telegram Bot প্রস্তুত' : 'সংযোগ বাকি — Bot Token ও Chat ID দিন'),
  };

  // 4. SMS
  const smsInt = hubById.get('sms_gateway');
  const prevSms = snapChannelById.get('SMS');
  const smsConnected = Boolean(
    !smsInt?.disconnected &&
      (smsInt?.status === 'connected' || (!smsInt && prevSms?.connected))
  );
  const smsPartial = Boolean(!smsConnected && !smsInt?.disconnected && smsInt?.status === 'partial');
  const smsProvider = String(
    smsSettings?.provider || prevSms?.publicConfig?.provider || smsInt?.publicConfig?.provider || 'bulksmsbd'
  ).trim();
  const smsLastTestOk = prevSms?.lastTestOk ?? smsInt?.lastTestOk ?? null;
  const smsChannel: AlertChannelPublicState = {
    channel: 'SMS',
    nameBn: 'এসএমএস (SMS)',
    providerLabelBn: smsConnected ? `SMS গেটওয়ে (${smsProvider})` : 'SMS গেটওয়ে (সংযুক্ত নয়)',
    connected: smsConnected,
    enabled: Boolean(
      smsConnected && (smsSettings ? smsSettings.enabled !== false : prevSms ? prevSms.enabled !== false : true)
    ),
    status:
      smsConnected && smsLastTestOk === false
        ? 'error'
        : smsConnected
        ? 'connected'
        : smsPartial
        ? 'partial'
        : 'not_connected',
    publicConfig: {
      ...(prevSms?.publicConfig || {}),
      ...(smsInt?.publicConfig || {}),
      provider: smsProvider,
      ...(smsSettings?.senderId ? { senderId: smsSettings.senderId } : {}),
    },
    secretMeta: {
      ...(prevSms?.secretMeta || {}),
      ...(smsInt?.secretMeta || {}),
    },
    lastTestedAt: prevSms?.lastTestedAt || smsInt?.lastTestedAt || null,
    lastTestOk: smsLastTestOk,
    lastTestMessageBn:
      prevSms?.lastTestMessageBn ||
      smsInt?.lastTestMessageBn ||
      (smsConnected ? 'SMS গেটওয়ে প্রস্তুত' : 'সংযোগ বাকি — SMS API Key ও Sender ID দিন'),
  };

  return {
    ok: true,
    channels: [emailChannel, waChannel, tgChannel, smsChannel],
  };
}

export async function resolveCanonicalGatedTabs(): Promise<GatedTabsSnapshot> {
  if (!IS_PRODUCTION_ENV) {
    try {
      const res = await fetchGatedTabs();
      if (res?.ok && res.gatedTabs) {
        savePublicSnapshotToFirestore({
          gatedTabs: res.gatedTabs,
          manualCouriers: res.manualCouriers,
        }).catch(() => {});
        return res;
      }
    } catch {
      // Hosting fallback: derive from canonical Hub + Firestore
    }
  }

  const hub = await resolveCanonicalIntegrationsHub();
  return {
    ok: true,
    gatedTabs: hub.gatedTabs,
    customCouriers: [],
    manualCouriers: hub.manualCouriers || [],
  };
}

export async function updateChannelConfigInSnapshot(
  channel: AlertChannelId,
  patch: Partial<AlertChannelPublicState>
): Promise<void> {
  const existing = (await readPublicSnapshotFromStore()) || {};
  const list = Array.isArray(existing.channels) ? [...existing.channels] : [];
  const idx = list.findIndex((c) => c.channel === channel);
  if (idx >= 0) {
    list[idx] = sanitizeChannelPublicState({ ...list[idx], ...patch });
  } else {
    list.push(
      sanitizeChannelPublicState({
        channel,
        nameBn: channel,
        providerLabelBn: patch.providerLabelBn || channel,
        connected: Boolean(patch.connected),
        enabled: Boolean(patch.enabled),
        status: patch.status || (patch.connected ? 'connected' : 'not_connected'),
        publicConfig: patch.publicConfig || {},
        secretMeta: patch.secretMeta || {},
        lastTestedAt: patch.lastTestedAt || null,
        lastTestOk: patch.lastTestOk ?? null,
        lastTestMessageBn: patch.lastTestMessageBn || null,
      })
    );
  }
  await savePublicSnapshotToFirestore({ channels: list });
  dispatchIntegrationsUpdated();
}

// Local-only cache of reconciled card states so the next first paint seeds
// Connected immediately. Sticky: a transient downgrade never overwrites a
// known-connected entry; explicit disconnect still wins.
export function cacheIntegrationsSnapshot(integrations: IntegrationPublicState[]): void {
  if (!Array.isArray(integrations) || integrations.length === 0) return;
  const existing = readLocalSnapshot() || {};
  writeLocalSnapshot({
    ...existing,
    integrations: applyStickyConnected(
      existing.integrations,
      integrations.map(sanitizeIntegrationPublicState)
    ),
    updatedAt: new Date().toISOString(),
  });
}
