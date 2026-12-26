import React, { useState, useEffect, useMemo, useRef } from 'react';
import type {
  SiteSettings,
  Product,
  Order,
  UserRole,
  MetaPixelSettings,
  MetaPixelEventToggles,
  ActivityLog,
  LandingPageRecord,
} from '../../types/index.ts';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Copy,
  Check,
  Save,
  RefreshCw,
  ExternalLink,
  Lock,
  Play,
  Rss,
  FileJson,
  Activity,
  TrendingUp,
  Search,
  Download,
  BookOpen,
  Megaphone,
  History,
  Trash2,
  Link2,
  Sliders,
  Sparkles,
  ChevronRight,
  ShieldCheck,
  Package,
} from 'lucide-react';
import {
  subscribeToEventLogs,
  getRecentEventLogs,
  clearEventLogs,
  sendManualTestEvent,
  resolveSingleMetaPixelId,
  resolveMetaEnvironment,
  type TrackedEventLog,
} from '../../utils/pixelTracker.ts';
import { getRecordedCampaignVisits } from '../../utils/attribution.ts';
import { isTestOrderRecord } from './customers/customersUtils.ts';
import {
  computeStoreSalesSummary,
  deduplicateOrdersById,
  isCancelledOrSpamOrder,
  isNonRevenueOrder,
  getOrderSubtotalAmount,
} from '../../utils/salesAnalytics.ts';
import { getActivityLogsFromDB } from '../../lib/firebase.ts';
import { useLanguage } from '../../context/LanguageContext.tsx';
import { fetchIntegrationsSummary, INTEGRATIONS_UPDATED_EVENT } from '../../lib/integrationsApiClient.ts';
import { AdminTrackingAnalytics } from './AdminTrackingAnalytics.tsx';

interface AdminFacebookAdsProps {
  siteSettings: SiteSettings;
  onUpdateSettings: (newSettings: SiteSettings) => Promise<void> | void;
  products: Product[];
  orders: Order[];
  landingPages?: LandingPageRecord[];
  currentRole?: UserRole;
  onRecordAudit?: (action: string, module: string, targetId?: string, details?: string) => void;
  onNavigateToIntegration?: () => void;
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
  amount?: number;
  currency?: string;
  orderId?: string;
  errorMessage?: string;
  isTest?: boolean;
}

type UiMode = 'simple' | 'advanced';
type TrendRangePreset = 'all' | 'today' | '7d' | '30d' | 'month' | 'custom';

const UI_MODE_STORAGE_KEY = 'kenax_fb_ads_ui_mode';

const DEFAULT_META_EVENTS: MetaPixelEventToggles = {
  pageView: true,
  viewContent: true,
  addToCart: true,
  initiateCheckout: true,
  purchase: true,
  search: true,
  contact: true,
};

const EVENT_DEFINITIONS: Array<{
  key: keyof MetaPixelEventToggles;
  metaName: string;
  bnTrigger: string;
  enTrigger: string;
}> = [
  {
    key: 'pageView',
    metaName: 'PageView',
    bnTrigger: 'কেউ যেকোনো পেজ খুললে',
    enTrigger: 'When anyone opens any page',
  },
  {
    key: 'viewContent',
    metaName: 'ViewContent',
    bnTrigger: 'কেউ পণ্যের পেজ দেখলে',
    enTrigger: 'When anyone views a product page',
  },
  {
    key: 'search',
    metaName: 'Search',
    bnTrigger: 'কেউ দোকানে পণ্য খুঁজলে',
    enTrigger: 'When anyone searches for a product',
  },
  {
    key: 'addToCart',
    metaName: 'AddToCart',
    bnTrigger: 'কেউ কার্টে পণ্য রাখলে',
    enTrigger: 'When anyone adds a product to cart',
  },
  {
    key: 'initiateCheckout',
    metaName: 'InitiateCheckout',
    bnTrigger: 'কেউ অর্ডার ফর্ম খুললে',
    enTrigger: 'When anyone opens the checkout form',
  },
  {
    key: 'purchase',
    metaName: 'Purchase',
    bnTrigger: 'কেউ অর্ডার করলে',
    enTrigger: 'When anyone places an order',
  },
  {
    key: 'contact',
    metaName: 'Contact',
    bnTrigger: 'কেউ হোয়াটসঅ্যাপ বা কলে যোগাযোগ করলে',
    enTrigger: 'When anyone contacts via WhatsApp or call',
  },
];

function toBanglaDigits(input: string | number): string {
  const str = String(input);
  const map: Record<string, string> = {
    '0': '০',
    '1': '১',
    '2': '২',
    '3': '৩',
    '4': '৪',
    '5': '৫',
    '6': '৬',
    '7': '৭',
    '8': '৮',
    '9': '৯',
  };
  return str.replace(/[0-9]/g, (d) => map[d] || d);
}

function formatNumber(val: number, isBn: boolean): string {
  const formatted = Math.round(val).toLocaleString('en-IN');
  return isBn ? toBanglaDigits(formatted) : formatted;
}

function formatBdt(val: number, isBn: boolean): string {
  return `৳${formatNumber(val, isBn)}`;
}

