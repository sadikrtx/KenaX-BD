import React, { useMemo, useState } from 'react';
import {
  Bot,
  ShoppingBag,
  FileText,
  Clock,
  Save,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Phone,
  Plug,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiBrainConfig,
  ChatBotProfileConfig,
  ChatBotWorkingHoursConfig,
  SiteSettings,
} from '../../../types';
import { resolveStoreProfileChannels } from '../../../lib/chatBotBrainEngine';

interface ChatBotSettingsPanelProps {
  brains: AiBrainConfig[];
  siteSettings: SiteSettings;
  draft: {
    aiBotEnabled: boolean;
    aiBotAllowOrdering: boolean;
    aiBotShowExactStock: boolean;
    aiBotName: string;
    aiBotWelcomeMessage: string;
    aiBotPrompt: string;
    aiBotWorkingHours: ChatBotWorkingHoursConfig;
    aiBotActiveBrainId: string;
    aiBotProfiles: Record<string, ChatBotProfileConfig>;
  };
  onChangeDraft: (updater: (prev: ChatBotSettingsPanelProps['draft']) => ChatBotSettingsPanelProps['draft']) => void;
  hasUnsavedChanges: boolean;
  saving: boolean;
  lastSavedAt?: string;
  onSaveAll: () => Promise<void>;
  onNavigateToIntegration?: () => void;
  testDataCounts: {
    conversations: number;
    unanswered: number;
    memories: number;
  };
  purgingTestData: boolean;
  onPurgeAllTestData: () => Promise<void>;
}

