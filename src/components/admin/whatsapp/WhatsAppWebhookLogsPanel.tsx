import React, { useState, useMemo } from 'react';
import {
  Trash2,
  RefreshCw,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Clock,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
} from 'lucide-react';
import type { WebhookRetentionConfig } from '../../../types';
import {
  deleteWhatsAppWebhookLogsApi,
  triggerWhatsAppWebhookCleanup,
  updateWhatsAppWebhookRetention,
} from '../../../lib/whatsappService';

export interface WebhookLogEntry {
  id: string;
  receivedAt: string;
  type: string;
  senderPhone?: string;
  summary: string;
  result?: 'success' | 'failed' | 'ignored';
  rawPayload?: any;
}

interface WhatsAppWebhookLogsPanelProps {
  webhooks: WebhookLogEntry[];
  retention: WebhookRetentionConfig;
  canEdit: boolean;
  onWebhooksChange: (nextWebhooks: WebhookLogEntry[], nextRetention?: WebhookRetentionConfig) => void;
  onRefresh: () => void;
}

const RETENTION_OPTIONS = [
  { days: 3, label: '৩ দিন' },
  { days: 7, label: '৭ দিন' },
  { days: 14, label: '১৪ দিন' },
  { days: 30, label: '৩০ দিন' },
];

function formatBnDateTime(iso?: string | null): string {
  if (!iso) return 'এখনো চলেনি';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return 'এখনো চলেনি';
  return d.toLocaleString('bn-BD', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderResultBadge(result?: string) {
  if (result === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold">
        <XCircle className="w-3 h-3" />
        ব্যর্থ
      </span>
    );
  }
  if (result === 'ignored') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-semibold">
        <MinusCircle className="w-3 h-3" />
        উপেক্ষিত
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
      <CheckCircle2 className="w-3 h-3" />
      সফল
    </span>
  );
}

