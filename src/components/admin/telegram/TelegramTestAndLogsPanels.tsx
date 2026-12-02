import React, { useEffect, useMemo, useState } from 'react';
import {
  Send,
  AlertTriangle,
  Trash2,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  FlaskConical,
} from 'lucide-react';
import type {
  Order,
  TelegramBotSettings,
  TelegramEventType,
  TelegramLog,
  TelegramLogRetentionConfig,
  TelegramRetryQueueItem,
  UserRole,
} from '../../../types/index.ts';
import { DEFAULT_TELEGRAM_TEMPLATES } from '../../../lib/telegramBotService.ts';
import {
  maskTelegramDestination,
  renderTelegramTemplateForOrder,
  type TelegramIntegrationDestinations,
  type TelegramLogFigures,
} from '../../../lib/telegramAutomationHelpers.ts';
import { toBanglaDigits } from '../../../utils/orderStatusMachine.ts';
import { TelegramVisualPreviewCard } from './TelegramVisualTemplateEditor.tsx';

// ---------------------------------------------------------------------------
// 1. LIVE TEST PANEL
// ---------------------------------------------------------------------------

interface TelegramLiveTestPanelProps {
  settings: TelegramBotSettings;
  destinations: TelegramIntegrationDestinations;
  orders: Order[];
  currentRole: UserRole;
  currentActorName: string;
  onAfterTestDispatch: () => Promise<void>;
  onNotify: (tone: 'success' | 'error', text: string) => void;
}

