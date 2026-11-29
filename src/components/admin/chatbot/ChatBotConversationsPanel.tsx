import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  MessageCircle,
  Send,
  Trash2,
  ShieldBan,
  UserCheck,
  Bot,
  Clock,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  X,
  Loader2,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import type {
  AiBrainConfig,
  ChatBotConversation,
  ChatBotRetentionConfig,
  ChatBotRetentionPeriod,
} from '../../../types';
import {
  blockVisitorIpViaIpTab,
  clearAllChatBotConversations,
  deleteCustomerConversations,
  deleteSingleConversation,
  fetchChatBotConversations,
  releaseConversationToBot,
  sendStaffHumanReply,
  updateChatBotRetention,
} from '../../../lib/chatBotApiClient';
import { CHATBOT_UNIFIED_UPDATED_EVENT } from '../../../lib/chatBotUnifiedSync';

interface ChatBotConversationsPanelProps {
  brains: AiBrainConfig[];
  retention: ChatBotRetentionConfig;
  initialOpenConversationId?: string | null;
  onRetentionUpdated: (next: ChatBotRetentionConfig) => void;
  onBlockIp?: (ip: string, reason: string) => Promise<void>;
  onNavigateToCustomers?: () => void;
  onRefreshOverview?: () => Promise<void>;
}

