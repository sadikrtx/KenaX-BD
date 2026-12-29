import React, { useEffect, useMemo, useState } from 'react';
import {
  ShoppingBag,
  TrendingUp,
  MessageSquare,
  Calendar,
  ExternalLink,
  Printer,
} from 'lucide-react';
import type { AiBrainConfig, ChatBotDailyAggregate, Order } from '../../../types';
import { isTestOrderRecord } from '../../../lib/chatBotBrainEngine';
import { fetchChatBotOrdersApi } from '../../../lib/chatBotApiClient';
import { CHATBOT_UNIFIED_UPDATED_EVENT } from '../../../lib/chatBotUnifiedSync';
import { getEngineMeta, getSourceBotBadgeLabel } from '../../../lib/aiEngineRegistry';
import { IntegrationLogo } from '../integrations/IntegrationLogo';

interface ChatBotOrdersAnalyticsPanelProps {
  orders: Order[];
  activeBrain?: AiBrainConfig | null;
  analytics: {
    daily: ChatBotDailyAggregate[];
    byBot: Array<{
      botId: string;
      botName: string;
      conversations: number;
      orders: number;
      unanswered?: number;
      agentHandoffs?: number;
      conversionRate?: number;
    }>;
    totals: {
      conversations: number;
      orders: number;
      unanswered: number;
      agentHandoffs: number;
      conversionRate: number;
    };
    deletedConversationIds: string[];
  };
  dateFrom: string;
  dateTo: string;
  onChangeDateRange: (from: string, to: string) => void;
  onOpenConversation: (conversationId: string) => void;
  onPrintInvoice?: (order: Order) => void;
}

function isBotOrder(order: Order): boolean {
  if (!order) return false;
  return Boolean(
    order.isAiBotOrder ||
      order.orderSource === 'chatbot' ||
      order.orderSource === 'ai_bot' ||
      String(order.createdByStaffName || '').toLowerCase().includes('bot')
  );
}

