import React, { useMemo, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronUp,
  Clock,
  Link2,
  Moon,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Wallet,
} from 'lucide-react';
import type {
  Order,
  SMSEventType,
  SMSMonthlyTally,
  SMSSettings,
  SMSTriggerId,
} from '../../../types/index.ts';
import {
  buildTemplateTriggerCoverage,
  computeActiveTriggerStats,
  getEffectiveTriggerTemplateId,
  OWNER_AUTHORIZED_ALERT_MOBILE,
  SMS_TEMPLATE_LABELS_BN,
  SMS_TRIGGER_DEFINITIONS,
} from '../../../lib/smsAutomationHelpers.ts';
import { DEFAULT_SMS_TEMPLATES } from '../../../lib/smsService.ts';
import { toBanglaDigits } from '../../../utils/orderStatusMachine.ts';
import { SmsChipTemplateEditor } from './SmsChipTemplateEditor.tsx';

interface SmsTriggersAndMappingPanelProps {
  settings: SMSSettings;
  orders: Order[];
  monthlyTally: SMSMonthlyTally;
  quietQueueCount: number;
  storeName: string;
  supportPhone: string;
  saving: boolean;
  flushingQuiet?: boolean;
  onChangeSettings: (next: SMSSettings) => void;
  onSaveSettings: (override?: SMSSettings) => Promise<void>;
  onFlushQuietQueue?: () => Promise<void>;
}

const TEMPLATE_KEYS: SMSEventType[] = [
  'order_placed',
  'order_confirmed',
  'courier_shipped',
  'out_for_delivery',
  'delivered',
  'payment_received',
  'order_cancelled',
];

