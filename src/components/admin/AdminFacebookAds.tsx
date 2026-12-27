import React, { useEffect, useMemo, useState } from 'react';
import type {
  SiteSettings,
  Product,
  Order,
  UserRole,
  MetaPixelSettings,
  MetaPixelEventToggles,
  LandingPageRecord,
} from '../../types/index.ts';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  KeyRound,
  RefreshCw,
  Save,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  subscribeToEventLogs,
  getRecentEventLogs,
  clearEventLogs,
  sendManualTestEvent,
  resolveCatalogContentId,
  resolveSingleMetaPixelId,
  type TrackedEventLog,
} from '../../utils/pixelTracker.ts';
import { useLanguage } from '../../context/LanguageContext.tsx';
import {
  getCachedMetaCapiBadge,
  INTEGRATIONS_UPDATED_EVENT,
  revokeIntegrationKey,
  saveMetaCapiToken,
  setCachedMetaCapiBadge,
} from '../../lib/integrationsApiClient.ts';
import { buildBackendApiUrl, IS_TEST_ENV, MUSE_CLOUDFLARE_WORKER_ORIGIN } from '../../lib/appEnv.ts';
import { AdsPlatformOverviewSection } from './ads/AdsPlatformOverviewSection.tsx';
import { formatAdsCount, toBnDigits } from './ads/AdsCharts.tsx';
import { KeyManagementModal, type KeyTokenStateChange } from './integrations/IntegrationKeyModals.tsx';
import type { IntegrationPublicState } from '../../lib/integrationCatalogue.ts';

interface AdminFacebookAdsProps {
  siteSettings: SiteSettings;
  onUpdateSettings: (newSettings: SiteSettings) => Promise<void> | void;
  products: Product[];
  orders: Order[];
  landingPages?: LandingPageRecord[];
  currentRole?: UserRole;
  onRecordAudit?: (action: string, module: string, targetId?: string, details?: string) => void;
  onNavigateToIntegration?: () => void;
  onEditProduct?: (product: Product) => void;
}

interface ServerEventLogItem {
  id: string;
  eventName: string;
  eventId: string;
  orderId?: string;
  status: 'sent' | 'failed' | 'skipped' | 'simulated';
  responseCode?: number;
  eventsReceived?: number;
  errorMessage?: string;
  payloadSummary?: {
    eventName: string;
    value?: number;
    currency?: string;
    testCode?: string;
  };
  sentAt?: string;
  timestamp?: string;
  testEventCode?: string;
}

interface UnifiedMetaEventLog {
  id: string;
  eventId?: string;
  eventName: string;
  timestamp: string;
  source: 'browser' | 'server' | 'both';
  status: 'sent' | 'simulated' | 'failed' | 'skipped' | 'disabled';
  capiStatus?: 'sent' | 'skipped' | 'failed';
  serverVerified?: boolean;
  amount?: number;
  currency?: string;
  orderId?: string;
  errorMessage?: string;
  isTest?: boolean;
}

type FacebookSubTab = 'overview' | 'setup' | 'catalog';

