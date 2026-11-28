import React, { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  Trash2,
  RefreshCw,
  Loader2,
  Save,
  User,
  MapPin,
  ShoppingBag,
  Search,
} from 'lucide-react';
import type { ChatBotCustomerMemory, ChatBotRetentionConfig } from '../../../types';
import {
  fetchChatBotMemories,
  forgetCustomerMemoryApi,
  updateChatBotRetention,
} from '../../../lib/chatBotApiClient';

interface ChatBotMemoryPanelProps {
  retention: ChatBotRetentionConfig;
  onRetentionUpdated: (next: ChatBotRetentionConfig) => void;
}

export const ChatBotMemoryPanel: React.FC<ChatBotMemoryPanelProps> = ({
  retention,
  onRetentionUpdated,
}) => {
  const [memories, setMemories] = useState<ChatBotCustomerMemory[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [retentionDays, setRetentionDays] = useState<number>(retention.memoryRetentionDays || 90);
  const [savingDays, setSavingDays] = useState(false);
  const [forgettingPhone, setForgettingPhone] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadMemories = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchChatBotMemories(false);
      setMemories(res.memories || []);
      if (res.retention?.memoryRetentionDays) {
        setRetentionDays(res.retention.memoryRetentionDays);
      }
    } catch {
      setMemories([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMemories();
  }, [loadMemories]);

  const handleSaveDays = async () => {
    setSavingDays(true);
    try {
      const res = await updateChatBotRetention({ memoryRetentionDays: retentionDays });
      onRetentionUpdated(res.retention);
      setNotice(`গ্লোবাল রিটেনশন ${res.retention.memoryRetentionDays} দিন সংরক্ষিত হয়েছে`);
      window.setTimeout(() => setNotice(null), 3500);
    } finally {
      setSavingDays(false);
    }
  };

  const handleForget = async (phone: string) => {
    setForgettingPhone(phone);
    try {
      await forgetCustomerMemoryApi(phone);
      setMemories((prev) => prev.filter((m) => m.phone !== phone));
      setNotice(`${phone} নম্বরের কাস্টমার মেমরি মুছে ফেলা হয়েছে`);
      window.setTimeout(() => setNotice(null), 3500);
    } finally {
      setForgettingPhone(null);
    }
  };

  const filtered = memories.filter((m) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      m.phone.toLowerCase().includes(q) ||
      (m.name || '').toLowerCase().includes(q) ||
      (m.address || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      {notice && (
        <div className="p-3 rounded-xl bg-[#0F766E]/10 border border-[#0F766E]/25 text-xs font-semibold text-[#0F766E]">
          {notice}
        </div>
      )}

      {/* Three Memory Layers Overview (§5) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
          <div className="text-xs font-bold text-[#0F766E]">১. চলতি কথার মেমরি</div>
          <div className="text-xs text-slate-600 dark:text-slate-400">
            একই কথোপকথনে দেখা পণ্য, ভ্যারিয়েন্ট, নাম ও ঠিকানা বট মনে রাখে।
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
          <div className="text-xs font-bold text-[#0F766E]">২. কাস্টমার মেমরি (নম্বর ভিত্তিক)</div>
          <div className="text-xs text-slate-600 dark:text-slate-400">
            ফোন নম্বরে নাম, ঠিকানা ও আগের অর্ডার সংরক্ষিত থাকে — ফিরে এলে চিনতে পারে। চ্যাট মুছলেও এটি মুছে না, কেবল "ভুলে যাও" চাপলে মুছে।
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
          <div className="text-xs font-bold text-[#0F766E]">৩. দোকানের তথ্য (লাইভ পড়া)</div>
          <div className="text-xs text-slate-600 dark:text-slate-400">
            দাম, স্টক, ডেলিভারি জোন ও নীতিমালা প্রতিবার সরাসরি লাইভ ডেটাবেস থেকে পড়ে — কখনো পুরোনো তথ্য বলে না।
          </div>
        </div>
      </div>

      {/* Global Retention Setting (default 90 days) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
          <Brain className="w-4 h-4 text-[#0F766E]" />
          <span>কথোপকথন সংরক্ষণ মেয়াদ (ডিফল্ট ৯০ দিন)</span>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="number"
            min={1}
            max={3650}
            value={retentionDays}
            onChange={(e) => setRetentionDays(Math.max(1, Number(e.target.value) || 90))}
            className="w-24 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
          />
          <span className="text-xs text-slate-500">দিন</span>
          <button
            type="button"
            disabled={savingDays}
            onClick={handleSaveDays}
            className="h-9 px-3.5 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {savingDays ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>সংরক্ষণ</span>
          </button>
        </div>
      </div>

      {/* Per-Customer Memory List */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            কাস্টমার মেমরি ({filtered.length})
          </h2>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="নম্বর বা নাম খুঁজুন..."
                className="h-8 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={loadMemories}
              className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>লোড হচ্ছে...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            এখনো কোনো কাস্টমার মেমরি সংরক্ষিত হয়নি।
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((mem) => (
              <div
                key={mem.phone}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {mem.phone}
                    </span>
                    {mem.name && (
                      <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300">
                        <User className="w-3 h-3 text-[#0F766E]" />
                        {mem.name}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FFF9EC] text-amber-900 border border-[#F2A007]/35 text-[11px] font-semibold">
                      <ShoppingBag className="w-3 h-3" />
                      <span>আগের অর্ডার: {(mem.pastOrderIds || []).length}টি</span>
                    </span>
                  </div>
                  {mem.address && (
                    <div className="flex items-center gap-1 text-slate-600 dark:text-slate-400">
                      <MapPin className="w-3 h-3 shrink-0 text-slate-400" />
                      <span>{mem.address}</span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={forgettingPhone === mem.phone}
                  onClick={() => handleForget(mem.phone)}
                  className="h-8 px-3 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>ভুলে যাও</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
