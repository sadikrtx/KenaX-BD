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
  X,
} from 'lucide-react';
import type { AiBrainConfig } from '../../../types';

interface ChatBotHeaderCardProps {
  activeBrain: AiBrainConfig | null;
  connectedCount: number;
  liveProductsCount: number;
  testingConnection: boolean;
  onRunConnectionTest: () => Promise<void>;
  testDataCounts: {
    conversations: number;
    orders: number;
    unanswered: number;
    memories: number;
  };
  purgingTestData: boolean;
  onPurgeAllTestData: () => Promise<void>;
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
  testDataCounts,
  purgingTestData,
  onPurgeAllTestData,
  onNavigateToIntegration,
}) => {
  const [confirmPurgeOpen, setConfirmPurgeOpen] = useState(false);

  // §2 Honest connection state derived strictly from EVIDENCE (configured key + real test pass)
  const hasEvidenceConnected = Boolean(
    activeBrain &&
      activeBrain.isConnected &&
      activeBrain.hasKey &&
      activeBrain.lastTestOk === true
  );
  const testFailed = Boolean(activeBrain && activeBrain.lastTestOk === false);
  const totalTestItems =
    testDataCounts.conversations +
    testDataCounts.orders +
    testDataCounts.unanswered +
    testDataCounts.memories;

  return (
    <>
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

            <button
              type="button"
              disabled={totalTestItems === 0 || purgingTestData}
              onClick={() => setConfirmPurgeOpen(true)}
              className="h-9 px-3 rounded-lg border border-[#F2A007]/50 bg-[#FFF9EC] hover:bg-amber-100/80 text-amber-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <Trash2 className="w-3.5 h-3.5 text-amber-700" />
              <span>সব টেস্ট ডেটা মুছুন</span>
              {totalTestItems > 0 && (
                <span className="px-1.5 py-0.2 rounded bg-[#F2A007] text-slate-950 text-[10px] font-bold">
                  {totalTestItems}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation modal for §1A Purge All Test Data */}
      {confirmPurgeOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                সব টেস্ট ডেটা মুছবেন?
              </h3>
              <button
                type="button"
                onClick={() => setConfirmPurgeOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700 dark:text-slate-300">
              <div className="p-3.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/35 space-y-1">
                <div>• টেস্ট কথোপকথন: <strong>{testDataCounts.conversations}টি</strong></div>
                <div>• টেস্ট অর্ডার: <strong>{testDataCounts.orders}টি</strong></div>
                <div>• টেস্ট উত্তর হয়নি: <strong>{testDataCounts.unanswered}টি</strong></div>
                <div>• টেস্ট কাস্টমার মেমরি: <strong>{testDataCounts.memories}টি</strong></div>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                লাইভ সাইটের কোনো অর্ডার, কাস্টমার বা হিসাব স্পর্শ করা হবে না।
              </p>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmPurgeOpen(false)}
                  className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={purgingTestData}
                  onClick={async () => {
                    await onPurgeAllTestData();
                    setConfirmPurgeOpen(false);
                  }}
                  className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {purgingTestData && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>হ্যাঁ, {totalTestItems}টি টেস্ট ডেটা মুছুন</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