function formatDateTime(iso?: string, isBn: boolean = true): string {
  if (!iso) return isBn ? 'কখনো না' : 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(isBn ? 'bn-BD' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isValidPixelIdFormat(value: string): boolean {
  const trimmed = value.trim();
  return /^\d{15,16}$/.test(trimmed);
}

function normalizeEventName(rawName: string): string {
  return rawName.replace(/^Test:\s*/i, '').trim();
}

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      className={`relative inline-flex min-h-[44px] min-w-[52px] items-center justify-center rounded-full focus:outline-none ${
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
      }`}
    >
      <span
        className={`inline-flex h-7 w-12 items-center rounded-full p-1 transition-colors duration-200 ${
          checked ? 'bg-[#0F766E]' : 'bg-slate-300'
        }`}
      >
        <span
          className={`h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );
};

interface DualAxisTrendChartProps {
  data: Array<{
    dateKey: string;
    label: string;
    grossRevenue: number;
    netRevenue: number;
    ordersCount: number;
  }>;
  isBn: boolean;
}

const DualAxisTrendChart: React.FC<DualAxisTrendChartProps> = ({ data, isBn }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const maxRev = useMemo(() => {
    const m = Math.max(0, ...data.map((d) => d.netRevenue));
    return m > 0 ? m : 1000;
  }, [data]);

  const maxOrders = useMemo(() => {
    const m = Math.max(0, ...data.map((d) => d.ordersCount));
    return m > 0 ? m : 5;
  }, [data]);

  const width = 760;
  const height = 240;
  const padLeft = 64;
  const padRight = 48;
  const padTop = 20;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const getX = (i: number) => {
    if (data.length <= 1) return padLeft + plotW / 2;
    return padLeft + (i / (data.length - 1)) * plotW;
  };

  const getRevY = (val: number) => {
    return padTop + plotH - Math.min(1, Math.max(0, val / maxRev)) * plotH;
  };

  const getOrdY = (count: number) => {
    return padTop + plotH - Math.min(1, Math.max(0, count / maxOrders)) * plotH;
  };

  const linePoints = data.map((d, i) => `${getX(i)},${getRevY(d.netRevenue)}`).join(' ');
  const areaPoints =
    data.length > 0
      ? `${getX(0)},${padTop + plotH} ${linePoints} ${getX(data.length - 1)},${padTop + plotH}`
      : '';

  const revTicks = [0, Math.round(maxRev * 0.5), Math.round(maxRev)];
  const ordTicks = [0, Math.max(1, Math.round(maxOrders * 0.5)), Math.round(maxOrders)];

  return (
    <div className="relative w-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F766E]">
            <span className="h-2.5 w-2.5 rounded-full bg-[#0F766E]" />
            {isBn ? 'নিট বিক্রি (৳ — বাম স্কেল)' : 'Net Sales (৳ — Left axis)'}
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
            <span className="h-2.5 w-2.5 rounded-sm bg-slate-300" />
            {isBn ? 'অর্ডার সংখ্যা (ডান স্কেল ও বার)' : 'Order Count (Right axis & bars)'}
          </span>
        </div>
        {hoverIdx !== null && data[hoverIdx] && (
          <div className="rounded-lg bg-slate-900 text-white px-3 py-1 text-xs font-medium">
            {data[hoverIdx].label}:{' '}
            <strong>{formatBdt(data[hoverIdx].netRevenue, isBn)}</strong> ·{' '}
            <strong>
              {formatNumber(data[hoverIdx].ordersCount, isBn)}
              {isBn ? 'টি অর্ডার' : ' orders'}
            </strong>
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-64 overflow-visible select-none"
        role="img"
        aria-label={isBn ? 'স্টোর বিক্রি ও অর্ডার ট্রেন্ড চার্ট' : 'Store sales and orders trend chart'}
      >
        {/* Horizontal grid lines & Left (৳) / Right (Orders) axis labels */}
        {[0, 0.5, 1].map((ratio, idx) => {
          const y = padTop + plotH - ratio * plotH;
          const revVal = revTicks[idx];
          const ordVal = ordTicks[idx];
          return (
            <g key={ratio}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                className="stroke-[#E2E8F0] dark:stroke-[#24324A]"
                strokeDasharray="3 3"
              />
              {/* Left Y-axis: ৳ Revenue */}
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-[#0F766E] dark:fill-teal-400 text-[10px] font-semibold"
              >
                {formatBdt(revVal, isBn)}
              </text>
              {/* Right Y-axis: Order count */}
              <text
                x={width - padRight + 8}
                y={y + 4}
                textAnchor="start"
                className="fill-slate-500 dark:fill-slate-400 text-[10px] font-semibold"
              >
                {formatNumber(ordVal, isBn)}
                {isBn ? 'টি' : ''}
              </text>
            </g>
          );
        })}

        {/* Order Count Bars + Data Labels */}
        {data.map((d, i) => {
          const cx = getX(i);
          const barW = Math.min(22, Math.max(8, plotW / Math.max(data.length * 2, 4)));
          const barTop = getOrdY(d.ordersCount);
          const barH = Math.max(0, padTop + plotH - barTop);
          return (
            <g key={`bar-${d.dateKey}`}>
              <rect
                x={cx - barW / 2}
                y={barTop}
                width={barW}
                height={barH}
                rx={3}
                className={hoverIdx === i ? 'fill-[#94A3B8] dark:fill-slate-400' : 'fill-[#CBD5E1] dark:fill-slate-600'}
                opacity={0.75}
              />
              {d.ordersCount > 0 && (
                <text
                  x={cx}
                  y={Math.max(padTop + 10, barTop - 4)}
                  textAnchor="middle"
                  className="fill-slate-600 dark:fill-slate-300 text-[9px] font-bold"
                >
                  {formatNumber(d.ordersCount, isBn)}
                </text>
              )}
            </g>
          );
        })}

        {/* Deep Teal Revenue Area & Line */}
        {data.length > 1 && (
          <>
            <polygon points={areaPoints} className="fill-[#0F766E] dark:fill-teal-400" fillOpacity={0.14} />
            <polyline
              fill="none"
              className="stroke-[#0F766E] dark:stroke-teal-400"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={linePoints}
            />
          </>
        )}

        {/* Revenue Points & X-axis Date Labels */}
        {data.map((d, i) => {
          const cx = getX(i);
          const cy = getRevY(d.netRevenue);
          const showXLabel =
            data.length <= 10 || i === 0 || i === data.length - 1 || i % Math.ceil(data.length / 7) === 0;
          return (
            <g
              key={`pt-${d.dateKey}`}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-pointer"
            >
              <circle
                cx={cx}
                cy={cy}
                r={hoverIdx === i ? 5 : 3.5}
                className="fill-[#0F766E] dark:fill-teal-400 stroke-white dark:stroke-[#111827]"
                strokeWidth={1.5}
              />
              {showXLabel && (
                <text
                  x={cx}
                  y={height - 10}
                  textAnchor="middle"
                  className="fill-slate-600 dark:fill-slate-400 text-[10px]"
                >
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const AdminFacebookAds: React.FC<AdminFacebookAdsProps> = ({
  siteSettings,
  onUpdateSettings,
  products,
  orders,
  landingPages = [],
  currentRole,
  onRecordAudit,
  onNavigateToIntegration,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const t = (bn: string, en: string) => (isBn ? bn : en);

  // Self-contained status message banner
  const [feedbackToast, setFeedbackToast] = useState<{
    message: string;
    tone: 'success' | 'error';
  } | null>(null);

  const showNotice = (message: string, tone: 'success' | 'error' = 'success') => {
    setFeedbackToast({ message, tone });
    setTimeout(() => {
      setFeedbackToast((prev) => (prev?.message === message ? null : prev));
    }, 3500);
  };

  // Persistent UI Mode (Simple by default; never stored in business settings)
  const [uiMode, setUiMode] = useState<UiMode>(() => {
    if (typeof window === 'undefined') return 'simple';
    try {
      const saved = localStorage.getItem(UI_MODE_STORAGE_KEY);
      if (saved === 'advanced' || saved === 'simple') return saved;
    } catch {}
    return 'simple';
  });

  const handleModeChange = (nextMode: UiMode) => {
    setUiMode(nextMode);
    try {
      localStorage.setItem(UI_MODE_STORAGE_KEY, nextMode);
    } catch {}
  };

  // Role gate: only Admin / Super Admin can view full Pixel ID, edit, or disconnect Meta settings
  const canManageMeta = !currentRole || currentRole === 'super_admin' || currentRole === 'admin';
  const maskPixelId = (id: string) =>
    id.length > 4 ? `${'•'.repeat(Math.min(12, Math.max(4, id.length - 4)))}${id.slice(-4)}` : '••••';

  // Saved Meta settings from siteSettings (single pixel rule: migrates retired ID & ignores additionalPixelIds)
  const savedMeta: MetaPixelSettings = useMemo(() => {
    const raw = siteSettings.advertiserSettings?.meta;
    const canonicalPixelId = resolveSingleMetaPixelId(raw?.pixelId);
    return {
      enabled: raw?.enabled ?? true,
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

  // Form draft state initialized from saved settings (never reads/stores raw CAPI token in client state)
  const [draftMeta, setDraftMeta] = useState<MetaPixelSettings>(savedMeta);
  const [vaultCapiMeta, setVaultCapiMeta] = useState<{ configured: boolean; last4: string; status: string }>({
    configured: false,
    last4: '',
    status: 'not_connected',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [justSavedSuccess, setJustSavedSuccess] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Sync masked vault status from Integration Hub
  useEffect(() => {
    let active = true;
    if (!canManageMeta) return;
    const loadVaultMeta = async () => {
      try {
        const res = await fetchIntegrationsSummary();
        const metaItem = res.integrations?.find((i) => i.id === 'meta_ads');
        if (active && metaItem) {
          const cm = metaItem.secretMeta?.capiToken;
          setVaultCapiMeta({
            configured: Boolean(cm?.configured),
            last4: cm?.last4 || '',
            status: metaItem.disconnected ? 'disconnected' : metaItem.status,
          });
        }
      } catch {}
    };
    loadVaultMeta();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, loadVaultMeta);
    return () => {
      active = false;
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, loadVaultMeta);
    };
  }, []);

  // Sync draft when external settings update
  useEffect(() => {
    setDraftMeta(savedMeta);
  }, [savedMeta]);

  // Connection state derived strictly from SAVED settings + Server Vault status
  const savedPixelTrimmed = (savedMeta.pixelId || '').trim();
  const savedPixelValid = isValidPixelIdFormat(savedPixelTrimmed);
  const savedHasToken = vaultCapiMeta.configured && vaultCapiMeta.status !== 'disconnected';

  // Draft validation
  const draftPixelTrimmed = (draftMeta.pixelId || '').trim();
  const draftPixelIsEmpty = draftPixelTrimmed.length === 0;
  const draftPixelIsValid = isValidPixelIdFormat(draftPixelTrimmed);

  // Step guide open step (1, 2, or 3 — one step open at a time)
  const [activeStep, setActiveStep] = useState<1 | 2 | 3>(() => {
    if (!savedPixelValid) return 1;
    if (!savedHasToken) return 2;
    return 3;
  });

  useEffect(() => {
    if (!savedPixelValid && !draftPixelIsValid) {
      setActiveStep(1);
    }
  }, [savedPixelValid, draftPixelIsValid]);

  // Dirty check for Smart Save button
  const isDirty = useMemo(() => {
    const savedEvents = savedMeta.events || DEFAULT_META_EVENTS;
    const draftEvents = draftMeta.events || DEFAULT_META_EVENTS;
    return (
      Boolean(draftMeta.enabled) !== Boolean(savedMeta.enabled) ||
      (draftMeta.pixelId || '').trim() !== (savedMeta.pixelId || '').trim() ||
      (draftMeta.testEventCode || '').trim() !== (savedMeta.testEventCode || '').trim() ||
      Boolean(draftMeta.enableAdvancedMatching) !== Boolean(savedMeta.enableAdvancedMatching) ||
      (draftMeta.excludeAdminStaffTraffic !== false) !== (savedMeta.excludeAdminStaffTraffic !== false) ||
      Boolean(draftEvents.pageView) !== Boolean(savedEvents.pageView) ||
      Boolean(draftEvents.viewContent) !== Boolean(savedEvents.viewContent) ||
      Boolean(draftEvents.addToCart) !== Boolean(savedEvents.addToCart) ||
      Boolean(draftEvents.initiateCheckout) !== Boolean(savedEvents.initiateCheckout) ||
      Boolean(draftEvents.purchase) !== Boolean(savedEvents.purchase) ||
      Boolean(draftEvents.search) !== Boolean(savedEvents.search) ||
      Boolean(draftEvents.contact) !== Boolean(savedEvents.contact)
    );
  }, [draftMeta, savedMeta]);

  // Event logs: Browser + Server CAPI merged into ONE unified log
  const [browserLogs, setBrowserLogs] = useState<TrackedEventLog[]>([]);
  const [serverLogs, setServerLogs] = useState<ServerEventLogItem[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [selectedEventFilter, setSelectedEventFilter] = useState<string>('ALL');
  const [isSendingTestEvent, setIsSendingTestEvent] = useState<string | null>(null);

  const connectSectionRef = useRef<HTMLDivElement | null>(null);
  const eventLogSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncLatestLogs = (logs: TrackedEventLog[]) => {
      setBrowserLogs(
        savedPixelValid
          ? logs.filter((l) => l.platform === 'meta' || l.platform === 'all')
          : []
      );
    };
    const unsubscribe = subscribeToEventLogs(syncLatestLogs);
    const refreshFromStorage = () => {
      syncLatestLogs(getRecentEventLogs());
    };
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
      const res = await fetch('/api/meta/logs');
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.toLowerCase().includes('application/json')) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setServerLogs(data);
        } else if (data && Array.isArray(data.logs)) {
          setServerLogs(data.logs);
        }
      }
    } catch {
      // Quietly ignore if server endpoint is unreachable
    } finally {
      setIsLoadingLogs(false);
    }
  };

  useEffect(() => {
    fetchServerLogs();
  }, [savedPixelValid]);

  // Merge browserLogs and serverLogs by eventId (or standalone entry)
  const unifiedLogs: UnifiedMetaEventLog[] = useMemo(() => {
    if (!savedPixelValid) return [];
    const map = new Map<string, UnifiedMetaEventLog>();

    for (const b of browserLogs) {
      const key = b.eventId || `b-${b.id}`;
      const rawVal = b.payload?.value !== undefined ? Number(b.payload.value) : undefined;
      const amount = rawVal !== undefined && Number.isFinite(rawVal) ? rawVal : undefined;
      const hasServerPair = b.capiStatus === 'sent';
      map.set(key, {
        id: b.id,
        eventId: b.eventId,
        eventName: normalizeEventName(b.eventName),
        timestamp: b.timestamp,
        source: hasServerPair ? 'both' : 'browser',
        status: b.status,
        amount,
        currency: b.payload?.currency || 'BDT',
        orderId: b.payload?.order_id,
        errorMessage: b.errorMessage,
        isTest: Boolean(b.channel?.toLowerCase().includes('test') || b.eventName.startsWith('Test:')),
      });
    }

    for (const s of serverLogs) {
      const key = s.eventId || `s-${s.id}`;
      const existing = map.get(key);
      const rawVal =
        s.payloadSummary?.value !== undefined ? Number(s.payloadSummary.value) : undefined;
      const amount = rawVal !== undefined && Number.isFinite(rawVal) ? rawVal : undefined;
      const ts = s.sentAt || s.timestamp || new Date().toISOString();

      if (existing) {
        existing.source = 'both';
        if (existing.amount === undefined && amount !== undefined) {
          existing.amount = amount;
        }
        if (s.status === 'failed' && existing.status !== 'failed') {
          existing.errorMessage = s.errorMessage || existing.errorMessage;
        }
      } else {
        map.set(key, {
          id: s.id,
          eventId: s.eventId,
          eventName: normalizeEventName(s.eventName || s.payloadSummary?.eventName || 'Event'),
          timestamp: ts,
          source: 'server',
          status: s.status,
          amount,
          currency: s.payloadSummary?.currency || 'BDT',
          orderId: s.orderId,
          errorMessage: s.errorMessage,
          isTest: Boolean(s.testEventCode || s.payloadSummary?.testCode || s.orderId?.startsWith('TEST-')),
        });
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }, [browserLogs, serverLogs, savedPixelValid]);

  // Latest event & 7-day count
  const latestEvent = unifiedLogs.length > 0 ? unifiedLogs[0] : null;
  const last7DaysEventsCount = useMemo(() => {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return unifiedLogs.filter((e) => {
      const tMs = new Date(e.timestamp).getTime();
      return !Number.isFinite(tMs) || tMs >= cutoff;
    }).length;
  }, [unifiedLogs]);

  // Per-event statistics (A1 & A2)
  const perEventStats = useMemo(() => {
    const stats: Record<
      string,
      {
        total: number;
        browserCount: number;
        serverCount: number;
        lastTimestamp?: string;
      }
    > = {};

    for (const def of EVENT_DEFINITIONS) {
      stats[def.metaName] = {
        total: 0,
        browserCount: 0,
        serverCount: 0,
        lastTimestamp: undefined,
      };
    }

    for (const log of unifiedLogs) {
      const bucket = stats[log.eventName] || {
        total: 0,
        browserCount: 0,
        serverCount: 0,
        lastTimestamp: undefined,
      };
      bucket.total += 1;
      if (log.source === 'browser') {
        bucket.browserCount += 1;
      } else if (log.source === 'server') {
        bucket.serverCount += 1;
      } else {
        bucket.browserCount += 1;
        bucket.serverCount += 1;
      }
      if (!bucket.lastTimestamp) {
        bucket.lastTimestamp = log.timestamp;
      }
      stats[log.eventName] = bucket;
    }

    return stats;
  }, [unifiedLogs]);

  // Catalog Feed Eligibility & Exclusions (Section 3a & A3)
  const catalogEvaluation = useMemo(() => {
    const activeProducts = (Array.isArray(products) ? products : []).filter(
      (p) => p && !p.isDeleted
    );
    const eligible: Product[] = [];
    const excluded: Array<{ product: Product; reasonsBn: string[]; reasonsEn: string[] }> = [];

    for (const p of activeProducts) {
      const reasonsBn: string[] = [];
      const reasonsEn: string[] = [];

      if (p.isHidden) {
        reasonsBn.push('পণ্যটি লুকানো (Hidden) আছে');
        reasonsEn.push('Product is hidden');
      }
      if (p.isPublished === false || String((p as any).status || '').trim().toLowerCase() === 'draft') {
        reasonsBn.push('পণ্যটি খসড়া (Draft/Unpublished) অবস্থায় আছে');
        reasonsEn.push('Product is draft or unpublished');
      }
      if (!p.name || !String(p.name).trim()) {
        reasonsBn.push('পণ্যের নাম দেওয়া নেই');
        reasonsEn.push('Missing product name');
      }
      if (!(Number(p.price) > 0)) {
        reasonsBn.push('দাম দেওয়া নেই');
        reasonsEn.push('Missing or zero price');
      }
      const rawImgs =
        Array.isArray(p.images) && p.images.length > 0
          ? p.images
          : p.image
            ? [p.image]
            : [];
      const hasValidImage = rawImgs.some((img) => {
        const clean = String(img ?? '').trim();
        if (!clean) return false;
        if (/^data:image\/svg\+xml/i.test(clean)) return false;
        return (
          clean.startsWith('https://') ||
          clean.startsWith('http://') ||
          clean.startsWith('/') ||
          /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(clean)
        );
      });
      if (!hasValidImage) {
        reasonsBn.push('বৈধ ছবি নেই (শুধু প্লেসহোল্ডার/খালি)');
        reasonsEn.push('Missing valid product image (SVG placeholder or empty)');
      }

      if (reasonsBn.length === 0) {
        eligible.push(p);
      } else {
        excluded.push({ product: p, reasonsBn, reasonsEn });
      }
    }

    return { eligible, excluded };
  }, [products]);

  const [feedPreviewSearch, setFeedPreviewSearch] = useState('');
  const filteredEligibleProducts = useMemo(() => {
    const q = feedPreviewSearch.trim().toLowerCase();
    if (!q) return catalogEvaluation.eligible;
    return catalogEvaluation.eligible.filter(
      (p) =>
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q))
    );
  }, [catalogEvaluation.eligible, feedPreviewSearch]);

  const baseUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://kenaxbd.com';
  const xmlFeedUrl = `${baseUrl}/api/meta/catalog.xml`;
  const jsonFeedUrl = `${baseUrl}/api/meta/catalog.json`;

  const handleCopyText = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // Activity Log History for this tab (Addendum 2 — A6)
  const [tabActivityLogs, setTabActivityLogs] = useState<ActivityLog[]>([]);
  useEffect(() => {
    let mounted = true;
    getActivityLogsFromDB(60)
      .then((logs) => {
        if (!mounted) return;
        const matched = logs.filter(
          (l) =>
            l.module === 'facebook-ads' ||
            (l.action && l.action.toLowerCase().includes('meta ads')) ||
            (l.action && l.action.toLowerCase().includes('facebook ads'))
        );
        setTabActivityLogs(matched.slice(0, 8));
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [lastSavedAt]);

  // Smart Save handler
  const handleSave = async () => {
    if (!canManageMeta || !isDirty || isSaving) return;

    if (!draftPixelIsEmpty && !draftPixelIsValid) {
      showNotice(
        t(
          'সঠিক Pixel ID দিন — এটি ১৫ বা ১৬ সংখ্যার হতে হবে।',
          'Please enter a valid 15–16 digit Pixel ID.'
        ),
        'error'
      );
      return;
    }

    setIsSaving(true);
    try {
      const cleanedMeta: MetaPixelSettings = {
        ...savedMeta,
        ...draftMeta,
        pixelId: draftPixelTrimmed,
        testEventCode: (draftMeta.testEventCode || '').trim(),
        status: draftPixelIsValid && savedHasToken ? 'connected' : 'not_configured',
      };
      delete (cleanedMeta as any).capiToken;

      const updatedSettings: SiteSettings = {
        ...siteSettings,
        advertiserSettings: {
          ...(siteSettings.advertiserSettings || {}),
          meta: cleanedMeta,
        },
      };

      // Describe which fields changed without EVER including any token value
      const changedFields: string[] = [];
      if (cleanedMeta.pixelId !== savedMeta.pixelId) {
        changedFields.push(
          cleanedMeta.pixelId
            ? `Pixel ID (${cleanedMeta.pixelId})`
            : 'Pixel ID মুছে ফেলা হয়েছে'
        );
      }
      if ((cleanedMeta.testEventCode || '') !== (savedMeta.testEventCode || '')) {
        changedFields.push('Test Event Code পরিবর্তন হয়েছে');
      }
      if (Boolean(cleanedMeta.enabled) !== Boolean(savedMeta.enabled)) {
        changedFields.push(
          cleanedMeta.enabled ? 'মাস্টার ট্র্যাকিং চালু' : 'মাস্টার ট্র্যাকিং বন্ধ'
        );
      }
      if (
        Boolean(cleanedMeta.enableAdvancedMatching) !==
        Boolean(savedMeta.enableAdvancedMatching)
      ) {
        changedFields.push('Advanced Matching পরিবর্তন হয়েছে');
      }
      if (
        (cleanedMeta.excludeAdminStaffTraffic !== false) !==
        (savedMeta.excludeAdminStaffTraffic !== false)
      ) {
        changedFields.push(
          cleanedMeta.excludeAdminStaffTraffic !== false
            ? 'অ্যাডমিন ও স্টাফ ব্রাউজিং বাদ দেওয়া চালু'
            : 'অ্যাডমিন ও স্টাফ ব্রাউজিং বাদ দেওয়া বন্ধ'
        );
      }
      const sEv = savedMeta.events || DEFAULT_META_EVENTS;
      const cEv = cleanedMeta.events || DEFAULT_META_EVENTS;
      const evChanged = (Object.keys(DEFAULT_META_EVENTS) as Array<keyof MetaPixelEventToggles>).some(
        (k) => Boolean(sEv[k]) !== Boolean(cEv[k])
      );
      if (evChanged) {
        changedFields.push('ইভেন্ট টগল পরিবর্তন হয়েছে');
      }

      await onUpdateSettings(updatedSettings);

      const nowIso = new Date().toISOString();
      setLastSavedAt(nowIso);
      setJustSavedSuccess(true);
      setTimeout(() => setJustSavedSuccess(false), 3500);

      if (onRecordAudit) {
        onRecordAudit(
          'Meta Ads Settings Updated',
          'facebook-ads',
          cleanedMeta.pixelId || 'not_configured',
          changedFields.length > 0 ? changedFields.join(', ') : 'ফেসবুক অ্যাডস সেটিংস সেভ করা হয়েছে'
        );
      }

      if (isValidPixelIdFormat(cleanedMeta.pixelId)) {
        if (!savedHasToken) {
          setActiveStep(2);
        } else {
          setActiveStep(3);
        }
      }

      showNotice(
        t('ফেসবুক অ্যাডস সেটিংস সেভ হয়েছে', 'Facebook Ads settings saved'),
        'success'
      );
    } catch {
      showNotice(
        t('সেটিংস সেভ করতে সমস্যা হয়েছে', 'Failed to save settings'),
        'error'
      );
    } finally {
      setIsSaving(false);
    }
  };

  // Safe Owner Disconnect (Section 1e — double confirmation)
  const [disconnectStep, setDisconnectStep] = useState<0 | 1 | 2>(0);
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
      const updatedSettings: SiteSettings = {
        ...siteSettings,
        advertiserSettings: {
          ...(siteSettings.advertiserSettings || {}),
          meta: clearedMeta,
        },
      };
      await onUpdateSettings(updatedSettings);
      setDraftMeta(clearedMeta);
      setDisconnectStep(0);
      setActiveStep(1);
      const nowIso = new Date().toISOString();
      setLastSavedAt(nowIso);
      if (onRecordAudit) {
        onRecordAudit(
          'Meta Ads Disconnected',
          'facebook-ads',
          'disconnected',
          'Pixel ID ও টোকেন সংযোগ বিচ্ছিন্ন করা হয়েছে'
        );
      }
      showNotice(
        t(
          'পিক্সেল ও CAPI সংযোগ বিচ্ছিন্ন করা হয়েছে',
          'Pixel and CAPI disconnected'
        ),
        'success'
      );
    } catch {
      showNotice(
        t('সংযোগ বিচ্ছিন্ন করতে সমস্যা হয়েছে', 'Failed to disconnect'),
        'error'
      );
    } finally {
      setIsSaving(false);
    }
  };

  // Manual Test Event Firing (Step 3 — only fired when owner clicks button)
  const handleFireTestEvent = async (
    eventName: 'PageView' | 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'Purchase'
  ) => {
    if (!savedPixelValid) {
      showNotice(
        t(
          'টেস্ট ইভেন্ট পাঠাতে আগে ১ নম্বর ধাপে Pixel ID বসিয়ে সেভ করুন।',
          'Save a valid Pixel ID in Step 1 before sending a test event.'
        ),
        'error'
      );
      return;
    }

    setIsSendingTestEvent(eventName);
    try {
      const firstProduct = products[0];
      const payload: Record<string, any> = {
        content_name: firstProduct?.name || 'KenaX Test Product',
        content_ids: [firstProduct?.id || 'TEST-SKU-01'],
        content_type: 'product',
        value: Number(firstProduct?.price) || 1250,
        currency: 'BDT',
      };

      const res = await sendManualTestEvent(eventName, payload, siteSettings);
      await fetchServerLogs();

      if (res.success) {
        showNotice(
          t(
            `${eventName} টেস্ট ইভেন্ট সফলভাবে পাঠানো হয়েছে`,
            `${eventName} test event sent successfully`
          ),
          'success'
        );
      } else {
        showNotice(
          t(
            `${eventName} টেস্ট ব্যর্থ: ${res.message || 'CAPI সার্ভার এন্ডপয়েন্ট পাওয়া যায়নি'}`,
            `${eventName} test failed: ${res.message || 'CAPI server endpoint unavailable'}`
          ),
          'error'
        );
      }
    } catch {
      showNotice(
        t('টেস্ট ইভেন্ট পাঠাতে সমস্যা হয়েছে', 'Failed to send test event'),
        'error'
      );
    } finally {
      setIsSendingTestEvent(null);
    }
  };

  // Trend & Campaign Filtering (Section 3c & Section 7)
  const [excludeTestOrders, setExcludeTestOrders] = useState<boolean>(true);
  const [trendRange, setTrendRange] = useState<TrendRangePreset>('30d');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');

  const deduplicatedAllOrders = useMemo(() => deduplicateOrdersById(orders || []), [orders]);

  const detectedTestOrdersCount = useMemo(() => {
    return deduplicatedAllOrders.filter((o) => isTestOrderRecord(o)).length;
  }, [deduplicatedAllOrders]);

  const ordersAfterTestFilter = useMemo(() => {
    if (!excludeTestOrders) return deduplicatedAllOrders;
    return deduplicatedAllOrders.filter((o) => !isTestOrderRecord(o));
  }, [deduplicatedAllOrders, excludeTestOrders]);

  // Date range boundary calculation
  const dateRangeBounds = useMemo(() => {
    const now = new Date();
    const endOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      23,
      59,
      59,
      999
    );

    if (trendRange === 'today') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      return {
        startMs: start.getTime(),
        endMs: endOfToday.getTime(),
        labelBn: 'আজ',
        labelEn: 'Today',
      };
    }
    if (trendRange === '7d') {
      const start = new Date(endOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);
      start.setHours(0, 0, 0, 0);
      return {
        startMs: start.getTime(),
        endMs: endOfToday.getTime(),
        labelBn: 'গত ৭ দিন',
        labelEn: 'Last 7 Days',
      };
    }
    if (trendRange === '30d') {
      const start = new Date(endOfToday.getTime() - 29 * 24 * 60 * 60 * 1000);
      start.setHours(0, 0, 0, 0);
      return {
        startMs: start.getTime(),
        endMs: endOfToday.getTime(),
        labelBn: 'গত ৩০ দিন',
        labelEn: 'Last 30 Days',
      };
    }
    if (trendRange === 'month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      return {
        startMs: start.getTime(),
        endMs: endOfToday.getTime(),
        labelBn: 'এই মাস',
        labelEn: 'This Month',
      };
    }
    if (trendRange === 'custom' && (customStartDate || customEndDate)) {
      const startMs = customStartDate
        ? new Date(`${customStartDate}T00:00:00`).getTime()
        : 0;
      const endMs = customEndDate
        ? new Date(`${customEndDate}T23:59:59.999`).getTime()
        : endOfToday.getTime();
      return {
        startMs: Number.isFinite(startMs) ? startMs : 0,
        endMs: Number.isFinite(endMs) ? endMs : endOfToday.getTime(),
        labelBn: `${customStartDate || '...'} থেকে ${customEndDate || '...'}`,
        labelEn: `${customStartDate || '...'} to ${customEndDate || '...'}`,
      };
    }
    return {
      startMs: 0,
      endMs: Number.MAX_SAFE_INTEGER,
      labelBn: 'সব সময়',
      labelEn: 'All Time',
    };
  }, [trendRange, customStartDate, customEndDate]);

  const dateFilteredOrders = useMemo(() => {
    return ordersAfterTestFilter.filter((o) => {
      if (!o.createdAt) return trendRange === 'all';
      const ms = new Date(o.createdAt).getTime();
      if (!Number.isFinite(ms)) return trendRange === 'all';
      return ms >= dateRangeBounds.startMs && ms <= dateRangeBounds.endMs;
    });
  }, [ordersAfterTestFilter, dateRangeBounds, trendRange]);

  // Compute Gross & Net revenue the exact same way Report & Analytics does
  const salesSummary = useMemo(() => {
    return computeStoreSalesSummary(dateFilteredOrders);
  }, [dateFilteredOrders]);

  // Daily series for the Store Trend Chart (Section 3c)
  const trendChartData = useMemo(() => {
    const byDate = new Map<
      string,
      { dateKey: string; label: string; grossRevenue: number; netRevenue: number; ordersCount: number }
    >();

    if (trendRange === '7d' || trendRange === '30d') {
      const daysCount = trendRange === '7d' ? 7 : 14;
      const now = new Date();
      for (let i = daysCount - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
          d.getDate()
        ).padStart(2, '0')}`;
        const label = d.toLocaleDateString(isBn ? 'bn-BD' : 'en-US', {
          month: 'short',
          day: 'numeric',
        });
        byDate.set(key, {
          dateKey: key,
          label,
          grossRevenue: 0,
          netRevenue: 0,
          ordersCount: 0,
        });
      }
    }

    for (const order of dateFilteredOrders) {
      if (isCancelledOrSpamOrder(order)) continue;
      const d = order.createdAt ? new Date(order.createdAt) : null;
      if (!d || Number.isNaN(d.getTime())) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      const label = d.toLocaleDateString(isBn ? 'bn-BD' : 'en-US', {
        month: 'short',
        day: 'numeric',
      });
      const existing = byDate.get(key) || {
        dateKey: key,
        label,
        grossRevenue: 0,
        netRevenue: 0,
        ordersCount: 0,
      };
      const subtotal = getOrderSubtotalAmount(order);
      const delivery = Number(order.deliveryCharge || 0);
      const gross = Number(order.totalAmount ?? subtotal + delivery);

      existing.ordersCount += 1;
      existing.grossRevenue += gross;
      if (!isNonRevenueOrder(order)) {
        existing.netRevenue += subtotal;
      }
      byDate.set(key, existing);
    }

    return Array.from(byDate.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  }, [dateFilteredOrders, trendRange, isBn]);

  // Campaign Tracking Table Data (Section 7 & U4)
  const campaignRows = useMemo(() => {
    const visits = getRecordedCampaignVisits();
    const map = new Map<
      string,
      {
        campaignKey: string;
        displayName: string;
        isUnknown: boolean;
        visits: number;
        orders: number;
        revenue: number;
      }
    >();

    const UNKNOWN_KEY = '__unknown__';
    const ensureRow = (rawCampaign?: string) => {
      const cleaned = (rawCampaign || '').trim();
      const isUnknown =
        !cleaned ||
        cleaned.toLowerCase() === 'none' ||
        cleaned.toLowerCase() === 'direct' ||
        cleaned.toLowerCase() === '(not set)' ||
        cleaned === UNKNOWN_KEY;
      const key = isUnknown ? UNKNOWN_KEY : cleaned;
      let row = map.get(key);
      if (!row) {
        row = {
          campaignKey: key,
          displayName: isUnknown
            ? t('অজানা (চিহ্ন ছাড়া)', 'Unknown (no UTM mark)')
            : cleaned,
          isUnknown,
          visits: 0,
          orders: 0,
          revenue: 0,
        };
        map.set(key, row);
      }
      return row;
    };

    ensureRow(UNKNOWN_KEY);

    for (const v of visits) {
      const row = ensureRow(v.campaign);
      row.visits += 1;
    }

    for (const order of ordersAfterTestFilter) {
      if (isCancelledOrSpamOrder(order)) continue;
      const campFromOrder =
        order.attribution?.lastTouch?.utm_campaign ||
        order.attribution?.firstTouch?.utm_campaign ||
        undefined;
      const row = ensureRow(campFromOrder);
      row.orders += 1;
      if (!isNonRevenueOrder(order)) {
        row.revenue += getOrderSubtotalAmount(order);
      }
    }

    const allRows = Array.from(map.values());
    const namedRows = allRows
      .filter((r) => !r.isUnknown)
      .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders || b.visits - a.visits);
    const unknownRow = allRows.find((r) => r.isUnknown)!;

    return [...namedRows, unknownRow];
  }, [ordersAfterTestFilter, isBn]);

  // CSV Export for Event Log (Addendum 2 — A5)
  const handleExportLogsCsv = () => {
    if (unifiedLogs.length === 0) return;
    const headers = ['Date/Time', 'Event Type', 'Source', 'Status', 'Amount (BDT)'];
    const escapeCsv = (val: string | number | undefined) => {
      if (val === undefined || val === null) return '';
      const s = String(val).replace(/"/g, '""');
      return `"${s}"`;
    };
    const rows = unifiedLogs.map((l) => [
      escapeCsv(l.timestamp),
      escapeCsv(l.eventName),
      escapeCsv(
        l.source === 'both'
          ? 'Browser + Server CAPI'
          : l.source === 'server'
          ? 'Server CAPI'
          : 'Browser Pixel'
      ),
      escapeCsv(l.status),
      escapeCsv(l.amount !== undefined ? l.amount : ''),
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kenax-meta-events-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Filtered event logs for Section 3b
  const filteredEventLogs = useMemo(() => {
    if (selectedEventFilter === 'ALL') return unifiedLogs;
    return unifiedLogs.filter((l) => l.eventName === selectedEventFilter);
  }, [unifiedLogs, selectedEventFilter]);

  // S-A. One-line Health Sentence (Simple mode top banner)
  const simpleHealthBanner = useMemo(() => {
    if (!savedPixelValid) {
      return {
        tone: 'red' as const,
        text: t(
          'এখনো পিক্সেল সংযুক্ত করা হয়নি — নিচের ১ নম্বর ধাপে আপনার Pixel ID বসিয়ে সেভ করুন।',
          'Pixel is not connected yet — enter your Pixel ID in Step 1 below and save.'
        ),
      };
    }
    if (!savedMeta.enabled) {
      return {
        tone: 'amber' as const,
        text: t(
          'ট্র্যাকিং বন্ধ আছে — মেটার কাছে ইভেন্ট পাঠাতে নিচের ট্র্যাকিং সুইচটি চালু করুন।',
          'Tracking is turned off — turn on the master tracking switch below to send events.'
        ),
      };
    }
    if (!savedHasToken) {
      return {
        tone: 'amber' as const,
        text: t(
          'একটা ধাপ বাকি আছে: CAPI টোকেন (সার্ভার থেকে অর্ডার ভেরিফাই করতে ২ নম্বর ধাপে টোকেন দিন)।',
          'One step remaining: add your CAPI token in Step 2 for server order verification.'
        ),
      };
    }
    if (unifiedLogs.length === 0) {
      return {
        tone: 'amber' as const,
        text: t(
          'পিক্সেল ও CAPI টোকেন বসানো হয়েছে — এবার ৩ নম্বর ধাপে একটি টেস্ট ইভেন্ট পাঠিয়ে যাচাই করুন।',
          'Pixel and CAPI token are saved — now send a test event in Step 3 to verify.'
        ),
      };
    }
    return {
      tone: 'green' as const,
      text: t(
        'সব ঠিকঠাক চলছে — ব্রাউজার পিক্সেল ও সার্ভার CAPI সক্রিয় আছে।',
        'Everything is working properly — Browser Pixel and Server CAPI are active.'
      ),
    };
  }, [savedPixelValid, savedMeta.enabled, savedHasToken, unifiedLogs.length, isBn]);

  // S-C. Storefront Pixel Check
  const isPixelInstalledOnStorefront = Boolean(savedMeta.enabled && savedPixelValid);

  // Browser Pixel & Server CAPI status chips when connected (Section 1a)
  const browserPixelChipActive = Boolean(savedMeta.enabled && savedPixelValid);
  const serverCapiChipActive = Boolean(savedMeta.enabled && savedPixelValid && savedHasToken);

  return (
    <div className="min-h-screen bg-[#FFF9EC] text-slate-900 pb-24 sm:pb-12">
      <div className="mx-auto max-w-5xl px-3 sm:px-6 pt-4 sm:pt-6 space-y-6">
        {/* TOP BAR: Page Heading (H1) + Simple/Advanced Switch + Smart Save Button */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between bg-white border border-slate-200/80 rounded-2xl p-4 sm:px-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F766E]/10 text-[#0F766E]">
              <Megaphone className="h-5 w-5" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              {t('ফেসবুক অ্যাডস', 'Facebook Ads')}
            </h1>
          </div>

          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3">
            {/* Segmented Mode Control: সিম্পল / অ্যাডভান্সড */}
            <div
              role="tablist"
              aria-label={t('ভিউ মোড', 'View Mode')}
              className="inline-flex items-center rounded-full bg-slate-100 p-1 border border-slate-200"
            >
              <button
                type="button"
                role="tab"
                aria-selected={uiMode === 'simple'}
                onClick={() => handleModeChange('simple')}
                className={`min-h-[38px] px-4 py-1.5 rounded-full text-sm font-semibold transition-all cursor-pointer ${
                  uiMode === 'simple'
                    ? 'bg-[#0F766E] text-white shadow-sm'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                {t('সিম্পল', 'Simple')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={uiMode === 'advanced'}
                onClick={() => handleModeChange('advanced')}
                className={`min-h-[38px] px-4 py-1.5 rounded-full text-sm font-semibold transition-all cursor-pointer ${
                  uiMode === 'advanced'
                    ? 'bg-[#0F766E] text-white shadow-sm'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                {t('অ্যাডভান্সড', 'Advanced')}
              </button>
            </div>

            {/* Desktop Smart Save Button */}
            <button
              type="button"
              onClick={handleSave}
              disabled={!isDirty || isSaving}
              className={`hidden sm:inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold transition-all ${
                isDirty && !isSaving
                  ? 'bg-[#0F766E] text-white shadow-sm hover:bg-[#0d655e] cursor-pointer'
                  : justSavedSuccess
                  ? 'bg-emerald-700 text-white cursor-default'
                  : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
              }`}
            >
              {isSaving ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : justSavedSuccess ? (
                <Check className="h-4 w-4" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>
                {isSaving
                  ? t('সেভ হচ্ছে...', 'Saving...')
                  : justSavedSuccess
                  ? t('সেভ হয়েছে', 'Saved')
                  : isDirty
                  ? t('সেভ করুন', 'Save')
                  : t('পরিবর্তন হয়নি', 'No changes')}
              </span>
            </button>
          </div>
        </div>

        {/* Inline Feedback Notice */}
        {feedbackToast && (
          <div
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-semibold ${
              feedbackToast.tone === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {feedbackToast.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0 text-rose-700" />
            )}
            <span>{feedbackToast.message}</span>
          </div>
        )}

        {/* S-A. ONE-LINE HEALTH SENTENCE (Simple Mode Only) */}
        {uiMode === 'simple' && (
          <div
            className={`flex items-center gap-3 rounded-2xl border px-4 py-3.5 text-sm font-medium ${
              simpleHealthBanner.tone === 'green'
                ? 'bg-emerald-50/90 border-emerald-200 text-emerald-900'
                : simpleHealthBanner.tone === 'amber'
                ? 'bg-amber-50/90 border-[#F2A007]/40 text-amber-950'
                : 'bg-rose-50/90 border-rose-200 text-rose-900'
            }`}
          >
            {simpleHealthBanner.tone === 'green' ? (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
            ) : simpleHealthBanner.tone === 'amber' ? (
              <AlertTriangle className="h-5 w-5 shrink-0 text-[#F2A007]" />
            ) : (
              <XCircle className="h-5 w-5 shrink-0 text-rose-700" />
            )}
            <span>{simpleHealthBanner.text}</span>
          </div>
        )}

        {/* ===================================================================
            ANALYTICS & TRACKING DASHBOARD (TOP — CLEAN, PRIVACY-SAFE, REAL)
           =================================================================== */}
        <AdminTrackingAnalytics
          siteSettings={siteSettings}
          products={products}
          landingPages={landingPages}
          isBn={isBn}
        />

        {/* Clear Visual Divider Before Existing Pixel & Ads Settings */}
        <div className="pt-2 border-t border-amber-200/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[#0F766E]" />
            <h2 className="text-sm font-bold text-slate-700 tracking-wide">
              {t('পিক্সেল ও অ্যাডস সেটিংস', 'Pixel & Ads Settings')}
            </h2>
          </div>
        </div>

        {/* ===================================================================
            SECTION 1: সংযোগ (CONNECTING MADE EASY — ONE CARD)
           =================================================================== */}
        <section
          ref={connectSectionRef}
          className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-5"
        >
          {/* Section Header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E]/10 text-[#0F766E]">
                <Link2 className="h-4 w-4" />
              </span>
              <h2 className="text-lg font-bold text-slate-900">
                {t('সংযোগ', 'Connection')}
              </h2>
            </div>

            {uiMode === 'advanced' && (
              <div className="text-xs font-medium text-slate-500">
                {lastSavedAt
                  ? `${t('শেষ সেভ:', 'Last saved:')} ${formatDateTime(lastSavedAt, isBn)}`
                  : t('শেষ সেভ: এই সেশনে পরিবর্তন করা হয়নি', 'Last saved: No changes in this session')}
              </div>
            )}
          </div>

          {/* 1(a) ONE HONEST SUMMARY LINE */}
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 sm:p-4 space-y-2.5">
            <p className="text-sm font-medium text-slate-800 leading-relaxed">
              <span>
                {t('পিক্সেল:', 'Pixel:')}{' '}
                <strong className={savedPixelValid ? 'text-emerald-800' : 'text-rose-700'}>
                  {savedPixelValid ? savedPixelTrimmed : t('সেট করা নেই', 'Not set')}
                </strong>
              </span>
              <span className="mx-2 text-slate-400">·</span>
              <span>
                {t('CAPI টোকেন:', 'CAPI Token:')}{' '}
                <strong className={savedHasToken ? 'text-emerald-800' : 'text-amber-800'}>
                  {savedHasToken
                    ? t('টোকেন সেট আছে', 'Token set')
                    : t('সেট করা নেই', 'Not set')}
                </strong>
              </span>
              <span className="mx-2 text-slate-400">·</span>
              <span>
                {t('ফিড:', 'Feed:')}{' '}
                <strong className="text-slate-900">
                  {formatNumber(catalogEvaluation.eligible.length, isBn)}
                  {t('টি পণ্য', ' products')}
                </strong>
              </span>
              <span className="mx-2 text-slate-400">·</span>
              <span>
                {t('সর্বশেষ ইভেন্ট:', 'Last event:')}{' '}
                <strong className="text-slate-900">
                  {latestEvent
                    ? `${latestEvent.eventName} (${formatDateTime(latestEvent.timestamp, isBn)})`
                    : t('কখনো না', 'Never')}
                </strong>
              </span>
            </p>

            {/* Connected status chips + Simple mode glanceable facts (S-B & S-C) */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {savedPixelValid && (
                <>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold border ${
                      browserPixelChipActive
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        browserPixelChipActive ? 'bg-emerald-600' : 'bg-rose-600'
                      }`}
                    />
                    {browserPixelChipActive
                      ? t('ব্রাউজার পিক্সেল: চালু', 'Browser Pixel: On')
                      : t('ব্রাউজার পিক্সেল: বন্ধ', 'Browser Pixel: Off')}
                  </span>

                  <span
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold border ${
                      serverCapiChipActive
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        serverCapiChipActive ? 'bg-emerald-600' : 'bg-[#F2A007]'
                      }`}
                    />
                    {serverCapiChipActive
                      ? t('সার্ভার CAPI: চালু', 'Server CAPI: On')
                      : t('সার্ভার CAPI: বন্ধ', 'Server CAPI: Off')}
                  </span>
                </>
              )}

              {/* S-C. Storefront Pixel Check in Simple */}
              {uiMode === 'simple' && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold border ${
                    isPixelInstalledOnStorefront
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-slate-100 border-slate-200 text-slate-700'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {isPixelInstalledOnStorefront
                    ? t('স্টোরে পিক্সেল বসানো আছে', 'Pixel installed on store')
                    : t('স্টোরে পিক্সেল বসানো নেই', 'Pixel not installed on store')}
                </span>
              )}

              {/* S-B. Proof-of-Life Count in Simple */}
              {uiMode === 'simple' && (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700">
                  <Activity className="h-3.5 w-3.5 text-[#0F766E]" />
                  {last7DaysEventsCount > 0
                    ? t(
                        `গত ৭ দিনে ইভেন্ট গেছে: ${formatNumber(last7DaysEventsCount, true)}টি`,
                        `Events in last 7 days: ${last7DaysEventsCount}`
                      )
                    : t('এখনো কোনো ইভেন্ট যায়নি', 'No events sent yet')}
                </span>
              )}

              {/* Subtle TEST mode indicator */}
              {resolveMetaEnvironment().isTest && (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1 text-xs font-medium text-amber-900">
                  <Play className="h-3 w-3 text-amber-700" />
                  {savedMeta.testEventCode?.trim()
                    ? t(
                        `TEST মোড: গেস্ট ও অ্যাডমিন উভয়ের ইভেন্ট লগ হয় (কোড: ${savedMeta.testEventCode.trim()})`,
                        `TEST mode: Guest & admin events fire (${savedMeta.testEventCode.trim()})`
                      )
                    : t(
                        'TEST মোড: গেস্ট ও অ্যাডমিন উভয়ের ইভেন্ট লগ হয়',
                        'TEST mode: Guest & admin events fire'
                      )}
                </span>
              )}

              {typeof window !== 'undefined' && window.__kenaxMetaPixelScriptStatus === 'blocked' && (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-800">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                  {t(
                    'fbevents.js ব্লক হয়েছে (অ্যাড-ব্লকার বা নেটওয়ার্ক)',
                    'fbevents.js blocked (ad-blocker or network)'
                  )}
                </span>
              )}
            </div>
          </div>

          {/* 1(b) THREE-STEP GUIDE — ONE STEP OPEN AT A TIME */}
          <div className="space-y-3">
            {/* STEP 1: ১. Pixel ID বসান */}
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              {!canManageMeta || (activeStep !== 1 && savedPixelValid) ? (
                <div className="flex items-center justify-between gap-3 bg-emerald-50/50 px-4 py-3">
                  <div className="flex items-center gap-2.5 text-sm font-semibold text-emerald-900 flex-wrap">
                    {canManageMeta ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                    ) : (
                      <Lock className="h-4 w-4 shrink-0 text-slate-600" />
                    )}
                    <span>
                      {t('১. Pixel ID বসান', '1. Enter Pixel ID')} —{' '}
                      <span className="font-mono" data-testid="meta-pixel-masked">
                        {savedPixelValid ? maskPixelId(savedPixelTrimmed) : t('সংরক্ষিত নয়', 'Not set')}
                      </span>
                    </span>
                    {savedPixelValid && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10.5px] font-bold">
                        {t('সেট আছে', 'Set')}
                      </span>
                    )}
                  </div>
                  {canManageMeta ? (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftMeta(savedMeta);
                        setActiveStep(1);
                      }}
                      className="min-h-[38px] px-3 py-1 rounded-lg text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E]/10 cursor-pointer"
                    >
                      {t('পরিবর্তন', 'Edit')}
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-slate-500">
                      {t('শুধু অ্যাডমিন', 'Admin only')}
                    </span>
                  )}
                </div>
              ) : (
                <div className="p-4 space-y-3 bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#0F766E] text-xs font-bold text-white">
                        {t('১', '1')}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900">
                        {t('Pixel ID বসান', 'Enter Pixel ID')}
                      </h3>
                    </div>
                    <a
                      href="https://business.facebook.com/events_manager2"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#0F766E]/30 bg-[#0F766E]/5 px-3.5 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E]/10"
                    >
                      <span>{t('Meta Events Manager খুলুন', 'Open Meta Events Manager')}</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  <div className="space-y-1.5">
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={draftMeta.pixelId || ''}
                        onChange={(e) =>
                          setDraftMeta((prev) => ({ ...prev, pixelId: e.target.value }))
                        }
                        placeholder={t('১৫ বা ১৬ সংখ্যার Pixel ID লিখুন', 'Enter 15 or 16 digit Pixel ID')}
                        className={`w-full min-h-[44px] rounded-xl border px-3.5 py-2.5 pr-10 text-sm font-mono text-slate-900 focus:outline-none ${
                          draftPixelIsEmpty
                            ? 'border-slate-300 focus:border-[#0F766E]'
                            : draftPixelIsValid
                            ? 'border-emerald-600 bg-emerald-50/20 focus:border-emerald-700'
                            : 'border-rose-500 bg-rose-50/20 focus:border-rose-600'
                        }`}
                      />
                      {!draftPixelIsEmpty && (
                        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center">
                          {draftPixelIsValid ? (
                            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                          ) : (
                            <XCircle className="h-5 w-5 text-rose-600" />
                          )}
                        </span>
                      )}
                    </div>

                    {!draftPixelIsEmpty && !draftPixelIsValid && (
                      <p className="text-xs font-medium text-rose-700">
                        {t(
                          'Pixel ID অবশ্যই ১৫ বা ১৬ সংখ্যার ইংরেজি নম্বর হতে হবে (কোনো অক্ষর বা স্পেস ছাড়া)।',
                          'Pixel ID must be a 15 or 16 digit number without letters or spaces.'
                        )}
                      </p>
                    )}

                    <p className="text-xs text-slate-600">
                      {t(
                        'Meta Events Manager → Data Sources → আপনার পিক্সেলের নামের নিচে ১৫–১৬ সংখ্যার আইডিটি পাবেন।',
                        'Find the 15–16 digit ID under your Pixel name in Meta Events Manager → Data Sources.'
                      )}
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    {savedPixelValid && (
                      <button
                        type="button"
                        onClick={() => {
                          setDraftMeta(savedMeta);
                          setActiveStep(savedHasToken ? 3 : 2);
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        {t('বাতিল', 'Cancel')}
                      </button>
                    )}
                    {draftPixelIsValid && (
                      <button
                        type="button"
                        onClick={() => setActiveStep(2)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#0F766E]/10 px-4 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E]/20 cursor-pointer"
                      >
                        <span>{t('পরবর্তী ধাপ: CAPI টোকেন', 'Next step: CAPI Token')}</span>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* STEP 2: ২. CAPI টোকেন দিন */}
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              {!canManageMeta ? (
                <div className="flex items-center justify-between gap-3 bg-slate-50 px-4 py-3 text-slate-600">
                  <div className="flex items-center gap-2.5 text-sm font-medium flex-wrap">
                    <Lock className="h-4 w-4 shrink-0 text-slate-400" />
                    <span>{t('২. CAPI টোকেন দিন', '2. Add CAPI Token')}</span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-[10.5px] font-bold">
                      {t('আবশ্যক', 'Required')}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500">
                    {t('শুধু অ্যাডমিন', 'Admin only')}
                  </span>
                </div>
              ) : !savedPixelValid && !draftPixelIsValid ? (
                <div className="flex items-center justify-between gap-3 bg-slate-50 px-4 py-3 text-slate-500">
                  <div className="flex items-center gap-2.5 text-sm font-medium flex-wrap">
                    <Lock className="h-4 w-4 shrink-0 text-slate-400" />
                    <span>{t('২. CAPI টোকেন দিন', '2. Add CAPI Token')}</span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-[10.5px] font-bold">
                      {t('আবশ্যক', 'Required')}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500">
                    {t('আগে ১ নম্বর ধাপ সম্পন্ন করুন', 'Complete Step 1 first')}
                  </span>
                </div>
              ) : activeStep !== 2 && savedHasToken ? (
                <div className="flex items-center justify-between gap-3 bg-emerald-50/50 px-4 py-3">
                  <div className="flex items-center gap-2.5 text-sm font-semibold text-emerald-900 flex-wrap">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                    <span>
                      {t('২. CAPI টোকেন দিন — টোকেন সেট আছে', '2. Add CAPI Token — Token set')}
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10.5px] font-bold">
                      {t('সেট আছে', 'Set')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftMeta(savedMeta);
                      setActiveStep(2);
                    }}
                    className="min-h-[38px] px-3 py-1 rounded-lg text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E]/10 cursor-pointer"
                  >
                    {t('পরিবর্তন', 'Edit')}
                  </button>
                </div>
              ) : activeStep !== 2 ? (
                <div className="flex items-center justify-between gap-3 bg-white px-4 py-3">
                  <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-800 flex-wrap">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-700">
                      {t('২', '2')}
                    </span>
                    <span>{t('CAPI টোকেন দিন', 'Add CAPI Token')}</span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-[10.5px] font-bold">
                      {t('আবশ্যক', 'Required')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveStep(2)}
                    className="min-h-[38px] px-3 py-1 rounded-lg text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E]/10 cursor-pointer"
                  >
                    {t('খুলুন', 'Open')}
                  </button>
                </div>
              ) : (
                <div className="p-4 space-y-4 bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#0F766E] text-xs font-bold text-white">
                        {t('২', '2')}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900">
                        {t('CAPI টোকেন দিন', 'Add CAPI Token')}
                      </h3>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-[10.5px] font-bold">
                        {t('আবশ্যক', 'Required')}
                      </span>
                    </div>
                  </div>

                  {/* Server Vault Masked Status (Raw secret never enters browser UI) */}
                  <div className="rounded-xl border border-slate-200 bg-[#FFF9EC] p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                        <ShieldCheck className="h-4 w-4 text-[#0F766E] shrink-0" />
                        <span>
                          {vaultCapiMeta.configured
                            ? t(
                                `সার্ভার ভল্টে সুরক্ষিত (${vaultCapiMeta.last4 ? `••••${vaultCapiMeta.last4}` : 'সংরক্ষিত'})`,
                                `Protected in Server Vault (${vaultCapiMeta.last4 ? `••••${vaultCapiMeta.last4}` : 'Saved'})`
                              )
                            : t('সার্ভার ভল্টে CAPI টোকেন এখনো যুক্ত করা হয়নি', 'CAPI token is not configured in Server Vault yet')}
                        </span>
                      </div>
                      {onNavigateToIntegration && (
                        <button
                          type="button"
                          onClick={onNavigateToIntegration}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
                        >
                          <span>{t('SYSTEM → ইন্টিগ্রেশন-এ যান', 'Go to SYSTEM → Integration')}</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-slate-600">
                      {t(
                        'নিরাপত্তার জন্য CAPI Access Token ব্রাউজারে দেখানো বা সংরক্ষণ করা হয় না। টোকেন যোগ বা বদলাতে SYSTEM → ইন্টিগ্রেশন ব্যবহার করুন।',
                        'For security, CAPI Access Tokens are stored strictly in the server vault. Use SYSTEM → Integration to connect or rotate keys.'
                      )}
                    </p>
                  </div>

                  {/* Test Event Code field */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      {t('Test Event Code (ঐচ্ছিক — টেস্ট করার জন্য)', 'Test Event Code (Optional — for testing)')}
                    </label>
                    <input
                      type="text"
                      value={draftMeta.testEventCode || ''}
                      onChange={(e) =>
                        setDraftMeta((prev) => ({ ...prev, testEventCode: e.target.value }))
                      }
                      placeholder="TEST12345"
                      className="w-full sm:max-w-xs min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-[#0F766E] focus:outline-none"
                    />
                    {uiMode === 'advanced' && (
                      <p className="text-xs text-slate-600">
                        {t(
                          'Events Manager → Test Events ট্যাবে TEST12345 ধরণের কোডটি পাবেন। লাইভ বিজ্ঞাপন চালানোর সময় ঘরটি খালি রাখুন।',
                          'Found in Events Manager → Test Events tab. Leave empty during regular live campaigns.'
                        )}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setDraftMeta(savedMeta);
                        setActiveStep(3);
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {t('বাতিল', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveStep(3)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#0F766E]/10 px-4 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E]/20 cursor-pointer"
                    >
                      <span>{t('পরবর্তী ধাপ: টেস্ট ইভেন্ট যাচাই', 'Next step: Verify Test Event')}</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* STEP 3: ৩. টেস্ট ইভেন্ট পাঠিয়ে যাচাই করুন */}
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              {!savedPixelValid ? (
                <div className="flex items-center justify-between gap-3 bg-slate-50 px-4 py-3 text-slate-500">
                  <div className="flex items-center gap-2.5 text-sm font-medium">
                    <Lock className="h-4 w-4 shrink-0 text-slate-400" />
                    <span>
                      {t('৩. টেস্ট ইভেন্ট পাঠিয়ে যাচাই করুন', '3. Send Test Event to Verify')}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500">
                    {t('আগে Pixel ID সেভ করুন', 'Save Pixel ID first')}
                  </span>
                </div>
              ) : activeStep !== 3 ? (
                <div className="flex items-center justify-between gap-3 bg-white px-4 py-3">
                  <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-800">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-700">
                      {t('৩', '3')}
                    </span>
                    <span>
                      {t('টেস্ট ইভেন্ট পাঠিয়ে যাচাই করুন', 'Send Test Event to Verify')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveStep(3)}
                    className="min-h-[38px] px-3 py-1 rounded-lg text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E]/10 cursor-pointer"
                  >
                    {t('খুলুন', 'Open')}
                  </button>
                </div>
              ) : (
                <div className="p-4 space-y-3.5 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#0F766E] text-xs font-bold text-white">
                        {t('৩', '3')}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900">
                        {t('টেস্ট ইভেন্ট পাঠিয়ে যাচাই করুন', 'Send Test Event to Verify')}
                      </h3>
                    </div>

                    {/* Last Test Outcome from the event log */}
                    <div className="text-xs font-semibold">
                      {latestEvent ? (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 border ${
                            latestEvent.status === 'failed'
                              ? 'bg-rose-50 border-rose-200 text-rose-800'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          }`}
                        >
                          {latestEvent.status === 'failed' ? (
                            <XCircle className="h-3.5 w-3.5" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {latestEvent.status === 'failed'
                              ? t('সর্বশেষ ফলাফল: ব্যর্থ', 'Last outcome: Failed')
                              : t('সর্বশেষ ফলাফল: সফল', 'Last outcome: Success')}{' '}
                            · {latestEvent.eventName} ({formatDateTime(latestEvent.timestamp, isBn)})
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 border border-slate-200 px-2.5 py-1 text-slate-700">
                          {t('এখনো টেস্ট করা হয়নি', 'Not tested yet')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Test event buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase'] as const
                    ).map((evName) => (
                      <button
                        key={evName}
                        type="button"
                        disabled={isSendingTestEvent !== null}
                        onClick={() => handleFireTestEvent(evName)}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0d655e] disabled:opacity-50 cursor-pointer"
                      >
                        {isSendingTestEvent === evName ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {t(`${evName} টেস্ট পাঠান`, `Test ${evName}`)}
                        </span>
                      </button>
                    ))}
                  </div>

                  {uiMode === 'advanced' && latestEvent && (
                    <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">
                      <span>
                        {t('উৎস:', 'Source:')}{' '}
                        <strong>
                          {latestEvent.source === 'both'
                            ? t('ব্রাউজার + সার্ভার CAPI', 'Browser + Server CAPI')
                            : latestEvent.source === 'server'
                            ? t('সার্ভার CAPI', 'Server CAPI')
                            : t('ব্রাউজার পিক্সেল', 'Browser Pixel')}
                        </strong>
                      </span>
                      {latestEvent.eventId && (
                        <>
                          <span className="mx-2 text-slate-400">·</span>
                          <span>
                            Event ID: <code className="font-mono">{latestEvent.eventId}</code>
                          </span>
                        </>
                      )}
                      {latestEvent.errorMessage && (
                        <p className="mt-1 text-rose-700 font-medium">
                          {t('ত্রুটি:', 'Error:')} {latestEvent.errorMessage}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 1(e) SAFE OWNER DISCONNECT — Advanced Mode Only, behind double confirmation */}
          {uiMode === 'advanced' && (savedPixelValid || savedHasToken) && (
            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              {canManageMeta && disconnectStep === 0 && (
                <button
                  type="button"
                  onClick={() => setDisconnectStep(1)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{t('সংযোগ বিচ্ছিন্ন করুন', 'Disconnect Pixel & CAPI')}</span>
                </button>
              )}

              {disconnectStep === 1 && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 border border-[#F2A007]/40 px-3.5 py-2.5 text-xs text-amber-950 w-full justify-between">
                  <span>
                    {t(
                      'সতর্কতা (ধাপ ১/২): সংযোগ বিচ্ছিন্ন করলে আপনার স্টোর থেকে মেটার কাছে সব ইভেন্ট ও ট্র্যাকিং পাঠানো বন্ধ হয়ে যাবে। আপনি কি এগোতে চান?',
                      'Warning (Step 1/2): Disconnecting will stop all event tracking to Meta. Continue?'
                    )}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDisconnectStep(2)}
                      className="min-h-[36px] rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700 cursor-pointer"
                    >
                      {t('হ্যাঁ, পরবর্তী ধাপ', 'Yes, next step')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDisconnectStep(0)}
                      className="min-h-[36px] rounded-lg bg-white border border-slate-300 px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {t('বাতিল', 'Cancel')}
                    </button>
                  </div>
                </div>
              )}

              {disconnectStep === 2 && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-950 w-full justify-between">
                  <span className="font-semibold">
                    {t(
                      'চূড়ান্ত নিশ্চিতকরণ (ধাপ ২/২): Pixel ID ও CAPI টোকেন মুছে ফেলা হবে এবং ট্র্যাকিং তাৎক্ষণিক বন্ধ হবে। নিশ্চিত করুন:',
                      'Final Confirmation (Step 2/2): Pixel ID and CAPI token will be cleared and tracking will stop immediately.'
                    )}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleConfirmDisconnect}
                      disabled={isSaving}
                      className="min-h-[36px] rounded-lg bg-rose-700 px-3.5 py-1 font-semibold text-white hover:bg-rose-800 cursor-pointer"
                    >
                      {t('চূড়ান্তভাবে বিচ্ছিন্ন করুন', 'Confirm Disconnect')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDisconnectStep(0)}
                      className="min-h-[36px] rounded-lg bg-white border border-slate-300 px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {t('ফিরে যান', 'Go back')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* ===================================================================
            SECTION 2: ট্র্যাকিং (TRACKING MADE EASY — ONE CARD)
           =================================================================== */}
        <section className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E]/10 text-[#0F766E]">
              <Sliders className="h-4 w-4" />
            </span>
            <h2 className="text-lg font-bold text-slate-900">
              {t('ট্র্যাকিং', 'Tracking')}
            </h2>
          </div>

          {/* 1(c) LOCKED STATE NOTICE WHEN NO PIXEL ID IS SAVED */}
          {!savedPixelValid && (
            <div className="flex items-center gap-2.5 rounded-xl bg-amber-50/90 border border-[#F2A007]/40 px-4 py-3 text-sm font-medium text-amber-950">
              <Lock className="h-4 w-4 shrink-0 text-[#F2A007]" />
              <span>
                {t(
                  'সংযুক্ত নয় — পিক্সেল আইডি না দেওয়া পর্যন্ত কোনো ইভেন্ট পাঠানো হবে না।',
                  'Not connected — no events will be sent until a Pixel ID is saved.'
                )}
              </span>
            </div>
          )}

          {/* Master Tracking Toggle (Shown in BOTH Simple and Advanced) */}
          <div className="flex items-center justify-between gap-4 rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3.5">
            <div>
              <div className="text-sm font-bold text-slate-900">
                {t('ফেসবুক ট্র্যাকিং চালু / বন্ধ', 'Facebook Tracking On / Off')}
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                {t(
                  'চালু থাকলে স্টোরের ভিজিট ও অর্ডারের তথ্য মেটার কাছে পাঠানো হবে।',
                  'When turned on, store visits and orders are sent to Meta.'
                )}
              </p>
            </div>
            <ToggleSwitch
              checked={savedPixelValid && Boolean(draftMeta.enabled)}
              disabled={!savedPixelValid}
              onChange={(next) =>
                setDraftMeta((prev) => ({ ...prev, enabled: next }))
              }
              ariaLabel={t('ফেসবুক ট্র্যাকিং চালু বা বন্ধ', 'Toggle Facebook Tracking')}
            />
          </div>

          {/* 7 Individual Event Toggles + Advanced Matching (Shown in ADVANCED Mode Only) */}
          {uiMode === 'advanced' && (
            <div className="space-y-4">
              <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200/80 overflow-hidden">
                {EVENT_DEFINITIONS.map((ev) => {
                  const isChecked =
                    savedPixelValid &&
                    Boolean((draftMeta.events || DEFAULT_META_EVENTS)[ev.key]);
                  const stat = perEventStats[ev.metaName] || {
                    total: 0,
                    browserCount: 0,
                    serverCount: 0,
                    lastTimestamp: undefined,
                  };
                  const showSilentChip = savedPixelValid && isChecked && stat.total === 0;

                  return (
                    <div
                      key={ev.key}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white px-4 py-3.5"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {/* U1. Everyday Bangla trigger label FIRST, English Meta term beside it */}
                          <span className="text-sm font-bold text-slate-900">
                            {isBn ? ev.bnTrigger : ev.enTrigger}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                            {ev.metaName}
                          </span>

                          {/* 1(d) Purchase "সার্ভার ভেরিফাইড অর্ডার" ONLY when a CAPI token is saved */}
                          {ev.key === 'purchase' && savedHasToken && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                              <ShieldCheck className="h-3 w-3" />
                              {t('সার্ভার ভেরিফাইড অর্ডার', 'Server Verified Order')}
                            </span>
                          )}

                          {/* A4. Silent-Event Chip when toggle is ON and log count is 0 */}
                          {showSilentChip && (
                            <span className="inline-flex items-center rounded-md bg-amber-50 border border-[#F2A007]/40 px-2 py-0.5 text-xs font-medium text-amber-900">
                              {t('এখনো একটাও যায়নি', 'None sent yet')}
                            </span>
                          )}
                        </div>

                        {/* A1 & A2. Per-event last-fired + Browser vs Server split (only when entries exist) */}
                        {stat.total > 0 && (
                          <p className="text-xs text-slate-600">
                            <span>
                              {t('শেষ:', 'Last:')}{' '}
                              <strong>{formatDateTime(stat.lastTimestamp, isBn)}</strong>
                            </span>
                            <span className="mx-1.5 text-slate-400">·</span>
                            <span>
                              {t('মোট', 'Total')}{' '}
                              <strong>
                                {formatNumber(stat.total, isBn)} {t('বার', 'times')}
                              </strong>
                            </span>
                            <span className="mx-1.5 text-slate-400">·</span>
                            <span>
                              {t('ব্রাউজার', 'Browser')}{' '}
                              <strong>{formatNumber(stat.browserCount, isBn)}</strong>
                              {' · '}
                              {t('সার্ভার', 'Server')}{' '}
                              <strong>{formatNumber(stat.serverCount, isBn)}</strong>
                            </span>
                          </p>
                        )}
                      </div>

                      <div className="self-end sm:self-center">
                        <ToggleSwitch
                          checked={isChecked}
                          disabled={!savedPixelValid}
                          onChange={(next) =>
                            setDraftMeta((prev) => ({
                              ...prev,
                              events: {
                                ...(prev.events || DEFAULT_META_EVENTS),
                                [ev.key]: next,
                              },
                            }))
                          }
                          ariaLabel={`${ev.metaName} toggle`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 1(f) Advanced Matching Toggle Row with Truthfully Completed Help Sentence */}
              <div className="flex items-center justify-between gap-4 rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3.5">
                <div className="space-y-1">
                  <div className="text-sm font-bold text-slate-900">
                    {t('অ্যাডভান্সড ম্যাচিং', 'Advanced Matching')}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {t(
                      'চেকআউট ও অর্ডারের সময় কাস্টমারের মোবাইল নম্বর, ইমেইল, নাম ও শহর নিরাপদ SHA-256 হ্যাশ আকারে সার্ভার CAPI ইভেন্টে মেটার কাছে পাঠানো হয়, যা অর্ডারের সাথে বিজ্ঞাপনের মিল খুঁজতে সাহায্য করে।',
                      'During checkout and order events, customer phone, email, name, and city are hashed with SHA-256 and sent with Server CAPI events to help Meta match orders to ads.'
                    )}
                  </p>
                </div>
                <ToggleSwitch
                  checked={savedPixelValid && Boolean(draftMeta.enableAdvancedMatching)}
                  disabled={!savedPixelValid}
                  onChange={(next) =>
                    setDraftMeta((prev) => ({
                      ...prev,
                      enableAdvancedMatching: next,
                    }))
                  }
                  ariaLabel={t('অ্যাডভান্সড ম্যাচিং চালু বা বন্ধ', 'Toggle Advanced Matching')}
                />
              </div>

              {/* 1(g) Exclude Admin / Staff / Test Browsing Toggle (Default ON) */}
              <div className="flex items-center justify-between gap-4 rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3.5">
                <div className="space-y-1">
                  <div className="text-sm font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                    <span>{t('অ্যাডমিন ও স্টাফ ব্রাউজিং বাদ দিন', 'Exclude admin & staff browsing')}</span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10.5px] font-bold">
                      {t('ডিফল্ট চালু', 'ON by default')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {t(
                      'চালু থাকলে অ্যাডমিন বা স্টাফ লগইন অবস্থায় ওয়েবসাইট ঘুরলে সাধারণ Meta Pixel ও CAPI ইভেন্ট পাঠানো হবে না, যাতে আপনার বিজ্ঞাপনের ডেটা পরিষ্কার থাকে। (TEST হোস্টনেমে explicit Test Event Code দিলে টেস্ট করা যাবে।)',
                      'When enabled, browsing while signed in as admin or staff will not fire normal Meta Pixel or CAPI events so ad data stays clean. (Explicit Test Event Code still works on TEST hostnames.)'
                    )}
                  </p>
                </div>
                <ToggleSwitch
                  checked={draftMeta.excludeAdminStaffTraffic !== false}
                  disabled={!canManageMeta}
                  onChange={(next) =>
                    setDraftMeta((prev) => ({
                      ...prev,
                      excludeAdminStaffTraffic: next,
                    }))
                  }
                  ariaLabel={t('অ্যাডমিন ও স্টাফ ব্রাউজিং বাদ দিন', 'Toggle exclude admin and staff browsing')}
                />
              </div>
            </div>
          )}
        </section>

        {/* ===================================================================
            SECTION 3: ফিড ও ইভেন্ট লগ
           =================================================================== */}
        <section className="space-y-6">
          {/* 3(a) ক্যাটালগ ফিড */}
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E]/10 text-[#0F766E]">
                  <Rss className="h-4 w-4" />
                </span>
                <h2 className="text-lg font-bold text-slate-900">
                  {t('ক্যাটালগ ফিড', 'Catalog Feed')}
                </h2>
              </div>

              {/* ONE stat line: ফিডে পণ্য: Nটি + S-E Feed Warning Line */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 border border-slate-200 px-3 py-1 text-xs font-bold text-slate-800">
                  <Package className="h-3.5 w-3.5 text-[#0F766E]" />
                  {t('ফিডে পণ্য:', 'Products in feed:')}{' '}
                  {formatNumber(catalogEvaluation.eligible.length, isBn)}
                  {t('টি', '')}
                </span>

                {catalogEvaluation.excluded.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 border border-[#F2A007]/40 px-2.5 py-1 text-xs font-semibold text-amber-900">
                    <AlertTriangle className="h-3.5 w-3.5 text-[#F2A007]" />
                    {t(
                      `${formatNumber(catalogEvaluation.excluded.length, true)}টি পণ্য ফিডে যাচ্ছে না`,
                      `${catalogEvaluation.excluded.length} products excluded from feed`
                    )}
                  </span>
                )}
              </div>
            </div>

            {/* Two Feed URLs (XML + JSON) with copy confirmation "কপি হয়েছে" */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* XML Feed */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2 bg-slate-50/60">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Rss className="h-3.5 w-3.5 text-[#0F766E]" />
                    {t('XML ক্যাটালগ ফিড লিংক', 'XML Catalog Feed URL')}
                  </span>
                  <a
                    href={xmlFeedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
                  >
                    <span>{t('খুলুন', 'Open')}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={xmlFeedUrl}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyText(xmlFeedUrl, 'xml')}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0d655e] cursor-pointer"
                  >
                    {copiedKey === 'xml' ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>{t('কপি হয়েছে', 'Copied')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>{t('কপি করুন', 'Copy')}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* JSON Feed */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2 bg-slate-50/60">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <FileJson className="h-3.5 w-3.5 text-[#0F766E]" />
                    {t('JSON ক্যাটালগ ফিড লিংক', 'JSON Catalog Feed URL')}
                  </span>
                  <a
                    href={jsonFeedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
                  >
                    <span>{t('খুলুন', 'Open')}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={jsonFeedUrl}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyText(jsonFeedUrl, 'json')}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0d655e] cursor-pointer"
                  >
                    {copiedKey === 'json' ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>{t('কপি হয়েছে', 'Copied')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>{t('কপি করুন', 'Copy')}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Commerce Manager functional setup steps */}
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 text-xs text-slate-700 space-y-1.5">
              <div className="font-bold text-slate-900">
                {t('Meta Commerce Manager-এ ফিড যুক্ত করার নিয়ম:', 'How to add this feed in Meta Commerce Manager:')}
              </div>
              <ol className="list-decimal list-inside space-y-1 text-slate-700">
                <li>
                  {t(
                    'Meta Commerce Manager → Catalog → Data Sources → Add Items → Data Feed নির্বাচন করুন।',
                    'Go to Meta Commerce Manager → Catalog → Data Sources → Add Items → Data Feed.'
                  )}
                </li>
                <li>
                  {t(
                    'উপরের XML ফিড লিংকটি কপি করে URL ঘরে পেস্ট করুন।',
                    'Copy the XML Feed URL above and paste it into the feed URL field.'
                  )}
                </li>
                <li>
                  {t(
                    'মেটা যখনই এই লিংকটি কল করবে, স্টোরের বর্তমান পণ্য তালিকা থেকে সরাসরি ফিড তৈরি হবে।',
                    'Whenever Meta fetches this URL, the feed is generated on demand from your current product catalog.'
                  )}
                </li>
              </ol>
            </div>

            {/* ADVANCED MODE ONLY: Excluded products list (3a) + Searchable Feed Preview List (A3) */}
            {uiMode === 'advanced' && (
              <div className="space-y-4 pt-2 border-t border-slate-100">
                {/* Excluded products with reasons */}
                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    {t('ফিড থেকে বাদ পড়া পণ্য', 'Products Excluded from Feed')}
                  </h3>
                  {catalogEvaluation.excluded.length === 0 ? (
                    <p className="text-xs text-emerald-800 bg-emerald-50/70 border border-emerald-200 rounded-xl px-3.5 py-2.5 font-medium">
                      {t(
                        'সব পণ্যই ফিডের উপযুক্ত — দাম বা ছবির অভাবে কোনো পণ্য বাদ পড়েনি।',
                        'All active products are eligible for the feed — none are excluded.'
                      )}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 rounded-xl border border-amber-200 bg-amber-50/40 overflow-hidden">
                      {catalogEvaluation.excluded.map(({ product, reasonsBn, reasonsEn }) => (
                        <div
                          key={product.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                        >
                          <span className="font-semibold text-slate-900">
                            {product.name || product.id}
                          </span>
                          <span className="rounded-md bg-amber-100 px-2 py-0.5 font-medium text-amber-950">
                            {isBn ? reasonsBn.join(', ') : reasonsEn.join(', ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* A3. Searchable Feed Preview List */}
                <div className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      {t('ফিডে থাকা পণ্যের প্রিভিউ', 'Feed Product Preview')}
                    </h3>
                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={feedPreviewSearch}
                        onChange={(e) => setFeedPreviewSearch(e.target.value)}
                        placeholder={t('পণ্যের নাম খুঁজুন...', 'Search products in feed...')}
                        className="w-full min-h-[38px] rounded-xl border border-slate-200 pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {filteredEligibleProducts.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        {t(
                          'খোঁজা নামের সাথে কোনো পণ্য মেলেনি — অন্য নাম লিখে খুঁজুন।',
                          'No matching products in feed — try a different search term.'
                        )}
                      </div>
                    ) : (
                      filteredEligibleProducts.map((p) => {
                        const inStock = Number(p.stock) > 0;
                        return (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-semibold text-slate-900">
                                {p.name}
                              </div>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <span className="font-bold text-slate-900">
                                {formatBdt(Number(p.price) || 0, isBn)}
                              </span>
                              <span
                                className={`rounded-md px-2 py-0.5 font-semibold ${
                                  inStock
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : 'bg-rose-50 text-rose-800 border border-rose-200'
                                }`}
                              >
                                {inStock
                                  ? t('স্টকে আছে', 'In stock')
                                  : t('স্টক শেষ', 'Out of stock')}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* S-D. ONE CONTEXTUAL NEXT-ACTION BUTTON AT THE BOTTOM OF SIMPLE MODE */}
          {uiMode === 'simple' && (
            <div className="flex justify-center pt-1">
              {!savedPixelValid ? (
                <button
                  type="button"
                  onClick={() => {
                    setActiveStep(1);
                    connectSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#0F766E] px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#0d655e] cursor-pointer"
                >
                  <Link2 className="h-4 w-4" />
                  <span>{t('কানেক্ট করুন', 'Connect Now')}</span>
                </button>
              ) : unifiedLogs.length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setActiveStep(3);
                    connectSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#0F766E] px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#0d655e] cursor-pointer"
                >
                  <Play className="h-4 w-4" />
                  <span>{t('টেস্ট ইভেন্ট পাঠান', 'Send Test Event')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    handleModeChange('advanced');
                    setTimeout(() => {
                      eventLogSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
                    }, 80);
                  }}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#0F766E] px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#0d655e] cursor-pointer"
                >
                  <Activity className="h-4 w-4" />
                  <span>{t('ইভেন্ট লগ দেখুন', 'View Event Log')}</span>
                </button>
              )}
            </div>
          )}

          {/* =================================================================
              ADVANCED MODE ONLY SECTIONS:
              3(b) ইভেন্ট লগ + A5 CSV Export
              Section 7 ক্যাম্পেইন ট্র্যাকিং (UTM)
              3(c) ট্রেন্ড (Store Revenue & Orders Chart)
              A6 Settings-Change History
              U2 শব্দের মানে (Glossary)
             ================================================================= */}
          {uiMode === 'advanced' && (
            <>
              {/* 3(b) ইভেন্ট লগ (ONE unified log for the whole tab) */}
              <div
                ref={eventLogSectionRef}
                className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E]/10 text-[#0F766E]">
                      <Activity className="h-4 w-4" />
                    </span>
                    <h2 className="text-lg font-bold text-slate-900">
                      {t('ইভেন্ট লগ', 'Event Log')}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={fetchServerLogs}
                      disabled={isLoadingLogs}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isLoadingLogs ? 'animate-spin' : ''}`}
                      />
                      <span>{t('রিফ্রেশ', 'Refresh')}</span>
                    </button>

                    {/* A5. CSV Export */}
                    {unifiedLogs.length > 0 && (
                      <button
                        type="button"
                        onClick={handleExportLogsCsv}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#0F766E] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0d655e] cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{t('CSV ডাউনলোড', 'Export CSV')}</span>
                      </button>
                    )}

                    {unifiedLogs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          clearEventLogs();
                          showNotice(
                            t('ব্রাউজার ইভেন্ট লগ পরিষ্কার করা হয়েছে', 'Browser event log cleared'),
                            'success'
                          );
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{t('লগ মুছুন', 'Clear')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {unifiedLogs.length === 0 ? (
                  /* U5. Honest Bangla Empty State pointing to the one action that changes it */
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center text-sm text-slate-600">
                    {t(
                      'এখনো কোনো ইভেন্ট লগ নেই — পিক্সেল সংযুক্ত করে উপরের ৩ নম্বর ধাপ থেকে টেস্ট ইভেন্ট পাঠালে এখানে দেখা যাবে।',
                      'No event logs yet — connect your Pixel and send a test event in Step 3 above to see events here.'
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Per-event-type breakdown (counts by type, browser vs server) */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {EVENT_DEFINITIONS.filter(
                        (d) => (perEventStats[d.metaName]?.total || 0) > 0
                      ).map((d) => {
                        const st = perEventStats[d.metaName];
                        return (
                          <div
                            key={d.key}
                            className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono text-xs font-bold text-slate-800">
                                {d.metaName}
                              </span>
                              <span className="text-sm font-bold text-[#0F766E]">
                                {formatNumber(st.total, isBn)}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-600">
                              {t('ব্রাউজার', 'Browser')} {formatNumber(st.browserCount, isBn)} ·{' '}
                              {t('সার্ভার', 'Server')} {formatNumber(st.serverCount, isBn)}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Filter chips by event type */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedEventFilter('ALL')}
                        className={`min-h-[36px] rounded-full px-3.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                          selectedEventFilter === 'ALL'
                            ? 'bg-[#0F766E] text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {t('সব ইভেন্ট', 'All')} ({formatNumber(unifiedLogs.length, isBn)})
                      </button>
                      {EVENT_DEFINITIONS.map((d) => {
                        const count = perEventStats[d.metaName]?.total || 0;
                        if (count === 0) return null;
                        return (
                          <button
                            key={d.key}
                            type="button"
                            onClick={() => setSelectedEventFilter(d.metaName)}
                            className={`min-h-[36px] rounded-full px-3.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                              selectedEventFilter === d.metaName
                                ? 'bg-[#0F766E] text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {d.metaName} ({formatNumber(count, isBn)})
                          </button>
                        );
                      })}
                    </div>

                    {/* Event log list */}
                    <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200 overflow-hidden">
                      {filteredEventLogs.slice(0, 50).map((log) => {
                        const isSuccess =
                          log.status === 'sent' || log.status === 'simulated';
                        const isFailed = log.status === 'failed';
                        return (
                          <div
                            key={`${log.id}-${log.source}`}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white px-4 py-3 text-xs"
                          >
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-sm font-bold text-slate-900">
                                  {log.eventName}
                                </span>
                                <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                                  {log.source === 'both'
                                    ? t('ব্রাউজার + সার্ভার CAPI', 'Browser + Server CAPI')
                                    : log.source === 'server'
                                    ? t('সার্ভার CAPI', 'Server CAPI')
                                    : t('ব্রাউজার পিক্সেল', 'Browser Pixel')}
                                </span>

                                {log.eventName === 'Purchase' &&
                                  log.amount !== undefined &&
                                  log.amount > 0 && (
                                    <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-bold text-emerald-900">
                                      {formatBdt(log.amount, isBn)}
                                    </span>
                                  )}
                              </div>

                              {/* U3. One-line plain explanation alongside status */}
                              <p className="text-slate-600">
                                {isSuccess
                                  ? t(
                                      'ইভেন্টটি সফলভাবে রেকর্ড ও পাঠানো হয়েছে।',
                                      'Event was recorded and sent successfully.'
                                    )
                                  : isFailed
                                  ? log.errorMessage ||
                                    t(
                                      'ইভেন্ট পাঠাতে ব্যর্থ হয়েছে — টোকেন বা সংযোগ যাচাই করুন।',
                                      'Failed to send event — check token or connection.'
                                    )
                                  : t(
                                      'পিক্সেল সংযুক্ত না থাকায় ইভেন্টটি স্কিপ করা হয়েছে।',
                                      'Event was skipped because Pixel was not connected.'
                                    )}
                              </p>
                            </div>

                            <div className="flex items-center gap-2.5 self-end sm:self-center shrink-0">
                              <span
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold border ${
                                  isSuccess
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                    : isFailed
                                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                                    : 'bg-amber-50 border-amber-200 text-amber-900'
                                }`}
                              >
                                {isSuccess
                                  ? t('সফল', 'Sent')
                                  : isFailed
                                  ? t('ব্যর্থ', 'Failed')
                                  : t('স্কিপড', 'Skipped')}
                              </span>
                              <span className="text-slate-500">
                                {formatDateTime(log.timestamp, isBn)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 7 & U4: ক্যাম্পেইন ট্র্যাকিং (UTM Campaign Table) */}
              <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E]/10 text-[#0F766E]">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <h2 className="text-lg font-bold text-slate-900">
                    {t('ক্যাম্পেইন ট্র্যাকিং', 'Campaign Tracking')}
                  </h2>
                </div>

                {/* U4. Self-explaining functional line + shop-own data notice */}
                <p className="text-xs text-slate-600 leading-relaxed">
                  {t(
                    "ক্যাম্পেইন চেনা যায় বিজ্ঞাপনের লিংকের চিহ্ন দিয়ে (utm_campaign) — লিংকে চিহ্ন না থাকলে 'অজানা' সারিতে যাবে। এটি আপনার দোকানের নিজস্ব ভিজিট ও অর্ডারের হিসাব (মেটার অ্যাড খরচ বা ROAS নয়)।",
                    "Campaigns are identified by the UTM link mark (utm_campaign) — links without a mark appear under 'Unknown'. This table shows your store's own visits and orders only."
                  )}
                </p>

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                        <th className="py-3 px-4">{t('ক্যাম্পেইন', 'Campaign')}</th>
                        <th className="py-3 px-4 text-right">{t('এসেছে', 'Visits')}</th>
                        <th className="py-3 px-4 text-right">{t('অর্ডার', 'Orders')}</th>
                        <th className="py-3 px-4 text-right">{t('বিক্রি', 'Sales')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {campaignRows.map((row) => (
                        <tr
                          key={row.campaignKey}
                          className={row.isUnknown ? 'bg-slate-50/50 text-slate-700' : 'bg-white'}
                        >
                          <td className="py-3 px-4 font-semibold text-slate-900">
                            {row.displayName}
                          </td>
                          <td className="py-3 px-4 text-right font-medium text-slate-700">
                            {formatNumber(row.visits, isBn)}
                          </td>
                          <td className="py-3 px-4 text-right font-semibold text-slate-900">
                            {formatNumber(row.orders, isBn)}
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-[#0F766E]">
                            {formatBdt(row.revenue, isBn)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 3(c) ট্রেন্ড (Store Trend Chart — Fixed Dual-Axis + Gross/Net Totals + Test Order Filter) */}
              <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E]/10 text-[#0F766E]">
                      <TrendingUp className="h-4 w-4" />
                    </span>
                    <h2 className="text-lg font-bold text-slate-900">
                      {t('ট্রেন্ড', 'Store Trend')}
                    </h2>
                  </div>

                  {/* Date-Range Selector consistent with other admin tabs */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', bn: 'সব সময়', en: 'All Time' },
                        { id: 'today', bn: 'আজ', en: 'Today' },
                        { id: '7d', bn: 'গত ৭ দিন', en: 'Last 7 Days' },
                        { id: '30d', bn: 'গত ৩০ দিন', en: 'Last 30 Days' },
                        { id: 'month', bn: 'এই মাস', en: 'This Month' },
                        { id: 'custom', bn: 'কাস্টম', en: 'Custom' },
                      ] as const
                    ).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setTrendRange(preset.id)}
                        className={`min-h-[36px] rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                          trendRange === preset.id
                            ? 'bg-[#0F766E] text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {isBn ? preset.bn : preset.en}
                      </button>
                    ))}
                  </div>
                </div>

                {trendRange === 'custom' && (
                  <div className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-700">{t('শুরু:', 'From:')}</span>
                      <input
                        type="date"
                        value={customStartDate}
                        onChange={(e) => setCustomStartDate(e.target.value)}
                        className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                      />
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-700">{t('শেষ:', 'To:')}</span>
                      <input
                        type="date"
                        value={customEndDate}
                        onChange={(e) => setCustomEndDate(e.target.value)}
                        className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                      />
                    </div>
                  </div>
                )}

                {/* Visible Totals Line + "টেস্ট অর্ডার বাদ দিন" Toggle */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3">
                  <div className="text-sm font-medium text-slate-800 leading-relaxed">
                    <span>
                      {t('মোট আয় (গ্রস):', 'Gross Revenue:')}{' '}
                      <strong className="text-slate-900">
                        {formatBdt(salesSummary.grossSales, isBn)}
                      </strong>
                    </span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span>
                      {t('নিট:', 'Net:')}{' '}
                      <strong className="text-[#0F766E]">
                        {formatBdt(salesSummary.netProductSales, isBn)}
                      </strong>
                    </span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span>
                      {t('অর্ডার:', 'Orders:')}{' '}
                      <strong className="text-slate-900">
                        {formatNumber(salesSummary.validOrdersCount, isBn)}
                      </strong>
                    </span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="text-slate-600">
                      {isBn ? dateRangeBounds.labelBn : dateRangeBounds.labelEn}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 self-end md:self-center">
                    <div className="text-right">
                      <div className="text-xs font-bold text-slate-800">
                        {t('টেস্ট অর্ডার বাদ দিন', 'Exclude Test Orders')}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {excludeTestOrders
                          ? t(
                              `${formatNumber(detectedTestOrdersCount, true)}টি টেস্ট অর্ডার বাদ দেওয়া হয়েছে`,
                              `${detectedTestOrdersCount} test orders excluded`
                            )
                          : t(
                              `${formatNumber(detectedTestOrdersCount, true)}টি টেস্ট অর্ডারসহ হিসাব`,
                              `Including ${detectedTestOrdersCount} test orders`
                            )}
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={excludeTestOrders}
                      onChange={setExcludeTestOrders}
                      ariaLabel={t('টেস্ট অর্ডার বাদ দিন', 'Exclude test orders')}
                    />
                  </div>
                </div>

                {/* Fixed Dual-Axis Store Trend Chart */}
                {trendChartData.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
                    {t(
                      'নির্বাচিত সময়ের মধ্যে কোনো অর্ডার নেই — অন্য তারিখ নির্বাচন করুন।',
                      'No orders in the selected date range — choose a wider range.'
                    )}
                  </div>
                ) : (
                  <DualAxisTrendChart data={trendChartData} isBn={isBn} />
                )}
              </div>

              {/* A6. CONDITIONAL SETTINGS-CHANGE HISTORY (from Activity Log for this tab) */}
              {tabActivityLogs.length > 0 && (
                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-3">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E]/10 text-[#0F766E]">
                      <History className="h-4 w-4" />
                    </span>
                    <h2 className="text-lg font-bold text-slate-900">
                      {t('সেটিংস পরিবর্তনের ইতিহাস', 'Settings Change History')}
                    </h2>
                  </div>

                  <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200 overflow-hidden">
                    {tabActivityLogs.map((log) => {
                      const safeDetails = (log.details || log.action || '').replace(
                        /EAA[A-Za-z0-9]+/g,
                        'টোকেন পরিবর্তন হয়েছে'
                      );
                      return (
                        <div
                          key={log.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs bg-white"
                        >
                          <div className="space-y-0.5">
                            <span className="font-semibold text-slate-900">{safeDetails}</span>
                            <span className="block text-slate-500">
                              {log.staffName || log.staffEmail || 'Admin'}
                            </span>
                          </div>
                          <span className="text-slate-500">
                            {formatDateTime(log.timestamp, isBn)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* U2. "শব্দের মানে" (Glossary in Advanced mode — plain Bangla for non-technical owner) */}
              <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E]/10 text-[#0F766E]">
                    <BookOpen className="h-4 w-4" />
                  </span>
                  <h2 className="text-lg font-bold text-slate-900">
                    {t('শব্দের মানে', 'What These Terms Mean')}
                  </h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-700">
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                    <strong className="text-slate-900">{t('পিক্সেল:', 'Pixel:')}</strong>{' '}
                    {t(
                      'দোকানে বসানো ছোট্ট গোয়েন্দা — কাস্টমার ব্রাউজারে কোন পেজ দেখল বা কার্টে কী রাখল, তা মেটাকে জানায়।',
                      'A small browser tracker installed on your store that tells Meta which pages visitors view and add to cart.'
                    )}
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                    <strong className="text-slate-900">{t('সার্ভার ট্র্যাকিং:', 'Server Tracking (CAPI):')}</strong>{' '}
                    {t(
                      'ব্রাউজারে অ্যাড-ব্লকার থাকলেও আপনার সার্ভার থেকে সরাসরি মেটার কাছে অর্ডারের নিশ্চিত খবর পাঠানোর মাধ্যম।',
                      'Direct server-to-Meta connection that reliably reports orders even when browser ad-blockers are active.'
                    )}
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                    <strong className="text-slate-900">{t('ক্যাটালগ ফিড:', 'Catalog Feed:')}</strong>{' '}
                    {t(
                      'আপনার দোকানের সব পণ্যের নাম, ছবি, দাম ও স্টকের অটোমেটিক তালিকা — যা দিয়ে মেটা ক্যাটালগ বিজ্ঞাপন দেখায়।',
                      'An automatic product list (title, image, price, stock) that Meta uses to run dynamic catalog ads.'
                    )}
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                    <strong className="text-slate-900">{t('ইভেন্ট:', 'Event:')}</strong>{' '}
                    {t(
                      'দোকানে কাস্টমারের একেকটি কাজ — যেমন পণ্য দেখা, কার্টে রাখা, বা অর্ডার করা।',
                      'A specific customer action in your store, such as viewing a product, adding to cart, or placing an order.'
                    )}
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                    <strong className="text-slate-900">{t('টেস্ট ইভেন্ট:', 'Test Event:')}</strong>{' '}
                    {t(
                      'আসল অর্ডার ছাড়াই সংযোগ ঠিকমতো কাজ করছে কি না তা মেটাতে পরীক্ষা করে দেখার পরীক্ষামূলক সিগন্যাল।',
                      'A sample signal sent to Meta Events Manager to verify your connection works without placing a real order.'
                    )}
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                    <strong className="text-slate-900">
                      {t('ক্যাম্পেইনের চিহ্ন (UTM):', 'Campaign Mark (UTM):')}
                    </strong>{' '}
                    {t(
                      'বিজ্ঞাপনের লিংকের শেষে থাকা নাম (utm_campaign), যা দেখে বোঝা যায় কোন বিজ্ঞাপন থেকে কাস্টমার এসে অর্ডার করেছে।',
                      'A tag at the end of your ad link (utm_campaign) that identifies which specific ad brought a visitor or order.'
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* MOBILE STICKY SMART SAVE BAR */}
      <div className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 px-4 py-3 shadow-lg">
        <button
          type="button"
          onClick={handleSave}
          disabled={!isDirty || isSaving}
          className={`w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition-all ${
            isDirty && !isSaving
              ? 'bg-[#0F766E] text-white shadow-sm cursor-pointer'
              : justSavedSuccess
              ? 'bg-emerald-700 text-white cursor-default'
              : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
          }`}
        >
          {isSaving ? (
            <RefreshCw className="h-4 w-4 animate-spin" />
          ) : justSavedSuccess ? (
            <Check className="h-4 w-4" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          <span>
            {isSaving
              ? t('সেভ হচ্ছে...', 'Saving...')
              : justSavedSuccess
              ? t('সেভ হয়েছে', 'Saved')
              : isDirty
              ? t('সেভ করুন', 'Save')
              : t('পরিবর্তন হয়নি', 'No changes')}
          </span>
        </button>
      </div>
    </div>
  );
};
