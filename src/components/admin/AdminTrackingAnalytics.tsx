import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Globe,
  Layers,
  Monitor,
  Package,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Tablet,
  TrendingUp,
  Eye,
  CreditCard,
} from 'lucide-react';
import type { Product, SiteSettings, LandingPageRecord } from '../../types/index.ts';
import {
  computeTrackingAnalyticsSummary,
  fetchServerAnalyticsEvents,
  getStoredAnalyticsEvents,
  mergeAnalyticsEvents,
  subscribeToTrackingAnalytics,
  type AggregatedTrackingEvent,
  type AnalyticsPeriod,
  type AnalyticsPlatform,
  type AnalyticsScope,
  type TopProductRow,
  type TrendBucket,
} from '../../utils/trackingAnalytics.ts';
import { resolveSingleMetaPixelId, resolveMetaEnvironment } from '../../utils/pixelTracker.ts';

interface AdminTrackingAnalyticsProps {
  siteSettings: SiteSettings;
  products: Product[];
  landingPages?: LandingPageRecord[];
  isBn?: boolean;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBnDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function formatCount(value: number, isBn: boolean): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const formatted = safe.toLocaleString('en-US');
  return isBn ? toBnDigits(formatted) : formatted;
}

function formatCurrency(value: number, isBn: boolean): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const formatted = safe.toLocaleString('en-US');
  return `৳${isBn ? toBnDigits(formatted) : formatted}`;
}

function formatPct(value: number | null, isBn: boolean): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(1));
  return `${isBn ? toBnDigits(rounded) : rounded}%`;
}

function formatTimeShort(iso: string | null, isBn: boolean): string {
  if (!iso) return isBn ? 'এখনো কোনো ইভেন্ট নেই' : 'No events yet';
  try {
    const dt = new Date(iso);
    if (!Number.isFinite(dt.getTime())) return '—';
    const hh = String(dt.getHours()).padStart(2, '0');
    const mm = String(dt.getMinutes()).padStart(2, '0');
    const str = `${hh}:${mm}`;
    return isBn ? toBnDigits(str) : str;
  } catch {
    return '—';
  }
}

interface TrendChartProps {
  data: TrendBucket[];
  period: AnalyticsPeriod;
  isBn: boolean;
}

