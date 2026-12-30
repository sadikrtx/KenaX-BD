import React, { useState, useEffect, useMemo, useRef } from 'react';
import type {
  SiteSettings,
  Product,
  Order,
  UserRole,
  GoogleAdsSettings,
  GoogleAdsEventToggles,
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
  Sliders,
  ChevronRight,
  ChevronDown,
  ShieldCheck,
  Package,
  Tag,
  RefreshCw,
} from 'lucide-react';
import {
  subscribeToEventLogs,
  clearEventLogs,
  sendManualGoogleTestEvent,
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
import { buildBackendApiUrl } from '../../lib/appEnv.ts';
import { useLanguage } from '../../context/LanguageContext.tsx';
import { INTEGRATIONS_UPDATED_EVENT } from '../../lib/integrationsApiClient.ts';
import { resolveCanonicalIntegrationsHub } from '../../lib/notificationChannelsResolver.ts';

interface AdminGoogleAdsProps {
  siteSettings: SiteSettings;
  onUpdateSettings: (newSettings: Partial<SiteSettings> | SiteSettings) => Promise<void> | void;
  products?: Product[];
  orders?: Order[];
  landingPages?: LandingPageRecord[];
  currentRole?: UserRole;
  onRecordAudit?: (action: string, module: string, targetId: string, details: string) => void;
  onNavigateToIntegration?: () => void;
}

type UiMode = 'simple' | 'advanced';
type TestEventName = 'page_view' | 'view_item' | 'add_to_cart' | 'begin_checkout' | 'purchase';

interface NormalizedGoogleEvent {
  id: string;
  eventName: string;
  canonicalType: string;
  timestamp: string;
  parsedTimeMs: number | null;
  channel: string;
  status: 'sent' | 'simulated' | 'failed' | 'disabled';
  amount?: number;
  currency?: string;
  campaign?: string;
  utmSource?: string;
  utmMedium?: string;
  transactionId?: string;
  errorMessage?: string;
  isTest: boolean;
}

interface FeedProductDiagnostic {
  product: Product;
  eligible: boolean;
  reasonsBn: string[];
  reasonsEn: string[];
  inStock: boolean;
}

const UI_MODE_STORAGE_KEY = 'kenax_google_ads_ui_mode';

const DEFAULT_GOOGLE_EVENTS: GoogleAdsEventToggles = {
  pageView: true,
  viewItem: true,
  viewItemList: true,
  selectItem: true,
  search: true,
  addToCart: true,
  removeFromCart: true,
  beginCheckout: true,
  addPaymentInfo: true,
  purchase: true,
  signUp: true,
  generateLead: true,
};

const GA4_EVENT_DEFINITIONS: Array<{
  key: keyof GoogleAdsEventToggles;
  ga4Name: string;
  bnTrigger: string;
  enTrigger: string;
}> = [
  {
    key: 'pageView',
    ga4Name: 'page_view',
    bnTrigger: 'কেউ দোকানের পেজ খুললে',
    enTrigger: 'When anyone opens a store page',
  },
  {
    key: 'viewItem',
    ga4Name: 'view_item',
    bnTrigger: 'কেউ একটা পণ্য দেখলে',
    enTrigger: 'When anyone views a product',
  },
  {
    key: 'viewItemList',
    ga4Name: 'view_item_list',
    bnTrigger: 'কেউ পণ্যের তালিকা বা ক্যাটাগরি দেখলে',
    enTrigger: 'When anyone views a product list or category',
  },
  {
    key: 'selectItem',
    ga4Name: 'select_item',
    bnTrigger: 'কেউ তালিকা থেকে কোনো পণ্যে ক্লিক করলে',
    enTrigger: 'When anyone clicks a product in a list',
  },
  {
    key: 'search',
    ga4Name: 'search',
    bnTrigger: 'কেউ দোকানে কিছু খুঁজলে',
    enTrigger: 'When anyone searches in the store',
  },
  {
    key: 'addToCart',
    ga4Name: 'add_to_cart',
    bnTrigger: 'কেউ পণ্য কার্টে রাখলে',
    enTrigger: 'When anyone adds a product to cart',
  },
  {
    key: 'beginCheckout',
    ga4Name: 'begin_checkout',
    bnTrigger: 'কেউ কেনা শুরু করলে',
    enTrigger: 'When anyone starts checkout',
  },
  {
    key: 'purchase',
    ga4Name: 'purchase',
    bnTrigger: 'কেউ অর্ডার সম্পন্ন করলে',
    enTrigger: 'When anyone completes an order',
  },
  {
    key: 'signUp',
    ga4Name: 'sign_up',
    bnTrigger: 'কেউ অ্যাকাউন্ট খুললে',
    enTrigger: 'When anyone creates an account',
  },
  {
    key: 'generateLead',
    ga4Name: 'generate_lead',
    bnTrigger: 'কেউ আগ্রহ দেখালে — ফর্ম/যোগাযোগ',
    enTrigger: 'When anyone shows interest — form/contact',
  },
];

const GA4_REGEX = /^G-[A-Z0-9]+$/;
const ADS_REGEX = /^AW-\d+$/;
const GTM_REGEX = /^GTM-[A-Z0-9]+$/;

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const BN_MONTHS = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toBnDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function formatNum(value: number, isBn: boolean): string {
  const formatted = Math.round(value).toLocaleString('en-US');
  return isBn ? toBnDigits(formatted) : formatted;
}

function formatCurrency(value: number, isBn: boolean): string {
  return `৳${formatNum(value, isBn)}`;
}

function parseTimestampMs(ts?: string): number | null {
  if (!ts) return null;
  const parsed = Date.parse(ts);
  return Number.isNaN(parsed) ? null : parsed;
}

function formatDateTime(ts?: string | null, isBn: boolean = true): string {
  if (!ts) return isBn ? 'কখনো না' : 'Never';
  const ms = parseTimestampMs(ts);
  if (ms === null) return ts;
  const d = new Date(ms);
  const day = d.getDate();
  const month = isBn ? BN_MONTHS[d.getMonth()] : EN_MONTHS[d.getMonth()];
  const hours = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, '0');
  const h12 = hours % 12 || 12;
  const ampm = isBn ? (hours >= 12 ? 'অপরাহ্ণ' : 'পূর্বাহ্ণ') : hours >= 12 ? 'PM' : 'AM';
  const raw = `${day} ${month}, ${h12}:${mins} ${ampm}`;
  return isBn ? toBnDigits(raw) : raw;
}

function formatShortDay(isoDateKey: string, isBn: boolean): string {
  const parts = isoDateKey.split('-');
  if (parts.length !== 3) return isoDateKey;
  const monthIdx = Math.max(0, Math.min(11, Number(parts[1]) - 1));
  const day = Number(parts[2]);
  const label = `${day} ${isBn ? BN_MONTHS[monthIdx] : EN_MONTHS[monthIdx]}`;
  return isBn ? toBnDigits(label) : label;
}

function normalizeEventType(rawName: string): string {
  const cleaned = String(rawName || '')
    .replace(/^Test:\s*/i, '')
    .trim()
    .toLowerCase();
  if (cleaned === 'pageview' || cleaned === 'page_view') return 'page_view';
  if (cleaned === 'viewcontent' || cleaned === 'view_item') return 'view_item';
  if (cleaned === 'view_item_list') return 'view_item_list';
  if (cleaned === 'select_item') return 'select_item';
  if (cleaned === 'search') return 'search';
  if (cleaned === 'addtocart' || cleaned === 'add_to_cart') return 'add_to_cart';
  if (cleaned === 'initiatecheckout' || cleaned === 'begin_checkout') return 'begin_checkout';
  if (cleaned === 'purchase' || cleaned === 'completepayment' || cleaned === 'conversion') return 'purchase';
  if (cleaned === 'completeregistration' || cleaned === 'sign_up') return 'sign_up';
  if (cleaned === 'contact' || cleaned === 'generate_lead' || cleaned === 'lead') return 'generate_lead';
  return cleaned || 'other';
}

function extractSavedGoogleSettings(siteSettings: SiteSettings): GoogleAdsSettings {
  const g = siteSettings?.advertiserSettings?.google;
  return {
    ...(g || {}),
    enabled: g?.enabled ?? true,
    ga4MeasurementId: g?.ga4MeasurementId ?? '',
    googleAdsConversionId: g?.googleAdsConversionId ?? '',
    gtmContainerId: g?.gtmContainerId ?? '',
    googleAdsPurchaseLabel: g?.googleAdsPurchaseLabel ?? '',
    googleAdsBeginCheckoutLabel: g?.googleAdsBeginCheckoutLabel ?? '',
    googleAdsAddToCartLabel: g?.googleAdsAddToCartLabel ?? '',
    googleAdsViewItemLabel: g?.googleAdsViewItemLabel ?? '',
    enableEnhancedConversions: g?.enableEnhancedConversions ?? true,
    enableEnhancedEcommerce: g?.enableEnhancedEcommerce ?? true,
    events: {
      ...DEFAULT_GOOGLE_EVENTS,
      ...(g?.events || {}),
    },
  };
}

function readInitialMode(): UiMode {
  try {
    const saved = localStorage.getItem(UI_MODE_STORAGE_KEY);
    if (saved === 'simple' || saved === 'advanced') return saved;
  } catch {}
  return 'simple';
}

interface ToggleSwitchProps {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  disabled = false,
  onChange,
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
      className={`relative inline-flex h-11 w-14 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] focus-visible:ring-offset-2 transition-opacity ${
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
      }`}
    >
      <span
        className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-150 ${
          checked ? 'bg-[#0F766E]' : 'bg-slate-300'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-150 ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
};

const CHART_SERIES_COLORS: Record<string, string> = {
  purchase: '#0F766E',
  begin_checkout: '#14B8A6',
  add_to_cart: '#F2A007',
  view_item: '#2563EB',
  page_view: '#64748B',
  search: '#7C3AED',
  other: '#94A3B8',
};

export const AdminGoogleAds: React.FC<AdminGoogleAdsProps> = ({
  siteSettings,
  onUpdateSettings,
  products = [],
  orders = [],
  landingPages = [],
  currentRole,
  onRecordAudit,
  onNavigateToIntegration,
}) => {
  const { language } = useLanguage();
  const isBn = language !== 'en';
  const [googleSubTab, setGoogleSubTab] = useState<'overview' | 'setup'>('overview');

  const savedGoogle = useMemo(() => extractSavedGoogleSettings(siteSettings), [siteSettings]);

  const [mode, setMode] = useState<UiMode>(() => readInitialMode());
  const [draft, setDraft] = useState<GoogleAdsSettings>(() => savedGoogle);
  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [hubGoogleMeta, setHubGoogleMeta] = useState<{ status: string; disconnected: boolean } | null>(null);

  // Connect Guide accordion step (1, 2, or 3)
  const [openStep, setOpenStep] = useState<1 | 2 | 3>(() => {
    if (!savedGoogle.ga4MeasurementId?.trim()) return 1;
    if (!savedGoogle.googleAdsConversionId?.trim() || !savedGoogle.googleAdsPurchaseLabel?.trim()) return 2;
    return 3;
  });

  // Event logs from client-side pixelTracker
  const [rawBrowserLogs, setRawBrowserLogs] = useState<TrackedEventLog[]>([]);
  const [testingEvent, setTestingEvent] = useState<TestEventName | null>(null);
  const [testNotice, setTestNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [logTypeFilter, setLogTypeFilter] = useState<string>('all');
  const [confirmClearLog, setConfirmClearLog] = useState(false);

  // Feed UI state
  const [copiedUrlKey, setCopiedUrlKey] = useState<'xml' | 'json' | null>(null);
  const [feedSearch, setFeedSearch] = useState('');
  const [showExcludedList, setShowExcludedList] = useState(false);
  const [feedProbe, setFeedProbe] = useState<'idle' | 'checking' | 'ready' | 'unavailable'>('idle');

  // Campaign table state (C1, C2, C3)
  const [excludeTestOrders, setExcludeTestOrders] = useState(true);
  const [campaignSearch, setCampaignSearch] = useState('');
  const [selectedCampaignChip, setSelectedCampaignChip] = useState<string>('all');

  // Activity log (conditional)
  const [auditEntries, setAuditEntries] = useState<ActivityLog[]>([]);

  // Safe owner disconnect (double confirmation)
  const [disconnectStage, setDisconnectStage] = useState<0 | 1 | 2>(0);
  const [isDisconnecting, setIsDisconnecting] = useState(false);

  // Section refs for smooth navigation
  const connectGuideRef = useRef<HTMLDivElement | null>(null);
  const eventLogRef = useRef<HTMLDivElement | null>(null);
  const feedDetailRef = useRef<HTMLDivElement | null>(null);

  // Sync draft when saved settings change externally
  useEffect(() => {
    setDraft(savedGoogle);
  }, [savedGoogle]);

  // Persist UI mode preference per browser
  const handleModeChange = (next: UiMode) => {
    setMode(next);
    try {
      localStorage.setItem(UI_MODE_STORAGE_KEY, next);
    } catch {}
  };

  // Subscribe to client-side event logs
  useEffect(() => {
    const unsubscribe = subscribeToEventLogs((logs) => {
      setRawBrowserLogs(logs);
    });
    return () => {
      unsubscribe();
    };
  }, []);

  // Sync Integration Hub status for google_ads
  useEffect(() => {
    let active = true;
    const loadHub = async () => {
      try {
        const res = await resolveCanonicalIntegrationsHub();
        if (!active || !Array.isArray(res?.integrations)) return;
        const item = res.integrations.find((x) => x.id === 'google_ads');
        if (item) {
          setHubGoogleMeta((prev) => {
            // Transient not_connected must not downgrade known-connected.
            if (prev?.status === 'connected' && !prev.disconnected && item.status !== 'connected' && !item.disconnected && item.status !== 'disconnected') return prev;
            return { status: item.status, disconnected: item.disconnected };
          });
        }
      } catch {
        // Silent for non-super-admin or offline sessions
      }
    };
    loadHub();
    const handleSync = () => loadHub();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, handleSync);
    return () => {
      active = false;
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, handleSync);
    };
  }, []);

