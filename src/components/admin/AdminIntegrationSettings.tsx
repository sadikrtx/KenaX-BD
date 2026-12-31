import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
  Lock,
  Plus,
  Trash2,
  PowerOff,
  Sliders,
  MoreVertical,
  Plug,
  X,
  Copy,
  Check,
  Bot,
  Bell,
  ChevronDown,
  XCircle,
  MinusCircle,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase.ts';
import { buildBackendApiUrl, IS_TEST_ENV } from '../../lib/appEnv.ts';
import type { Order, Product, SiteSettings, UserRole, StaffUser } from '../../types/index.ts';
import {
  getCourierVerificationState,
  isCourierConnectedInHub,
  type CourierHubStatusMap,
} from '../../utils/deliveryZoneHelper.ts';
import {
  CATALOGUE_BY_ID,
  INTEGRATION_CATALOGUE,
  type IntegrationKind,
  type IntegrationPublicState,
  type ManualCourierEntry,
} from '../../lib/integrationCatalogue.ts';
import {
  INTEGRATIONS_UPDATED_EVENT,
  deleteCustomIntegration,
  deleteManualCourier,
  fetchStorefrontXadikWidgetConfig,
  fetchXadikHandshakeStatus,
  getCachedMetaCapiBadge,
  reconnectIntegration,  testIntegration,
  setCachedMetaCapiBadge,
} from '../../lib/integrationsApiClient.ts';
import {
  runClientIntegrationTest,
  type IntegrationTestOutcome,
} from '../../lib/integrationHealthTester.ts';
import { cacheIntegrationsSnapshot, getCachedIntegrationsSnapshot, resolveCanonicalIntegrationsHub } from '../../lib/notificationChannelsResolver.ts';
import {
  AI_BRAINS_UPDATED_EVENT,
  fetchAiAssistantKeyStatus,
  type AiProviderKeyStatus,
} from '../../lib/chatBotApiClient.ts';
import {
  readAiKeyStatusSnapshot,
  readXadikHandshakeSnapshot,
  writeAiKeyStatusSnapshot,
  writeXadikHandshakeSnapshot,
} from '../../lib/aiStatusSnapshot.ts';
import {
  resolveWhatsAppConnectionState,
  type WhatsAppConfigStatusPayload,
} from '../../lib/whatsappAutomationHelpers.ts';
import { IntegrationSetupModal } from './integrations/IntegrationSetupModal.tsx';
import { CustomCourierModal } from './integrations/CustomCourierModal.tsx';
import { CustomIntegrationWizardModal } from './integrations/CustomIntegrationWizardModal.tsx';
import {
  DisconnectConfirmModal,
  KeyManagementModal,
} from './integrations/IntegrationKeyModals.tsx';
import { IntegrationLogo } from './integrations/IntegrationLogo.tsx';
import { XadikManageModal } from './integrations/XadikAiCard.tsx';
import { SendXBdConnectDialog } from './integrations/SendXBdConnectDialog.tsx';
import {
  AiAssistantSetupPanel,
  TelegramStaffAlertsCard,
} from './integrations/AiAssistantSetupPanel.tsx';
import { useHistoryModal } from '../../utils/navigationHistory.ts';
import { useLanguage } from '../../context/LanguageContext.tsx';

export interface AdminIntegrationSettingsProps {
  settings: SiteSettings;
  orders?: Order[];
  products?: Product[];
  onUpdateSettings: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  currentUserRole?: UserRole;
  currentStaff?: StaffUser | null;
  onRecordAuditLog?: (
    action: string,
    module: string,
    targetId: string,
    details: string
  ) => void;
  onNavigateToPermissions?: (sectionKey?: string) => void;
  onNavigateToTab?: (tabId: string) => void;
}

type CategoryGroupId = 'payment' | 'courier' | 'marketing' | 'chat' | 'sms' | 'files_security';

interface DisplayGroupDef {
  id: CategoryGroupId;
  titleBn: string;
  titleEn: string;
  ids: string[];
  fallbackKinds: IntegrationKind[];
}

const DISPLAY_GROUPS: DisplayGroupDef[] = [
  {
    id: 'payment',
    titleBn: 'পেমেন্ট',
    titleEn: 'Payment',
    ids: ['bkash', 'nagad', 'rocket', 'sslcommerz', 'shurjopay', 'aamarpay', 'payverify'],
    fallbackKinds: ['payment'],
  },
  {
    id: 'courier',
    titleBn: 'কুরিয়ার',
    titleEn: 'Courier',
    ids: ['steadfast', 'pathao', 'redx', 'carrybee'],
    fallbackKinds: ['courier'],
  },
  {
    id: 'marketing',
    titleBn: 'মার্কেটিং',
    titleEn: 'Marketing',
    ids: ['meta_ads', 'tiktok_ads', 'google_ads', 'meta_catalogue', 'mailchimp'],
    fallbackKinds: ['ads'],
  },
  {
    id: 'chat',
    titleBn: 'চ্যাট',
    titleEn: 'Chat',
    ids: ['whatsapp', 'telegram', 'messenger', 'muse', 'gemini', 'openai', 'xadik_ai'],
    fallbackKinds: ['ai'],
  },
  {
    id: 'sms',
    titleBn: 'SMS ও মেসেজিং',
    titleEn: 'SMS',
    ids: ['sendx_bd', 'sms_gateway', 'gmail', 'resend', 'fcm_push'],
    fallbackKinds: ['communication'],
  },
  {
    id: 'files_security',
    titleBn: 'স্টোরেজ ও নিরাপত্তা',
    titleEn: 'Storage & Security',
    ids: ['cloudinary', 'imgbb', 'google_drive', 'turnstile'],
    fallbackKinds: ['files', 'security'],
  },
];