const OUTCOME_LABELS: Record<string, { label: string; cls: string }> = {
  ordered: { label: 'অর্ডার হয়েছে', cls: 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25' },
  inquiry: { label: 'শুধু জিজ্ঞেস', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  agent_handoff: {
    label: 'agent-এর কাছে গেছে',
    cls: 'bg-[#FFF9EC] text-amber-900 border-[#F2A007]/40',
  },
  unanswered: { label: 'উত্তর হয়নি', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const PERIOD_OPTIONS: Array<{ value: ChatBotRetentionPeriod; label: string }> = [
  { value: '1h', label: '১ ঘণ্টা' },
  { value: '6h', label: '৬ ঘণ্টা' },
  { value: '1d', label: '১ দিন' },
  { value: '7d', label: '৭ দিন' },
  { value: '30d', label: '৩০ দিন' },
];

function formatBnDateTime(iso?: string): string {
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

export const ChatBotConversationsPanel: React.FC<ChatBotConversationsPanelProps> = ({
  brains,
  retention,
  initialOpenConversationId,
  onRetentionUpdated,
  onBlockIp,
  onNavigateToCustomers,
  onRefreshOverview,
}) => {
  const [items, setItems] = useState<ChatBotConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [storageStartedAt, setStorageStartedAt] = useState('');

  const [search, setSearch] = useState('');
  const [outcome, setOutcome] = useState('all');
  const [botFilter, setBotFilter] = useState('all');
  const [showTestOnly, setShowTestOnly] = useState(false);

  const [activeConv, setActiveConv] = useState<ChatBotConversation | null>(null);
  const [staffReplyText, setStaffReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [savingRetention, setSavingRetention] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    body: string;
    actionLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const showToast = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((c) => (c === msg ? null : c)), 4000);
  };

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchChatBotConversations({
        page,
        limit: 15,
        search,
        outcome,
        botId: botFilter,
        onlyTest: showTestOnly,
        includeTest: showTestOnly,
      });
      setItems(res.items || []);
      setTotal(res.total || 0);
      setTotalPages(res.totalPages || 1);
      setStorageStartedAt(res.storageStartedAt || '');
      if (initialOpenConversationId) {
        const match = (res.items || []).find((c) => c.id === initialOpenConversationId);
        if (match) setActiveConv(match);
      }
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [page, search, outcome, botFilter, showTestOnly, initialOpenConversationId]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    const onUnifiedUpdated = () => {
      loadList();
    };
    window.addEventListener(CHATBOT_UNIFIED_UPDATED_EVENT, onUnifiedUpdated);
    return () => window.removeEventListener(CHATBOT_UNIFIED_UPDATED_EVENT, onUnifiedUpdated);
  }, [loadList]);

  const handleStaffSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !staffReplyText.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      const updated = await sendStaffHumanReply(activeConv.id, staffReplyText.trim());
      setActiveConv(updated);
      setStaffReplyText('');
      setItems((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
      showToast('মানব রিপ্লাই পাঠানো হয়েছে — এই চ্যাটে বট সাময়িকভাবে বন্ধ আছে');
    } catch (err: any) {
      showToast(err?.message || 'রিপ্লাই পাঠানো ব্যর্থ');
    } finally {
      setSendingReply(false);
    }
  };

  const handleReleaseToBot = async () => {
    if (!activeConv) return;
    try {
      const updated = await releaseConversationToBot(activeConv.id);
      setActiveConv(updated);
      setItems((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
      showToast('চ্যাটটি আবার বটের দায়িত্বে ফিরিয়ে দেওয়া হয়েছে');
    } catch (err: any) {
      showToast(err?.message || 'রিলিজ ব্যর্থ');
    }
  };

  const handleBlockVisitorIp = async (ip: string) => {
    if (!ip || ip === 'unknown') return;
    try {
      await blockVisitorIpViaIpTab(ip, 'চ্যাট বট ইনবক্স থেকে ব্লক করা হয়েছে');
      if (onBlockIp) {
        await onBlockIp(ip, 'চ্যাট বট ইনবক্স থেকে ব্লক করা হয়েছে');
      }
      showToast(`IP ${ip} বিদ্যমান আইপি ব্লকলিস্টে যুক্ত হয়েছে`);
      await loadList();
    } catch {
      showToast('IP ব্লক করতে ব্যর্থ হয়েছে');
    }
  };

  const handleUpdateRetention = async (patch: Partial<ChatBotRetentionConfig>) => {
    setSavingRetention(true);
    try {
      const res = await updateChatBotRetention(patch);
      onRetentionUpdated(res.retention);
      if (res.removedCount > 0) {
        showToast(`অটো ক্লিনআপ সম্পন্ন: ${res.removedCount}টি পুরোনো চ্যাট মুছে ফেলা হয়েছে`);
        await loadList();
      } else {
        showToast('রিটেনশন সেটিংস সংরক্ষিত হয়েছে');
      }
    } catch (err: any) {
      showToast(err?.message || 'সেটিংস সংরক্ষণ ব্যর্থ');
    } finally {
      setSavingRetention(false);
    }
  };

  return (
    <div className="space-y-5">
      {notice && (
        <div className="p-3 rounded-xl bg-[#0F766E]/10 border border-[#0F766E]/25 text-xs font-semibold text-[#0F766E]">
          {notice}
        </div>
      )}

      {/* §5A Chat-History Retention Bar (Honest Mechanism — Auto + Manual Delete) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#0F766E]" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              চ্যাট হিস্ট্রি রিটেনশন
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                disabled={savingRetention}
                checked={retention.autoDeleteEnabled}
                onChange={(e) => handleUpdateRetention({ autoDeleteEnabled: e.target.checked })}
                className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
              />
              <span>অটো ডিলিট</span>
            </label>

            <select
              disabled={!retention.autoDeleteEnabled || savingRetention}
              value={retention.autoDeletePeriod}
              onChange={(e) =>
                handleUpdateRetention({
                  autoDeletePeriod: e.target.value as ChatBotRetentionPeriod,
                })
              }
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-800 dark:text-slate-200 disabled:opacity-50"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={total === 0}
              onClick={() =>
                setConfirmModal({
                  title: 'সব চ্যাট হিস্ট্রি মুছবেন?',
                  body: `মোট ${total}টি কথোপকথন স্থায়ীভাবে মুছে ফেলা হবে। অর্ডার এবং কাস্টমার মেমরি অক্ষত থাকবে। এই কাজটি Activity Log-এ সংরক্ষিত হবে।`,
                  actionLabel: `${total}টি চ্যাট মুছুন`,
                  onConfirm: async () => {
                    const removed = await clearAllChatBotConversations();
                    setActiveConv(null);
                    await loadList();
                    if (onRefreshOverview) await onRefreshOverview();
                    showToast(`${removed}টি চ্যাট মুছে ফেলা হয়েছে (অর্ডার ও মেমরি অক্ষত)`);
                  },
                })
              }
              className="h-8 px-3 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>সব চ্যাট মুছুন</span>
            </button>
          </div>
        </div>

        <div className="text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            পদ্ধতি: চ্যাট বট ট্যাব খুললে এবং তালিকা পড়ার সময় মেয়াদোত্তীর্ণ চ্যাট স্বয়ংক্রিয়ভাবে পরিষ্কার হয় (ব্যাকগ্রাউন্ড ক্রন জব নেই)।
          </span>
          <span>
            শেষ ক্লিনআপ: <strong>{formatBnDateTime(retention.lastCleanupAt)}</strong>
            {typeof retention.lastCleanupRemovedCount === 'number'
              ? ` (${retention.lastCleanupRemovedCount}টি মুছেছে)`
              : ''}
          </span>
          <span>চ্যাট মুছলে অর্ডার বা কাস্টমার মেমরি মুছে না।</span>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="ফোন, নাম, IP বা শব্দ দিয়ে খুঁজুন..."
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
          />
        </div>

        <select
          value={outcome}
          onChange={(e) => {
            setOutcome(e.target.value);
            setPage(1);
          }}
          className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-200"
        >
          <option value="all">সব ফলাফল</option>
          <option value="ordered">অর্ডার হয়েছে</option>
          <option value="inquiry">শুধু জিজ্ঞেস</option>
          <option value="agent_handoff">agent-এর কাছে গেছে</option>
          <option value="unanswered">উত্তর হয়নি</option>
        </select>

        <select
          value={botFilter}
          onChange={(e) => {
            setBotFilter(e.target.value);
            setPage(1);
          }}
          className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-200"
        >
          <option value="all">সব বট</option>
          {brains.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => {
            setShowTestOnly((p) => !p);
            setPage(1);
          }}
          className={`h-9 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
            showTestOnly
              ? 'bg-[#F2A007] border-[#D98B00] text-slate-950'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
          }`}
        >
          টেস্ট
        </button>

        <button
          type="button"
          onClick={loadList}
          className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>রিফ্রেশ</span>
        </button>
      </div>

      {/* Main Inbox Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Conversation List */}
        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
            <span>কথোপকথন ({total})</span>
            <span>
              পৃষ্ঠা {page} / {totalPages}
            </span>
          </div>

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>লোড হচ্ছে...</span>
            </div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center space-y-2 text-xs text-slate-500">
              <MessageCircle className="w-7 h-7 mx-auto text-slate-300" />
              <div className="font-semibold text-slate-700 dark:text-slate-300">
                কোনো কথোপকথন পাওয়া যায়নি
              </div>
              <div>
                আগে চ্যাট হিস্ট্রি সংরক্ষিত ছিল না — এই রিবিল্ড থেকে প্রতিটি কথোপকথন সংরক্ষণ শুরু হয়েছে
                {storageStartedAt ? ` (${formatBnDateTime(storageStartedAt)})` : ''}।
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
              {items.map((conv) => {
                const outcomeMeta = OUTCOME_LABELS[conv.outcome] || OUTCOME_LABELS.inquiry;
                const isSelected = activeConv?.id === conv.id;
                const lastMsg = conv.messages[conv.messages.length - 1];

                return (
                  <div
                    key={conv.id}
                    onClick={() => setActiveConv(conv)}
                    className={`p-3.5 cursor-pointer transition-colors space-y-1.5 ${
                      isSelected
                        ? 'bg-[#0F766E]/8 border-l-3 border-l-[#0F766E]'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {conv.customerName || conv.customerPhone || conv.visitorIp}
                        </span>
                        {conv.isTest && (
                          <span className="px-1.5 py-0.2 rounded bg-[#F2A007]/25 text-amber-950 text-[10px] font-bold">
                            টেস্ট
                          </span>
                        )}
                        {conv.humanTakeover && (
                          <span className="px-1.5 py-0.2 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                            মানব সক্রিয়
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-500 shrink-0">
                        {formatBnDateTime(conv.updatedAt)}
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                      {lastMsg ? lastMsg.text : 'মেসেজ নেই'}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className={`px-2 py-0.5 rounded border font-semibold ${outcomeMeta.cls}`}>
                        {outcomeMeta.label}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono">
                        IP: {conv.visitorIp}
                      </span>
                      {conv.isRepeatIp && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                          রিপিট IP
                        </span>
                      )}
                      {conv.isBlockedIp && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-semibold">
                          ব্লকড
                        </span>
                      )}
                      <span className="text-slate-500 truncate">{conv.botName}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {totalPages > 1 && (
            <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-7 px-2.5 rounded border border-slate-200 flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>আগে</span>
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-7 px-2.5 rounded border border-slate-200 flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <span>পরে</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Full Transcript + Human Takeover */}
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col min-h-[420px]">
          {!activeConv ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-xs text-slate-500">
              <MessageCircle className="w-8 h-8 text-slate-300 mb-2" />
              <span>বাম তালিকা থেকে যেকোনো কথোপকথন খুলুন</span>
            </div>
          ) : (
            <>
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      {activeConv.customerName || 'অজ্ঞাত ভিজিটর'}
                    </span>
                    {activeConv.customerPhone && (
                      <button
                        type="button"
                        onClick={() => onNavigateToCustomers && onNavigateToCustomers()}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0F766E]/10 text-[#0F766E] text-xs font-semibold cursor-pointer hover:underline"
                      >
                        <span>{activeConv.customerPhone}</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                    <span className="text-[11px] font-mono text-slate-500">
                      IP: {activeConv.visitorIp}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeConv.humanTakeover && (
                      <button
                        type="button"
                        onClick={handleReleaseToBot}
                        className="h-7 px-2.5 rounded-lg bg-[#0F766E] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Bot className="w-3.5 h-3.5" />
                        <span>বট চালু করুন</span>
                      </button>
                    )}

                    {activeConv.visitorIp && activeConv.visitorIp !== 'unknown' && !activeConv.isBlockedIp && (
                      <button
                        type="button"
                        onClick={() => handleBlockVisitorIp(activeConv.visitorIp)}
                        className="h-7 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <ShieldBan className="w-3.5 h-3.5" />
                        <span>IP ব্লক</span>
                      </button>
                    )}

                    {activeConv.customerPhone && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmModal({
                            title: 'এই গ্রাহকের সব চ্যাট মুছবেন?',
                            body: `${activeConv.customerPhone} নম্বরের সব কথোপকথন মুছে যাবে। অর্ডার ও কাস্টমার মেমরি অক্ষত থাকবে।`,
                            actionLabel: 'গ্রাহকের সব চ্যাট মুছুন',
                            onConfirm: async () => {
                              const n = await deleteCustomerConversations(activeConv.customerPhone!);
                              setActiveConv(null);
                              await loadList();
                              showToast(`${n}টি চ্যাট মুছে ফেলা হয়েছে`);
                            },
                          })
                        }
                        className="h-7 px-2.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-[11px] font-semibold cursor-pointer"
                      >
                        গ্রাহকের সব চ্যাট মুছুন
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setConfirmModal({
                          title: 'এই কথোপকথন মুছবেন?',
                          body: '১টি কথোপকথন মুছে যাবে। এর থেকে তৈরি কোনো অর্ডার বা কাস্টমার মেমরি মুছবে না।',
                          actionLabel: 'মুছুন',
                          onConfirm: async () => {
                            await deleteSingleConversation(activeConv.id);
                            setActiveConv(null);
                            await loadList();
                            showToast('কথোপকথন মুছে ফেলা হয়েছে');
                          },
                        })
                      }
                      aria-label="এই চ্যাট মুছুন"
                      className="h-7 px-2 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {activeConv.humanTakeover && (
                  <div className="px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-[11px] font-semibold text-sky-800 flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>
                      মানব সাপোর্ট চালু ({activeConv.takenOverBy || 'স্টাফ'}) — রিলিজ না করা পর্যন্ত এই চ্যাটে বট উত্তর দেবে না।
                    </span>
                  </div>
                )}
              </div>

              {/* Messages */}
              <div className="flex-1 p-4 space-y-2.5 max-h-[380px] overflow-y-auto bg-slate-50/60 dark:bg-slate-950">
                {activeConv.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.sender === 'customer' ? 'justify-start' : 'justify-end'}`}
                  >
                    <div
                      className={`max-w-[82%] rounded-xl px-3.5 py-2.5 text-xs whitespace-pre-wrap leading-relaxed ${
                        m.sender === 'customer'
                          ? 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white'
                          : m.sender === 'staff'
                            ? 'bg-sky-600 text-white'
                            : 'bg-[#0F766E] text-white'
                      }`}
                    >
                      <div className="text-[10px] opacity-80 mb-0.5 font-semibold">
                        {m.sender === 'customer'
                          ? activeConv.customerName || 'কাস্টমার'
                          : m.sender === 'staff'
                            ? `স্টাফ (${m.staffName || 'Admin'})`
                            : activeConv.botName}
                      </div>
                      <div>{m.text}</div>
                      <div className="text-[9px] opacity-70 mt-1 text-right">
                        {formatBnDateTime(m.timestamp)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Staff Human Reply Box */}
              <form
                onSubmit={handleStaffSend}
                className="p-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={staffReplyText}
                  onChange={(e) => setStaffReplyText(e.target.value)}
                  placeholder="মানব প্রতিনিধি হিসেবে রিপ্লাই লিখুন (পাঠালে বট পজ হবে)..."
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={sendingReply || !staffReplyText.trim()}
                  className="h-9 px-3.5 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {sendingReply ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>রিপ্লাই</span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {/* Confirmation Dialog */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {confirmModal.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs text-slate-700 dark:text-slate-300">
              <p>{confirmModal.body}</p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmModal(null)}
                  className="h-9 px-4 rounded-lg border border-slate-200 font-semibold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await confirmModal.onConfirm();
                    setConfirmModal(null);
                  }}
                  className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
                >
                  {confirmModal.actionLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