export const TelegramLiveTestPanel: React.FC<TelegramLiveTestPanelProps> = ({
  settings,
  destinations,
  orders,
  currentRole,
  currentActorName,
  onAfterTestDispatch,
  onNotify,
}) => {
  const templateList = useMemo(
    () => Object.values({ ...DEFAULT_TELEGRAM_TEMPLATES, ...settings.templates }),
    [settings.templates]
  );

  const destinationOptions = useMemo(() => {
    const opts: Array<{ chatId: string; labelBn: string }> = [];
    if (destinations.superAdminChatId) {
      opts.push({
        chatId: destinations.superAdminChatId,
        labelBn: `মালিক / Super Admin (${maskTelegramDestination(destinations.superAdminChatId)})`,
      });
    }
    destinations.adminChatIds.forEach((id, i) => {
      if (!opts.some((x) => x.chatId === id)) {
        opts.push({ chatId: id, labelBn: `Admin #${i + 1} (${maskTelegramDestination(id)})` });
      }
    });
    destinations.moderatorChatIds.forEach((id, i) => {
      if (!opts.some((x) => x.chatId === id)) {
        opts.push({ chatId: id, labelBn: `Staff #${i + 1} (${maskTelegramDestination(id)})` });
      }
    });
    if (destinations.channelId) {
      opts.push({
        chatId: destinations.channelId,
        labelBn: `Public Channel (${destinations.channelId})`,
      });
    }
    return opts;
  }, [destinations]);

  const [selectedTemplateId, setSelectedTemplateId] = useState<TelegramEventType>('admin_new_order');
  const [selectedChatId, setSelectedChatId] = useState<string>(
    () => destinationOptions[0]?.chatId || ''
  );
  const [selectedOrderId, setSelectedOrderId] = useState<string>(() => orders[0]?.id || '');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (orders.length > 0 && (!selectedOrderId || !orders.some((o) => o.id === selectedOrderId))) {
      setSelectedOrderId(orders[0].id);
    }
  }, [orders, selectedOrderId]);

  const effectiveChatId = selectedChatId || destinationOptions[0]?.chatId || '';
  const selectedTemplate =
    settings.templates?.[selectedTemplateId] || DEFAULT_TELEGRAM_TEMPLATES[selectedTemplateId];
  const selectedOrder = orders.find((o) => o.id === selectedOrderId) || orders[0] || null;

  const preview = useMemo(
    () =>
      renderTelegramTemplateForOrder(selectedTemplate?.message || '', selectedOrder, {
        largeOrderThreshold: settings.largeOrderThreshold || 5000,
      }),
    [selectedTemplate, selectedOrder, settings.largeOrderThreshold]
  );

  const disabledReasonBn = !destinations.connected
    ? 'Integration ট্যাবে Telegram সংযুক্ত না থাকায় টেস্ট পাঠানো বন্ধ আছে।'
    : !effectiveChatId
      ? 'Integration ট্যাবে অন্তত একটি Chat ID বা Channel ID বসালে টেস্ট পাঠানো যাবে।'
      : null;

  const handleSendTest = async () => {
    if (disabledReasonBn) return;
    setSending(true);
    try {
      const resp = await fetch('/api/telegram/test-dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          chatId: effectiveChatId,
          text: preview.renderedHtml,
          eventType: selectedTemplateId,
          recipientName:
            destinationOptions.find((d) => d.chatId === effectiveChatId)?.labelBn || 'টেস্ট প্রাপক',
          actorName: currentActorName,
          actorRole: currentRole,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success) {
        throw new Error(data?.error || data?.messageBn || 'টেস্ট পাঠানো ব্যর্থ হয়েছে।');
      }
      onNotify('success', data.messageBn || 'টেস্ট মেসেজ পাঠানো হয়েছে।');
      await onAfterTestDispatch();
    } catch (err: any) {
      onNotify('error', err?.message || 'টেস্ট পাঠানো ব্যর্থ হয়েছে।');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-[#0F766E]" />
          <h3 className="text-sm font-extrabold text-slate-900">লাইভ টেস্ট ডিসপ্যাচ</h3>
        </div>
        <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[#FFF9EC] border border-[#EAE0C8] text-slate-700">
          টেস্ট মেসেজ "টেস্ট" ট্যাগসহ লগে থাকে ও মূল হিসাব থেকে আলাদা
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">টেমপ্লেট বাছুন</label>
          <select
            value={selectedTemplateId}
            onChange={(e) => setSelectedTemplateId(e.target.value as TelegramEventType)}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900"
          >
            {templateList.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.banglaTitle || tpl.title}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">গন্তব্য চ্যাট</label>
          <select
            value={effectiveChatId}
            onChange={(e) => setSelectedChatId(e.target.value)}
            disabled={destinationOptions.length === 0}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 disabled:bg-slate-50"
          >
            {destinationOptions.length === 0 ? (
              <option value="">কোনো চ্যাট কনফিগার নেই</option>
            ) : (
              destinationOptions.map((opt) => (
                <option key={opt.chatId} value={opt.chatId}>
                  {opt.labelBn}
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">অর্ডার ডেটা</label>
          <select
            value={selectedOrderId}
            onChange={(e) => setSelectedOrderId(e.target.value)}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900"
          >
            <option value="">নমুনা অর্ডার</option>
            {orders.slice(0, 25).map((o) => (
              <option key={o.id} value={o.id}>
                #{o.id} — {o.customerName}
              </option>
            ))}
          </select>
        </div>
      </div>

      <TelegramVisualPreviewCard
        runs={preview.visualRuns}
        isSyntheticSample={preview.isSyntheticSample}
        missingVariables={preview.missingVariables}
        arithmeticSummary={preview.arithmeticSummary}
      />

      {disabledReasonBn && (
        <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-semibold text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <span>{disabledReasonBn}</span>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          disabled={Boolean(disabledReasonBn) || sending}
          onClick={handleSendTest}
          className="h-10 px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
          <span>{sending ? 'টেস্ট পাঠানো হচ্ছে...' : 'লাইভ টেস্ট পাঠান'}</span>
        </button>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. DISPATCH LOGS PANEL (Retention, Honest Lazy Cleanup, Manual Delete, Retry)
// ---------------------------------------------------------------------------

interface TelegramDispatchLogsPanelProps {
  logs: TelegramLog[];
  figures: TelegramLogFigures;
  retention: TelegramLogRetentionConfig;
  retryQueue: TelegramRetryQueueItem[];
  onRefresh: () => Promise<void>;
  onUpdateRetention: (patch: Partial<TelegramLogRetentionConfig>) => Promise<void>;
  onDeleteLogs: (params: { ids?: string[]; clearAll?: boolean }) => Promise<void>;
  onRunRetries: () => Promise<void>;
  runningRetries: boolean;
}

export const TelegramDispatchLogsPanel: React.FC<TelegramDispatchLogsPanelProps> = ({
  logs,
  figures,
  retention,
  retryQueue,
  onRefresh,
  onUpdateRetention,
  onDeleteLogs,
  onRunRetries,
  runningRetries,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmClearAllOpen, setConfirmClearAllOpen] = useState(false);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleDeleteSelected = async () => {
    if (selectedIds.length === 0) return;
    await onDeleteLogs({ ids: selectedIds });
    setSelectedIds([]);
  };

  const handleConfirmClearAll = async () => {
    await onDeleteLogs({ clearAll: true });
    setSelectedIds([]);
    setConfirmClearAllOpen(false);
  };

  return (
    <div className="space-y-4">
      {/* Header Simple Figures (NO charts — excludes test sends from production totals!) */}
      <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm">
            <div>
              <span className="text-slate-500">কতগুলো গেছে: </span>
              <strong className="text-slate-900">{toBanglaDigits(figures.totalDispatches)}</strong>
            </div>
            <div>
              <span className="text-slate-500">কতগুলো সফল: </span>
              <strong className="text-[#0F766E]">{toBanglaDigits(figures.successCount)}</strong>
            </div>
            <div>
              <span className="text-slate-500">কতগুলো ব্যর্থ: </span>
              <strong className="text-rose-600">{toBanglaDigits(figures.failedCount)}</strong>
            </div>
            {figures.testCount > 0 && (
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg font-semibold">
                টেস্ট: {toBanglaDigits(figures.testCount)} (মূল হিসাবের বাইরে)
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {retryQueue.length > 0 && (
              <button
                type="button"
                disabled={runningRetries}
                onClick={onRunRetries}
                className="h-8 px-3 rounded-lg bg-[#FFF9EC] border border-[#F2A007] text-xs font-bold text-slate-900 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${runningRetries ? 'animate-spin' : ''}`} />
                <span>রিট্রাই চালান ({toBanglaDigits(retryQueue.length)})</span>
              </button>
            )}

            <button
              type="button"
              onClick={onRefresh}
              className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>রিফ্রেশ</span>
            </button>
          </div>
        </div>

        {/* Retention Controls + Honest Lazy Cleanup Mechanism */}
        <div className="pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={retention.autoDeleteEnabled}
                onChange={(e) => onUpdateRetention({ autoDeleteEnabled: e.target.checked })}
                className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
              />
              <span>অটো ডিলিট</span>
            </label>

            <select
              value={retention.retentionDays}
              disabled={!retention.autoDeleteEnabled}
              onChange={(e) =>
                onUpdateRetention({
                  retentionDays: Number(e.target.value) as 3 | 7 | 14 | 30,
                })
              }
              className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-800 disabled:opacity-50"
            >
              <option value={3}>৩ দিন পর</option>
              <option value={7}>৭ দিন পর</option>
              <option value={14}>১৪ দিন পর</option>
              <option value={30}>৩০ দিন পর</option>
            </select>

            <span className="text-[11px] text-slate-500">
              {retention.autoDeleteEnabled
                ? `ট্যাব খুললে মেয়াদোত্তীর্ণ লগ পরিষ্কার হয় (ব্যাকগ্রাউন্ড জব নয়)${
                    retention.lastCleanupAt
                      ? ` · শেষ ক্লিনআপ: ${new Date(retention.lastCleanupAt).toLocaleString('bn-BD')}`
                      : ''
                  }`
                : 'বন্ধ থাকলে কোনো লগ স্বয়ংক্রিয়ভাবে মুছে যায় না।'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={handleDeleteSelected}
              title={selectedIds.length === 0 ? 'মুছতে অন্তত একটি সারি বাছুন' : undefined}
              className="h-8 px-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>নির্বাচিত মুছুন ({toBanglaDigits(selectedIds.length)})</span>
            </button>

            <button
              type="button"
              disabled={logs.length === 0}
              onClick={() => setConfirmClearAllOpen(true)}
              title={logs.length === 0 ? 'মোছার মতো কোনো লগ নেই' : undefined}
              className="h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              সব একসাথে মুছুন
            </button>
          </div>
        </div>
      </div>

      {/* Dispatch Logs List (Responsive: Cards on Mobile, Clean Table on Desktop) */}
      <div className="rounded-2xl bg-white border border-[#EAE0C8] overflow-hidden">
        {logs.length === 0 ? (
          <div className="p-8 text-center text-xs font-semibold text-slate-500">
            এখনো কোনো ডিসপ্যাচ লগ রেকর্ড হয়নি।
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FFF9EC] border-b border-[#EAE0C8] text-[11px] font-extrabold text-slate-700">
                    <th className="py-2.5 px-3 w-8" />
                    <th className="py-2.5 px-3">সময়</th>
                    <th className="py-2.5 px-3">ইভেন্ট</th>
                    <th className="py-2.5 px-3">গন্তব্য</th>
                    <th className="py-2.5 px-3">ফলাফল</th>
                    <th className="py-2.5 px-3">বার্তার অংশ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {logs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(log.id)}
                          onChange={() => toggleSelect(log.id)}
                          className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">
                        {new Date(log.timestamp).toLocaleString('bn-BD')}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-800">
                        <div className="flex items-center gap-1.5">
                          <span>{log.eventType}</span>
                          {log.isTest && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                              টেস্ট
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">
                        {log.maskedDestination || maskTelegramDestination(log.recipientChatId)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {log.status === 'sent' ? (
                          <span className="inline-flex items-center gap-1 font-bold text-[#0F766E]">
                            <CheckCircle2 className="w-3.5 h-3.5" /> সফল
                            {log.retryCount ? ` (রিট্রাই ${toBanglaDigits(log.retryCount)})` : ''}
                          </span>
                        ) : log.status === 'queued' ? (
                          <span className="inline-flex items-center gap-1 font-bold text-amber-700">
                            <Clock className="w-3.5 h-3.5" /> কিউতে
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-bold text-rose-600">
                            <XCircle className="w-3.5 h-3.5" /> ব্যর্থ
                            {log.retryCount ? ` (রিট্রাই ${toBanglaDigits(log.retryCount)})` : ''}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 max-w-xs truncate">
                        {log.errorMessage || log.queuedReason || log.messagePreview}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {logs.map((log) => (
                <div key={log.id} className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 font-bold text-slate-900">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(log.id)}
                        onChange={() => toggleSelect(log.id)}
                        className="w-4 h-4 accent-[#0F766E] rounded"
                      />
                      <span>{log.eventType}</span>
                      {log.isTest && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                          টেস্ট
                        </span>
                      )}
                    </label>
                    <span
                      className={`font-bold ${
                        log.status === 'sent'
                          ? 'text-[#0F766E]'
                          : log.status === 'queued'
                            ? 'text-amber-700'
                            : 'text-rose-600'
                      }`}
                    >
                      {log.status === 'sent' ? 'সফল' : log.status === 'queued' ? 'কিউতে' : 'ব্যর্থ'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 flex items-center justify-between">
                    <span>{new Date(log.timestamp).toLocaleString('bn-BD')}</span>
                    <span className="font-mono">
                      {log.maskedDestination || maskTelegramDestination(log.recipientChatId)}
                    </span>
                  </div>
                  <p className="text-slate-700 line-clamp-2">
                    {log.errorMessage || log.queuedReason || log.messagePreview}
                  </p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Confirmation Modal for Clear All Logs */}
      {confirmClearAllOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">সব ডিসপ্যাচ লগ মুছে ফেলবেন?</h3>
            <p className="text-xs text-slate-600">
              মোট {toBanglaDigits(logs.length)}টি ডিসপ্যাচ লগ স্থায়ীভাবে মুছে যাবে। এই কাজটি আর ফিরিয়ে আনা যাবে না।
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearAllOpen(false)}
                className="h-9 px-4 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmClearAll}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                হ্যাঁ, সব মুছুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