function formatConsistentDateTime(iso?: string | null, isBn = false): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export const AdminIntegrationSettings: React.FC<AdminIntegrationSettingsProps> = ({
  settings,
  orders,
  products = [],
  onUpdateSettings,
  currentUserRole,
  onNavigateToPermissions,
  onNavigateToTab,
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';
  const isSuperAdmin =
    !currentUserRole || currentUserRole === 'super_admin' || currentRoleIsOwner(currentUserRole);

  const [integrations, setIntegrations] = useState<IntegrationPublicState[]>(() => getCachedIntegrationsSnapshot());
  const [manualCouriers, setManualCouriers] = useState<ManualCourierEntry[]>([]);
  const [museWorkerSnippet, setMuseWorkerSnippet] = useState<string>('');
  const [xadikWidgetState, setXadikWidgetState] = useState<{
    checked: boolean;
    enabled: boolean;
    connected: boolean;
    botOnline: boolean;
    widgetId: string;
    xadikConfirmed: boolean;
    remoteStatus: string;
    apiKeyConfigured: boolean;
    apiKeyLast4: string;
    healthChecked: boolean;
    permissionsChecked: boolean;
    lastSyncedAt: string | null;
    lastAttemptedUrl: string;
    lastError: string;
    isActiveBrain?: boolean;
    botName?: string;
  }>(() => {
    const snap = readXadikHandshakeSnapshot();
    if (snap) {
      return {
        checked: snap.checked,
        enabled: snap.enabled,
        connected: snap.connected,
        botOnline: snap.botOnline,
        widgetId: snap.widgetId,
        xadikConfirmed: snap.xadikConfirmed,
        remoteStatus: snap.remoteStatus,
        apiKeyConfigured: snap.apiKeyConfigured,
        apiKeyLast4: snap.apiKeyLast4,
        healthChecked: snap.healthChecked,
        permissionsChecked: snap.permissionsChecked,
        lastSyncedAt: snap.lastSyncedAt,
        lastAttemptedUrl: snap.lastAttemptedUrl,
        lastError: snap.lastError,
        isActiveBrain: snap.isActiveBrain,
        botName: snap.botName,
      };
    }
    return {
      checked: false,
      enabled: false,
      connected: false,
      botOnline: false,
      widgetId: '',
      xadikConfirmed: false,
      remoteStatus: 'not_connected',
      apiKeyConfigured: false,
      apiKeyLast4: '',
      healthChecked: false,
      permissionsChecked: false,
      lastSyncedAt: null,
      lastAttemptedUrl: '',
      lastError: '',
      isActiveBrain: false,
      botName: '',
    };
  });
  const [aiKeyStatuses, setAiKeyStatuses] = useState<Record<string, AiProviderKeyStatus>>(
    () => readAiKeyStatusSnapshot() || {}
  );
  const [aiKeysLoaded, setAiKeysLoaded] = useState<boolean>(
    () => Boolean(readAiKeyStatusSnapshot())
  );
  const [workerMetaStatus, setWorkerMetaStatus] = useState<{
    checked: boolean;
    configured: boolean;
    last4: string;
    status: string;
    updatedAt?: string;
  }>(() => {
    const cached = getCachedMetaCapiBadge();
    return cached?.configured
      ? { checked: false, configured: true, last4: cached.last4, status: cached.status, updatedAt: cached.updatedAt }
      : { checked: false, configured: false, last4: '', status: 'not_connected' };
  });
  // First paint is a checking state, not "Not connected": skeleton until the
  // first authoritative hub result; later refreshes keep last-known cards.
  const [loading, setLoading] = useState<boolean>(() => getCachedIntegrationsSnapshot().length === 0);
  const [hubLoaded, setHubLoaded] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [activeSectionTab, setActiveSectionTab] = useState<'hub' | 'ai-assistant' | 'telegram-alerts'>('hub');
  const [activeCategory, setActiveCategory] = useState<'all' | CategoryGroupId>('all');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [testOutcome, setTestOutcome] = useState<IntegrationTestOutcome | null>(null);
  const [copiedWorkerUrl, setCopiedWorkerUrl] = useState<boolean>(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [waWebhookOpen, setWaWebhookOpen] = useState<boolean>(false);
  const [waWebhooks, setWaWebhooks] = useState<
    Array<{
      id: string;
      receivedAt: string;
      type: string;
      senderPhone?: string;
      summary: string;
      result?: 'success' | 'failed' | 'ignored';
      rawPayload?: any;
    }>
  >([]);
  const [waConfigStatus, setWaConfigStatus] = useState<WhatsAppConfigStatusPayload | null>(null);
  const [waWebhookLoading, setWaWebhookLoading] = useState<boolean>(false);
  const [waWebhookLoaded, setWaWebhookLoaded] = useState<boolean>(false);
  const [waExpandedLogId, setWaExpandedLogId] = useState<string | null>(null);

  // Modals
  const [setupTargetId, setSetupTargetId] = useState<string | null>(null);
  const [xadikManageTarget, setXadikManageTarget] = useState<IntegrationPublicState | null>(null);
  const [sendxManageOpen, setSendxManageOpen] = useState<boolean>(false);
  const [showCustomCourierModal, setShowCustomCourierModal] = useState<boolean>(false);
  const [showCustomWizardModal, setShowCustomWizardModal] = useState<boolean>(false);
  const [keyModalTarget, setKeyModalTarget] = useState<IntegrationPublicState | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<IntegrationPublicState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'integration' | 'manual_courier';
    id: string;
    name: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  useHistoryModal(Boolean(setupTargetId), () => setSetupTargetId(null), 'integrations-setup-modal');
  useHistoryModal(Boolean(xadikManageTarget), () => setXadikManageTarget(null), 'integrations-xadik-modal');
  useHistoryModal(sendxManageOpen, () => setSendxManageOpen(false), 'integrations-sendx-modal');
  useHistoryModal(showCustomCourierModal, () => setShowCustomCourierModal(false), 'integrations-custom-courier-modal');
  useHistoryModal(showCustomWizardModal, () => setShowCustomWizardModal(false), 'integrations-custom-wizard-modal');
  useHistoryModal(Boolean(keyModalTarget), () => setKeyModalTarget(null), 'integrations-key-modal');
  useHistoryModal(Boolean(disconnectTarget), () => setDisconnectTarget(null), 'integrations-disconnect-modal');
  useHistoryModal(
    Boolean(deleteTarget),
    () => {
      if (!deleting) setDeleteTarget(null);
    },
    'integrations-delete-modal'
  );

  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const lastXadikRemotePollRef = useRef<number>(0);

  const loadWaWebhooksAndStatus = useCallback(async (showSpinner = false) => {
    if (showSpinner) setWaWebhookLoading(true);
    try {
      const res = await fetch('/api/whatsapp/messages', { cache: 'no-store' });
      const ct = String(res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && ct.includes('application/json')) {
        const data = await res.json().catch(() => null);
        if (data) {
          setWaWebhooks(Array.isArray(data.webhooks) ? data.webhooks : []);
          setWaConfigStatus(data.configStatus || null);
        }
      }
    } catch {
      // Keep existing state safely
    } finally {
      setWaWebhookLoaded(true);
      if (showSpinner) setWaWebhookLoading(false);
    }
  }, []);

  const loadHub = useCallback(async () => {
    void loadWaWebhooksAndStatus(false);
    try {
      setLoadError(null);
      const [data, metaStatusRes, xadikPub, aiKeys] = await Promise.all([
        resolveCanonicalIntegrationsHub(),
        fetch(buildBackendApiUrl('/api/meta/status'), { cache: 'no-store' }).catch(() => null),
        fetchStorefrontXadikWidgetConfig().catch(() => null),
        fetchAiAssistantKeyStatus()
          .then((res) => ({ ok: true as const, data: res || {} }))
          .catch(() => ({ ok: false as const, data: {} })),
      ]);
      if (aiKeys.ok && Object.keys(aiKeys.data).length > 0) {
        setAiKeyStatuses(aiKeys.data);
        setAiKeysLoaded(true);
        writeAiKeyStatusSnapshot(aiKeys.data);
      }
      if (xadikPub?.ok) {
        const nextXadik = {
          checked: true,
          enabled: Boolean(xadikPub.enabled && xadikPub.widgetId && xadikPub.xadikConfirmed),
          connected: Boolean(xadikPub.connected && xadikPub.widgetId && xadikPub.xadikConfirmed),
          botOnline: Boolean(
            xadikPub.xadikConfirmed &&
              (xadikPub.botOnline || (xadikPub.isActiveBrain && xadikPub.remoteStatus === 'connected'))
          ),
          widgetId: String(xadikPub.widgetId || '').trim(),
          xadikConfirmed: Boolean(xadikPub.xadikConfirmed && xadikPub.widgetId),
          remoteStatus: String(xadikPub.remoteStatus || (xadikPub.xadikConfirmed ? 'connected' : 'not_connected')),
          apiKeyConfigured: Boolean(xadikPub.apiKeyConfigured),
          apiKeyLast4: String(xadikPub.apiKeyLast4 || ''),
          healthChecked: Boolean(xadikPub.healthChecked),
          permissionsChecked: Boolean(xadikPub.permissionsChecked),
          lastSyncedAt: xadikPub.lastSyncedAt || null,
          lastAttemptedUrl: String(xadikPub.lastAttemptedUrl || ''),
          lastError: String(xadikPub.lastError || ''),
          isActiveBrain: Boolean(xadikPub.isActiveBrain),
          botName: xadikPub.botName || '',
          botLogoUrl: xadikPub.botLogoUrl || '',
          activeProvider: xadikPub.activeProvider,
          activeModel: xadikPub.activeEngine?.activeModel,
        };
        // Anti auto-disconnect: keep last connected state on transient
        // non-confirmation; only explicit disconnected status downgrades.
        const prevSnap = readXadikHandshakeSnapshot();
        const transientDrop =
          prevSnap?.connected && prevSnap?.xadikConfirmed && !nextXadik.connected &&
          String(nextXadik.remoteStatus || '').toLowerCase() !== 'disconnected';
        if (!transientDrop) {
          setXadikWidgetState(nextXadik);
          writeXadikHandshakeSnapshot(nextXadik);
        }

        // Actively probe remote XADIK status once per 15s so merchant-side disconnect shows honestly
        const shouldPollRemote =
          Boolean(xadikPub.widgetId) &&
          (xadikPub.xadikConfirmed || xadikPub.connected) &&
          Date.now() - lastXadikRemotePollRef.current > 15_000;
        if (shouldPollRemote) {
          lastXadikRemotePollRef.current = Date.now();
          void fetchXadikHandshakeStatus(true)
            .then((remote) => {
              if (!remote || !remote.ok) return;
              const confirmed = Boolean(remote.xadikConfirmed && remote.connected);
              // One truth: a poll that merely fails to re-confirm must not flip a
              // connected store to Disconnected (inbox/settings read the snapshot).
              // Only an explicit disconnected status downgrades.
              if (!confirmed && String(remote.remoteStatus || '').toLowerCase() !== 'disconnected' && nextXadik.connected) return;
              const refreshed = {
                ...nextXadik,
                enabled: confirmed && Boolean(remote.enabled),
                connected: confirmed,
                botOnline: confirmed && Boolean(remote.botOnline),
                xadikConfirmed: confirmed,
                remoteStatus: String(remote.remoteStatus || (confirmed ? 'connected' : 'disconnected')),
                botName: remote.botName || nextXadik.botName,
                botLogoUrl: remote.botLogoUrl || nextXadik.botLogoUrl,
                lastSyncedAt: remote.lastSyncedAt || nextXadik.lastSyncedAt,
                lastError: String(remote.lastError || remote.error || ''),
              };
              setXadikWidgetState(refreshed);
              writeXadikHandshakeSnapshot(refreshed);
            })
            .catch(() => {});
        }
      }
      setIntegrations((prev) => {
        const next = Array.isArray(data.integrations) ? data.integrations : [];
        const prevById = new Map(prev.map((i) => [i.id, i]));
        // Transient reads never downgrade known-connected; explicit disconnect only.
        return next.map((n) => {
          const old = prevById.get(n.id);
          if (old?.status === 'connected' && !old.disconnected && n.status !== 'connected' && !n.disconnected && n.status !== 'disconnected') {
            return { ...n, status: 'connected' as const, disconnected: false, secretMeta: { ...(n.secretMeta || {}), ...Object.fromEntries(Object.entries(old.secretMeta || {}).filter(([, v]: any) => v?.configured)) } };
          }
          return n;
        });
      });
      setManualCouriers(Array.isArray(data.manualCouriers) ? data.manualCouriers : []);
      setMuseWorkerSnippet(data.museWorkerSnippet || '');
      const cached = getCachedMetaCapiBadge();
      const recentCached = Boolean(
        cached?.configured &&
          cached.updatedAt &&
          Number.isFinite(Date.parse(cached.updatedAt)) &&
          true /* explicit disconnect clears cache; transient read must not downgrade */
      );
      if (metaStatusRes && metaStatusRes.ok) {
        const ct = String(metaStatusRes.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('application/json')) {
          const st = await metaStatusRes.json().catch(() => null);
          const hasTok = Boolean(st && (st.hasToken === true || st.hasCapiToken === true || st.configured === true));
          if (hasTok) {
            const last4 = String(st.tokenLast4 || st.last4 || '');
            const status = String(st.status || 'partial');
            const updatedAt = typeof st.updatedAt === 'string' ? st.updatedAt : new Date().toISOString();
            setCachedMetaCapiBadge({
              configured: true,
              last4,
              status,
              verified: Boolean(st.verified ?? status === 'connected'),
              updatedAt,
            });
            setWorkerMetaStatus({ checked: true, configured: true, last4, status, updatedAt });
          } else if (recentCached && cached) {
            setWorkerMetaStatus({
              checked: true,
              configured: true,
              last4: cached.last4,
              status: cached.status,
              updatedAt: cached.updatedAt,
            });
          } else if (cached?.configured) {
            setWorkerMetaStatus({ checked: true, configured: true, last4: cached.last4, status: cached.status, updatedAt: cached.updatedAt });
          } else {
            setWorkerMetaStatus({ checked: true, configured: false, last4: '', status: 'not_connected' });
          }
        } else {
          setWorkerMetaStatus({ checked: true, configured: recentCached && Boolean(cached?.configured), last4: recentCached ? cached?.last4 || '' : '', status: recentCached ? cached?.status || 'partial' : 'not_connected' });
        }
      } else {
        setWorkerMetaStatus({ checked: true, configured: recentCached && Boolean(cached?.configured), last4: recentCached ? cached?.last4 || '' : '', status: recentCached ? cached?.status || 'partial' : 'not_connected' });
      }
    } catch (err: any) {
      setLoadError(err?.message || t('ইন্টিগ্রেশন তালিকা লোড করা যায়নি।', 'Failed to load integrations.'));
    } finally {
      setLoading(false);
      setHubLoaded(true);
    }
  }, [t, loadWaWebhooksAndStatus]);

  useEffect(() => {
    loadHub();
    const handleSync = () => loadHub();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, handleSync);
    window.addEventListener(AI_BRAINS_UPDATED_EVENT, handleSync);
    return () => {
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, handleSync);
      window.removeEventListener(AI_BRAINS_UPDATED_EVENT, handleSync);
    };
  }, [loadHub]);

  useEffect(() => {
    if (!openMenuId) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId]);

  // Reconcile live courier, Meta CAPI, and Muse connection status honestly
  const reconciledIntegrations = useMemo<IntegrationPublicState[]>(() => {
    const hubMap: CourierHubStatusMap = {};
    for (const it of integrations) {
      if (it.kind === 'courier') {
        hubMap[it.id] = {
          status: it.status,
          disconnected: Boolean(it.disconnected),
          lastTestedAt: it.lastTestedAt,
          lastTestMessageBn: it.lastTestMessageBn,
        };
      }
    }

    const byId = new Map<string, IntegrationPublicState>();
    for (const it of integrations) {
      const catMatch = CATALOGUE_BY_ID[it.id];
      byId.set(it.id, catMatch ? { ...it, name: catMatch.name } : it);
    }

    for (const cat of INTEGRATION_CATALOGUE) {
      if (cat.kind !== 'courier') continue;
      const existing = byId.get(cat.id);
      const connected = isCourierConnectedInHub(cat.id, settings, hubMap, orders);
      const ver = getCourierVerificationState(cat.id, settings, hubMap, orders);
      if (existing) {
        if (!existing.disconnected && connected && existing.status !== 'connected') {
          byId.set(cat.id, {
            ...existing,
            status: 'connected',
            lastTestMessageBn: existing.lastTestMessageBn || ver.message || 'সংযুক্ত আছে',
          });
        }
      } else if (connected) {
        byId.set(cat.id, {
          id: cat.id,
          name: cat.name,
          kind: cat.kind,
          kindLabelBn: cat.kindLabelBn,
          status: 'connected',
          disconnected: false,
          lastTestedAt: ver.checkedAt || null,
          lastTestOk: true,
          lastTestMessageBn: ver.message || 'সংযুক্ত আছে',
          lastActivityAt: null,
          lastActivitySummary: null,
          publicConfig: {},
          secretMeta: {},
          permissionsSectionKey: cat.permissionsSectionKey,
          gatedSidebarTab: cat.gatedSidebarTab,
        });
      }
    }

    // Reconcile Meta Pixel + CAPI strictly from Worker status (no local-only token ghost)
    const metaCat = CATALOGUE_BY_ID['meta_ads'];
    const metaCfg = settings?.advertiserSettings?.meta;
    const metaExisting = byId.get('meta_ads');
    const metaPixelId = String(metaCfg?.pixelId || metaExisting?.publicConfig?.pixelId || '').trim();
    const hasAnyMetaCapi =
      workerMetaStatus.configured === true ||
      Boolean((metaCfg as any)?.hasCapiToken) ||
      metaCfg?.status === 'connected' ||
      Boolean(metaExisting?.secretMeta?.capiToken?.configured) ||
      (!workerMetaStatus.checked && metaExisting?.status === 'connected');
    const metaCapiLast4 = workerMetaStatus.last4 || '';
    if (metaExisting && workerMetaStatus.checked && !hasAnyMetaCapi && metaExisting.status === 'connected') {
      byId.set('meta_ads', {
        ...metaExisting,
        status: metaPixelId ? 'partial' : 'not_connected',
        lastTestOk: null,
        lastTestMessageBn: metaPixelId
          ? 'শুধু Browser Pixel সেট আছে — Worker-এ CAPI টোকেন সেভ নেই'
          : 'Worker-এ CAPI Access Token সেভ নেই',
        secretMeta: {},
      });
    } else if (
      metaCat &&
      (metaPixelId || hasAnyMetaCapi) &&
      metaCfg?.enabled !== false &&
      !metaExisting?.disconnected
    ) {
      const hasCapi = hasAnyMetaCapi;
      const desiredStatus = hasCapi ? 'connected' : 'partial';
      const honestMessage = hasCapi
        ? 'Facebook Pixel ও CAPI টোকেন সেট আছে'
        : 'শুধু Browser Pixel সেট আছে — Server CAPI টোকেন দেওয়া হয়নি';
      const mergedSecretMeta = hasCapi
        ? {
            ...(metaExisting?.secretMeta || {}),
            capiToken: {
              configured: true,
              last4: metaCapiLast4,
              updatedAt: workerMetaStatus.updatedAt,
            },
          }
        : {};
      if (metaExisting) {
        if (
          metaExisting.status !== desiredStatus ||
          (!hasCapi && metaExisting.lastTestOk === true) ||
          (hasCapi && !metaExisting.secretMeta?.capiToken?.configured)
        ) {
          byId.set('meta_ads', {
            ...metaExisting,
            status: desiredStatus,
            lastTestOk: hasCapi ? metaExisting.lastTestOk ?? true : null,
            lastTestMessageBn: honestMessage,
            publicConfig: {
              ...metaExisting.publicConfig,
              ...(metaPixelId ? { pixelId: metaPixelId } : {}),
            },
            secretMeta: mergedSecretMeta,
          });
        }
      } else {
        byId.set('meta_ads', {
          id: metaCat.id,
          name: metaCat.name,
          kind: metaCat.kind,
          kindLabelBn: metaCat.kindLabelBn,
          status: desiredStatus,
          disconnected: false,
          lastTestedAt: null,
          lastTestOk: hasCapi ? true : null,
          lastTestMessageBn: honestMessage,
          lastActivityAt: null,
          lastActivitySummary: null,
          publicConfig: metaPixelId ? { pixelId: metaPixelId } : {},
          secretMeta: mergedSecretMeta,
          permissionsSectionKey: metaCat.permissionsSectionKey,
          gatedSidebarTab: metaCat.gatedSidebarTab,
        });
      }
    }

    // Google/TikTok hub cards derive synchronously from saved advertiser
    // settings (same truth as their own pages) so first paint never flashes
    // Not connected while the hub summary (API-fields based) catches up.
    const ttCfg = settings?.advertiserSettings?.tiktok;
    const ttExisting = byId.get('tiktok_ads');
    const ttPixelId = String(ttCfg?.pixelId || ttExisting?.publicConfig?.pixelId || '').trim();
    const ttHasToken = Boolean(
      ttExisting?.secretMeta?.eventsApiToken?.configured ||
        (ttCfg as any)?.hasEventsApiToken ||
        ttCfg?.status === 'connected' ||
        ttExisting?.status === 'connected'
    );
    if (ttPixelId && ttCfg?.enabled !== false && !ttExisting?.disconnected) {
      const desired = ttHasToken ? 'connected' : 'partial';
      byId.set('tiktok_ads', {
        ...(ttExisting || {
          id: 'tiktok_ads', name: CATALOGUE_BY_ID['tiktok_ads']?.name || 'TikTok Ads',
          kind: CATALOGUE_BY_ID['tiktok_ads']?.kind || 'ads',
          kindLabelBn: CATALOGUE_BY_ID['tiktok_ads']?.kindLabelBn || '',
          lastTestedAt: null, lastTestOk: null, lastTestMessageBn: null,
          lastActivityAt: null, lastActivitySummary: null, secretMeta: {},
          permissionsSectionKey: CATALOGUE_BY_ID['tiktok_ads']?.permissionsSectionKey,
          gatedSidebarTab: CATALOGUE_BY_ID['tiktok_ads']?.gatedSidebarTab,
        }),
        status: desired as IntegrationPublicState['status'],
        disconnected: false,
        publicConfig: { ...(ttExisting?.publicConfig || {}), pixelId: ttPixelId },
      } as IntegrationPublicState);
    }
    const gCfg = settings?.advertiserSettings?.google;
    const gExisting = byId.get('google_ads');
    const gConvId = String(gCfg?.googleAdsConversionId || gExisting?.publicConfig?.googleAdsConversionId || '').trim();
    const gLabel = String(gCfg?.googleAdsPurchaseLabel || gExisting?.publicConfig?.googleAdsPurchaseLabel || '').trim();
    const gGa4 = String(gCfg?.ga4MeasurementId || gExisting?.publicConfig?.ga4MeasurementId || '').trim();
    if ((gConvId || gGa4) && gCfg?.enabled !== false && !gExisting?.disconnected) {
      const desired = gConvId && gLabel ? 'connected' : 'partial';
      byId.set('google_ads', {
        ...(gExisting || {
          id: 'google_ads', name: CATALOGUE_BY_ID['google_ads']?.name || 'Google Ads',
          kind: CATALOGUE_BY_ID['google_ads']?.kind || 'ads',
          kindLabelBn: CATALOGUE_BY_ID['google_ads']?.kindLabelBn || '',
          lastTestedAt: null, lastTestOk: null, lastTestMessageBn: null,
          lastActivityAt: null, lastActivitySummary: null, secretMeta: {},
          permissionsSectionKey: CATALOGUE_BY_ID['google_ads']?.permissionsSectionKey,
          gatedSidebarTab: CATALOGUE_BY_ID['google_ads']?.gatedSidebarTab,
        }),
        status: desired as IntegrationPublicState['status'],
        disconnected: false,
        publicConfig: {
          ...(gExisting?.publicConfig || {}),
          ga4MeasurementId: gGa4, googleAdsConversionId: gConvId, googleAdsPurchaseLabel: gLabel,
        },
      } as IntegrationPublicState);
    }

    // Muse AI Chatbot Hub status must reflect real saved API key (never permissions doc alone).
    const museCat = CATALOGUE_BY_ID['muse'];
    const museExisting = byId.get('muse');
    if (museCat && museExisting && aiKeysLoaded && !aiKeyStatuses?.muse_custom?.configured) {
      byId.set('muse', {
        ...museExisting,
        status: 'not_connected',
        disconnected: true,
        lastTestOk: null,
        lastTestMessageBn: 'Muse AI API key সংরক্ষণ করা হয়নি',
        secretMeta: {
          ...(museExisting.secretMeta || {}),
          apiKey: { configured: false, last4: '' },
        },
      });
    }

    // Reconcile XADIK AI honestly from the live Worker handshake state so Hub card & modal ALWAYS match 1:1
    const xadikCat = CATALOGUE_BY_ID['xadik_ai'];
    const xadikExisting = byId.get('xadik_ai');
    const useLiveXadik = xadikWidgetState.checked;
    const savedWidgetId = String(
      (useLiveXadik ? xadikWidgetState.widgetId : '') ||
        xadikExisting?.extraMetrics?.widgetId ||
        xadikExisting?.publicConfig?.widgetId ||
        xadikWidgetState.widgetId ||
        ''
    ).trim();
    const xadikConfirmed = Boolean(
      savedWidgetId &&
        (useLiveXadik
          ? xadikWidgetState.xadikConfirmed
          : xadikExisting?.extraMetrics?.xadikConfirmed ?? xadikExisting?.publicConfig?.xadikConfirmed)
    );
    const remoteStatus = String(
      useLiveXadik
        ? xadikWidgetState.remoteStatus
        : xadikExisting?.extraMetrics?.remoteStatus ||
            xadikExisting?.publicConfig?.remoteStatus ||
            (xadikConfirmed ? 'connected' : 'not_connected')
    ).toLowerCase();
    const savedWidgetEnabled = Boolean(
      xadikConfirmed &&
        (useLiveXadik
          ? xadikWidgetState.enabled
          : xadikExisting?.extraMetrics?.widgetEnabled ?? xadikExisting?.publicConfig?.widgetEnabled)
    );
    const botOnline = Boolean(
      xadikConfirmed &&
        (useLiveXadik
          ? xadikWidgetState.botOnline
          : xadikExisting?.extraMetrics?.botOnline ?? xadikExisting?.publicConfig?.botOnline)
    );
    const lastError = String(
      (useLiveXadik ? xadikWidgetState.lastError : '') || xadikExisting?.extraMetrics?.lastError || ''
    ).trim();
    const lastSyncedAt =
      (useLiveXadik ? xadikWidgetState.lastSyncedAt : null) ||
      (xadikExisting?.extraMetrics?.lastSyncedAt as string | null | undefined) ||
      null;
    const lastAttemptedUrl = String(
      (useLiveXadik ? xadikWidgetState.lastAttemptedUrl : '') ||
        xadikExisting?.extraMetrics?.lastAttemptedUrl ||
        ''
    );
    const apiKeyConfigured = useLiveXadik
      ? xadikWidgetState.apiKeyConfigured
      : Boolean(xadikExisting?.extraMetrics?.apiKeyConfigured);
    const apiKeyLast4 = String(
      (useLiveXadik ? xadikWidgetState.apiKeyLast4 : '') ||
        xadikExisting?.extraMetrics?.apiKeyLast4 ||
        ''
    );
    const healthChecked = useLiveXadik
      ? xadikWidgetState.healthChecked
      : Boolean(xadikExisting?.extraMetrics?.healthChecked);
    const permissionsChecked = useLiveXadik
      ? xadikWidgetState.permissionsChecked
      : Boolean(xadikExisting?.extraMetrics?.permissionsChecked);
    if (xadikCat) {
      const honestStatus: IntegrationPublicState['status'] = xadikConfirmed
        ? 'connected'
        : remoteStatus === 'error'
          ? 'error'
          : remoteStatus === 'pending'
            ? 'partial'
            : 'not_connected';
      const msg = xadikConfirmed
        ? `XADIK AI দুই পাশে সংযুক্ত (${savedWidgetId})`
        : remoteStatus === 'pending'
          ? 'XADIK AI নিশ্চিতকরণের অপেক্ষায় আছে'
          : remoteStatus === 'error'
            ? lastError || 'XADIK AI সংযোগ নিশ্চিত করা যায়নি'
            : remoteStatus === 'disconnected'
              ? 'XADIK AI সংযোগ বিচ্ছিন্ন'
              : 'XADIK AI সংযুক্ত নয়';
      const mergedPublicConfig = {
        ...(xadikExisting?.publicConfig || {}),
        ...(savedWidgetId ? { widgetId: savedWidgetId } : {}),
        widgetEnabled: savedWidgetEnabled,
        connected: xadikConfirmed,
        botOnline,
        xadikConfirmed,
        remoteStatus,
        isActiveBrain: Boolean(xadikWidgetState.isActiveBrain),
        ...(xadikWidgetState.botName ? { botName: xadikWidgetState.botName } : {}),
      };
      const mergedExtraMetrics = {
        ...(xadikExisting?.extraMetrics || {}),
        ...(savedWidgetId ? { widgetId: savedWidgetId } : {}),
        widgetEnabled: savedWidgetEnabled,
        connected: xadikConfirmed,
        botOnline,
        xadikConfirmed,
        remoteStatus,
        isActiveBrain: Boolean(xadikWidgetState.isActiveBrain),
        ...(xadikWidgetState.botName ? { botName: xadikWidgetState.botName } : {}),
        apiKeyConfigured,
        apiKeyLast4,
        healthChecked,
        permissionsChecked,
        lastError,
        lastSyncedAt,
        lastAttemptedUrl,
      };
      if (xadikExisting) {
        byId.set('xadik_ai', {
          ...xadikExisting,
          status: honestStatus,
          disconnected: !xadikConfirmed && remoteStatus === 'disconnected',
          lastTestOk: xadikConfirmed ? true : remoteStatus === 'error' ? false : null,
          lastTestMessageBn: xadikConfirmed ? msg : lastError || msg,
          publicConfig: mergedPublicConfig,
          extraMetrics: mergedExtraMetrics,
        });
      } else {
        byId.set('xadik_ai', {
          id: xadikCat.id,
          name: xadikCat.name,
          kind: xadikCat.kind,
          kindLabelBn: xadikCat.kindLabelBn,
          status: honestStatus,
          disconnected: !xadikConfirmed && remoteStatus === 'disconnected',
          lastTestedAt: lastSyncedAt,
          lastTestOk: xadikConfirmed ? true : remoteStatus === 'error' ? false : null,
          lastTestMessageBn: msg,
          lastActivityAt: null,
          lastActivitySummary: null,
          publicConfig: mergedPublicConfig,
          secretMeta: {},
          extraMetrics: mergedExtraMetrics,
          permissionsSectionKey: xadikCat.permissionsSectionKey,
          gatedSidebarTab: xadikCat.gatedSidebarTab,
        });
      }
    }

    // Reconcile AI Assistant saved provider keys (Gemini, OpenAI, Muse/Custom) in BOTH directions
    const aiHubMap: Array<{ key: string; hubId: string; defaultModel: string }> = [
      { key: 'gemini', hubId: 'gemini', defaultModel: 'gemini-helium' },
      { key: 'openai', hubId: 'openai', defaultModel: 'gpt-5-mini' },
      { key: 'muse_custom', hubId: 'muse', defaultModel: 'muse-pro' },
    ];
    for (const mapping of aiHubMap) {
      const ks: any = aiKeyStatuses?.[mapping.key];
      const cat = CATALOGUE_BY_ID[mapping.hubId];
      if (!cat) continue;
      const existing = byId.get(mapping.hubId);
      if (aiKeysLoaded && !ks?.configured) {
        if (existing && existing.status === 'connected') {
          byId.set(mapping.hubId, {
            ...existing,
            status: 'not_connected',
            disconnected: false,
            lastTestOk: null,
            lastTestMessageBn: `${cat.name} API key সংরক্ষণ করা হয়নি`,
            secretMeta: {
              ...(existing.secretMeta || {}),
              apiKey: { configured: false, last4: '' },
            },
          });
        }
        continue;
      }
      if (!ks?.configured) continue;
      const model = String(ks.model || existing?.publicConfig?.model || mapping.defaultModel);
      const last4 = String(ks.maskedKey || '').replace(/[^A-Za-z0-9]/g, '').slice(-4);
      const msg = `${cat.name} সংযুক্ত (${model})`;
      const secretMeta = {
        ...(existing?.secretMeta || {}),
        apiKey: {
          configured: true,
          last4: last4 || '****',
          updatedAt: ks.updatedAt || existing?.secretMeta?.apiKey?.updatedAt,
        },
      };
      if (existing) {
        byId.set(mapping.hubId, {
          ...existing,
          status: 'connected',
          disconnected: false,
          lastTestOk: true,
          lastTestedAt: ks.updatedAt || existing.lastTestedAt,
          lastTestMessageBn: existing.lastTestMessageBn || msg,
          publicConfig: { ...existing.publicConfig, model },
          secretMeta,
        });
      } else {
        byId.set(mapping.hubId, {
          id: cat.id,
          name: cat.name,
          kind: cat.kind,
          kindLabelBn: cat.kindLabelBn,
          status: 'connected',
          disconnected: false,
          lastTestedAt: ks.updatedAt || null,
          lastTestOk: true,
          lastTestMessageBn: msg,
          lastActivityAt: null,
          lastActivitySummary: null,
          publicConfig: { model },
          secretMeta,
          permissionsSectionKey: cat.permissionsSectionKey,
          gatedSidebarTab: cat.gatedSidebarTab,
        });
      }
    }

    return Array.from(byId.values());
  }, [integrations, settings, orders, workerMetaStatus, xadikWidgetState, aiKeyStatuses, aiKeysLoaded]);

  useEffect(() => {
    if (hubLoaded && reconciledIntegrations.length > 0) {
      cacheIntegrationsSnapshot(reconciledIntegrations);
    }
  }, [hubLoaded, reconciledIntegrations]);

  const integrationById = useMemo(() => {
    const map: Record<string, IntegrationPublicState> = {};
    for (const item of reconciledIntegrations) {
      map[item.id] = item;
    }
    return map;
  }, [reconciledIntegrations]);

  // Keep XADIK manage modal synced if hub refreshes while open
  useEffect(() => {
    if (!xadikManageTarget) return;
    const latest = integrationById['xadik_ai'];
    if (latest) setXadikManageTarget(latest);
  }, [integrationById, xadikManageTarget]);

  const normalizedQuery = searchTerm.trim().toLowerCase();

  const matchesQuery = useCallback(
    (name: string, groupTitleBn: string, groupTitleEn: string, id: string) => {
      if (!normalizedQuery) return true;
      return (
        name.toLowerCase().includes(normalizedQuery) ||
        groupTitleBn.toLowerCase().includes(normalizedQuery) ||
        groupTitleEn.toLowerCase().includes(normalizedQuery) ||
        id.toLowerCase().includes(normalizedQuery)
      );
    },
    [normalizedQuery]
  );

  // Connected items STAY in their own category with their honest status badge
  const groupedItems = useMemo(() => {
    const assignedIds = new Set(DISPLAY_GROUPS.flatMap((g) => g.ids));

    return DISPLAY_GROUPS.map((grp) => {
      const builtIns: IntegrationPublicState[] = grp.ids
        .map((id) => CATALOGUE_BY_ID[id])
        .filter((cat): cat is NonNullable<typeof cat> => Boolean(cat))
        .map((cat) => {
          const live = integrationById[cat.id];
          if (live) return { ...live, name: cat.name };
          return {
            id: cat.id,
            name: cat.name,
            kind: cat.kind,
            kindLabelBn: cat.kindLabelBn,
            status: 'not_connected',
            disconnected: false,
            lastTestedAt: null,
            lastTestOk: null,
            lastTestMessageBn: null,
            lastActivityAt: null,
            lastActivitySummary: null,
            publicConfig: {},
            secretMeta: {},
            permissionsSectionKey: cat.permissionsSectionKey,
            gatedSidebarTab: cat.gatedSidebarTab,
          };
        });

      const customs = reconciledIntegrations.filter(
        (it) =>
          (it.isCustom || Boolean(it.customCourierMode)) &&
          !assignedIds.has(it.id) &&
          grp.fallbackKinds.includes(it.kind)
      );

      const combined = [...builtIns, ...customs].filter((it) =>
        matchesQuery(it.name, grp.titleBn, grp.titleEn, it.id)
      );

      return {
        ...grp,
        items: combined,
      };
    });
  }, [integrationById, reconciledIntegrations, matchesQuery]);

  const filteredManualCouriers = useMemo(() => {
    return manualCouriers.filter((mc) => matchesQuery(mc.name, 'কুরিয়ার', 'Courier', mc.id));
  }, [manualCouriers, matchesQuery]);

  const visibleGroups = useMemo(() => {
    return groupedItems.filter((g) => {
      if (activeCategory !== 'all' && g.id !== activeCategory) return false;
      const hasManual = g.id === 'courier' && filteredManualCouriers.length > 0;
      if (g.items.length === 0 && !hasManual && g.id !== 'courier') return false;
      if (g.id === 'courier' && normalizedQuery && g.items.length === 0 && !hasManual) return false;
      return true;
    });
  }, [groupedItems, activeCategory, filteredManualCouriers.length, normalizedQuery]);

  const handleTestNow = async (item: IntegrationPublicState) => {
    setOpenMenuId(null);
    if (testingId) return;
    setTestingId(item.id);
    setActionBanner(null);
    setTestOutcome(null);
    setCopiedWorkerUrl(false);
    try {
      const outcome = (item.id === 'pathao' || item.id === 'carrybee') ? await (async () => { const res: any = await testIntegration(item.id); return { integrationId: item.id, integrationName: item.name, ok: Boolean(res?.ok), status: res?.ok ? 'pass' : 'error', messageBn: String(res?.result?.messageBn || res?.error || 'Pathao server test failed'), envBadgeLabel: 'TEST', detailBn: String(res?.result?.extraMetrics?.detailBn || '') } as unknown as IntegrationTestOutcome; })() : await runClientIntegrationTest(item, settings);
      setTestOutcome(outcome);
    } catch (err: any) {
      setActionBanner({
        ok: false,
        text: err?.message || `${item.name} ${t('পরীক্ষা করা যায়নি।', 'test failed.')}`,
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleReconnect = async (item: IntegrationPublicState) => {
    setOpenMenuId(null);
    try {
      const res = await reconnectIntegration(item.id);
      if (res.ok) {
        setActionBanner({ ok: true, text: `${item.name} ${t('পুনরায় সংযুক্ত হয়েছে।', 'reconnected.')}` });
        await loadHub();
      } else {
        setActionBanner({ ok: false, text: res.error || t('পুনরায় সংযোগ ব্যর্থ হয়েছে।', 'Reconnect failed.') });
      }
    } catch (err: any) {
      setActionBanner({ ok: false, text: err?.message || t('পুনরায় সংযোগ ব্যর্থ হয়েছে।', 'Reconnect failed.') });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === 'integration') {
        await deleteCustomIntegration(deleteTarget.id);
      } else {
        await deleteManualCourier(deleteTarget.id);
      }
      setActionBanner({ ok: true, text: `${deleteTarget.name} ${t('মুছে ফেলা হয়েছে।', 'deleted.')}` });
      setDeleteTarget(null);
      await loadHub();
    } catch (err: any) {
      setActionBanner({ ok: false, text: err?.message || t('মুছে ফেলা যায়নি।', 'Delete failed.') });
    } finally {
      setDeleting(false);
    }
  };

  const hasSecretsForConnector = (item: IntegrationPublicState): boolean => {
    if (Object.keys(item.secretMeta || {}).length > 0) return true;
    const cat = CATALOGUE_BY_ID[item.id];
    if (cat?.fields.some((f) => f.secret)) return true;
    return Boolean(item.isCustom || item.customCourierMode);
  };

  const openManageOrConnect = (item: IntegrationPublicState) => {
    if (item.id === 'sendx_bd') {
      setSendxManageOpen(true);
      return;
    }
    if (item.id === 'xadik_ai') {
      setXadikManageTarget(item);
      return;
    }
    if (CATALOGUE_BY_ID[item.id]) {
      setSetupTargetId(item.id);
      return;
    }
    setKeyModalTarget(item);
  };

  const getStatusPresentation = (item: IntegrationPublicState) => {
    if (!hubLoaded && item.status !== 'connected' && !item.disconnected && item.status !== 'disconnected') {
      return {
        label: t('যাচাই চলছে…', 'Checking…'),
        cls: 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400',
      };
    }
    if (item.disconnected || item.status === 'disconnected') {
      return {
        label: t('বিচ্ছিন্ন', 'Disconnected'),
        cls: 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300',
      };
    }
    if (item.status === 'connected') {
      return {
        label: t('সংযুক্ত', 'Connected'),
        cls: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300',
      };
    }
    if (item.status === 'partial') {
      return {
        label: t('আংশিক সেটআপ', 'Partial Setup'),
        cls: 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300',
      };
    }
    if (item.status === 'error') {
      return {
        label: t('সমস্যা', 'Error'),
        cls: 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300',
      };
    }
    return {
      label: t('সংযুক্ত নয়', 'Not connected'),
      cls: 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400',
    };
  };

  const renderCard = (item: IntegrationPublicState) => {
    const isConnected = item.status === 'connected' && !item.disconnected;
    const isPartial = item.status === 'partial' && !item.disconnected;
    const isDisconnected = Boolean(item.disconnected || item.status === 'disconnected');
    const isMenuOpen = openMenuId === item.id;
    const showKeyOption = hasSecretsForConnector(item);
    const isDeletable = Boolean(item.isCustom || item.customCourierMode);
    const isBusyTesting = testingId === item.id;
    const statusBadge = getStatusPresentation(item);
    const showManageAction = isConnected || isPartial || isDisconnected;
    const hasMenuActions = showManageAction || isDeletable;

    return (
      <div
        key={item.id}
        data-testid={`integration-card-${item.id}`}
        className="relative h-full min-h-[116px] rounded-xl bg-white dark:bg-[#111827] border border-[#EAE0C8] dark:border-slate-800 p-4 shadow-2xs transition-colors hover:border-[#0F766E]/45 dark:hover:border-teal-700/60 flex flex-col justify-between gap-3"
      >
        {/* Top Row: Uniform Icon Tile + Single-Line Truncated Name + Contextual Menu */}
        <div className="flex items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <IntegrationLogo id={item.id} size="md" uniform />
            <div className="min-w-0 flex items-center gap-1.5">
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate block min-w-0">
                {item.name}
              </span>
              {item.id === 'sendx_bd' && isConnected && Boolean(item.publicConfig?.isSandbox) && (
                <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 border border-amber-300 text-amber-900">
                  {t('স্যান্ডবক্স', 'Sandbox')}
                </span>
              )}
            </div>
          </div>

          {hasMenuActions && (
            <div
              ref={isMenuOpen ? menuContainerRef : undefined}
              className="relative shrink-0"
            >
              <button
                type="button"
                onClick={() => setOpenMenuId((prev) => (prev === item.id ? null : item.id))}
                aria-label={`${item.name} ${t('অপশন', 'options')}`}
                aria-expanded={isMenuOpen}
                className="w-8 h-8 rounded-lg border border-transparent hover:border-[#EAE0C8] dark:hover:border-slate-700 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center cursor-pointer"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {isMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-9 z-40 w-48 rounded-xl bg-white dark:bg-[#162033] border border-[#EAE0C8] dark:border-slate-700 shadow-xl py-1.5 overflow-hidden"
                >
                  {(isConnected || isPartial) && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={isBusyTesting}
                      onClick={() => handleTestNow(item)}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 ${isBusyTesting ? 'animate-spin' : ''}`} />
                      <span>{t('পরীক্ষা করুন', 'Test Connection')}</span>
                    </button>
                  )}

                  {onNavigateToPermissions && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuId(null);
                        onNavigateToPermissions(item.id === 'xadik_ai' ? 'MusePermissions' : item.id);
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Sliders className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                      <span>{t('পারমিশন', 'Permissions')}</span>
                    </button>
                  )}

                  {showKeyOption && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuId(null);
                        setKeyModalTarget(item);
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                      <span>{t('কী বদলান', 'Replace Key')}</span>
                    </button>
                  )}

                  {isDisconnected ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleReconnect(item)}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[#0F766E] dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Plug className="w-3.5 h-3.5" />
                      <span>{t('পুনরায় কানেক্ট', 'Reconnect')}</span>
                    </button>
                  ) : (
                    isConnected && (
                      <>
                        <div className="my-1 border-t border-slate-100 dark:border-slate-700" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            setDisconnectTarget(item);
                          }}
                          className="w-full px-3.5 py-2 text-left text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center gap-2.5 cursor-pointer"
                        >
                          <PowerOff className="w-3.5 h-3.5" />
                          <span>{t('বিচ্ছিন্ন করুন', 'Disconnect')}</span>
                        </button>
                      </>
                    )
                  )}

                  {isDeletable && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuId(null);
                        setDeleteTarget({
                          type: 'integration',
                          id: item.id,
                          name: item.name,
                        });
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t('মুছে ফেলুন', 'Delete')}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Row: Honest Status Badge + Connect/Manage Action */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
          <span
            data-testid={`integration-status-${item.id}`}
            className={`inline-flex items-center px-2.5 py-1 rounded-md border text-[11px] font-bold whitespace-nowrap ${statusBadge.cls}`}
          >
            {isBusyTesting ? t('পরীক্ষা হচ্ছে...', 'Testing...') : statusBadge.label}
          </span>

          <div className="flex items-center gap-1.5 shrink-0">
            {isPartial && showKeyOption && (
              <button
                type="button"
                data-testid={`integration-replace-key-${item.id}`}
                onClick={() => setKeyModalTarget(item)}
                className="h-8 px-2.5 rounded-lg border border-[#F2A007]/60 bg-[#FFF9EC] hover:bg-amber-50 text-amber-900 text-xs font-bold cursor-pointer whitespace-nowrap inline-flex items-center gap-1"
              >
                <KeyRound className="w-3 h-3" />
                <span>{t('কী', 'Key')}</span>
              </button>
            )}

            <button
              type="button"
              data-testid={`integration-action-${item.id}`}
              onClick={() => openManageOrConnect(item)}
              className={`h-8 px-3.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap transition-colors ${
                showManageAction
                  ? 'border border-[#0F766E]/35 bg-white dark:bg-slate-900 text-[#0F766E] dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40'
                  : 'bg-[#0F766E] hover:bg-[#0D655E] text-white'
              }`}
            >
              {showManageAction ? t('ম্যানেজ', 'Manage') : t('কানেক্ট', 'Connect')}
            </button>
          </div>
        </div>

        {item.id === 'whatsapp' && (() => {
          const fallbackCfg: WhatsAppConfigStatusPayload = {
            isConfigured: Boolean(isConnected || isPartial),
            isDisconnected,
            hasAccessToken: Boolean(item.secretMeta?.accessToken?.configured),
            hasPhoneNumberId: Boolean(item.publicConfig?.phoneNumberId),
            lastTestOk: item.lastTestOk ?? null,
            lastTestedAt: item.lastTestedAt ?? null,
            lastActivityAt: item.lastActivityAt ?? null,
          };
          const waState = resolveWhatsAppConnectionState(waConfigStatus || fallbackCfg);
          const showUnverifiedNotice =
            (isConnected || isPartial) &&
            (waWebhookLoaded || hubLoaded) &&
            !waState.isVerified;

          return (
            <div className="space-y-2">
              {showUnverifiedNotice && (
                <div
                  data-testid="whatsapp-card-unverified-notice"
                  className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 text-[11px] font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                  <span>{t('টোকেন যাচাই হয়নি', 'Token not verified')}</span>
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="whatsapp-webhook-logs-toggle"
                    aria-expanded={waWebhookOpen}
                    onClick={() => {
                      const nextOpen = !waWebhookOpen;
                      setWaWebhookOpen(nextOpen);
                      if (nextOpen) {
                        void loadWaWebhooksAndStatus(true);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-[#0F766E] dark:hover:text-teal-300 cursor-pointer"
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${waWebhookOpen ? 'rotate-180' : ''}`}
                    />
                    <span>{t('Webhook লগ', 'Webhook Logs')}</span>
                    {waWebhooks.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                        {waWebhooks.length}
                      </span>
                    )}
                  </button>

                  {waWebhookOpen && (
                    <button
                      type="button"
                      data-testid="whatsapp-webhook-logs-refresh"
                      onClick={() => void loadWaWebhooksAndStatus(true)}
                      disabled={waWebhookLoading}
                      aria-label={t('রিফ্রেশ করুন', 'Refresh webhook logs')}
                      className="p-1 rounded-md text-slate-500 hover:text-[#0F766E] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${waWebhookLoading ? 'animate-spin' : ''}`} />
                    </button>
                  )}
                </div>

                {waWebhookOpen && (
                  <div
                    data-testid="whatsapp-webhook-logs-list"
                    className="rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-900/60 p-2 max-h-48 overflow-y-auto space-y-1.5"
                  >
                    {waWebhookLoading && waWebhooks.length === 0 ? (
                      <p className="text-[11px] font-medium text-slate-500 py-2 text-center">
                        {t('লোড হচ্ছে...', 'Loading...')}
                      </p>
                    ) : waWebhooks.length === 0 ? (
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 py-2 text-center">
                        {t('এখনো কোনো Webhook লগ নেই', 'No webhook logs yet')}
                      </p>
                    ) : (
                      waWebhooks.slice(0, 20).map((log) => {
                        const isExp = waExpandedLogId === log.id;
                        const statusText =
                          log.result === 'failed'
                            ? t('ব্যর্থ', 'Failed')
                            : log.result === 'ignored'
                            ? t('উপেক্ষিত', 'Ignored')
                            : t('সফল', 'Success');
                        const statusCls =
                          log.result === 'failed'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : log.result === 'ignored'
                            ? 'bg-slate-100 text-slate-600 border-slate-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200';
                        return (
                          <div
                            key={log.id}
                            className="rounded-md bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-2.5 py-2 text-[11px] space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2 min-w-0">
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${statusCls}`}
                              >
                                {log.result === 'failed' ? (
                                  <XCircle className="w-2.5 h-2.5" />
                                ) : log.result === 'ignored' ? (
                                  <MinusCircle className="w-2.5 h-2.5" />
                                ) : (
                                  <CheckCircle2 className="w-2.5 h-2.5" />
                                )}
                                {statusText}
                              </span>
                              <span className="text-[10px] text-slate-400 tabular-nums truncate">
                                {formatConsistentDateTime(log.receivedAt, isBn) || '—'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 min-w-0">
                              <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                {log.summary || log.type || 'webhook'}
                              </p>
                              {log.rawPayload && (
                                <button
                                  type="button"
                                  onClick={() => setWaExpandedLogId(isExp ? null : log.id)}
                                  className="text-[10px] font-bold text-[#0F766E] dark:text-teal-300 shrink-0 cursor-pointer"
                                >
                                  {isExp ? t('লুকান', 'Hide') : t('বিস্তারিত', 'Raw')}
                                </button>
                              )}
                            </div>
                            {log.senderPhone && (
                              <p className="text-[10px] font-mono text-slate-500 truncate">
                                {log.senderPhone}
                              </p>
                            )}
                            {isExp && log.rawPayload && (
                              <pre className="mt-1 p-1.5 rounded bg-slate-900 text-slate-100 text-[10px] font-mono overflow-x-auto max-h-28">
                                {JSON.stringify(log.rawPayload, null, 2)}
                              </pre>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </div>
    );
  };

  if (!isSuperAdmin) {
    return (
      <div className="bg-white rounded-xl border border-[#EAE0C8] p-6 text-center space-y-2">
        <Lock className="w-8 h-8 text-amber-600 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">
          {t('শুধুমাত্র সুপার অ্যাডমিনের জন্য সংরক্ষিত', 'Reserved for Super Admin only')}
        </h2>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-[#FFFDF8] dark:bg-[#0B1120] -m-3 sm:-m-6 p-4 sm:p-6 pb-16 text-slate-900 dark:text-slate-100">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Clean Header + Search + Custom Action */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
              <Plug className="w-5 h-5" />
            </span>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100 truncate">
              {t('ইন্টিগ্রেশন', 'Integrations')}
            </h1>
          </div>

          {activeSectionTab === 'hub' && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  aria-label={t('ইন্টিগ্রেশন খুঁজুন', 'Search integrations')}
                  placeholder={t('ইন্টিগ্রেশন খুঁজুন...', 'Search integrations...')}
                  className="w-full h-10 pl-9 pr-3 text-sm rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowCustomWizardModal(true)}
                className="h-10 px-4 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>{t('নিজস্ব ইন্টিগ্রেশন', 'Custom Integration')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Top-level Section Tabs (Integrations Hub | AI Assistant Setup | Telegram Staff Alerts) */}
        <div
          role="tablist"
          aria-label={t('ইন্টিগ্রেশন সেকশন', 'Integration sections')}
          className="flex items-center gap-2 border-b border-[#E5EAF1] dark:border-slate-800 overflow-x-auto scrollbar-none"
        >
          {(
            [
              {
                id: 'hub' as const,
                label: t('ইন্টিগ্রেশন হাব', 'Integrations Hub'),
                Icon: Plug,
              },
              {
                id: 'ai-assistant' as const,
                label: 'AI Assistant Setup',
                Icon: Bot,
              },
              {
                id: 'telegram-alerts' as const,
                label: t('Telegram স্টাফ অ্যালার্ট', 'Telegram Staff Alerts'),
                Icon: Bell,
              },
            ]
          ).map((tab) => {
            const active = activeSectionTab === tab.id;
            const TabIcon = tab.Icon;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`integration-section-tab-${tab.id}`}
                aria-selected={active}
                onClick={() => setActiveSectionTab(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-[13px] font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-[#B23A55] text-[#B23A55] dark:text-rose-300'
                    : 'border-transparent text-[#64748B] dark:text-slate-400 hover:text-[#1E293B] dark:hover:text-slate-200'
                }`}
              >
                <TabIcon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {actionBanner && (
          <div
            role="status"
            data-testid="integration-action-banner"
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-[13px] font-semibold ${
              actionBanner.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {actionBanner.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
              )}
              <span className="truncate">{actionBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              aria-label={t('বন্ধ করুন', 'Dismiss')}
              className="p-1 rounded-lg hover:bg-black/5 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {activeSectionTab === 'ai-assistant' && (
          <AiAssistantSetupPanel
            settings={settings}
            products={products}
            onUpdateSettings={onUpdateSettings}
            onFeedback={setActionBanner}
          />
        )}

        {activeSectionTab === 'telegram-alerts' && (
          <TelegramStaffAlertsCard
            settings={settings}
            telegramIntegration={integrations.find((i) => i.id === 'telegram')}
            onUpdateSettings={onUpdateSettings}
            onFeedback={setActionBanner}
            onRefreshHub={loadHub}
            onOpenFullTelegramTab={
              onNavigateToTab ? () => onNavigateToTab('telegram-bot') : undefined
            }
          />
        )}

        {activeSectionTab === 'hub' && (
          <>
        {/* Category Filter Tabs */}
        <div
          role="tablist"
          aria-label={t('ইন্টিগ্রেশন ক্যাটাগরি', 'Integration categories')}
          className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === 'all'}
            onClick={() => setActiveCategory('all')}
            className={`h-8 px-3.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeCategory === 'all'
                ? 'bg-[#0F766E] text-white'
                : 'bg-white dark:bg-[#111827] border border-[#EAE0C8] dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-[#0F766E]/50'
            }`}
          >
            {t('সবগুলো', 'All')}
          </button>
          {DISPLAY_GROUPS.map((grp) => {
            const active = activeCategory === grp.id;
            return (
              <button
                key={grp.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveCategory(grp.id)}
                className={`h-8 px-3.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-white dark:bg-[#111827] border border-[#EAE0C8] dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-[#0F766E]/50'
                }`}
              >
                {t(grp.titleBn, grp.titleEn)}
              </button>
            );
          })}
        </div>

        {/* Structured Integration Test Result Banner */}
        {testOutcome && (
          <div
            role="status"
            data-testid="integration-test-result"
            className={`rounded-xl border px-4 py-3.5 shadow-2xs space-y-2.5 ${
              testOutcome.ok
                ? 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100'
                : testOutcome.status === 'not_configured'
                ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100'
                : 'bg-rose-50/90 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-950 dark:text-rose-100'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                {testOutcome.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-[#0F766E] dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      testOutcome.status === 'not_configured'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  />
                )}
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs sm:text-sm font-bold">{testOutcome.integrationName}</span>
                    {testOutcome.envBadgeLabel === 'TEST' && (
                      <span
                        data-testid="integration-test-env-badge"
                        className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider leading-none bg-[#F2A007] text-slate-950"
                      >
                        TEST
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm font-semibold leading-snug">{testOutcome.messageBn}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setTestOutcome(null)}
                aria-label={t('বন্ধ করুন', 'Close')}
                className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(testOutcome.workerBaseUrl ||
              typeof testOutcome.permissionsTotalCount === 'number' ||
              testOutcome.lastUpdatedAt ||
              testOutcome.detailBn ||
              testOutcome.openMusePermissionsCta) && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-black/10 dark:border-white/10 text-[11px] sm:text-xs font-semibold">
                {testOutcome.workerBaseUrl && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/70 border border-[#EAE0C8] dark:border-slate-700 max-w-full">
                    <span className="text-slate-600 dark:text-slate-400 shrink-0">Worker URL:</span>
                    <code
                      data-testid="integration-test-worker-url"
                      className="font-mono font-bold text-[#0F766E] dark:text-teal-300 truncate"
                    >
                      {testOutcome.workerBaseUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(testOutcome.workerBaseUrl || '').catch(() => {});
                        setCopiedWorkerUrl(true);
                        setTimeout(() => setCopiedWorkerUrl(false), 1600);
                      }}
                      aria-label={t('Worker URL কপি করুন', 'Copy Worker URL')}
                      className="p-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                    >
                      {copiedWorkerUrl ? <Check className="w-3.5 h-3.5 text-[#0F766E]" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                )}

                {typeof testOutcome.permissionsTotalCount === 'number' && (
                  <span
                    data-testid="integration-test-permissions-count"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/70 border border-[#EAE0C8] dark:border-slate-700 text-slate-800 dark:text-slate-100 tabular-nums"
                  >
                    <span>{t('পারমিশন:', 'Permissions:')}</span>
                    <span className="font-bold text-[#0F766E] dark:text-teal-300">
                      {t('চালু', 'On')} {testOutcome.permissionsOnCount ?? 0}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="font-bold text-slate-600 dark:text-slate-300">
                      {t('বন্ধ', 'Off')} {testOutcome.permissionsOffCount ?? 0}
                    </span>
                  </span>
                )}

                {formatConsistentDateTime(testOutcome.lastUpdatedAt, isBn) && (
                  <span
                    data-testid="integration-test-last-updated"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/70 border border-[#EAE0C8] dark:border-slate-700 text-slate-700 dark:text-slate-200 tabular-nums"
                  >
                    <span>{t('যাচাই:', 'Verified:')}</span>
                    <span className="font-bold">
                      {formatConsistentDateTime(testOutcome.lastUpdatedAt, isBn)}
                    </span>
                  </span>
                )}

                {testOutcome.detailBn && (
                  <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/70 border border-[#EAE0C8] dark:border-slate-700 text-slate-700 dark:text-slate-200">
                    {testOutcome.detailBn}
                  </span>
                )}

                {testOutcome.openMusePermissionsCta && onNavigateToPermissions && (
                  <button
                    type="button"
                    onClick={() => onNavigateToPermissions('muse')}
                    className="px-3 py-1 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
                  >
                    {t('Muse পারমিশন খুলুন', 'Open Muse Permissions')}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Inline Feedback */}
        {actionBanner && (
          <div
            role="status"
            className={`rounded-xl border px-4 py-3 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 ${
              actionBanner.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {actionBanner.ok ? (
                <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{actionBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              aria-label={t('বন্ধ করুন', 'Close')}
              className="p-1 rounded-lg hover:bg-black/5 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {loadError && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-900">
            {loadError}
          </div>
        )}

        {/* Equal-Height Categorized Card Grids */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 auto-rows-fr">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="min-h-[116px] rounded-xl bg-white dark:bg-[#111827] border border-[#EAE0C8] dark:border-slate-800 animate-pulse"
              />
            ))}
          </div>
        ) : visibleGroups.length === 0 ? (
          <div className="rounded-xl bg-white dark:bg-[#111827] border border-[#EAE0C8] dark:border-slate-800 p-8 text-center space-y-2.5">
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
              {t('কোনো ইন্টিগ্রেশন পাওয়া যায়নি।', 'No integrations match your search.')}
            </p>
            {(searchTerm || activeCategory !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setActiveCategory('all');
                }}
                className="h-9 px-4 rounded-lg border border-[#EAE0C8] bg-[#FFF9EC] text-xs font-bold text-slate-800 hover:border-[#0F766E] cursor-pointer"
              >
                {t('সব ইন্টিগ্রেশন দেখুন', 'Show all integrations')}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {visibleGroups.map((group) => {
              const hasManual = group.id === 'courier' && filteredManualCouriers.length > 0;
              return (
                <section key={group.id} className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
                      {t(group.titleBn, group.titleEn)}
                    </h2>
                    {group.id === 'courier' && (
                      <button
                        type="button"
                        onClick={() => setShowCustomCourierModal(true)}
                        className="h-8 px-3 rounded-lg bg-white dark:bg-[#111827] border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E] text-xs font-bold text-[#0F766E] dark:text-teal-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t('নতুন কুরিয়ার', 'New Courier')}</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 auto-rows-fr">
                    {group.items.map(renderCard)}
                    {group.id === 'courier' &&
                      hasManual &&
                      filteredManualCouriers.map((mc) => (
                        <div
                          key={mc.id}
                          className="h-full min-h-[116px] rounded-xl bg-white dark:bg-[#111827] border border-[#EAE0C8] dark:border-slate-800 p-4 shadow-2xs flex flex-col justify-between gap-3"
                        >
                          <div className="flex items-center justify-between gap-3 min-w-0">
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <IntegrationLogo id="courier" size="md" uniform />
                              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate block min-w-0">
                                {mc.name}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  type: 'manual_courier',
                                  id: mc.id,
                                  name: mc.name,
                                })
                              }
                              aria-label={`${mc.name} ${t('মুছুন', 'Delete')}`}
                              className="w-8 h-8 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center justify-center cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center px-2.5 py-1 rounded-md border bg-amber-50 border-amber-300 text-amber-800 text-[11px] font-bold whitespace-nowrap">
                              {t('ম্যানুয়াল', 'Manual')}
                            </span>
                            <span className="text-xs font-mono text-slate-500 truncate">
                              {mc.phone}
                            </span>
                          </div>
                        </div>
                      ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
          </>
        )}
      </div>

      {/* Connect / Setup Modal */}
      {setupTargetId && (
        <IntegrationSetupModal
          integrationId={setupTargetId}
          currentState={integrationById[setupTargetId]}
          onClose={() => setSetupTargetId(null)}
          onConnected={() => { try { localStorage.setItem('kenax_courier_connected_' + String(setupTargetId).replace(/_(test|production)$/, ''), new Date().toISOString()); } catch { /* ignore */ } void loadHub(); }}
          onOpenOwnerTab={(tabId) => onNavigateToTab?.(tabId)}
          onMetaSettingsSync={async (metaUpdate) => {
            try {
              const prevMeta = settings?.advertiserSettings?.meta || ({} as any);
              const updatedMeta: any = {
                ...prevMeta,
                enabled: prevMeta.enabled ?? true,
                ...(metaUpdate.pixelId !== undefined ? { pixelId: metaUpdate.pixelId } : {}),
                ...(metaUpdate.testEventCode !== undefined
                  ? { testEventCode: metaUpdate.testEventCode }
                  : {}),
                ...(metaUpdate.capiEnabled !== undefined
                  ? { capiEnabled: metaUpdate.capiEnabled }
                  : {}),
                ...(metaUpdate.hasCapiToken !== undefined
                  ? { hasCapiToken: metaUpdate.hasCapiToken }
                  : {}),
                ...(metaUpdate.capiTokenLast4 !== undefined
                  ? { capiTokenLast4: metaUpdate.capiTokenLast4 }
                  : {}),
                ...(metaUpdate.status !== undefined ? { status: metaUpdate.status } : {}),
              };
              delete updatedMeta.capiToken;
              await onUpdateSettings({
                advertiserSettings: {
                  ...(settings?.advertiserSettings || {}),
                  meta: updatedMeta,
                },
              });
            } catch {}
          }}
        />
      )}

      {/* XADIK AI Manage Modal (keeps grid card equal height) */}
      {xadikManageTarget && (
        <XadikManageModal
          item={xadikManageTarget}
          isBusyTesting={testingId === 'xadik_ai'}
          onClose={() => setXadikManageTarget(null)}
          onTestHealth={handleTestNow}
          onNavigateToPermissions={onNavigateToPermissions}
          onFeedback={setActionBanner}
          onRefreshHub={loadHub}
        />
      )}

      {/* SendX BD Connect / Replace Key / Test SMS / Disconnect Dialog */}
      {sendxManageOpen && (
        <SendXBdConnectDialog
          currentState={integrationById['sendx_bd']}
          onClose={() => setSendxManageOpen(false)}
          onChanged={loadHub}
          onOpenSmsPage={() => onNavigateToTab?.('sms-gateway')}
        />
      )}

      {/* Add Custom Courier Modal */}
      {showCustomCourierModal && (
        <CustomCourierModal
          onClose={() => setShowCustomCourierModal(false)}
          onAdded={loadHub}
        />
      )}

      {/* Custom Integration Wizard */}
      {showCustomWizardModal && (
        <CustomIntegrationWizardModal
          onClose={() => setShowCustomWizardModal(false)}
          onCreated={() => {
            loadHub();
          }}
        />
      )}

      {/* Key Replacement / Revoke Modal */}
      {keyModalTarget && (
        <KeyManagementModal
          integration={keyModalTarget}
          onClose={() => setKeyModalTarget(null)}
          onUpdated={loadHub}
          onTokenStateChanged={async (next) => {
            if (next.integrationId === 'meta_ads') {
              if (!next.configured) setCachedMetaCapiBadge(null);
              try {
                const prevMeta = settings?.advertiserSettings?.meta || ({} as any);
                const updatedMeta: any = {
                  ...prevMeta,
                  capiEnabled: next.configured,
                  hasCapiToken: next.configured,
                  capiTokenLast4: next.configured ? next.last4 : '',
                  status: next.configured
                    ? next.verified !== false
                      ? 'connected'
                      : 'partial'
                    : 'not_configured',
                };
                delete updatedMeta.capiToken;
                await onUpdateSettings({
                  advertiserSettings: {
                    ...(settings?.advertiserSettings || {}),
                    meta: updatedMeta,
                  },
                });
              } catch {}
            }
          }}
        />
      )}

      {/* Disconnect Confirmation Modal */}
      {disconnectTarget && (
        <DisconnectConfirmModal
          integration={disconnectTarget}
          museWorkerSnippet={museWorkerSnippet}
          onClose={() => setDisconnectTarget(null)}
          onDisconnected={loadHub}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className={`fixed z-[135] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 ${
            IS_TEST_ENV ? 'top-9 md:top-8 bottom-0 left-0 right-0' : 'inset-0'
          }`}
          onClick={deleting ? undefined : () => setDeleteTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-white dark:bg-[#111827] rounded-t-2xl sm:rounded-2xl border border-[#EAE0C8] dark:border-slate-700 shadow-2xl p-5 space-y-4"
          >
            <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              {t(`${deleteTarget.name} মুছে ফেলবেন?`, `Delete ${deleteTarget.name}?`)}
            </h3>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                {t('বাতিল', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {deleting ? t('মুছে ফেলা হচ্ছে...', 'Deleting...') : t('মুছে ফেলুন', 'Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function currentRoleIsOwner(role?: UserRole): boolean {
  return String(role || '').toLowerCase() === 'owner';
}