function decodeXmlEntitiesClient(value: string): string {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function parseCatalogXmlClient(xmlText: string): {
  itemCount: number;
  validImageCount: number;
  missingImageItems: Array<{
    id: string;
    title: string;
    rawImageLink?: string;
    reason: 'missing' | 'base64' | 'non_http';
  }>;
  hasBase64Image: boolean;
} | null {
  const text = String(xmlText || '');
  if (!/<rss[\s>]/i.test(text) || !/<channel[\s>]/i.test(text)) {
    return null;
  }
  const itemMatches = text.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  let validImageCount = 0;
  let hasBase64Image = false;
  const missingImageItems: Array<{
    id: string;
    title: string;
    rawImageLink?: string;
    reason: 'missing' | 'base64' | 'non_http';
  }> = [];

  for (const itemXml of itemMatches) {
    const idMatch =
      itemXml.match(/<g:id>([\s\S]*?)<\/g:id>/i) || itemXml.match(/<id>([\s\S]*?)<\/id>/i);
    const titleMatch =
      itemXml.match(/<g:title>([\s\S]*?)<\/g:title>/i) ||
      itemXml.match(/<title>([\s\S]*?)<\/title>/i);
    const imgMatch =
      itemXml.match(/<g:image_link>([\s\S]*?)<\/g:image_link>/i) ||
      itemXml.match(/<image_link>([\s\S]*?)<\/image_link>/i);
    const addImgMatches =
      itemXml.match(/<g:additional_image_link>([\s\S]*?)<\/g:additional_image_link>/gi) || [];

    const id = decodeXmlEntitiesClient((idMatch?.[1] || '').trim());
    const title = decodeXmlEntitiesClient((titleMatch?.[1] || '').trim()) || id || 'Untitled';
    const rawImg = decodeXmlEntitiesClient((imgMatch?.[1] || '').trim());
    const hasBase64InItem =
      /^data:image\//i.test(rawImg) || addImgMatches.some((m) => /data:image\//i.test(m));

    if (hasBase64InItem) hasBase64Image = true;

    if (/^https?:\/\//i.test(rawImg)) {
      validImageCount += 1;
    } else if (/^data:image\//i.test(rawImg)) {
      missingImageItems.push({ id, title, rawImageLink: 'data:image/*', reason: 'base64' });
    } else if (rawImg) {
      missingImageItems.push({ id, title, rawImageLink: rawImg.slice(0, 100), reason: 'non_http' });
    } else {
      missingImageItems.push({ id, title, reason: 'missing' });
    }
  }

  return {
    itemCount: itemMatches.length,
    validImageCount,
    missingImageItems,
    hasBase64Image,
  };
}

const DEFAULT_META_EVENTS: MetaPixelEventToggles = {
  pageView: true,
  viewContent: true,
  addToCart: true,
  initiateCheckout: true,
  purchase: true,
  search: true,
  contact: true,
};

const EVENT_ROWS: Array<{
  key: keyof MetaPixelEventToggles;
  metaName: string;
  bnLabel: string;
}> = [
  { key: 'pageView', metaName: 'PageView', bnLabel: 'পেজ ভিউ' },
  { key: 'viewContent', metaName: 'ViewContent', bnLabel: 'প্রোডাক্ট ভিউ' },
  { key: 'search', metaName: 'Search', bnLabel: 'সার্চ' },
  { key: 'addToCart', metaName: 'AddToCart', bnLabel: 'কার্টে যোগ' },
  { key: 'initiateCheckout', metaName: 'InitiateCheckout', bnLabel: 'চেকআউট' },
  { key: 'purchase', metaName: 'Purchase', bnLabel: 'অর্ডার' },
  { key: 'contact', metaName: 'Contact', bnLabel: 'যোগাযোগ' },
];

const TEST_EVENT_NAMES: Array<
  'PageView' | 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'Purchase'
> = ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase'];

function isValidPixelIdFormat(value: string): boolean {
  return /^\d{15,16}$/.test(value.trim());
}

function normalizeEventName(rawName: string): string {
  return rawName.replace(/^Test:\s*/i, '').trim();
}

const EVENT_LOG_SCOPE_LIMIT = 100;

function formatDateTimeShort(iso: string | undefined, isBn: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const str = d.toLocaleString(isBn ? 'bn-BD' : 'en-US', {
    timeZone: 'Asia/Dhaka',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return isBn ? toBnDigits(str) : str;
}

function getDhakaDateKey(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

const MinimalSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}> = ({ checked, onChange, disabled = false, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => !disabled && onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
      checked ? 'bg-[#0F766E]' : 'bg-slate-200'
    }`}
  >
    <span
      className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform ${
        checked ? 'translate-x-[22px]' : 'translate-x-[3px]'
      }`}
    />
  </button>
);

export const AdminFacebookAds: React.FC<AdminFacebookAdsProps> = ({
  siteSettings,
  onUpdateSettings,
  products,
  orders: _orders,
  landingPages = [],
  currentRole,
  onRecordAudit,
  onNavigateToIntegration,
  onEditProduct,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const t = (bn: string, en: string) => (isBn ? bn : en);

  const [subTab, setSubTab] = useState<FacebookSubTab>('overview');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [eventLogDrawerOpen, setEventLogDrawerOpen] = useState(false);
  const [feedbackToast, setFeedbackToast] = useState<{
    message: string;
    tone: 'success' | 'error';
  } | null>(null);

  const showNotice = (message: string, tone: 'success' | 'error' = 'success') => {
    setFeedbackToast({ message, tone });
    window.setTimeout(() => {
      setFeedbackToast((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  };

  // Role gate: only Admin / Super Admin can view full Pixel ID, edit, or disconnect Meta settings
  const canManageMeta = !currentRole || currentRole === 'super_admin' || currentRole === 'admin';
  const maskPixelId = (id: string) =>
    id.length > 4 ? `${'•'.repeat(Math.min(12, Math.max(4, id.length - 4)))}${id.slice(-4)}` : '••••';

  // Saved Meta settings (single pixel rule enforced)
  const savedMeta: MetaPixelSettings = useMemo(() => {
    const raw = siteSettings.advertiserSettings?.meta;
    const canonicalPixelId = resolveSingleMetaPixelId(raw?.pixelId);
    return {
      enabled: raw?.enabled ?? true,
      capiEnabled: raw?.capiEnabled ?? Boolean(raw?.hasCapiToken),
      pixelId: canonicalPixelId,
      additionalPixelIds: [],
      testEventCode: raw?.testEventCode ?? '',
      datasetId: raw?.datasetId || canonicalPixelId,
      domainVerification: raw?.domainVerification ?? '',
      enableAdvancedMatching: raw?.enableAdvancedMatching ?? true,
      excludeAdminStaffTraffic: raw?.excludeAdminStaffTraffic ?? true,
      events: {
        pageView: raw?.events?.pageView ?? DEFAULT_META_EVENTS.pageView,
        viewContent: raw?.events?.viewContent ?? DEFAULT_META_EVENTS.viewContent,
        addToCart: raw?.events?.addToCart ?? DEFAULT_META_EVENTS.addToCart,
        initiateCheckout: raw?.events?.initiateCheckout ?? DEFAULT_META_EVENTS.initiateCheckout,
        purchase: raw?.events?.purchase ?? DEFAULT_META_EVENTS.purchase,
        search: raw?.events?.search ?? DEFAULT_META_EVENTS.search,
        contact: raw?.events?.contact ?? DEFAULT_META_EVENTS.contact,
      },
      catalogFeedEnabled: raw?.catalogFeedEnabled ?? true,
      catalogUpdateFrequency: raw?.catalogUpdateFrequency ?? 'hourly',
      catalogBrandFallback: raw?.catalogBrandFallback ?? 'KenaX BD',
      apiVersion: raw?.apiVersion ?? 'v19.0',
      status: raw?.status,
      lastCapiEventAt: raw?.lastCapiEventAt,
      lastCatalogSyncAt: raw?.lastCatalogSyncAt,
    };
  }, [siteSettings.advertiserSettings?.meta]);

  const [draftMeta, setDraftMeta] = useState<MetaPixelSettings>(savedMeta);
  const [vaultCapiMeta, setVaultCapiMeta] = useState<{
    configured: boolean;
    last4: string;
    status: string;
  }>({ configured: false, last4: '', status: 'not_connected' });
  const [isSaving, setIsSaving] = useState(false);
  const [justSavedSuccess, setJustSavedSuccess] = useState(false);
  const [copiedFeed, setCopiedFeed] = useState(false);
  const [disconnectStep, setDisconnectStep] = useState<0 | 1 | 2>(0);
  // Inline CAPI token management state (never persisted to localStorage or siteSettings)
  const [capiTokenInput, setCapiTokenInput] = useState('');
  const [showCapiTokenInput, setShowCapiTokenInput] = useState(false);
  const [isReplacingCapiToken, setIsReplacingCapiToken] = useState(false);
  const [isSavingCapiToken, setIsSavingCapiToken] = useState(false);
  const [confirmDeleteCapiStep, setConfirmDeleteCapiStep] = useState<0 | 1>(0);
  const [isKeyModalOpen, setIsKeyModalOpen] = useState(false);
  const [capiActionFeedback, setCapiActionFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [workerStatusError, setWorkerStatusError] = useState<string | null>(null);

  useEffect(() => {
    setDraftMeta(savedMeta);
  }, [savedMeta]);

  useEffect(() => {
    let active = true;
    if (!canManageMeta) return;
    const RECENT_SAVE_GRACE_MS = 90 * 1000;
    const isRecentCachedBadge = (badge: ReturnType<typeof getCachedMetaCapiBadge>): boolean => {
      if (!badge?.configured) return false;
      const ts = badge.updatedAt ? Date.parse(badge.updatedAt) : NaN;
      return Number.isFinite(ts) && Date.now() - ts < RECENT_SAVE_GRACE_MS;
    };
    const loadVaultMeta = async () => {
      const statusUrl = buildBackendApiUrl('/api/meta/status');
      try {
        const sr = await fetch(statusUrl, { cache: 'no-store' });
        const ct = String(sr.headers.get('content-type') || '').toLowerCase();
        if (!sr.ok || !ct.includes('application/json')) {
          if (active) {
            setWorkerStatusError(
              t(
                `Worker স্ট্যাটাস পাওয়া যায়নি (HTTP ${sr.status})`,
                `Worker status unavailable (HTTP ${sr.status})`
              )
            );
            const cached = getCachedMetaCapiBadge();
            if (isRecentCachedBadge(cached)) {
              setVaultCapiMeta({
                configured: true,
                last4: cached!.last4 || '',
                status: cached!.status || 'partial',
              });
            } else {
              setVaultCapiMeta({ configured: false, last4: '', status: 'not_connected' });
            }
          }
          return;
        }
        const st = await sr.json();
        if (active && st && typeof st === 'object') {
          setWorkerStatusError(null);
          const hasTok = Boolean(st.hasToken === true || st.hasCapiToken === true || st.configured === true);
          const last4 = String(st.tokenLast4 || st.last4 || '');
          if (hasTok) {
            const status = st.status || 'partial';
            setVaultCapiMeta({
              configured: true,
              last4,
              status,
            });
            setCachedMetaCapiBadge({
              configured: true,
              last4,
              status,
              verified: Boolean(st.verified ?? status === 'connected'),
              updatedAt: st.updatedAt || new Date().toISOString(),
            });
            return;
          }
          // Only bridge Cloudflare KV eventual-consistency lag right after a verified Worker ok:true save
          const cached = getCachedMetaCapiBadge();
          if (isRecentCachedBadge(cached)) {
            setVaultCapiMeta({
              configured: true,
              last4: cached!.last4 || '',
              status: cached!.status || 'partial',
            });
            return;
          }
          // Never fall back to local-only siteSettings flags when Worker reports token absent
          setCachedMetaCapiBadge(null);
          setVaultCapiMeta({ configured: false, last4: '', status: 'not_connected' });
        }
      } catch (err: any) {
        if (active) {
          setWorkerStatusError(
            t(
              `Worker সার্ভারে সংযোগ করা যায়নি (${err?.message || 'network error'})`,
              `Could not reach Worker (${err?.message || 'network error'})`
            )
          );
          const cached = getCachedMetaCapiBadge();
          if (isRecentCachedBadge(cached)) {
            setVaultCapiMeta({
              configured: true,
              last4: cached!.last4 || '',
              status: cached!.status || 'partial',
            });
          } else {
            setVaultCapiMeta({ configured: false, last4: '', status: 'not_connected' });
          }
        }
      }
    };
    loadVaultMeta();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, loadVaultMeta);
    return () => {
      active = false;
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, loadVaultMeta);
    };
  }, [canManageMeta, t]);

  const savedPixelTrimmed = (savedMeta.pixelId || '').trim();
  const savedPixelValid = isValidPixelIdFormat(savedPixelTrimmed);
  const savedHasToken = vaultCapiMeta.configured && vaultCapiMeta.status !== 'disconnected';
  const effectiveCapiToggleOn = Boolean(savedHasToken && draftMeta.capiEnabled);
  const draftPixelTrimmed = (draftMeta.pixelId || '').trim();
  const draftPixelIsEmpty = draftPixelTrimmed.length === 0;
  const draftPixelIsValid = isValidPixelIdFormat(draftPixelTrimmed);

  const isDirty = useMemo(() => {
    const savedEvents = savedMeta.events || DEFAULT_META_EVENTS;
    const draftEvents = draftMeta.events || DEFAULT_META_EVENTS;
    return (
      Boolean(draftMeta.enabled) !== Boolean(savedMeta.enabled) ||
      Boolean(savedHasToken && draftMeta.capiEnabled) !== Boolean(savedHasToken && savedMeta.capiEnabled) ||
      draftPixelTrimmed !== savedPixelTrimmed ||
      (draftMeta.testEventCode || '').trim() !== (savedMeta.testEventCode || '').trim() ||
      Boolean(draftMeta.enableAdvancedMatching) !== Boolean(savedMeta.enableAdvancedMatching) ||
      (draftMeta.excludeAdminStaffTraffic !== false) !==
        (savedMeta.excludeAdminStaffTraffic !== false) ||
      (Object.keys(DEFAULT_META_EVENTS) as Array<keyof MetaPixelEventToggles>).some(
        (k) => Boolean(draftEvents[k]) !== Boolean(savedEvents[k])
      )
    );
  }, [draftMeta, savedMeta, draftPixelTrimmed, savedPixelTrimmed, savedHasToken]);

  // Event logs: browser + server CAPI merged
  const [browserLogs, setBrowserLogs] = useState<TrackedEventLog[]>([]);
  const [serverLogs, setServerLogs] = useState<ServerEventLogItem[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [selectedEventFilter, setSelectedEventFilter] = useState<string>('ALL');
  const [drawerSourceFilter, setDrawerSourceFilter] = useState<
    'ALL' | 'browser' | 'server' | 'both'
  >('ALL');
  const [drawerStatusFilter, setDrawerStatusFilter] = useState<
    'ALL' | 'sent' | 'failed' | 'simulated' | 'skipped'
  >('ALL');
  const [drawerDateFilter, setDrawerDateFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [isSendingTestEvent, setIsSendingTestEvent] = useState<string | null>(null);

  useEffect(() => {
    if (!eventLogDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEventLogDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [eventLogDrawerOpen]);

  useEffect(() => {
    const syncLatestLogs = (logs: TrackedEventLog[]) => {
      setBrowserLogs(
        savedPixelValid
          ? logs.filter((l) => l.platform === 'meta' || l.platform === 'all')
          : []
      );
    };
    const unsubscribe = subscribeToEventLogs(syncLatestLogs);
    const refreshFromStorage = () => syncLatestLogs(getRecentEventLogs());
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshFromStorage();
      }
    };
    window.addEventListener('focus', refreshFromStorage);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', refreshFromStorage);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [savedPixelValid]);

  const fetchServerLogs = async () => {
    if (!savedPixelValid) {
      setServerLogs([]);
      return;
    }
    setIsLoadingLogs(true);
    try {
      const res = await fetch(buildBackendApiUrl('/api/meta/logs'));
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.toLowerCase().includes('application/json')) {
        const data = await res.json();
        if (Array.isArray(data)) setServerLogs(data);
        else if (data && Array.isArray(data.logs)) setServerLogs(data.logs);
      }
    } catch {
      // Quietly ignore unreachable endpoint
    } finally {
      setIsLoadingLogs(false);
    }
  };

  useEffect(() => {
    fetchServerLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedPixelValid]);

  const unifiedLogs: UnifiedMetaEventLog[] = useMemo(() => {
    if (!savedPixelValid) return [];
    const map = new Map<string, UnifiedMetaEventLog>();

    for (const b of browserLogs) {
      const key = b.eventId || `b-${b.id}`;
      const rawVal = b.payload?.value !== undefined ? Number(b.payload.value) : undefined;
      const amount = rawVal !== undefined && Number.isFinite(rawVal) ? rawVal : undefined;
      const hasServerPair = b.capiStatus === 'sent';
      const isCapiOnly = Boolean(b.payload?.capiOnly);
      const capiErr =
        b.capiStatus !== 'sent'
          ? b.payload?.capiError ||
            (b.capiStatus === 'failed' ? b.payload?.capiMessage : undefined) ||
            b.errorMessage
          : b.errorMessage;
      map.set(key, {
        id: b.id,
        eventId: b.eventId,
        eventName: normalizeEventName(b.eventName),
        timestamp: b.timestamp,
        source: isCapiOnly ? 'server' : hasServerPair ? 'both' : 'browser',
        status: b.status,
        capiStatus: b.capiStatus,
        serverVerified: hasServerPair,
        amount,
        currency: b.payload?.currency || 'BDT',
        orderId: b.payload?.order_id,
        errorMessage: capiErr,
        isTest: Boolean(
          b.channel?.toLowerCase().includes('test') || b.eventName.startsWith('Test:')
        ),
      });
    }

    for (const s of serverLogs) {
      const key = s.eventId || `s-${s.id}`;
      const existing = map.get(key);
      const rawVal =
        s.payloadSummary?.value !== undefined ? Number(s.payloadSummary.value) : undefined;
      const amount = rawVal !== undefined && Number.isFinite(rawVal) ? rawVal : undefined;
      const ts = s.sentAt || s.timestamp || new Date().toISOString();
      const isVerifiedServerSent = s.status === 'sent';

      if (existing) {
        if (isVerifiedServerSent) {
          existing.source = existing.source === 'server' ? 'server' : 'both';
          existing.serverVerified = true;
          existing.capiStatus = 'sent';
        }
        if (existing.amount === undefined && amount !== undefined) {
          existing.amount = amount;
        }
        if (s.status === 'failed' || (s.status === 'skipped' && s.errorMessage)) {
          existing.errorMessage = s.errorMessage || existing.errorMessage;
          existing.capiStatus = s.status === 'failed' ? 'failed' : 'skipped';
        }
      } else {
        if (!isVerifiedServerSent && s.status !== 'failed' && !s.errorMessage) {
          continue;
        }
        map.set(key, {
          id: s.id,
          eventId: s.eventId,
          eventName: normalizeEventName(s.eventName || s.payloadSummary?.eventName || 'Event'),
          timestamp: ts,
          source: 'server',
          status: s.status,
          capiStatus: isVerifiedServerSent
            ? 'sent'
            : s.status === 'failed'
              ? 'failed'
              : 'skipped',
          serverVerified: isVerifiedServerSent,
          amount,
          currency: s.payloadSummary?.currency || 'BDT',
          orderId: s.orderId,
          errorMessage: s.errorMessage,
          isTest: Boolean(
            s.testEventCode || s.payloadSummary?.testCode || s.orderId?.startsWith('TEST-')
          ),
        });
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }, [browserLogs, serverLogs, savedPixelValid]);

  // Honest per-event delivery counters: serverCount increments strictly on confirmed ok:true deliveries
  const perEventStats = useMemo(() => {
    const stats: Record<
      string,
      {
        total: number;
        browserCount: number;
        serverCount: number;
        sentCount: number;
        valueTotal: number;
        lastTimestamp?: string;
      }
    > = {};

    for (const def of EVENT_ROWS) {
      stats[def.metaName] = {
        total: 0,
        browserCount: 0,
        serverCount: 0,
        sentCount: 0,
        valueTotal: 0,
      };
    }

    for (const log of unifiedLogs) {
      const bucket = stats[log.eventName] || {
        total: 0,
        browserCount: 0,
        serverCount: 0,
        sentCount: 0,
        valueTotal: 0,
      };
      bucket.total += 1;
      const confirmedServerDelivery =
        log.serverVerified === true || log.capiStatus === 'sent' || (log.source === 'server' && log.status === 'sent');
      if (log.source === 'browser') {
        bucket.browserCount += 1;
      } else if (log.source === 'server') {
        if (confirmedServerDelivery) {
          bucket.serverCount += 1;
        }
      } else {
        bucket.browserCount += 1;
        if (confirmedServerDelivery) {
          bucket.serverCount += 1;
        }
      }
      if (log.status === 'sent') {
        bucket.sentCount += 1;
      }
      if (typeof log.amount === 'number' && Number.isFinite(log.amount) && log.amount > 0) {
        bucket.valueTotal += log.amount;
      }
      if (!bucket.lastTimestamp) {
        bucket.lastTimestamp = log.timestamp;
      }
      stats[log.eventName] = bucket;
    }

    return stats;
  }, [unifiedLogs]);

  const scopedDrawerLogs = useMemo(
    () => unifiedLogs.slice(0, EVENT_LOG_SCOPE_LIMIT),
    [unifiedLogs]
  );

  const drawerCounts = useMemo(() => {
    const byEvent: Record<string, number> = {};
    const bySource = { browser: 0, server: 0, both: 0 };
    const byStatus = { sent: 0, failed: 0, simulated: 0, skipped: 0 };
    for (const l of scopedDrawerLogs) {
      byEvent[l.eventName] = (byEvent[l.eventName] || 0) + 1;
      bySource[l.source] += 1;
      if (l.status === 'failed' || l.capiStatus === 'failed') byStatus.failed += 1;
      else if (l.status === 'sent') byStatus.sent += 1;
      else if (l.status === 'simulated') byStatus.simulated += 1;
      else if (l.status === 'skipped') byStatus.skipped += 1;
    }
    return { byEvent, bySource, byStatus };
  }, [scopedDrawerLogs]);

  const capiErrorLogs = useMemo(
    () =>
      scopedDrawerLogs.filter(
        (l) =>
          l.capiStatus === 'failed' ||
          l.status === 'failed' ||
          (Boolean(l.errorMessage) && l.capiStatus !== 'sent')
      ),
    [scopedDrawerLogs]
  );

  const filteredEventLogs = useMemo(() => {
    const todayKey = getDhakaDateKey(new Date().toISOString());
    const nowMs = Date.now();
    return scopedDrawerLogs.filter((l) => {
      if (selectedEventFilter !== 'ALL' && l.eventName !== selectedEventFilter) {
        return false;
      }
      if (drawerSourceFilter !== 'ALL' && l.source !== drawerSourceFilter) {
        return false;
      }
      if (drawerStatusFilter !== 'ALL') {
        if (drawerStatusFilter === 'failed') {
          if (l.status !== 'failed' && l.capiStatus !== 'failed') return false;
        } else if (l.status !== drawerStatusFilter) {
          return false;
        }
      }
      if (drawerDateFilter !== 'all') {
        if (drawerDateFilter === 'today') {
          if (getDhakaDateKey(l.timestamp) !== todayKey) return false;
        } else {
          const tsMs = new Date(l.timestamp).getTime();
          if (Number.isNaN(tsMs)) return false;
          const maxAgeMs =
            drawerDateFilter === '7d' ? 7 * 24 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000;
          if (nowMs - tsMs > maxAgeMs) return false;
        }
      }
      return true;
    });
  }, [
    scopedDrawerLogs,
    selectedEventFilter,
    drawerSourceFilter,
    drawerStatusFilter,
    drawerDateFilter,
  ]);

  const drawerSummaryMetrics = useMemo(() => {
    let browser = 0;
    let server = 0;
    let sent = 0;
    let value = 0;
    for (const l of filteredEventLogs) {
      if (l.source === 'browser' || l.source === 'both') browser += 1;
      if (savedHasToken && l.status === 'sent' && (l.source === 'server' || l.source === 'both')) {
        server += 1;
      }
      if (l.status === 'sent') sent += 1;
      if (typeof l.amount === 'number' && Number.isFinite(l.amount) && l.amount > 0) {
        value += l.amount;
      }
    }
    return { browser, server, sent, value };
  }, [filteredEventLogs, savedHasToken]);

  const hasActiveDrawerFilters =
    selectedEventFilter !== 'ALL' ||
    drawerSourceFilter !== 'ALL' ||
    drawerStatusFilter !== 'ALL' ||
    drawerDateFilter !== 'all';

  const resetDrawerFilters = () => {
    setSelectedEventFilter('ALL');
    setDrawerSourceFilter('ALL');
    setDrawerStatusFilter('ALL');
    setDrawerDateFilter('all');
  };

  // Canonical Cloudflare Worker XML catalog feed URL (Worker-only, never SPA route)
  const xmlFeedUrl = `${MUSE_CLOUDFLARE_WORKER_ORIGIN}/catalog.xml`;

  const [workerFeedCheck, setWorkerFeedCheck] = useState<{
    status: 'checking' | 'live' | 'offline';
    itemCount: number | null;
    validImageCount: number | null;
    httpStatus: number | null;
    verifiedAt: string | null;
    error: string | null;
    missingImageItems: Array<{
      id: string;
      title: string;
      rawImageLink?: string;
      reason: 'missing' | 'base64' | 'non_http';
    }>;
    hasBase64Image: boolean;
  }>({
    status: 'checking',
    itemCount: null,
    validImageCount: null,
    httpStatus: null,
    verifiedAt: null,
    error: null,
    missingImageItems: [],
    hasBase64Image: false,
  });

  const checkWorkerFeed = async () => {
    setWorkerFeedCheck((prev) => ({ ...prev, status: 'checking', error: null }));
    const nowIso = new Date().toISOString();

    // 1) Direct live GET fetch first (works on Firebase Hosting / static SPA where /api/meta/catalog/verify returns index.html)
    try {
      const directResp = await fetch(xmlFeedUrl, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/xml, text/xml, */*' },
      });
      const contentType = String(directResp.headers.get('content-type') || '').toLowerCase();

      if (!directResp.ok) {
        setWorkerFeedCheck({
          status: 'offline',
          itemCount: null,
          validImageCount: null,
          httpStatus: directResp.status,
          verifiedAt: nowIso,
          error: `HTTP ${directResp.status}${
            directResp.status === 404
              ? t(' — ফিড রুট পাওয়া যায়নি', ' — Feed route not found')
              : directResp.status >= 500
              ? t(' — সার্ভার ত্রুটি', ' — Server error')
              : ''
          }`,
          missingImageItems: [],
          hasBase64Image: false,
        });
        return;
      }

      const xmlText = await directResp.text();
      const parsed = parseCatalogXmlClient(xmlText);
      if (!parsed) {
        setWorkerFeedCheck({
          status: 'offline',
          itemCount: null,
          validImageCount: null,
          httpStatus: directResp.status,
          verifiedAt: nowIso,
          error: !contentType.includes('xml')
            ? t(
                `XML পাওয়া যায়নি (${contentType || 'unknown'})`,
                `Expected XML, received ${contentType || 'unknown'}`
              )
            : t(
                'অবৈধ RSS 2.0 XML (<rss>/<channel> নেই)',
                'Invalid RSS 2.0 XML (missing <rss>/<channel>)'
              ),
          missingImageItems: [],
          hasBase64Image: false,
        });
        return;
      }

      setWorkerFeedCheck({
        status: 'live',
        itemCount: parsed.itemCount,
        validImageCount: parsed.validImageCount,
        httpStatus: directResp.status,
        verifiedAt: nowIso,
        error: null,
        missingImageItems: parsed.missingImageItems,
        hasBase64Image: parsed.hasBase64Image,
      });
      return;
    } catch {
      // Fall through to server-side proxy ONLY when direct browser fetch fails (e.g. CORS / network block)
    }

    // 2) Server-side proxy fallback (accepts response ONLY if JSON — ignores SPA HTML 200 fallback)
    try {
      const verifyEndpoint = `/api/meta/catalog/verify?url=${encodeURIComponent(xmlFeedUrl)}`;
      const resp = await fetch(verifyEndpoint, { cache: 'no-store' });
      const ct = String(resp.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        setWorkerFeedCheck({
          status: 'offline',
          itemCount: null,
          validImageCount: null,
          httpStatus: null,
          verifiedAt: nowIso,
          error: t(
            'ব্রাউজার থেকে ফিড লোড করা যায়নি (CORS বা নেটওয়ার্ক ব্লক)',
            'Could not fetch feed from browser (CORS or network error)'
          ),
          missingImageItems: [],
          hasBase64Image: false,
        });
        return;
      }
      const data = await resp.json().catch(() => null);
      if (data && data.status === 'live') {
        setWorkerFeedCheck({
          status: 'live',
          itemCount: typeof data.itemCount === 'number' ? data.itemCount : 0,
          validImageCount: typeof data.validImageCount === 'number' ? data.validImageCount : 0,
          httpStatus: typeof data.httpStatus === 'number' ? data.httpStatus : 200,
          verifiedAt: typeof data.verifiedAt === 'string' ? data.verifiedAt : nowIso,
          error: null,
          missingImageItems: Array.isArray(data.missingImageItems) ? data.missingImageItems : [],
          hasBase64Image: Boolean(data.hasBase64Image),
        });
        return;
      }
      setWorkerFeedCheck({
        status: 'offline',
        itemCount: null,
        validImageCount: null,
        httpStatus: typeof data?.httpStatus === 'number' ? data.httpStatus : null,
        verifiedAt: typeof data?.verifiedAt === 'string' ? data.verifiedAt : nowIso,
        error:
          typeof data?.error === 'string' && data.error.trim()
            ? data.error.trim()
            : t('ফিড যাচাই ব্যর্থ হয়েছে', 'Feed verification failed'),
        missingImageItems: [],
        hasBase64Image: false,
      });
    } catch (err: any) {
      setWorkerFeedCheck({
        status: 'offline',
        itemCount: null,
        validImageCount: null,
        httpStatus: null,
        verifiedAt: nowIso,
        error: err?.message ? String(err.message).slice(0, 120) : t('নেটওয়ার্ক ত্রুটি', 'Network error'),
        missingImageItems: [],
        hasBase64Image: false,
      });
    }
  };

  useEffect(() => {
    checkWorkerFeed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [xmlFeedUrl]);

  // Enrich feed items missing public http(s) image_link with local product inspection hint
  const enrichedMissingImages = useMemo(() => {
    const byKey = new Map<string, Product>();
    for (const p of products || []) {
      if (!p) continue;
      if (p.id) byKey.set(String(p.id).trim().toLowerCase(), p);
      if (p.sku) byKey.set(String(p.sku).trim().toLowerCase(), p);
    }

    return workerFeedCheck.missingImageItems.map((item) => {
      const prod = byKey.get(String(item.id || '').trim().toLowerCase());
      const rawImgs: string[] = [];
      if (prod?.image) rawImgs.push(String(prod.image).trim());
      if (Array.isArray(prod?.images)) {
        for (const img of prod.images) {
          if (img) rawImgs.push(String(img).trim());
        }
      }
      if (prod && Array.isArray((prod as any).colors)) {
        for (const c of (prod as any).colors) {
          if (c?.image) rawImgs.push(String(c.image).trim());
          if (Array.isArray(c?.images)) {
            for (const ci of c.images) if (ci) rawImgs.push(String(ci).trim());
          }
        }
      }
      if (prod && Array.isArray((prod as any).variants)) {
        for (const v of (prod as any).variants) {
          if (v?.image) rawImgs.push(String(v.image).trim());
          if (v?.imageUrl) rawImgs.push(String(v.imageUrl).trim());
        }
      }

      const hasHttpInProduct = rawImgs.some((s) => /^https?:\/\//i.test(s));
      const hasBase64 = rawImgs.some((s) => /^data:image\//i.test(s));
      const hasRelative = rawImgs.some((s) => s.startsWith('/'));
      const hasMediaRef = rawImgs.some((s) => s.startsWith('media://'));

      let causeBn = 'কোনো পাবলিক ইমেজ URL নেই';
      let causeEn = 'No public image URL';
      if (item.reason === 'base64') {
        causeBn = 'ফিডে base64 ছবি (অগ্রহণযোগ্য)';
        causeEn = 'Base64 image in feed';
      } else if (hasHttpInProduct) {
        causeBn = 'প্রোডাক্টে http লিংক আছে — ফিড সিঙ্ক বাকি';
        causeEn = 'Has http URL in product — pending sync';
      } else if (hasBase64 && hasMediaRef) {
        causeBn = 'শুধু base64 / media:// ছবি';
        causeEn = 'Only base64 / media:// images';
      } else if (hasBase64) {
        causeBn = 'শুধু base64 ছবি (http URL দিন)';
        causeEn = 'Only base64 image';
      } else if (hasRelative) {
        causeBn = 'রিল্যাটিভ পাথ (/images/...)';
        causeEn = 'Relative path (/images/...)';
      } else if (hasMediaRef) {
        causeBn = 'শুধু media:// রেফারেন্স';
        causeEn = 'Only media:// reference';
      } else if (prod && rawImgs.length === 0) {
        causeBn = 'কোনো ছবি আপলোড নেই';
        causeEn = 'No image uploaded';
      }

      return {
        ...item,
        product: prod || null,
        causeBn,
        causeEn,
      };
    });
  }, [workerFeedCheck.missingImageItems, products]);

  const handleCopyFeed = () => {
    navigator.clipboard.writeText(xmlFeedUrl);
    setCopiedFeed(true);
    window.setTimeout(() => setCopiedFeed(false), 1800);
  };

  // Save/Replace CAPI token in server-side vault only (never stored in client/settings/logs)
  const handleSaveCapiToken = async () => {
    if (!canManageMeta || isSavingCapiToken) return;
    const clean = capiTokenInput.trim();
    if (!clean || clean.length < 12 || /\s/.test(clean)) {
      setCapiActionFeedback({
        tone: 'error',
        text: t(
          'সঠিক CAPI Access Token দিন (কমপক্ষে ১২ অক্ষর, কোনো স্পেস নয়)।',
          'Enter a valid CAPI Access Token (min 12 chars, no spaces).'
        ),
      });
      return;
    }

    setIsSavingCapiToken(true);
    setCapiActionFeedback(null);
    try {
      const res = await saveMetaCapiToken(clean, draftPixelTrimmed || savedPixelTrimmed);
      if (res.ok !== true || res.configured !== true) {
        setCapiActionFeedback({
          tone: 'error',
          text:
            res.error ||
            res.messageBn ||
            t('Worker-এ টোকেন সেভ করা যায়নি।', 'Failed to save token to Worker.'),
        });
        return;
      }

      const last4 = res.last4 || clean.slice(-4);
      setWorkerStatusError(null);
      setCapiTokenInput('');
      setShowCapiTokenInput(false);
      setIsReplacingCapiToken(false);
      setConfirmDeleteCapiStep(0);
      setVaultCapiMeta({
        configured: true,
        last4,
        status: res.status || (res.verified ? 'connected' : 'partial'),
      });
      // Enable Server CAPI toggle only after Worker confirmed ok:true
      const nextMeta: MetaPixelSettings = {
        ...savedMeta,
        ...draftMeta,
        capiEnabled: true,
        hasCapiToken: true,
        capiTokenLast4: last4,
        pixelId: draftPixelTrimmed || savedPixelTrimmed,
        status: res.verified === true ? 'connected' : 'partial',
      };
      delete (nextMeta as any).capiToken;
      setDraftMeta(nextMeta);
      await onUpdateSettings({
        ...siteSettings,
        advertiserSettings: {
          ...(siteSettings.advertiserSettings || {}),
          meta: nextMeta,
        },
      });
      setCapiActionFeedback({
        tone: 'success',
        text: res.messageBn || t(`টোকেন সেভ হয়েছে (••••${last4})`, `Token saved (••••${last4})`),
      });
      showNotice(t('CAPI টোকেন সেভ হয়েছে', 'CAPI token saved'), 'success');
    } catch (err: any) {
      setCapiActionFeedback({
        tone: 'error',
        text: err?.message || t('সার্ভারে টোকেন সেভ ব্যর্থ হয়েছে।', 'Could not save token to server.'),
      });
    } finally {
      setIsSavingCapiToken(false);
    }
  };

  const handleDeleteCapiToken = async () => {
    if (!canManageMeta || isSavingCapiToken) return;
    setIsSavingCapiToken(true);
    setCapiActionFeedback(null);
    try {
      const res = await revokeIntegrationKey('meta_ads');
      if (!res.ok) {
        setCapiActionFeedback({
          tone: 'error',
          text: res.error || t('টোকেন মুছে ফেলা যায়নি।', 'Could not delete token.'),
        });
        return;
      }
      setConfirmDeleteCapiStep(0);
      setIsReplacingCapiToken(false);
      setCapiTokenInput('');
      setShowCapiTokenInput(false);
      setCachedMetaCapiBadge(null);
      setVaultCapiMeta({ configured: false, last4: '', status: 'not_connected' });

      const nextMeta: MetaPixelSettings = {
        ...savedMeta,
        ...draftMeta,
        capiEnabled: false,
        hasCapiToken: false,
        capiTokenLast4: '',
        status: 'not_configured',
      };
      delete (nextMeta as any).capiToken;
      setDraftMeta(nextMeta);
      await onUpdateSettings({
        ...siteSettings,
        advertiserSettings: {
          ...(siteSettings.advertiserSettings || {}),
          meta: nextMeta,
        },
      });
      setCapiActionFeedback({
        tone: 'success',
        text: t('CAPI টোকেন মুছে ফেলা হয়েছে ও সার্ভার CAPI বন্ধ আছে।', 'CAPI token deleted and Server CAPI turned off.'),
      });
      showNotice(t('CAPI টোকেন মুছে ফেলা হয়েছে', 'CAPI token deleted'), 'success');
    } catch (err: any) {
      setCapiActionFeedback({
        tone: 'error',
        text: err?.message || t('টোকেন মুছতে ত্রুটি হয়েছে।', 'Error deleting token.'),
      });
    } finally {
      setIsSavingCapiToken(false);
    }
  };

  const handleToggleServerCapi = async (next: boolean) => {
    if (!canManageMeta || !savedHasToken) return;
    setDraftMeta((prev) => ({ ...prev, capiEnabled: next }));
    try {
      const cleanedMeta: MetaPixelSettings = {
        ...savedMeta,
        ...draftMeta,
        capiEnabled: next,
        pixelId: draftPixelTrimmed || savedPixelTrimmed,
        status: savedHasToken
          ? vaultCapiMeta.status === 'connected' && draftPixelIsValid
            ? 'connected'
            : 'partial'
          : 'not_configured',
      };
      delete (cleanedMeta as any).capiToken;
      await onUpdateSettings({
        ...siteSettings,
        advertiserSettings: {
          ...(siteSettings.advertiserSettings || {}),
          meta: cleanedMeta,
        },
      });
      showNotice(
        next ? t('সার্ভার CAPI চালু হয়েছে', 'Server CAPI enabled') : t('সার্ভার CAPI বন্ধ হয়েছে', 'Server CAPI disabled'),
        'success'
      );
    } catch {
      setDraftMeta((prev) => ({ ...prev, capiEnabled: !next }));
      showNotice(t('সেভ করা যায়নি', 'Save failed'), 'error');
    }
  };

  const handleKeyModalStateChange = async (next: KeyTokenStateChange) => {
    setVaultCapiMeta({
      configured: next.configured,
      last4: next.last4,
      status: next.configured ? next.status || (next.verified !== false ? 'connected' : 'partial') : 'not_connected',
    });
    if (!next.configured) {
      setCachedMetaCapiBadge(null);
    }
    const nextMeta: MetaPixelSettings = {
      ...savedMeta,
      ...draftMeta,
      capiEnabled: next.configured ? true : false,
      hasCapiToken: next.configured,
      capiTokenLast4: next.configured ? next.last4 : '',
      pixelId: draftPixelTrimmed || savedPixelTrimmed,
      status: next.configured ? (next.verified !== false ? 'connected' : 'partial') : 'not_configured',
    };
    delete (nextMeta as any).capiToken;
    setDraftMeta(nextMeta);
    try {
      await onUpdateSettings({
        ...siteSettings,
        advertiserSettings: {
          ...(siteSettings.advertiserSettings || {}),
          meta: nextMeta,
        },
      });
    } catch {}
    showNotice(
      next.configured
        ? t(`CAPI টোকেন সেভ হয়েছে (••••${next.last4})`, `CAPI token saved (••••${next.last4})`)
        : t('CAPI টোকেন মুছে ফেলা হয়েছে', 'CAPI token deleted'),
      'success'
    );
  };

  const metaIntegrationPublicState: IntegrationPublicState = {
    id: 'meta_ads',
    name: 'Facebook Pixel + CAPI',
    kind: 'ads',
    kindLabelBn: 'বিজ্ঞাপন',
    status: savedHasToken && vaultCapiMeta.status === 'connected' ? 'connected' : savedPixelValid ? 'partial' : 'not_connected',
    disconnected: false,
    lastTestedAt: null,
    lastTestOk: savedHasToken && vaultCapiMeta.status === 'connected' ? true : null,
    lastTestMessageBn: savedHasToken
      ? `Set ••••${vaultCapiMeta.last4 || '••••'}`
      : 'Not set',
    lastActivityAt: null,
    lastActivitySummary: null,
    publicConfig: {
      pixelId: draftPixelTrimmed || savedPixelTrimmed,
    },
    secretMeta: savedHasToken
      ? { capiToken: { configured: true, last4: vaultCapiMeta.last4 || '' } }
      : {},
    permissionsSectionKey: 'FacebookAds',
  };

  // Save handler (never sends raw token in client settings)
  const handleSave = async () => {
    if (!canManageMeta || !isDirty || isSaving) return;
    if (!draftPixelIsEmpty && !draftPixelIsValid) {
      showNotice(t('সঠিক ১৫–১৬ সংখ্যার Pixel ID দিন', 'Enter a valid 15–16 digit Pixel ID'), 'error');
      return;
    }

    setIsSaving(true);
    try {
      const cleanedMeta: MetaPixelSettings = {
        ...savedMeta,
        ...draftMeta,
        capiEnabled: savedHasToken ? Boolean(draftMeta.capiEnabled) : false,
        pixelId: draftPixelTrimmed,
        testEventCode: (draftMeta.testEventCode || '').trim(),
        status: savedHasToken
          ? vaultCapiMeta.status === 'connected' && draftPixelIsValid
            ? 'connected'
            : 'partial'
          : 'not_configured',
      };
      delete (cleanedMeta as any).capiToken;

      await onUpdateSettings({
        ...siteSettings,
        advertiserSettings: {
          ...(siteSettings.advertiserSettings || {}),
          meta: cleanedMeta,
        },
      });

      setJustSavedSuccess(true);
      window.setTimeout(() => setJustSavedSuccess(false), 2500);
      if (onRecordAudit) {
        onRecordAudit(
          'Meta Ads Settings Updated',
          'facebook-ads',
          cleanedMeta.pixelId || 'not_configured',
          'Facebook Ads settings saved'
        );
      }
      showNotice(t('সেভ হয়েছে', 'Saved'), 'success');
    } catch {
      showNotice(t('সেভ করা যায়নি', 'Save failed'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDisconnect = async () => {
    if (!canManageMeta) return;
    setIsSaving(true);
    try {
      const clearedMeta: MetaPixelSettings = {
        ...savedMeta,
        ...draftMeta,
        pixelId: '',
        testEventCode: '',
        status: 'not_configured',
      };
      delete (clearedMeta as any).capiToken;
      await onUpdateSettings({
        ...siteSettings,
        advertiserSettings: {
          ...(siteSettings.advertiserSettings || {}),
          meta: clearedMeta,
        },
      });
      setDraftMeta(clearedMeta);
      setDisconnectStep(0);
      if (onRecordAudit) {
        onRecordAudit('Meta Ads Disconnected', 'facebook-ads', 'disconnected', 'Pixel disconnected');
      }
      showNotice(t('সংযোগ বিচ্ছিন্ন হয়েছে', 'Disconnected'), 'success');
    } catch {
      showNotice(t('বিচ্ছিন্ন করা যায়নি', 'Disconnect failed'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleFireTestEvent = async (
    eventName: 'PageView' | 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'Purchase'
  ) => {
    if (!savedPixelValid) {
      showNotice(t('আগে Pixel ID সেভ করুন', 'Save a valid Pixel ID first'), 'error');
      return;
    }
    setIsSendingTestEvent(eventName);
    try {
      const firstProduct = products[0];
      const firstCatalogId = resolveCatalogContentId(firstProduct) || 'SKU-01';
      const res = await sendManualTestEvent(
        eventName,
        {
          content_name: firstProduct?.name || 'KenaX Product',
          content_ids: [firstCatalogId],
          contents: [
            {
              id: firstCatalogId,
              quantity: 1,
              item_price: Number(firstProduct?.price) || 1250,
            },
          ],
          content_type: 'product',
          value: Number(firstProduct?.price) || 1250,
          currency: 'BDT',
        },
        siteSettings
      );
      await fetchServerLogs();
      if (res.success) {
        showNotice(
          t(`${eventName} পাঠানো হয়েছে`, `${eventName} sent`),
          'success'
        );
      } else {
        showNotice(
          t(
            `${eventName} টেস্ট ব্যর্থ: ${res.message || 'CAPI সার্ভার পাওয়া যায়নি'}`,
            `${eventName} test failed: ${res.message || 'CAPI endpoint unavailable'}`
          ),
          'error'
        );
      }
    } catch {
      showNotice(t(`${eventName} টেস্ট ব্যর্থ: নেটওয়ার্ক ত্রুটি`, `${eventName} test failed`), 'error');
    } finally {
      setIsSendingTestEvent(null);
    }
  };

  const handleExportLogsCsv = () => {
    const exportRows = filteredEventLogs.length > 0 ? filteredEventLogs : scopedDrawerLogs;
    if (exportRows.length === 0) return;
    const headers = ['Timestamp', 'Event', 'Source', 'Status', 'Value_BDT', 'Order_ID', 'Event_ID'];
    const esc = (v: string | number | undefined) =>
      v === undefined || v === null ? '' : `"${String(v).replace(/"/g, '""')}"`;
    const csv = [
      headers.join(','),
      ...exportRows.map((l) =>
        [
          esc(l.timestamp),
          esc(l.eventName),
          esc(l.source),
          esc(l.status),
          esc(l.amount),
          esc(l.orderId),
          esc(l.eventId),
        ].join(',')
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kenax-meta-events-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const pixelScriptBlocked =
    typeof window !== 'undefined' && window.__kenaxMetaPixelScriptStatus === 'blocked';

  return (
    <div className="min-h-full bg-[#F8FAFC] text-slate-900 -m-3 sm:-m-6 p-4 sm:p-6 lg:p-8 pb-24 sm:pb-12">
      <div className="mx-auto max-w-[1160px] space-y-6">
        {/* MINIMAL TOP BAR: Sub-tabs Overview | Setup | Catalog & Events + Save when dirty */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-0">
          <nav
            role="tablist"
            aria-label={t('ফেসবুক অ্যাডস', 'Facebook Ads')}
            className="flex items-center gap-6 overflow-x-auto scrollbar-none -mb-px"
          >
            {(
              [
                { id: 'overview', label: t('ওভারভিউ', 'Overview') },
                { id: 'setup', label: t('সেটআপ', 'Setup') },
                { id: 'catalog', label: t('ক্যাটালগ ও ইভেন্ট', 'Catalog & Events') },
              ] as const
            ).map((tab) => {
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSubTab(tab.id)}
                  className={`relative pb-3 text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active ? 'text-[#0F766E]' : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[#0F766E]" />
                  )}
                </button>
              );
            })}
          </nav>

          {subTab === 'setup' && canManageMeta && (
            <div className="pb-2.5 flex items-center justify-end">
              <button
                type="button"
                onClick={handleSave}
                disabled={!isDirty || isSaving}
                className={`inline-flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
                  isDirty && !isSaving
                    ? 'bg-[#0F766E] text-white hover:bg-[#0D655E] cursor-pointer'
                    : justSavedSuccess
                    ? 'bg-[#0F766E] text-white cursor-default'
                    : 'bg-slate-200/70 text-slate-400 cursor-not-allowed'
                }`}
              >
                {isSaving ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : justSavedSuccess ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>
                  {isSaving
                    ? t('সেভ হচ্ছে...', 'Saving...')
                    : justSavedSuccess
                    ? t('সেভ হয়েছে', 'Saved')
                    : t('সেভ করুন', 'Save')}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Inline Toast */}
        {feedbackToast && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-sm font-medium ${
              feedbackToast.tone === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}
          >
            {feedbackToast.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0F766E]" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span>{feedbackToast.message}</span>
          </div>
        )}

        {/* TAB 1: OVERVIEW (ANALYTICS FIRST — ZERO SETTINGS MIXED BELOW) */}
        {subTab === 'overview' && (
          <AdsPlatformOverviewSection
            platform="meta"
            products={products}
            landingPages={landingPages}
            isBn={isBn}
          />
        )}

        {/* TAB 2: SETUP (3-ROW CHECKLIST + COLLAPSED ADVANCED TOGGLES) */}
        {subTab === 'setup' && (
          <div className="space-y-4">
            <section className="rounded-xl border border-slate-200/80 bg-white divide-y divide-slate-100 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              {/* Row 1: Pixel ID */}
              <div className="p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {t('১. পিক্সেল আইডি', '1. Pixel ID')}
                    </span>
                    <span
                      className={`text-xs font-medium ${
                        savedPixelValid ? 'text-[#0F766E]' : 'text-slate-400'
                      }`}
                    >
                      {savedPixelValid
                        ? t('সেট আছে', 'Set')
                        : t('সেট নেই', 'Not set')}
                    </span>
                    {pixelScriptBlocked && (
                      <span className="text-xs font-medium text-rose-600">
                        {t('ব্লকড', 'Blocked')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="w-full sm:w-[280px]">
                  {canManageMeta ? (
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="Meta Pixel ID"
                      value={draftMeta.pixelId || ''}
                      onChange={(e) =>
                        setDraftMeta((prev) => ({
                          ...prev,
                          pixelId: e.target.value.replace(/[^\d]/g, '').slice(0, 16),
                        }))
                      }
                      placeholder="1860090335274653"
                      className="w-full h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-mono text-slate-900 tabular-nums focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15"
                    />
                  ) : (
                    <div className="h-10 rounded-lg border border-slate-100 bg-slate-50 px-3 flex items-center text-sm font-mono text-slate-500">
                      {savedPixelValid ? maskPixelId(savedPixelTrimmed) : '—'}
                    </div>
                  )}
                </div>
              </div>

              {/* Row 2: CAPI Token (Password input + Save + Replace + Delete + Server CAPI toggle) */}
              <div className="p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-sm font-semibold text-slate-900">
                      {t('২. CAPI টোকেন', '2. CAPI Token')}
                    </span>
                    <span className="text-xs font-medium text-slate-400">
                      {t('আবশ্যক', 'Required')}
                    </span>
                    <span
                      className={`text-xs font-semibold tabular-nums ${
                        savedHasToken ? 'text-[#0F766E]' : 'text-amber-700'
                      }`}
                    >
                      {savedHasToken
                        ? `${t('সেট আছে', 'Set')}${vaultCapiMeta.last4 ? ` · ••••${vaultCapiMeta.last4}` : ''}`
                        : t('সেট নেই', 'Not set')}
                    </span>
                  </div>

                  {/* Manage Key Modal trigger + Server CAPI Toggle (ON only when token saved) */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    {canManageMeta && (
                      <button
                        type="button"
                        data-testid="setup-manage-capi-btn"
                        onClick={() => setIsKeyModalOpen(true)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] cursor-pointer whitespace-nowrap"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>{t('ম্যানেজ', 'Manage')}</span>
                      </button>
                    )}
                    <span
                      className={`text-xs font-semibold ${
                        !savedHasToken
                          ? 'text-slate-400'
                          : effectiveCapiToggleOn
                          ? 'text-[#0F766E]'
                          : 'text-slate-600'
                      }`}
                    >
                      {t('সার্ভার CAPI', 'Server CAPI')}:{' '}
                      {effectiveCapiToggleOn ? t('চালু', 'ON') : t('বন্ধ', 'OFF')}
                    </span>
                    <MinimalSwitch
                      checked={effectiveCapiToggleOn}
                      disabled={!canManageMeta || !savedHasToken}
                      ariaLabel={t('সার্ভার CAPI চালু বা বন্ধ', 'Toggle Server CAPI')}
                      onChange={handleToggleServerCapi}
                    />
                  </div>
                </div>

                {canManageMeta && (
                  <div className="space-y-2.5">
                    {/* Masked stored view + Replace / Delete actions */}
                    {savedHasToken && !isReplacingCapiToken ? (
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="flex-1 min-w-0 h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 flex items-center gap-2 text-xs font-mono text-slate-700">
                          <KeyRound className="h-3.5 w-3.5 text-[#0F766E] shrink-0" />
                          <span className="truncate">
                            ••••••••••••{vaultCapiMeta.last4 || '••••'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isSavingCapiToken}
                            onClick={() => {
                              setIsReplacingCapiToken(true);
                              setConfirmDeleteCapiStep(0);
                              setCapiActionFeedback(null);
                            }}
                            className="h-10 px-3.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            {t('বদলান', 'Replace')}
                          </button>

                          {confirmDeleteCapiStep === 0 ? (
                            <button
                              type="button"
                              disabled={isSavingCapiToken}
                              onClick={() => setConfirmDeleteCapiStep(1)}
                              className="inline-flex h-10 items-center gap-1.5 px-3.5 rounded-lg border border-rose-200 bg-white text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>{t('মুছুন', 'Delete')}</span>
                            </button>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isSavingCapiToken}
                                onClick={handleDeleteCapiToken}
                                className="h-10 px-3.5 rounded-lg bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer disabled:opacity-50"
                              >
                                {t('নিশ্চিত — মুছুন', 'Confirm Delete')}
                              </button>
                              <button
                                type="button"
                                disabled={isSavingCapiToken}
                                onClick={() => setConfirmDeleteCapiStep(0)}
                                className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 cursor-pointer"
                              >
                                {t('বাতিল', 'Cancel')}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      /* Password Input + Save (shown when Not set OR when clicking Replace) */
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="relative flex-1 min-w-0">
                          <input
                            type={showCapiTokenInput ? 'text' : 'password'}
                            autoComplete="new-password"
                            aria-label={t('Meta CAPI Access Token', 'Meta CAPI Access Token')}
                            value={capiTokenInput}
                            onChange={(e) => setCapiTokenInput(e.target.value)}
                            placeholder="CAPI Access Token"
                            className="w-full h-10 rounded-lg border border-slate-200 bg-white pl-3 pr-10 text-xs font-mono text-slate-900 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15"
                          />
                          <button
                            type="button"
                            aria-label={showCapiTokenInput ? t('লুকান', 'Hide') : t('দেখুন', 'Show')}
                            onClick={() => setShowCapiTokenInput((prev) => !prev)}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md text-slate-500 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                          >
                            {showCapiTokenInput ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isSavingCapiToken || !capiTokenInput.trim()}
                            onClick={handleSaveCapiToken}
                            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white hover:bg-[#0D655E] disabled:bg-slate-200 disabled:text-slate-400 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                          >
                            {isSavingCapiToken ? (
                              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Save className="h-3.5 w-3.5" />
                            )}
                            <span>{t('সেভ করুন', 'Save')}</span>
                          </button>
                          {isReplacingCapiToken && (
                            <button
                              type="button"
                              disabled={isSavingCapiToken}
                              onClick={() => {
                                setIsReplacingCapiToken(false);
                                setCapiTokenInput('');
                                setShowCapiTokenInput(false);
                              }}
                              className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 cursor-pointer"
                            >
                              {t('বাতিল', 'Cancel')}
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {capiActionFeedback && (
                      <div
                        role="status"
                        className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
                          capiActionFeedback.tone === 'success'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                            : 'border-rose-200 bg-rose-50 text-rose-900'
                        }`}
                      >
                        {capiActionFeedback.tone === 'success' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                        )}
                        <span>{capiActionFeedback.text}</span>
                      </div>
                    )}
                    {workerStatusError && !capiActionFeedback && (
                      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-700">
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                        <span className="break-all">{workerStatusError}</span>
                      </div>
                    )}

                    <div className="flex flex-col gap-1 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-[11px] font-mono text-slate-600">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 break-all">
                        <span className="font-semibold text-slate-800">POST</span>
                        <span>{buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-token')}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 break-all">
                        <span className="font-semibold text-slate-800">POST</span>
                        <span>{buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-event')}</span>
                      </div>
                    </div>
                  </div>
                )}

                {!canManageMeta && onNavigateToIntegration && (
                  <div className="text-xs text-slate-400">
                    {t('শুধু সুপার অ্যাডমিন CAPI টোকেন পরিবর্তন করতে পারেন।', 'Only Super Admin can manage CAPI token.')}
                  </div>
                )}
              </div>

              {/* Row 3: Test Event */}
              <div className="p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-sm font-semibold text-slate-900">
                  {t('৩. টেস্ট ইভেন্ট', '3. Test Event')}
                </span>

                <div className="flex flex-wrap items-center gap-1.5">
                  {TEST_EVENT_NAMES.map((evName) => {
                    const loading = isSendingTestEvent === evName;
                    return (
                      <button
                        key={evName}
                        type="button"
                        disabled={!savedPixelValid || Boolean(isSendingTestEvent)}
                        onClick={() => handleFireTestEvent(evName)}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        {loading ? '...' : evName}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Collapsed Advanced Toggles */}
            <section className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
              <button
                type="button"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                aria-expanded={advancedOpen}
                className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
              >
                <span className="text-sm font-semibold text-slate-900">
                  {t('অ্যাডভান্সড সেটিংস', 'Advanced settings')}
                </span>
                {advancedOpen ? (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                )}
              </button>

              {advancedOpen && (
                <div className="border-t border-slate-100 divide-y divide-slate-100">
                  {/* Master Tracking */}
                  <div className="px-5 py-3.5 flex items-center justify-between gap-4">
                    <span className="text-sm text-slate-700">
                      {t('ট্র্যাকিং চালু', 'Tracking enabled')}
                    </span>
                    <MinimalSwitch
                      checked={Boolean(draftMeta.enabled)}
                      disabled={!canManageMeta}
                      ariaLabel={t('ট্র্যাকিং চালু', 'Tracking enabled')}
                      onChange={(next) => setDraftMeta((prev) => ({ ...prev, enabled: next }))}
                    />
                  </div>

                  {/* Exclude Admin/Staff/Test */}
                  <div className="px-5 py-3.5 flex items-center justify-between gap-4">
                    <span className="text-sm text-slate-700">
                      {t('অ্যাডমিন ও স্টাফ ব্রাউজিং বাদ', 'Exclude admin & staff traffic')}
                    </span>
                    <MinimalSwitch
                      checked={draftMeta.excludeAdminStaffTraffic !== false}
                      disabled={!canManageMeta}
                      ariaLabel={t('অ্যাডমিন ও স্টাফ ব্রাউজিং বাদ', 'Exclude admin & staff traffic')}
                      onChange={(next) =>
                        setDraftMeta((prev) => ({ ...prev, excludeAdminStaffTraffic: next }))
                      }
                    />
                  </div>

                  {/* Advanced Matching */}
                  <div className="px-5 py-3.5 flex items-center justify-between gap-4">
                    <span className="text-sm text-slate-700">
                      {t('অ্যাডভান্সড ম্যাচিং', 'Advanced matching')}
                    </span>
                    <MinimalSwitch
                      checked={Boolean(draftMeta.enableAdvancedMatching)}
                      disabled={!canManageMeta}
                      ariaLabel={t('অ্যাডভান্সড ম্যাচিং', 'Advanced matching')}
                      onChange={(next) =>
                        setDraftMeta((prev) => ({ ...prev, enableAdvancedMatching: next }))
                      }
                    />
                  </div>

                  {/* Test Event Code */}
                  <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <span className="text-sm text-slate-700">
                      {t('টেস্ট ইভেন্ট কোড', 'Test event code')}
                    </span>
                    <input
                      type="text"
                      disabled={!canManageMeta}
                      value={draftMeta.testEventCode || ''}
                      onChange={(e) =>
                        setDraftMeta((prev) => ({ ...prev, testEventCode: e.target.value.trim() }))
                      }
                      placeholder="TEST12345"
                      className="h-9 w-full sm:w-52 rounded-lg border border-slate-200 bg-white px-3 text-xs font-mono text-slate-900 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15"
                    />
                  </div>

                  {/* Per-Event Toggles */}
                  <div className="px-5 py-4 space-y-2.5">
                    <div className="text-xs font-semibold text-slate-500">
                      {t('ইভেন্ট সমূহ', 'Events')}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2.5">
                      {EVENT_ROWS.map((ev) => (
                        <div key={ev.key} className="flex items-center justify-between py-1">
                          <span className="text-sm text-slate-700">
                            {isBn ? ev.bnLabel : ev.metaName}
                          </span>
                          <MinimalSwitch
                            checked={Boolean(draftMeta.events?.[ev.key] ?? true)}
                            disabled={!canManageMeta}
                            ariaLabel={ev.metaName}
                            onChange={(next) =>
                              setDraftMeta((prev) => ({
                                ...prev,
                                events: {
                                  ...(prev.events || DEFAULT_META_EVENTS),
                                  [ev.key]: next,
                                },
                              }))
                            }
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Disconnect */}
                  {canManageMeta && (
                    <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                      <span className="text-sm text-slate-600">
                        {t('পিক্সেল সংযোগ বিচ্ছিন্ন', 'Disconnect pixel')}
                      </span>
                      {disconnectStep === 0 && (
                        <button
                          type="button"
                          onClick={() => setDisconnectStep(1)}
                          className="h-9 px-3.5 rounded-lg border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          {t('বিচ্ছিন্ন করুন', 'Disconnect')}
                        </button>
                      )}
                      {disconnectStep === 1 && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDisconnectStep(0)}
                            className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 cursor-pointer"
                          >
                            {t('বাতিল', 'Cancel')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDisconnectStep(2)}
                            className="h-9 px-3 rounded-lg bg-rose-600 text-xs font-semibold text-white cursor-pointer"
                          >
                            {t('নিশ্চিত করুন', 'Confirm')}
                          </button>
                        </div>
                      )}
                      {disconnectStep === 2 && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDisconnectStep(0)}
                            className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 cursor-pointer"
                          >
                            {t('বাতিল', 'Cancel')}
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={handleConfirmDisconnect}
                            className="h-9 px-3 rounded-lg bg-rose-700 text-xs font-semibold text-white cursor-pointer"
                          >
                            {t('এখনই মুছুন', 'Disconnect now')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: CATALOG & EVENTS (FEED STATUS + URL COPY + EVENT LOG DRAWER) */}
        {subTab === 'catalog' && (
          <div className="space-y-4">
            {/* Catalog Feed Card (Worker-only URL) */}
            <section className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h2 className="text-sm font-semibold text-slate-900">
                    {t('ক্যাটালগ ফিড', 'Catalog feed')}
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums ${
                      workerFeedCheck.status === 'live'
                        ? 'text-[#0F766E]'
                        : workerFeedCheck.status === 'checking'
                        ? 'text-slate-400'
                        : 'text-rose-600'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        workerFeedCheck.status === 'live'
                          ? 'bg-[#0F766E]'
                          : workerFeedCheck.status === 'checking'
                          ? 'bg-slate-300 animate-pulse'
                          : 'bg-rose-500'
                      }`}
                    />
                    {workerFeedCheck.status === 'live' && workerFeedCheck.itemCount !== null
                      ? `${t('অনলাইন', 'Online')} · ${formatAdsCount(workerFeedCheck.itemCount, isBn)} ${t('পণ্য', 'items')}`
                      : workerFeedCheck.status === 'checking'
                      ? t('যাচাই হচ্ছে...', 'Verifying...')
                      : workerFeedCheck.httpStatus
                      ? `${t('অফলাইন', 'Offline')} (${formatAdsCount(workerFeedCheck.httpStatus, isBn)})`
                      : t('অফলাইন', 'Offline')}
                  </span>
                  {workerFeedCheck.verifiedAt && workerFeedCheck.status !== 'checking' && (
                    <span className="text-xs text-slate-400 tabular-nums">
                      {t('যাচাই:', 'Verified:')} {formatDateTimeShort(workerFeedCheck.verifiedAt, isBn)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={checkWorkerFeed}
                    disabled={workerFeedCheck.status === 'checking'}
                    aria-label={t('ফিড যাচাই', 'Verify feed')}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        workerFeedCheck.status === 'checking' ? 'animate-spin' : ''
                      }`}
                    />
                    <span>{t('যাচাই', 'Verify')}</span>
                  </button>
                  <a
                    href={xmlFeedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <span>{t('খুলুন', 'Open')}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              {workerFeedCheck.status === 'offline' && workerFeedCheck.error && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                  <span>{workerFeedCheck.error}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="flex-1 min-w-0 h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 flex items-center text-xs font-mono text-slate-700 truncate">
                  {xmlFeedUrl}
                </div>
                <button
                  type="button"
                  onClick={handleCopyFeed}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white hover:bg-[#0D655E] transition-colors cursor-pointer"
                >
                  {copiedFeed ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedFeed ? t('কপি হয়েছে', 'Copied') : t('কপি', 'Copy')}</span>
                </button>
              </div>

              {/* Public Image Health & Missing image_link List */}
              {workerFeedCheck.status === 'live' && workerFeedCheck.itemCount !== null && (
                <div className="pt-3 border-t border-slate-100 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                      {enrichedMissingImages.length > 0 ? (
                        <>
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                          <span>
                            {t(
                              `পাবলিক ছবি নেই (${formatAdsCount(enrichedMissingImages.length, isBn)}/${formatAdsCount(workerFeedCheck.itemCount, isBn)})`,
                              `Missing public image (${enrichedMissingImages.length}/${workerFeedCheck.itemCount})`
                            )}
                          </span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#0F766E]" />
                          <span>
                            {t(
                              `সব পণ্যে পাবলিক ছবি আছে (${formatAdsCount(workerFeedCheck.itemCount, isBn)})`,
                              `All items have a public image URL (${workerFeedCheck.itemCount})`
                            )}
                          </span>
                        </>
                      )}
                    </span>
                    {workerFeedCheck.hasBase64Image && (
                      <span className="font-semibold text-rose-600">
                        {t('base64 শনাক্ত হয়েছে', 'Base64 detected')}
                      </span>
                    )}
                  </div>

                  {enrichedMissingImages.length > 0 && (
                    <div className="rounded-lg border border-amber-200/80 bg-amber-50/40 divide-y divide-amber-100/80">
                      {enrichedMissingImages.map((item) => (
                        <div
                          key={`${item.id}-${item.title}`}
                          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-[11px] font-semibold text-slate-700 shrink-0">
                              {item.id || '—'}
                            </span>
                            <span className="font-medium text-slate-900 truncate">
                              {item.title}
                            </span>
                          </div>
                          <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                            <span className="text-amber-800">
                              {isBn ? item.causeBn : item.causeEn}
                            </span>
                            {item.product && onEditProduct ? (
                              <button
                                type="button"
                                onClick={() => onEditProduct(item.product!)}
                                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-[#0F766E] hover:border-[#0F766E] hover:bg-teal-50/50 transition-colors cursor-pointer"
                              >
                                {t('এডিট', 'Edit')}
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {item.product ? item.product.sku || item.product.id : '—'}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Event Delivery Summary Table + Drawer Trigger */}
            <section className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-100">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    {t('ইভেন্ট সারাংশ', 'Events')}
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {t(
                      'ব্রাউজার = পিক্সেল · সার্ভার = CAPI · পাঠানো = সফল ডেলিভারি · মূল্য = ৳ মোট পরিমাণ',
                      'Browser: Pixel fires · Server: CAPI calls · Sent: Verified deliveries · Value: Tracked BDT total'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="open-event-log-drawer-btn"
                  onClick={() => {
                    fetchServerLogs();
                    setEventLogDrawerOpen(true);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <History className="h-3.5 w-3.5 text-slate-500" />
                  <span>
                    {t('ইভেন্ট লগ', 'Event log')} ({formatAdsCount(scopedDrawerLogs.length, isBn)})
                  </span>
                </button>
              </div>

              {capiErrorLogs.length > 0 && (
                <div
                  data-testid="catalog-events-capi-error-banner"
                  className="mx-5 mt-4 mb-2 rounded-lg border border-rose-200 bg-rose-50/90 px-4 py-3 flex flex-wrap items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-rose-900">
                        {t(
                          `সার্ভার CAPI ডেলিভারিতে ${formatAdsCount(capiErrorLogs.length, true)}টি ত্রুটি পাওয়া গেছে`,
                          `${capiErrorLogs.length} Server CAPI error(s) detected`
                        )}
                      </p>
                      <p className="text-xs text-rose-700 break-words">
                        {capiErrorLogs[0].eventName}
                        {capiErrorLogs[0].orderId ? ` (${capiErrorLogs[0].orderId})` : ''}:{' '}
                        {capiErrorLogs[0].errorMessage ||
                          t('সার্ভার CAPI পাঠানো যায়নি', 'Server CAPI delivery failed')}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="catalog-events-view-capi-errors-btn"
                    onClick={() => {
                      fetchServerLogs();
                      setDrawerStatusFilter('failed');
                      setEventLogDrawerOpen(true);
                    }}
                    className="h-8 px-3 rounded-lg border border-rose-300 bg-white text-xs font-semibold text-rose-700 hover:bg-rose-100/60 cursor-pointer shrink-0"
                  >
                    {t('ত্রুটি দেখুন', 'View errors')}
                  </button>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                      <th className="py-2.5 pl-5 pr-3 text-left">{t('ইভেন্ট', 'Event')}</th>
                      <th
                        className="py-2.5 px-3 text-right"
                        title={t('ব্রাউজার পিক্সেল থেকে পাঠানো ইভেন্ট', 'Events fired from customer browser Pixel')}
                      >
                        {t('ব্রাউজার', 'Browser')}
                      </th>
                      <th
                        className="py-2.5 px-3 text-right"
                        title={t('সার্ভার CAPI দিয়ে পাঠানো ইভেন্ট', 'Events dispatched from server Conversions API')}
                      >
                        {t('সার্ভার', 'Server')}
                      </th>
                      <th
                        className="py-2.5 px-3 text-right"
                        title={t('সফলভাবে পাঠানো ইভেন্ট সংখ্যা', 'Verified delivered events count')}
                      >
                        {t('পাঠানো', 'Sent')}
                      </th>
                      <th
                        className="py-2.5 px-3 text-right"
                        title={t('এই ইভেন্টে ট্র্যাককৃত মোট মূল্য (BDT)', 'Total tracked value in BDT')}
                      >
                        {t('মূল্য', 'Value')}
                      </th>
                      <th className="py-2.5 pl-3 pr-5 text-right">{t('সর্বশেষ', 'Last')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {EVENT_ROWS.map((row) => {
                      const stat = perEventStats[row.metaName] || {
                        browserCount: 0,
                        serverCount: 0,
                        sentCount: 0,
                        valueTotal: 0,
                        lastTimestamp: undefined as string | undefined,
                      };
                      return (
                        <tr key={row.metaName} className="hover:bg-slate-50/50 transition-colors">
                          <td className="py-3 pl-5 pr-3 font-medium text-slate-900">
                            {isBn ? row.bnLabel : row.metaName}
                          </td>
                          <td className="py-3 px-3 text-right font-semibold text-slate-900 tabular-nums">
                            {formatAdsCount(stat.browserCount, isBn)}
                          </td>
                          <td className="py-3 px-3 text-right font-semibold text-slate-900 tabular-nums">
                            {formatAdsCount(stat.serverCount, isBn)}
                          </td>
                          <td className="py-3 px-3 text-right font-semibold text-[#0F766E] tabular-nums">
                            {formatAdsCount(stat.sentCount, isBn)}
                          </td>
                          <td className="py-3 px-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {stat.valueTotal > 0 ? `৳${formatAdsCount(Math.round(stat.valueTotal), isBn)}` : '—'}
                          </td>
                          <td className="py-3 pl-3 pr-5 text-right text-xs text-slate-500 tabular-nums whitespace-nowrap">
                            {formatDateTimeShort(stat.lastTimestamp, isBn)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* EVENT LOG SLIDE-OVER DRAWER (positioned strictly below fixed TEST bar) */}
      {eventLogDrawerOpen && (
        <div
          data-testid="event-log-drawer-backdrop"
          className={`fixed z-[110] flex justify-end bg-slate-900/35 backdrop-blur-[1px] ${
            IS_TEST_ENV ? 'top-9 md:top-8 bottom-0 left-0 right-0' : 'inset-0'
          }`}
          onClick={() => setEventLogDrawerOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('ইভেন্ট লগ', 'Event log')}
            data-testid="event-log-drawer"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl h-full bg-white shadow-2xl flex flex-col border-l border-slate-200"
          >
            {/* Header with Scope + Labeled Action Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-white shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-base font-semibold text-slate-900 truncate">
                  {t('ইভেন্ট লগ', 'Event log')}
                </h2>
                <span
                  data-testid="event-log-scope-badge"
                  className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-600 shrink-0"
                >
                  {t('সর্বশেষ ১০০', 'Latest 100')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="event-log-csv-btn"
                  onClick={handleExportLogsCsv}
                  disabled={scopedDrawerLogs.length === 0}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  data-testid="event-log-refresh-btn"
                  onClick={fetchServerLogs}
                  disabled={isLoadingLogs}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoadingLogs ? 'animate-spin' : ''}`} />
                  <span>{t('রিফ্রেশ', 'Refresh')}</span>
                </button>
                <button
                  type="button"
                  data-testid="event-log-clear-btn"
                  onClick={() => {
                    clearEventLogs();
                    setBrowserLogs([]);
                  }}
                  disabled={browserLogs.length === 0}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{t('মুছুন', 'Clear')}</span>
                </button>
                <button
                  type="button"
                  data-testid="event-log-close-btn"
                  onClick={() => setEventLogDrawerOpen(false)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>{t('বন্ধ', 'Close')}</span>
                </button>
              </div>
            </div>

            {/* Filter Bar: Event type, Source, Status, Date */}
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 bg-slate-50/70 space-y-2.5 shrink-0">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label
                    htmlFor="drawer-event-type-filter"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    {t('ইভেন্টের ধরন', 'Event type')}
                  </label>
                  <select
                    id="drawer-event-type-filter"
                    data-testid="drawer-event-type-filter"
                    value={selectedEventFilter}
                    onChange={(e) => setSelectedEventFilter(e.target.value)}
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 focus:border-[#0F766E] focus:outline-none"
                  >
                    <option value="ALL">
                      {t('সব ইভেন্ট', 'All events')} ({formatAdsCount(scopedDrawerLogs.length, isBn)})
                    </option>
                    {EVENT_ROWS.map((r) => (
                      <option key={r.metaName} value={r.metaName}>
                        {isBn ? r.bnLabel : r.metaName} (
                        {formatAdsCount(drawerCounts.byEvent[r.metaName] || 0, isBn)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="drawer-source-filter"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    {t('উৎস', 'Source')}
                  </label>
                  <select
                    id="drawer-source-filter"
                    data-testid="drawer-source-filter"
                    value={drawerSourceFilter}
                    onChange={(e) =>
                      setDrawerSourceFilter(
                        e.target.value as 'ALL' | 'browser' | 'server' | 'both'
                      )
                    }
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 focus:border-[#0F766E] focus:outline-none"
                  >
                    <option value="ALL">
                      {t('সব উৎস', 'All sources')} ({formatAdsCount(scopedDrawerLogs.length, isBn)})
                    </option>
                    <option value="browser">
                      {t('ব্রাউজার', 'Browser')} ({formatAdsCount(drawerCounts.bySource.browser, isBn)})
                    </option>
                    <option value="server">
                      {t('সার্ভার', 'Server')} ({formatAdsCount(drawerCounts.bySource.server, isBn)})
                    </option>
                    <option value="both">
                      {t('উভয়', 'Both')} ({formatAdsCount(drawerCounts.bySource.both, isBn)})
                    </option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="drawer-status-filter"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    {t('অবস্থা', 'Status')}
                  </label>
                  <select
                    id="drawer-status-filter"
                    data-testid="drawer-status-filter"
                    value={drawerStatusFilter}
                    onChange={(e) =>
                      setDrawerStatusFilter(
                        e.target.value as 'ALL' | 'sent' | 'failed' | 'simulated' | 'skipped'
                      )
                    }
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 focus:border-[#0F766E] focus:outline-none"
                  >
                    <option value="ALL">
                      {t('সব অবস্থা', 'All statuses')} ({formatAdsCount(scopedDrawerLogs.length, isBn)})
                    </option>
                    <option value="sent">
                      {t('পাঠানো', 'Sent')} ({formatAdsCount(drawerCounts.byStatus.sent, isBn)})
                    </option>
                    <option value="failed">
                      {t('ব্যর্থ', 'Failed')} ({formatAdsCount(drawerCounts.byStatus.failed, isBn)})
                    </option>
                    <option value="simulated">
                      {t('সিমুলেটেড', 'Simulated')} ({formatAdsCount(drawerCounts.byStatus.simulated, isBn)})
                    </option>
                    <option value="skipped">
                      {t('বাদ', 'Skipped')} ({formatAdsCount(drawerCounts.byStatus.skipped, isBn)})
                    </option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="drawer-date-filter"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    {t('তারিখ', 'Date')}
                  </label>
                  <select
                    id="drawer-date-filter"
                    data-testid="drawer-date-filter"
                    value={drawerDateFilter}
                    onChange={(e) =>
                      setDrawerDateFilter(e.target.value as 'all' | 'today' | '7d' | '30d')
                    }
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 focus:border-[#0F766E] focus:outline-none"
                  >
                    <option value="all">{t('সব তারিখ', 'All dates')}</option>
                    <option value="today">{t('আজ', 'Today')}</option>
                    <option value="7d">{t('গত ৭ দিন', 'Last 7 days')}</option>
                    <option value="30d">{t('গত ৩০ দিন', 'Last 30 days')}</option>
                  </select>
                </div>
              </div>

              {/* Scope Count Readout + Metric Headings (Browser / Server / Sent / Value) */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                <div className="flex items-center gap-2 text-slate-600 font-medium">
                  <span data-testid="drawer-showing-count" className="tabular-nums">
                    {t(
                      `সর্বশেষ ${formatAdsCount(scopedDrawerLogs.length, true)}টির মধ্যে ${formatAdsCount(filteredEventLogs.length, true)}টি দেখাচ্ছে`,
                      `Showing ${filteredEventLogs.length} of ${scopedDrawerLogs.length} (Latest 100)`
                    )}
                  </span>
                  {hasActiveDrawerFilters && (
                    <button
                      type="button"
                      data-testid="drawer-reset-filters-inline"
                      onClick={resetDrawerFilters}
                      className="text-[#0F766E] hover:underline font-semibold cursor-pointer"
                    >
                      {t('রিসেট', 'Reset')}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-2 text-right">
                  <div
                    className="rounded-md bg-white border border-slate-200 px-2 py-1"
                    title={t('ব্রাউজার পিক্সেল থেকে ফায়ার', 'Pixel events fired in browser')}
                  >
                    <div className="text-[10px] text-slate-500 font-medium">
                      {t('ব্রাউজার', 'Browser')}
                    </div>
                    <div className="text-xs font-bold text-slate-900 tabular-nums">
                      {formatAdsCount(drawerSummaryMetrics.browser, isBn)}
                    </div>
                  </div>
                  <div
                    className="rounded-md bg-white border border-slate-200 px-2 py-1"
                    title={t('সার্ভার CAPI কল', 'CAPI events sent from server')}
                  >
                    <div className="text-[10px] text-slate-500 font-medium">
                      {t('সার্ভার', 'Server')}
                    </div>
                    <div className="text-xs font-bold text-slate-900 tabular-nums">
                      {formatAdsCount(drawerSummaryMetrics.server, isBn)}
                    </div>
                  </div>
                  <div
                    className="rounded-md bg-white border border-slate-200 px-2 py-1"
                    title={t('সফল ডেলিভারি', 'Verified sent deliveries')}
                  >
                    <div className="text-[10px] text-slate-500 font-medium">
                      {t('পাঠানো', 'Sent')}
                    </div>
                    <div className="text-xs font-bold text-[#0F766E] tabular-nums">
                      {formatAdsCount(drawerSummaryMetrics.sent, isBn)}
                    </div>
                  </div>
                  <div
                    className="rounded-md bg-white border border-slate-200 px-2 py-1"
                    title={t('ট্র্যাককৃত মোট মূল্য (BDT)', 'Tracked value in BDT')}
                  >
                    <div className="text-[10px] text-slate-500 font-medium">
                      {t('মূল্য', 'Value')}
                    </div>
                    <div className="text-xs font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      ৳{formatAdsCount(Math.round(drawerSummaryMetrics.value), isBn)}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Log List + Distinct Empty States */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {scopedDrawerLogs.length === 0 ? (
                <div
                  data-testid="drawer-empty-no-events"
                  className="py-16 px-6 text-center space-y-2"
                >
                  <p className="text-sm font-semibold text-slate-700">
                    {t('এখনো কোনো ইভেন্ট রেকর্ড হয়নি', 'No events recorded yet')}
                  </p>
                  <p className="text-xs text-slate-500">
                    {t(
                      'দোকানে ভিজিট বা টেস্ট ইভেন্ট পাঠালে এখানে দেখা যাবে।',
                      'Storefront visits or manual test events will appear here.'
                    )}
                  </p>
                </div>
              ) : filteredEventLogs.length === 0 ? (
                <div
                  data-testid="drawer-empty-filtered"
                  className="py-16 px-6 text-center space-y-3"
                >
                  <p className="text-sm font-semibold text-slate-700">
                    {t('এই ফিল্টারে কোনো ইভেন্ট পাওয়া যায়নি', 'No matching events for current filters')}
                  </p>
                  <button
                    type="button"
                    data-testid="drawer-reset-filters-btn"
                    onClick={resetDrawerFilters}
                    className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-[#0F766E] hover:bg-teal-50/50 cursor-pointer"
                  >
                    {t('ফিল্টার রিসেট করুন', 'Reset filters')}
                  </button>
                </div>
              ) : (
                filteredEventLogs.map((log) => (
                  <div key={log.id} className="px-4 sm:px-5 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <span>{log.eventName}</span>
                        <span className="text-xs font-normal text-slate-500">
                          {log.source === 'both'
                            ? t('ব্রাউজার + সার্ভার', 'Browser + Server')
                            : log.source === 'server'
                            ? t('সার্ভার', 'Server')
                            : t('ব্রাউজার', 'Browser')}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        {formatDateTimeShort(log.timestamp, isBn)}
                        {log.amount !== undefined && ` · ৳${formatAdsCount(log.amount, isBn)}`}
                        {log.orderId && ` · ${log.orderId}`}
                      </div>
                      {log.errorMessage && (
                        <div className="text-xs text-rose-600 mt-1 break-words">{log.errorMessage}</div>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`text-xs font-semibold ${
                          log.status === 'sent'
                            ? 'text-[#0F766E]'
                            : log.status === 'failed'
                            ? 'text-rose-600'
                            : 'text-slate-500'
                        }`}
                      >
                        {log.status === 'sent'
                          ? t('পাঠানো', 'Sent')
                          : log.status === 'failed'
                          ? t('ব্যর্থ', 'Failed')
                          : log.status === 'simulated'
                          ? t('সিমুলেটেড', 'Simulated')
                          : t('বাদ', 'Skipped')}
                      </span>
                      {log.capiStatus === 'failed' && log.status !== 'failed' && (
                        <span className="text-[11px] font-semibold text-rose-600">
                          {t('CAPI ব্যর্থ', 'CAPI Failed')}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Direct CAPI Key Management Modal (opens directly from Setup Row 2 Manage button) */}
      {isKeyModalOpen && canManageMeta && (
        <KeyManagementModal
          integration={metaIntegrationPublicState}
          onClose={() => setIsKeyModalOpen(false)}
          onTokenStateChanged={handleKeyModalStateChange}
        />
      )}
    </div>
  );
};
