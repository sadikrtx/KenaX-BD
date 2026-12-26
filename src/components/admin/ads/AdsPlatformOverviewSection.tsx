import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Monitor, Package, RefreshCw, Smartphone, Tablet } from 'lucide-react';
import type { LandingPageRecord, Product } from '../../../types/index.ts';
import {
  buildAnalyticsEventsFromMetaLogs,
  computeTrackingAnalyticsSummary,
  fetchServerAnalyticsEvents,
  getStoredAnalyticsEvents,
  mergeAnalyticsEvents,
  subscribeToTrackingAnalytics,
  type AggregatedTrackingEvent,
  type AnalyticsPeriod,
  type AnalyticsPlatform,
  type MetaLogBridgeServerItem,
  type TopProductRow,
} from '../../../utils/trackingAnalytics.ts';
import {
  getRecentEventLogs,
  PIXEL_EVENT_LOGGED_EVENT,
  subscribeToEventLogs,
} from '../../../utils/pixelTracker.ts';
import { buildBackendApiUrl } from '../../../lib/appEnv.ts';
import { AdsScopePicker, type AdsScopeSelection } from './AdsScopePicker.tsx';
import {
  CleanFunnelBars,
  SmoothAreaTrendChart,
  formatAdsCount,
  formatAdsCurrency,
  formatAdsPct,
  type SingleAxisPoint,
} from './AdsCharts.tsx';

interface AdsPlatformOverviewSectionProps {
  /** Strictly locks this overview to ONE platform — never renders rival platform tabs. */
  platform: AnalyticsPlatform;
  products: Product[];
  landingPages?: LandingPageRecord[];
  isBn: boolean;
}

type TrendMetricKey = 'views' | 'cart' | 'orders' | 'revenue';

const PERIOD_OPTIONS: Array<{ id: AnalyticsPeriod; bn: string; en: string }> = [
  { id: 'today', bn: 'আজ', en: 'Today' },
  { id: '7d', bn: '৭ দিন', en: '7d' },
  { id: '30d', bn: '৩০ দিন', en: '30d' },
];

