import React from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Package,
  Plug,
  Loader2,
  PowerOff,
} from 'lucide-react';
import type { AiBrainConfig } from '../../../types';
import { IntegrationLogo } from '../integrations/IntegrationLogo';
import { getEngineMeta } from '../../../lib/aiEngineRegistry';
import { readXadikHandshakeSnapshot } from '../../../lib/aiStatusSnapshot';

interface ChatBotHeaderCardProps {
  activeBrain: AiBrainConfig | null;
  connectedCount: number;
  liveProductsCount: number;
  testingConnection: boolean;
  onRunConnectionTest: () => Promise<void>;
  refreshingOverview?: boolean;
  onNavigateToIntegration?: () => void;
}

function formatBnTime(iso?: string): string {
  if (!iso) return 'এখনো টেস্ট হয়নি';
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

export const ChatBotHeaderCard: React.FC<ChatBotHeaderCardProps> = ({
  activeBrain,
  connectedCount,
  liveProductsCount,
  testingConnection,
  onRunConnectionTest,
  refreshingOverview = false,
  onNavigateToIntegration,
}) => {
  const engineMeta = getEngineMeta(activeBrain?.provider || activeBrain?.id);
  const isOff = Boolean(activeBrain?.isOff || engineMeta.isOff);
  const isXadik = engineMeta.key === 'xadik_ai';
  const isBuiltIn = engineMeta.isBuiltIn;
  const hasEvidenceConnected = Boolean(
    !isOff &&
      activeBrain &&
      activeBrain.isConnected &&
      (activeBrain.hasKey || isBuiltIn || isXadik) &&
      activeBrain.lastTestOk !== false
  );
  const testFailed = Boolean(!isOff && activeBrain && activeBrain.lastTestOk === false);

  const xadikSnap = isXadik ? readXadikHandshakeSnapshot() : null;
  const xadikLogo =
    isXadik && xadikSnap?.botLogoUrl && /^https:\/\//i.test(xadikSnap.botLogoUrl)
      ? xadikSnap.botLogoUrl
      : '';
  const displayTitle = isXadik
    ? xadikSnap?.botName || activeBrain?.name || engineMeta.labelBn
    : activeBrain?.name || engineMeta.labelBn;

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-4 sm:p-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="shrink-0 mt-0.5">
            {xadikLogo ? (
              <img
                src={xadikLogo}
                alt={displayTitle}
                className="w-11 h-11 rounded-2xl object-cover border border-[#E5EAF1] dark:border-slate-700"
              />
            ) : (
              <IntegrationLogo id={engineMeta.logoId} name={displayTitle} size={44} />
            )}
          </div>

          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 data-no-translate="true" className="text-[18px] font-bold text-[#0F172A] dark:text-white tracking-tight">
                {displayTitle}
              </h1>

              {isOff ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[11.5px] font-semibold">
                  <PowerOff className="w-3.5 h-3.5" />
                  <span>বন্ধ (OFF)</span>
                </span>
              ) : hasEvidenceConnected ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11.5px] font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isXadik ? 'সক্রিয় · XADIK সিঙ্ক চালু' : 'সক্রিয় ইঞ্জিন'}</span>
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11.5px] font-semibold ${
                    testFailed
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>{testFailed ? 'যাচাই ব্যর্থ' : 'সংযুক্ত নয়'}</span>
                </span>
              )}

              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#F8FAFC] dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700 text-[#475569] dark:text-slate-300 text-[11.5px] font-medium tabular-nums">
                <Package className="w-3.5 h-3.5 text-[#64748B]" />
                <span>পণ্য: {liveProductsCount}টি</span>
              </span>

              {refreshingOverview && (
                <span className="inline-flex items-center gap-1 text-[11.5px] text-[#64748B]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F766E]" />
                  <span>আপডেট হচ্ছে...</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[#64748B] dark:text-slate-400 tabular-nums">
              {!isOff && (
                <span>
                  মডেল:{' '}
                  <strong className="font-mono text-[11.5px] text-[#0F172A] dark:text-slate-200">
                    {activeBrain?.model || engineMeta.defaultModel}
                  </strong>
                </span>
              )}
              <span>প্রস্তুত মোড: {connectedCount}/৮</span>
              <span>
                {isOff
                  ? 'স্টোরফ্রন্ট চ্যাট বাবল লুকানো এবং AI উত্তর বন্ধ আছে'
                  : isXadik
                    ? 'নতুন মেসেজ ও অর্ডার KenaX ↔ XADIK দুই দিকেই সিঙ্ক হবে'
                    : 'মেসেজ ও অর্ডার শুধুমাত্র KenaX-এ সংরক্ষিত থাকবে'}
              </span>
              {!isOff && <span>শেষ যাচাই: {formatBnTime(activeBrain?.lastTestedAt)}</span>}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!activeBrain || testingConnection || isOff}
            onClick={onRunConnectionTest}
            className="h-9 px-3.5 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13.5px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-default transition-colors"
          >
            {testingConnection ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>{isOff ? 'চ্যাটবট বন্ধ' : 'কানেকশন টেস্ট'}</span>
          </button>

          {onNavigateToIntegration && (
            <button
              type="button"
              onClick={onNavigateToIntegration}
              className="h-9 px-3.5 rounded-lg border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] text-[#334155] dark:text-slate-200 text-[13.5px] font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Plug className="w-3.5 h-3.5 text-[#64748B]" />
              <span>ইন্টিগ্রেশন</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
