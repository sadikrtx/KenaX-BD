import React, { useMemo, useRef, useState } from 'react';
import {
  Plus,
  X,
  Smartphone,
  AlertTriangle,
  Info,
  RotateCcw,
} from 'lucide-react';
import type { Order } from '../../../types/index.ts';
import {
  computeSmsSegmentsAndCost,
  getSmsVariableLabelBn,
  parseSmsTemplateToSegments,
  renderSmsForRealOrderOrCustomer,
  serializeSmsSegmentsToTemplate,
  SMS_MASTER_VARIABLES,
  type SMSEditorSegment,
} from '../../../lib/smsAutomationHelpers.ts';
import { toBanglaDigits } from '../../../utils/orderStatusMachine.ts';

interface SmsChipTemplateEditorProps {
  value: string;
  onChange: (nextTemplateString: string) => void;
  perSmsRateBdt?: number | null;
  previewOrder?: Order | null;
  previewCustomerName?: string;
  storeName?: string;
  supportPhone?: string;
  defaultTemplateValue?: string;
  compact?: boolean;
  placeholderBn?: string;
}

/**
 * Dead-Simple No-Bracket Chip Editor (§3 & (p)):
 * - Zero `{variable}` or `{{variable}}` syntax ever visible to the owner.
 * - Text blocks and visual Bangla chips (`[অর্ডার নম্বর]`, `[মোট টাকা]`, etc.)
 *   stay synced cleanly to the stored template format.
 * - Live GSM-7 vs Unicode character & part count + Bangla cost hint (p) + phone preview!
 */
