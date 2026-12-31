import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSearch,
  MessageSquare,
  Package,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wallet,
  XCircle,
} from 'lucide-react';
import type {
  Order,
  SMSBalanceSnapshot,
  SMSEventType,
  SMSLog,
  SMSLogRetentionConfig,
  SMSSettings,
} from '../../../types/index.ts';
import {
  buildNumberResearchProfile,
  computeBalanceHealthState,
  maskSmsPhoneNumber,
  OWNER_AUTHORIZED_ALERT_MOBILE,
  renderSmsForRealOrderOrCustomer,
  SMS_TEMPLATE_LABELS_BN,
} from '../../../lib/smsAutomationHelpers.ts';
import { DEFAULT_SMS_TEMPLATES } from '../../../lib/smsService.ts';
import { formatMoney, toBanglaDigits } from '../../../utils/orderStatusMachine.ts';
import { SmsChipTemplateEditor } from './SmsChipTemplateEditor.tsx';

function formatLogTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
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

function getStatusBadge(status: SMSLog['status']) {
  switch (status) {
    case 'sent':
      return { label: 'সফল', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
    case 'failed':
      return { label: 'ব্যর্থ', cls: 'bg-rose-50 text-rose-800 border-rose-200' };
    case 'balance_blocked':
      return { label: 'ব্যালেন্স নেই', cls: 'bg-rose-100 text-rose-900 border-rose-300' };
    case 'cap_paused':
      return { label: 'সীমা স্থগিত', cls: 'bg-amber-50 text-amber-900 border-amber-200' };
    case 'permission_blocked':
      return { label: 'অনুমতি বন্ধ', cls: 'bg-slate-100 text-slate-700 border-slate-300' };
    case 'queued':
      return { label: 'অপেক্ষমাণ', cls: 'bg-sky-50 text-sky-800 border-sky-200' };
    case 'simulated':
      return { label: 'স্যান্ডবক্স', cls: 'bg-amber-50 text-amber-900 border-amber-300' };
    default:
      return { label: 'পেন্ডিং', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  }
}

// ============================================================================
// 1. TEST SMS PANEL (§4)
// ============================================================================

interface SmsTestPanelProps {
  connected: boolean;
  settings: SMSSettings;
  balance: SMSBalanceSnapshot | null;
  orders: Order[];
  ownerPhone: string;
  storeName: string;
  supportPhone: string;
  onDispatched: () => Promise<void>;
}

export const SmsTestPanel: React.FC<SmsTestPanelProps> = ({
  connected,
  settings,
  balance,
  orders,
  ownerPhone,
  storeName,
  supportPhone,
  onDispatched,
}) => {
  const [recipientPhone, setRecipientPhone] = useState(
    ownerPhone || settings.adminAlertMobile || OWNER_AUTHORIZED_ALERT_MOBILE
  );
  const [selectedMode, setSelectedMode] = useState<SMSEventType | 'custom'>('order_placed');
  const [customBody, setCustomBody] = useState(
    'KenaX BD SMS গেটওয়ে টেস্ট মেসেজ — সব সঠিকভাবে কাজ করছে।'
  );
  const [sending, setSending] = useState(false);
  const [resultBanner, setResultBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const balanceHealth = useMemo(
    () => computeBalanceHealthState(balance, settings.lowBalanceThresholdBdt),
    [balance, settings.lowBalanceThresholdBdt]
  );

  const activeTemplateBody =
    selectedMode === 'custom'
      ? customBody
      : (settings.templates?.[selectedMode] || DEFAULT_SMS_TEMPLATES[selectedMode]).messageText;

  const resolvedMessage = useMemo(
    () =>
      renderSmsForRealOrderOrCustomer({
        templateText: activeTemplateBody,
        order: orders[0] || null,
        storeName,
        supportPhone,
      }),
    [activeTemplateBody, orders, storeName, supportPhone]
  );

  const handleSendTest = async () => {
    if (!connected || balanceHealth.isBlocked || !recipientPhone.trim() || !resolvedMessage.trim()) {
      return;
    }
    setSending(true);
    setResultBanner(null);
    try {
      const resp = await fetch('/api/sms/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          to: recipientPhone.trim(),
          message: resolvedMessage,
          eventType: 'test_sms',
          recipientName: 'Owner Test',
          templateLabelBn:
            selectedMode === 'custom'
              ? 'টেস্ট (কাস্টম)'
              : `টেস্ট (${SMS_TEMPLATE_LABELS_BN[selectedMode]})`,
          isTest: true,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      setResultBanner({
        ok: Boolean(data?.success),
        text: data?.message || data?.error || (data?.success ? 'টেস্ট SMS পাঠানো হয়েছে।' : 'টেস্ট SMS পাঠানো যায়নি।'),
      });
      await onDispatched();
    } catch (err: any) {
      setResultBanner({ ok: false, text: err?.message || 'সার্ভার ত্রুটি হয়েছে।' });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[#EAE0C8] bg-white shadow-xs p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <Send className="w-5 h-5 text-[#0F766E] shrink-0" />
          <h3 className="text-sm sm:text-base font-bold text-slate-900">টেস্ট SMS পাঠান</h3>
        </div>
        <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-[#FFF9EC] border border-[#EAE0C8] text-slate-700">
          লগে &ldquo;টেস্ট&rdquo; ট্যাগসহ সংরক্ষিত হবে
        </span>
      </div>

      {/* Mandatory Plain Warning (§4) — honest sandbox wording when in sandbox mode */}
      <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-3 text-xs sm:text-sm font-bold text-amber-950 flex items-center gap-2.5">
        <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
        <span>
          {balance?.isSandbox
            ? 'স্যান্ডবক্স মোড — সিমুলেটেড টেস্ট (আসল SMS যাবে না, ব্যালেন্স কাটবে না)'
            : 'এটা আসল SMS — balance থেকে টাকা কাটবে'}
        </span>
      </div>

      {balanceHealth.isBlocked && (
        <div className="rounded-xl bg-rose-50 border border-rose-300 px-3.5 py-3 text-xs font-bold text-rose-900 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
          <span>ব্যালেন্স নেই — SMS পাঠানো যাচ্ছে না</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            প্রাপক নম্বর (ডিফল্ট: মালিকের নম্বর)
          </label>
          <input
            type="tel"
            value={recipientPhone}
            onChange={(e) => setRecipientPhone(e.target.value)}
            placeholder="01887713212"
            className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3.5 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            টেমপ্লেট বাছাই করুন
          </label>
          <select
            value={selectedMode}
            onChange={(e) => setSelectedMode(e.target.value as SMSEventType | 'custom')}
            className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
          >
            {(Object.keys(SMS_TEMPLATE_LABELS_BN) as SMSEventType[]).map((k) => (
              <option key={k} value={k}>
                {SMS_TEMPLATE_LABELS_BN[k]}
              </option>
            ))}
            <option value="custom">কাস্টম টেস্ট মেসেজ</option>
          </select>
        </div>
      </div>

      <SmsChipTemplateEditor
        value={activeTemplateBody}
        onChange={(next) => {
          setSelectedMode('custom');
          setCustomBody(next);
        }}
        perSmsRateBdt={settings.perSmsRateBdt}
        previewOrder={orders[0] || null}
        storeName={storeName}
        supportPhone={supportPhone}
      />

      {resultBanner && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold flex items-center gap-2 border ${
            resultBanner.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {resultBanner.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <XCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{resultBanner.text}</span>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          disabled={!connected || balanceHealth.isBlocked || sending || !recipientPhone.trim()}
          onClick={handleSendTest}
          className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
          {sending
            ? 'পাঠানো হচ্ছে...'
            : balance?.isSandbox
              ? 'স্যান্ডবক্স টেস্ট SMS পাঠান'
              : 'আসল টেস্ট SMS পাঠান'}
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// 2. DELIVERY LOGS PANEL (§4 — Search, Filter, CSV, Retention + Clean Modals)
// ============================================================================

interface SmsLogsPanelProps {
  logs: SMSLog[];
  retention: SMSLogRetentionConfig;
  onUpdateRetention: (next: { autoDeleteEnabled: boolean; retentionDays: 7 | 14 | 30 | 60 }) => Promise<void>;
  onDeleteLogs: (params: { ids?: string[]; clearAll?: boolean }) => Promise<void>;
}

export const SmsLogsPanel: React.FC<SmsLogsPanelProps> = ({
  logs,
  retention,
  onUpdateRetention,
  onDeleteLogs,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmMode, setConfirmMode] = useState<'selected' | 'all' | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (dateFrom) {
        const fromMs = new Date(`${dateFrom}T00:00:00`).getTime();
        if (new Date(l.timestamp).getTime() < fromMs) return false;
      }
      if (dateTo) {
        const toMs = new Date(`${dateTo}T23:59:59`).getTime();
        if (new Date(l.timestamp).getTime() > toMs) return false;
      }
      if (!q) return true;
      return (
        String(l.recipientPhone || '').toLowerCase().includes(q) ||
        String(l.maskedPhone || '').toLowerCase().includes(q) ||
        String(l.recipientName || '').toLowerCase().includes(q) ||
        String(l.orderId || '').toLowerCase().includes(q) ||
        String(l.templateLabelBn || '').toLowerCase().includes(q) ||
        String(l.message || '').toLowerCase().includes(q) ||
        String(l.responseMessage || '').toLowerCase().includes(q)
      );
    });
  }, [logs, search, statusFilter, dateFrom, dateTo]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleExportCsv = () => {
    const headers = ['Time', 'MaskedPhone', 'Label', 'Tag', 'Parts', 'Status', 'Attempts', 'Reason'];
    const escapeCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredLogs.map((l) => [
      l.timestamp,
      l.maskedPhone || maskSmsPhoneNumber(l.recipientPhone),
      l.templateLabelBn || l.eventType,
      l.isTest ? 'টেস্ট' : l.isManual ? 'ম্যানুয়াল' : 'অটো',
      l.parts || 1,
      l.status,
      l.attemptCount ?? 1,
      l.responseMessage || '',
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kenax-sms-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmDelete = async () => {
    if (!confirmMode) return;
    setBusyDelete(true);
    try {
      if (confirmMode === 'all') {
        await onDeleteLogs({ clearAll: true });
      } else {
        await onDeleteLogs({ ids: selectedIds });
      }
      setSelectedIds([]);
      setConfirmMode(null);
    } finally {
      setBusyDelete(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Retention & Actions Bar */}
      <div className="rounded-2xl border border-[#EAE0C8] bg-white shadow-xs p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
              <button
                type="button"
                role="switch"
                aria-checked={retention.autoDeleteEnabled}
                onClick={() =>
                  onUpdateRetention({
                    autoDeleteEnabled: !retention.autoDeleteEnabled,
                    retentionDays: retention.retentionDays,
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  retention.autoDeleteEnabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    retention.autoDeleteEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
              অটো ডিলিট
            </label>

            <select
              value={retention.retentionDays}
              onChange={(e) =>
                onUpdateRetention({
                  autoDeleteEnabled: retention.autoDeleteEnabled,
                  retentionDays: Number(e.target.value) as 7 | 14 | 30 | 60,
                })
              }
              className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800"
            >
              <option value={7}>৭ দিন পর</option>
              <option value={14}>১৪ দিন পর</option>
              <option value={30}>৩০ দিন পর</option>
              <option value={60}>৬০ দিন পর</option>
            </select>

            <span className="text-[11px] text-slate-500">
              চালু থাকলে লগ লোড হওয়ার সময় মেয়াদোত্তীর্ণ পুরোনো লগ মুছে যাবে।
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={filteredLogs.length === 0}
              onClick={handleExportCsv}
              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              CSV এক্সপোর্ট
            </button>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmMode('selected')}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-bold text-rose-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                নির্বাচিত মুছুন ({toBanglaDigits(selectedIds.length)})
              </button>
            )}
            {logs.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmMode('all')}
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                সব মুছুন
              </button>
            )}
          </div>
        </div>

        {/* Search & Filter Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="নম্বর, অর্ডার বা মেসেজ খুঁজুন..."
              className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-200 text-xs font-medium text-slate-900 focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800"
          >
            <option value="all">সব স্ট্যাটাস</option>
            <option value="sent">সফল</option>
            <option value="simulated">স্যান্ডবক্স (Simulated)</option>
            <option value="failed">ব্যর্থ</option>
            <option value="balance_blocked">ব্যালেন্স নেই</option>
            <option value="cap_paused">সীমা স্থগিত</option>
            <option value="permission_blocked">অনুমতি বন্ধ</option>
            <option value="queued">অপেক্ষমাণ (Quiet)</option>
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="min-h-[40px] rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-800"
            aria-label="শুরুর তারিখ"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="min-h-[40px] rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-800"
            aria-label="শেষ তারিখ"
          />
        </div>
      </div>

      {/* Empty State or Responsive Cards + Table */}
      {filteredLogs.length === 0 ? (
        <div className="rounded-2xl border border-[#EAE0C8] bg-white p-10 text-center">
          <MessageSquare className="w-9 h-9 text-slate-300 mx-auto mb-2" />
          <div className="text-sm font-bold text-slate-700">কোনো SMS লগ পাওয়া যায়নি</div>
          <p className="text-xs text-slate-500 mt-1">
            SMS পাঠানো শুরু হলে সময়, নম্বর, পার্ট ও আসল ফলাফল এখানে দেখা যাবে।
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#EAE0C8] bg-white shadow-xs overflow-hidden">
          {/* Mobile Cards */}
          <div className="divide-y divide-slate-100 md:hidden">
            {filteredLogs.map((l) => {
              const badge = getStatusBadge(l.status);
              return (
                <div key={l.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(l.id)}
                        onChange={() => toggleSelect(l.id)}
                        className="rounded border-slate-300 accent-[#0F766E]"
                      />
                      <span className="text-xs font-bold text-slate-900">
                        {l.maskedPhone || maskSmsPhoneNumber(l.recipientPhone)}
                      </span>
                    </label>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-semibold text-slate-800">
                      {l.templateLabelBn || l.eventType}
                    </span>
                    {l.isTest && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                        টেস্ট
                      </span>
                    )}
                    {l.isManual && (
                      <span className="px-1.5 py-0.5 rounded bg-teal-100 text-teal-900 font-bold">
                        ম্যানুয়াল
                      </span>
                    )}
                    <span className="text-slate-500">· {toBanglaDigits(l.parts || 1)} পার্ট</span>
                    {l.attemptCount && l.attemptCount > 1 && (
                      <span className="text-amber-700 font-semibold">
                        · {toBanglaDigits(l.attemptCount)} চেষ্টা
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 line-clamp-2">{l.message}</p>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>{formatLogTime(l.timestamp)}</span>
                    {l.responseMessage && (
                      <span className="truncate max-w-[180px] text-slate-600">
                        {l.responseMessage}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FFF9EC] border-b border-[#EAE0C8] text-[11px] font-bold text-slate-600">
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      checked={selectedIds.length === filteredLogs.length && filteredLogs.length > 0}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? filteredLogs.map((l) => l.id) : [])
                      }
                      className="rounded border-slate-300 accent-[#0F766E]"
                    />
                  </th>
                  <th className="py-3 px-3">সময়</th>
                  <th className="py-3 px-3">নম্বর</th>
                  <th className="py-3 px-3">টেমপ্লেট / ধরন</th>
                  <th className="py-3 px-3">পার্ট</th>
                  <th className="py-3 px-3">ফলাফল ও কারণ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredLogs.map((l) => {
                  const badge = getStatusBadge(l.status);
                  return (
                    <tr key={l.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(l.id)}
                          onChange={() => toggleSelect(l.id)}
                          className="rounded border-slate-300 accent-[#0F766E]"
                        />
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-slate-600">
                        {formatLogTime(l.timestamp)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-bold text-slate-900">
                        {l.maskedPhone || maskSmsPhoneNumber(l.recipientPhone)}
                        {l.orderId && (
                          <div className="text-[11px] font-normal text-slate-500">#{l.orderId}</div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">
                            {l.templateLabelBn || l.eventType}
                          </span>
                          {l.isTest && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">
                              টেস্ট
                            </span>
                          )}
                          {l.isManual && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-100 text-teal-900">
                              ম্যানুয়াল
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 max-w-xs truncate mt-0.5">
                          {l.message}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-bold text-slate-800">
                        {toBanglaDigits(l.parts || 1)}
                        {l.attemptCount && l.attemptCount > 1 && (
                          <div className="text-[10px] font-semibold text-amber-700">
                            {toBanglaDigits(l.attemptCount)} চেষ্টা
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-md border ${badge.cls}`}>
                          {badge.label}
                        </span>
                        {l.responseMessage && (
                          <div className="text-[11px] text-slate-600 mt-1 max-w-xs break-words">
                            {l.responseMessage}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Clean React Confirmation Modal (NO window.confirm!) */}
      {confirmMode && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white border border-[#EAE0C8] shadow-xl p-5 space-y-4">
            <h4 className="text-base font-bold text-slate-900">
              {confirmMode === 'all' ? 'সব SMS লগ মুছে ফেলবেন?' : 'নির্বাচিত SMS লগ মুছবেন?'}
            </h4>
            <p className="text-xs text-slate-600">
              {confirmMode === 'all'
                ? 'এই কাজটি করলে সংরক্ষিত সব ডেলিভারি লগ স্থায়ীভাবে মুছে যাবে।'
                : `নির্বাচিত ${toBanglaDigits(selectedIds.length)} টি SMS লগ স্থায়ীভাবে মুছে যাবে।`}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmMode(null)}
                className="min-h-[38px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={busyDelete}
                onClick={handleConfirmDelete}
                className="min-h-[38px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {busyDelete ? 'মুছে ফেলা হচ্ছে...' : 'হ্যাঁ, মুছে ফেলুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 3. NUMBER RESEARCH PANEL (s) — Unified SMS + Orders + Payments + Fraud Link
// ============================================================================

interface SmsNumberResearchPanelProps {
  logs: SMSLog[];
  orders: Order[];
  onOpenCourierFraud?: (phone: string) => void;
}

export const SmsNumberResearchPanel: React.FC<SmsNumberResearchPanelProps> = ({
  logs,
  orders,
  onOpenCourierFraud,
}) => {
  const [queryInput, setQueryInput] = useState('');
  const [submittedPhone, setSubmittedPhone] = useState('');

  const profile = useMemo(
    () => buildNumberResearchProfile(submittedPhone, { smsLogs: logs, orders }),
    [submittedPhone, logs, orders]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedPhone(queryInput.trim());
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[#EAE0C8] bg-white shadow-xs p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center gap-2.5">
          <FileSearch className="w-5 h-5 text-[#0F766E] shrink-0" />
          <h3 className="text-sm sm:text-base font-bold text-slate-900">নম্বর Research</h3>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="tel"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="যেকোনো নম্বর লিখুন (যেমন: 017XXXXXXXX বা +88017XXXXXXXX)"
            className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
          />
          <button
            type="submit"
            className="min-h-[44px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
          >
            <Search className="w-4 h-4" />
            খুঁজুন
          </button>
        </div>
      </form>

      {submittedPhone && !profile.hasAnyRecords && (
        <div className="rounded-2xl border border-[#EAE0C8] bg-white p-8 text-center space-y-3">
          <FileSearch className="w-9 h-9 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-800">
            {profile.normalizedPhone || submittedPhone} নম্বরের কোনো শপ রেকর্ড পাওয়া যায়নি
          </div>
          <p className="text-xs text-slate-500">
            এই নম্বরে এখনো কোনো SMS, অর্ডার বা পেমেন্ট রেকর্ড নেই।
          </p>
          {onOpenCourierFraud && profile.normalizedPhone && (
            <button
              type="button"
              onClick={() => onOpenCourierFraud(profile.normalizedPhone)}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FFF9EC] hover:bg-amber-100/70 border border-[#EAE0C8] text-xs font-bold text-[#0F766E] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              কুরিয়ার ফ্রড চেকারে দেখুন
            </button>
          )}
        </div>
      )}

      {submittedPhone && profile.hasAnyRecords && (
        <div className="space-y-4">
          {/* Summary Header + Courier Fraud Checker Direct Button */}
          <div className="rounded-2xl border border-[#EAE0C8] bg-[#FFF9EC] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-600">নম্বর প্রোফাইল</div>
              <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                {profile.normalizedPhone}
              </div>
              <div className="text-xs text-slate-600 mt-0.5">
                SMS: {toBanglaDigits(profile.smsHistory.length)} টি · অর্ডার: {toBanglaDigits(profile.orders.length)} টি · পেমেন্ট: {toBanglaDigits(profile.payments.length)} টি
              </div>
            </div>
            {onOpenCourierFraud && (
              <button
                type="button"
                onClick={() => onOpenCourierFraud(profile.normalizedPhone)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
              >
                <ShieldCheck className="w-4 h-4" />
                কুরিয়ার ফ্রড চেকারে খুলুন
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* 1. SMS History */}
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 space-y-3">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <MessageSquare className="w-4 h-4 text-[#0F766E]" />
                <h4 className="text-xs font-bold text-slate-900">
                  পাঠানো SMS ({toBanglaDigits(profile.smsHistory.length)})
                </h4>
              </div>
              {profile.smsHistory.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">কোনো SMS পাঠানো হয়নি</div>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {profile.smsHistory.map((s) => {
                    const badge = getStatusBadge(s.status);
                    return (
                      <div key={s.id} className="rounded-xl border border-slate-200/80 p-2.5 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-slate-800 truncate">
                            {s.templateLabelBn || s.eventType}
                          </span>
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 line-clamp-2">{s.message}</p>
                        <div className="text-[10px] text-slate-400">{formatLogTime(s.timestamp)}</div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. Orders */}
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 space-y-3">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <Package className="w-4 h-4 text-[#0F766E]" />
                <h4 className="text-xs font-bold text-slate-900">
                  অর্ডার তালিকা ({toBanglaDigits(profile.orders.length)})
                </h4>
              </div>
              {profile.orders.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">কোনো অর্ডার পাওয়া যায়নি</div>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {profile.orders.map((o) => (
                    <div key={o.id} className="rounded-xl border border-slate-200/80 p-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">#{o.id}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#FFF9EC] border border-[#EAE0C8] text-[#0F766E]">
                          {o.statusLabelBn}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-slate-700">
                        মোট: {formatMoney(o.totalAmount, true)} · বাকি: {formatMoney(o.dueAmount, true)}
                      </div>
                      <div className="text-[10px] text-slate-400">{formatLogTime(o.orderDate)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 3. Payment / Advance Records */}
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 space-y-3">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <Wallet className="w-4 h-4 text-[#0F766E]" />
                <h4 className="text-xs font-bold text-slate-900">
                  পেমেন্ট ও অগ্রিম ({toBanglaDigits(profile.payments.length)})
                </h4>
              </div>
              {profile.payments.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">কোনো পেমেন্ট / TrxID রেকর্ড নেই</div>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {profile.payments.map((p, i) => (
                    <div key={`${p.orderId}-${i}`} className="rounded-xl border border-slate-200/80 p-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {p.method} · {formatMoney(p.amount, true)}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                            p.verified
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {p.verified ? 'যাচাইকৃত' : 'অযাচাইকৃত'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        TrxID: <span className="font-mono font-semibold">{p.trxId}</span> · #{p.orderId}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
