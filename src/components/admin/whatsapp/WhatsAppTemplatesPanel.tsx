import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Save,
  X,
  Plus,
  Smartphone,
  AlertCircle,
  CheckCircle2,
  Info,
} from 'lucide-react';
import type {
  OrderStatusMappingKey,
  WhatsAppEventType,
  WhatsAppSettings,
  WhatsAppTemplate,
} from '../../../types';
import { DEFAULT_WHATSAPP_TEMPLATES } from '../../../lib/whatsappService';
import {
  ORDER_STATUS_MAPPING_ROWS,
  PALETTE_CHIPS,
  buildInitialStatusTemplateMap,
  isTemplateApprovedForMeta,
  parseTemplateToSegments,
  renderTemplateSamplePreview,
  serializeSegmentsToTemplate,
  extractTemplateTokens,
  type ResolvedWhatsAppConnectionState,
  type TemplateSegment,
} from '../../../lib/whatsappAutomationHelpers';

interface WhatsAppTemplatesPanelProps {
  settings: WhatsAppSettings;
  connectionState: ResolvedWhatsAppConnectionState;
  canEdit: boolean;
  saving: boolean;
  saveSuccess: boolean;
  onSettingsChange: (next: WhatsAppSettings) => void;
  onSaveSettings: (next?: WhatsAppSettings) => Promise<void>;
}

const TEMPLATE_DISPLAY_TITLES_BN: Partial<Record<WhatsAppEventType, string>> = {
  user_registered: 'নতুন ইউজার স্বাগতম',
  order_placed: 'নতুন অর্ডার কনফার্মেশন',
  order_confirmed: 'অর্ডার কনফার্ম হয়েছে',
  order_shipped: 'অর্ডার শিপ করা হয়েছে',
  out_for_delivery: 'ডেলিভারির পথে আছে',
  order_delivered: 'অর্ডার ডেলিভারি সম্পন্ন',
  order_cancelled: 'অর্ডার বাতিল হয়েছে',
  payment_received: 'পেমেন্ট গ্রহণ নিশ্চিতকরণ',
  payment_number_updated: 'স্টাফ পেমেন্ট নম্বর পরিবর্তন অ্যালার্ট',
  admin_pinned_order_alert: 'অ্যাডমিন নতুন অর্ডার অ্যালার্ট',
  admin_pinned_status_alert: 'অ্যাডমিন স্ট্যাটাস পরিবর্তন অ্যালার্ট',
  admin_pinned_fake_order_alert: 'অ্যাডমিন ফেক অর্ডার অ্যালার্ট',
  admin_pinned_registration_alert: 'অ্যাডমিন নতুন রেজিস্ট্রেশন অ্যালার্ট',
  cart_recovery: 'কার্ট রিকভারি রিমাইন্ডার',
  marketing_broadcast: 'অফার ও ক্যাম্পেইন মেসেজ',
};

export function getTemplateTitleBn(tpl: WhatsAppTemplate): string {
  return TEMPLATE_DISPLAY_TITLES_BN[tpl.id] || tpl.banglaTitle || tpl.title;
}

