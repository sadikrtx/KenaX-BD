import React from 'react';
import {
  Wallet,
  RefreshCw,
  ExternalLink,
  AlertTriangle,
  ShieldAlert,
  CheckCircle2,
  Info,
  FlaskConical,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { SMSBalanceSnapshot, SMSMonthlyTally } from '../../../types/index.ts';
import { computeBalanceHealthState } from '../../../lib/smsAutomationHelpers.ts';
import { toBanglaDigits } from '../../../utils/orderStatusMachine.ts';

interface SmsBalanceCardProps {
  connected: boolean;
  balance: SMSBalanceSnapshot | null;
  monthlyTally: SMSMonthlyTally;
  lowThresholdBdt?: number;
  refreshing?: boolean;
  onRefreshBalance?: () => void;
  onNavigateToIntegration?: () => void;
}

function formatDhakaTime(iso?: string | null): string {
  if (!iso) return 'এখনো যাচাই হয়নি';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'এখনো যাচাই হয়নি';
  try {
    return new Intl.DateTimeFormat('bn-BD', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return d.toLocaleString('bn-BD');
  }
}

export const SmsBalanceCard: React.FC<SmsBalanceCardProps> = ({
  connected,
  balance,
  monthlyTally,
  lowThresholdBdt,
  refreshing = false,
  onRefreshBalance,
  onNavigateToIntegration,
}) => {
  const health = computeBalanceHealthState(balance, lowThresholdBdt);

  if (!connected) {
    return (
      <div className="rounded-2xl border border-[#EAE0C8] bg-[#FFF9EC] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-white border border-[#EAE0C8] text-[#0F766E] flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">রিচার্জ ও ব্যালেন্স</h2>
            <p className="text-xs text-slate-600 mt-1">
              কোনো SMS গেটওয়ে সংযুক্ত নেই — ব্যালেন্স ও SMS চালু করতে Integration ট্যাবে গেটওয়ে সংযুক্ত করুন।
            </p>
          </div>
        </div>
        {onNavigateToIntegration && (
          <button
            type="button"
            onClick={onNavigateToIntegration}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            Integration-এ যান
          </button>
        )}
      </div>
    );
  }

  const cardToneClasses =
    health.tone === 'zero'
      ? 'border-rose-300 bg-rose-50/70'
      : health.tone === 'low'
        ? 'border-amber-300 bg-amber-50/60'
        : 'border-[#EAE0C8] bg-white';

  const statusBadgeClasses =
    health.tone === 'zero'
      ? 'bg-rose-600 text-white'
      : health.tone === 'low'
        ? 'bg-[#F2A007] text-slate-950'
        : health.tone === 'healthy'
          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
          : 'bg-[#FFF9EC] text-slate-700 border border-[#EAE0C8]';

  const supportsApi = Boolean(balance?.supportsBalanceApi);

  return (
    <div className={`rounded-2xl border shadow-xs p-4 sm:p-5 space-y-4 ${cardToneClasses}`}>
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              health.tone === 'zero'
                ? 'bg-rose-600 text-white'
                : health.tone === 'low'
                  ? 'bg-[#F2A007] text-slate-950'
                  : 'bg-[#0F766E] text-white'
            }`}
          >
            {health.tone === 'zero' ? (
              <ShieldAlert className="w-5 h-5" />
            ) : health.tone === 'low' ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <Wallet className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                রিচার্জ / ব্যালেন্স
              </h2>
              <span className="text-xs font-semibold text-[#0F766E] bg-[#FFF9EC] border border-[#EAE0C8] px-2 py-0.5 rounded-md">
                {balance?.providerNameBn || 'SMS গেটওয়ে'}
              </span>
              {balance?.isSandbox && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded-md">
                  <FlaskConical className="w-3 h-3" />
                  স্যান্ডবক্স (TEST)
                </span>
              )}
              {typeof balance?.gatewayOnline === 'boolean' && (
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                    balance.gatewayOnline
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  {balance.gatewayOnline ? (
                    <Wifi className="w-3 h-3" />
                  ) : (
                    <WifiOff className="w-3 h-3" />
                  )}
                  {balance.gatewayOnline ? 'গেটওয়ে অনলাইন' : 'গেটওয়ে অফলাইন'}
                  {balance.gatewayDeviceLabel ? ` · ${balance.gatewayDeviceLabel}` : ''}
                </span>
              )}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              সর্বশেষ যাচাই: {formatDhakaTime(balance?.lastCheckedAt)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {supportsApi && onRefreshBalance && (
            <button
              type="button"
              disabled={refreshing}
              onClick={onRefreshBalance}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              রিফ্রেশ করুন
            </button>
          )}
          {balance?.rechargeUrl && (
            <a
              href={balance.rechargeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              রিচার্জ প্যানেল
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Zero-Balance Hard Block Banner (t) */}
      {health.tone === 'zero' && (
        <div className="rounded-xl bg-rose-600 text-white px-4 py-3 text-xs sm:text-sm font-bold flex items-center gap-2.5">
          <ShieldAlert className="w-5 h-5 shrink-0" />
          <span>
            ব্যালেন্স নেই — SMS পাঠানো যাচ্ছে না (কাস্টমার ও অ্যাডমিন উভয় SMS গেটওয়েতে পাঠানোর আগেই বন্ধ রাখা হয়েছে)।
          </span>
        </div>
      )}

      {/* Sandbox Notice Banner */}
      {balance?.isSandbox && (
        <div className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-2.5 text-xs font-semibold text-amber-950 flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            স্যান্ডবক্স মোড চালু — ডেলিভারি সিমুলেটেড হয়, আসল SMS পাঠানো হয় না এবং ব্যালেন্স কাটা হয় না।
          </span>
        </div>
      )}

      {/* Main Figures Grid */}
      {supportsApi ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl bg-white border border-slate-200/80 p-3.5">
            <div className="text-xs text-slate-500">বর্তমান ব্যালেন্স</div>
            <div
              className={`text-xl font-extrabold mt-1 ${
                balance?.isSandbox
                  ? 'text-amber-700'
                  : health.tone === 'zero'
                    ? 'text-rose-600'
                    : health.tone === 'low'
                      ? 'text-amber-700'
                      : 'text-slate-900'
              }`}
            >
              {balance?.isSandbox
                ? 'স্যান্ডবক্স'
                : balance?.balanceBdt !== null && balance?.balanceBdt !== undefined
                  ? `৳${toBanglaDigits(balance.balanceBdt.toFixed(2))}`
                  : 'যাচাই হয়নি'}
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200/80 p-3.5">
            <div className="text-xs text-slate-500">
              {balance?.planName ? 'প্ল্যান' : 'প্রতি SMS রেট'}
            </div>
            <div className="text-lg font-bold text-slate-900 mt-1 truncate">
              {balance?.planName
                ? balance.planName
                : balance?.perSmsRateBdt
                  ? `৳${toBanglaDigits(balance.perSmsRateBdt.toFixed(2))}`
                  : 'দেওয়া নেই'}
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200/80 p-3.5">
            <div className="text-xs text-slate-500">
              {typeof balance?.remainingSms === 'number' ? 'বাকি SMS' : 'আনুমানিক বাকি SMS'}
            </div>
            <div className="text-lg font-bold text-[#0F766E] mt-1">
              {balance?.isSandbox
                ? 'সিমুলেটেড'
                : typeof balance?.remainingSms === 'number'
                  ? `${toBanglaDigits(balance.remainingSms)} টি`
                  : balance?.estimatedSmsRemaining !== null &&
                      balance?.estimatedSmsRemaining !== undefined
                    ? `${toBanglaDigits(balance.estimatedSmsRemaining)} টি`
                    : 'রেট দিলে দেখাবে'}
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200/80 p-3.5">
            <div className="text-xs text-slate-500">চলতি মাসে ব্যবহৃত</div>
            <div className="text-lg font-bold text-slate-900 mt-1">
              {toBanglaDigits(monthlyTally.totalParts)} পার্ট
            </div>
            {monthlyTally.estimatedCostBdt !== null && (
              <div className="text-[11px] text-slate-500 mt-0.5">
                আনুমানিক ৳{toBanglaDigits(monthlyTally.estimatedCostBdt.toFixed(2))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] p-3.5 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-bold text-slate-900">
                এই gateway ব্যালেন্স জানায় না
              </div>
              <div className="text-xs text-slate-600 mt-0.5">
                সরাসরি গেটওয়ে প্যানেলে ব্যালেন্স দেখুন — কোনো আনুমানিক ব্যালেন্স বানিয়ে দেখানো হচ্ছে না।
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200/80 p-3.5">
            <div className="text-xs text-slate-500">চলতি মাসে পাঠানো মোট পার্ট</div>
            <div className="text-xl font-extrabold text-slate-900 mt-1">
              {toBanglaDigits(monthlyTally.totalParts)} পার্ট
            </div>
            {monthlyTally.estimatedCostBdt !== null && (
              <div className="text-[11px] text-slate-500 mt-0.5">
                আনুমানিক খরচ: ৳{toBanglaDigits(monthlyTally.estimatedCostBdt.toFixed(2))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Status + Recharge Instruction Footer */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-200/70 text-xs">
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold w-fit ${statusBadgeClasses}`}>
          {health.tone === 'healthy' && <CheckCircle2 className="w-3.5 h-3.5" />}
          {health.tone === 'low' && <AlertTriangle className="w-3.5 h-3.5" />}
          {health.tone === 'zero' && <ShieldAlert className="w-3.5 h-3.5" />}
          {health.labelBn}
        </span>
        {balance?.rechargeGuideBn && (
          <span className="text-slate-600">{balance.rechargeGuideBn}</span>
        )}
      </div>
    </div>
  );
};
