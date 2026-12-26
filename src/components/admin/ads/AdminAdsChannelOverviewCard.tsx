import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Order } from '../../../types/index.ts';
import type { AdminTab } from '../AdminSidebar.tsx';
import {
  deduplicateOrdersById,
  getOrderSubtotalAmount,
  isCancelledOrSpamOrder,
  isNonRevenueOrder,
} from '../../../utils/salesAnalytics.ts';
import {
  classifyTrafficSource,
  fetchServerAnalyticsEvents,
  getEffectiveEventSource,
  getStoredAnalyticsEvents,
  mergeAnalyticsEvents,
  type AggregatedTrackingEvent,
} from '../../../utils/trackingAnalytics.ts';
import {
  ChannelSparkline,
  formatAdsCount,
  formatAdsCurrency,
  formatAdsPct,
} from './AdsCharts.tsx';

type ChannelKey = 'facebook' | 'tiktok' | 'google' | 'organic';
type ChannelPeriod = 'today' | '7d' | '30d' | 'all';

interface AdminAdsChannelOverviewCardProps {
  orders: Order[];
  isBn: boolean;
  onSelectTab: (tab: AdminTab) => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function resolveOrderChannel(order: Order): ChannelKey {
  const touch = order.attribution?.lastTouch || order.attribution?.firstTouch;
  if (!touch) return 'organic';
  const { source } = classifyTrafficSource({
    utmSource: touch.utm_source || undefined,
    referrer: touch.referrer || undefined,
    fbclid: touch.fbclid || undefined,
    ttclid: touch.ttclid || undefined,
    gclid: touch.gclid || undefined,
    gbraid: touch.gbraid || undefined,
    wbraid: touch.wbraid || undefined,
  });
  if (source === 'Facebook' || source === 'Instagram') return 'facebook';
  if (source === 'TikTok') return 'tiktok';
  if (source === 'Google / YouTube') return 'google';
  return 'organic';
}

function getStartMs(period: ChannelPeriod, nowMs: number): number {
  if (period === 'all') return 0;
  const d = new Date(nowMs);
  const startToday = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (period === 'today') return startToday;
  if (period === '7d') return startToday - 6 * DAY_MS;
  return startToday - 29 * DAY_MS;
}

export const AdminAdsChannelOverviewCard: React.FC<AdminAdsChannelOverviewCardProps> = ({
  orders,
  isBn,
  onSelectTab,
}) => {
  const [period, setPeriod] = useState<ChannelPeriod>('7d');
  const [events, setEvents] = useState<AggregatedTrackingEvent[]>(() =>
    getStoredAnalyticsEvents()
  );

  useEffect(() => {
    let alive = true;
    fetchServerAnalyticsEvents()
      .then((remote) => {
        if (!alive) return;
        setEvents(mergeAnalyticsEvents(getStoredAnalyticsEvents(), remote));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const rows = useMemo(() => {
    const nowMs = Date.now();
    const startMs = getStartMs(period, nowMs);
    const sparkDays = 7;
    const dNow = new Date(nowMs);
    const todayStart = new Date(dNow.getFullYear(), dNow.getMonth(), dNow.getDate()).getTime();

    const buckets: Record<
      ChannelKey,
      {
        key: ChannelKey;
        label: string;
        targetTab: AdminTab | null;
        orders: number;
        revenue: number;
        views: number;
        spark: number[];
      }
    > = {
      facebook: {
        key: 'facebook',
        label: 'Facebook',
        targetTab: 'facebook-ads',
        orders: 0,
        revenue: 0,
        views: 0,
        spark: Array(sparkDays).fill(0),
      },
      tiktok: {
        key: 'tiktok',
        label: 'TikTok',
        targetTab: 'tiktok-ads',
        orders: 0,
        revenue: 0,
        views: 0,
        spark: Array(sparkDays).fill(0),
      },
      google: {
        key: 'google',
        label: 'Google / YouTube',
        targetTab: 'google-ads',
        orders: 0,
        revenue: 0,
        views: 0,
        spark: Array(sparkDays).fill(0),
      },
      organic: {
        key: 'organic',
        label: isBn ? 'অর্গানিক / ডিরেক্ট' : 'Organic / Direct',
        targetTab: null,
        orders: 0,
        revenue: 0,
        views: 0,
        spark: Array(sparkDays).fill(0),
      },
    };

    const uniqueOrders = deduplicateOrdersById(orders || []);
    for (const order of uniqueOrders) {
      if (isCancelledOrSpamOrder(order)) continue;
      const ts = order.createdAt ? new Date(order.createdAt).getTime() : NaN;
      if (period !== 'all' && (!Number.isFinite(ts) || ts < startMs || ts > nowMs)) continue;

      const ch = resolveOrderChannel(order);
      const amt = isNonRevenueOrder(order) ? 0 : getOrderSubtotalAmount(order);
      buckets[ch].orders += 1;
      buckets[ch].revenue += amt;

      if (Number.isFinite(ts)) {
        const dayOffset = Math.floor((ts - (todayStart - (sparkDays - 1) * DAY_MS)) / DAY_MS);
        if (dayOffset >= 0 && dayOffset < sparkDays) {
          buckets[ch].spark[dayOffset] += amt > 0 ? amt : 1;
        }
      }
    }

    // Count real storefront views per source from aggregated analytics events (dedup by visitor+platform? count PageView/ViewContent)
    for (const ev of events) {
      if (ev.eventName !== 'PageView' && ev.eventName !== 'ViewContent') continue;
      const ts = Date.parse(ev.timestamp);
      if (period !== 'all' && (!Number.isFinite(ts) || ts < startMs || ts > nowMs)) continue;
      const effSource = getEffectiveEventSource(ev);
      let ch: ChannelKey = 'organic';
      if (effSource === 'Facebook' || effSource === 'Instagram') ch = 'facebook';
      else if (effSource === 'TikTok') ch = 'tiktok';
      else if (effSource === 'Google / YouTube') ch = 'google';
      buckets[ch].views += 1;
    }

    const list = Object.values(buckets);
    const totalRevenue = list.reduce((sum, r) => sum + r.revenue, 0);
    const totalOrders = list.reduce((sum, r) => sum + r.orders, 0);

    return list
      .map((r) => ({
        ...r,
        revenue: Math.round(r.revenue),
        sharePct:
          totalRevenue > 0
            ? Math.round((r.revenue / totalRevenue) * 1000) / 10
            : totalOrders > 0
            ? Math.round((r.orders / totalOrders) * 1000) / 10
            : 0,
        conversionPct:
          r.views > 0 ? Math.round((r.orders / r.views) * 1000) / 10 : null,
      }))
      .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders || b.views - a.views);
  }, [orders, events, period, isBn]);

  const leaderKey =
    rows[0] && (rows[0].revenue > 0 || rows[0].orders > 0) ? rows[0].key : null;

  return (
    <section
      data-testid="core-ads-overview"
      className="rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[#F1E8D3] dark:border-slate-800">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
            {isBn ? 'অ্যাডস ওভারভিউ' : 'Ads Overview'}
          </h2>
          {leaderKey && (
            <span className="text-xs font-medium text-[#0F766E] dark:text-teal-400 truncate">
              {isBn ? 'শীর্ষ:' : 'Top:'} {rows[0].label}
            </span>
          )}
        </div>

        <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
          {(
            [
              { id: 'today', bn: 'আজ', en: 'Today' },
              { id: '7d', bn: '৭ দিন', en: '7d' },
              { id: '30d', bn: '৩০ দিন', en: '30d' },
              { id: 'all', bn: 'সব', en: 'All' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPeriod(opt.id)}
              className={`h-7 px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                period === opt.id
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              {isBn ? opt.bn : opt.en}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              <th className="py-2.5 pl-4 sm:pl-5 pr-3 text-left">{isBn ? 'চ্যানেল' : 'Channel'}</th>
              <th className="py-2.5 px-3 text-right">{isBn ? 'অর্ডার' : 'Orders'}</th>
              <th className="py-2.5 px-3 text-right">{isBn ? 'বিক্রয়' : 'Revenue'}</th>
              <th className="py-2.5 px-3 text-right hidden sm:table-cell">
                {isBn ? 'কনভার্সন' : 'Conv.'}
              </th>
              <th className="py-2.5 px-3 text-right">{isBn ? 'অংশ' : 'Share'}</th>
              <th className="py-2.5 pl-3 pr-4 sm:pr-5 text-right hidden md:table-cell">
                {isBn ? 'ট্রেন্ড' : 'Trend'}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((row) => {
              const clickable = Boolean(row.targetTab);
              const isLeader = leaderKey === row.key;
              return (
                <tr
                  key={row.key}
                  onClick={() => row.targetTab && onSelectTab(row.targetTab)}
                  className={
                    clickable
                      ? 'cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors'
                      : ''
                  }
                >
                  <td className="py-3 pl-4 sm:pl-5 pr-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`font-semibold truncate ${
                          isLeader
                            ? 'text-[#0F766E] dark:text-teal-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {row.label}
                      </span>
                      {clickable && (
                        <ChevronRight className="h-3.5 w-3.5 text-slate-300 dark:text-slate-600 shrink-0" />
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                    {formatAdsCount(row.orders, isBn)}
                  </td>
                  <td className="py-3 px-3 text-right font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                    {formatAdsCurrency(row.revenue, isBn)}
                  </td>
                  <td className="py-3 px-3 text-right font-medium text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap hidden sm:table-cell">
                    {formatAdsPct(row.conversionPct, isBn)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                    <span className="font-medium text-slate-600 dark:text-slate-300">
                      {formatAdsPct(row.sharePct, isBn)}
                    </span>
                  </td>
                  <td className="py-3 pl-3 pr-4 sm:pr-5 hidden md:table-cell">
                    <div className="flex justify-end">
                      <ChannelSparkline
                        values={row.spark}
                        stroke={isLeader ? '#0F766E' : '#94A3B8'}
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
