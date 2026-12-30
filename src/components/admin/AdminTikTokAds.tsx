import React, { useState, useEffect, useMemo, useRef } from 'react';
import { buildBackendApiUrl } from '../../lib/appEnv';
import type {
  SiteSettings,
  Product,
  Order,
  UserRole,
  TikTokAdsSettings,
  TikTokPixelEventToggles,
  ActivityLog,
  LandingPageRecord,
} from '../../types/index.ts';
import { AdsPlatformOverviewSection } from './ads/AdsPlatformOverviewSection.tsx';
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
  BarChart3,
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
  clearEventLogs,
  sendManualTikTokTestEvent,
  type TrackedEventLog,
} from '../../utils/pixelTracker.ts';
import { getRecordedCampaignVisits } from '../../utils/attribution.ts';
import { isTestOrderRecord } from './customers/customersUtils.ts';
import {
  deduplicateOrdersById,
  isCancelledOrSpamOrder,
  isNonRevenueOrder,
  getOrderSubtotalAmount,
} from '../../utils/salesAnalytics.ts';
import { getActivityLogsFromDB } from '../../lib/firebase.ts';
import { useLanguage } from '../../context/LanguageContext.tsx';
import { fetchIntegrationsSummary, INTEGRATIONS_UPDATED_EVENT } from '../../lib/integrationsApiClient.ts';

interface AdminTikTokAdsProps {
  siteSettings: SiteSettings;
  onUpdateSettings: (newSettings: Partial<SiteSettings> | SiteSettings) => Promise<void> | void;
  products?: Product[];
  orders?: Order[];
  landingPages?: LandingPageRecord[];
  currentRole?: UserRole;
  onRecordAudit?: (action: string, module: string, targetId: string, details: string) => void;
  onNavigateToIntegration?: () => void;
}

interface TikTokServerLogItem {
  id: string;
  timestamp: string;
  eventName: string;
  eventId: string;
  status: 'sent' | 'simulated' | 'error' | 'not_configured';
  httpStatus?: number;
  pixelId?: string;
  testEventCode?: string;
  details?: string;
  payloadSummary?: any;
  error?: string;
}

interface UnifiedTikTokEventLog {
  id: string;
  eventId?: string;
  eventName: string;
  timestamp: string;
  source: 'browser' | 'server' | 'both';
  status: 'sent' | 'simulated' | 'failed' | 'skipped';
  amount?: number;
  currency?: string;
  orderId?: string;
  errorMessage?: string;
  isTest?: boolean;
}

type UiMode = 'simple' | 'advanced';

const UI_MODE_STORAGE_KEY = 'kenax_tiktok_ads_ui_mode';

const DEFAULT_TIKTOK_EVENTS: TikTokPixelEventToggles = {
  pageView: true,
  viewContent: true,
  addToCart: true,
  initiateCheckout: true,
  purchase: true,
  search: true,
  completeRegistration: true,
  contact: true,
};