export const WhatsAppWebhookLogsPanel: React.FC<WhatsAppWebhookLogsPanelProps> = ({
  webhooks,
  retention,
  canEdit,
  onWebhooksChange,
  onRefresh,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<null | { mode: 'selected' | 'all' }>(null);

  const allSelected = useMemo(
    () => webhooks.length > 0 && selectedIds.length === webhooks.length,
    [webhooks.length, selectedIds.length]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(webhooks.map((w) => w.id));
    }
  };

  const handleRetentionSave = async (nextAutoDelete: boolean, nextDays: number) => {
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await updateWhatsAppWebhookRetention({
        autoDeleteEnabled: nextAutoDelete,
        retentionDays: nextDays,
      });
      if (!res.success) {
        setError(res.error || 'রিটেনশন সেটিংস সংরক্ষণ ব্যর্থ হয়েছে।');
        return;
      }
      onWebhooksChange(res.webhooks || webhooks, res.webhookRetention);
      setFeedback(
        nextAutoDelete
          ? `অটো ডিলিট চালু (${nextDays} দিন)।${res.deletedCount ? ` ${res.deletedCount}টি পুরনো লগ পরিষ্কার হয়েছে।` : ''}`
          : 'অটো ডিলিট বন্ধ রাখা হয়েছে — কোনো লগ নিজে থেকে মুছবে না।'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleManualCleanupNow = async () => {
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await triggerWhatsAppWebhookCleanup();
      if (!res.success) {
        setError(res.error || 'ক্লিনআপ ব্যর্থ হয়েছে।');
        return;
      }
      onWebhooksChange(res.webhooks || webhooks, res.webhookRetention);
      setFeedback(
        res.deletedCount
          ? `${res.deletedCount}টি মেয়াদোত্তীর্ণ লগ পরিষ্কার হয়েছে।`
          : 'মেয়াদোত্তীর্ণ কোনো লগ পাওয়া যায়নি।'
      );
    } finally {
      setBusy(false);
    }
  };

  const executeConfirmedDelete = async () => {
    if (!confirmAction || !canEdit) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res =
        confirmAction.mode === 'all'
          ? await deleteWhatsAppWebhookLogsApi({ clearAll: true })
          : await deleteWhatsAppWebhookLogsApi({ ids: selectedIds });
      if (!res.success) {
        setError(res.error || 'লগ মুছে ফেলা ব্যর্থ হয়েছে।');
        return;
      }
      onWebhooksChange(res.webhooks || []);
      setSelectedIds([]);
      setFeedback(`${res.deletedCount ?? 0}টি ওয়েবহুক লগ মুছে ফেলা হয়েছে।`);
    } finally {
      setConfirmAction(null);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Retention & Manual Controls Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={retention.autoDeleteEnabled}
                disabled={!canEdit || busy}
                onChange={(e) => handleRetentionSave(e.target.checked, retention.retentionDays)}
                className="w-4 h-4 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
              />
              <span className="text-sm font-bold text-slate-900">অটো ডিলিট</span>
            </label>

            <select
              value={retention.retentionDays}
              disabled={!canEdit || busy || !retention.autoDeleteEnabled}
              onChange={(e) => handleRetentionSave(retention.autoDeleteEnabled, Number(e.target.value))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 disabled:opacity-50 focus:outline-hidden focus:border-[#0F766E]"
            >
              {RETENTION_OPTIONS.map((opt) => (
                <option key={opt.days} value={opt.days}>
                  {opt.label} পর মুছবে
                </option>
              ))}
            </select>

            {retention.autoDeleteEnabled && canEdit && (
              <button
                type="button"
                onClick={handleManualCleanupNow}
                disabled={busy}
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                এখনই পরীক্ষা করুন
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              রিফ্রেশ
            </button>
            {canEdit && selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmAction({ mode: 'selected' })}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                নির্বাচিত মুছুন ({selectedIds.length})
              </button>
            )}
            {canEdit && webhooks.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmAction({ mode: 'all' })}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                সব মুছুন
              </button>
            )}
          </div>
        </div>

        {/* Honest cleanup mechanism + last run time */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-3 border-t border-slate-100 text-xs text-slate-600">
          <span>
            {retention.autoDeleteEnabled
              ? 'ট্যাব খুললে ও নতুন লগ আসার সময় পুরনো লগ পরিষ্কার হয় (ব্যাকগ্রাউন্ড ক্রন নয়)।'
              : 'অটো ডিলিট বন্ধ আছে — কোনো লগ নিজে থেকে মুছবে না।'}
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 shrink-0">
            <Clock className="w-3.5 h-3.5 text-[#0F766E]" />
            শেষ ক্লিনআপ: {formatBnDateTime(retention.lastCleanupAt)}
          </span>
        </div>

        {error && (
          <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {error}
          </div>
        )}
        {feedback && (
          <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">
            {feedback}
          </div>
        )}
      </div>

      {/* Webhook Events List */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {webhooks.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            এখনো কোনো ওয়েবহুক ইভেন্ট রেকর্ড হয়নি।
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-600">
                    {canEdit && (
                      <th className="py-3 pl-4 pr-2 w-10">
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={toggleSelectAll}
                          aria-label="সব নির্বাচন"
                          className="w-4 h-4 rounded border-slate-300 text-[#0F766E]"
                        />
                      </th>
                    )}
                    <th className="py-3 px-3">সময়</th>
                    <th className="py-3 px-3">ইভেন্ট</th>
                    <th className="py-3 px-3">ফলাফল</th>
                    <th className="py-3 px-3">বিবরণ</th>
                    <th className="py-3 pr-4 text-right">তথ্য</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {webhooks.map((item) => {
                    const isExpanded = expandedId === item.id;
                    return (
                      <React.Fragment key={item.id}>
                        <tr className="hover:bg-slate-50/70">
                          {canEdit && (
                            <td className="py-3 pl-4 pr-2">
                              <input
                                type="checkbox"
                                checked={selectedIds.includes(item.id)}
                                onChange={() => toggleSelect(item.id)}
                                aria-label={`লগ ${item.id}`}
                                className="w-4 h-4 rounded border-slate-300 text-[#0F766E]"
                              />
                            </td>
                          )}
                          <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                            {formatBnDateTime(item.receivedAt)}
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-800">{item.type}</td>
                          <td className="py-3 px-3">{renderResultBadge(item.result)}</td>
                          <td className="py-3 px-3 text-slate-700">{item.summary}</td>
                          <td className="py-3 pr-4 text-right">
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : item.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                            >
                              {isExpanded ? 'লুকান' : 'দেখুন'}
                              {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </button>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-slate-50">
                            <td colSpan={canEdit ? 6 : 5} className="p-3.5">
                              <pre className="text-[11px] font-mono text-slate-700 bg-white border border-slate-200 rounded-xl p-3 overflow-x-auto max-h-56">
                                {JSON.stringify(item.rawPayload || {}, null, 2)}
                              </pre>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {webhooks.map((item) => {
                const isExpanded = expandedId === item.id;
                return (
                  <div key={item.id} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {canEdit && (
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(item.id)}
                            onChange={() => toggleSelect(item.id)}
                            className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#0F766E]"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 break-words">{item.summary}</p>
                          <p className="text-[11px] font-mono text-slate-500">{item.type}</p>
                        </div>
                      </div>
                      {renderResultBadge(item.result)}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>{formatBnDateTime(item.receivedAt)}</span>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : item.id)}
                        className="font-semibold text-[#0F766E] cursor-pointer"
                      >
                        {isExpanded ? 'লুকান' : 'বিস্তারিত'}
                      </button>
                    </div>
                    {isExpanded && (
                      <pre className="text-[11px] font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-2.5 overflow-x-auto max-h-48">
                        {JSON.stringify(item.rawPayload || {}, null, 2)}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Confirmation Modal */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">
                  {confirmAction.mode === 'all' ? 'সব ওয়েবহুক লগ মুছবেন?' : 'নির্বাচিত লগ মুছবেন?'}
                </h3>
                <p className="text-xs text-slate-600">
                  {confirmAction.mode === 'all'
                    ? `মোট ${webhooks.length}টি ওয়েবহুক লগ স্থায়ীভাবে মুছে যাবে।`
                    : `${selectedIds.length}টি নির্বাচিত ওয়েবহুক লগ স্থায়ীভাবে মুছে যাবে।`}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                disabled={busy}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={executeConfirmedDelete}
                disabled={busy}
                className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                {busy ? 'মুছে ফেলা হচ্ছে...' : 'নিশ্চিত মুছুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
