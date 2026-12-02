import React, { useState } from 'react';
import {
  Bot,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Package,
  Plug,
  Loader2,
} from 'lucide-react';
import type { AiBrainConfig } from '../../../types';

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
  // §2 Honest connection state derived strictly from EVIDENCE (configured key + real test pass)
  const hasEvidenceConnected = Boolean(
    activeBrain &&
      activeBrain.isConnected &&
      activeBrain.hasKey &&
      activeBrain.lastTestOk === true
  );
  const testFailed = Boolean(activeBrain && activeBrain.lastTestOk === false);

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
              <Bot className="w-6 h-6" />
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                  চ্যাট বট
                </h1>

                {hasEvidenceConnected ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#0F766E]/10 text-[#0F766E] dark:text-teal-300 border border-[#0F766E]/25 text-xs font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>সংযুক্ত আছে</span>
                  </span>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-xs font-semibold ${
                      testFailed
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-[#FFF9EC] text-amber-900 border-[#F2A007]/40'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{testFailed ? 'যাচাই ব্যর্থ' : 'যাচাই হয়নি'}</span>
                  </span>
                )}

                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold">
                  <Package className="w-3.5 h-3.5 text-[#0F766E]" />
                  <span>লোডকৃত পণ্য: {liveProductsCount}টি</span>
                </span>

                {refreshingOverview && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F766E]" />
                    <span>আপডেট হচ্ছে...</span>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                <span>
                  সক্রিয় ব্রেইন:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {activeBrain ? activeBrain.name : 'কনফিগার করা নেই'}
                  </strong>
                </span>
                {activeBrain && (
                  <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {activeBrain.model}
                  </span>
                )}
                <span>সংযুক্ত ব্রেইন: {connectedCount}টি</span>
                <span>
                  শেষ টেস্ট: {formatBnTime(activeBrain?.lastTestedAt)}
                  {activeBrain?.lastTestMessage ? ` · ${activeBrain.lastTestMessage}` : ''}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!activeBrain || testingConnection}
              onClick={onRunConnectionTest}
              className="h-9 px-3.5 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
            >
              {testingConnection ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>কানেকশন টেস্ট</span>
            </button>

            {onNavigateToIntegration && (
              <button
                type="button"
                onClick={onNavigateToIntegration}
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plug className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>ইন্টিগ্রেশন</span>
              </button>
            )}
          </div>
        </div>
      </div>
  );
};