function formatSavedTime(iso?: string): string {
  if (!iso) return 'এখনো সংরক্ষিত হয়নি';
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

export const ChatBotSettingsPanel: React.FC<ChatBotSettingsPanelProps> = ({
  brains,
  siteSettings,
  draft,
  onChangeDraft,
  hasUnsavedChanges,
  saving,
  lastSavedAt,
  onSaveAll,
  onNavigateToIntegration,
  testDataCounts,
  purgingTestData,
  onPurgeAllTestData,
}) => {
  const storeChannels = useMemo(() => resolveStoreProfileChannels(siteSettings), [siteSettings]);
  const [confirmPurgeOpen, setConfirmPurgeOpen] = useState(false);
  const [selectedProfileBrainId, setSelectedProfileBrainId] = useState<string>(
    draft.aiBotActiveBrainId || brains[0]?.id || 'brain-gemini-default'
  );
  const totalBotTestItems =
    testDataCounts.conversations + testDataCounts.unanswered + testDataCounts.memories;

  const selectedBrain = brains.find((b) => b.id === selectedProfileBrainId) || brains[0];
  const selectedProfile: ChatBotProfileConfig = selectedBrain
    ? draft.aiBotProfiles[selectedBrain.id] || {
        brainId: selectedBrain.id,
        personaPrompt: selectedBrain.isBuiltIn ? draft.aiBotPrompt : '',
        allowOrdering: draft.aiBotAllowOrdering,
        greeting: draft.aiBotWelcomeMessage,
      }
    : {
        brainId: '',
        personaPrompt: '',
        allowOrdering: true,
        greeting: '',
      };

  const updateSelectedBotProfile = (patch: Partial<ChatBotProfileConfig>) => {
    if (!selectedBrain) return;
    onChangeDraft((prev) => ({
      ...prev,
      aiBotProfiles: {
        ...prev.aiBotProfiles,
        [selectedBrain.id]: {
          ...selectedProfile,
          ...patch,
          brainId: selectedBrain.id,
          updatedAt: new Date().toISOString(),
        },
      },
    }));
  };

  return (
    <div className="space-y-5">
      {/* Unified single-status Save Bar */}
      <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          {saving ? (
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F766E] bg-[#0F766E]/10 px-2.5 py-1 rounded-lg">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>সংরক্ষণ হচ্ছে...</span>
            </span>
          ) : hasUnsavedChanges ? (
            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800 bg-[#FFF9EC] border border-[#F2A007]/40 px-2.5 py-1 rounded-lg">
              <AlertTriangle className="w-3.5 h-3.5 text-[#F2A007]" />
              <span>পরিবর্তন এখনো সেভ হয়নি — সেভ করতে ডানের বাটনে চাপুন</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F766E] bg-[#0F766E]/10 px-2.5 py-1 rounded-lg">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>সংরক্ষিত · {formatSavedTime(lastSavedAt)}</span>
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={!hasUnsavedChanges || saving}
          onClick={onSaveAll}
          className="h-9 px-4 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          <span>সেটিংস সংরক্ষণ করুন</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Card 1: বট */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-[#0F766E]" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">বট</h2>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {draft.aiBotEnabled ? 'চালু' : 'বন্ধ'}
              </span>
              <input
                type="checkbox"
                checked={draft.aiBotEnabled}
                onChange={(e) =>
                  onChangeDraft((prev) => ({ ...prev, aiBotEnabled: e.target.checked }))
                }
                className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
              />
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              বটের নাম
            </label>
            <input
              type="text"
              value={draft.aiBotName}
              onChange={(e) =>
                onChangeDraft((prev) => ({ ...prev, aiBotName: e.target.value }))
              }
              className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              অভ্যর্থনা মেসেজ
            </label>
            <textarea
              rows={3}
              value={draft.aiBotWelcomeMessage}
              onChange={(e) =>
                onChangeDraft((prev) => ({ ...prev, aiBotWelcomeMessage: e.target.value }))
              }
              className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
            />
          </div>
        </div>

        {/* Card 2: অর্ডার */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#0F766E]" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">অর্ডার</h2>
          </div>

          <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-[#FFF9EC]/70 dark:bg-slate-800/50 border border-[#F2A007]/30 cursor-pointer">
            <div className="space-y-1">
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                স্মার্ট অর্ডার (বটের অর্ডার Pending হিসেবে জমা হবে)
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                কাস্টমার সারাংশ কনফার্ম করার পর অর্ডারটি পেন্ডিং (Pending) স্ট্যাটাসে সংরক্ষিত হয়।
              </div>
            </div>
            <input
              type="checkbox"
              checked={draft.aiBotAllowOrdering}
              onChange={(e) =>
                onChangeDraft((prev) => ({ ...prev, aiBotAllowOrdering: e.target.checked }))
              }
              className="mt-0.5 w-4 h-4 accent-[#0F766E] rounded cursor-pointer shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 cursor-pointer">
            <div className="space-y-1">
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                সঠিক স্টক সংখ্যা বলবে
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                বন্ধ থাকলে বট শুধু আছে / কম আছে / শেষ বলবে। চালু করলে ইনভেন্টরির সঠিক সংখ্যা জানাবে।
              </div>
            </div>
            <input
              type="checkbox"
              checked={draft.aiBotShowExactStock}
              onChange={(e) =>
                onChangeDraft((prev) => ({ ...prev, aiBotShowExactStock: e.target.checked }))
              }
              className="mt-0.5 w-4 h-4 accent-[#0F766E] rounded cursor-pointer shrink-0"
            />
          </label>

          {/* Store Profile Single Source of Truth (Read-Only here) */}
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
              <Phone className="w-3.5 h-3.5 text-[#0F766E]" />
              <span>সাপোর্ট চ্যানেল (স্টোর প্রোফাইল থেকে সরাসরি পড়া হয়)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
              <span>হোয়াটসঅ্যাপ: <strong>{storeChannels.whatsappNumber}</strong></span>
              <span>ফোন: <strong>{storeChannels.phone}</strong></span>
              <span>টেলিগ্রাম: <strong>@{storeChannels.telegramBotUsername}</strong></span>
              <span>মেসেঞ্জার: <strong>{storeChannels.messengerLink}</strong></span>
            </div>
          </div>
        </div>
      </div>

      {/* Card 3: নির্দেশনা (Owner's exact system instructions — never rewritten!) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#0F766E]" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">নির্দেশনা</h2>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0F766E]/10 text-[#0F766E] font-semibold">
              <ShieldCheck className="w-3 h-3" />
              <span>সিস্টেম গার্ডরেইল সর্বদা সক্রিয়</span>
            </span>
            <span>শেষ সংরক্ষণ: {formatSavedTime(lastSavedAt)}</span>
          </div>
        </div>

        <textarea
          rows={8}
          value={draft.aiBotPrompt}
          onChange={(e) =>
            onChangeDraft((prev) => ({ ...prev, aiBotPrompt: e.target.value }))
          }
          placeholder="বট কীভাবে কথা বলবে তা এখানে লিখুন..."
          className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
        />
      </div>

      {/* Card 4: কাজের সময় */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#0F766E]" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">কাজের সময়</h2>
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {draft.aiBotWorkingHours.enabled ? 'সময়সীমা চালু' : '২৪/৭ চালু'}
            </span>
            <input
              type="checkbox"
              checked={draft.aiBotWorkingHours.enabled}
              onChange={(e) =>
                onChangeDraft((prev) => ({
                  ...prev,
                  aiBotWorkingHours: { ...prev.aiBotWorkingHours, enabled: e.target.checked },
                }))
              }
              className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              শুরুর সময় (ঢাকা)
            </label>
            <input
              type="time"
              value={draft.aiBotWorkingHours.startTime}
              onChange={(e) =>
                onChangeDraft((prev) => ({
                  ...prev,
                  aiBotWorkingHours: { ...prev.aiBotWorkingHours, startTime: e.target.value },
                }))
              }
              className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              শেষ সময় (ঢাকা)
            </label>
            <input
              type="time"
              value={draft.aiBotWorkingHours.endTime}
              onChange={(e) =>
                onChangeDraft((prev) => ({
                  ...prev,
                  aiBotWorkingHours: { ...prev.aiBotWorkingHours, endTime: e.target.value },
                }))
              }
              className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            অফ-আওয়ার্স মেসেজ (হোয়াটসঅ্যাপ হ্যান্ডঅফ: {storeChannels.whatsappNumber})
          </label>
          <textarea
            rows={2}
            value={draft.aiBotWorkingHours.offHoursMessage}
            onChange={(e) =>
              onChangeDraft((prev) => ({
                ...prev,
                aiBotWorkingHours: { ...prev.aiBotWorkingHours, offHoursMessage: e.target.value },
              }))
            }
            className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
          />
        </div>
      </div>

      {/* Card 5: §9 Multi-Bot Profiles (Connected from Integration — ZERO API keys stored here!) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Plug className="w-4 h-4 text-[#0F766E]" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              বট প্রোফাইল ও সক্রিয় মডেল
            </h2>
          </div>

          {onNavigateToIntegration && (
            <button
              type="button"
              onClick={onNavigateToIntegration}
              className="h-8 px-3 rounded-lg border border-[#0F766E]/30 bg-[#0F766E]/5 hover:bg-[#0F766E]/10 text-[#0F766E] text-xs font-semibold cursor-pointer"
            >
              ইন্টিগ্রেশন থেকে নতুন ব্রেইন যোগ করুন
            </button>
          )}
        </div>

        {/* Fixed memory architecture notice (§9) */}
        <div className="p-3.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/35 text-xs text-slate-800 space-y-1">
          <div>• <strong>দোকানের তথ্য:</strong> সব বটের জন্য একটাই লাইভ উৎস (পণ্য, দাম, স্টক, ডেলিভারি, নীতিমালা)।</div>
          <div>• <strong>কাস্টমার মেমরি:</strong> পুরো স্টোরের জন্য ফোন নম্বর ভিত্তিক (যে বটই কথা বলুক, কাস্টমারকে চিনবে)।</div>
          <div>• <strong>কথা বলার ধরন ও অর্ডার অনুমতি:</strong> প্রতিটি বটের নিজস্ব প্রোফাইল থেকে নিয়ন্ত্রিত।</div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {brains.map((b) => {
            const isActiveStorefront = draft.aiBotActiveBrainId === b.id;
            const isSelected = selectedBrain?.id === b.id;
            return (
              <div
                key={b.id}
                onClick={() => setSelectedProfileBrainId(b.id)}
                className={`p-3.5 rounded-xl border cursor-pointer transition-colors space-y-2 ${
                  isSelected
                    ? 'border-[#0F766E] bg-[#0F766E]/5'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {b.name}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                      b.isConnected
                        ? 'bg-[#0F766E]/15 text-[#0F766E]'
                        : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {b.isConnected ? 'সংযুক্ত' : 'কনফিগার করা নেই'}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-500 truncate">{b.model}</div>
                <button
                  type="button"
                  disabled={!b.isConnected || isActiveStorefront}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChangeDraft((prev) => ({ ...prev, aiBotActiveBrainId: b.id }));
                  }}
                  className={`w-full h-8 rounded-lg text-xs font-semibold cursor-pointer disabled:cursor-default ${
                    isActiveStorefront
                      ? 'bg-[#0F766E] text-white'
                      : b.isConnected
                        ? 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  {isActiveStorefront ? 'স্টোরফ্রন্টে সক্রিয়' : 'স্টোরফ্রন্ট বট হিসেবে বেছে নিন'}
                </button>
              </div>
            );
          })}
        </div>

        {selectedBrain && (
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                প্রোফাইল: {selectedBrain.name}{' '}
                {!selectedBrain.isConnected && (
                  <span className="text-rose-600 font-semibold">(কনফিগার করা নেই)</span>
                )}
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={selectedProfile.allowOrdering}
                  onChange={(e) => updateSelectedBotProfile({ allowOrdering: e.target.checked })}
                  className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                />
                <span>{selectedProfile.allowOrdering ? 'অর্ডার নেবে' : 'শুধু চ্যাট (অর্ডার নয়)'}</span>
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                এই বটের নিজস্ব কথা বলার ধরন / পার্সোনা নির্দেশনা
              </label>
              <textarea
                rows={4}
                value={selectedProfile.personaPrompt || ''}
                onChange={(e) => updateSelectedBotProfile({ personaPrompt: e.target.value })}
                placeholder="এই বট কীভাবে কথা বলবে তা লিখুন (খালি রাখলে মূল নির্দেশনা ব্যবহৃত হবে)..."
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>
        )}
      </div>

      {/* Dedicated Bottom Danger Zone — Purges ONLY ChatBot test records; NEVER deletes orders */}
      <div className="rounded-2xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-sm font-bold text-rose-900 dark:text-rose-200">
            Danger Zone — চ্যাটবট টেস্ট ডেটা মুছুন
          </h2>
          <p className="text-xs text-rose-700 dark:text-rose-300">
            শুধু চ্যাটবটের টেস্ট কথোপকথন ({testDataCounts.conversations}টি), মেমরি ({testDataCounts.memories}টি) ও উত্তর না পাওয়া প্রশ্ন ({testDataCounts.unanswered}টি) মুছবে — কোনো অর্ডার কখনোই মুছবে না।
          </p>
        </div>

        <button
          type="button"
          disabled={totalBotTestItems === 0 || purgingTestData}
          onClick={() => setConfirmPurgeOpen(true)}
          className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-45"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>সব টেস্ট ডেটা মুছুন ({totalBotTestItems})</span>
        </button>
      </div>

      {confirmPurgeOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                চ্যাটবট টেস্ট ডেটা মুছবেন?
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
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-1 text-rose-900">
                <div>• চ্যাটবট কথোপকথন: <strong>{testDataCounts.conversations}টি</strong></div>
                <div>• টেস্ট কাস্টমার মেমরি: <strong>{testDataCounts.memories}টি</strong></div>
                <div>• উত্তর না পাওয়া প্রশ্ন তালিকা: <strong>{testDataCounts.unanswered}টি</strong></div>
              </div>
              <p className="font-semibold text-[#0F766E]">
                গ্যারান্টি: স্টোরের কোনো অর্ডার, কাস্টমার বা হিসাব মোছা হবে না।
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
                  <span>হ্যাঁ, {totalBotTestItems}টি চ্যাটবট ডেটা মুছুন</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