export const WhatsAppTemplatesPanel: React.FC<WhatsAppTemplatesPanelProps> = ({
  settings,
  connectionState,
  canEdit,
  saving,
  saveSuccess,
  onSettingsChange,
  onSaveSettings,
}) => {
  const allTemplates = useMemo<WhatsAppTemplate[]>(() => {
    const keys = Object.keys(DEFAULT_WHATSAPP_TEMPLATES) as WhatsAppEventType[];
    return keys.map((k) => {
      const stored = settings.templates?.[k];
      const base = DEFAULT_WHATSAPP_TEMPLATES[k];
      return {
        ...base,
        ...(stored || {}),
        id: k,
        message: stored?.message ?? base.message,
      };
    });
  }, [settings.templates]);

  const [selectedId, setSelectedId] = useState<WhatsAppEventType>('order_placed');
  const activeTemplate = useMemo(
    () => allTemplates.find((t) => t.id === selectedId) || allTemplates[0],
    [allTemplates, selectedId]
  );

  // Chip-based editor segments (ZERO raw {{ }} in UI)
  const [segments, setSegments] = useState<TemplateSegment[]>(() =>
    parseTemplateToSegments(activeTemplate?.message || '')
  );
  const [focusedTextSegId, setFocusedTextSegId] = useState<string | null>(null);
  const [mappingError, setMappingError] = useState<string | null>(null);
  const lastLoadedKeyRef = useRef<string>('');

  // Reload segments when switching templates or external store loads
  useEffect(() => {
    const loadKey = `${activeTemplate.id}::${activeTemplate.message}`;
    if (lastLoadedKeyRef.current !== loadKey) {
      const parsed = parseTemplateToSegments(activeTemplate.message);
      setSegments(parsed);
      lastLoadedKeyRef.current = loadKey;
    }
  }, [activeTemplate.id, activeTemplate.message]);

  const migrationOutcome = useMemo(
    () => buildInitialStatusTemplateMap(settings),
    [settings]
  );

  const statusMap = migrationOutcome.statusTemplateMap;

  const commitSegments = (nextSegments: TemplateSegment[]) => {
    setSegments(nextSegments);
    const serialized = serializeSegmentsToTemplate(nextSegments);
    const tokens = extractTemplateTokens(serialized);
    lastLoadedKeyRef.current = `${activeTemplate.id}::${serialized}`;

    const updatedTemplate: WhatsAppTemplate = {
      ...activeTemplate,
      message: serialized,
      variables: tokens.map((t) => `{{${t}}}`),
    };

    onSettingsChange({
      ...settings,
      templates: {
        ...DEFAULT_WHATSAPP_TEMPLATES,
        ...settings.templates,
        [activeTemplate.id]: updatedTemplate,
      },
    });
  };

  const handleTextSegmentChange = (segId: string, nextValue: string) => {
    // If user pastes or types raw braces, immediately convert them to chips so raw {{ }} never lingers
    const nextSegs: TemplateSegment[] = [];
    for (const seg of segments) {
      if (seg.id === segId && seg.type === 'text') {
        if (/\{\{\s*[a-zA-Z0-9_]+\s*\}\}/.test(nextValue)) {
          const parsed = parseTemplateToSegments(nextValue);
          parsed.forEach((p, idx) =>
            nextSegs.push({ ...p, id: `${segId}_p_${Date.now()}_${idx}` })
          );
        } else {
          nextSegs.push({ ...seg, value: nextValue });
        }
      } else {
        nextSegs.push(seg);
      }
    }
    commitSegments(nextSegs);
  };

  const handleInsertChip = (token: string, labelBn: string) => {
    if (!canEdit) return;
    const chipSeg: TemplateSegment = {
      id: `seg_chip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: 'chip',
      token,
      labelBn,
    };
    const trailingText: TemplateSegment = {
      id: `seg_txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: 'text',
      value: ' ',
    };

    const targetIndex = focusedTextSegId
      ? segments.findIndex((s) => s.id === focusedTextSegId)
      : segments.length - 1;

    const insertAt = targetIndex >= 0 ? targetIndex + 1 : segments.length;
    const next = [...segments];
    next.splice(insertAt, 0, chipSeg, trailingText);
    setFocusedTextSegId(trailingText.id);
    commitSegments(next);
  };

  const handleRemoveChip = (segId: string) => {
    if (!canEdit) return;
    const filtered = segments.filter((s) => s.id !== segId);
    // Merge adjacent text segments cleanly
    const merged: TemplateSegment[] = [];
    for (const seg of filtered) {
      const prev = merged[merged.length - 1];
      if (prev && prev.type === 'text' && seg.type === 'text') {
        merged[merged.length - 1] = { ...prev, value: prev.value + seg.value };
      } else {
        merged.push(seg);
      }
    }
    if (merged.length === 0) {
      merged.push({ id: `seg_txt_${Date.now()}`, type: 'text', value: '' });
    }
    commitSegments(merged);
  };

  const handleTemplateFieldChange = (patch: Partial<WhatsAppTemplate>) => {
    const updatedTemplate: WhatsAppTemplate = {
      ...activeTemplate,
      ...patch,
    };
    onSettingsChange({
      ...settings,
      templates: {
        ...DEFAULT_WHATSAPP_TEMPLATES,
        ...settings.templates,
        [activeTemplate.id]: updatedTemplate,
      },
    });
  };

  const handleStatusMapChange = (statusKey: OrderStatusMappingKey, value: WhatsAppEventType | 'none') => {
    setMappingError(null);
    if (value !== 'none' && connectionState.isMetaCloudActive) {
      const chosen = allTemplates.find((t) => t.id === value);
      if (chosen && !isTemplateApprovedForMeta(chosen)) {
        setMappingError(
          `“${getTemplateTitleBn(chosen)}” এখনো খসড়া অবস্থায় আছে। Meta Cloud API-তে ২৪ ঘণ্টার বাইরে অটো মেসেজ পাঠাতে আগে টেমপ্লেটটি Meta অনুমোদিত হতে হবে।`
        );
        return;
      }
    }
    onSettingsChange({
      ...settings,
      statusTemplateMap: {
        ...statusMap,
        [statusKey]: value,
      },
    });
  };

  const samplePreview = useMemo(
    () => renderTemplateSamplePreview(activeTemplate.message),
    [activeTemplate.message]
  );

  const isActiveApproved = isTemplateApprovedForMeta(activeTemplate);

  return (
    <div className="space-y-5">
      {/* SECTION 1: 9-STATUS -> TEMPLATE MAPPING TABLE */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">অর্ডার স্ট্যাটাস অনুযায়ী টেমপ্লেট</h2>
          {canEdit && (
            <button
              type="button"
              onClick={() => onSaveSettings()}
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F766E] hover:bg-[#0D9488] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer self-start sm:self-auto"
            >
              {saveSuccess ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              {saving ? 'সংরক্ষণ হচ্ছে...' : saveSuccess ? 'সংরক্ষিত' : 'ম্যাপিং সংরক্ষণ'}
            </button>
          )}
        </div>

        {connectionState.isMetaCloudActive && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#FFF9EC] border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
            <Info className="w-4 h-4 text-[#F2A007] shrink-0 mt-0.5" />
            <span>
              Meta Cloud API চালু আছে — ২৪ ঘণ্টার বাইরে অটো মেসেজ পাঠাতে শুধু <strong>Meta অনুমোদিত</strong> টেমপ্লেট নির্বাচন করা যাবে; <strong>খসড়া</strong> টেমপ্লেট অটো ম্যাপিংয়ে বন্ধ রাখা হয়েছে।
            </span>
          </div>
        )}

        {mappingError && (
          <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{mappingError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {ORDER_STATUS_MAPPING_ROWS.map((row) => {
            const currentVal = statusMap[row.key] || 'none';
            const mappedTpl = currentVal !== 'none' ? allTemplates.find((t) => t.id === currentVal) : null;
            const mappedUnapproved =
              Boolean(mappedTpl) && connectionState.isMetaCloudActive && !isTemplateApprovedForMeta(mappedTpl);

            return (
              <div
                key={row.key}
                className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800">{row.labelBn}</label>
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                      currentVal === 'none'
                        ? 'bg-slate-200/80 text-slate-600'
                        : mappedUnapproved
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-teal-50 text-[#0F766E]'
                    }`}
                  >
                    {currentVal === 'none' ? 'পাঠাবে না' : mappedUnapproved ? 'খসড়া (ব্লকড)' : 'সক্রিয়'}
                  </span>
                </div>
                <select
                  value={currentVal}
                  disabled={!canEdit}
                  onChange={(e) =>
                    handleStatusMapChange(row.key, e.target.value as WhatsAppEventType | 'none')
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-hidden focus:border-[#0F766E]"
                >
                  <option value="none">পাঠাবে না</option>
                  {allTemplates.map((tpl) => {
                    const approved = isTemplateApprovedForMeta(tpl);
                    const blockedForMeta = connectionState.isMetaCloudActive && !approved;
                    return (
                      <option key={tpl.id} value={tpl.id} disabled={blockedForMeta}>
                        {getTemplateTitleBn(tpl)} {approved ? '(Meta অনুমোদিত)' : '(খসড়া — বন্ধ)'}
                      </option>
                    );
                  })}
                </select>
                {connectionState.isMetaCloudActive && allTemplates.some((tpl) => !isTemplateApprovedForMeta(tpl)) && (
                  <p className="text-[11px] text-slate-500">
                    খসড়া টেমপ্লেট Meta অনুমোদন ছাড়া সিলেক্ট করা যাবে না।
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* Preserved non-order legacy triggers (transparently shown, never silently guessed) */}
        <div className="pt-3 border-t border-slate-100 space-y-2">
          <p className="text-xs font-bold text-slate-700">অন্যান্য অটো অ্যালার্ট (অর্ডার স্ট্যাটাসের বাইরে)</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoSendToPinnedAdmin !== false}
                disabled={!canEdit}
                onChange={(e) =>
                  onSettingsChange({ ...settings, autoSendToPinnedAdmin: e.target.checked })
                }
                className="w-4 h-4 rounded border-slate-300 text-[#0F766E]"
              />
              <span>পিন করা অ্যাডমিন অ্যালার্ট</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoSendOnRegistration !== false}
                disabled={!canEdit}
                onChange={(e) =>
                  onSettingsChange({ ...settings, autoSendOnRegistration: e.target.checked })
                }
                className="w-4 h-4 rounded border-slate-300 text-[#0F766E]"
              />
              <span>নতুন রেজিস্ট্রেশন স্বাগতম</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoSendOnPaymentUpdate !== false}
                disabled={!canEdit}
                onChange={(e) =>
                  onSettingsChange({ ...settings, autoSendOnPaymentUpdate: e.target.checked })
                }
                className="w-4 h-4 rounded border-slate-300 text-[#0F766E]"
              />
              <span>স্টাফ পেমেন্ট নম্বর নিরাপত্তা অ্যালার্ট</span>
            </label>
          </div>
        </div>
      </div>

      {/* SECTION 2: CLEAN 3-PART TEMPLATE STUDIO (List + Chip Editor + Phone Preview) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* 1. Template List (all 15 stored templates) */}
        <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100">
            <h3 className="text-xs font-bold text-slate-900">টেমপ্লেট তালিকা ({allTemplates.length})</h3>
          </div>
          <div className="max-h-[420px] lg:max-h-[560px] overflow-y-auto divide-y divide-slate-100">
            {allTemplates.map((tpl) => {
              const selected = tpl.id === activeTemplate.id;
              const approved = isTemplateApprovedForMeta(tpl);
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setSelectedId(tpl.id)}
                  className={`w-full text-left px-3.5 py-3 space-y-1.5 transition-colors cursor-pointer ${
                    selected ? 'bg-[#FFF9EC] border-l-4 border-l-[#0F766E]' : 'hover:bg-slate-50'
                  }`}
                >
                  <p className="text-xs font-bold text-slate-900 leading-snug">
                    {getTemplateTitleBn(tpl)}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        tpl.enabled
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border border-slate-200'
                      }`}
                    >
                      {tpl.enabled ? 'চালু' : 'বন্ধ'}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        approved
                          ? 'bg-teal-50 text-[#0F766E] border border-teal-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {approved ? 'Meta অনুমোদিত' : 'খসড়া'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Chip-Based Message Editor (ZERO raw {{ }} syntax anywhere!) */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900">{getTemplateTitleBn(activeTemplate)}</h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => handleTemplateFieldChange({ enabled: !activeTemplate.enabled })}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                  activeTemplate.enabled
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {activeTemplate.enabled ? 'চালু' : 'বন্ধ'}
              </button>
              <select
                value={isActiveApproved ? 'approved' : 'draft'}
                disabled={!canEdit}
                onChange={(e) =>
                  handleTemplateFieldChange({
                    metaApprovalStatus: e.target.value as 'approved' | 'draft',
                  })
                }
                aria-label="Meta অনুমোদন অবস্থা"
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 focus:outline-hidden focus:border-[#0F766E]"
              >
                <option value="draft">খসড়া</option>
                <option value="approved">Meta অনুমোদিত</option>
              </select>
            </div>
          </div>

          {isActiveApproved && (
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                Meta টেমপ্লেট নাম (Meta Manager অনুযায়ী)
              </label>
              <input
                type="text"
                value={activeTemplate.metaTemplateName || ''}
                disabled={!canEdit}
                onChange={(e) => handleTemplateFieldChange({ metaTemplateName: e.target.value })}
                placeholder="যেমন: order_confirmed_bn"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono focus:outline-hidden focus:border-[#0F766E]"
              />
            </div>
          )}

          {/* Interactive Chip Composer */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">মেসেজ এডিটর</label>
            <div className="min-h-[220px] max-h-[340px] overflow-y-auto p-3 rounded-xl border border-slate-200 bg-slate-50/40 focus-within:border-[#0F766E] focus-within:bg-white space-y-2">
              {segments.map((seg) => {
                if (seg.type === 'chip') {
                  return (
                    <span
                      key={seg.id}
                      className="inline-flex items-center gap-1 px-2.5 py-1 mr-1.5 my-0.5 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/70 text-[#0F766E] text-xs font-bold align-middle"
                    >
                      <span>{seg.labelBn}</span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleRemoveChip(seg.id)}
                          className="p-0.5 rounded hover:bg-amber-200/70 text-amber-800 cursor-pointer"
                          aria-label={`${seg.labelBn} সরান`}
                          title="সরান"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  );
                }

                const lineCount = Math.max(1, Math.min(6, seg.value.split('\n').length));
                return (
                  <textarea
                    key={seg.id}
                    rows={lineCount}
                    value={seg.value}
                    disabled={!canEdit}
                    onFocus={() => setFocusedTextSegId(seg.id)}
                    onChange={(e) => handleTextSegmentChange(seg.id, e.target.value)}
                    placeholder="মেসেজের লেখা লিখুন..."
                    className="w-full px-2 py-1 text-xs leading-relaxed text-slate-800 bg-transparent border border-transparent focus:border-slate-200 focus:bg-white rounded-lg resize-y focus:outline-hidden"
                  />
                );
              })}
            </div>
          </div>

          {/* Tap-to-Insert Bangla Variable Chips Palette */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700">তথ্য যোগ করুন (ট্যাপ করুন)</p>
            <div className="flex flex-wrap gap-1.5">
              {PALETTE_CHIPS.map((chip) => (
                <button
                  key={chip.token}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => handleInsertChip(chip.token, chip.labelBn)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-[#FFF9EC] hover:border-[#F2A007] text-xs font-semibold text-slate-700 hover:text-[#0F766E] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3 h-3 text-[#0F766E]" />
                  {chip.labelBn}
                </button>
              ))}
            </div>
          </div>

          {canEdit && (
            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => onSaveSettings()}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {saveSuccess ? <CheckCircle2 className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                {saving ? 'সংরক্ষণ হচ্ছে...' : saveSuccess ? 'সংরক্ষিত হয়েছে' : 'টেমপ্লেট সংরক্ষণ করুন'}
              </button>
            </div>
          )}
        </div>

        {/* 3. Live Phone-Style Preview (Clearly Labelled "নমুনা" + Delivery Charge Reconciliation) */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <Smartphone className="w-4 h-4 text-[#0F766E]" />
              লাইভ প্রিভিউ
            </span>
            <span className="px-2 py-0.5 rounded-md bg-[#FFF9EC] border border-[#F2A007]/60 text-[11px] font-bold text-amber-900">
              নমুনা
            </span>
          </div>

          {/* Phone Screen Frame */}
          <div className="rounded-2xl border border-slate-200 overflow-hidden bg-[#ECE5DD]">
            <div className="px-3.5 py-2.5 bg-[#0F766E] text-white flex items-center justify-between">
              <span className="text-xs font-bold truncate">{settings.senderName || 'KenaX BD'}</span>
              <span className="text-[10px] bg-white/15 px-2 py-0.5 rounded">নমুনা</span>
            </div>
            <div className="p-3.5 min-h-[260px] max-h-[420px] overflow-y-auto">
              <div className="bg-white rounded-xl rounded-tl-xs p-3 shadow-2xs text-xs text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
                {samplePreview.previewText}
                <div className="mt-2 text-right text-[10px] text-slate-400">২:৩০ PM ✓✓</div>
              </div>
            </div>
          </div>

          <p className="text-[11px] font-medium text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2">
            {samplePreview.reconciliationLineBn}
          </p>
        </div>
      </div>
    </div>
  );
};