export const SmsTriggersAndMappingPanel: React.FC<SmsTriggersAndMappingPanelProps> = ({
  settings,
  orders,
  monthlyTally,
  quietQueueCount,
  storeName,
  supportPhone,
  saving,
  flushingQuiet = false,
  onChangeSettings,
  onSaveSettings,
  onFlushQuietQueue,
}) => {
  const [expandedTemplateId, setExpandedTemplateId] = useState<SMSEventType | null>('order_placed');
  const [selectedPreviewOrderId, setSelectedPreviewOrderId] = useState<string>(orders[0]?.id || '');

  const stats = useMemo(() => computeActiveTriggerStats(settings), [settings]);
  const templateCoverage = useMemo(() => buildTemplateTriggerCoverage(settings), [settings]);

  const previewOrder = useMemo(
    () => orders.find((o) => o.id === selectedPreviewOrderId) || orders[0] || null,
    [orders, selectedPreviewOrderId]
  );

  const handleToggleTrigger = (triggerId: SMSTriggerId) => {
    const def = SMS_TRIGGER_DEFINITIONS.find((t) => t.id === triggerId);
    if (!def) return;
    const nextVal = !def.readEnabled(settings);
    let updated = def.writeEnabled(settings, nextVal);
    // If enabling an optional trigger whose mapping is still 'none', auto-map its matching template cleanly
    if (nextVal && getEffectiveTriggerTemplateId(def, updated) === 'none') {
      const autoMap: Partial<Record<SMSTriggerId, SMSEventType>> = {
        customer_out_for_delivery: 'out_for_delivery',
        customer_order_cancelled: 'order_cancelled',
        customer_review_request: 'delivered',
      };
      if (autoMap[triggerId]) {
        updated = {
          ...updated,
          triggerTemplateMap: {
            ...(updated.triggerTemplateMap || {}),
            [triggerId]: autoMap[triggerId]!,
          },
        };
      }
    }
    onChangeSettings(updated);
  };

  const handleMappingChange = (triggerId: SMSTriggerId, nextTpl: SMSEventType | 'none') => {
    onChangeSettings({
      ...settings,
      triggerTemplateMap: {
        ...(settings.triggerTemplateMap || {}),
        [triggerId]: nextTpl,
      },
    });
  };

  const handleTemplateTextChange = (tplId: SMSEventType, nextText: string) => {
    const baseTpl = settings.templates?.[tplId] || DEFAULT_SMS_TEMPLATES[tplId];
    onChangeSettings({
      ...settings,
      templates: {
        ...DEFAULT_SMS_TEMPLATES,
        ...(settings.templates || {}),
        [tplId]: {
          ...baseTpl,
          id: tplId,
          messageText: nextText,
        },
      },
    });
  };

  return (
    <div className="space-y-5">
      {/* 1. Triggers Card + Order Settings Unification Notice */}
      <div className="rounded-2xl border border-[#EAE0C8] bg-white shadow-xs overflow-hidden">
        <div className="px-4 sm:px-5 py-4 bg-[#FFF9EC] border-b border-[#EAE0C8] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Bell className="w-5 h-5 text-[#0F766E] shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              SMS ট্রিগার ও টেমপ্লেট ম্যাপিং
            </h3>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-lg bg-white border border-[#EAE0C8] text-[#0F766E]">
            সক্রিয়: {toBanglaDigits(stats.allActive)} / {toBanglaDigits(stats.allTotal)} টি (মূল {toBanglaDigits(stats.coreActive)}/{toBanglaDigits(stats.coreTotal)})
          </span>
        </div>

        {/* Unified Order Settings 1-line plain notice (§2) */}
        <div className="mx-4 sm:mx-5 mt-4 px-3.5 py-2.5 rounded-xl bg-teal-50/70 border border-teal-200/80 text-xs text-teal-950 flex items-center gap-2">
          <Link2 className="w-4 h-4 text-[#0F766E] shrink-0" />
          <span>
            অর্ডার সেটিংসের <strong>কনফার্মেশন SMS</strong> সুইচ এবং নিচের <strong>অর্ডার পাওয়ার সময় কাস্টমার কনফার্মেশন SMS</strong> একটাই সুইচ হিসেবে সিঙ্ক থাকে।
          </span>
        </div>

        {/* Trigger Rows */}
        <div className="p-4 sm:p-5 space-y-2.5">
          {SMS_TRIGGER_DEFINITIONS.map((tr) => {
            const enabled = tr.readEnabled(settings);
            const mappedTpl = getEffectiveTriggerTemplateId(tr, settings);
            return (
              <div
                key={tr.id}
                className="rounded-xl border border-slate-200/90 bg-slate-50/40 px-3.5 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={tr.labelBn}
                    onClick={() => handleToggleTrigger(tr.id)}
                    className={`mt-0.5 relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      enabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                        enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs sm:text-sm font-bold text-slate-900">
                        {tr.labelBn}
                      </span>
                      {tr.isAdminAlert && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900">
                          অ্যাডমিন
                        </span>
                      )}
                      {!tr.isCoreMigrated && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-200 text-slate-700">
                          ঐচ্ছিক
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Explicit Trigger -> Template Selector */}
                <div className="flex items-center gap-2 shrink-0 pl-14 md:pl-0">
                  <label className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                    টেমপ্লেট:
                  </label>
                  <select
                    value={mappedTpl}
                    onChange={(e) =>
                      handleMappingChange(tr.id, e.target.value as SMSEventType | 'none')
                    }
                    className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#0F766E] max-w-[230px]"
                  >
                    <option value="none">কোনো trigger নেই</option>
                    {TEMPLATE_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {SMS_TEMPLATE_LABELS_BN[k]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. All 7 Templates + Coverage Status + No-Brace Chip Editor (§2 & §3) */}
      <div className="rounded-2xl border border-[#EAE0C8] bg-white shadow-xs overflow-hidden">
        <div className="px-4 sm:px-5 py-4 bg-[#FFF9EC] border-b border-[#EAE0C8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-[#0F766E] shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              SMS টেমপ্লেট সমূহ ({toBanglaDigits(TEMPLATE_KEYS.length)} টি)
            </h3>
          </div>

          {orders.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 whitespace-nowrap">
                প্রিভিউ অর্ডার:
              </span>
              <select
                value={selectedPreviewOrderId}
                onChange={(e) => setSelectedPreviewOrderId(e.target.value)}
                className="min-h-[36px] rounded-lg border border-[#EAE0C8] bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 max-w-[200px]"
              >
                {orders.slice(0, 15).map((o) => (
                  <option key={o.id} value={o.id}>
                    #{o.id} · {o.customerName || o.deliveryName || 'Customer'}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="divide-y divide-slate-200/80">
          {templateCoverage.map((row) => {
            const isOpen = expandedTemplateId === row.templateId;
            const tplObj =
              settings.templates?.[row.templateId] || DEFAULT_SMS_TEMPLATES[row.templateId];
            return (
              <div key={row.templateId} className="p-4 sm:p-5">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedTemplateId(isOpen ? null : row.templateId)
                  }
                  className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {row.labelBn}
                      </span>
                      {row.isOrphan ? (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-200">
                          কোনো trigger নেই
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                          সংযুক্ত
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 truncate">
                      {row.statusTextBn}
                    </div>
                  </div>
                  <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                    {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </span>
                </button>

                {isOpen && (
                  <div className="mt-4 pt-4 border-t border-slate-100">
                    <SmsChipTemplateEditor
                      value={tplObj.messageText}
                      onChange={(nextText) =>
                        handleTemplateTextChange(row.templateId, nextText)
                      }
                      perSmsRateBdt={settings.perSmsRateBdt}
                      previewOrder={previewOrder}
                      storeName={storeName}
                      supportPhone={supportPhone}
                      defaultTemplateValue={DEFAULT_SMS_TEMPLATES[row.templateId].messageText}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Alert Number + Cost Guard (m) + Low Balance (n) + Quiet Hours (r) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Owner Alert Mobile & Rate/Cap Card */}
        <div className="rounded-2xl border border-[#EAE0C8] bg-white shadow-xs p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <Wallet className="w-5 h-5 text-[#0F766E] shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              অ্যাডমিন নম্বর ও খরচ নিয়ন্ত্রণ
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                মালিক / অ্যাডমিন অ্যালার্ট নম্বর
              </label>
              <input
                type="tel"
                value={settings.adminAlertMobile || OWNER_AUTHORIZED_ALERT_MOBILE}
                onChange={(e) =>
                  onChangeSettings({ ...settings, adminAlertMobile: e.target.value })
                }
                placeholder="01887713212"
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                প্রতি SMS রেট (৳ — ঐচ্ছিক)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={settings.perSmsRateBdt ?? ''}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  onChangeSettings({
                    ...settings,
                    perSmsRateBdt: val === '' ? undefined : Number(val),
                  });
                }}
                placeholder="যেমন: 0.35"
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                মাসিক খরচের সীমা (৳ — Cost Guard)
              </label>
              <input
                type="number"
                min="0"
                value={settings.monthlyCapBdt ?? ''}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  onChangeSettings({
                    ...settings,
                    monthlyCapBdt: val === '' ? undefined : Number(val),
                  });
                }}
                placeholder="যেমন: 500 (ফাঁকা = সীমাহীন)"
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                মাসিক সর্বোচ্চ পার্ট সীমা
              </label>
              <input
                type="number"
                min="0"
                value={settings.monthlyCapParts ?? ''}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  onChangeSettings({
                    ...settings,
                    monthlyCapParts: val === '' ? undefined : Number(val),
                  });
                }}
                placeholder="যেমন: 1000"
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              লো-ব্যালেন্স সতর্কতা সীমা (৳)
            </label>
            <input
              type="number"
              min="0"
              value={settings.lowBalanceThresholdBdt ?? 20}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  lowBalanceThresholdBdt: Math.max(0, Number(e.target.value || 0)),
                })
              }
              className="w-full sm:w-56 min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] px-3.5 py-2.5 text-xs text-slate-700 flex items-center justify-between gap-2">
            <span>
              চলতি মাস ({monthlyTally.monthKey}): <strong>{toBanglaDigits(monthlyTally.totalParts)} পার্ট</strong>
              {monthlyTally.estimatedCostBdt !== null
                ? ` · ৳${toBanglaDigits(monthlyTally.estimatedCostBdt.toFixed(2))}`
                : ''}
            </span>
            <span className="text-[11px] font-semibold text-[#0F766E]">
              সীমা পেরোলেও অ্যাডমিন অ্যালার্ট চালু থাকবে
            </span>
          </div>
        </div>

        {/* Customer Quiet Hours Card (r) */}
        <div className="rounded-2xl border border-[#EAE0C8] bg-white shadow-xs p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <Moon className="w-5 h-5 text-[#0F766E] shrink-0" />
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  কাস্টমার নীরব সময়
                </h3>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(settings.customerQuietHours?.enabled)}
                aria-label="কাস্টমার নীরব সময় চালু করুন"
                onClick={() =>
                  onChangeSettings({
                    ...settings,
                    customerQuietHours: {
                      enabled: !settings.customerQuietHours?.enabled,
                      startHour: settings.customerQuietHours?.startHour || '22:00',
                      endHour: settings.customerQuietHours?.endHour || '08:00',
                    },
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  settings.customerQuietHours?.enabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    settings.customerQuietHours?.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  শুরু (রাত)
                </label>
                <input
                  type="time"
                  value={settings.customerQuietHours?.startHour || '22:00'}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      customerQuietHours: {
                        enabled: Boolean(settings.customerQuietHours?.enabled),
                        startHour: e.target.value,
                        endHour: settings.customerQuietHours?.endHour || '08:00',
                      },
                    })
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  শেষ (সকাল)
                </label>
                <input
                  type="time"
                  value={settings.customerQuietHours?.endHour || '08:00'}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      customerQuietHours: {
                        enabled: Boolean(settings.customerQuietHours?.enabled),
                        startHour: settings.customerQuietHours?.startHour || '22:00',
                        endHour: e.target.value,
                      },
                    })
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs text-slate-600 space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0" />
                কাস্টমার SMS এই সময়ে জমা থাকবে — অ্যাডমিন অ্যালার্ট সাথে সাথেই যাবে।
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                ডুপ্লিকেট সুরক্ষা (Dedupe) ও ব্যর্থ হলে ১ বার অটো-রিট্রাই সবসময় সক্রিয়।
              </div>
            </div>

            {quietQueueCount > 0 && onFlushQuietQueue && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                  অপেক্ষমাণ SMS: {toBanglaDigits(quietQueueCount)} টি
                </span>
                <button
                  type="button"
                  disabled={flushingQuiet}
                  onClick={() => onFlushQuietQueue()}
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {flushingQuiet ? 'পাঠানো হচ্ছে...' : 'এখনই পাঠান'}
                </button>
              </div>
            )}
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() => onSaveSettings()}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'সংরক্ষণ হচ্ছে...' : 'সব পরিবর্তন সংরক্ষণ করুন'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