export const AdsPlatformOverviewSection: React.FC<AdsPlatformOverviewSectionProps> = ({
  platform,
  products,
  landingPages = [],
  isBn,
}) => {
  const [scopeSel, setScopeSel] = useState<AdsScopeSelection>({
    scope: 'website',
    productId: '',
    landingPageSlug: '',
  });
  const [period, setPeriod] = useState<AnalyticsPeriod>('7d');
  const [compareEnabled, setCompareEnabled] = useState(false);
  const [trendMetric, setTrendMetric] = useState<TrendMetricKey>(
    platform === 'google' ? 'orders' : 'views'
  );
  const [topTab, setTopTab] = useState<'viewed' | 'carted' | 'ordered'>('ordered');

  const [localEvents, setLocalEvents] = useState<AggregatedTrackingEvent[]>(() =>
    getStoredAnalyticsEvents()
  );
  const [remoteEvents, setRemoteEvents] = useState<AggregatedTrackingEvent[]>([]);
  const [serverMetaLogs, setServerMetaLogs] = useState<MetaLogBridgeServerItem[]>([]);
  const [pixelLogTick, setPixelLogTick] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const refreshData = useCallback(async () => {
    setIsRefreshing(true);
    try {
      setLocalEvents(getStoredAnalyticsEvents());
      const [serverList, metaLogList] = await Promise.all([
        fetchServerAnalyticsEvents(),
        platform === 'meta'
          ? fetch(buildBackendApiUrl('/api/meta/logs'), { cache: 'no-store' })
              .then(async (res) => {
                const ct = String(res.headers.get('content-type') || '').toLowerCase();
                if (!res.ok || !ct.includes('application/json')) return [];
                const data = await res.json();
                return Array.isArray(data?.logs) ? data.logs : Array.isArray(data) ? data : [];
              })
              .catch(() => [])
          : Promise.resolve([]),
      ]);
      setRemoteEvents(serverList);
      if (platform === 'meta') {
        setServerMetaLogs(metaLogList);
      }
      setNowTick(Date.now());
    } finally {
      setIsRefreshing(false);
    }
  }, [platform]);

  useEffect(() => {
    refreshData();
    const unsub = subscribeToTrackingAnalytics(() => {
      setLocalEvents(getStoredAnalyticsEvents());
      setNowTick(Date.now());
    });
    const unsubPixel =
      platform === 'meta'
        ? subscribeToEventLogs(() => {
            setPixelLogTick((t) => t + 1);
            setNowTick(Date.now());
          })
        : () => {};
    const onPixelEvent = () => {
      setPixelLogTick((t) => t + 1);
      setNowTick(Date.now());
    };
    const onFocus = () => refreshData();
    const onVis = () => {
      if (document.visibilityState === 'visible') refreshData();
    };
    const poll = window.setInterval(refreshData, 30000);
    window.addEventListener('focus', onFocus);
    window.addEventListener(PIXEL_EVENT_LOGGED_EVENT, onPixelEvent);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      unsub();
      unsubPixel();
      window.clearInterval(poll);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(PIXEL_EVENT_LOGGED_EVENT, onPixelEvent);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [platform, refreshData]);

  const metaLogEvents = useMemo(() => {
    if (platform !== 'meta') return [];
    void pixelLogTick;
    return buildAnalyticsEventsFromMetaLogs(getRecentEventLogs(), serverMetaLogs);
  }, [platform, pixelLogTick, serverMetaLogs]);

  const mergedEvents = useMemo(
    () => mergeAnalyticsEvents(mergeAnalyticsEvents(localEvents, metaLogEvents), remoteEvents),
    [localEvents, metaLogEvents, remoteEvents]
  );

  // Isolated to `platform` (excludes rival paid platforms while aggregating Direct + own platform real events)
  const summary = useMemo(
    () =>
      computeTrackingAnalyticsSummary(mergedEvents, {
        platform,
        scope: scopeSel.scope,
        productId: scopeSel.productId,
        landingPageSlug: scopeSel.landingPageSlug,
        period,
        nowMs: nowTick,
        excludeRivalPlatforms: true,
        productsCatalog: products,
      }),
    [mergedEvents, platform, scopeSel, period, nowTick, products]
  );

  // Previous period summary only when Compare is toggled ON
  const prevSummary = useMemo(() => {
    if (!compareEnabled) return null;
    const shiftMs = period === 'today' ? 86400000 : period === '7d' ? 7 * 86400000 : 30 * 86400000;
    return computeTrackingAnalyticsSummary(mergedEvents, {
      platform,
      scope: scopeSel.scope,
      productId: scopeSel.productId,
      landingPageSlug: scopeSel.landingPageSlug,
      period,
      nowMs: nowTick - shiftMs,
      excludeRivalPlatforms: true,
      productsCatalog: products,
    });
  }, [compareEnabled, mergedEvents, platform, scopeSel, period, nowTick, products]);

  const stepByName = useMemo(() => {
    const map: Record<string, (typeof summary.funnel)[number]> = {};
    for (const s of summary.funnel) map[s.eventName] = s;
    return map;
  }, [summary.funnel]);

  // Platform-specific 4 KPI cards (label + big tabular value + optional delta)
  const kpis = useMemo(() => {
    const pageViews = stepByName.PageView?.count ?? 0;
    const viewContent = stepByName.ViewContent?.count ?? 0;
    const addToCart = stepByName.AddToCart?.count ?? 0;
    const purchases = stepByName.Purchase?.count ?? 0;

    if (platform === 'tiktok') {
      return [
        {
          key: 'pv',
          label: isBn ? 'পিক্সেল ভিউ' : 'Pixel Views',
          value: formatAdsCount(pageViews, isBn),
          delta: stepByName.PageView?.deltaPct ?? null,
        },
        {
          key: 'vc',
          label: isBn ? 'ভিডিও / প্রোডাক্ট ভিউ' : 'Content Views',
          value: formatAdsCount(viewContent, isBn),
          delta: stepByName.ViewContent?.deltaPct ?? null,
        },
        {
          key: 'atc',
          label: isBn ? 'কার্টে যোগ' : 'Add to Cart',
          value: formatAdsCount(addToCart, isBn),
          delta: stepByName.AddToCart?.deltaPct ?? null,
        },
        {
          key: 'pur',
          label: isBn ? 'অর্ডার কনভার্সন' : 'Conversions',
          value: formatAdsCount(purchases, isBn),
          delta: stepByName.Purchase?.deltaPct ?? null,
        },
      ];
    }

    if (platform === 'google') {
      return [
        {
          key: 'conv',
          label: isBn ? 'কনভার্সন' : 'Conversions',
          value: formatAdsCount(purchases, isBn),
          delta: stepByName.Purchase?.deltaPct ?? null,
        },
        {
          key: 'rev',
          label: isBn ? 'বিক্রয়' : 'Revenue',
          value: formatAdsCurrency(summary.totalRevenue, isBn),
          delta: summary.revenueDeltaPct,
        },
        {
          key: 'views',
          label: isBn ? 'ইউটিউব / ভিজিট' : 'Visits',
          value: formatAdsCount(pageViews, isBn),
          delta: stepByName.PageView?.deltaPct ?? null,
        },
        {
          key: 'cvr',
          label: isBn ? 'কনভার্সন হার' : 'Conversion Rate',
          value: formatAdsPct(summary.overallConversionRate, isBn),
          delta: null,
        },
      ];
    }

    // Default: Meta / Facebook Pixel KPIs
    return [
      {
        key: 'pv',
        label: isBn ? 'পেজ ভিউ' : 'Page Views',
        value: formatAdsCount(pageViews, isBn),
        delta: stepByName.PageView?.deltaPct ?? null,
      },
      {
        key: 'vc',
        label: isBn ? 'প্রোডাক্ট ভিউ' : 'Product Views',
        value: formatAdsCount(viewContent, isBn),
        delta: stepByName.ViewContent?.deltaPct ?? null,
      },
      {
        key: 'pur',
        label: isBn ? 'অর্ডার' : 'Orders',
        value: formatAdsCount(purchases, isBn),
        delta: stepByName.Purchase?.deltaPct ?? null,
      },
      {
        key: 'rev',
        label: isBn ? 'বিক্রয়' : 'Revenue',
        value: formatAdsCurrency(summary.totalRevenue, isBn),
        delta: summary.revenueDeltaPct,
      },
    ];
  }, [platform, stepByName, summary, isBn]);

  // Platform-specific Funnel labels
  const funnelSteps = useMemo(() => {
    const labelMap: Record<AnalyticsPlatform, Record<string, string>> = {
      meta: isBn
        ? {
            PageView: 'পেজ ভিউ',
            ViewContent: 'প্রোডাক্ট ভিউ',
            AddToCart: 'কার্টে যোগ',
            InitiateCheckout: 'চেকআউট',
            Purchase: 'অর্ডার',
          }
        : {
            PageView: 'Page View',
            ViewContent: 'View Content',
            AddToCart: 'Add to Cart',
            InitiateCheckout: 'Checkout',
            Purchase: 'Purchase',
          },
      tiktok: isBn
        ? {
            PageView: 'ভিজিট',
            ViewContent: 'কনটেন্ট ভিউ',
            AddToCart: 'কার্টে যোগ',
            InitiateCheckout: 'চেকআউট',
            Purchase: 'কনভার্সন',
          }
        : {
            PageView: 'Visit',
            ViewContent: 'View Content',
            AddToCart: 'Add to Cart',
            InitiateCheckout: 'Checkout',
            Purchase: 'Complete Payment',
          },
      google: isBn
        ? {
            PageView: 'ভিজিট',
            ViewContent: 'প্রোডাক্ট ভিউ',
            AddToCart: 'কার্ট',
            InitiateCheckout: 'চেকআউট শুরু',
            Purchase: 'কনভার্সন',
          }
        : {
            PageView: 'Session',
            ViewContent: 'View Item',
            AddToCart: 'Add to Cart',
            InitiateCheckout: 'Begin Checkout',
            Purchase: 'Conversion',
          },
    };
    return summary.funnel.map((s) => ({
      key: s.eventName,
      label: labelMap[platform][s.eventName] || (isBn ? s.labelBn : s.labelEn),
      count: s.count,
      conversionPct: s.conversionFromPrevPct,
    }));
  }, [summary.funnel, platform, isBn]);

  // Trend series (one axis, integer ticks)
  const metricOptions: Array<{ id: TrendMetricKey; label: string }> = useMemo(() => {
    if (platform === 'google') {
      return [
        { id: 'orders', label: isBn ? 'কনভার্সন' : 'Conversions' },
        { id: 'views', label: isBn ? 'ভিউ' : 'Views' },
        { id: 'revenue', label: isBn ? 'বিক্রয়' : 'Revenue' },
      ];
    }
    return [
      { id: 'views', label: isBn ? 'ভিউ' : 'Views' },
      { id: 'cart', label: isBn ? 'কার্ট' : 'Cart' },
      { id: 'orders', label: isBn ? 'অর্ডার' : 'Orders' },
    ];
  }, [platform, isBn]);

  const trendPoints: SingleAxisPoint[] = useMemo(() => {
    const readVal = (b: (typeof summary.trend)[number]) => {
      if (trendMetric === 'cart') return b.addToCart;
      if (trendMetric === 'orders') return b.purchases;
      if (trendMetric === 'revenue') return Math.round(b.revenue);
      return b.pageViews + b.viewContent;
    };
    return summary.trend.map((b, idx) => ({
      key: b.key,
      label: b.label,
      value: readVal(b),
      compareValue: prevSummary?.trend[idx] ? readVal(prevSummary.trend[idx]) : undefined,
    }));
  }, [summary.trend, prevSummary, trendMetric]);

  const activeTopRows: TopProductRow[] = useMemo(() => {
    const rows =
      topTab === 'viewed'
        ? summary.topViewed
        : topTab === 'carted'
        ? summary.topCarted
        : summary.topOrdered;
    return rows.slice(0, 6);
  }, [summary, topTab]);

  // Default to first non-empty top list when current tab is empty and others aren't
  useEffect(() => {
    if (summary.topOrdered.length === 0 && summary.topViewed.length > 0 && topTab === 'ordered') {
      setTopTab('viewed');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary.hasData]);

  const catalogById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const emptyText = isBn ? 'কোনো ডেটা নেই' : 'No data yet';

  return (
    <div className="space-y-6">
      {/* ONE CLEAN FILTER ROW */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <AdsScopePicker
          value={scopeSel}
          onChange={setScopeSel}
          products={products}
          landingPages={landingPages}
          isBn={isBn}
        />

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label={isBn ? 'সময়সীমা' : 'Period'}
            className="inline-flex items-center rounded-lg bg-slate-100 p-0.5"
          >
            {PERIOD_OPTIONS.map((opt) => {
              const active = period === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setPeriod(opt.id)}
                  className={`h-8 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {isBn ? opt.bn : opt.en}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setCompareEnabled((prev) => !prev)}
            aria-pressed={compareEnabled}
            className={`h-9 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              compareEnabled
                ? 'border-[#0F766E] bg-[#0F766E]/8 text-[#0F766E]'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {isBn ? 'তুলনা' : 'Compare'}
          </button>

          <button
            type="button"
            onClick={refreshData}
            disabled={isRefreshing}
            aria-label={isBn ? 'রিফ্রেশ' : 'Refresh'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 4 KPI CARDS (Label + Big Value Only) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {kpis.map((kpi) => {
          const showDelta = compareEnabled && kpi.delta !== null;
          const up = (kpi.delta ?? 0) >= 0;
          return (
            <div
              key={kpi.key}
              className="rounded-xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              <div className="text-xs font-medium text-slate-500 truncate">{kpi.label}</div>
              <div className="mt-2 flex items-baseline gap-2.5 flex-wrap">
                <span className="text-2xl sm:text-[28px] font-semibold tracking-tight text-slate-900 tabular-nums leading-none">
                  {kpi.value}
                </span>
                {showDelta && (
                  <span
                    className={`text-xs font-semibold tabular-nums ${
                      up ? 'text-[#0F766E]' : 'text-rose-600'
                    }`}
                  >
                    {up ? '+' : ''}
                    {formatAdsPct(kpi.delta, isBn)}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* FUNNEL (40%) + SMOOTH AREA TREND (60%) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-5 rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-baseline justify-between gap-2 mb-5">
            <h2 className="text-sm font-semibold text-slate-900">
              {isBn ? 'ফানেল' : 'Funnel'}
            </h2>
            {summary.overallConversionRate !== null && (
              <span className="text-xs font-medium text-slate-500 tabular-nums">
                {formatAdsPct(summary.overallConversionRate, isBn)}
              </span>
            )}
          </div>
          <CleanFunnelBars steps={funnelSteps} isBn={isBn} emptyLabel={emptyText} />
        </section>

        <section className="lg:col-span-7 rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold text-slate-900">
              {isBn ? 'ট্রেন্ড' : 'Trend'}
            </h2>
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
              {metricOptions.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setTrendMetric(m.id)}
                  className={`h-7 px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    trendMetric === m.id
                      ? 'bg-white text-[#0F766E] shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <SmoothAreaTrendChart
            data={trendPoints}
            isBn={isBn}
            valueLabel={metricOptions.find((m) => m.id === trendMetric)?.label || ''}
            formatValue={
              trendMetric === 'revenue'
                ? (n) => formatAdsCurrency(n, isBn)
                : (n) => formatAdsCount(n, isBn)
            }
            showCompare={compareEnabled}
            compareLabel={summary.previousPeriodLabelBn}
            gradientId={`ads-grad-${platform}`}
            xTickStep={period === 'today' ? 4 : period === '30d' ? 5 : 1}
            emptyLabel={emptyText}
          />
        </section>
      </div>

      {/* TOP PRODUCTS TABLE */}
      <section className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-100">
          <h2 className="text-sm font-semibold text-slate-900">
            {isBn ? 'শীর্ষ প্রোডাক্ট' : 'Top products'}
          </h2>
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
            {(
              [
                { id: 'viewed', label: isBn ? 'দেখা' : 'Viewed' },
                { id: 'carted', label: isBn ? 'কার্ট' : 'Carted' },
                { id: 'ordered', label: isBn ? 'অর্ডার' : 'Ordered' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTopTab(tab.id)}
                className={`h-7 px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  topTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {activeTopRows.length === 0 ? (
          <div className="py-12 text-center text-sm font-medium text-slate-400">{emptyText}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pl-5 pr-3 text-left">{isBn ? 'প্রোডাক্ট' : 'Product'}</th>
                  <th className="py-2.5 px-3 text-right">{isBn ? 'সংখ্যা' : 'Count'}</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">{isBn ? 'মূল্য' : 'Value'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeTopRows.map((row) => {
                  const prod = catalogById.get(row.productId);
                  return (
                    <tr key={row.productId} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3 pl-5 pr-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {row.image ? (
                            <img
                              src={row.image}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="h-9 w-9 rounded-lg object-cover shrink-0 bg-slate-100"
                            />
                          ) : (
                            <div className="h-9 w-9 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                              <Package className="h-4 w-4 text-slate-400" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate max-w-[260px] sm:max-w-[380px]">
                              {row.name}
                            </div>
                            {prod?.sku && (
                              <div className="text-[11px] font-mono text-slate-400 truncate">
                                {prod.sku}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatAdsCount(row.count, isBn)}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right font-medium text-slate-600 tabular-nums whitespace-nowrap">
                        {row.valueBdt > 0 ? formatAdsCurrency(row.valueBdt, isBn) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* COMPACT SOURCES & DEVICES */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">
            {isBn ? 'ট্রাফিক সোর্স' : 'Sources'}
          </h2>
          {summary.sources.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-400">{emptyText}</div>
          ) : (
            <div className="space-y-3">
              {summary.sources.slice(0, 5).map((row) => (
                <div key={row.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 truncate">{row.label}</span>
                    <span className="tabular-nums text-slate-500 shrink-0 ml-2">
                      <span className="font-semibold text-slate-900">
                        {formatAdsCount(row.count, isBn)}
                      </span>{' '}
                      · {formatAdsPct(row.sharePct, isBn)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0F766E]"
                      style={{ width: `${Math.max(row.count > 0 ? 4 : 0, row.sharePct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">
            {isBn ? 'ডিভাইস' : 'Devices'}
          </h2>
          {!summary.hasData ? (
            <div className="py-6 text-center text-sm text-slate-400">{emptyText}</div>
          ) : (
            <div className="space-y-3">
              {summary.devices.map((row) => {
                const Icon =
                  row.key === 'mobile' ? Smartphone : row.key === 'tablet' ? Tablet : Monitor;
                return (
                  <div key={row.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                        <Icon className="h-3.5 w-3.5 text-slate-400" />
                        {row.label}
                      </span>
                      <span className="tabular-nums text-slate-500 shrink-0 ml-2">
                        <span className="font-semibold text-slate-900">
                          {formatAdsCount(row.count, isBn)}
                        </span>{' '}
                        · {formatAdsPct(row.sharePct, isBn)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0F766E]"
                        style={{
                          width: `${Math.max(row.count > 0 ? 4 : 0, row.sharePct)}%`,
                          opacity: row.key === 'mobile' ? 1 : row.key === 'desktop' ? 0.65 : 0.4,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