const AnalyticsTrendChart: React.FC<TrendChartProps> = ({ data, period, isBn }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const series = useMemo(
    () =>
      data.map((b) => ({
        ...b,
        activityTotal: b.pageViews + b.viewContent,
        checkoutAndBuy: b.initiateCheckout + b.purchases,
      })),
    [data]
  );

  const hasPoints = series.some(
    (s) => s.activityTotal > 0 || s.addToCart > 0 || s.purchases > 0 || s.initiateCheckout > 0
  );

  const maxActivity = useMemo(
    () => Math.max(4, ...series.map((s) => s.activityTotal)),
    [series]
  );
  const maxPurchases = useMemo(
    () => Math.max(2, ...series.map((s) => s.purchases)),
    [series]
  );

  const width = 760;
  const height = 230;
  const padLeft = 44;
  const padRight = 38;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const getX = (idx: number) =>
    series.length <= 1 ? padLeft + plotW / 2 : padLeft + (idx / (series.length - 1)) * plotW;
  const getYActivity = (val: number) => padTop + plotH - (val / maxActivity) * plotH;
  const getYPurchase = (val: number) => padTop + plotH - (val / maxPurchases) * plotH;

  const activityLinePath = series
    .map((s, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getYActivity(s.activityTotal).toFixed(1)}`)
    .join(' ');
  const activityAreaPath =
    series.length > 0
      ? `${activityLinePath} L ${getX(series.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${getX(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const purchaseLinePath = series
    .map((s, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getYPurchase(s.purchases).toFixed(1)}`)
    .join(' ');

  const xTickStep = period === 'today' ? 4 : period === '30d' ? 5 : 1;
  const hovered = hoverIdx !== null ? series[hoverIdx] : null;

  if (!hasPoints) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl bg-[#FAF8F4] border border-dashed border-slate-300/80 py-10 px-4 text-center">
        <TrendingUp className="h-6 w-6 text-slate-400 mb-2" />
        <p className="text-sm font-semibold text-slate-700">
          {isBn
            ? 'এই সময়ের জন্য এখনো কোনো ট্রেন্ড ডেটা নেই'
            : 'No trend data recorded for this period yet'}
        </p>
        <p className="text-xs text-slate-500 mt-1 max-w-md">
          {isBn
            ? 'স্টোরফ্রন্টে ভিজিটর পেজ ভিউ, প্রোডাক্ট ভিউ বা অর্ডার করলে গ্রাফ স্বয়ংক্রিয়ভাবে আপডেট হবে।'
            : 'The chart updates automatically as visitors browse products and complete orders.'}
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs font-medium text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#0F766E]" />
            {isBn ? 'পেজ ও প্রোডাক্ট ভিউ' : 'Page & Product Views'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#F2A007]" />
            {isBn ? 'অর্ডার সম্পন্ন' : 'Purchases'}
          </span>
        </div>
        {hovered && (
          <div className="text-xs font-semibold text-slate-800 tabular-nums">
            <span>{isBn ? toBnDigits(hovered.label) : hovered.label}</span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span className="text-[#0F766E]">
              {isBn ? 'ভিউ' : 'Views'}: {formatCount(hovered.activityTotal, isBn)}
            </span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span className="text-amber-700">
              {isBn ? 'কার্ট' : 'Cart'}: {formatCount(hovered.addToCart, isBn)}
            </span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span className="text-amber-800">
              {isBn ? 'অর্ডার' : 'Orders'}: {formatCount(hovered.purchases, isBn)}
            </span>
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[460px] h-[220px] select-none"
          role="img"
          aria-label={isBn ? 'সময় ভিত্তিক ট্র্যাকিং ট্রেন্ড চার্ট' : 'Time trend tracking chart'}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="kenaxTealTrendGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0F766E" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#0F766E" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + plotH * (1 - ratio);
            const yLabelLeft = Math.round(maxActivity * ratio);
            const yLabelRight = Math.round(maxPurchases * ratio);
            return (
              <g key={ratio}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeDasharray={ratio === 0 ? undefined : '4 4'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[10px] tabular-nums"
                >
                  {isBn ? toBnDigits(yLabelLeft) : yLabelLeft}
                </text>
                <text
                  x={width - padRight + 8}
                  y={y + 4}
                  textAnchor="start"
                  className="fill-amber-700 text-[10px] tabular-nums"
                >
                  {isBn ? toBnDigits(yLabelRight) : yLabelRight}
                </text>
              </g>
            );
          })}

          {activityAreaPath && <path d={activityAreaPath} fill="url(#kenaxTealTrendGrad)" />}
          {activityLinePath && (
            <path
              d={activityLinePath}
              fill="none"
              stroke="#0F766E"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {purchaseLinePath && (
            <path
              d={purchaseLinePath}
              fill="none"
              stroke="#F2A007"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {series.map((s, i) => {
            const x = getX(i);
            const yAct = getYActivity(s.activityTotal);
            const yPur = getYPurchase(s.purchases);
            const showLabel = i % xTickStep === 0 || i === series.length - 1;
            const isHovered = hoverIdx === i;
            return (
              <g key={s.key}>
                {isHovered && (
                  <line
                    x1={x}
                    y1={padTop}
                    x2={x}
                    y2={padTop + plotH}
                    stroke="#0F766E"
                    strokeOpacity="0.3"
                    strokeDasharray="3 3"
                  />
                )}
                {(s.activityTotal > 0 || isHovered) && (
                  <circle
                    cx={x}
                    cy={yAct}
                    r={isHovered ? 5 : 3}
                    fill="#0F766E"
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                )}
                {(s.purchases > 0 || isHovered) && (
                  <circle
                    cx={x}
                    cy={yPur}
                    r={isHovered ? 5 : 3}
                    fill="#F2A007"
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                )}
                {showLabel && (
                  <text
                    x={x}
                    y={height - 10}
                    textAnchor="middle"
                    className="fill-slate-500 text-[10px] tabular-nums"
                  >
                    {isBn ? toBnDigits(s.label) : s.label}
                  </text>
                )}
                <rect
                  x={x - Math.max(8, plotW / Math.max(1, series.length) / 2)}
                  y={padTop}
                  width={Math.max(16, plotW / Math.max(1, series.length))}
                  height={plotH}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIdx(i)}
                  onClick={() => setHoverIdx(i)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

export const AdminTrackingAnalytics: React.FC<AdminTrackingAnalyticsProps> = ({
  siteSettings,
  products,
  landingPages = [],
  isBn = true,
}) => {
  const [platform, setPlatform] = useState<AnalyticsPlatform>('meta');
  const [scope, setScope] = useState<AnalyticsScope>('website');
  const [period, setPeriod] = useState<AnalyticsPeriod>('today');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [selectedLandingSlug, setSelectedLandingSlug] = useState<string>('');
  const [topListTab, setTopListTab] = useState<'viewed' | 'carted' | 'ordered'>('viewed');

  const [localEvents, setLocalEvents] = useState<AggregatedTrackingEvent[]>(() =>
    getStoredAnalyticsEvents()
  );
  const [remoteEvents, setRemoteEvents] = useState<AggregatedTrackingEvent[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const refreshData = useCallback(async () => {
    setIsRefreshing(true);
    try {
      setLocalEvents(getStoredAnalyticsEvents());
      const serverList = await fetchServerAnalyticsEvents();
      setRemoteEvents(serverList);
      setNowTick(Date.now());
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    refreshData();
    const unsub = subscribeToTrackingAnalytics(() => {
      setLocalEvents(getStoredAnalyticsEvents());
      setNowTick(Date.now());
    });
    const onFocus = () => {
      refreshData();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshData();
    };
    const poll = window.setInterval(() => {
      refreshData();
    }, 30000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      unsub();
      window.clearInterval(poll);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshData]);

  const mergedEvents = useMemo(
    () => mergeAnalyticsEvents(localEvents, remoteEvents),
    [localEvents, remoteEvents]
  );

  // Build product & landing page selector lists (real catalog + any seen in events)
  const productOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      map.set(p.id, p.banglaName || p.name);
    }
    for (const ev of mergedEvents) {
      if (ev.productId && !map.has(ev.productId)) {
        map.set(ev.productId, ev.productName || ev.productId);
      }
      if (ev.items) {
        for (const it of ev.items) {
          if (it.id && !map.has(it.id)) map.set(it.id, it.name || it.id);
        }
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [products, mergedEvents]);

  const landingPageOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const lp of landingPages) {
      if (lp.slug) map.set(lp.slug.toLowerCase(), lp.name || lp.slug);
    }
    for (const ev of mergedEvents) {
      if (ev.landingPageSlug && !map.has(ev.landingPageSlug)) {
        map.set(ev.landingPageSlug, ev.landingPageSlug);
      }
    }
    return Array.from(map.entries()).map(([slug, name]) => ({ slug, name }));
  }, [landingPages, mergedEvents]);

  // Default selectors smoothly when switching to single-product or single-landing-page tab
  useEffect(() => {
    if (scope === 'product' && !selectedProductId && productOptions.length > 0) {
      setSelectedProductId(productOptions[0].id);
    }
  }, [scope, selectedProductId, productOptions]);

  useEffect(() => {
    if (scope === 'landing_page' && !selectedLandingSlug && landingPageOptions.length > 0) {
      setSelectedLandingSlug(landingPageOptions[0].slug);
    }
  }, [scope, selectedLandingSlug, landingPageOptions]);

  const summary = useMemo(
    () =>
      computeTrackingAnalyticsSummary(mergedEvents, {
        platform,
        scope,
        productId: selectedProductId,
        landingPageSlug: selectedLandingSlug,
        period,
        nowMs: nowTick,
        productsCatalog: products,
      }),
    [mergedEvents, platform, scope, selectedProductId, selectedLandingSlug, period, nowTick, products]
  );

  const metaPixelId = resolveSingleMetaPixelId(siteSettings?.advertiserSettings?.meta?.pixelId);
  const { isTest: isTestEnv } = resolveMetaEnvironment();
  const tiktokPixelId = siteSettings?.advertiserSettings?.tiktok?.pixelId?.trim() || '';
  const googleTagId =
    siteSettings?.advertiserSettings?.google?.ga4MeasurementId?.trim() ||
    siteSettings?.advertiserSettings?.google?.googleAdsConversionId?.trim() ||
    '';

  const platformConfig = useMemo(
    () => ({
      meta: {
        labelBn: 'ফেসবুক',
        subBn: `Meta Pixel · ${metaPixelId}${isTestEnv ? ' · TEST' : ''}`,
        configured: true,
      },
      tiktok: {
        labelBn: 'TikTok Ads',
        subBn: tiktokPixelId
          ? `TikTok Pixel · ${tiktokPixelId}`
          : isBn
          ? 'TikTok Pixel এখনো সংযুক্ত হয়নি'
          : 'TikTok Pixel not connected yet',
        configured: Boolean(tiktokPixelId),
      },
      google: {
        labelBn: 'Google Ads / YouTube',
        subBn: googleTagId
          ? `GA4 / Ads · ${googleTagId}`
          : isBn
          ? 'Google Tag এখনো সংযুক্ত হয়নি'
          : 'Google Tag not connected yet',
        configured: Boolean(googleTagId),
      },
    }),
    [metaPixelId, isTestEnv, tiktokPixelId, googleTagId, isBn]
  );

  const activeTopRows: TopProductRow[] =
    topListTab === 'viewed'
      ? summary.topViewed
      : topListTab === 'carted'
      ? summary.topCarted
      : summary.topOrdered;

  const kpiIcons = [Eye, Package, ShoppingCart, CreditCard, ShoppingBag];
  const funnelColors = ['#0F766E', '#115E59', '#0D9488', '#D97706', '#F2A007'];
  const maxFunnelCount = Math.max(1, ...summary.funnel.map((f) => f.count));

  return (
    <section
      aria-label={isBn ? 'অ্যানালিটিক্স ও ট্র্যাকিং ড্যাশবোর্ড' : 'Analytics & Tracking Dashboard'}
      className="space-y-4"
    >
      {/* HEADER + SERIAL PLATFORM TABS + LIVE VISITORS */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F766E]/10 text-[#0F766E]">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 leading-tight">
                {isBn ? 'অ্যানালিটিক্স ও ট্র্যাকিং ড্যাশবোর্ড' : 'Analytics & Tracking'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {platformConfig[platform].subBn}
                <span className="mx-1.5 text-slate-300">·</span>
                {isBn ? 'সর্বশেষ আপডেট:' : 'Last event:'} {formatTimeShort(summary.lastUpdatedAt, isBn)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Live Visitors Counter (strictly real active count in last 5 min) */}
            <div className="inline-flex items-center gap-2 rounded-xl bg-[#FAF8F4] border border-slate-200/80 px-3 py-2 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 tabular-nums">
              <Activity
                className={`h-3.5 w-3.5 ${
                  summary.liveVisitors > 0 ? 'text-[#0F766E]' : 'text-slate-400'
                }`}
              />
              <span>{isBn ? 'লাইভ ভিজিটর:' : 'Live:'}</span>
              <span className="text-sm font-bold text-[#0F766E]">
                {formatCount(summary.liveVisitors, isBn)}
              </span>
            </div>

            <button
              type="button"
              onClick={refreshData}
              disabled={isRefreshing}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{isBn ? 'রিফ্রেশ' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Serial Platform Tabs: Facebook -> TikTok -> Google */}
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div
              role="tablist"
              aria-label={isBn ? 'অ্যাড প্ল্যাটফর্ম' : 'Ad Platforms'}
              className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-[#FAF8F4] p-1 border border-slate-200/80"
            >
              {(['meta', 'tiktok', 'google'] as AnalyticsPlatform[]).map((p) => {
                const active = platform === p;
                return (
                  <button
                    key={p}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPlatform(p)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#0F766E] text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                    }`}
                  >
                    {platformConfig[p].labelBn}
                  </button>
                );
              })}
            </div>

            {/* Period Selector: আজ / ৭ দিন / ৩০ দিন */}
            <div
              role="tablist"
              aria-label={isBn ? 'সময়সীমা' : 'Period'}
              className="inline-flex items-center gap-1 rounded-xl bg-[#FAF8F4] p-1 border border-slate-200/80"
            >
              {(
                [
                  { id: 'today', labelBn: 'আজ', labelEn: 'Today' },
                  { id: '7d', labelBn: '৭ দিন', labelEn: '7d' },
                  { id: '30d', labelBn: '৩০ দিন', labelEn: '30d' },
                ] as const
              ).map((opt) => {
                const active = period === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPeriod(opt.id)}
                    className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#F2A007] text-slate-950 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isBn ? opt.labelBn : opt.labelEn}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3 Distinct Scope Filter Tabs */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div
              role="tablist"
              aria-label={isBn ? 'রিপোর্টের ধরন' : 'Report Scope'}
              className="flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  {
                    id: 'website',
                    labelBn: 'সম্পূর্ণ ওয়েবসাইট',
                    labelEn: 'Full Website',
                    Icon: Globe,
                  },
                  {
                    id: 'product',
                    labelBn: 'একক প্রোডাক্ট অ্যাডস',
                    labelEn: 'Single Product',
                    Icon: Package,
                  },
                  {
                    id: 'landing_page',
                    labelBn: 'একক ল্যান্ডিং পেজ',
                    labelEn: 'Single Landing Page',
                    Icon: Layers,
                  },
                ] as const
              ).map(({ id, labelBn, labelEn, Icon }) => {
                const active = scope === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setScope(id)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{isBn ? labelBn : labelEn}</span>
                  </button>
                );
              })}
            </div>

            {scope === 'product' && (
              <div className="w-full sm:w-64">
                <select
                  aria-label={isBn ? 'প্রোডাক্ট নির্বাচন করুন' : 'Select Product'}
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm font-medium text-slate-800 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                >
                  {productOptions.length === 0 ? (
                    <option value="">
                      {isBn ? 'কোনো প্রোডাক্ট পাওয়া যায়নি' : 'No products found'}
                    </option>
                  ) : (
                    productOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {scope === 'landing_page' && (
              <div className="w-full sm:w-64">
                <select
                  aria-label={isBn ? 'ল্যান্ডিং পেজ নির্বাচন করুন' : 'Select Landing Page'}
                  value={selectedLandingSlug}
                  onChange={(e) => setSelectedLandingSlug(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm font-medium text-slate-800 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                >
                  {landingPageOptions.length === 0 ? (
                    <option value="">
                      {isBn ? 'কোনো ল্যান্ডিং পেজ নেই' : 'No landing pages yet'}
                    </option>
                  ) : (
                    landingPageOptions.map((opt) => (
                      <option key={opt.slug} value={opt.slug}>
                        {opt.name} (/lp/{opt.slug})
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* UNCONFIGURED PLATFORM NOTICE (TikTok / Google honest empty state) */}
      {!platformConfig[platform].configured && !summary.hasData && (
        <div className="rounded-2xl border border-amber-200 bg-[#FAF8F4] px-4 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-slate-900">
              {platformConfig[platform].labelBn} — {isBn ? 'এখনো ইভেন্ট ডেটা আসেনি' : 'No events recorded yet'}
            </p>
            <p className="text-xs text-slate-600 mt-0.5">
              {isBn
                ? 'এই প্ল্যাটফর্মের পিক্সেল বা ট্যাগ সংযুক্ত হলে এখানকার ফানেল, গ্রাফ ও টপ প্রোডাক্ট আলাদাভাবে দেখা যাবে। কোনো নকল সংখ্যা দেখানো হয় না।'
                : 'Connect this platform pixel/tag to start aggregating its funnel, trends, and top products separately.'}
            </p>
          </div>
        </div>
      )}

      {/* KPI STRIP (5 Funnel Summary Cards — Single-Elevation, Tabular Numerals) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {summary.funnel.map((step, idx) => {
          const Icon = kpiIcons[idx] || Eye;
          const delta = step.deltaPct;
          const isPositive = delta !== null && delta >= 0;
          return (
            <div
              key={step.eventName}
              className="bg-white border border-slate-200/80 rounded-2xl p-3.5 sm:p-4 shadow-sm flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 truncate">
                  {isBn ? step.labelBn : step.labelEn}
                </span>
                <Icon className="h-4 w-4 shrink-0 text-[#0F766E]" />
              </div>

              <div>
                <div className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {formatCount(step.count, isBn)}
                </div>
                {step.eventName === 'Purchase' && (
                  <div className="text-xs font-semibold text-[#0F766E] mt-0.5 tabular-nums">
                    {formatCurrency(step.valueBdt, isBn)}
                  </div>
                )}
              </div>

              <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1 tabular-nums">
                {delta !== null ? (
                  <>
                    <span
                      className={`inline-flex items-center font-semibold ${
                        isPositive ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {isPositive ? (
                        <ArrowUpRight className="h-3 w-3" />
                      ) : (
                        <ArrowDownRight className="h-3 w-3" />
                      )}
                      {formatPct(Math.abs(delta), isBn)}
                    </span>
                    <span className="truncate">{summary.previousPeriodLabelBn}</span>
                  </>
                ) : (
                  <span className="truncate">
                    {summary.hasPreviousData
                      ? `${isBn ? 'আগে:' : 'Prev:'} ${formatCount(step.previousCount, isBn)}`
                      : isBn
                      ? 'আগের সময়ের ডেটা নেই'
                      : 'No prior data'}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* FUNNEL BREAKDOWN + CONVERSION / DROP-OFF */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {isBn ? 'কনভার্সন ফানেল' : 'Conversion Funnel'}
            </h3>
            <p className="text-xs text-slate-500 tabular-nums">
              {isBn
                ? 'পেজ ভিউ → প্রোডাক্ট ভিউ → কার্টে যোগ → চেকআউট শুরু → অর্ডার সম্পন্ন'
                : 'PageView → ViewContent → AddToCart → InitiateCheckout → Purchase'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-slate-600 tabular-nums">
            <span>
              {isBn ? 'সামগ্রিক কনভার্সন:' : 'Conversion:'}{' '}
              <strong className="text-[#0F766E]">
                {formatPct(summary.overallConversionRate, isBn)}
              </strong>
            </span>
            <span className="text-slate-300">·</span>
            <span>
              {isBn ? 'গড় অর্ডার:' : 'AOV:'}{' '}
              <strong className="text-slate-900">
                {formatCurrency(summary.avgOrderValue, isBn)}
              </strong>
            </span>
          </div>
        </div>

        {!summary.hasData ? (
          <div className="rounded-xl bg-[#FAF8F4] border border-dashed border-slate-300/80 px-4 py-8 text-center">
            <p className="text-sm font-semibold text-slate-700">
              {isBn
                ? 'নির্বাচিত ফিল্টারে এখনো কোনো ইভেন্ট পাওয়া যায়নি'
                : 'No events recorded for this selection yet'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {isBn
                ? 'একজন কাস্টমার প্রোডাক্ট → কার্ট → চেকআউট ফ্লো শেষ করলেই ফানেল সাথে সাথে আপডেট হবে।'
                : 'Funnel counts update immediately as guests browse, add to cart, and start checkout.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {summary.funnel.map((step, idx) => {
              const barPct = Math.max(
                step.count > 0 ? 4 : 0,
                Math.min(100, (step.count / maxFunnelCount) * 100)
              );
              const color = funnelColors[idx] || '#0F766E';
              return (
                <div key={step.eventName} className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#FAF8F4] border border-slate-200 text-[11px] font-bold text-slate-700 tabular-nums">
                        {isBn ? toBnDigits(idx + 1) : idx + 1}
                      </span>
                      <span className="font-semibold text-slate-900 truncate">
                        {isBn ? step.labelBn : step.labelEn}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs tabular-nums">
                      <span className="font-bold text-slate-900">
                        {formatCount(step.count, isBn)}
                      </span>
                      {idx > 0 && step.conversionFromPrevPct !== null && (
                        <span className="text-emerald-700 font-semibold">
                          {isBn ? 'কনভার্ট:' : 'Conv:'} {formatPct(step.conversionFromPrevPct, isBn)}
                        </span>
                      )}
                      {idx > 0 && step.dropOffPct !== null && step.dropOffCount > 0 && (
                        <span className="text-rose-700 font-medium">
                          {isBn ? 'ড্রপ-অফ:' : 'Drop:'} {formatCount(step.dropOffCount, isBn)} (
                          {formatPct(step.dropOffPct, isBn)})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="h-3 w-full rounded-full bg-[#FAF8F4] overflow-hidden border border-slate-200/70">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${barPct}%`,
                        backgroundColor: color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* TIME TREND GRAPH */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {isBn ? `সময় ভিত্তিক গ্রাফ (${summary.periodLabelBn})` : `Time Trend (${summary.periodLabelBn})`}
            </h3>
            <p className="text-xs text-slate-500">
              {period === 'today'
                ? isBn
                  ? 'ঘণ্টা অনুযায়ী ভিজিটর ও অর্ডার'
                  : 'Hourly views and orders today'
                : isBn
                ? 'দিন অনুযায়ী ভিজিটর ও অর্ডার'
                : 'Daily views and orders'}
            </p>
          </div>
          <div className="text-xs font-medium text-slate-600 tabular-nums">
            {isBn ? 'মোট ইভেন্ট:' : 'Total events:'}{' '}
            <strong className="text-slate-900">{formatCount(summary.totalEvents, isBn)}</strong>
          </div>
        </div>

        <AnalyticsTrendChart data={summary.trend} period={period} isBn={isBn} />
      </div>

      {/* 2-COLUMN INSIGHTS: TRAFFIC SOURCES + DEVICE BREAKDOWN */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Traffic Sources */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900">
              {isBn ? 'ট্রাফিক সোর্স' : 'Traffic Sources'}
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">
              {formatCount(summary.sources.length, isBn)} {isBn ? 'টি উৎস' : 'sources'}
            </span>
          </div>

          {summary.sources.length === 0 ? (
            <div className="rounded-xl bg-[#FAF8F4] border border-dashed border-slate-300/80 py-6 text-center text-xs text-slate-500">
              {isBn ? 'এখনো কোনো ট্রাফিক সোর্স ডেটা নেই।' : 'No traffic source data yet.'}
            </div>
          ) : (
            <div className="space-y-3">
              {summary.sources.map((row) => (
                <div key={row.key} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                    <span className="font-semibold text-slate-800 truncate">{row.label}</span>
                    <span className="text-xs text-slate-600 tabular-nums shrink-0">
                      <strong className="text-slate-900">{formatCount(row.count, isBn)}</strong>{' '}
                      ({formatPct(row.sharePct, isBn)})
                      {row.purchases > 0 && (
                        <>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span className="text-[#0F766E] font-semibold">
                            {formatCount(row.purchases, isBn)} {isBn ? 'অর্ডার' : 'orders'}
                          </span>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#FAF8F4] overflow-hidden border border-slate-200/70">
                    <div
                      className="h-full rounded-full bg-[#0F766E]"
                      style={{ width: `${Math.max(row.count > 0 ? 4 : 0, Math.min(100, row.sharePct))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Device Breakdown */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900">
              {isBn ? 'ডিভাইস বিভাজন' : 'Device Breakdown'}
            </h3>
            <span className="text-xs text-slate-500">
              {isBn ? 'মোবাইল / ডেস্কটপ / ট্যাবলেট' : 'Mobile / Desktop / Tablet'}
            </span>
          </div>

          {!summary.hasData ? (
            <div className="rounded-xl bg-[#FAF8F4] border border-dashed border-slate-300/80 py-6 text-center text-xs text-slate-500">
              {isBn ? 'এখনো কোনো ডিভাইস ডেটা নেই।' : 'No device breakdown data yet.'}
            </div>
          ) : (
            <div className="space-y-3">
              {summary.devices.map((row) => {
                const Icon =
                  row.key === 'mobile'
                    ? Smartphone
                    : row.key === 'tablet'
                    ? Tablet
                    : Monitor;
                const barColor =
                  row.key === 'mobile'
                    ? '#0F766E'
                    : row.key === 'desktop'
                    ? '#F2A007'
                    : '#64748B';
                return (
                  <div key={row.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                      <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
                        <Icon className="h-4 w-4 text-slate-500" />
                        {row.label}
                      </span>
                      <span className="text-xs text-slate-600 tabular-nums shrink-0">
                        <strong className="text-slate-900">{formatCount(row.count, isBn)}</strong>{' '}
                        ({formatPct(row.sharePct, isBn)})
                        {row.purchases > 0 && (
                          <>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="text-[#0F766E] font-semibold">
                              {formatCount(row.purchases, isBn)} {isBn ? 'অর্ডার' : 'orders'}
                            </span>
                          </>
                        )}
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-[#FAF8F4] overflow-hidden border border-slate-200/70">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(row.count > 0 ? 4 : 0, Math.min(100, row.sharePct))}%`,
                          backgroundColor: barColor,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* TOP PRODUCTS (Viewed / Carted / Ordered) */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {isBn ? 'শীর্ষ প্রোডাক্ট তালিকা' : 'Top Products'}
            </h3>
            <p className="text-xs text-slate-500">
              {isBn
                ? 'কোন প্রোডাক্ট বেশি দেখা হচ্ছে, কার্টে যোগ হচ্ছে ও অর্ডার হচ্ছে'
                : 'Most viewed, carted, and ordered products'}
            </p>
          </div>

          <div
            role="tablist"
            aria-label={isBn ? 'প্রোডাক্ট তালিকা' : 'Top product lists'}
            className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-[#FAF8F4] p-1 border border-slate-200/80"
          >
            {(
              [
                { id: 'viewed', labelBn: 'বেশি দেখা', labelEn: 'Most Viewed' },
                { id: 'carted', labelBn: 'বেশি কার্টে যোগ', labelEn: 'Most Carted' },
                { id: 'ordered', labelBn: 'বেশি অর্ডার', labelEn: 'Most Ordered' },
              ] as const
            ).map((tab) => {
              const active = topListTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTopListTab(tab.id)}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#0F766E] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isBn ? tab.labelBn : tab.labelEn}
                </button>
              );
            })}
          </div>
        </div>

        {activeTopRows.length === 0 ? (
          <div className="rounded-xl bg-[#FAF8F4] border border-dashed border-slate-300/80 py-7 px-4 text-center text-xs text-slate-500">
            {isBn
              ? 'এই তালিকায় দেখানোর মতো এখনো কোনো প্রোডাক্ট ইভেন্ট নেই।'
              : 'No product events recorded for this list yet.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2 pr-3">{isBn ? 'প্রোডাক্ট' : 'Product'}</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">
                    {topListTab === 'viewed'
                      ? isBn
                        ? 'ভিউ সংখ্যা'
                        : 'Views'
                      : topListTab === 'carted'
                      ? isBn
                        ? 'কার্টে যোগ'
                        : 'Add to Cart'
                      : isBn
                      ? 'অর্ডার সংখ্যা'
                      : 'Orders'}
                  </th>
                  <th className="py-2 pl-3 text-right whitespace-nowrap">
                    {isBn ? 'মোট মূল্য' : 'Value'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeTopRows.map((row, idx) => (
                  <tr key={row.productId} className="hover:bg-[#FAF8F4]/80 transition-colors">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-xs font-bold text-slate-400 w-5 shrink-0 tabular-nums">
                          {isBn ? toBnDigits(idx + 1) : idx + 1}
                        </span>
                        {row.image ? (
                          <img
                            src={row.image}
                            alt={row.name}
                            className="h-9 w-9 rounded-lg object-cover border border-slate-200 shrink-0"
                            loading="lazy"
                          />
                        ) : (
                          <div className="h-9 w-9 rounded-lg bg-[#FAF8F4] border border-slate-200 flex items-center justify-center shrink-0">
                            <Package className="h-4 w-4 text-slate-400" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate max-w-[260px] sm:max-w-[380px]">
                            {row.name}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {isBn ? 'আইডি:' : 'ID:'} {row.productId}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatCount(row.count, isBn)}
                    </td>
                    <td className="py-2.5 pl-3 text-right text-sm font-semibold text-[#0F766E] tabular-nums whitespace-nowrap">
                      {formatCurrency(row.valueBdt, isBn)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* PRIVACY SAFEGUARD NOTE */}
      <div className="flex items-center gap-2 text-xs text-slate-600 px-1">
        <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F766E]" />
        <span>
          {isBn
            ? 'গোপনীয়তা সুরক্ষিত: এখানে শুধুই সমষ্টিগত সাইট ইভেন্ট দেখানো হয় — কোনো কাস্টমারের ফোন, নাম বা ঠিকানা সংরক্ষণ করা হয় না।'
            : 'Privacy protected: only aggregated site events are stored — no customer phone, name, or address is recorded.'}
        </span>
      </div>
    </section>
  );
};
