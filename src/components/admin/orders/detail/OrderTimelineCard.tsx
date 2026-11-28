import React, { useMemo, useState } from 'react';
import {
  History,
  Send,
  GitCommitHorizontal,
  CreditCard,
  RotateCcw,
  Percent,
  Pencil,
  Truck,
  ShieldCheck,
  PhoneCall,
  StickyNote,
  UserCheck,
  PlusCircle,
  AlertOctagon,
} from 'lucide-react';
import type { Order, OrderTimelineEvent } from '../../../../types/index.ts';
import {
  formatBanglaOrderDateTime,
  formatCount,
  formatMoney,
  getStageLabel,
  normalizeCanonicalStage,
} from '../../../../utils/orderStatusMachine.ts';
import {
  ORDER_CARD_CLASS,
  ORDER_SECTION_HEADER_CLASS,
  ORDER_SECTION_ICON_CLASS,
  ORDER_SECTION_TITLE_CLASS,
  getSemanticStageStyle,
} from './orderDetailTheme.ts';

interface OrderTimelineCardProps {
  order: Order;
  isReadOnly: boolean;
  isBn: boolean;
  onAddNote: (noteText: string) => Promise<void> | void;
}

interface UnifiedTimelineRow {
  id: string;
  timestamp: string;
  eventType: NonNullable<OrderTimelineEvent['eventType']>;
  status?: string;
  toStatus?: string;
  title: string;
  note?: string;
  diffSummary?: string;
  staffName: string;
  staffRole?: string;
  isCorrection?: boolean;
  amount?: number;
}