  // Load Activity Log entries for Google Ads (conditional display)
  useEffect(() => {
    let active = true;
    getActivityLogsFromDB()
      .then((logs) => {
        if (!active || !Array.isArray(logs)) return;
        const filtered = logs.filter((entry) => {
          const mod = String(entry.module || '').toLowerCase();
          const tgt = String(entry.targetId || '').toLowerCase();
          const act = String(entry.action || '').toLowerCase();
          return (
            mod === 'google-ads' ||
            tgt === 'google-ads' ||
            act.includes('google ads') ||
            act.includes('ga4')
          );
        });
        setAuditEntries(filtered.slice(0, 12));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [lastSavedAt]);

  // Probe the JSON Merchant feed endpoint passively to verify real XML/JSON vs SPA HTML fallback
  const verifyFeedAvailability = async () => {
    setFeedProbe('checking');
    try {
      const res = await fetch(buildBackendApiUrl('/api/google/merchant.json'), {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (data && data.platform === 'google_merchant' && Array.isArray(data.products)) {
          setFeedProbe('ready');
          return;
        }
      }
      setFeedProbe('unavailable');
    } catch {
      setFeedProbe('unavailable');
    }
  };

  useEffect(() => {
    verifyFeedAvailability();
  }, []);

  // Compute dirty state by comparing draft against savedGoogle
  const isDirty = useMemo(() => {
    if ((draft.enabled ?? true) !== (savedGoogle.enabled ?? true)) return true;
    if ((draft.ga4MeasurementId ?? '') !== (savedGoogle.ga4MeasurementId ?? '')) return true;
    if ((draft.googleAdsConversionId ?? '') !== (savedGoogle.googleAdsConversionId ?? '')) return true;
    if ((draft.gtmContainerId ?? '') !== (savedGoogle.gtmContainerId ?? '')) return true;
    if ((draft.googleAdsPurchaseLabel ?? '') !== (savedGoogle.googleAdsPurchaseLabel ?? '')) return true;
    if ((draft.googleAdsBeginCheckoutLabel ?? '') !== (savedGoogle.googleAdsBeginCheckoutLabel ?? '')) return true;
    if ((draft.googleAdsAddToCartLabel ?? '') !== (savedGoogle.googleAdsAddToCartLabel ?? '')) return true;
    if ((draft.googleAdsViewItemLabel ?? '') !== (savedGoogle.googleAdsViewItemLabel ?? '')) return true;
    if ((draft.enableEnhancedConversions ?? true) !== (savedGoogle.enableEnhancedConversions ?? true)) return true;
    if ((draft.enableEnhancedEcommerce ?? true) !== (savedGoogle.enableEnhancedEcommerce ?? true)) return true;
    const draftEvents = { ...DEFAULT_GOOGLE_EVENTS, ...(draft.events || {}) };
    const savedEvents = { ...DEFAULT_GOOGLE_EVENTS, ...(savedGoogle.events || {}) };
    for (const def of GA4_EVENT_DEFINITIONS) {
      if (Boolean(draftEvents[def.key]) !== Boolean(savedEvents[def.key])) return true;
    }
    return false;
  }, [draft, savedGoogle]);

  // Saved connection facts (single source of truth for status)
  const savedGa4Id = (savedGoogle.ga4MeasurementId || '').trim();
  const savedAdsId = (savedGoogle.googleAdsConversionId || '').trim();
  const savedGtmId = (savedGoogle.gtmContainerId || '').trim();
  const savedPurchaseLabel = (savedGoogle.googleAdsPurchaseLabel || '').trim();

  const savedEnabled = savedGoogle.enabled ?? true;
  const savedHasGa4 = Boolean(savedGa4Id);
  const savedHasAdsId = Boolean(savedAdsId);
  const savedHasGtm = Boolean(savedGtmId);
  const savedHasAnyId = savedHasGa4 || savedHasAdsId || savedHasGtm;
  const savedHasFullAdsConversion = savedHasAdsId && Boolean(savedPurchaseLabel);

  // Genuine partial state: GA4 is connected, or Ads ID is entered without Purchase label
  const isPartialSetup =
    (savedHasGa4 && !savedHasFullAdsConversion) ||
    (savedHasAdsId && !savedPurchaseLabel);

  // G1 Double-Tag Warning: pixelTracker.ts loads BOTH gtm.js AND gtag/js simultaneously when both are saved
  // Hub strip must agree with this page: saved GA4 + Ads conversion = Connected
  // even if a summary read has not caught up; checking until hub result lands.
  const localGoogleStatus = !savedHasAnyId
    ? 'not_connected'
    : savedEnabled && savedHasGa4 && savedHasFullAdsConversion
      ? 'connected'
      : 'partial';
  const effectiveHubStatus = hubGoogleMeta?.disconnected || hubGoogleMeta?.status === 'disconnected'
    ? 'disconnected'
    : localGoogleStatus === 'connected' || hubGoogleMeta?.status === 'connected'
      ? 'connected'
      : !hubGoogleMeta && localGoogleStatus === 'not_connected'
        ? 'checking'
        : localGoogleStatus === 'partial' || hubGoogleMeta?.status === 'partial'
          ? 'partial'
          : 'not_connected';
  const hasDoubleTagRisk = savedHasGtm && (savedHasGa4 || savedHasAdsId);
  const draftDoubleTagRisk =
    Boolean((draft.gtmContainerId || '').trim()) &&
    (Boolean((draft.ga4MeasurementId || '').trim()) || Boolean((draft.googleAdsConversionId || '').trim()));

  // Enhanced Conversions active pill condition: ONLY when Ads ID + Purchase label + toggle + master enabled are all saved
  const isEnhancedConversionsTrulyActive =
    savedEnabled && savedHasFullAdsConversion && Boolean(savedGoogle.enableEnhancedConversions);

  // What is missing for Ads conversion?
  const missingAdsPartsBn = useMemo(() => {
    const missing: string[] = [];
    if (!savedHasAdsId) missing.push('Google Ads কনভার্সন আইডি (AW-…)');
    if (!savedPurchaseLabel) missing.push('Purchase লেবেল');
    return missing;
  }, [savedHasAdsId, savedPurchaseLabel]);

  const missingAdsPartsEn = useMemo(() => {
    const missing: string[] = [];
    if (!savedHasAdsId) missing.push('Google Ads Conversion ID (AW-…)');
    if (!savedPurchaseLabel) missing.push('Purchase Label');
    return missing;
  }, [savedHasAdsId, savedPurchaseLabel]);

  // Normalize Google events from client-side log (ONLY strictly Google events, and only when configured)
  const googleEvents = useMemo<NormalizedGoogleEvent[]>(() => {
    if (!savedHasAnyId) return [];
    return rawBrowserLogs
      .filter((ev) => ev.platform === 'google')
      .map((ev) => {
        const payload = ev.payload || {};
        const rawVal = payload.value ?? payload.amount;
        const numericVal = typeof rawVal === 'number' ? rawVal : Number(rawVal);
        const hasAmount = Number.isFinite(numericVal) && numericVal > 0;
        const isTest =
          Boolean(payload.isTest) ||
          String(ev.eventName || '').toLowerCase().startsWith('test:') ||
          String(ev.channel || '').toLowerCase().includes('test');
        const campaignVal =
          typeof payload.utm_campaign === 'string' && payload.utm_campaign.trim() && payload.utm_campaign !== 'none'
            ? payload.utm_campaign.trim()
            : undefined;
        return {
          id: ev.id,
          eventName: ev.eventName,
          canonicalType: normalizeEventType(ev.eventName),
          timestamp: ev.timestamp,
          parsedTimeMs: parseTimestampMs(ev.timestamp),
          channel: ev.channel || 'gtag.js',
          status: ev.status,
          amount: hasAmount ? numericVal : undefined,
          currency: payload.currency || 'BDT',
          campaign: campaignVal,
          utmSource: typeof payload.utm_source === 'string' ? payload.utm_source : undefined,
          utmMedium: typeof payload.utm_medium === 'string' ? payload.utm_medium : undefined,
          transactionId: payload.transactionId || payload.transaction_id || payload.order_id || ev.eventId,
          errorMessage: ev.errorMessage,
          isTest,
        };
      });
  }, [rawBrowserLogs, savedHasAnyId]);

  // Last 7 days event count (Proof-of-Life)
  const last7DaysEventCount = useMemo(() => {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return googleEvents.filter((ev) => {
      if (ev.parsedTimeMs === null) return true;
      return ev.parsedTimeMs >= cutoff;
    }).length;
  }, [googleEvents]);

  const latestEvent = googleEvents[0] || null;
  const lastTestEvent = useMemo(() => googleEvents.find((ev) => ev.isTest) || null, [googleEvents]);

  // Per-event stats from log
  const eventStatsMap = useMemo(() => {
    const map: Record<string, { count: number; lastTimestamp: string | null }> = {};
    for (const ev of googleEvents) {
      const key = ev.canonicalType;
      if (!map[key]) {
        map[key] = { count: 0, lastTimestamp: ev.timestamp };
      }
      map[key].count += 1;
    }
    return map;
  }, [googleEvents]);

  // Storefront Tag Check (verifies app's own storefront tracking path & DOM script presence — never claims Google received anything)
  const storefrontTagStatus = useMemo(() => {
    const hasWindowGtag = typeof window !== 'undefined' && typeof window.gtag === 'function';
    const hasWindowDataLayer = typeof window !== 'undefined' && Array.isArray(window.dataLayer);
    const hasGtagScript =
      typeof document !== 'undefined' &&
      Boolean(document.querySelector('script[src*="googletagmanager.com/gtag/js"]'));
    const hasGtmScript =
      typeof document !== 'undefined' &&
      Boolean(document.querySelector('script[src*="googletagmanager.com/gtm.js"]'));

    if (!savedHasAnyId) {
      return {
        state: 'none' as const,
        labelBn: 'স্টোরে কোনো গুগল ট্যাগ বসানো নেই (আইডি খালি)',
        labelEn: 'No Google tag configured in storefront (IDs empty)',
      };
    }
    if (!savedEnabled) {
      return {
        state: 'paused' as const,
        labelBn: 'আইডি সেভ আছে, কিন্তু ট্র্যাকিং বন্ধ থাকায় স্টোরে ট্যাগ চলছে না',
        labelEn: 'ID saved, but storefront tag is paused while tracking is off',
      };
    }
    if (hasGtagScript || hasGtmScript || hasWindowGtag) {
      return {
        state: 'present' as const,
        labelBn: 'স্টোরের ট্র্যাকিং কোডে আপনার ট্যাগ বসানো আছে (গুগলে পৌঁছেছে কিনা DebugView-এ দেখুন)',
        labelEn: 'Tag is present in storefront tracking code (check DebugView to confirm Google receipt)',
      };
    }
    return {
      state: 'configured' as const,
      labelBn: `আইডি স্টোরফ্রন্ট সেটিংসে সংরক্ষিত আছে (${hasWindowDataLayer ? 'dataLayer প্রস্তুত' : 'পেজ রিলোডে লোড হবে'}) — গুগলে পৌঁছানো এখানে যাচাই হয় না`,
      labelEn: 'ID is saved in storefront config (loads on storefront page) — Google receipt is verified in DebugView',
    };
  }, [savedHasAnyId, savedEnabled]);

  // Product Feed diagnostics (from real product data)
  const feedDiagnostics = useMemo(() => {
    const items: FeedProductDiagnostic[] = (products || []).map((p) => {
      const reasonsBn: string[] = [];
      const reasonsEn: string[] = [];
      if ((p as any).isDeleted || (p as any).isHidden) {
        reasonsBn.push('লুকানো বা মুছে ফেলা পণ্য');
        reasonsEn.push('Hidden or deleted');
      }
      if (!p.name || !String(p.name).trim()) {
        reasonsBn.push('পণ্যের নাম নেই');
        reasonsEn.push('Missing title');
      }
      if (!(Number(p.price) > 0)) {
        reasonsBn.push('দাম ০ বা খালি');
        reasonsEn.push('Price is 0 or empty');
      }
      const hasImage = Boolean(
        (Array.isArray(p.images) && p.images.some((img) => img && String(img).trim())) ||
          ((p as any).image && String((p as any).image).trim())
      );
      if (!hasImage) {
        reasonsBn.push('কোনো ছবি নেই');
        reasonsEn.push('No product image');
      }
      const inStock =
        p.stockStatus !== 'out_of_stock' && (typeof p.stock !== 'number' || p.stock > 0);
      return {
        product: p,
        eligible: reasonsBn.length === 0,
        reasonsBn,
        reasonsEn,
        inStock,
      };
    });
    const eligible = items.filter((i) => i.eligible);
    const excluded = items.filter((i) => !i.eligible);
    return {
      total: items.length,
      eligible,
      excluded,
    };
  }, [products]);

  const filteredFeedPreview = useMemo(() => {
    const q = feedSearch.trim().toLowerCase();
    if (!q) return feedDiagnostics.eligible;
    return feedDiagnostics.eligible.filter((item) => {
      const name = String(item.product.name || '').toLowerCase();
      const cat = String(item.product.category || '').toLowerCase();
      const sku = String(item.product.sku || item.product.id || '').toLowerCase();
      return name.includes(q) || cat.includes(q) || sku.includes(q);
    });
  }, [feedDiagnostics.eligible, feedSearch]);

  // Feed URLs
  // Merchant feed is served by the kenax-bd Worker (static hosting would
  // return the SPA HTML fallback for same-origin /api/... paths).
  const merchantXmlUrl = buildBackendApiUrl('/api/google/merchant.xml');
  const merchantJsonUrl = buildBackendApiUrl('/api/google/merchant.json');

  const feedStatusText = useMemo(() => {
    if (feedProbe === 'ready' && feedDiagnostics.eligible.length > 0) {
      return { ready: true, bn: 'প্রস্তুত', en: 'Ready' };
    }
    if (feedProbe === 'checking') {
      return { ready: false, bn: 'যাচাই চলছে…', en: 'Checking…' };
    }
    return { ready: false, bn: 'তৈরি হয়নি', en: 'Not ready' };
  }, [feedProbe, feedDiagnostics.eligible.length]);

  // Daily Chart Data (strictly from THIS TAB's own Google event log)
  const dailyChartData = useMemo(() => {
    const dayMap: Record<string, { dateKey: string; total: number; byType: Record<string, number> }> = {};
    for (const ev of googleEvents) {
      const ms = ev.parsedTimeMs ?? Date.now();
      const d = new Date(ms);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!dayMap[key]) {
        dayMap[key] = { dateKey: key, total: 0, byType: {} };
      }
      dayMap[key].total += 1;
      const bucket = CHART_SERIES_COLORS[ev.canonicalType] ? ev.canonicalType : 'other';
      dayMap[key].byType[bucket] = (dayMap[key].byType[bucket] || 0) + 1;
    }
    return Object.values(dayMap)
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .slice(-14);
  }, [googleEvents]);

  const activeChartTypes = useMemo(() => {
    const set = new Set<string>();
    dailyChartData.forEach((d) => {
      Object.keys(d.byType).forEach((k) => set.add(k));
    });
    return Array.from(set);
  }, [dailyChartData]);

  // Event log breakdown & filtering
  const logTypeCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const ev of googleEvents) {
      counts[ev.canonicalType] = (counts[ev.canonicalType] || 0) + 1;
    }
    return counts;
  }, [googleEvents]);

  const filteredEventLogs = useMemo(() => {
    if (logTypeFilter === 'all') return googleEvents;
    return googleEvents.filter((ev) => ev.canonicalType === logTypeFilter);
  }, [googleEvents, logTypeFilter]);