const TIKTOK_EVENT_DEFINITIONS: Array<{
  key: keyof TikTokPixelEventToggles;
  tiktokName: string;
  bnTrigger: string;
  enTrigger: string;
}> = [
  {
    key: 'pageView',
    tiktokName: 'PageView',
    bnTrigger: 'কেউ যেকোনো পেজ খুললে',
    enTrigger: 'When anyone opens any page',
  },
  {
    key: 'viewContent',
    tiktokName: 'ViewContent',
    bnTrigger: 'কেউ পণ্যের পেজ দেখলে',
    enTrigger: 'When anyone views a product page',
  },
  {
    key: 'search',
    tiktokName: 'Search',
    bnTrigger: 'কেউ দোকানে পণ্য খুঁজলে',
    enTrigger: 'When anyone searches for a product',
  },
  {
    key: 'addToCart',
    tiktokName: 'AddToCart',
    bnTrigger: 'কেউ কার্টে পণ্য রাখলে',
    enTrigger: 'When anyone adds a product to cart',
  },
  {
    key: 'initiateCheckout',
    tiktokName: 'InitiateCheckout',
    bnTrigger: 'কেউ অর্ডার ফর্ম খুললে (Checkout শুরু করলে)',
    enTrigger: 'When anyone starts checkout',
  },
  {
    key: 'purchase',
    tiktokName: 'CompletePayment',
    bnTrigger: 'কেউ অর্ডার সম্পন্ন করলে',
    enTrigger: 'When anyone completes an order',
  },
  {
    key: 'completeRegistration',
    tiktokName: 'CompleteRegistration',
    bnTrigger: 'কেউ কাস্টমার অ্যাকাউন্ট খুললে',
    enTrigger: 'When anyone registers a customer account',
  },
  {
    key: 'contact',
    tiktokName: 'Contact/Lead',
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

/**
 * TikTok Pixel IDs are alphanumeric with no spaces (typically 10–32 characters, e.g. CXXXXXXXXXXXXXXX)
 */
function isValidTikTokPixelIdFormat(value: string): boolean {
  const trimmed = value.trim();
  return /^[A-Za-z0-9]{8,32}$/.test(trimmed);
}

function normalizeTikTokEventName(rawName: string): string {
  const stripped = rawName.replace(/^Test:\s*/i, '').trim();
  if (stripped === 'Purchase' || stripped === 'PlaceAnOrder') return 'CompletePayment';
  if (stripped === 'Contact' || stripped === 'Lead' || stripped === 'Contact / Lead') {
    return 'Contact/Lead';
  }
  return stripped;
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

interface TikTokEventsOverTimeChartProps {
  logs: UnifiedTikTokEventLog[];
  isBn: boolean;
}

const TikTokEventsOverTimeChart: React.FC<TikTokEventsOverTimeChartProps> = ({ logs, isBn }) => {
  const dailyData = useMemo(() => {
    const map = new Map<
      string,
      {
        dateKey: string;
        label: string;
        browserCount: number;
        serverCount: number;
        totalCount: number;
        byType: Record<string, number>;
      }
    >();

    for (const log of logs) {
      const parsedDate = new Date(log.timestamp);
      const validDate = !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();
      const key = `${validDate.getFullYear()}-${String(validDate.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(validDate.getDate()).padStart(2, '0')}`;
      const label = validDate.toLocaleDateString(isBn ? 'bn-BD' : 'en-US', {
        month: 'short',
        day: 'numeric',
      });

      const entry = map.get(key) || {
        dateKey: key,
        label,
        browserCount: 0,
        serverCount: 0,
        totalCount: 0,
        byType: {},
      };

      entry.totalCount += 1;
      if (log.source === 'browser') {
        entry.browserCount += 1;
      } else if (log.source === 'server') {
        entry.serverCount += 1;
      } else {
        entry.browserCount += 1;
        entry.serverCount += 1;
      }
      entry.byType[log.eventName] = (entry.byType[log.eventName] || 0) + 1;
      map.set(key, entry);
    }

    return Array.from(map.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  }, [logs, isBn]);

  const maxCount = useMemo(() => {
    const m = Math.max(
      0,
      ...dailyData.map((d) => Math.max(d.browserCount, d.serverCount, d.totalCount))
    );
    return m > 0 ? m : 4;
  }, [dailyData]);

  const width = 760;
  const height = 220;
  const padLeft = 48;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F766E]">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#0F766E]" />
            {isBn ? 'ব্রাউজার পিক্সেল ইভেন্ট' : 'Browser Pixel Events'}
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#F2A007]" />
            {isBn ? 'সার্ভার Events API ইভেন্ট' : 'Server Events API Events'}
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-56 overflow-visible select-none"
        role="img"
        aria-label={isBn ? 'টিকটক ইভেন্ট চার্ট' : 'TikTok Events Chart'}
      >
        {[0, 0.5, 1].map((ratio) => {
          const y = padTop + plotH - ratio * plotH;
          const val = Math.round(maxCount * ratio);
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
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-600 dark:fill-slate-400 text-[10px] font-semibold"
              >
                {formatNumber(val, isBn)}
              </text>
            </g>
          );
        })}

        {dailyData.map((d, idx) => {
          const slotW = plotW / Math.max(dailyData.length, 1);
          const centerX = padLeft + idx * slotW + slotW / 2;
          const barW = Math.min(24, Math.max(10, slotW / 4));
          const bH = Math.max(0, (d.browserCount / maxCount) * plotH);
          const sH = Math.max(0, (d.serverCount / maxCount) * plotH);
          const bY = padTop + plotH - bH;
          const sY = padTop + plotH - sH;

          return (
            <g key={d.dateKey}>
              {/* Browser bar (Deep Teal #0F766E) */}
              <rect
                x={centerX - barW - 2}
                y={bY}
                width={barW}
                height={bH}
                rx={3}
                className="fill-[#0F766E] dark:fill-teal-500"
              />
              {d.browserCount > 0 && (
                <text
                  x={centerX - barW / 2 - 2}
                  y={Math.max(padTop + 10, bY - 4)}
                  textAnchor="middle"
                  className="fill-[#0F766E] dark:fill-teal-400 text-[9px] font-bold"
                >
                  {formatNumber(d.browserCount, isBn)}
                </text>
              )}

              {/* Server bar (Marigold #F2A007) */}
              <rect
                x={centerX + 2}
                y={sY}
                width={barW}
                height={sH}
                rx={3}
                fill="#F2A007"
              />
              {d.serverCount > 0 && (
                <text
                  x={centerX + barW / 2 + 2}
                  y={Math.max(padTop + 10, sY - 4)}
                  textAnchor="middle"
                  className="fill-amber-800 text-[9px] font-bold"
                >
                  {formatNumber(d.serverCount, isBn)}
                </text>
              )}

              {/* X-axis date label */}
              <text
                x={centerX}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-600 text-[10px] font-medium"
              >
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const AdminTikTokAds: React.FC<AdminTikTokAdsProps> = ({
  siteSettings,
  onUpdateSettings,
  products = [],
  orders = [],
  landingPages = [],
  onRecordAudit,
  onNavigateToIntegration,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const t = (bn: string, en: string) => (isBn ? bn : en);
  const [tiktokSubTab, setTiktokSubTab] = useState<'overview' | 'setup'>('overview');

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

  // Saved TikTok settings from siteSettings (preserving all stored shapes & values)
  const savedTikTok: TikTokAdsSettings = useMemo(() => {
    const raw = siteSettings.advertiserSettings?.tiktok;
    return {
      enabled: raw?.enabled ?? true,
      pixelId: raw?.pixelId ?? '',
      additionalPixelIds: raw?.additionalPixelIds ?? [],
      testEventCode: raw?.testEventCode ?? '',
      appId: raw?.appId ?? '',
      apiVersion: raw?.apiVersion ?? 'v1.3',
      enableAdvancedMatching: raw?.enableAdvancedMatching ?? true,
      catalogFeedEnabled: raw?.catalogFeedEnabled ?? true,
      catalogBrandFallback: raw?.catalogBrandFallback ?? 'KenaX BD',
      catalogUpdateFrequency: raw?.catalogUpdateFrequency ?? 'hourly',
      status: raw?.status,
      lastEventsApiEventAt: raw?.lastEventsApiEventAt,
      lastCatalogSyncAt: raw?.lastCatalogSyncAt,
      events: {
        pageView: raw?.events?.pageView ?? DEFAULT_TIKTOK_EVENTS.pageView,
        viewContent: raw?.events?.viewContent ?? DEFAULT_TIKTOK_EVENTS.viewContent,
        addToCart: raw?.events?.addToCart ?? DEFAULT_TIKTOK_EVENTS.addToCart,
        initiateCheckout: raw?.events?.initiateCheckout ?? DEFAULT_TIKTOK_EVENTS.initiateCheckout,
        purchase: raw?.events?.purchase ?? DEFAULT_TIKTOK_EVENTS.purchase,
        search: raw?.events?.search ?? DEFAULT_TIKTOK_EVENTS.search,
        completeRegistration:
          raw?.events?.completeRegistration ?? DEFAULT_TIKTOK_EVENTS.completeRegistration,
        contact: raw?.events?.contact ?? DEFAULT_TIKTOK_EVENTS.contact,
      },
    };
  }, [siteSettings.advertiserSettings?.tiktok]);

  const [draftTikTok, setDraftTikTok] = useState<TikTokAdsSettings>(savedTikTok);
  const [vaultTikTokMeta, setVaultTikTokMeta] = useState<{ configured: boolean; last4: string; status: string }>({
    configured: false,
    last4: '',
    status: 'not_connected',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [justSavedSuccess, setJustSavedSuccess] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadVaultMeta = async () => {
      try {
        let item: any = null;
        // Worker status is authoritative for the saved Events API token:
        // summary may lag / report disconnected while KV token exists.
        try { const r = await fetch(buildBackendApiUrl('/api/tiktok/status'), { cache: 'no-store' }); if (r.ok) { const d = await r.json(); if (d.configured || d.hasToken) item = { disconnected:false, status:'connected', secretMeta:{eventsApiToken:{configured:true,last4:d.last4||''}} }; } } catch {}
        if (!item) {
          try { const res = await fetchIntegrationsSummary(); item = res.integrations?.find((i) => i.id === 'tiktok_ads'); } catch {}
        }
        if (active && item) {
          const em = item.secretMeta?.eventsApiToken;
          setVaultTikTokMeta({
            configured: Boolean(em?.configured),
            last4: em?.last4 || '',
            status: item.disconnected ? 'disconnected' : item.status,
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

  useEffect(() => {
    setDraftTikTok(savedTikTok);
  }, [savedTikTok]);

  // Connection state derived strictly from SAVED settings + Server Vault status
  const savedPixelTrimmed = (savedTikTok.pixelId || '').trim();
  const savedPixelValid = isValidTikTokPixelIdFormat(savedPixelTrimmed);
  const savedHasToken = vaultTikTokMeta.configured && vaultTikTokMeta.status !== 'disconnected';

  // Draft validation
  const draftPixelTrimmed = (draftTikTok.pixelId || '').trim();
  const draftPixelIsEmpty = draftPixelTrimmed.length === 0;
  const draftPixelHasSpaces = /\s/.test(draftTikTok.pixelId || '');
  const draftPixelIsValid = !draftPixelHasSpaces && isValidTikTokPixelIdFormat(draftPixelTrimmed);

  // Three-Step Connect Guide active step (one step open at a time)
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
    const savedEv = savedTikTok.events || DEFAULT_TIKTOK_EVENTS;
    const draftEv = draftTikTok.events || DEFAULT_TIKTOK_EVENTS;
    return (
      Boolean(draftTikTok.enabled) !== Boolean(savedTikTok.enabled) ||
      (draftTikTok.pixelId || '').trim() !== (savedTikTok.pixelId || '').trim() ||
      (draftTikTok.testEventCode || '').trim() !== (savedTikTok.testEventCode || '').trim() ||
      Boolean(draftTikTok.enableAdvancedMatching) !==
        Boolean(savedTikTok.enableAdvancedMatching) ||
      Boolean(draftEv.pageView) !== Boolean(savedEv.pageView) ||
      Boolean(draftEv.viewContent) !== Boolean(savedEv.viewContent) ||
      Boolean(draftEv.addToCart) !== Boolean(savedEv.addToCart) ||
      Boolean(draftEv.initiateCheckout) !== Boolean(savedEv.initiateCheckout) ||
      Boolean(draftEv.purchase) !== Boolean(savedEv.purchase) ||
      Boolean(draftEv.search) !== Boolean(savedEv.search) ||
      Boolean(draftEv.completeRegistration) !== Boolean(savedEv.completeRegistration) ||
      Boolean(draftEv.contact) !== Boolean(savedEv.contact)
    );
  }, [draftTikTok, savedTikTok]);

  // Event logs: Browser + Server Events API merged into ONE unified log
  const [browserLogs, setBrowserLogs] = useState<TrackedEventLog[]>([]);
  const [serverLogs, setServerLogs] = useState<TikTokServerLogItem[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [selectedEventFilter, setSelectedEventFilter] = useState<string>('ALL');
  const [isSendingTestEvent, setIsSendingTestEvent] = useState<string | null>(null);

  const connectSectionRef = useRef<HTMLDivElement | null>(null);
  const eventLogSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeToEventLogs((logs) => {
      setBrowserLogs(
        savedPixelValid ? logs.filter((l) => l.platform === 'tiktok') : []
      );
    });
    return unsubscribe;
  }, [savedPixelValid]);

  const fetchServerLogs = async () => {
    if (!savedPixelValid) {
      setServerLogs([]);
      return;
    }
    setIsLoadingLogs(true);
    try {
      const res = await fetch(buildBackendApiUrl('/api/tiktok/logs'));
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

  // Merge browserLogs and serverLogs into ONE unified log (strictly empty when disconnected)
  const unifiedLogs: UnifiedTikTokEventLog[] = useMemo(() => {
    if (!savedPixelValid) return [];
    const map = new Map<string, UnifiedTikTokEventLog>();

    for (const b of browserLogs) {
      const key = b.eventId || `b-${b.id}`;
      const rawVal = b.payload?.value !== undefined ? Number(b.payload.value) : undefined;
      const amount = rawVal !== undefined && Number.isFinite(rawVal) ? rawVal : undefined;
      const hasServerPair = b.platform === 'tiktok' && b.capiStatus === 'sent';
      map.set(key, {
        id: b.id,
        eventId: b.eventId,
        eventName: normalizeTikTokEventName(b.eventName),
        timestamp: b.timestamp,
        source: hasServerPair ? 'both' : 'browser',
        status: b.status === 'failed' ? 'failed' : b.status === 'simulated' ? 'simulated' : 'sent',
        amount,
        currency: b.payload?.currency || 'BDT',
        orderId: b.payload?.order_id || b.payload?.orderId,
        errorMessage: b.errorMessage,
        isTest: Boolean(b.channel?.toLowerCase().includes('test') || b.eventName.startsWith('Test:')),
      });
    }

    for (const s of serverLogs) {
      const key = s.eventId || `s-${s.id}`;
      const existing = map.get(key);
      const rawVal =
        s.payloadSummary?.properties?.value !== undefined
          ? Number(s.payloadSummary.properties.value)
          : s.payloadSummary?.value !== undefined
          ? Number(s.payloadSummary.value)
          : undefined;
      const amount = rawVal !== undefined && Number.isFinite(rawVal) ? rawVal : undefined;
      const normalizedStatus: UnifiedTikTokEventLog['status'] =
        s.status === 'error'
          ? 'failed'
          : s.status === 'not_configured'
          ? 'skipped'
          : s.status === 'simulated'
          ? 'simulated'
          : 'sent';

      if (existing) {
        existing.source = 'both';
        if (existing.amount === undefined && amount !== undefined) {
          existing.amount = amount;
        }
        if (normalizedStatus === 'failed' && existing.status !== 'failed') {
          existing.errorMessage = s.error || s.details || existing.errorMessage;
        }
      } else {
        map.set(key, {
          id: s.id,
          eventId: s.eventId,
          eventName: normalizeTikTokEventName(s.eventName || 'Event'),
          timestamp: s.timestamp,
          source: 'server',
          status: normalizedStatus,
          amount,
          currency:
            s.payloadSummary?.properties?.currency || s.payloadSummary?.currency || 'BDT',
          orderId: s.payloadSummary?.properties?.order_id || s.payloadSummary?.order_id,
          errorMessage: s.error || (normalizedStatus === 'failed' ? s.details : undefined),
          isTest: Boolean(s.testEventCode || s.eventId?.startsWith('tt_test_')),
        });
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }, [browserLogs, serverLogs, savedPixelValid]);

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

    for (const def of TIKTOK_EVENT_DEFINITIONS) {
      stats[def.tiktokName] = {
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

  // Catalog Feed Eligibility & Exclusions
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
      if (!p.name || !String(p.name).trim()) {
        reasonsBn.push('পণ্যের নাম দেওয়া নেই');
        reasonsEn.push('Missing product name');
      }
      if (!(Number(p.price) > 0)) {
        reasonsBn.push('দাম দেওয়া নেই');
        reasonsEn.push('Missing or zero price');
      }
      const hasImage = Boolean(
        (Array.isArray(p.images) && p.images.some((img) => img && String(img).trim())) ||
          (p.image && String(p.image).trim())
      );
      if (!hasImage) {
        reasonsBn.push('ছবি দেওয়া নেই');
        reasonsEn.push('Missing product image');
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

  // Catalog feed is served by the kenax-bd Worker (static hosting would
  // return the SPA HTML fallback for same-origin /api/... paths).
  const xmlFeedUrl = buildBackendApiUrl('/api/tiktok/catalog.xml');
  const jsonFeedUrl = buildBackendApiUrl('/api/tiktok/catalog.json');

  const handleCopyText = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // Activity Log History for this tab (Conditional Settings-Change History)
  const [tabActivityLogs, setTabActivityLogs] = useState<ActivityLog[]>([]);
  useEffect(() => {
    let mounted = true;
    getActivityLogsFromDB(60)
      .then((logs) => {
        if (!mounted) return;
        const matched = logs.filter(
          (l) =>
            l.module === 'tiktok-ads' ||
            (l as any).targetId === 'tiktok-ads' ||
            (l.action && l.action.toLowerCase().includes('tiktok ads'))
        );
        setTabActivityLogs(matched.slice(0, 8));
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [lastSavedAt]);

  // Smart Save Handler
  const handleSave = async () => {
    if (!isDirty || isSaving) return;

    if (!draftPixelIsEmpty && !draftPixelIsValid) {
      showNotice(
        t(
          'সঠিক TikTok Pixel ID দিন — এতে শুধু ইংরেজি অক্ষর ও সংখ্যা থাকবে (কোনো স্পেস ছাড়া)।',
          'Please enter a valid alphanumeric TikTok Pixel ID without spaces.'
        ),
        'error'
      );
      return;
    }

    setIsSaving(true);
    try {
      const cleanedTikTok: TikTokAdsSettings = {
        ...savedTikTok,
        ...draftTikTok,
        pixelId: draftPixelTrimmed,
        testEventCode: (draftTikTok.testEventCode || '').trim(),
        status: draftPixelIsValid ? 'connected' : 'not_configured',
      };
      delete (cleanedTikTok as any).eventsApiToken;

      const updatedSettings: SiteSettings = {
        ...siteSettings,
        advertiserSettings: {
          ...(siteSettings.advertiserSettings || {}),
          tiktok: cleanedTikTok,
        },
      };

      // Record changed fields without EVER logging any token value
      const changedFields: string[] = [];
      if (cleanedTikTok.pixelId !== savedTikTok.pixelId) {
        changedFields.push(
          cleanedTikTok.pixelId
            ? `Pixel ID (${cleanedTikTok.pixelId})`
            : 'Pixel ID মুছে ফেলা হয়েছে'
        );
      }
      if ((cleanedTikTok.testEventCode || '') !== (savedTikTok.testEventCode || '')) {
        changedFields.push('Test Event Code পরিবর্তন হয়েছে');
      }
      if (Boolean(cleanedTikTok.enabled) !== Boolean(savedTikTok.enabled)) {
        changedFields.push(
          cleanedTikTok.enabled ? 'মাস্টার ট্র্যাকিং চালু' : 'মাস্টার ট্র্যাকিং বন্ধ'
        );
      }
      if (
        Boolean(cleanedTikTok.enableAdvancedMatching) !==
        Boolean(savedTikTok.enableAdvancedMatching)
      ) {
        changedFields.push('Advanced Matching পরিবর্তন হয়েছে');
      }
      const sEv = savedTikTok.events || DEFAULT_TIKTOK_EVENTS;
      const cEv = cleanedTikTok.events || DEFAULT_TIKTOK_EVENTS;
      const evChanged = (
        Object.keys(DEFAULT_TIKTOK_EVENTS) as Array<keyof TikTokPixelEventToggles>
      ).some((k) => Boolean(sEv[k]) !== Boolean(cEv[k]));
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
          'TikTok Ads Settings Updated',
          'tiktok-ads',
          cleanedTikTok.pixelId || 'not_configured',
          changedFields.length > 0 ? changedFields.join(', ') : 'টিকটক অ্যাডস সেটিংস সেভ করা হয়েছে'
        );
      }

      if (isValidTikTokPixelIdFormat(cleanedTikTok.pixelId)) {
        if (!savedHasToken) {
          setActiveStep(2);
        } else {
          setActiveStep(3);
        }
      }

      showNotice(
        t('টিকটক অ্যাডস সেটিংস সেভ হয়েছে', 'TikTok Ads settings saved'),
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

  // Safe Owner Disconnect (behind double confirmation)
  const [disconnectStep, setDisconnectStep] = useState<0 | 1 | 2>(0);
  const handleConfirmDisconnect = async () => {
    setIsSaving(true);
    try {
      const clearedTikTok: TikTokAdsSettings = {
        ...savedTikTok,
        ...draftTikTok,
        pixelId: '',
        testEventCode: '',
        status: 'not_configured',
      };
      delete (clearedTikTok as any).eventsApiToken;
      const updatedSettings: SiteSettings = {
        ...siteSettings,
        advertiserSettings: {
          ...(siteSettings.advertiserSettings || {}),
          tiktok: clearedTikTok,
        },
      };
      await onUpdateSettings(updatedSettings);
      setDraftTikTok(clearedTikTok);
      setDisconnectStep(0);
      setActiveStep(1);
      const nowIso = new Date().toISOString();
      setLastSavedAt(nowIso);
      if (onRecordAudit) {
        onRecordAudit(
          'TikTok Ads Disconnected',
          'tiktok-ads',
          'disconnected',
          'Pixel ID ও টোকেন সংযোগ বিচ্ছিন্ন করা হয়েছে'
        );
      }
      showNotice(
        t(
          'টিকটক পিক্সেল ও Events API সংযোগ বিচ্ছিন্ন করা হয়েছে',
          'TikTok Pixel and Events API disconnected'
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
    eventName: 'PageView' | 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'CompletePayment'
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
        content_id: firstProduct?.id || 'TT-TEST-SKU-01',
        content_name: firstProduct?.name || 'KenaX Test Product',
        content_type: 'product',
        value: Number(firstProduct?.price) || 1450,
        currency: 'BDT',
      };
      if (eventName === 'CompletePayment') {
        payload.order_id = `TT-TEST-${Date.now().toString().slice(-5)}`;
      }

      const res = await sendManualTikTokTestEvent(eventName, payload, siteSettings);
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
            `${eventName} ব্রাউজার টেস্ট রেকর্ড হয়েছে (${res.message})`,
            `${eventName} test recorded (${res.message})`
          ),
          'success'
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

  // Campaign Table Filtering (Shared UTM capture + test-order exclusion toggle)
  const [excludeTestOrders, setExcludeTestOrders] = useState<boolean>(true);
  const deduplicatedAllOrders = useMemo(() => deduplicateOrdersById(orders || []), [orders]);
  const detectedTestOrdersCount = useMemo(
    () => deduplicatedAllOrders.filter((o) => isTestOrderRecord(o)).length,
    [deduplicatedAllOrders]
  );
  const ordersAfterTestFilter = useMemo(() => {
    if (!excludeTestOrders) return deduplicatedAllOrders;
    return deduplicatedAllOrders.filter((o) => !isTestOrderRecord(o));
  }, [deduplicatedAllOrders, excludeTestOrders]);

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

  // CSV Export for Event Log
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
          ? 'Browser + Server Events API'
          : l.source === 'server'
          ? 'Server Events API'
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
    link.download = `kenax-tiktok-events-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const filteredEventLogs = useMemo(() => {
    if (selectedEventFilter === 'ALL') return unifiedLogs;
    return unifiedLogs.filter((l) => l.eventName === selectedEventFilter);
  }, [unifiedLogs, selectedEventFilter]);

  // ONE-LINE HEALTH SENTENCE at top of Simple mode
  const simpleHealthBanner = useMemo(() => {
    if (!savedPixelValid) {
      return {
        tone: 'red' as const,
        text: t(
          'এখনো পিক্সেল সংযুক্ত করা হয়নি — নিচের ১ নম্বর ধাপে আপনার TikTok Pixel ID বসিয়ে সেভ করুন।',
          'Pixel is not connected yet — enter your TikTok Pixel ID in Step 1 below and save.'
        ),
      };
    }
    if (!savedTikTok.enabled) {
      return {
        tone: 'amber' as const,
        text: t(
          'ট্র্যাকিং বন্ধ আছে — টিকটকের কাছে ইভেন্ট পাঠাতে নিচের ট্র্যাকিং সুইচটি চালু করুন।',
          'Tracking is turned off — turn on the master tracking switch below to send events.'
        ),
      };
    }
    if (!savedHasToken) {
      return {
        tone: 'amber' as const,
        text: t(
          'একটা ধাপ বাকি আছে: Events API টোকেন (সার্ভার থেকে অর্ডার ভেরিফাই করতে ২ নম্বর ধাপে টোকেন দিন)।',
          'One step remaining: add your Events API token in Step 2 for server order verification.'
        ),
      };
    }
    if (unifiedLogs.length === 0) {
      return {
        tone: 'amber' as const,
        text: t(
          'পিক্সেল ও Events API টোকেন বসানো হয়েছে — এবার ৩ নম্বর ধাপে একটি টেস্ট ইভেন্ট পাঠিয়ে যাচাই করুন।',
          'Pixel and Events API token are saved — now send a test event in Step 3 to verify.'
        ),
      };
    }
    return {
      tone: 'green' as const,
      text: t(
        'সব ঠিকঠাক চলছে — ব্রাউজার পিক্সেল ও সার্ভার Events API সক্রিয় আছে।',
        'Everything is working properly — Browser Pixel and Server Events API are active.'
      ),
    };
  }, [savedPixelValid, savedTikTok.enabled, savedHasToken, unifiedLogs.length, isBn]);

  const isPixelInstalledOnStorefront = Boolean(savedTikTok.enabled && savedPixelValid);
  const browserPixelConnected = Boolean(savedTikTok.enabled && savedPixelValid);
  const serverEventsApiConnected = Boolean(
    savedTikTok.enabled && savedPixelValid && savedHasToken
  );

  return (
    <div className="min-h-full bg-[#F8FAFC] text-slate-900 -m-3 sm:-m-6 p-4 sm:p-6 lg:p-8 pb-24 sm:pb-12">
      <div className="mx-auto max-w-[1160px] space-y-6">
        <div className="flex items-center justify-between border-b border-slate-200">
          <nav
            role="tablist"
            aria-label={t('টিকটক অ্যাডস', 'TikTok Ads')}
            className="flex items-center gap-6 -mb-px"
          >
            {(
              [
                { id: 'overview', label: t('ওভারভিউ', 'Overview') },
                { id: 'setup', label: t('সেটআপ ও ইভেন্ট', 'Setup & Events') },
              ] as const
            ).map((tab) => {
              const active = tiktokSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTiktokSubTab(tab.id)}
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
        </div>

        {tiktokSubTab === 'overview' && (
          <AdsPlatformOverviewSection
            platform="tiktok"
            products={products}
            landingPages={landingPages}
            isBn={isBn}
          />
        )}

        <div className={tiktokSubTab === 'setup' ? 'space-y-6' : 'hidden'}>
        {/* TOP BAR: Page Heading (H1) + Simple/Advanced Switch + Smart Save Button */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between bg-white border border-slate-200/80 rounded-2xl p-4 sm:px-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F766E]/10 text-[#0F766E]">
              <Megaphone className="h-5 w-5" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              {t('টিকটক অ্যাডস', 'TikTok Ads')}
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

            {/* Desktop Smart Save Button (Deep Teal pill) */}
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

        {/* ONE-LINE HEALTH SENTENCE (Simple Mode Only) */}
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
            SECTION 1: সংযোগ (CONNECTING MADE EASY — ONE CARD)
           =================================================================== */}
        <section
          ref={connectSectionRef}
          className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-5"
        >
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

          {/* Connection Summary + Two Evidence Chips + Proof-of-Life + Storefront Pixel Check */}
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
                {t('Events API টোকেন:', 'Events API Token:')}{' '}
                <strong className={savedHasToken ? 'text-emerald-800' : 'text-amber-800'}>
                  {savedHasToken
                    ? t('সংযুক্ত', 'Connected')
                    : t('সেট করা নেই', 'Not set')}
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

            {/* Two evidence chips + Simple glanceable checks */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold border ${
                  browserPixelConnected
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    browserPixelConnected ? 'bg-emerald-600' : 'bg-rose-600'
                  }`}
                />
                {browserPixelConnected
                  ? t('ব্রাউজার পিক্সেল: সংযুক্ত', 'Browser Pixel: Connected')
                  : t('ব্রাউজার পিক্সেল: সেট করা নেই', 'Browser Pixel: Not set')}
              </span>

              <span
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold border ${
                  serverEventsApiConnected
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    serverEventsApiConnected ? 'bg-emerald-600' : 'bg-[#F2A007]'
                  }`}
                />
                {serverEventsApiConnected
                  ? t('সার্ভার Events API: সংযুক্ত', 'Server Events API: Connected')
                  : t('সার্ভার Events API: সেট করা নেই', 'Server Events API: Not set')}
              </span>

              {/* Storefront Pixel Check in Simple */}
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

              {/* Proof-of-Life Line in Simple */}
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
            </div>
          </div>

          {/* THREE-STEP CONNECT GUIDE (one step open at a time) */}
          <div className="space-y-3">
            {/* STEP 1: ১. Pixel ID বসান */}
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              {activeStep !== 1 && savedPixelValid ? (
                <div className="flex items-center justify-between gap-3 bg-emerald-50/50 px-4 py-3">
                  <div className="flex items-center gap-2.5 text-sm font-semibold text-emerald-900">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                    <span>
                      {t('১. Pixel ID বসান', '1. Enter Pixel ID')} —{' '}
                      <span className="font-mono">{savedPixelTrimmed}</span>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveStep(1)}
                    className="min-h-[38px] px-3 py-1 rounded-lg text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E]/10 cursor-pointer"
                  >
                    {t('পরিবর্তন', 'Edit')}
                  </button>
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
                      href="https://ads.tiktok.com/i18n/events_manager"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#0F766E]/30 bg-[#0F766E]/5 px-3.5 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E]/10"
                    >
                      <span>{t('TikTok Events Manager খুলুন', 'Open TikTok Events Manager')}</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  <div className="space-y-1.5">
                    <div className="relative">
                      <input
                        type="text"
                        value={draftTikTok.pixelId || ''}
                        onChange={(e) =>
                          setDraftTikTok((prev) => ({ ...prev, pixelId: e.target.value }))
                        }
                        placeholder={t(
                          'TikTok Pixel ID লিখুন (অক্ষর ও সংখ্যা, স্পেস ছাড়া)',
                          'Enter TikTok Pixel ID (alphanumeric, no spaces)'
                        )}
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
                          'TikTok Pixel ID-তে শুধু ইংরেজি অক্ষর ও সংখ্যা থাকবে (৮–৩২ অক্ষর, কোনো স্পেস ছাড়া)।',
                          'TikTok Pixel ID must be 8–32 alphanumeric characters without spaces.'
                        )}
                      </p>
                    )}

                    <p className="text-xs text-slate-600">
                      {t(
                        'TikTok Ads Manager → Tools → Events → Web Events থেকে আপনার পিক্সেলের আইডিটি পাবেন।',
                        'Find your Pixel ID in TikTok Ads Manager → Tools → Events → Web Events.'
                      )}
                    </p>
                  </div>

                  {draftPixelIsValid && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => setActiveStep(2)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#0F766E]/10 px-4 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E]/20 cursor-pointer"
                      >
                        <span>{t('পরবর্তী ধাপ: Events API টোকেন', 'Next step: Events API Token')}</span>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* STEP 2: ২. Events API টোকেন দিন */}
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              {!savedPixelValid && !draftPixelIsValid ? (
                <div className="flex items-center justify-between gap-3 bg-slate-50 px-4 py-3 text-slate-500">
                  <div className="flex items-center gap-2.5 text-sm font-medium flex-wrap">
                    <Lock className="h-4 w-4 shrink-0 text-slate-400" />
                    <span>{t('২. Events API টোকেন দিন', '2. Add Events API Token')}</span>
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
                      {t(
                        '২. Events API টোকেন দিন — টোকেন সংযুক্ত আছে',
                        '2. Add Events API Token — Connected'
                      )}
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10.5px] font-bold">
                      {t('আবশ্যক', 'Required')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveStep(2)}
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
                    <span>{t('Events API টোকেন দিন', 'Add Events API Token')}</span>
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
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#0F766E] text-xs font-bold text-white">
                      {t('২', '2')}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900">
                      {t('Events API টোকেন দিন', 'Add Events API Token')}
                    </h3>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-[10.5px] font-bold">
                      {t('আবশ্যক', 'Required')}
                    </span>
                  </div>

                  {/* Server Vault Masked Status (Raw secret never enters browser UI) */}
                  <div className="rounded-xl border border-slate-200 bg-[#FFF9EC] p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                        <ShieldCheck className="h-4 w-4 text-[#0F766E] shrink-0" />
                        <span>
                          {vaultTikTokMeta.configured
                            ? t(
                                `সার্ভার ভল্টে সুরক্ষিত (${vaultTikTokMeta.last4 ? `••••${vaultTikTokMeta.last4}` : 'সংরক্ষিত'})`,
                                `Protected in Server Vault (${vaultTikTokMeta.last4 ? `••••${vaultTikTokMeta.last4}` : 'Saved'})`
                              )
                            : t('সার্ভার ভল্টে Events API টোকেন এখনো যুক্ত হয়নি', 'Events API token is not configured in Server Vault yet')}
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
                        'নিরাপত্তার জন্য Events API Access Token ব্রাউজারে দেখানো বা সংরক্ষণ করা হয় না। টোকেন যোগ বা বদলাতে SYSTEM → ইন্টিগ্রেশন ব্যবহার করুন।',
                        'For security, Events API Access Tokens are stored strictly in the server vault. Use SYSTEM → Integration to connect or rotate keys.'
                      )}
                    </p>
                  </div>

                  {/* Test Event Code field */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      {t(
                        'Test Event Code (ঐচ্ছিক — টেস্ট করার জন্য)',
                        'Test Event Code (Optional — for testing)'
                      )}
                    </label>
                    <input
                      type="text"
                      value={draftTikTok.testEventCode || ''}
                      onChange={(e) =>
                        setDraftTikTok((prev) => ({
                          ...prev,
                          testEventCode: e.target.value,
                        }))
                      }
                      placeholder={t('টেস্ট কোড লিখুন (যদি থাকে)', 'Enter test event code (if any)')}
                      className="w-full sm:max-w-xs min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-[#0F766E] focus:outline-none"
                    />
                    {uiMode === 'advanced' && (
                      <p className="text-xs text-slate-600">
                        {t(
                          'TikTok Events Manager → Test Events ট্যাবে টেস্ট কোডটি পাবেন। লাইভ বিজ্ঞাপন চালানোর সময় ঘরটি খালি রাখুন।',
                          'Found in TikTok Events Manager → Test Events tab. Leave empty during regular live campaigns.'
                        )}
                      </p>
                    )}
                  </div>

                  <div className="flex justify-end pt-1">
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

                    {/* Last Test Outcome read from the log */}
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
                      [
                        'PageView',
                        'ViewContent',
                        'AddToCart',
                        'InitiateCheckout',
                        'CompletePayment',
                      ] as const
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
                        <span>{t(`${evName} টেস্ট পাঠান`, `Test ${evName}`)}</span>
                      </button>
                    ))}
                  </div>

                  {uiMode === 'advanced' && latestEvent && (
                    <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">
                      <span>
                        {t('উৎস:', 'Source:')}{' '}
                        <strong>
                          {latestEvent.source === 'both'
                            ? t('ব্রাউজার + সার্ভার Events API', 'Browser + Server Events API')
                            : latestEvent.source === 'server'
                            ? t('সার্ভার Events API', 'Server Events API')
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

          {/* SAFE OWNER DISCONNECT — Advanced Mode Only, behind double confirmation */}
          {uiMode === 'advanced' && (savedPixelValid || savedHasToken) && (
            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              {disconnectStep === 0 && (
                <button
                  type="button"
                  onClick={() => setDisconnectStep(1)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{t('সংযোগ বিচ্ছিন্ন করুন', 'Disconnect Pixel & Events API')}</span>
                </button>
              )}

              {disconnectStep === 1 && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 border border-[#F2A007]/40 px-3.5 py-2.5 text-xs text-amber-950 w-full justify-between">
                  <span>
                    {t(
                      'সতর্কতা (ধাপ ১/২): সংযোগ বিচ্ছিন্ন করলে আপনার স্টোর থেকে টিকটকের কাছে সব ইভেন্ট ও ট্র্যাকিং পাঠানো বন্ধ হয়ে যাবে। আপনি কি এগোতে চান?',
                      'Warning (Step 1/2): Disconnecting will stop all event tracking to TikTok. Continue?'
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
                      'চূড়ান্ত নিশ্চিতকরণ (ধাপ ২/২): Pixel ID ও Events API টোকেন মুছে ফেলা হবে এবং ট্র্যাকিং তাৎক্ষণিক বন্ধ হবে। নিশ্চিত করুন:',
                      'Final Confirmation (Step 2/2): Pixel ID and Events API token will be cleared and tracking will stop immediately.'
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

          {/* LOCKED STATE NOTICE WHEN NO PIXEL ID IS SAVED */}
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
                {t('টিকটক ট্র্যাকিং চালু / বন্ধ', 'TikTok Tracking On / Off')}
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                {t(
                  'চালু থাকলে স্টোরের ভিজিট ও অর্ডারের তথ্য টিকটকের কাছে পাঠানো হবে।',
                  'When turned on, store visits and orders are sent to TikTok.'
                )}
              </p>
            </div>
            <ToggleSwitch
              checked={savedPixelValid && Boolean(draftTikTok.enabled)}
              disabled={!savedPixelValid}
              onChange={(next) =>
                setDraftTikTok((prev) => ({ ...prev, enabled: next }))
              }
              ariaLabel={t('টিকটক ট্র্যাকিং চালু বা বন্ধ', 'Toggle TikTok Tracking')}
            />
          </div>

          {/* 8 Individual Event Toggles + Advanced Matching (Shown in ADVANCED Mode Only) */}
          {uiMode === 'advanced' && (
            <div className="space-y-4">
              <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200/80 overflow-hidden">
                {TIKTOK_EVENT_DEFINITIONS.map((ev) => {
                  const isChecked =
                    savedPixelValid &&
                    Boolean((draftTikTok.events || DEFAULT_TIKTOK_EVENTS)[ev.key]);
                  const stat = perEventStats[ev.tiktokName] || {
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
                          {/* Everyday Bangla trigger label FIRST, English TikTok term beside it */}
                          <span className="text-sm font-bold text-slate-900">
                            {isBn ? ev.bnTrigger : ev.enTrigger}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                            {ev.tiktokName}
                          </span>

                          {/* CompletePayment "সার্ভার ভেরিফাইড" ONLY when a token is saved */}
                          {ev.key === 'purchase' && savedHasToken && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                              <ShieldCheck className="h-3 w-3" />
                              {t('সার্ভার ভেরিফাইড', 'Server Verified')}
                            </span>
                          )}

                          {/* Silent-Event Chip when toggle is ON and log count is 0 */}
                          {showSilentChip && (
                            <span className="inline-flex items-center rounded-md bg-amber-50 border border-[#F2A007]/40 px-2 py-0.5 text-xs font-medium text-amber-900">
                              {t('এখনো একটাও যায়নি', 'None sent yet')}
                            </span>
                          )}
                        </div>

                        {/* Per-event last-fired + Browser vs Server split (only when entries exist) */}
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
                            setDraftTikTok((prev) => ({
                              ...prev,
                              events: {
                                ...(prev.events || DEFAULT_TIKTOK_EVENTS),
                                [ev.key]: next,
                              },
                            }))
                          }
                          ariaLabel={`${ev.tiktokName} toggle`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Advanced Matching Toggle Row with Truthful Full-Sentence Help Line */}
              <div className="flex items-center justify-between gap-4 rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3.5">
                <div className="space-y-1">
                  <div className="text-sm font-bold text-slate-900">
                    {t('অ্যাডভান্সড ম্যাচিং', 'Advanced Matching')}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {t(
                      'অর্ডার ও সার্ভার Events API ইভেন্ট পাঠানোর সময় কাস্টমারের মোবাইল নম্বর (8801XXXXXXXXX ফরম্যাটে) ও ইমেইল নিরাপদ SHA-256 হ্যাশ আকারে এবং ttclid ক্লিক আইডি টিকটকের কাছে পাঠানো হয়, যা অর্ডারের সাথে বিজ্ঞাপনের মিল খুঁজতে সাহায্য করে।',
                      'When sending order and Server Events API payloads, customer phone (normalized to 8801XXXXXXXXX) and email are hashed with SHA-256 along with ttclid to help TikTok match orders to ads.'
                    )}
                  </p>
                </div>
                <ToggleSwitch
                  checked={savedPixelValid && Boolean(draftTikTok.enableAdvancedMatching)}
                  disabled={!savedPixelValid}
                  onChange={(next) =>
                    setDraftTikTok((prev) => ({
                      ...prev,
                      enableAdvancedMatching: next,
                    }))
                  }
                  ariaLabel={t('অ্যাডভান্সড ম্যাচিং চালু বা বন্ধ', 'Toggle Advanced Matching')}
                />
              </div>
            </div>
          )}
        </section>

        {/* ===================================================================
            SECTION 3: ক্যাটালগ ফিড ও ইভেন্ট লগ
           =================================================================== */}
        <section className="space-y-6">
          {/* ক্যাটালগ ফিড */}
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

              {/* ONE stat line: ফিডে পণ্য: Nটি + muted-amber exclusion note */}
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

            {/* XML & JSON Feed URLs with copy confirmation "কপি হয়েছে" */}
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

            {/* Functional Catalog Setup Instructions (no fake auto-sync claims) */}
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 text-xs text-slate-700 space-y-1.5">
              <div className="font-bold text-slate-900">
                {t(
                  'TikTok Ads Manager-এ ক্যাটালগ ফিড যুক্ত করার নিয়ম:',
                  'How to add this feed in TikTok Ads Manager:'
                )}
              </div>
              <ol className="list-decimal list-inside space-y-1 text-slate-700">
                <li>
                  {t(
                    'TikTok Business Center → Assets → Catalogs → Create Catalog নির্বাচন করুন।',
                    'Go to TikTok Business Center → Assets → Catalogs → Create Catalog.'
                  )}
                </li>
                <li>
                  {t(
                    'Add Products → Data Feed Schedule-এ গিয়ে উপরের XML ফিড লিংকটি পেস্ট করুন।',
                    'Under Add Products → Data Feed Schedule, paste the XML Feed URL above.'
                  )}
                </li>
                <li>
                  {t(
                    'টিকটক যখনই এই লিংকটি কল করবে, স্টোরের বর্তমান পণ্য তালিকা থেকে সরাসরি ফিড তৈরি হবে।',
                    'Whenever TikTok fetches this URL, the feed is generated on demand from your current product catalog.'
                  )}
                </li>
              </ol>
            </div>

            {/* ADVANCED MODE ONLY: Excluded products list + Searchable Feed Preview List */}
            {uiMode === 'advanced' && (
              <div className="space-y-4 pt-2 border-t border-slate-100">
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

                {/* Searchable Feed Preview List */}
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

          {/* ONE CONTEXTUAL NEXT-ACTION BUTTON AT THE BOTTOM OF SIMPLE MODE */}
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
              1) THE EVENT LOG (ONE log + CSV Export)
              2) TIKTOK EVENTS CHART (events over time from THIS TAB'S OWN log only)
              3) CAMPAIGN TABLE (shared UTM capture)
              4) SETTINGS-CHANGE HISTORY (conditional)
              5) "শব্দের মানে" GLOSSARY
             ================================================================= */}
          {uiMode === 'advanced' && (
            <>
              {/* 1) THE EVENT LOG */}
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
                        onClick={async () => {
                          clearEventLogs();
                          try {
                            await fetch(buildBackendApiUrl('/api/tiktok/logs'), { method: 'DELETE' });
                            setServerLogs([]);
                          } catch {}
                          showNotice(
                            t('টিকটক ইভেন্ট লগ পরিষ্কার করা হয়েছে', 'TikTok event log cleared'),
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
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center text-sm text-slate-600">
                    {t(
                      'এখনো কোনো ইভেন্ট নেই — টেস্ট ইভেন্ট পাঠালে এখানে দেখা যাবে।',
                      'No events yet — send a test event in Step 3 above to see events here.'
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Per-event-type breakdown */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {TIKTOK_EVENT_DEFINITIONS.filter(
                        (d) => (perEventStats[d.tiktokName]?.total || 0) > 0
                      ).map((d) => {
                        const st = perEventStats[d.tiktokName];
                        return (
                          <div
                            key={d.key}
                            className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono text-xs font-bold text-slate-800">
                                {d.tiktokName}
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
                      {TIKTOK_EVENT_DEFINITIONS.map((d) => {
                        const count = perEventStats[d.tiktokName]?.total || 0;
                        if (count === 0) return null;
                        return (
                          <button
                            key={d.key}
                            type="button"
                            onClick={() => setSelectedEventFilter(d.tiktokName)}
                            className={`min-h-[36px] rounded-full px-3.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                              selectedEventFilter === d.tiktokName
                                ? 'bg-[#0F766E] text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {d.tiktokName} ({formatNumber(count, isBn)})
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
                                    ? t('ব্রাউজার + সার্ভার Events API', 'Browser + Server Events API')
                                    : log.source === 'server'
                                    ? t('সার্ভার Events API', 'Server Events API')
                                    : t('ব্রাউজার পিক্সেল', 'Browser Pixel')}
                                </span>

                                {log.eventName === 'CompletePayment' &&
                                  log.amount !== undefined &&
                                  log.amount > 0 && (
                                    <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-bold text-emerald-900">
                                      {formatBdt(log.amount, isBn)}
                                    </span>
                                  )}
                              </div>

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

              {/* 2) TIKTOK EVENTS CHART (Events over time from THIS TAB'S OWN log only) */}
              <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E]/10 text-[#0F766E]">
                    <BarChart3 className="h-4 w-4" />
                  </span>
                  <h2 className="text-lg font-bold text-slate-900">
                    {t('টিকটক ইভেন্ট চার্ট', 'TikTok Events Chart')}
                  </h2>
                </div>

                {unifiedLogs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center text-sm text-slate-600">
                    {t(
                      'এখনো কোনো ইভেন্ট নেই — উপরের ৩ নম্বর ধাপ থেকে টেস্ট ইভেন্ট পাঠালে এখানে দৈনিক ইভেন্ট গ্রাফ দেখা যাবে।',
                      'No events yet — send a test event in Step 3 above to view the daily events chart here.'
                    )}
                  </div>
                ) : (
                  <TikTokEventsOverTimeChart logs={unifiedLogs} isBn={isBn} />
                )}
              </div>

              {/* 3) CAMPAIGN TABLE (Shared UTM Capture) */}
              <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E]/10 text-[#0F766E]">
                      <Sparkles className="h-4 w-4" />
                    </span>
                    <h2 className="text-lg font-bold text-slate-900">
                      {t('ক্যাম্পেইন ট্র্যাকিং', 'Campaign Tracking')}
                    </h2>
                  </div>

                  {/* Test Orders Exclusion Toggle */}
                  <div className="flex items-center gap-3 self-end sm:self-center">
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

                <p className="text-xs text-slate-600 leading-relaxed">
                  {t(
                    "ক্যাম্পেইন চেনা যায় বিজ্ঞাপনের লিংকের চিহ্ন দিয়ে (utm_campaign) — লিংকে চিহ্ন না থাকলে 'অজানা' সারিতে যাবে। এটি আপনার দোকানের নিজস্ব ভিজিট ও অর্ডারের হিসাব (টিকটকের অ্যাড খরচ বা ROAS নয়)।",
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

              {/* 4) CONDITIONAL SETTINGS-CHANGE HISTORY */}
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
                        /[A-Za-z0-9_-]{24,}/g,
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

              {/* 5) "শব্দের মানে" GLOSSARY */}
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
                      'দোকানে বসানো ছোট্ট গোয়েন্দা — কাস্টমার ব্রাউজারে কোন পেজ দেখল বা কার্টে কী রাখল, তা টিকটককে জানায়।',
                      'A small browser tracker installed on your store that tells TikTok which pages visitors view and add to cart.'
                    )}
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                    <strong className="text-slate-900">Events API:</strong>{' '}
                    {t(
                      'ব্রাউজারে অ্যাড-ব্লকার থাকলেও আপনার সার্ভার থেকে সরাসরি টিকটকের কাছে অর্ডারের নিশ্চিত খবর পাঠানোর মাধ্যম।',
                      'Direct server-to-TikTok connection that reliably reports orders even when browser ad-blockers are active.'
                    )}
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                    <strong className="text-slate-900">{t('ক্যাটালগ ফিড:', 'Catalog Feed:')}</strong>{' '}
                    {t(
                      'আপনার দোকানের সব পণ্যের নাম, ছবি, দাম ও স্টকের অটোমেটিক তালিকা — যা দিয়ে টিকটক ভিডিও শপিং বিজ্ঞাপন দেখায়।',
                      'An automatic product list (title, image, price, stock) that TikTok uses to run Video Shopping and catalog ads.'
                    )}
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                    <strong className="text-slate-900">{t('ইভেন্ট:', 'Event:')}</strong>{' '}
                    {t(
                      'দোকানে কাস্টমারের একেকটি কাজ — যেমন পণ্য দেখা, কার্টে রাখা, বা অর্ডার সম্পন্ন করা।',
                      'A specific customer action in your store, such as viewing a product, adding to cart, or completing an order.'
                    )}
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                    <strong className="text-slate-900">{t('টেস্ট ইভেন্ট:', 'Test Event:')}</strong>{' '}
                    {t(
                      'আসল অর্ডার ছাড়াই সংযোগ ঠিকমতো কাজ করছে কি না তা TikTok Events Manager-এ পরীক্ষা করে দেখার সিগন্যাল।',
                      'A sample signal sent to TikTok Events Manager to verify your connection works without placing a real order.'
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
      </div>

      {/* MOBILE STICKY SMART SAVE BAR */}
      <div className={`${tiktokSubTab === 'setup' ? 'sm:hidden' : 'hidden'} fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 px-4 py-3 shadow-lg`}>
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