export const SmsChipTemplateEditor: React.FC<SmsChipTemplateEditorProps> = ({
  value,
  onChange,
  perSmsRateBdt,
  previewOrder,
  previewCustomerName,
  storeName = 'KenaX BD',
  supportPhone,
  defaultTemplateValue,
  compact = false,
  placeholderBn = 'এখানে আপনার SMS মেসেজ লিখুন এবং নিচের ট্যাগ বাটনে ট্যাপ করে তথ্য যোগ করুন...',
}) => {
  const segments = useMemo(() => parseSmsTemplateToSegments(value), [value]);
  const [activeTextIdx, setActiveTextIdx] = useState<number | null>(null);
  const inputRefs = useRef<Record<number, HTMLInputElement | null>>({});

  const updateSegments = (next: SMSEditorSegment[]) => {
    // Normalize adjacent text blocks so editing stays effortless
    const normalized: SMSEditorSegment[] = [];
    for (const seg of next) {
      if (
        seg.kind === 'text' &&
        normalized.length > 0 &&
        normalized[normalized.length - 1].kind === 'text'
      ) {
        (normalized[normalized.length - 1] as { kind: 'text'; text: string }).text += seg.text;
      } else {
        normalized.push(seg);
      }
    }
    if (normalized.length === 0) {
      normalized.push({ kind: 'text', text: '' });
    }
    onChange(serializeSmsSegmentsToTemplate(normalized));
  };

  const handleTextChange = (idx: number, rawNext: string) => {
    // Strip any accidental raw curly braces typed by hand so UI stays clean
    const safe = rawNext.replace(/[{}]/g, '');
    const copy = segments.map((s, i) => (i === idx && s.kind === 'text' ? { ...s, text: safe } : s));
    updateSegments(copy);
  };

  const handleRemoveChip = (idx: number) => {
    const copy = segments.filter((_, i) => i !== idx);
    updateSegments(copy);
  };

  const handleInsertChip = (token: string) => {
    const copy = [...segments];
    if (activeTextIdx !== null && copy[activeTextIdx]?.kind === 'text') {
      const targetInput = inputRefs.current[activeTextIdx];
      const textSeg = copy[activeTextIdx] as { kind: 'text'; text: string };
      const cursor =
        targetInput && typeof targetInput.selectionStart === 'number'
          ? targetInput.selectionStart
          : textSeg.text.length;
      const before = textSeg.text.slice(0, cursor);
      const after = textSeg.text.slice(cursor);
      const inserted: SMSEditorSegment[] = [];
      if (before) inserted.push({ kind: 'text', text: before });
      inserted.push({ kind: 'var', token });
      inserted.push({ kind: 'text', text: after || ' ' });
      copy.splice(activeTextIdx, 1, ...inserted);
      updateSegments(copy);
      return;
    }

    // Append neatly at end with spacing
    if (copy.length > 0 && copy[copy.length - 1].kind === 'text') {
      const last = copy[copy.length - 1] as { kind: 'text'; text: string };
      if (last.text && !last.text.endsWith(' ')) {
        copy[copy.length - 1] = { kind: 'text', text: `${last.text} ` };
      }
    } else if (copy.length > 0) {
      copy.push({ kind: 'text', text: ' ' });
    }
    copy.push({ kind: 'var', token });
    copy.push({ kind: 'text', text: ' ' });
    updateSegments(copy);
  };

  const previewText = useMemo(
    () =>
      renderSmsForRealOrderOrCustomer({
        templateText: value,
        order: previewOrder,
        customerName: previewCustomerName,
        storeName,
        supportPhone,
      }),
    [value, previewOrder, previewCustomerName, storeName, supportPhone]
  );

  const analysis = useMemo(
    () => computeSmsSegmentsAndCost(previewText, perSmsRateBdt),
    [previewText, perSmsRateBdt]
  );

  return (
    <div className="space-y-3">
      {/* Visual No-Brace Chip Composition Area */}
      <div className="rounded-xl border border-slate-300 focus-within:border-[#0F766E] focus-within:ring-2 focus-within:ring-[#0F766E]/15 bg-white p-3 transition-all">
        <div className="flex flex-wrap items-center gap-1.5 min-h-[72px] content-start">
          {segments.map((seg, idx) => {
            if (seg.kind === 'var') {
              return (
                <span
                  key={`var-${idx}-${seg.token}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/60 text-xs font-bold text-slate-900 select-none"
                >
                  <span>{getSmsVariableLabelBn(seg.token)}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveChip(idx)}
                    className="w-4 h-4 rounded-md hover:bg-amber-200/70 text-slate-600 flex items-center justify-center cursor-pointer"
                    aria-label={`${getSmsVariableLabelBn(seg.token)} সরান`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            }

            const widthCh = Math.max(seg.text.length + 2, segments.length === 1 ? 36 : 4);
            return (
              <input
                key={`txt-${idx}`}
                ref={(el) => {
                  inputRefs.current[idx] = el;
                }}
                type="text"
                value={seg.text}
                onFocus={() => setActiveTextIdx(idx)}
                onChange={(e) => handleTextChange(idx, e.target.value)}
                placeholder={idx === 0 && segments.length === 1 ? placeholderBn : ''}
                style={{ width: segments.length === 1 ? '100%' : `${Math.min(widthCh, 58)}ch` }}
                className="min-w-[32px] max-w-full flex-grow bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none py-1"
              />
            );
          })}
        </div>

        <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-500">
            নিচের বাটনে ট্যাপ করে স্বয়ংক্রিয় তথ্য যোগ করুন:
          </span>
          {defaultTemplateValue && (
            <button
              type="button"
              onClick={() => onChange(defaultTemplateValue)}
              className="text-[11px] font-semibold text-slate-600 hover:text-[#0F766E] inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              ডিফল্ট ফিরিয়ে আনুন
            </button>
          )}
        </div>

        {/* One-Tap Bangla Variable Chips */}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {SMS_MASTER_VARIABLES.map((v) => (
            <button
              key={v.token}
              type="button"
              onClick={() => handleInsertChip(v.token)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-[#0F766E] hover:text-white text-slate-800 text-xs font-semibold transition-colors cursor-pointer"
              title={`${v.labelBn} (${v.sourceBn})`}
            >
              <Plus className="w-3 h-3 shrink-0" />
              {v.labelBn}
            </button>
          ))}
        </div>
      </div>

      {/* Live Honest Character, Parts, Encoding & Cost Strip (§3 & (p)) */}
      <div className="rounded-xl border border-[#EAE0C8] bg-[#FFF9EC] p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 font-bold text-slate-900">
            <span className="px-2 py-0.5 rounded-md bg-white border border-[#EAE0C8]">
              {toBanglaDigits(analysis.chars)} অক্ষর
            </span>
            <span className="px-2 py-0.5 rounded-md bg-[#0F766E] text-white">
              {toBanglaDigits(analysis.parts)} টি SMS পার্ট
            </span>
            <span className="px-2 py-0.5 rounded-md bg-white border border-[#EAE0C8] text-slate-700">
              {analysis.isUnicode ? 'বাংলা / Unicode' : 'ইংরেজি / GSM-7'}
            </span>
          </div>
          <span className="font-bold text-[#0F766E]">{analysis.costLabelBn}</span>
        </div>

        <div className="text-[11px] text-slate-600 flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
          <span>{analysis.explanationBn}</span>
        </div>

        {/* (p) Editor Cost Hint when Bangla/Unicode increases SMS parts */}
        {analysis.unicodeHintBn && (
          <div className="rounded-lg bg-amber-100/80 border border-amber-300 px-3 py-2 text-xs font-semibold text-amber-950 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>{analysis.unicodeHintBn}</span>
          </div>
        )}
      </div>

      {/* Live Phone-Style SMS Preview */}
      {!compact && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Smartphone className="w-3.5 h-3.5 text-[#0F766E]" />
              কাস্টমারের ফোনে যেমন দেখাবে
            </div>
            <span className="text-[11px] text-slate-500">
              {previewOrder ? `অর্ডার #${previewOrder.id}` : 'নমুনা প্রিভিউ'}
            </span>
          </div>
          <div className="max-w-md rounded-2xl rounded-tl-sm bg-white border border-slate-200 shadow-2xs px-3.5 py-2.5 text-xs sm:text-sm text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
            {previewText || 'মেসেজ লিখলে এখানে প্রিভিউ দেখাবে...'}
          </div>
        </div>
      )}
    </div>
  );
};
