import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Moon,
  Route,
  BellRing,
  Sun,
  Image as ImageIcon,
  Pin,
  Save,
  Send,
} from 'lucide-react';
import type {
  Order,
  TelegramAlertGroupKey,
  TelegramBotSettings,
  TelegramEventType,
} from '../../../types/index.ts';
import { DEFAULT_TELEGRAM_TEMPLATES } from '../../../lib/telegramBotService.ts';
import {
  getGroupActiveCounts,
  getTriggerDestinationWarningBn,
  TELEGRAM_TRIGGER_GROUPS,
  type TelegramIntegrationDestinations,
  type TelegramTriggerDef,
} from '../../../lib/telegramAutomationHelpers.ts';
import { TelegramVisualTemplateEditor } from './TelegramVisualTemplateEditor.tsx';

interface TelegramTriggersTemplatesPanelProps {
  settings: TelegramBotSettings;
  destinations: TelegramIntegrationDestinations;
  orders: Order[];
  saving: boolean;
  onChangeSettings: (next: TelegramBotSettings) => void;
  onSaveSettings: (next?: TelegramBotSettings) => Promise<void>;
  onSendMorningBriefing: () => Promise<void>;
  sendingBriefing: boolean;
}

const ROUTING_GROUP_LABELS: Array<{ key: TelegramAlertGroupKey; labelBn: string }> = [
  { key: 'new_order', labelBn: 'নতুন অর্ডার' },
  { key: 'finance_summary', labelBn: 'টাকা ও হিসাব' },
  { key: 'stock_ops', labelBn: 'স্টক ও ডেলিভারি' },
  { key: 'staff_activity', labelBn: 'স্টাফ অ্যাক্টিভিটি' },
  { key: 'smart_alerts', labelBn: 'স্মার্ট অ্যালার্ট' },
];