  // Campaign Table + C1 Summary Cards + C2 Event Counts + C3 Filterable Table
  const campaignAnalytics = useMemo(() => {
    const dedupedOrders = deduplicateOrdersById(orders || []);
    let excludedTestCount = 0;

    const validOrders = dedupedOrders.filter((order) => {
      if (isCancelledOrSpamOrder(order) || isNonRevenueOrder(order)) return false;
      if (isTestOrderRecord(order)) {
        excludedTestCount += 1;
        if (excludeTestOrders) return false;
      }
      return true;
    });

    // Reusable shared visit capture from src/utils/attribution.ts
    const recordedVisits = getRecordedCampaignVisits();
    const hasAnyVisitCapture = recordedVisits.length > 0;

    type CampaignBucket = {
      key: string;
      name: string;
      isUnknown: boolean;
      visits: number;
      events: number;
      orders: number;
      revenue: number;
      products: Map<string, number>;
      sources: Set<string>;
    };

    const buckets = new Map<string, CampaignBucket>();
    const ensureBucket = (rawName: string | null, isUnknown = false): CampaignBucket => {
      const key = isUnknown ? '__unknown__' : rawName!.trim().toLowerCase();
      const existing = buckets.get(key);
      if (existing) return existing;
      const created: CampaignBucket = {
        key,
        name: isUnknown ? (isBn ? 'অজানা (চিহ্ন ছাড়া)' : 'Unknown (unmarked)') : rawName!.trim(),
        isUnknown,
        visits: 0,
        events: 0,
        orders: 0,
        revenue: 0,
        products: new Map<string, number>(),
        sources: new Set<string>(),
      };
      buckets.set(key, created);
      return created;
    };

    // Always include the honest unknown bucket
    ensureBucket(null, true);

    // 1. Visits from shared capture (Google-attributed or any UTM campaign that matches Google/general)
    recordedVisits.forEach((visit) => {
      const camp = (visit.campaign || '').trim();
      const src = String(visit.source || '').toLowerCase();
      // Include Google-marked visits (google / gads / youtube / shopping / cpc) or generic campaigns without competing platform source
      const isOtherPlatform =
        src.includes('facebook') || src === 'fb' || src.includes('instagram') || src.includes('tiktok');
      if (!camp || camp === 'none' || isOtherPlatform) return;
      const bucket = ensureBucket(camp, false);
      bucket.visits += 1;
      if (visit.source && visit.source !== 'direct') bucket.sources.add(visit.source);
    });

    // 2. C2 Per-campaign event counts from THIS TAB's Google event log (ONLY entries carrying utm_campaign)
    let hasAnyCampaignMarkedEvents = false;
    googleEvents.forEach((ev) => {
      if (ev.campaign) {
        hasAnyCampaignMarkedEvents = true;
        const bucket = ensureBucket(ev.campaign, false);
        bucket.events += 1;
        if (ev.utmSource) bucket.sources.add(ev.utmSource);
      } else {
        const unknownBucket = ensureBucket(null, true);
        unknownBucket.events += 1;
      }
    });

    // 3. Orders attributed by UTM campaign (filtering out explicitly Facebook/TikTok-only sources)
    validOrders.forEach((order) => {
      const attr = order.attribution;
      const rawCamp =
        attr?.lastTouch?.utm_campaign ||
        attr?.firstTouch?.utm_campaign ||
        '';
      const rawSrc = String(
        attr?.lastTouch?.utm_source ||
          attr?.firstTouch?.utm_source ||
          ''
      ).toLowerCase();
      const hasGclid = Boolean(
        attr?.gclid || attr?.gbraid || attr?.wbraid || attr?.lastTouch?.gclid || attr?.firstTouch?.gclid
      );
      const isOtherPlatform =
        !hasGclid &&
        (rawSrc.includes('facebook') || rawSrc === 'fb' || rawSrc.includes('instagram') || rawSrc.includes('tiktok'));

      if (isOtherPlatform) return;

      const campClean = rawCamp && rawCamp !== 'none' ? rawCamp.trim() : '';
      const isUnknown = !campClean;
      const bucket = ensureBucket(isUnknown ? null : campClean, isUnknown);
      bucket.orders += 1;
      bucket.revenue += getOrderSubtotalAmount(order);
      if (rawSrc && rawSrc !== 'direct') bucket.sources.add(rawSrc);

      (order.items || []).forEach((item) => {
        const prodName = (item.productName || item.name || '').trim();
        if (prodName) {
          bucket.products.set(prodName, (bucket.products.get(prodName) || 0) + (Number(item.quantity) || 1));
        }
      });
    });

    const namedRows = Array.from(buckets.values())
      .filter((b) => !b.isUnknown)
      .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders || b.events - a.events);

    const unknownRow = buckets.get('__unknown__')!;

    return {
      namedRows,
      unknownRow,
      excludedTestCount,
      hasAnyVisitCapture,
      hasAnyCampaignMarkedEvents,
    };
  }, [orders, excludeTestOrders, googleEvents, isBn]);

  // C3 Filtered campaign rows: unknown row stays visible under every filter except a single-campaign chip
  const filteredCampaignRows = useMemo(() => {
    const q = campaignSearch.trim().toLowerCase();
    const isSingleChip = selectedCampaignChip !== 'all';

    let named = campaignAnalytics.namedRows;
    if (isSingleChip) {
      named = named.filter((r) => r.key === selectedCampaignChip);
    }
    if (q) {
      named = named.filter((r) => r.name.toLowerCase().includes(q));
    }

    const rows = [...named];
    if (!isSingleChip) {
      rows.push(campaignAnalytics.unknownRow);
    }
    return rows;
  }, [campaignAnalytics, campaignSearch, selectedCampaignChip]);

  // Health sentence (ONE line at the very top of Simple)
  const healthSentence = useMemo(() => {
    if (!savedHasAnyId) {
      return {
        tone: 'neutral' as const,
        text: isBn
          ? 'এখনো গুগল ট্র্যাকিং যুক্ত করা হয়নি — শুরু করতে নিচের ১ নম্বর ধাপে GA4 আইডি দিন।'
          : 'Google tracking is not connected yet — enter your GA4 ID in Step 1 below.',
      };
    }
    if (!savedEnabled) {
      return {
        tone: 'warn' as const,
        text: isBn
          ? 'ট্র্যাকিং বন্ধ আছে — চালু না করা পর্যন্ত কোনো ইভেন্ট পাঠানো হবে না।'
          : 'Tracking is paused — no events will be sent until you turn it on.',
      };
    }
    if (hasDoubleTagRisk) {
      return {
        tone: 'warn' as const,
        text: isBn
          ? 'GTM ও সরাসরি ট্যাগ দুটোই চালু — একই ইভেন্ট দুইবার যেতে পারে।'
          : 'Both GTM and direct tag are active — the same event may be counted twice.',
      };
    }
    if (isPartialSetup) {
      return {
        tone: 'warn' as const,
        text: isBn
          ? savedHasGa4 && !savedHasAdsId
            ? 'আংশিক সেটআপ — GA4 চলছে, Ads কনভার্সন বাকি।'
            : 'আংশিক সেটআপ — Google Ads কনভার্সনের জন্য Purchase লেবেল বাকি।'
          : savedHasGa4 && !savedHasAdsId
            ? 'Partial setup — GA4 is ready, Google Ads conversions still need ID and labels.'
            : 'Partial setup — Purchase conversion label is still needed for Google Ads.',
      };
    }
    if (!lastTestEvent) {
      return {
        tone: 'info' as const,
        text: isBn
          ? 'সংযুক্ত আছে — এখনো কোনো টেস্ট ইভেন্ট পাঠানো হয়নি।'
          : 'Connected — no test event has been sent yet.',
      };
    }
    return {
      tone: 'ok' as const,
      text: isBn ? 'সব ঠিকঠাক চলছে।' : 'Everything is configured and running.',
    };
  }, [savedHasAnyId, savedEnabled, hasDoubleTagRisk, isPartialSetup, savedHasGa4, savedHasAdsId, lastTestEvent, isBn]);

  // One contextual Next-Action button at bottom of Simple
  const nextAction = useMemo(() => {
    if (!savedHasAnyId) {
      return {
        label: isBn ? 'কানেক্ট করুন' : 'Connect Google',
        onClick: () => {
          setOpenStep(1);
          connectGuideRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
      };
    }
    if (isPartialSetup) {
      return {
        label: isBn ? 'Ads কনভার্সন যোগ করুন' : 'Add Ads Conversions',
        onClick: () => {
          setOpenStep(2);
          connectGuideRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
      };
    }
    if (!lastTestEvent) {
      return {
        label: isBn ? 'টেস্ট ইভেন্ট পাঠান' : 'Send Test Event',
        onClick: () => {
          setOpenStep(3);
          connectGuideRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
      };
    }
    return {
      label: isBn ? 'ইভেন্ট লগ দেখুন' : 'View Event Log',
      onClick: () => {
        handleModeChange('advanced');
        setTimeout(() => {
          eventLogRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      },
    };
  }, [savedHasAnyId, isPartialSetup, lastTestEvent, isBn]);

  // Instant non-mutating format helpers for Connect Guide hints
  const getInstantFormatState = (value: string, regex: RegExp): 'empty' | 'valid' | 'invalid' => {
    const trimmed = value.trim();
    if (!trimmed) return 'empty';
    return regex.test(trimmed) ? 'valid' : 'invalid';
  };

  // Validate draft on save (never mutates user-typed values)
  const validateDraft = (candidate: GoogleAdsSettings): Record<string, string> => {
    const errs: Record<string, string> = {};
    const ga4 = (candidate.ga4MeasurementId || '').trim();
    const ads = (candidate.googleAdsConversionId || '').trim();
    const gtm = (candidate.gtmContainerId || '').trim();
    const purchaseLabel = (candidate.googleAdsPurchaseLabel || '').trim();

    if (ga4 && !GA4_REGEX.test(ga4)) {
      errs.ga4MeasurementId = isBn
        ? 'সঠিক GA4 ফরম্যাট দিন — যেমন: G-XXXXXXXXXX (বড় হাতের অক্ষর ও সংখ্যা)।'
        : 'Enter a valid GA4 ID — e.g. G-XXXXXXXXXX (uppercase letters and digits).';
    }
    if (ads && !ADS_REGEX.test(ads)) {
      errs.googleAdsConversionId = isBn
        ? 'সঠিক Google Ads কনভার্সন আইডি দিন — যেমন: AW-123456789 (AW- এর পর শুধু সংখ্যা)।'
        : 'Enter a valid Google Ads Conversion ID — e.g. AW-123456789.';
    }
    if (gtm && !GTM_REGEX.test(gtm)) {
      errs.gtmContainerId = isBn
        ? 'সঠিক GTM আইডি দিন — যেমন: GTM-XXXXXXX (বড় হাতের অক্ষর ও সংখ্যা)।'
        : 'Enter a valid GTM Container ID — e.g. GTM-XXXXXXX.';
    }
    if (ads && !purchaseLabel) {
      errs.googleAdsPurchaseLabel = isBn
        ? 'Google Ads কনভার্সন আইডি দিলে Purchase লেবেল দেওয়া বাধ্যতামূলক।'
        : 'Purchase label is required when a Google Ads Conversion ID is entered.';
    }
    return errs;
  };

  const handleSave = async () => {
    const errs = validateDraft(draft);
    setValidationErrors(errs);
    if (Object.keys(errs).length > 0) {
      setSaveFeedback({
        type: 'error',
        text: isBn
          ? 'কয়েকটি ঘরের ফরম্যাট সঠিক নয় — লাল বার্তা দেখে ঠিক করুন।'
          : 'Please fix the highlighted fields before saving.',
      });
      return;
    }

    setIsSaving(true);
    setSaveFeedback(null);
    try {
      // Preserve every existing stored key verbatim (including removeFromCart, addPaymentInfo, etc.)
      const existingGoogle = siteSettings.advertiserSettings?.google || ({} as GoogleAdsSettings);
      const nextGoogle: GoogleAdsSettings = {
        ...existingGoogle,
        enabled: draft.enabled ?? true,
        ga4MeasurementId: draft.ga4MeasurementId ?? '',
        googleAdsConversionId: draft.googleAdsConversionId ?? '',
        gtmContainerId: draft.gtmContainerId ?? '',
        googleAdsPurchaseLabel: draft.googleAdsPurchaseLabel ?? '',
        googleAdsBeginCheckoutLabel: draft.googleAdsBeginCheckoutLabel ?? '',
        googleAdsAddToCartLabel: draft.googleAdsAddToCartLabel ?? '',
        googleAdsViewItemLabel: draft.googleAdsViewItemLabel ?? '',
        enableEnhancedConversions: draft.enableEnhancedConversions ?? true,
        enableEnhancedEcommerce: draft.enableEnhancedEcommerce ?? true,
        events: {
          ...DEFAULT_GOOGLE_EVENTS,
          ...(existingGoogle.events || {}),
          ...(draft.events || {}),
        },
      };

      const changedFields: string[] = [];
      if ((existingGoogle.enabled ?? true) !== nextGoogle.enabled) changedFields.push('enabled');
      if ((existingGoogle.ga4MeasurementId ?? '') !== nextGoogle.ga4MeasurementId) changedFields.push('GA4 ID');
      if ((existingGoogle.googleAdsConversionId ?? '') !== nextGoogle.googleAdsConversionId) changedFields.push('Ads ID');
      if ((existingGoogle.gtmContainerId ?? '') !== nextGoogle.gtmContainerId) changedFields.push('GTM ID');
      if ((existingGoogle.googleAdsPurchaseLabel ?? '') !== nextGoogle.googleAdsPurchaseLabel) changedFields.push('Purchase Label');
      if ((existingGoogle.googleAdsBeginCheckoutLabel ?? '') !== nextGoogle.googleAdsBeginCheckoutLabel) changedFields.push('Checkout Label');
      if ((existingGoogle.googleAdsAddToCartLabel ?? '') !== nextGoogle.googleAdsAddToCartLabel) changedFields.push('Add-to-cart Label');
      if ((existingGoogle.googleAdsViewItemLabel ?? '') !== nextGoogle.googleAdsViewItemLabel) changedFields.push('View-item Label');
      if ((existingGoogle.enableEnhancedConversions ?? true) !== nextGoogle.enableEnhancedConversions) changedFields.push('Enhanced Conversions');
      if ((existingGoogle.enableEnhancedEcommerce ?? true) !== nextGoogle.enableEnhancedEcommerce) changedFields.push('dataLayer');
      const prevEv = { ...DEFAULT_GOOGLE_EVENTS, ...(existingGoogle.events || {}) };
      const nextEv = nextGoogle.events!;
      for (const def of GA4_EVENT_DEFINITIONS) {
        if (Boolean(prevEv[def.key]) !== Boolean(nextEv[def.key])) {
          changedFields.push(def.ga4Name);
        }
      }

      await onUpdateSettings({
        ...siteSettings,
        advertiserSettings: {
          ...siteSettings.advertiserSettings,
          google: nextGoogle,
        },
      });

      const nowIso = new Date().toISOString();
      setLastSavedAt(nowIso);
      setSaveFeedback({
        type: 'success',
        text: isBn ? 'গুগল অ্যাডস সেটিংস সেভ হয়েছে।' : 'Google Ads settings saved.',
      });

      if (onRecordAudit && changedFields.length > 0) {
        onRecordAudit(
          'Updated Google Ads Settings',
          'google-ads',
          'google-ads',
          `Changed: ${changedFields.join(', ')}`
        );
      }
    } catch (err: any) {
      setSaveFeedback({
        type: 'error',
        text: err?.message || (isBn ? 'সেভ করতে সমস্যা হয়েছে।' : 'Failed to save settings.'),
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Manual test event handler (ONLY triggered by user click — never during build)
  const handleSendTestEvent = async (eventName: TestEventName) => {
    if (!savedHasAnyId || !savedEnabled) return;
    setTestingEvent(eventName);
    setTestNotice(null);
    try {
      const samplePayload: Record<string, any> =
        eventName === 'purchase'
          ? {
              currency: 'BDT',
              value: 1500,
              items: [{ item_id: 'TEST-SKU', item_name: 'Test Product', price: 1500, quantity: 1 }],
            }
          : eventName === 'begin_checkout'
            ? { currency: 'BDT', value: 1500 }
            : eventName === 'add_to_cart' || eventName === 'view_item'
              ? { currency: 'BDT', value: 1500, item_name: 'Test Product' }
              : { page_title: typeof document !== 'undefined' ? document.title : 'KenaX BD' };

      const result = await sendManualGoogleTestEvent(eventName, samplePayload, siteSettings);
      setTestNotice({
        type: result.success ? 'success' : 'error',
        text: result.message,
      });
    } catch (err: any) {
      setTestNotice({
        type: 'error',
        text: err?.message || (isBn ? 'টেস্ট ইভেন্ট পাঠানো যায়নি।' : 'Could not send test event.'),
      });
    } finally {
      setTestingEvent(null);
    }
  };

  // Copy feed URL
  const handleCopyUrl = async (url: string, key: 'xml' | 'json') => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrlKey(key);
      setTimeout(() => setCopiedUrlKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {}
  };

  // CSV export of actual stored Google event log fields
  const handleExportCsv = () => {
    if (googleEvents.length === 0) return;
    const headers = ['Date/Time', 'Event Type', 'Campaign', 'Status', 'Amount (BDT)', 'Channel', 'Transaction ID'];
    const escapeCell = (val: string) => `"${String(val).replace(/"/g, '""')}"`;
    const rows = googleEvents.map((ev) => [
      ev.timestamp,
      ev.canonicalType,
      ev.campaign || '',
      ev.status,
      ev.amount !== undefined ? String(ev.amount) : '',
      ev.channel,
      ev.transactionId || '',
    ]);
    const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kenax-google-ads-events-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Safe owner-only disconnect (clears saved IDs & conversion labels behind double confirmation)
  const isOwner = !currentRole || currentRole === 'owner' || currentRole === 'super_admin';

  const handleDisconnect = async () => {
    if (!isOwner) return;
    setIsDisconnecting(true);
    try {
      const existingGoogle = siteSettings.advertiserSettings?.google || ({} as GoogleAdsSettings);
      const clearedGoogle: GoogleAdsSettings = {
        ...existingGoogle,
        ga4MeasurementId: '',
        googleAdsConversionId: '',
        gtmContainerId: '',
        googleAdsPurchaseLabel: '',
        googleAdsBeginCheckoutLabel: '',
        googleAdsAddToCartLabel: '',
        googleAdsViewItemLabel: '',
      };
      await onUpdateSettings({
        ...siteSettings,
        advertiserSettings: {
          ...siteSettings.advertiserSettings,
          google: clearedGoogle,
        },
      });
      setDisconnectStage(0);
      setLastSavedAt(new Date().toISOString());
      setSaveFeedback({
        type: 'success',
        text: isBn
          ? 'সব গুগল আইডি ও কনভার্সন লেবেল মুছে ফেলা হয়েছে।'
          : 'All Google IDs and conversion labels have been disconnected.',
      });
      if (onRecordAudit) {
        onRecordAudit(
          'Disconnected Google Ads IDs',
          'google-ads',
          'google-ads',
          'Cleared GA4 ID, Google Ads Conversion ID, GTM ID, and conversion labels'
        );
      }
    } catch (err: any) {
      setSaveFeedback({
        type: 'error',
        text: err?.message || (isBn ? 'সংযোগ বিচ্ছিন্ন করা যায়নি।' : 'Disconnect failed.'),
      });
    } finally {
      setIsDisconnecting(false);
    }
  };

  const updateEventToggle = (key: keyof GoogleAdsEventToggles, val: boolean) => {
    setDraft((prev) => ({
      ...prev,
      events: {
        ...DEFAULT_GOOGLE_EVENTS,
        ...(prev.events || {}),
        [key]: val,
      },
    }));
  };

  const ga4FormatState = getInstantFormatState(draft.ga4MeasurementId || '', GA4_REGEX);
  const adsFormatState = getInstantFormatState(draft.googleAdsConversionId || '', ADS_REGEX);
  const gtmFormatState = getInstantFormatState(draft.gtmContainerId || '', GTM_REGEX);

  const step1Done = savedHasGa4;
  const step2Done = savedHasFullAdsConversion;
  const step3Done = Boolean(lastTestEvent && lastTestEvent.status === 'sent');

  const glossaryItems = [
    {
      term: 'GA4',
      bn: 'গুগল অ্যানালিটিক্স ৪ — দোকানে কারা এলো, কোন পণ্য দেখলো ও অর্ডার করলো তা মাপার ব্যবস্থা।',
      en: 'Google Analytics 4 — tracks store visitors, product views, and purchases.',
    },
    {
      term: isBn ? 'কনভার্সন' : 'Conversion',
      bn: 'গুগল বিজ্ঞাপন দেখে কেউ যখন আপনার দোকানে অর্ডার বা কার্টে যোগ করার মতো গুরুত্বপূর্ণ কাজ করে।',
      en: 'A valuable customer action (like completing an order) attributed to your Google Ads.',
    },
    {
      term: isBn ? 'কনভার্সন লেবেল' : 'Conversion Label',
      bn: 'কোন কাজের জন্য কোন কনভার্সন গোনা হবে (কেনা, চেকআউট বা কার্ট) তা চেনার আলাদা কোড।',
      en: 'A unique code telling Google Ads which specific action (purchase, checkout, or cart) happened.',
    },
    {
      term: 'GTM',
      bn: 'Google Tag Manager — এক জায়গা থেকে একাধিক ট্যাগ চালানোর ঐচ্ছিক টুল। সরাসরি GA4/Ads দিলে এটি না দিলেও চলে।',
      en: 'Google Tag Manager — optional container for managing multiple tags in one place.',
    },
    {
      term: isBn ? 'Merchant ফিড' : 'Merchant Feed',
      bn: 'আপনার দোকানের সব পণ্যের ছবি, দাম ও স্টকের স্বয়ংক্রিয় তালিকা, যা Google Shopping-এ দেখানো যায়।',
      en: 'An automatic product list (images, prices, stock) submitted to Google Merchant Center.',
    },
    {
      term: isBn ? 'ইভেন্ট' : 'Event',
      bn: 'দোকানে ক্রেতার প্রতিটি কাজ — যেমন পেজ দেখা, পণ্য দেখা, কার্টে রাখা বা অর্ডার সম্পন্ন করা।',
      en: 'Each shopper action recorded by the tag — page view, item view, add to cart, or purchase.',
    },
    {
      term: isBn ? 'ক্যাম্পেইনের চিহ্ন (UTM)' : 'Campaign Tag (UTM)',
      bn: 'বিজ্ঞাপনের লিংকের শেষে ?utm_campaign=নাম যোগ করলে বোঝা যায় কোন বিজ্ঞাপন থেকে অর্ডার এসেছে।',
      en: 'Adding ?utm_campaign=name to your ad links lets this store attribute visits and orders per campaign.',
    },
  ];

  return (
    <div className="min-h-full bg-[#F8FAFC] -m-3 sm:-m-6 p-4 sm:p-6 lg:p-8 pb-24 sm:pb-12 text-slate-900">
      <div className="mx-auto max-w-[1160px] space-y-6">
        <div className="flex items-center justify-between border-b border-slate-200">
          <nav
            role="tablist"
            aria-label={isBn ? 'গুগল অ্যাডস' : 'Google Ads'}
            className="flex items-center gap-6 -mb-px"
          >
            {(
              [
                { id: 'overview', label: isBn ? 'ওভারভিউ' : 'Overview' },
                { id: 'setup', label: isBn ? 'সেটআপ ও ইভেন্ট' : 'Setup & Events' },
              ] as const
            ).map((tab) => {
              const active = googleSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setGoogleSubTab(tab.id)}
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

        {googleSubTab === 'overview' && (
          <AdsPlatformOverviewSection
            platform="google"
            products={products}
            landingPages={landingPages}
            isBn={isBn}
          />
        )}

        <div className={googleSubTab === 'setup' ? 'space-y-5' : 'hidden'}>
        {/* TOP HEADER ROW: Clean Title + Simple/Advanced Segmented Switch + Primary Save Button */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F766E] text-white shadow-sm">
              <BarChart3 className="h-5 w-5" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 truncate">
              {isBn ? 'গুগল অ্যাডস' : 'Google Ads'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5">
            {/* Simple / Advanced Segmented Switch */}
            <div
              className="inline-flex items-center rounded-full border border-slate-200 bg-white p-1 shadow-sm"
              role="tablist"
              aria-label={isBn ? 'ভিউ মোড' : 'View mode'}
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'simple'}
                onClick={() => handleModeChange('simple')}
                className={`min-h-[36px] rounded-full px-4 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                  mode === 'simple'
                    ? 'bg-[#0F766E] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isBn ? 'সিম্পল' : 'Simple'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'advanced'}
                onClick={() => handleModeChange('advanced')}
                className={`min-h-[36px] rounded-full px-4 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                  mode === 'advanced'
                    ? 'bg-[#0F766E] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isBn ? 'অ্যাডভান্সড' : 'Advanced'}
              </button>
            </div>

            {/* Desktop Primary Save Button */}
            <div className="hidden sm:flex flex-col items-end">
              <button
                type="button"
                onClick={handleSave}
                disabled={!isDirty || isSaving}
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold whitespace-nowrap transition-all ${
                  isDirty && !isSaving
                    ? 'bg-[#0F766E] text-white shadow-sm hover:bg-[#0D655E] active:scale-[0.99]'
                    : 'cursor-not-allowed bg-slate-200 text-slate-500'
                }`}
              >
                <Save className="h-4 w-4 shrink-0" />
                <span>
                  {isSaving
                    ? isBn
                      ? 'সেভ হচ্ছে…'
                      : 'Saving…'
                    : isDirty
                      ? isBn
                        ? 'সেভ করুন'
                        : 'Save'
                      : isBn
                        ? 'পরিবর্তন হয়নি'
                        : 'No changes'}
                </span>
              </button>
              {mode === 'advanced' && lastSavedAt && (
                <span className="mt-1 text-xs text-slate-500 tabular-nums">
                  {isBn ? `শেষ সেভ: ${formatDateTime(lastSavedAt, true)}` : `Last saved: ${formatDateTime(lastSavedAt, false)}`}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Save / Validation Banner */}
        {saveFeedback && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${
              saveFeedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {saveFeedback.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 text-red-600" />
              )}
              <span>{saveFeedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setSaveFeedback(null)}
              className="text-xs font-semibold underline opacity-80 hover:opacity-100"
            >
              {isBn ? 'বন্ধ করুন' : 'Dismiss'}
            </button>
          </div>
        )}

        {/* Integration Hub Status Strip */}
        {(hubGoogleMeta || onNavigateToIntegration) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-slate-700">
              <ShieldCheck className="h-4 w-4 text-[#0F766E] shrink-0" />
              <span className="font-semibold">
                {isBn ? 'ইন্টিগ্রেশন হাব অবস্থা:' : 'Integration Hub Status:'}
              </span>
              <span
                className={`inline-flex items-center rounded-md px-2 py-0.5 font-bold ${
                  effectiveHubStatus === 'disconnected'
                    ? 'bg-slate-100 text-slate-700'
                    : effectiveHubStatus === 'connected'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : effectiveHubStatus === 'partial'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-slate-100 text-slate-600'
                }`}
              >
                {effectiveHubStatus === 'disconnected'
                  ? isBn ? 'সংযোগ বিচ্ছিন্ন' : 'Disconnected'
                  : effectiveHubStatus === 'connected'
                    ? isBn ? 'সংযুক্ত' : 'Connected'
                    : effectiveHubStatus === 'partial'
                      ? isBn ? 'আংশিক সেটআপ' : 'Partial'
                      : effectiveHubStatus === 'checking'
                        ? isBn ? 'যাচাই চলছে…' : 'Checking…'
                        : isBn ? 'সংযুক্ত নয়' : 'Not connected'}
              </span>
            </div>
            {onNavigateToIntegration && (
              <button
                type="button"
                onClick={onNavigateToIntegration}
                className="font-bold text-[#0F766E] hover:underline cursor-pointer"
              >
                {isBn ? 'SYSTEM → ইন্টিগ্রেশন-এ যান →' : 'Go to SYSTEM → Integration →'}
              </button>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* SIMPLE MODE                                                          */}
        {/* =================================================================== */}
        {mode === 'simple' && (
          <div className="space-y-5">
            {/* 1. ONE-LINE HEALTH SENTENCE + FLAT LIGHT CONNECTION SUMMARY CARD */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-4">
              {/* Health Sentence */}
              <div
                className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-semibold ${
                  healthSentence.tone === 'ok'
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                    : healthSentence.tone === 'warn'
                      ? 'border-amber-200 bg-amber-50/80 text-amber-900'
                      : healthSentence.tone === 'info'
                        ? 'border-teal-200 bg-teal-50/60 text-teal-900'
                        : 'border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                {healthSentence.tone === 'ok' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                ) : healthSentence.tone === 'warn' ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F2A007]" />
                ) : (
                  <Activity className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                )}
                <span>{healthSentence.text}</span>
              </div>

              {/* Evidence Strip (each fact stated once) */}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  {savedHasGa4 ? (
                    <CheckCircle2 className="h-4 w-4 text-[#0F766E]" />
                  ) : (
                    <XCircle className="h-4 w-4 text-slate-400" />
                  )}
                  <span>
                    GA4:{' '}
                    <strong className={savedHasGa4 ? 'text-[#0F766E]' : 'text-slate-500'}>
                      {savedHasGa4 ? (isBn ? 'সংযুক্ত' : 'Connected') : isBn ? 'নেই' : 'Not set'}
                    </strong>
                  </span>
                </span>

                <span className="text-slate-300" aria-hidden="true">·</span>

                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  {savedHasFullAdsConversion ? (
                    <CheckCircle2 className="h-4 w-4 text-[#0F766E]" />
                  ) : savedHasAdsId ? (
                    <AlertTriangle className="h-4 w-4 text-[#F2A007]" />
                  ) : (
                    <XCircle className="h-4 w-4 text-slate-400" />
                  )}
                  <span>
                    {isBn ? 'Google Ads কনভার্সন:' : 'Google Ads Conversion:'}{' '}
                    <strong
                      className={
                        savedHasFullAdsConversion
                          ? 'text-[#0F766E]'
                          : savedHasAdsId
                            ? 'text-amber-700'
                            : 'text-slate-500'
                      }
                    >
                      {savedHasFullAdsConversion
                        ? isBn
                          ? 'সংযুক্ত'
                          : 'Connected'
                        : savedHasAdsId
                          ? isBn
                            ? 'আংশিক'
                            : 'Partial'
                          : isBn
                            ? 'নেই'
                            : 'Not set'}
                    </strong>
                  </span>
                </span>

                <span className="text-slate-300" aria-hidden="true">·</span>

                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  {feedStatusText.ready ? (
                    <CheckCircle2 className="h-4 w-4 text-[#0F766E]" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-[#F2A007]" />
                  )}
                  <span>
                    {isBn ? 'Merchant ফিড:' : 'Merchant Feed:'}{' '}
                    <strong className={feedStatusText.ready ? 'text-[#0F766E]' : 'text-amber-700'}>
                      {isBn ? feedStatusText.bn : feedStatusText.en}
                    </strong>
                  </span>
                </span>

                {/* Enhanced Conversions indicator ONLY when Ads ID + Purchase label + toggle are all saved */}
                {isEnhancedConversionsTrulyActive && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#0F766E]">
                      <ShieldCheck className="h-4 w-4" />
                      <span>{isBn ? 'এনহ্যান্সড কনভার্সন চালু' : 'Enhanced Conversions on'}</span>
                    </span>
                  </>
                )}
              </div>

              {/* Connection Summary Line */}
              <div className="rounded-xl bg-slate-50 px-4 py-3 text-xs sm:text-sm text-slate-700 flex flex-wrap items-center gap-x-3 gap-y-1.5 tabular-nums">
                <span>
                  <span className="text-slate-500">{isBn ? 'GA4 আইডি:' : 'GA4 ID:'}</span>{' '}
                  <strong className="font-mono text-slate-900">{savedGa4Id || (isBn ? 'দেওয়া হয়নি' : 'Not set')}</strong>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  <span className="text-slate-500">{isBn ? 'Ads আইডি:' : 'Ads ID:'}</span>{' '}
                  <strong className="font-mono text-slate-900">{savedAdsId || (isBn ? 'দেওয়া হয়নি' : 'Not set')}</strong>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  <span className="text-slate-500">{isBn ? 'GTM: ঐচ্ছিক —' : 'GTM: Optional —'}</span>{' '}
                  <strong className="font-mono text-slate-900">{savedGtmId || (isBn ? 'নেই' : 'None')}</strong>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  <span className="text-slate-500">{isBn ? 'সর্বশেষ ইভেন্ট:' : 'Last event:'}</span>{' '}
                  <strong className="text-slate-900">
                    {latestEvent ? formatDateTime(latestEvent.timestamp, isBn) : isBn ? 'কখনো না' : 'Never'}
                  </strong>
                </span>
              </div>

              {/* Proof-of-Life + Storefront Tag Check */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-100">
                <div className="flex items-center gap-2.5 text-sm text-slate-700">
                  <Activity className="h-4 w-4 shrink-0 text-[#0F766E]" />
                  <span className="tabular-nums">
                    {last7DaysEventCount > 0
                      ? isBn
                        ? `গত ৭ দিনে ইভেন্ট গেছে: ${formatNum(last7DaysEventCount, true)}টি`
                        : `Events sent in last 7 days: ${last7DaysEventCount}`
                      : isBn
                        ? 'গত ৭ দিনে ইভেন্ট গেছে: এখনো কোনো ইভেন্ট যায়নি'
                        : 'Events in last 7 days: No events sent yet'}
                  </span>
                </div>

                <div className="flex items-start gap-2.5 text-sm text-slate-700">
                  <Tag className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                  <span>
                    <strong className="text-slate-900">
                      {isBn ? 'স্টোরফ্রন্ট ট্যাগ যাচাই: ' : 'Storefront Tag Check: '}
                    </strong>
                    {isBn ? storefrontTagStatus.labelBn : storefrontTagStatus.labelEn}
                  </span>
                </div>
              </div>
            </section>

            {/* 2. MASTER TRACKING TOGGLE + LOCKED / PARTIAL NOTICES */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-slate-900">
                    {isBn ? 'গুগল ট্র্যাকিং চালু রাখুন' : 'Enable Google Tracking'}
                  </h2>
                  <p className="mt-0.5 text-xs sm:text-sm text-slate-600">
                    {!savedHasAnyId
                      ? isBn
                        ? 'সংযুক্ত নয় — আইডি না দেওয়া পর্যন্ত কোনো ইভেন্ট পাঠানো হবে না।'
                        : 'Not connected — no events will be sent until an ID is saved.'
                      : draft.enabled
                        ? isBn
                          ? 'স্টোরফ্রন্টে গুগল ট্যাগ চালু আছে।'
                          : 'Google tag is turned on for the storefront.'
                        : isBn
                          ? 'সাময়িকভাবে বন্ধ আছে — সেভ করলে স্টোরে ট্যাগ থেমে থাকবে।'
                          : 'Temporarily paused — storefront tracking stops when saved.'}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                  {!savedHasAnyId && (
                    <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                      <Lock className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                      <span>{isBn ? 'G-XXXXXXXXXX বসালেই চালু হবে' : 'Activates once G-XXXXXXXXXX is saved'}</span>
                    </span>
                  )}
                  <ToggleSwitch
                    checked={savedHasAnyId && Boolean(draft.enabled)}
                    disabled={!savedHasAnyId}
                    onChange={(next) => setDraft((prev) => ({ ...prev, enabled: next }))}
                    ariaLabel={isBn ? 'গুগল ট্র্যাকিং চালু বা বন্ধ' : 'Toggle Google Tracking'}
                  />
                </div>
              </div>

              {/* Partial State Notice */}
              {savedHasAnyId && isPartialSetup && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs sm:text-sm text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F2A007]" />
                  <span>
                    {isBn
                      ? `আংশিক সেটআপ — Google Ads কনভার্সনের জন্য বাকি আছে: ${missingAdsPartsBn.join(' ও ')}। GA4 কাজ করবে, তবে এগুলো না দেওয়া পর্যন্ত Ads কনভার্সন ও এনহ্যান্সড কনভার্সন লক থাকবে।`
                      : `Partial setup — still missing for Google Ads conversions: ${missingAdsPartsEn.join(' and ')}. GA4 works, while Ads conversion features stay locked.`}
                  </span>
                </div>
              )}
            </section>

            {/* 3. THREE-STEP CONNECT GUIDE */}
            <section ref={connectGuideRef} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-3">
              <h2 className="text-base font-semibold text-slate-900">
                {isBn ? 'কানেক্ট গাইড' : 'Connect Guide'}
              </h2>

              {/* STEP 1: GA4 Measurement ID */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenStep(1)}
                  className="flex w-full min-h-[48px] items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {step1Done ? (
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-[#0F766E]" />
                    ) : (
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F766E] text-xs font-bold text-white">
                        {isBn ? '১' : '1'}
                      </span>
                    )}
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {isBn ? 'GA4 Measurement ID যুক্ত করুন' : 'Add GA4 Measurement ID'}
                    </span>
                    {step1Done && openStep !== 1 && (
                      <span className="hidden sm:inline font-mono text-xs text-[#0F766E]">
                        ({savedGa4Id})
                      </span>
                    )}
                  </div>
                  {openStep === 1 ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                  )}
                </button>

                {openStep === 1 && (
                  <div className="border-t border-slate-100 px-4 py-4 space-y-3 bg-slate-50/40">
                    <div>
                      <label htmlFor="simple-ga4-id" className="block text-sm font-medium text-slate-800 mb-1.5">
                        GA4 Measurement ID
                      </label>
                      <input
                        id="simple-ga4-id"
                        type="text"
                        value={draft.ga4MeasurementId || ''}
                        onChange={(e) => {
                          setDraft((prev) => ({ ...prev, ga4MeasurementId: e.target.value }));
                          setValidationErrors((prev) => {
                            const next = { ...prev };
                            delete next.ga4MeasurementId;
                            return next;
                          });
                        }}
                        placeholder="G-XXXXXXXXXX"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                      />
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500">
                          {isBn
                            ? 'Google Analytics → Admin → Data Streams থেকে G- দিয়ে শুরু আইডি কপি করুন।'
                            : 'Copy the G- ID from Google Analytics → Admin → Data Streams.'}
                        </span>
                        {ga4FormatState === 'valid' && (
                          <span className="font-semibold text-[#0F766E]">
                            {isBn ? 'ফরম্যাট সঠিক' : 'Valid format'}
                          </span>
                        )}
                        {ga4FormatState === 'invalid' && (
                          <span className="font-semibold text-amber-700">
                            {isBn ? 'G- এর পর বড় অক্ষর ও সংখ্যা দিন' : 'Expected G- followed by uppercase/digits'}
                          </span>
                        )}
                      </div>
                      {validationErrors.ga4MeasurementId && (
                        <p className="mt-1.5 text-xs font-medium text-red-600">{validationErrors.ga4MeasurementId}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <a
                        href="https://analytics.google.com/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50/70 px-4 py-1.5 text-xs sm:text-sm font-semibold text-[#0F766E] hover:bg-teal-100/70 transition-colors"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>{isBn ? 'Google Analytics খুলুন' : 'Open Google Analytics'}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setOpenStep(2)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                      >
                        <span>{isBn ? 'পরবর্তী ধাপ (২)' : 'Next Step (2)'}</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* STEP 2: Google Ads Conversion ID + Labels */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenStep(2)}
                  className="flex w-full min-h-[48px] items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {step2Done ? (
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-[#0F766E]" />
                    ) : (
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F766E] text-xs font-bold text-white">
                        {isBn ? '২' : '2'}
                      </span>
                    )}
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {isBn ? 'Google Ads কনভার্সন আইডি ও লেবেল' : 'Google Ads Conversion ID & Labels'}
                    </span>
                    {step2Done && openStep !== 2 && (
                      <span className="hidden sm:inline font-mono text-xs text-[#0F766E]">
                        ({savedAdsId})
                      </span>
                    )}
                  </div>
                  {openStep === 2 ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                  )}
                </button>

                {openStep === 2 && (
                  <div className="border-t border-slate-100 px-4 py-4 space-y-3.5 bg-slate-50/40">
                    <div>
                      <label htmlFor="simple-ads-id" className="block text-sm font-medium text-slate-800 mb-1.5">
                        {isBn ? 'Google Ads কনভার্সন আইডি' : 'Google Ads Conversion ID'}
                      </label>
                      <input
                        id="simple-ads-id"
                        type="text"
                        value={draft.googleAdsConversionId || ''}
                        onChange={(e) => {
                          setDraft((prev) => ({ ...prev, googleAdsConversionId: e.target.value }));
                          setValidationErrors((prev) => {
                            const next = { ...prev };
                            delete next.googleAdsConversionId;
                            return next;
                          });
                        }}
                        placeholder="AW-123456789"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                      />
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500">
                          {isBn
                            ? 'Google Ads → Goals → Conversions থেকে AW- দিয়ে শুরু আইডি দিন।'
                            : 'Find the AW- ID under Google Ads → Goals → Conversions.'}
                        </span>
                        {adsFormatState === 'valid' && (
                          <span className="font-semibold text-[#0F766E]">
                            {isBn ? 'ফরম্যাট সঠিক' : 'Valid format'}
                          </span>
                        )}
                        {adsFormatState === 'invalid' && (
                          <span className="font-semibold text-amber-700">
                            {isBn ? 'AW- এর পর শুধু সংখ্যা দিন' : 'Expected AW- followed by digits'}
                          </span>
                        )}
                      </div>
                      {validationErrors.googleAdsConversionId && (
                        <p className="mt-1 text-xs font-medium text-red-600">
                          {validationErrors.googleAdsConversionId}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label htmlFor="simple-purchase-label" className="block text-sm font-medium text-slate-800 mb-1">
                          {isBn ? 'Purchase লেবেল' : 'Purchase Label'}{' '}
                          <span className="text-red-600" title={isBn ? 'Ads আইডি দিলে বাধ্যতামূলক' : 'Required with Ads ID'}>
                            *
                          </span>
                        </label>
                        <input
                          id="simple-purchase-label"
                          type="text"
                          value={draft.googleAdsPurchaseLabel || ''}
                          onChange={(e) => {
                            setDraft((prev) => ({ ...prev, googleAdsPurchaseLabel: e.target.value }));
                            setValidationErrors((prev) => {
                              const next = { ...prev };
                              delete next.googleAdsPurchaseLabel;
                              return next;
                            });
                          }}
                          placeholder="AbCdEf123456"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                        />
                        {validationErrors.googleAdsPurchaseLabel && (
                          <p className="mt-1 text-xs font-medium text-red-600">
                            {validationErrors.googleAdsPurchaseLabel}
                          </p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="simple-checkout-label" className="block text-sm font-medium text-slate-800 mb-1">
                          {isBn ? 'Checkout লেবেল' : 'Checkout Label'}
                        </label>
                        <input
                          id="simple-checkout-label"
                          type="text"
                          value={draft.googleAdsBeginCheckoutLabel || ''}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, googleAdsBeginCheckoutLabel: e.target.value }))
                          }
                          placeholder={isBn ? 'ঐচ্ছিক' : 'Optional'}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                        />
                      </div>

                      <div>
                        <label htmlFor="simple-atc-label" className="block text-sm font-medium text-slate-800 mb-1">
                          {isBn ? 'Add-to-cart লেবেল' : 'Add-to-cart Label'}
                        </label>
                        <input
                          id="simple-atc-label"
                          type="text"
                          value={draft.googleAdsAddToCartLabel || ''}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, googleAdsAddToCartLabel: e.target.value }))
                          }
                          placeholder={isBn ? 'ঐচ্ছিক' : 'Optional'}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                        />
                      </div>

                      <div>
                        <label htmlFor="simple-view-item-label" className="block text-sm font-medium text-slate-800 mb-1">
                          {isBn ? 'View-item লেবেল' : 'View-item Label'}
                        </label>
                        <input
                          id="simple-view-item-label"
                          type="text"
                          value={draft.googleAdsViewItemLabel || ''}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, googleAdsViewItemLabel: e.target.value }))
                          }
                          placeholder={isBn ? 'ঐচ্ছিক' : 'Optional'}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <a
                        href="https://ads.google.com/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50/70 px-4 py-1.5 text-xs sm:text-sm font-semibold text-[#0F766E] hover:bg-teal-100/70 transition-colors"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>{isBn ? 'Google Ads খুলুন' : 'Open Google Ads'}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setOpenStep(3)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                      >
                        <span>{isBn ? 'পরবর্তী ধাপ (৩)' : 'Next Step (3)'}</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* STEP 3: Optional GTM + Test Event + G3 DebugView Link-out */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenStep(3)}
                  className="flex w-full min-h-[48px] items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {step3Done ? (
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-[#0F766E]" />
                    ) : (
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F766E] text-xs font-bold text-white">
                        {isBn ? '৩' : '3'}
                      </span>
                    )}
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {isBn ? '(ঐচ্ছিক) GTM আইডি ও টেস্ট ইভেন্ট' : '(Optional) GTM ID & Test Event'}
                    </span>
                  </div>
                  {openStep === 3 ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                  )}
                </button>

                {openStep === 3 && (
                  <div className="border-t border-slate-100 px-4 py-4 space-y-4 bg-slate-50/40">
                    <div>
                      <label htmlFor="simple-gtm-id" className="block text-sm font-medium text-slate-800 mb-1.5">
                        {isBn ? 'GTM Container ID (ঐচ্ছিক)' : 'GTM Container ID (Optional)'}
                      </label>
                      <input
                        id="simple-gtm-id"
                        type="text"
                        value={draft.gtmContainerId || ''}
                        onChange={(e) => {
                          setDraft((prev) => ({ ...prev, gtmContainerId: e.target.value }));
                          setValidationErrors((prev) => {
                            const next = { ...prev };
                            delete next.gtmContainerId;
                            return next;
                          });
                        }}
                        placeholder="GTM-XXXXXXX"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                      />
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500">
                          {isBn
                            ? 'উপরে সরাসরি GA4/Ads আইডি দিলে এটি খালি রাখাই নিরাপদ।'
                            : 'Leave blank if you already use direct GA4/Ads IDs above.'}
                        </span>
                        {gtmFormatState === 'valid' && (
                          <span className="font-semibold text-[#0F766E]">
                            {isBn ? 'ফরম্যাট সঠিক' : 'Valid format'}
                          </span>
                        )}
                        {gtmFormatState === 'invalid' && (
                          <span className="font-semibold text-amber-700">
                            {isBn ? 'GTM- এর পর বড় অক্ষর ও সংখ্যা দিন' : 'Expected GTM- followed by uppercase/digits'}
                          </span>
                        )}
                      </div>
                      {validationErrors.gtmContainerId && (
                        <p className="mt-1 text-xs font-medium text-red-600">{validationErrors.gtmContainerId}</p>
                      )}
                      {draftDoubleTagRisk && (
                        <p className="mt-2 flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#F2A007]" />
                          <span>
                            {isBn
                              ? 'GTM ও সরাসরি ট্যাগ দুটোই চালু — একই ইভেন্ট দুইবার যেতে পারে'
                              : 'Both GTM and direct tag are active — the same event may fire twice'}
                          </span>
                        </p>
                      )}
                    </div>

                    {/* Test Event Buttons + G3 GA4 DebugView Link-out */}
                    <div className="space-y-2.5 border-t border-slate-200/70 pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-800">
                          {isBn ? 'টেস্ট ইভেন্ট পাঠান' : 'Send Test Event'}
                        </span>
                        <a
                          href="https://analytics.google.com/analytics/web/#/p0/admin/debugview/overview"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50/70 px-3.5 py-1 text-xs font-semibold text-[#0F766E] hover:bg-teal-100/70 transition-colors"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>{isBn ? 'GA4 DebugView খুলুন' : 'Open GA4 DebugView'}</span>
                        </a>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {(['page_view', 'view_item', 'add_to_cart', 'begin_checkout', 'purchase'] as TestEventName[]).map(
                          (evName) => (
                            <button
                              key={evName}
                              type="button"
                              disabled={!savedHasAnyId || !savedEnabled || testingEvent !== null}
                              onClick={() => handleSendTestEvent(evName)}
                              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                                !savedHasAnyId || !savedEnabled
                                  ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                                  : 'border-teal-200 bg-white text-[#0F766E] hover:bg-teal-50'
                              }`}
                            >
                              <Play className="h-3.5 w-3.5" />
                              <span className="font-mono">{evName}</span>
                            </button>
                          )
                        )}
                      </div>

                      {testNotice && (
                        <div
                          className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                            testNotice.type === 'success'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                              : 'border-red-200 bg-red-50 text-red-800'
                          }`}
                        >
                          {testNotice.text}
                        </div>
                      )}

                      {/* Last Test Outcome read directly from log */}
                      <div className="text-xs text-slate-600 tabular-nums">
                        <strong className="text-slate-800">
                          {isBn ? 'সর্বশেষ টেস্ট ফলাফল: ' : 'Last test outcome: '}
                        </strong>
                        {lastTestEvent ? (
                          <span>
                            {lastTestEvent.status === 'sent'
                              ? isBn
                                ? 'সফল'
                                : 'Success'
                              : isBn
                                ? 'ব্যর্থ'
                                : 'Failed'}{' '}
                            ({lastTestEvent.canonicalType}) · {formatDateTime(lastTestEvent.timestamp, isBn)}
                          </span>
                        ) : (
                          <span>{isBn ? 'এখনো টেস্ট করা হয়নি' : 'Not tested yet'}</span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* 4. MERCHANT FEED (SIMPLE) */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  {isBn ? 'Google Merchant পণ্যের ফিড' : 'Google Merchant Product Feed'}
                </h2>
                <span className="text-sm font-medium text-slate-700 tabular-nums">
                  {isBn
                    ? `ফিডে পণ্য: ${formatNum(feedDiagnostics.eligible.length, true)}টি`
                    : `Products in feed: ${feedDiagnostics.eligible.length}`}
                </span>
              </div>

              <div className="space-y-2.5">
                {/* XML URL */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <Rss className="h-4 w-4 shrink-0 text-[#0F766E]" />
                    <span className="text-xs font-semibold text-slate-600 shrink-0">XML</span>
                    <span className="truncate font-mono text-xs text-slate-800">{merchantXmlUrl}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(merchantXmlUrl, 'xml')}
                    className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-teal-200 bg-white px-4 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-teal-50 transition-colors"
                  >
                    {copiedUrlKey === 'xml' ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>{isBn ? 'কপি হয়েছে' : 'Copied'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>{isBn ? 'লিংক কপি' : 'Copy URL'}</span>
                      </>
                    )}
                  </button>
                </div>

                {/* JSON URL */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <FileJson className="h-4 w-4 shrink-0 text-[#0F766E]" />
                    <span className="text-xs font-semibold text-slate-600 shrink-0">JSON</span>
                    <span className="truncate font-mono text-xs text-slate-800">{merchantJsonUrl}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(merchantJsonUrl, 'json')}
                    className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-teal-200 bg-white px-4 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-teal-50 transition-colors"
                  >
                    {copiedUrlKey === 'json' ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>{isBn ? 'কপি হয়েছে' : 'Copied'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>{isBn ? 'লিংক কপি' : 'Copy URL'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {feedDiagnostics.excluded.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-900">
                  <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#F2A007]" />
                    {isBn
                      ? `${formatNum(feedDiagnostics.excluded.length, true)}টি পণ্য ফিডে যাচ্ছে না`
                      : `${feedDiagnostics.excluded.length} products are excluded from the feed`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      handleModeChange('advanced');
                      setShowExcludedList(true);
                      setTimeout(() => {
                        feedDetailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }, 80);
                    }}
                    className="font-semibold text-amber-900 underline hover:opacity-80"
                  >
                    {isBn ? 'কারণ দেখুন' : 'View reasons'}
                  </button>
                </div>
              )}
            </section>

            {/* 5. ONE CONTEXTUAL NEXT-ACTION BUTTON */}
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={nextAction.onClick}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#0F766E] px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#0D655E] transition-colors"
              >
                <span>{nextAction.label}</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* ADVANCED MODE                                                        */}
        {/* =================================================================== */}
        {mode === 'advanced' && (
          <div className="space-y-6">
            {/* A. CONNECTION, CONVERSION LABELS (G1 + G2) & FEATURE TOGGLES */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-[#0F766E]" />
                  <span>{isBn ? 'সংযোগ ও কনভার্সন সেটিংস' : 'Connection & Conversion Settings'}</span>
                </h2>
                {lastSavedAt && (
                  <span className="text-xs text-slate-500 tabular-nums sm:hidden">
                    {isBn ? `শেষ সেভ: ${formatDateTime(lastSavedAt, true)}` : `Last saved: ${formatDateTime(lastSavedAt, false)}`}
                  </span>
                )}
              </div>

              {/* G1 Double-Tag Warning */}
              {(hasDoubleTagRisk || draftDoubleTagRisk) && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm font-medium text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F2A007]" />
                  <span>
                    {isBn
                      ? 'GTM ও সরাসরি ট্যাগ দুটোই চালু — একই ইভেন্ট দুইবার যেতে পারে'
                      : 'Both GTM and direct tag are active — the same event may fire twice'}
                  </span>
                </div>
              )}

              {/* IDs Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="adv-ga4-id" className="block text-sm font-medium text-slate-800 mb-1.5">
                    GA4 Measurement ID
                  </label>
                  <input
                    id="adv-ga4-id"
                    type="text"
                    value={draft.ga4MeasurementId || ''}
                    onChange={(e) => {
                      setDraft((prev) => ({ ...prev, ga4MeasurementId: e.target.value }));
                      setValidationErrors((prev) => {
                        const next = { ...prev };
                        delete next.ga4MeasurementId;
                        return next;
                      });
                    }}
                    placeholder="G-XXXXXXXXXX"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                  />
                  {validationErrors.ga4MeasurementId && (
                    <p className="mt-1 text-xs font-medium text-red-600">{validationErrors.ga4MeasurementId}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="adv-ads-id" className="block text-sm font-medium text-slate-800 mb-1.5">
                    {isBn ? 'Google Ads কনভার্সন আইডি' : 'Google Ads Conversion ID'}
                  </label>
                  <input
                    id="adv-ads-id"
                    type="text"
                    value={draft.googleAdsConversionId || ''}
                    onChange={(e) => {
                      setDraft((prev) => ({ ...prev, googleAdsConversionId: e.target.value }));
                      setValidationErrors((prev) => {
                        const next = { ...prev };
                        delete next.googleAdsConversionId;
                        return next;
                      });
                    }}
                    placeholder="AW-123456789"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                  />
                  {validationErrors.googleAdsConversionId && (
                    <p className="mt-1 text-xs font-medium text-red-600">
                      {validationErrors.googleAdsConversionId}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="adv-gtm-id" className="block text-sm font-medium text-slate-800 mb-1.5">
                    {isBn ? 'GTM Container ID (ঐচ্ছিক)' : 'GTM Container ID (Optional)'}
                  </label>
                  <input
                    id="adv-gtm-id"
                    type="text"
                    value={draft.gtmContainerId || ''}
                    onChange={(e) => {
                      setDraft((prev) => ({ ...prev, gtmContainerId: e.target.value }));
                      setValidationErrors((prev) => {
                        const next = { ...prev };
                        delete next.gtmContainerId;
                        return next;
                      });
                    }}
                    placeholder="GTM-XXXXXXX"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                  />
                  {validationErrors.gtmContainerId && (
                    <p className="mt-1 text-xs font-medium text-red-600">{validationErrors.gtmContainerId}</p>
                  )}
                </div>
              </div>

              {/* G2 Label-Purpose Map beside the 3 conversion label fields */}
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <h3 className="text-sm font-semibold text-slate-800">
                  {isBn ? 'কনভার্সন লেবেল' : 'Conversion Labels'}
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="adv-purchase-label" className="block text-sm font-medium text-slate-800">
                      {isBn ? 'Purchase লেবেল' : 'Purchase Label'}{' '}
                      <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="adv-purchase-label"
                      type="text"
                      value={draft.googleAdsPurchaseLabel || ''}
                      onChange={(e) => {
                        setDraft((prev) => ({ ...prev, googleAdsPurchaseLabel: e.target.value }));
                        setValidationErrors((prev) => {
                          const next = { ...prev };
                          delete next.googleAdsPurchaseLabel;
                          return next;
                        });
                      }}
                      placeholder="AbCdEf123456"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                    />
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {isBn
                        ? 'কেনা সম্পন্ন হলে এই কনভার্সন গণনা হয়'
                        : 'Counted when an order purchase completes'}
                    </p>
                    {validationErrors.googleAdsPurchaseLabel && (
                      <p className="text-xs font-medium text-red-600">
                        {validationErrors.googleAdsPurchaseLabel}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="adv-checkout-label" className="block text-sm font-medium text-slate-800">
                      {isBn ? 'Checkout লেবেল' : 'Checkout Label'}
                    </label>
                    <input
                      id="adv-checkout-label"
                      type="text"
                      value={draft.googleAdsBeginCheckoutLabel || ''}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, googleAdsBeginCheckoutLabel: e.target.value }))
                      }
                      placeholder={isBn ? 'ঐচ্ছিক' : 'Optional'}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                    />
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {isBn ? 'কেনা শুরু হলে' : 'Counted when checkout starts'}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="adv-atc-label" className="block text-sm font-medium text-slate-800">
                      {isBn ? 'Add-to-cart লেবেল' : 'Add-to-cart Label'}
                    </label>
                    <input
                      id="adv-atc-label"
                      type="text"
                      value={draft.googleAdsAddToCartLabel || ''}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, googleAdsAddToCartLabel: e.target.value }))
                      }
                      placeholder={isBn ? 'ঐচ্ছিক' : 'Optional'}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                    />
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {isBn ? 'কার্টে রাখলে' : 'Counted when an item is added to cart'}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="adv-view-item-label" className="block text-sm font-medium text-slate-800">
                      {isBn ? 'View-item লেবেল' : 'View-item Label'}
                    </label>
                    <input
                      id="adv-view-item-label"
                      type="text"
                      value={draft.googleAdsViewItemLabel || ''}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, googleAdsViewItemLabel: e.target.value }))
                      }
                      placeholder={isBn ? 'ঐচ্ছিক' : 'Optional'}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                    />
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {isBn ? 'পণ্য দেখলে' : 'Counted when a product is viewed'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Feature Toggles (All proper switches with complete, honest, fully wrapped help text) */}
              <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
                {/* Master Toggle */}
                <div className="flex items-start justify-between gap-4 py-3.5">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">
                      {isBn ? 'গুগল ট্র্যাকিং চালু রাখুন' : 'Enable Google Tracking'}
                    </div>
                    <p className="mt-0.5 text-xs sm:text-sm text-slate-600 leading-relaxed break-words">
                      {!savedHasAnyId
                        ? isBn
                          ? 'সংযুক্ত নয় — আইডি না দেওয়া পর্যন্ত কোনো ইভেন্ট পাঠানো হবে না।'
                          : 'Not connected — no events are sent until an ID is saved.'
                        : isBn
                          ? 'চালু থাকলে দোকানের পেজে ব্রাউজার ট্যাগ (gtag.js / GTM) লোড হয়।'
                          : 'Loads browser tracking tags (gtag.js / GTM) on storefront pages.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                    {!savedHasAnyId && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                        <Lock className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                        <span>{isBn ? 'G-XXXXXXXXXX বসালেই চালু হবে' : 'Activates once G-XXXXXXXXXX is saved'}</span>
                      </span>
                    )}
                    <ToggleSwitch
                      checked={savedHasAnyId && Boolean(draft.enabled)}
                      disabled={!savedHasAnyId}
                      onChange={(next) => setDraft((prev) => ({ ...prev, enabled: next }))}
                      ariaLabel={isBn ? 'গুগল ট্র্যাকিং চালু বা বন্ধ' : 'Enable Google Tracking'}
                    />
                  </div>
                </div>

                {/* Enhanced Conversions Toggle */}
                <div className="flex items-start justify-between gap-4 py-3.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {isBn ? 'এনহ্যান্সড কনভার্সন' : 'Enhanced Conversions'}
                      </span>
                      {!savedHasFullAdsConversion && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                          <Lock className="h-3.5 w-3.5" />
                          <span>
                            {isBn
                              ? `বাকি: ${missingAdsPartsBn.join(' ও ')}`
                              : `Missing: ${missingAdsPartsEn.join(' & ')}`}
                          </span>
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs sm:text-sm text-slate-600 leading-relaxed break-words">
                      {isBn
                        ? 'Google Ads কনভার্সন আইডি ও Purchase লেবেল সেভ থাকলে এই অপশনটি সংরক্ষিত থাকে; বর্তমানে ব্রাউজার ট্যাগ থেকে আলাদা করে ক্রেতার ইমেইল বা ফোন হ্যাশ পাঠানো সক্রিয় নয়।'
                        : 'Saved alongside your Google Ads Conversion ID and Purchase label; client-side browser tags do not currently hash and send customer email/phone.'}
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={savedHasFullAdsConversion && Boolean(draft.enableEnhancedConversions)}
                    disabled={!savedHasFullAdsConversion}
                    onChange={(next) => setDraft((prev) => ({ ...prev, enableEnhancedConversions: next }))}
                    ariaLabel={isBn ? 'এনহ্যান্সড কনভার্সন চালু বা বন্ধ' : 'Toggle Enhanced Conversions'}
                  />
                </div>

                {/* GA4 Enhanced E-commerce dataLayer Toggle */}
                <div className="flex items-start justify-between gap-4 py-3.5">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">
                      {isBn ? 'GA4 ই-কমার্স dataLayer' : 'GA4 Enhanced E-commerce (dataLayer)'}
                    </div>
                    <p className="mt-0.5 text-xs sm:text-sm text-slate-600 leading-relaxed break-words">
                      {isBn
                        ? 'চালু থাকলে পণ্যের তথ্য, কার্ট, চেকআউট ও অর্ডারের ডেটা স্বয়ংক্রিয়ভাবে ব্রাউজারের dataLayer ও GA4 ই-কমার্স ইভেন্টে পাঠানো হয়।'
                        : 'Automatically pushes product view, cart, checkout, and purchase e-commerce payloads into the browser dataLayer and GA4 events.'}
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={savedHasAnyId && Boolean(draft.enableEnhancedEcommerce)}
                    disabled={!savedHasAnyId}
                    onChange={(next) => setDraft((prev) => ({ ...prev, enableEnhancedEcommerce: next }))}
                    ariaLabel={isBn ? 'GA4 dataLayer চালু বা বন্ধ' : 'Toggle GA4 Enhanced E-commerce dataLayer'}
                  />
                </div>
              </div>
            </section>

            {/* B. EVENT DETAIL — 10 GA4 EVENTS AS ONE CLEAN TOGGLE LIST */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#0F766E]" />
                  <span>{isBn ? 'ইভেন্ট তালিকা (GA4)' : 'GA4 Events'}</span>
                </h2>
                {!savedHasAnyId && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <Lock className="h-3.5 w-3.5" />
                    <span>{isBn ? 'আইডি না দেওয়া পর্যন্ত লক' : 'Locked until ID is saved'}</span>
                  </span>
                )}
              </div>

              <div className="divide-y divide-slate-100">
                {GA4_EVENT_DEFINITIONS.map((def) => {
                  const isOn = savedHasAnyId && Boolean((draft.events || DEFAULT_GOOGLE_EVENTS)[def.key]);
                  const stats = eventStatsMap[def.ga4Name];
                  const count = stats?.count || 0;
                  return (
                    <div
                      key={def.key}
                      className="flex items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-semibold text-slate-900">
                            {isBn ? def.bnTrigger : def.enTrigger}
                          </span>
                          <span className="font-mono text-xs text-slate-500">{def.ga4Name}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                          {count > 0 ? (
                            <span className="text-slate-600">
                              {isBn
                                ? `শেষ: ${formatDateTime(stats.lastTimestamp, true)} · মোট ${formatNum(count, true)} বার`
                                : `Last: ${formatDateTime(stats.lastTimestamp, false)} · Total ${count}`}
                            </span>
                          ) : !savedHasAnyId ? (
                            <span className="text-slate-400">
                              {isBn ? 'সংযুক্ত নয় — বন্ধ' : 'Not connected — Off'}
                            </span>
                          ) : isOn ? (
                            <span className="font-medium text-amber-700">
                              {isBn ? 'এখনো একটাও যায়নি' : 'None sent yet'}
                            </span>
                          ) : (
                            <span className="text-slate-400">
                              {isBn ? 'বন্ধ আছে' : 'Turned off'}
                            </span>
                          )}
                        </div>
                      </div>

                      <ToggleSwitch
                        checked={isOn}
                        disabled={!savedHasAnyId}
                        onChange={(next) => updateEventToggle(def.key, next)}
                        ariaLabel={`${isBn ? def.bnTrigger : def.enTrigger} (${def.ga4Name})`}
                      />
                    </div>
                  );
                })}
              </div>
            </section>

            {/* C. GOOGLE EVENTS CHART (STRICTLY FROM THIS TAB'S LOG ONLY) */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-[#0F766E]" />
                  <span>{isBn ? 'দৈনিক গুগল ইভেন্ট চার্ট' : 'Daily Google Events Chart'}</span>
                </h2>
                {activeChartTypes.length > 0 && (
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                    {activeChartTypes.map((typeKey) => (
                      <span key={typeKey} className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-sm"
                          style={{ backgroundColor: CHART_SERIES_COLORS[typeKey] || CHART_SERIES_COLORS.other }}
                        />
                        <span className="font-mono">{typeKey}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {dailyChartData.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-sm text-slate-600">
                  {isBn
                    ? 'এখনো কোনো গুগল ইভেন্ট রেকর্ড হয়নি — আইডি সেভ করে একটি টেস্ট ইভেন্ট পাঠালে এখানে দৈনিক গ্রাফ দেখা যাবে।'
                    : 'No Google events recorded yet — save an ID and send a test event to see the daily chart.'}
                </div>
              ) : (
                <div className="w-full overflow-x-auto">
                  {(() => {
                    const maxTotal = Math.max(...dailyChartData.map((d) => d.total), 1);
                    const svgWidth = Math.max(540, dailyChartData.length * 56 + 64);
                    const svgHeight = 220;
                    const chartTop = 18;
                    const chartBottom = 176;
                    const chartHeight = chartBottom - chartTop;
                    const leftPad = 40;
                    const barWidth = Math.min(34, Math.max(18, Math.floor((svgWidth - leftPad - 24) / dailyChartData.length) - 14));

                    return (
                      <svg
                        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                        className="w-full min-w-[320px] h-auto"
                        role="img"
                        aria-label={isBn ? 'দৈনিক গুগল ইভেন্ট চার্ট' : 'Daily Google Events Chart'}
                      >
                        {/* Horizontal grid lines + Y-axis labels */}
                        {[0, 0.5, 1].map((ratio, idx) => {
                          const y = chartBottom - ratio * chartHeight;
                          const val = Math.round(maxTotal * ratio);
                          return (
                            <g key={idx}>
                              <line
                                x1={leftPad}
                                y1={y}
                                x2={svgWidth - 16}
                                y2={y}
                                className="stroke-[#E2E8F0] dark:stroke-[#24324A]"
                                strokeDasharray={idx === 0 ? undefined : '3 3'}
                              />
                              <text
                                x={leftPad - 8}
                                y={y + 4}
                                textAnchor="end"
                                className="fill-slate-500 dark:fill-slate-400 text-[11px]"
                              >
                                {formatNum(val, isBn)}
                              </text>
                            </g>
                          );
                        })}

                        {/* Stacked Bars */}
                        {dailyChartData.map((day, i) => {
                          const slotWidth = (svgWidth - leftPad - 24) / dailyChartData.length;
                          const x = leftPad + i * slotWidth + (slotWidth - barWidth) / 2;
                          let currentBottom = chartBottom;

                          return (
                            <g key={day.dateKey}>
                              {Object.entries(day.byType).map(([tKey, count]) => {
                                const segHeight = (count / maxTotal) * chartHeight;
                                const y = currentBottom - segHeight;
                                currentBottom = y;
                                return (
                                  <rect
                                    key={tKey}
                                    x={x}
                                    y={y}
                                    width={barWidth}
                                    height={Math.max(2, segHeight)}
                                    rx={2}
                                    fill={CHART_SERIES_COLORS[tKey] || CHART_SERIES_COLORS.other}
                                  >
                                    <title>{`${formatShortDay(day.dateKey, isBn)} · ${tKey}: ${formatNum(count, isBn)}`}</title>
                                  </rect>
                                );
                              })}
                              <text
                                x={x + barWidth / 2}
                                y={chartBottom - (day.total / maxTotal) * chartHeight - 5}
                                textAnchor="middle"
                                className="fill-slate-700 text-[10px] font-semibold"
                              >
                                {formatNum(day.total, isBn)}
                              </text>
                              <text
                                x={x + barWidth / 2}
                                y={chartBottom + 18}
                                textAnchor="middle"
                                className="fill-slate-500 text-[11px]"
                              >
                                {formatShortDay(day.dateKey, isBn)}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    );
                  })()}
                </div>
              )}
            </section>

            {/* D. UNIFIED EVENT LOG (ONE LOG, G5 PURCHASE AMOUNTS, CSV EXPORT) */}
            <section ref={eventLogRef} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#0F766E]" />
                  <span>{isBn ? 'গুগল ইভেন্ট লগ' : 'Google Event Log'}</span>
                </h2>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={googleEvents.length === 0}
                    onClick={handleExportCsv}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      googleEvents.length === 0
                        ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                        : 'border-teal-200 bg-teal-50/70 text-[#0F766E] hover:bg-teal-100/70'
                    }`}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{isBn ? 'CSV ডাউনলোড' : 'Export CSV'}</span>
                  </button>

                  {googleEvents.length > 0 && (
                    confirmClearLog ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            clearEventLogs();
                            setConfirmClearLog(false);
                          }}
                          className="inline-flex min-h-[38px] items-center rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                        >
                          {isBn ? 'নিশ্চিত মুছুন' : 'Confirm clear'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearLog(false)}
                          className="inline-flex min-h-[38px] items-center rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600"
                        >
                          {isBn ? 'বাতিল' : 'Cancel'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmClearLog(true)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{isBn ? 'লগ পরিষ্কার' : 'Clear log'}</span>
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Type Filter Buttons (only when entries exist) */}
              {googleEvents.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setLogTypeFilter('all')}
                    className={`min-h-[34px] rounded-full px-3 py-1 text-xs font-semibold transition-colors tabular-nums ${
                      logTypeFilter === 'all'
                        ? 'bg-[#0F766E] text-white'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {isBn ? `সব (${formatNum(googleEvents.length, true)})` : `All (${googleEvents.length})`}
                  </button>
                  {Object.entries(logTypeCounts).map(([tKey, cnt]) => (
                    <button
                      key={tKey}
                      type="button"
                      onClick={() => setLogTypeFilter(tKey)}
                      className={`min-h-[34px] rounded-full px-3 py-1 text-xs font-semibold transition-colors tabular-nums ${
                        logTypeFilter === tKey
                          ? 'bg-[#0F766E] text-white'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span className="font-mono">{tKey}</span> ({formatNum(cnt, isBn)})
                    </button>
                  ))}
                </div>
              )}

              {filteredEventLogs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-sm text-slate-600">
                  {isBn
                    ? 'এখনো কোনো গুগল ইভেন্ট রেকর্ড হয়নি — সিম্পল মোডের ৩ নম্বর ধাপ থেকে একটি টেস্ট ইভেন্ট পাঠান।'
                    : 'No Google events recorded yet — send a test event from Step 3 in Simple mode.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                        <th className="py-2.5 pr-3">{isBn ? 'সময়' : 'Time'}</th>
                        <th className="py-2.5 px-3">{isBn ? 'ইভেন্ট' : 'Event'}</th>
                        <th className="py-2.5 px-3">{isBn ? 'ক্যাম্পেইন' : 'Campaign'}</th>
                        <th className="py-2.5 px-3 text-right">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                        <th className="py-2.5 pl-3 text-right">{isBn ? 'অবস্থা' : 'Status'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredEventLogs.slice(0, 50).map((ev) => (
                        <tr key={ev.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 pr-3 text-slate-600 whitespace-nowrap tabular-nums">
                            {formatDateTime(ev.timestamp, isBn)}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-mono font-medium text-slate-900">{ev.canonicalType}</div>
                            {ev.isTest && (
                              <div className="text-[11px] text-slate-500">
                                {isBn ? 'টেস্ট ইভেন্ট' : 'Test event'}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            {ev.campaign || (isBn ? '—' : '—')}
                          </td>
                          {/* G5 Purchase Amounts: shown strictly when stored, never guessed */}
                          <td className="py-2.5 px-3 text-right font-medium text-slate-900 tabular-nums whitespace-nowrap">
                            {ev.canonicalType === 'purchase' && ev.amount !== undefined
                              ? formatCurrency(ev.amount, isBn)
                              : '—'}
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                ev.status === 'sent'
                                  ? 'text-[#0F766E]'
                                  : ev.status === 'failed'
                                    ? 'text-red-600'
                                    : 'text-amber-700'
                              }`}
                            >
                              {ev.status === 'sent'
                                ? isBn
                                  ? 'পাঠানো হয়েছে'
                                  : 'Sent'
                                : ev.status === 'failed'
                                  ? isBn
                                    ? 'ব্যর্থ'
                                    : 'Failed'
                                  : isBn
                                    ? 'অপেক্ষমাণ'
                                    : 'Pending'}
                            </span>
                            {ev.errorMessage && (
                              <div className="text-[11px] text-red-600">{ev.errorMessage}</div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* E. MERCHANT FEED DETAIL (G4 THREE-NUMBER LINE + SEARCHABLE PREVIEW + EXCLUSIONS + SETUP STEPS) */}
            <section ref={feedDetailRef} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Package className="h-4 w-4 text-[#0F766E]" />
                  <span>{isBn ? 'Merchant ফিড বিস্তারিত' : 'Merchant Feed Detail'}</span>
                </h2>
                <button
                  type="button"
                  onClick={verifyFeedAvailability}
                  disabled={feedProbe === 'checking'}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${feedProbe === 'checking' ? 'animate-spin' : ''}`} />
                  <span>{isBn ? 'ফিড যাচাই করুন' : 'Check feed'}</span>
                </button>
              </div>

              {/* G4 Three-Number Line */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-800 tabular-nums">
                <span>
                  {isBn
                    ? `মোট পণ্য ${formatNum(feedDiagnostics.total, true)} · ফিডে যাচ্ছে ${formatNum(feedDiagnostics.eligible.length, true)} · বাদ ${formatNum(feedDiagnostics.excluded.length, true)}`
                    : `Total ${feedDiagnostics.total} · In feed ${feedDiagnostics.eligible.length} · Excluded ${feedDiagnostics.excluded.length}`}
                </span>
                <span className={`text-xs font-semibold ${feedStatusText.ready ? 'text-[#0F766E]' : 'text-amber-700'}`}>
                  {isBn ? `ফিড অবস্থা: ${feedStatusText.bn}` : `Feed status: ${feedStatusText.en}`}
                </span>
              </div>

              {feedProbe === 'unavailable' && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F2A007]" />
                  <span>
                    {isBn
                      ? 'এই ঠিকানায় এখন JSON/XML ফিডের বদলে হোম পেজ আসছে — ফিড রুটগুলো হোস্টিংয়ে ডিপ্লয় হলেই লিংকগুলো সক্রিয় হবে।'
                      : 'This URL currently returns the storefront page instead of XML/JSON — deploy the updated hosting & function routes to activate it.'}
                  </span>
                </div>
              )}

              {/* Feed URLs */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-slate-500">XML (RSS 2.0 · BDT)</div>
                    <div className="truncate font-mono text-xs text-slate-800">{merchantXmlUrl}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(merchantXmlUrl, 'xml')}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border border-teal-200 bg-white px-3 py-1 text-xs font-semibold text-[#0F766E] hover:bg-teal-50"
                  >
                    {copiedUrlKey === 'xml' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedUrlKey === 'xml' ? (isBn ? 'কপি হয়েছে' : 'Copied') : isBn ? 'কপি' : 'Copy'}</span>
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-slate-500">JSON (BDT)</div>
                    <div className="truncate font-mono text-xs text-slate-800">{merchantJsonUrl}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(merchantJsonUrl, 'json')}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border border-teal-200 bg-white px-3 py-1 text-xs font-semibold text-[#0F766E] hover:bg-teal-50"
                  >
                    {copiedUrlKey === 'json' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedUrlKey === 'json' ? (isBn ? 'কপি হয়েছে' : 'Copied') : isBn ? 'কপি' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              {/* Exclusions List */}
              {feedDiagnostics.excluded.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setShowExcludedList((v) => !v)}
                    className="flex w-full items-center justify-between text-left text-xs sm:text-sm font-semibold text-amber-900"
                  >
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <AlertTriangle className="h-4 w-4 text-[#F2A007]" />
                      {isBn
                        ? `বাদ পড়া পণ্য (${formatNum(feedDiagnostics.excluded.length, true)}টি)`
                        : `Excluded products (${feedDiagnostics.excluded.length})`}
                    </span>
                    {showExcludedList ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </button>

                  {showExcludedList && (
                    <div className="divide-y divide-amber-200/60 max-h-56 overflow-y-auto">
                      {feedDiagnostics.excluded.map((item) => (
                        <div key={item.product.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                          <span className="font-medium text-slate-900">
                            {item.product.name || item.product.id}
                          </span>
                          <span className="text-amber-800">
                            {(isBn ? item.reasonsBn : item.reasonsEn).join(' · ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Searchable Preview List of Feed Products */}
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-800">
                    {isBn ? 'ফিডে থাকা পণ্যের তালিকা' : 'Products Included in Feed'}
                  </h3>
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={feedSearch}
                      onChange={(e) => setFeedSearch(e.target.value)}
                      placeholder={isBn ? 'পণ্যের নাম দিয়ে খুঁজুন…' : 'Search products…'}
                      className="w-full rounded-full border border-slate-300 bg-white pl-9 pr-3.5 py-1.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none"
                    />
                  </div>
                </div>

                {filteredFeedPreview.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs sm:text-sm text-slate-500">
                    {feedDiagnostics.eligible.length === 0
                      ? isBn
                        ? 'ফিডে যাওয়ার মতো কোনো পণ্য নেই — ছবি ও দামসহ পণ্য যোগ করুন।'
                        : 'No eligible products — add products with a price and image.'
                      : isBn
                        ? 'এই নামে কোনো পণ্য পাওয়া যায়নি।'
                        : 'No products match your search.'}
                  </div>
                ) : (
                  <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                    {filteredFeedPreview.slice(0, 60).map((item) => (
                      <div
                        key={item.product.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs sm:text-sm"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 truncate">{item.product.name}</div>
                          {item.product.category && (
                            <div className="text-xs text-slate-500 truncate">{item.product.category}</div>
                          )}
                        </div>
                        <div className="flex items-center gap-3 shrink-0 tabular-nums">
                          <span className="font-semibold text-slate-900">
                            {formatCurrency(Number(item.product.price) || 0, isBn)}
                          </span>
                          <span className={`text-xs font-medium ${item.inStock ? 'text-[#0F766E]' : 'text-amber-700'}`}>
                            {item.inStock
                              ? isBn
                                ? 'স্টকে আছে'
                                : 'In stock'
                              : isBn
                                ? 'স্টক শেষ'
                                : 'Out of stock'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Merchant Center Setup Steps (Functional Text Kept) */}
              <div className="rounded-xl bg-slate-50 p-4 space-y-2 border-t border-slate-100">
                <h3 className="text-sm font-semibold text-slate-900">
                  {isBn ? 'Google Merchant Center-এ যুক্ত করার নিয়ম' : 'How to submit in Google Merchant Center'}
                </h3>
                <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm text-slate-700 leading-relaxed">
                  <li>
                    {isBn
                      ? 'merchants.google.com-এ লগইন করে Products → Feeds-এ যান।'
                      : 'Sign in to merchants.google.com and go to Products → Feeds.'}
                  </li>
                  <li>
                    {isBn
                      ? 'Add product source থেকে "Add products from a file" / Scheduled fetch নির্বাচন করুন।'
                      : 'Choose "Add products from a file" / Scheduled fetch.'}
                  </li>
                  <li>
                    {isBn
                      ? 'উপরের XML ফিড লিংকটি পেস্ট করুন, দেশ Bangladesh এবং মুদ্রা BDT নির্বাচন করে সংরক্ষণ করুন।'
                      : 'Paste the XML feed URL above, set Country to Bangladesh and Currency to BDT, then save.'}
                  </li>
                </ol>
              </div>
            </section>

            {/* F. CAMPAIGN SECTION (ADDENDUM 10: C1 CARDS + C2 EVENT COUNTS + C3 FILTERABLE TABLE) */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Megaphone className="h-4 w-4 text-[#0F766E]" />
                  <span>{isBn ? 'ক্যাম্পেইন ভিত্তিক ফলাফল' : 'Campaign Breakdown'}</span>
                </h2>

                {/* Test Order Toggle Switch */}
                <div className="flex items-center gap-2">
                  <span className="text-xs sm:text-sm text-slate-700 tabular-nums">
                    {isBn ? 'টেস্ট অর্ডার বাদ দিন' : 'Exclude test orders'}
                    {campaignAnalytics.excludedTestCount > 0 && (
                      <span className="ml-1 text-slate-500">
                        ({formatNum(campaignAnalytics.excludedTestCount, isBn)})
                      </span>
                    )}
                  </span>
                  <ToggleSwitch
                    checked={excludeTestOrders}
                    onChange={setExcludeTestOrders}
                    ariaLabel={isBn ? 'টেস্ট অর্ডার বাদ দিন' : 'Exclude test orders'}
                  />
                </div>
              </div>

              {/* Functional explanatory line */}
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {isBn
                  ? 'Google Ads-এর লিংকে ?utm_campaign=ক্যাম্পেইনের_নাম যোগ করলে কোন ক্যাম্পেইন থেকে কতজন এলো, কতটি ইভেন্ট, অর্ডার ও বিক্রি হলো তা এখানে দেখা যাবে — এটি শুধু আপনার দোকানের নিজস্ব হিসাব।'
                  : 'Add ?utm_campaign=campaign_name to your Google Ads links to track visits, events, orders, and sales per campaign — computed strictly from your store data.'}
              </p>

              {/* C1 Campaign Summary Cards (only when >=1 named campaign exists) */}
              {campaignAnalytics.namedRows.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {campaignAnalytics.namedRows.map((row) => {
                    const topProducts = Array.from(row.products.entries())
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 2)
                      .map(([name]) => name);

                    return (
                      <div
                        key={row.key}
                        className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2"
                      >
                        <div className="font-semibold text-sm text-slate-900 truncate" title={row.name}>
                          {row.name}
                        </div>
                        <div className="text-xs text-slate-600 truncate">
                          {topProducts.length > 0
                            ? `${isBn ? 'পণ্য: ' : 'Product: '}${topProducts.join(', ')}`
                            : isBn
                              ? 'অর্ডার থেকে নির্দিষ্ট পণ্য এখনো চিহ্নিত নয়'
                              : 'No specific product recorded from orders yet'}
                        </div>
                        <div className="flex items-center gap-4 pt-1 border-t border-slate-200/70 text-xs tabular-nums">
                          <span>
                            <span className="text-slate-500">{isBn ? 'ইভেন্ট:' : 'Events:'}</span>{' '}
                            <strong className="text-slate-900">{formatNum(row.events, isBn)}</strong>
                          </span>
                          <span>
                            <span className="text-slate-500">{isBn ? 'অর্ডার:' : 'Orders:'}</span>{' '}
                            <strong className="text-[#0F766E]">{formatNum(row.orders, isBn)}</strong>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* C3 Search Box + Multi-Campaign Filter Chips */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={campaignSearch}
                    onChange={(e) => setCampaignSearch(e.target.value)}
                    placeholder={isBn ? 'ক্যাম্পেইন খুঁজুন…' : 'Search campaigns…'}
                    className="w-full rounded-full border border-slate-300 bg-white pl-9 pr-3.5 py-1.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none"
                  />
                </div>

                {campaignAnalytics.namedRows.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedCampaignChip('all')}
                      className={`min-h-[34px] rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                        selectedCampaignChip === 'all'
                          ? 'bg-[#0F766E] text-white'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {isBn ? 'সব' : 'All'}
                    </button>
                    {campaignAnalytics.namedRows.map((row) => (
                      <button
                        key={row.key}
                        type="button"
                        onClick={() => setSelectedCampaignChip(row.key)}
                        className={`min-h-[34px] max-w-[180px] truncate rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                          selectedCampaignChip === row.key
                            ? 'bg-[#0F766E] text-white'
                            : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {row.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Campaign Table (Plain Bangla headers, C2 Event column included because pixelTracker records utm_campaign) */}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                      <th className="py-2.5 pr-3">{isBn ? 'ক্যাম্পেইন' : 'Campaign'}</th>
                      {campaignAnalytics.hasAnyVisitCapture && (
                        <th className="py-2.5 px-3 text-right">{isBn ? 'এসেছে' : 'Visits'}</th>
                      )}
                      <th className="py-2.5 px-3 text-right">{isBn ? 'ইভেন্ট' : 'Events'}</th>
                      <th className="py-2.5 px-3 text-right">{isBn ? 'অর্ডার' : 'Orders'}</th>
                      <th className="py-2.5 pl-3 text-right">{isBn ? 'বিক্রি' : 'Sales'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredCampaignRows.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-3 font-medium text-slate-900">
                          <span className={row.isUnknown ? 'text-slate-600' : 'text-slate-900'}>
                            {row.name}
                          </span>
                        </td>
                        {campaignAnalytics.hasAnyVisitCapture && (
                          <td className="py-2.5 px-3 text-right text-slate-700 tabular-nums">
                            {row.isUnknown ? '—' : formatNum(row.visits, isBn)}
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-right text-slate-700 tabular-nums">
                          {formatNum(row.events, isBn)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-slate-900 tabular-nums">
                          {formatNum(row.orders, isBn)}
                        </td>
                        <td className="py-2.5 pl-3 text-right font-semibold text-[#0F766E] tabular-nums whitespace-nowrap">
                          {formatCurrency(row.revenue, isBn)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* G. SETTINGS-CHANGE HISTORY (CONDITIONAL — SHOWN ONLY IF RECORDED) */}
            {auditEntries.length > 0 && (
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-3">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <History className="h-4 w-4 text-[#0F766E]" />
                  <span>{isBn ? 'সেটিংস পরিবর্তনের ইতিহাস' : 'Settings Change History'}</span>
                </h2>
                <div className="divide-y divide-slate-100">
                  {auditEntries.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 py-2.5 text-xs sm:text-sm"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-900">{entry.staffName || entry.staffRole}</span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="text-slate-700">{entry.details || entry.action}</span>
                      </div>
                      <span className="text-xs text-slate-500 tabular-nums shrink-0">
                        {formatDateTime(entry.timestamp, isBn)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* H. GLOSSARY ("শব্দের মানে") — ADVANCED ONLY */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-3">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[#0F766E]" />
                <span>{isBn ? 'শব্দের মানে' : 'Glossary'}</span>
              </h2>
              <dl className="divide-y divide-slate-100">
                {glossaryItems.map((item) => (
                  <div key={item.term} className="py-2.5 flex flex-col sm:flex-row sm:gap-4 text-xs sm:text-sm">
                    <dt className="font-semibold text-slate-900 sm:w-44 shrink-0">{item.term}</dt>
                    <dd className="text-slate-600 leading-relaxed">{isBn ? item.bn : item.en}</dd>
                  </div>
                ))}
              </dl>
            </section>

            {/* I. SAFE OWNER DISCONNECT (DOUBLE CONFIRMATION, OWNER ONLY) */}
            {isOwner && savedHasAnyId && (
              <section className="rounded-2xl border border-red-200/80 bg-white p-5 shadow-sm space-y-3">
                <h2 className="text-base font-semibold text-red-700">
                  {isBn ? 'গুগল সংযোগ বিচ্ছিন্ন করুন' : 'Disconnect Google Tracking'}
                </h2>

                {disconnectStage === 0 && (
                  <button
                    type="button"
                    onClick={() => setDisconnectStage(1)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-4 py-1.5 text-xs sm:text-sm font-semibold text-red-700 hover:bg-red-100 transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>{isBn ? 'সংযোগ বিচ্ছিন্ন করুন' : 'Disconnect IDs'}</span>
                  </button>
                )}

                {disconnectStage === 1 && (
                  <div className="space-y-2.5 rounded-xl border border-red-200 bg-red-50/70 p-3.5 text-xs sm:text-sm text-red-900">
                    <p>
                      {isBn
                        ? 'এতে আপনার সেভ করা GA4 আইডি, Google Ads কনভার্সন আইডি, GTM আইডি ও সব কনভার্সন লেবেল মুছে যাবে। আপনি কি নিশ্চিত?'
                        : 'This will clear your saved GA4 ID, Google Ads Conversion ID, GTM ID, and all conversion labels. Are you sure?'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setDisconnectStage(2)}
                        className="inline-flex min-h-[38px] items-center rounded-full bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        {isBn ? 'হ্যাঁ, এগিয়ে যান' : 'Yes, continue'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDisconnectStage(0)}
                        className="inline-flex min-h-[38px] items-center rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        {isBn ? 'বাতিল' : 'Cancel'}
                      </button>
                    </div>
                  </div>
                )}

                {disconnectStage === 2 && (
                  <div className="space-y-2.5 rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs sm:text-sm text-red-950">
                    <p className="font-semibold">
                      {isBn
                        ? 'শেষ নিশ্চিতকরণ: মুছে ফেললে আবার নতুন করে সব আইডি বসাতে হবে।'
                        : 'Final confirmation: once cleared, you will need to re-enter all IDs manually.'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={isDisconnecting}
                        onClick={handleDisconnect}
                        className="inline-flex min-h-[38px] items-center rounded-full bg-red-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                      >
                        {isDisconnecting
                          ? isBn
                            ? 'মুছে ফেলা হচ্ছে…'
                            : 'Disconnecting…'
                          : isBn
                            ? 'হ্যাঁ, সম্পূর্ণ বিচ্ছিন্ন করুন'
                            : 'Confirm permanent disconnect'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDisconnectStage(0)}
                        className="inline-flex min-h-[38px] items-center rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        {isBn ? 'বাতিল' : 'Cancel'}
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        )}
        </div>
      </div>

      {/* MOBILE STICKY SAVE BAR (<=15% viewport height, clean single button) */}
      <div className={`fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur ${googleSubTab === 'setup' ? 'sm:hidden' : 'hidden'}`}>
        <button
          type="button"
          onClick={handleSave}
          disabled={!isDirty || isSaving}
          className={`flex w-full min-h-[44px] items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition-all ${
            isDirty && !isSaving
              ? 'bg-[#0F766E] text-white shadow-sm active:scale-[0.99]'
              : 'cursor-not-allowed bg-slate-200 text-slate-500'
          }`}
        >
          <Save className="h-4 w-4 shrink-0" />
          <span>
            {isSaving
              ? isBn
                ? 'সেভ হচ্ছে…'
                : 'Saving…'
              : isDirty
                ? isBn
                  ? 'সেভ করুন'
                  : 'Save'
                : isBn
                  ? 'পরিবর্তন হয়নি'
                  : 'No changes'}
          </span>
        </button>
      </div>
    </div>
  );
};