function getEventVisual(row: UnifiedTimelineRow) {
  switch (row.eventType) {
    case 'correction':
      return { icon: AlertOctagon, bg: 'bg-amber-100 text-amber-800 border-amber-300' };
    case 'payment':
      return { icon: CreditCard, bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'refund':
      return { icon: RotateCcw, bg: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'discount':
    case 'adjustment':
      return { icon: Percent, bg: 'bg-teal-50 text-[#0F766E] border-teal-200' };
    case 'edit':
      return { icon: Pencil, bg: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'courier':
      return { icon: Truck, bg: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'fraud_check':
      return { icon: ShieldCheck, bg: 'bg-teal-50 text-[#0F766E] border-teal-200' };
    case 'call_log':
      return { icon: PhoneCall, bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'note':
      return { icon: StickyNote, bg: 'bg-amber-50 text-amber-800 border-amber-300' };
    case 'takeover':
      return { icon: UserCheck, bg: 'bg-amber-100 text-amber-900 border-amber-300' };
    case 'created':
      return { icon: PlusCircle, bg: 'bg-teal-50 text-[#0F766E] border-teal-200' };
    case 'return':
      return {
        icon: RotateCcw,
        bg: getSemanticStageStyle('Returned').timelineIconClass,
      };
    case 'status':
    default: {
      const targetStage = normalizeCanonicalStage(row.toStatus || row.status);
      return {
        icon: GitCommitHorizontal,
        bg: getSemanticStageStyle(targetStage).timelineIconClass,
      };
    }
  }
}

/**
 * Main Column Card 3: টাইমলাইন (vertical rail, semantic status icons, distinct staff notes, newest-first).
 * Preserves all existing event rendering and immutable internal note creation.
 */
export const OrderTimelineCard: React.FC<OrderTimelineCardProps> = ({
  order,
  isReadOnly,
  isBn,
  onAddNote,
}) => {
  const [noteInput, setNoteInput] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);

  const unifiedRows = useMemo<UnifiedTimelineRow[]>(() => {
    const rows: UnifiedTimelineRow[] = [];
    const seenKeys = new Set<string>();

    const rawTimeline = Array.isArray(order.timeline) ? order.timeline : [];
    rawTimeline.forEach((ev, idx) => {
      if (!ev || !ev.timestamp) return;
      const key = ev.id || `${ev.timestamp}-${ev.status}-${ev.note || idx}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);

      const type = ev.isCorrection ? 'correction' : ev.eventType || 'status';

      let title = getStageLabel(ev.status, isBn);
      if (type === 'correction' && ev.fromStatus && ev.toStatus) {
        title = `${getStageLabel(ev.fromStatus, isBn)} → ${getStageLabel(ev.toStatus, isBn)}`;
      } else if (type === 'status' && ev.fromStatus && ev.toStatus) {
        title = `${getStageLabel(ev.fromStatus, isBn)} → ${getStageLabel(ev.toStatus, isBn)}`;
      } else if (type === 'payment') {
        title = isBn ? 'পেমেন্ট রেকর্ড হয়েছে' : 'Payment Recorded';
      } else if (type === 'refund') {
        title = isBn ? 'রিফান্ড রেকর্ড হয়েছে' : 'Refund Recorded';
      } else if (type === 'discount') {
        title = isBn ? 'ডিসকাউন্ট আপডেট' : 'Discount Updated';
      } else if (type === 'adjustment') {
        title = isBn ? 'মূল্য / চার্জ সমন্বয়' : 'Price / Charge Adjustment';
      } else if (type === 'edit') {
        title = isBn ? 'অর্ডার সম্পাদনা' : 'Order Edited';
      } else if (type === 'courier') {
        title = isBn ? 'কুরিয়ার আপডেট' : 'Courier Updated';
      } else if (type === 'fraud_check') {
        title = isBn ? 'ফ্রড চেক সম্পন্ন' : 'Fraud Check Completed';
      } else if (type === 'call_log') {
        title = isBn ? 'কল লগ' : 'Call Log';
      } else if (type === 'note') {
        title = isBn ? 'স্টাফ নোট' : 'Staff Note';
      } else if (type === 'takeover') {
        title = isBn ? 'দায়িত্ব গ্রহণ (Take Over)' : 'Order Taken Over';
      } else if (type === 'created') {
        title = isBn ? 'অর্ডার তৈরি হয়েছে' : 'Order Created';
      } else if (type === 'return') {
        title = isBn ? 'রিটার্ন প্রক্রিয়া' : 'Order Returned';
      }

      rows.push({
        id: key,
        timestamp: ev.timestamp,
        eventType: type,
        status: ev.status,
        toStatus: ev.toStatus,
        title,
        note: ev.note,
        diffSummary: ev.diffSummary,
        staffName: ev.updatedBy || (isBn ? 'স্টাফ' : 'Staff'),
        staffRole: ev.staffRole,
        isCorrection: ev.isCorrection,
        amount: ev.amount,
      });
    });

    // Include legacy internalNotesList entries that weren't already added to timeline
    const legacyNotes = Array.isArray(order.internalNotesList) ? order.internalNotesList : [];
    legacyNotes.forEach((n) => {
      if (!n || !n.note || !n.createdAt) return;
      const alreadyInTimeline = rows.some(
        (r) =>
          r.eventType === 'note' &&
          r.note === n.note &&
          Math.abs(new Date(r.timestamp).getTime() - new Date(n.createdAt).getTime()) < 5000
      );
      if (alreadyInTimeline) return;
      rows.push({
        id: n.id || `legacy-note-${n.createdAt}`,
        timestamp: n.createdAt,
        eventType: 'note',
        title: isBn ? 'স্টাফ নোট' : 'Staff Note',
        note: n.note,
        staffName: n.authorName || (isBn ? 'স্টাফ' : 'Staff'),
        staffRole: n.authorRole,
      });
    });

    // Consistent newest-first order
    return rows.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [order.timeline, order.internalNotesList, isBn]);

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = noteInput.trim();
    if (!trimmed || isReadOnly || isSavingNote) return;
    setIsSavingNote(true);
    try {
      await onAddNote(trimmed);
      setNoteInput('');
    } finally {
      setIsSavingNote(false);
    }
  };

  return (
    <section id="order-section-timeline" className={`${ORDER_CARD_CLASS} space-y-4`}>
      {/* Section Header */}
      <div className={ORDER_SECTION_HEADER_CLASS}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={ORDER_SECTION_ICON_CLASS}>
            <History className="w-4 h-4" />
          </span>
          <h2 className={ORDER_SECTION_TITLE_CLASS}>
            {isBn ? 'টাইমলাইন' : 'Timeline'}
          </h2>
        </div>

        <span className="px-2.5 py-1 rounded-full bg-[#FFF9EC] border border-[#EAE0C8] text-[11px] font-bold text-slate-600 tabular-nums shrink-0">
          {isBn ? `${formatCount(unifiedRows.length, true)}টি` : `${unifiedRows.length}`}
        </span>
      </div>

      {/* Add Immutable Internal Staff Note */}
      <form onSubmit={handleSubmitNote} className="print:hidden">
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={noteInput}
            disabled={isReadOnly || isSavingNote}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder={
              isReadOnly
                ? isBn
                  ? 'শুধু দেখার মোড — নোট লিখতে দায়িত্ব নিন'
                  : 'Read-only mode — take over to add a note'
                : isBn
                ? 'অভ্যন্তরীণ স্টাফ নোট লিখুন...'
                : 'Add internal staff note...'
            }
            className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl border border-[#EAE0C8] bg-[#FFF9EC]/45 focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none text-xs sm:text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-400 transition-all duration-150"
          />
          <button
            type="submit"
            disabled={isReadOnly || isSavingNote || !noteInput.trim()}
            className="min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] disabled:opacity-45 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>
              {isSavingNote ? (isBn ? 'সংরক্ষণ...' : 'Saving...') : isBn ? 'নোট যোগ' : 'Add Note'}
            </span>
          </button>
        </div>
      </form>

      {/* Vertical Rail Chronological Timeline */}
      {unifiedRows.length === 0 ? (
        <div className="rounded-2xl bg-[#FFF9EC]/80 border border-[#EAE0C8] px-4 py-6 text-center text-xs font-medium text-slate-600">
          {isBn
            ? 'এই অর্ডারের কোনো টাইমলাইন রেকর্ড এখনো সংরক্ষিত নেই।'
            : 'No timeline events recorded for this order yet.'}
        </div>
      ) : (
        <ol className="relative space-y-3 before:absolute before:left-[17px] before:top-4 before:bottom-4 before:w-[2px] before:bg-[#EAE0C8]">
          {unifiedRows.map((row) => {
            const visual = getEventVisual(row);
            const EventIcon = visual.icon;
            const isStaffNote = row.eventType === 'note';

            return (
              <li key={row.id} className="relative pl-11 min-w-0">
                {/* Semantic Event Node on Vertical Line */}
                <span
                  className={`absolute left-0 top-1 w-9 h-9 rounded-full border-2 flex items-center justify-center shadow-xs ${visual.bg}`}
                >
                  <EventIcon className="w-4 h-4" />
                </span>

                <div
                  className={`rounded-2xl border p-3.5 space-y-1.5 min-w-0 transition-colors duration-150 ${
                    isStaffNote
                      ? 'bg-[#FFF9EC] border-[#EAE0C8] border-l-[3px] border-l-[#F2A007]'
                      : 'bg-white border-slate-200/85 hover:border-[#EAE0C8]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="text-xs sm:text-[13px] font-extrabold text-slate-900 break-words">
                        {row.title}
                      </span>
                      {row.isCorrection && (
                        <span className="px-2 py-0.5 rounded-full bg-[#F2A007]/20 border border-[#F2A007]/50 text-amber-950 text-[10px] font-extrabold">
                          {isBn ? 'সংশোধন' : 'Correction'}
                        </span>
                      )}
                      {typeof row.amount === 'number' && row.amount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-[#0F766E]/10 text-[#0F766E] text-[11px] font-extrabold tabular-nums">
                          {formatMoney(row.amount, isBn)}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-500 font-semibold whitespace-nowrap tabular-nums">
                      {formatBanglaOrderDateTime(row.timestamp, isBn, { includeWeekday: false })}
                    </span>
                  </div>

                  {row.note && (
                    <p
                      className={`text-xs leading-relaxed break-words ${
                        isStaffNote ? 'text-slate-800 font-medium' : 'text-slate-700'
                      }`}
                    >
                      {row.note}
                    </p>
                  )}

                  {row.diffSummary && (
                    <p className="text-[11px] text-slate-600 bg-[#FFF9EC] border border-[#EAE0C8] rounded-xl px-2.5 py-1.5 font-mono break-words">
                      {row.diffSummary}
                    </p>
                  )}

                  <p className="text-[11px] text-slate-500 font-semibold">
                    {row.staffName}
                    {row.staffRole ? ` · ${row.staffRole}` : ''}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
};

export default OrderTimelineCard;
