import React, { useCallback, useEffect, useState } from 'react';
import {
  HelpCircle,
  CheckCircle2,
  Plus,
  Trash2,
  Edit3,
  Save,
  ExternalLink,
  Loader2,
  X,
} from 'lucide-react';
import type { ChatBotSavedQA, ChatBotUnansweredItem } from '../../../types';
import {
  deleteChatBotQAPair,
  fetchChatBotUnanswered,
  resolveUnansweredItemApi,
  saveChatBotQAPair,
} from '../../../lib/chatBotApiClient';

interface ChatBotUnansweredPanelProps {
  fallbackMessage: string;
  whatsappNumber: string;
  onChangeFallbackMessage: (next: string) => void;
  onSaveFallbackMessage: () => Promise<void>;
  savingFallback: boolean;
  onOpenConversation: (conversationId: string) => void;
}

function formatBnTime(iso?: string): string {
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

export const ChatBotUnansweredPanel: React.FC<ChatBotUnansweredPanelProps> = ({
  fallbackMessage,
  whatsappNumber,
  onChangeFallbackMessage,
  onSaveFallbackMessage,
  savingFallback,
  onOpenConversation,
}) => {
  const [unanswered, setUnanswered] = useState<ChatBotUnansweredItem[]>([]);
  const [savedQAs, setSavedQAs] = useState<ChatBotSavedQA[]>([]);
  const [loading, setLoading] = useState(true);
  const [includeTest, setIncludeTest] = useState(false);

  const [answeringItem, setAnsweringItem] = useState<ChatBotUnansweredItem | null>(null);
  const [answerDraft, setAnswerDraft] = useState('');
  const [savingAnswer, setSavingAnswer] = useState(false);

  const [editingQA, setEditingQA] = useState<ChatBotSavedQA | null>(null);
  const [qaModalOpen, setQaModalOpen] = useState(false);
  const [qaQuestion, setQaQuestion] = useState('');
  const [qaReply, setQaReply] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchChatBotUnanswered(includeTest);
      setUnanswered(res.unanswered || []);
      setSavedQAs(res.savedQAs || []);
    } catch {
      setUnanswered([]);
    } finally {
      setLoading(false);
    }
  }, [includeTest]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const showToast = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((c) => (c === msg ? null : c)), 3500);
  };

  const handleResolveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!answeringItem || !answerDraft.trim()) return;
    setSavingAnswer(true);
    try {
      await resolveUnansweredItemApi(answeringItem.id, answerDraft.trim());
      setAnsweringItem(null);
      setAnswerDraft('');
      await loadData();
      showToast('উত্তর সংরক্ষিত হয়েছে — পরবর্তীতে এই প্রশ্ন ও কাছাকাছি প্রশ্নে বট সরাসরি উত্তর দেবে');
    } finally {
      setSavingAnswer(false);
    }
  };

  const openQaModal = (qa?: ChatBotSavedQA) => {
    setEditingQA(qa || null);
    setQaQuestion(qa?.question || '');
    setQaReply(qa?.reply || '');
    setQaModalOpen(true);
  };

  const handleSaveQA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qaQuestion.trim() || !qaReply.trim()) return;
    await saveChatBotQAPair({
      id: editingQA?.id,
      question: qaQuestion.trim(),
      reply: qaReply.trim(),
    });
    setQaModalOpen(false);
    setEditingQA(null);
    await loadData();
    showToast('প্রশ্ন-উত্তর সংরক্ষিত হয়েছে');
  };

  const handleDeleteQA = async (id: string) => {
    await deleteChatBotQAPair(id);
    await loadData();
    showToast('প্রশ্ন-উত্তর মুছে ফেলা হয়েছে');
  };

  const openItems = unanswered.filter((u) => u.status === 'open');

  return (
    <div className="space-y-5">
      {notice && (
        <div className="p-3 rounded-xl bg-[#0F766E]/10 border border-[#0F766E]/25 text-xs font-semibold text-[#0F766E]">
          {notice}
        </div>
      )}

      {/* Unanswered Queue (§7) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-rose-600" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              উত্তর হয়নি ({openItems.length})
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setIncludeTest((p) => !p)}
            className={`h-8 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
              includeTest
                ? 'bg-[#F2A007] border-[#D98B00] text-slate-950'
                : 'border-slate-200 text-slate-700'
            }`}
          >
            টেস্টসহ দেখুন
          </button>
        </div>

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>লোড হচ্ছে...</span>
          </div>
        ) : openItems.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            কোনো অমীমাংসিত প্রশ্ন নেই।
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {openItems.map((item) => (
              <div
                key={item.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    "{item.question}"
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                    <span>{formatBnTime(item.createdAt)}</span>
                    {item.isTest && (
                      <span className="px-1.5 py-0.2 rounded bg-[#F2A007]/25 text-amber-950 font-bold">
                        টেস্ট
                      </span>
                    )}
                    {item.conversationId && (
                      <button
                        type="button"
                        onClick={() => onOpenConversation(item.conversationId!)}
                        className="inline-flex items-center gap-1 text-[#0F766E] font-semibold hover:underline cursor-pointer"
                      >
                        <span>কথোপকথন দেখুন</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setAnsweringItem(item);
                    setAnswerDraft('');
                  }}
                  className="h-8 px-3.5 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold shrink-0 cursor-pointer self-start sm:self-auto"
                >
                  উত্তর সেট করুন
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Saved Question -> Reply Pairs */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#0F766E]" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              সংরক্ষিত প্রশ্ন ও উত্তর ({savedQAs.length})
            </h2>
          </div>

          <button
            type="button"
            onClick={() => openQaModal()}
            className="h-8 px-3 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>নতুন প্রশ্ন-উত্তর</span>
          </button>
        </div>

        {savedQAs.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            এখনো কোনো প্রশ্ন-উত্তর যোগ করা হয়নি।
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {savedQAs.map((qa) => (
              <div
                key={qa.id}
                className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="space-y-1 text-xs min-w-0">
                  <div className="font-bold text-slate-900 dark:text-white">প্রশ্ন: {qa.question}</div>
                  <div className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                    উত্তর: {qa.reply}
                  </div>
                  <div className="text-[11px] text-slate-500">ব্যবহৃত হয়েছে: {qa.hitCount || 0} বার</div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openQaModal(qa)}
                    aria-label="সম্পাদনা"
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteQA(qa.id)}
                    aria-label="মুছুন"
                    className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Editable Generic Fallback Message */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            সাধারণ ফলব্যাক মেসেজ (উত্তর না জানলে যা পাঠাবে)
          </h2>
          <span className="text-[11px] text-slate-500">
            হোয়াটসঅ্যাপ হ্যান্ডঅফ: {whatsappNumber}
          </span>
        </div>

        <textarea
          rows={3}
          value={fallbackMessage}
          onChange={(e) => onChangeFallbackMessage(e.target.value)}
          className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
        />

        <div className="flex justify-end">
          <button
            type="button"
            disabled={savingFallback}
            onClick={onSaveFallbackMessage}
            className="h-9 px-4 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {savingFallback ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>ফলব্যাক সংরক্ষণ</span>
          </button>
        </div>
      </div>

      {/* Modal: Resolve Unanswered Item */}
      {answeringItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                এই প্রশ্নের উত্তর সেট করুন
              </h3>
              <button
                type="button"
                onClick={() => setAnsweringItem(null)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleResolveSubmit} className="p-5 space-y-3.5">
              <div className="p-3 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/35 text-xs text-slate-900 font-semibold">
                প্রশ্ন: {answeringItem.question}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  বটের উত্তর *
                </label>
                <textarea
                  rows={4}
                  required
                  value={answerDraft}
                  onChange={(e) => setAnswerDraft(e.target.value)}
                  placeholder="সঠিক উত্তরটি এখানে লিখুন..."
                  className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAnsweringItem(null)}
                  className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingAnswer}
                  className="h-9 px-4 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  সংরক্ষণ করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add / Edit Saved QA */}
      {qaModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingQA ? 'প্রশ্ন-উত্তর সম্পাদনা' : 'নতুন প্রশ্ন-উত্তর'}
              </h3>
              <button
                type="button"
                onClick={() => setQaModalOpen(false)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveQA} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">প্রশ্ন *</label>
                <input
                  type="text"
                  required
                  value={qaQuestion}
                  onChange={(e) => setQaQuestion(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">উত্তর *</label>
                <textarea
                  rows={4}
                  required
                  value={qaReply}
                  onChange={(e) => setQaReply(e.target.value)}
                  className="w-full p-3 rounded-lg border border-slate-200 bg-white text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setQaModalOpen(false)}
                  className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold cursor-pointer"
                >
                  সংরক্ষণ করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