export const TelegramTriggersTemplatesPanel: React.FC<TelegramTriggersTemplatesPanelProps> = ({
  settings,
  destinations,
  orders,
  saving,
  onChangeSettings,
  onSaveSettings,
  onSendMorningBriefing,
  sendingBriefing,
}) => {
  const [expandedTriggerId, setExpandedTriggerId] = useState<string | null>('notifyAdminOnNewOrder');
  const [activeGroupTab, setActiveGroupTab] = useState<string>('all');

  const groupCounts = useMemo(() => getGroupActiveCounts(settings), [settings]);

  const allTeamChats = useMemo(() => {
    const list: Array<{ chatId: string; labelBn: string }> = [];
    if (destinations.superAdminChatId) {
      list.push({ chatId: destinations.superAdminChatId, labelBn: 'মালিক' });
    }
    destinations.adminChatIds.forEach((id, idx) => {
      if (!list.some((x) => x.chatId === id)) {
        list.push({ chatId: id, labelBn: `অ্যাডমিন #${idx + 1}` });
      }
    });
    destinations.moderatorChatIds.forEach((id, idx) => {
      if (!list.some((x) => x.chatId === id)) {
        list.push({ chatId: id, labelBn: `স্টাফ / মডারেটর #${idx + 1}` });
      }
    });
    return list;
  }, [destinations]);

  const handleToggleTrigger = (trigger: TelegramTriggerDef) => {
    const current = trigger.readEnabled(settings);
    const next = trigger.writeEnabled(settings, !current);
    onChangeSettings(next);
  };

  const handleUpdateTemplateHtml = (templateId: TelegramEventType, nextHtml: string) => {
    const baseTpl = settings.templates?.[templateId] || DEFAULT_TELEGRAM_TEMPLATES[templateId];
    const next: TelegramBotSettings = {
      ...settings,
      templates: {
        ...DEFAULT_TELEGRAM_TEMPLATES,
        ...settings.templates,
        [templateId]: {
          ...baseTpl,
          message: nextHtml,
        },
      },
    };
    onChangeSettings(next);
  };

  const handleToggleChatRoute = (chatId: string, groupKey: TelegramAlertGroupKey) => {
    const routing = { ...(settings.chatRouting || {}) };
    const current = Array.isArray(routing[chatId]) ? routing[chatId] : [];
    const exists = current.includes(groupKey);
    routing[chatId] = exists ? current.filter((k) => k !== groupKey) : [...current, groupKey];
    onChangeSettings({ ...settings, chatRouting: routing });
  };

  const visibleGroups =
    activeGroupTab === 'all'
      ? TELEGRAM_TRIGGER_GROUPS
      : TELEGRAM_TRIGGER_GROUPS.filter((g) => g.id === activeGroupTab);

  return (
    <div className="space-y-5">
      {/* Honest Per-Group Count Filter Strip (NO misleading single 7/7 headline!) */}
      <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900">ট্রিগার ও টেমপ্লেট গ্রুপ</h3>
          <button
            type="button"
            disabled={saving}
            onClick={() => onSaveSettings(settings)}
            className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'পরিবর্তন সংরক্ষণ করুন'}</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveGroupTab('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
              activeGroupTab === 'all'
                ? 'bg-[#0F766E] border-[#0F766E] text-white'
                : 'bg-[#FFF9EC] border-[#EAE0C8] text-slate-800 hover:border-[#0F766E]'
            }`}
          >
            সব গ্রুপ
          </button>
          {groupCounts.map((gc) => (
            <button
              key={gc.groupId}
              type="button"
              onClick={() => setActiveGroupTab(gc.groupId)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                activeGroupTab === gc.groupId
                  ? 'bg-[#0F766E] border-[#0F766E] text-white'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {gc.labelBn}
            </button>
          ))}
        </div>
      </div>

      {/* 5 Trigger Groups with Inline Per-Trigger Visual Template Editor */}
      {visibleGroups.map((group) => {
        const countMeta = groupCounts.find((c) => c.groupId === group.id);
        return (
          <div
            key={group.id}
            className="rounded-2xl bg-white border border-[#EAE0C8] overflow-hidden"
          >
            <div className="px-4 sm:px-5 py-3.5 bg-[#FFF9EC]/70 border-b border-[#EAE0C8] flex items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold text-slate-900">{group.titleBn}</h4>
              <span className="text-xs font-bold text-[#0F766E] bg-white border border-[#EAE0C8] px-2.5 py-1 rounded-lg">
                {countMeta?.labelBn}
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {group.triggers.map((trigger) => {
                const enabled = trigger.readEnabled(settings);
                const warningBn = getTriggerDestinationWarningBn(trigger, destinations);
                const isExpanded = expandedTriggerId === trigger.id;
                const tpl =
                  settings.templates?.[trigger.templateId] ||
                  DEFAULT_TELEGRAM_TEMPLATES[trigger.templateId];
                const defaultTpl = DEFAULT_TELEGRAM_TEMPLATES[trigger.templateId];

                return (
                  <div key={trigger.id} className="p-4 sm:px-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            {trigger.labelBn}
                          </span>
                          {trigger.isUrgent && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700">
                              জরুরি (নীরব সময়েও যাবে)
                            </span>
                          )}
                        </div>

                        {warningBn && (
                          <div className="inline-flex items-start gap-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                            <span>{warningBn}</span>
                          </div>
                        )}

                        {/* Inline extra inputs for specific triggers */}
                        {trigger.id === 'notifyLargeOrderAlert' && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <label className="text-xs font-semibold text-slate-600">
                              বড় অর্ডারের সীমা (৳):
                            </label>
                            <input
                              type="number"
                              min={500}
                              step={100}
                              value={settings.largeOrderThreshold ?? 5000}
                              onChange={(e) =>
                                onChangeSettings({
                                  ...settings,
                                  largeOrderThreshold: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-28 h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-900"
                            />
                          </div>
                        )}

                        {trigger.id === 'notifyDailySalesSummary' && (
                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                              <span>সময়:</span>
                              <input
                                type="time"
                                value={settings.dailySummaryTime || '22:00'}
                                onChange={(e) =>
                                  onChangeSettings({
                                    ...settings,
                                    dailySummaryTime: e.target.value,
                                  })
                                }
                                className="h-8 px-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-900"
                              />
                            </label>
                            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={settings.pinDailySalesSummary !== false}
                                onChange={(e) =>
                                  onChangeSettings({
                                    ...settings,
                                    pinDailySalesSummary: e.target.checked,
                                  })
                                }
                                className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                              />
                              <Pin className="w-3.5 h-3.5 text-[#0F766E]" />
                              <span>টিম চ্যাটে পিন করে রাখুন</span>
                            </label>
                          </div>
                        )}

                        {trigger.id === 'notifyAdminOnNewOrder' && (
                          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 pt-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={settings.newOrderSendProductPhoto !== false}
                              onChange={(e) =>
                                onChangeSettings({
                                  ...settings,
                                  newOrderSendProductPhoto: e.target.checked,
                                })
                              }
                              className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                            />
                            <ImageIcon className="w-3.5 h-3.5 text-[#0F766E]" />
                            <span>পণ্যের আসল ছবি থাকলে ছবিসহ অ্যালার্ট পাঠান</span>
                          </label>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTriggerId(isExpanded ? null : trigger.id)
                          }
                          className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>টেমপ্লেট</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          aria-label={trigger.labelBn}
                          onClick={() => handleToggleTrigger(trigger)}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                            enabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                              enabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {isExpanded && tpl && defaultTpl && (
                      <div className="pt-3 border-t border-slate-100">
                        <TelegramVisualTemplateEditor
                          templateTitleBn={tpl.banglaTitle || trigger.labelBn}
                          valueHtml={tpl.message}
                          defaultHtml={defaultTpl.message}
                          orders={orders}
                          largeOrderThreshold={settings.largeOrderThreshold || 5000}
                          onChangeHtml={(nextHtml) =>
                            handleUpdateTemplateHtml(trigger.templateId, nextHtml)
                          }
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* Round-2 & Round-3 Smart Controls: Morning Briefing, Quiet Hours, Per-Chat Routing, Failure Alert */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Morning Briefing Card */}
        <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sun className="w-4 h-4 text-[#F2A007]" />
              <h4 className="text-sm font-extrabold text-slate-900">সকালের ব্রিফিং</h4>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(settings.morningBriefingEnabled)}
              onClick={() =>
                onChangeSettings({
                  ...settings,
                  morningBriefingEnabled: !settings.morningBriefingEnabled,
                })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                settings.morningBriefingEnabled ? 'bg-[#0F766E]' : 'bg-slate-300'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                  settings.morningBriefingEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-bold text-slate-700">সকালের সময়:</label>
            <input
              type="time"
              value={settings.morningBriefingTime || '09:00'}
              onChange={(e) =>
                onChangeSettings({ ...settings, morningBriefingTime: e.target.value })
              }
              className="h-9 px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-900"
            />
            <button
              type="button"
              disabled={sendingBriefing || !destinations.connected || !destinations.superAdminChatId}
              onClick={onSendMorningBriefing}
              className="h-9 px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendingBriefing ? 'পাঠানো হচ্ছে...' : 'এখনই ব্রিফিং পাঠান'}</span>
            </button>
          </div>
          {(!destinations.connected || !destinations.superAdminChatId) && (
            <p className="text-[11px] text-amber-800">
              কারণ: Integration ট্যাবে Telegram সংযুক্ত ও মালিকের Chat ID থাকলে এটি সক্রিয় হয়।
            </p>
          )}
        </div>

        {/* Quiet Hours & Consecutive Failure Warning Card */}
        <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Moon className="w-4 h-4 text-[#0F766E]" />
              <h4 className="text-sm font-extrabold text-slate-900">রাতের নীরব সময়</h4>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(settings.quietHours?.enabled)}
              onClick={() =>
                onChangeSettings({
                  ...settings,
                  quietHours: {
                    startHour: settings.quietHours?.startHour || '23:00',
                    endHour: settings.quietHours?.endHour || '08:00',
                    enabled: !settings.quietHours?.enabled,
                  },
                })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                settings.quietHours?.enabled ? 'bg-[#0F766E]' : 'bg-slate-300'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                  settings.quietHours?.enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
              <span>শুরু:</span>
              <input
                type="time"
                value={settings.quietHours?.startHour || '23:00'}
                onChange={(e) =>
                  onChangeSettings({
                    ...settings,
                    quietHours: {
                      enabled: Boolean(settings.quietHours?.enabled),
                      startHour: e.target.value,
                      endHour: settings.quietHours?.endHour || '08:00',
                    },
                  })
                }
                className="h-8 px-2 rounded-lg border border-slate-200 text-xs font-bold"
              />
            </label>
            <label className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
              <span>শেষ:</span>
              <input
                type="time"
                value={settings.quietHours?.endHour || '08:00'}
                onChange={(e) =>
                  onChangeSettings({
                    ...settings,
                    quietHours: {
                      enabled: Boolean(settings.quietHours?.enabled),
                      startHour: settings.quietHours?.startHour || '23:00',
                      endHour: e.target.value,
                    },
                  })
                }
                className="h-8 px-2 rounded-lg border border-slate-200 text-xs font-bold"
              />
            </label>
          </div>

          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
              <BellRing className="w-3.5 h-3.5 text-rose-600" />
              পরপর ব্যর্থ হলে Alert Center সতর্কতা:
            </span>
            <select
              value={settings.failureWarningThreshold ?? 3}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  failureWarningThreshold: Number(e.target.value) || 3,
                })
              }
              className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-900"
            >
              <option value={2}>২ বার ব্যর্থ</option>
              <option value={3}>৩ বার ব্যর্থ</option>
              <option value={5}>৫ বার ব্যর্থ</option>
            </select>
          </div>
        </div>
      </div>

      {/* Per-Chat Routing Card */}
      <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Route className="w-4 h-4 text-[#0F766E]" />
          <h4 className="text-sm font-extrabold text-slate-900">চ্যাটভিত্তিক অ্যালার্ট রাউটিং</h4>
        </div>

        {allTeamChats.length === 0 ? (
          <p className="text-xs text-slate-500">
            Integration ট্যাবে টিম Chat ID যোগ করলে প্রতিটি চ্যাট কোন গ্রুপের অ্যালার্ট পাবে তা এখান থেকে ঠিক করা যাবে।
          </p>
        ) : (
          <div className="space-y-2.5">
            {allTeamChats.map((chat) => {
              const selected = settings.chatRouting?.[chat.chatId] || [];
              return (
                <div
                  key={chat.chatId}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="text-xs font-bold text-slate-800">
                    {chat.labelBn}{' '}
                    <span className="font-mono text-slate-500">
                      (••••{chat.chatId.slice(-4)})
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ROUTING_GROUP_LABELS.map((rg) => {
                      const isOn = selected.length === 0 || selected.includes(rg.key);
                      return (
                        <button
                          key={rg.key}
                          type="button"
                          onClick={() => handleToggleChatRoute(chat.chatId, rg.key)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                            isOn
                              ? 'bg-[#0F766E] border-[#0F766E] text-white'
                              : 'bg-white border-slate-200 text-slate-600'
                          }`}
                        >
                          {rg.labelBn}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