function formatBnDate(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('bn-BD', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const ChatBotOrdersAnalyticsPanel: React.FC<ChatBotOrdersAnalyticsPanelProps> = ({
  orders,
  analytics,
  dateFrom,
  dateTo,
  onChangeDateRange,
  onOpenConversation,
  onPrintInvoice,
}) => {
  const [showTestOrders, setShowTestOrders] = useState(false);
  const [workerBotOrders, setWorkerBotOrders] = useState<Order[]>([]);

  useEffect(() => {
    let active = true;
    const loadWorkerOrders = async () => {
      try {
        const res = await fetchChatBotOrdersApi();
        if (!active) return;
        const normalized: Order[] = (res.orders || []).map((rec: any) => ({
          ...(rec as Order),
          id: String(rec.id || rec.orderId || ''),
          customerName: String(rec.customerName || 'কাস্টমার'),
          customerMobile: String(rec.customerMobile || rec.customerPhone || ''),
          totalAmount: Number(rec.totalAmount || 0),
          orderStatus: rec.orderStatus || 'Pending',
          createdAt: rec.createdAt || new Date().toISOString(),
          isAiBotOrder: true,
          orderSource: 'chatbot',
          botId: rec.botId,
          botName: rec.botName,
          sourceBot: rec.sourceBot,
          sourceBotLabel: rec.sourceBotLabel,
          botConversationId: rec.botConversationId || rec.conversationId,
          isTest: Boolean(rec.isTest),
          isTestOrder: Boolean(rec.isTest || rec.isTestOrder),
        })).filter((o) => Boolean(o.id));
        setWorkerBotOrders(normalized);
      } catch {}
    };
    loadWorkerOrders();
    window.addEventListener(CHATBOT_UNIFIED_UPDATED_EVENT, loadWorkerOrders);
    return () => {
      active = false;
      window.removeEventListener(CHATBOT_UNIFIED_UPDATED_EVENT, loadWorkerOrders);
    };
  }, []);

  const deletedSet = useMemo(
    () => new Set(analytics.deletedConversationIds || []),
    [analytics.deletedConversationIds]
  );

  // Merge Firestore orders + Worker/XADIK bot orders, newest first
  const botOrders = useMemo(() => {
    const mergedMap = new Map<string, Order>();
    for (const o of orders || []) {
      if (o && o.id && isBotOrder(o)) {
        mergedMap.set(o.id, o);
      }
    }
    for (const wo of workerBotOrders) {
      if (!wo || !wo.id) continue;
      const existing = mergedMap.get(wo.id);
      mergedMap.set(wo.id, existing ? { ...wo, ...existing, sourceBot: existing.sourceBot || wo.sourceBot, sourceBotLabel: existing.sourceBotLabel || wo.sourceBotLabel } : wo);
    }
    return Array.from(mergedMap.values())
      .filter((o) => {
        const isT = isTestOrderRecord(o);
        return showTestOrders ? isT : !isT;
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [orders, workerBotOrders, showTestOrders]);

  const reconciledOrderCount = Math.max(analytics.totals.orders, botOrders.length);
  const reconciledConversionRate =
    analytics.totals.conversations > 0
      ? Math.min(100, Math.round((reconciledOrderCount / analytics.totals.conversations) * 100))
      : analytics.totals.conversionRate;

  const maxDailyConv = useMemo(
    () => Math.max(1, ...analytics.daily.map((d) => d.conversations || 0)),
    [analytics.daily]
  );

  return (
    <div className="space-y-5">
      {/* Date Range + Real KPI Summary (Zero static donuts — real pre-computed aggregates!) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#0F766E]" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              কনভার্সন ও পারফরম্যান্স
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => onChangeDateRange(e.target.value, dateTo)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <span className="text-slate-400">থেকে</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => onChangeDateRange(dateFrom, e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 sm:p-5 rounded-2xl bg-[#FFF9EC]/75 border border-[#F2A007]/30">
            <div className="text-[12px] font-semibold text-slate-600">মোট কথোপকথন</div>
            <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
              {analytics.totals.conversations}
            </div>
          </div>
          <div className="p-4 sm:p-5 rounded-2xl bg-[#0F766E]/8 border border-[#0F766E]/20">
            <div className="text-[12px] font-semibold text-slate-600">বটের অর্ডার</div>
            <div className="text-xl font-bold text-[#0F766E] mt-1 tabular-nums">
              {reconciledOrderCount}
            </div>
          </div>
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <div className="text-[12px] font-semibold text-slate-600 dark:text-slate-400">
              কনভার্সন হার
            </div>
            <div className="text-xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
              {reconciledConversionRate}%
            </div>
          </div>
          <div className="p-4 sm:p-5 rounded-2xl bg-rose-50/70 border border-rose-200/80">
            <div className="text-[12px] font-semibold text-rose-700">উত্তর হয়নি</div>
            <div className="text-xl font-bold text-rose-800 mt-1 tabular-nums">
              {analytics.totals.unanswered}
            </div>
          </div>
        </div>

        {/* Per-Bot Labelled Bars (§8 & §9 comparison — replaces old 3 static donuts) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              বট অনুযায়ী কনভার্সন
            </h3>
            {analytics.byBot.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                নির্বাচিত তারিখে কোনো লাইভ ডেটা নেই।
              </div>
            ) : (
              <div className="space-y-4">
                {analytics.byBot.map((b) => {
                  const rate =
                    typeof b.conversionRate === 'number'
                      ? b.conversionRate
                      : b.conversations > 0
                        ? Math.round((b.orders / b.conversations) * 1000) / 10
                        : 0;
                  return (
                    <div key={b.botId} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {b.botName}
                        </span>
                        <span className="tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                          {b.conversations} চ্যাট → {b.orders} অর্ডার (
                          <strong className="text-[#0F766E]">{rate}%</strong>)
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0F766E]"
                          style={{ width: `${Math.min(100, Math.max(4, rate))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Per-Day Labelled Bars */}
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              দৈনিক কথোপকথন ও অর্ডার
            </h3>
            {analytics.daily.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                নির্বাচিত তারিখে কোনো দৈনিক রেকর্ড নেই।
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[220px] overflow-y-auto pr-1">
                {analytics.daily.slice(-14).map((d, idx) => {
                  const pct = Math.round(((d.conversations || 0) / maxDailyConv) * 100);
                  const convRate =
                    d.conversations > 0
                      ? ((d.orders / d.conversations) * 100).toFixed(1)
                      : '0.0';
                  return (
                    <div key={`${d.date}-${d.botId}-${idx}`} className="space-y-1">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          {d.date} · {d.botName}
                        </span>
                        <span className="tabular-nums text-slate-600">
                          {d.conversations} চ্যাট / <strong>{d.orders} অর্ডার</strong> ({convRate}%)
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#F2A007]"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bot-Only Orders Table (§8 — newest first, linked to conversation or "চ্যাট মুছে ফেলা হয়েছে") */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#0F766E]" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              বটের অর্ডার ({botOrders.length})
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setShowTestOrders((p) => !p)}
            className={`h-8 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
              showTestOrders
                ? 'bg-[#F2A007] border-[#D98B00] text-slate-950'
                : 'border-slate-200 text-slate-700'
            }`}
          >
            {showTestOrders ? 'টেস্ট অর্ডার দেখানো হচ্ছে' : 'টেস্ট অর্ডার দেখুন'}
          </button>
        </div>

        {botOrders.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            কোনো বটের অর্ডার পাওয়া যায়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4 font-semibold">অর্ডার</th>
                  <th className="py-3 px-4 font-semibold">কাস্টমার</th>
                  <th className="py-3 px-4 font-semibold">বট</th>
                  <th className="py-3 px-4 font-semibold">মোট</th>
                  <th className="py-3 px-4 font-semibold">স্ট্যাটাস</th>
                  <th className="py-3 px-4 font-semibold">কথোপকথন</th>
                  <th className="py-3 px-4 font-semibold text-right">কাজ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {botOrders.map((ord) => {
                  const convId = ord.botConversationId;
                  const chatDeleted = Boolean(convId && deletedSet.has(convId));

                  return (
                    <tr key={ord.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900 dark:text-white">
                            #{ord.id}
                          </span>
                          {isTestOrderRecord(ord) && (
                            <span className="px-1.5 py-0.2 rounded bg-[#F2A007]/25 text-amber-950 text-[11px] font-bold">
                              টেস্ট
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">{formatBnDate(ord.createdAt)}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {ord.customerName}
                        </div>
                        <div className="text-[12px] text-slate-500">{ord.customerMobile}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {(() => {
                          const botKey = ord.sourceBot || ord.botId || 'kenax';
                          const meta = getEngineMeta(botKey);
                          const label = getSourceBotBadgeLabel(botKey, ord.sourceBotLabel || ord.botName);
                          return (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-50 dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700 text-[#0F172A] dark:text-slate-200 font-semibold">
                              <IntegrationLogo id={meta.logoId} name={meta.label} size={13} />
                              <span>{label}</span>
                            </span>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-4 font-bold tabular-nums text-slate-900 dark:text-white">
                        ৳{Number(ord.totalAmount || 0).toLocaleString('en-US')}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 font-semibold">
                          {ord.orderStatus || 'Pending'}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {!convId ? (
                          <span className="text-slate-400">—</span>
                        ) : chatDeleted ? (
                          <span className="text-slate-500 italic">চ্যাট মুছে ফেলা হয়েছে</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenConversation(convId)}
                            className="inline-flex items-center gap-1 text-[#0F766E] font-semibold hover:underline cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>চ্যাট দেখুন</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {onPrintInvoice && (
                          <button
                            type="button"
                            onClick={() => onPrintInvoice(ord)}
                            aria-label="ইনভয়েস প্রিন্ট"
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
