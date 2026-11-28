import type { CanonicalOrderStage, OrderAgeInfo } from '../../../../utils/orderStatusMachine.ts';

// ============================================================================
// KenaX BD — Order Details Page Visual System (Single Consistent Surface & Semantic Tokens)
// Palette: Deep Teal #0F766E, Marigold #F2A007 (sparing), Warm Ivory #FFF9EC
// ============================================================================

export const ORDER_CARD_CLASS =
  'bg-white rounded-[18px] border border-[#EAE0C8]/90 shadow-[0_2px_10px_rgba(15,23,42,0.045)] p-4 sm:p-5 transition-all duration-200 min-w-0';

export const ORDER_SECTION_HEADER_CLASS =
  'flex items-center justify-between gap-2 pb-3 mb-3.5 border-b border-[#EAE0C8]/75';

export const ORDER_SECTION_ICON_CLASS =
  'w-8 h-8 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0';

export const ORDER_SECTION_TITLE_CLASS =
  'text-[15px] font-extrabold text-slate-900 tracking-[-0.01em] truncate';

export interface SemanticStageStyle {
  stage: CanonicalOrderStage;
  pillClass: string;
  solidClass: string;
  ringClass: string;
  dotClass: string;
  timelineIconClass: string;
  segmentClass: string;
}

/**
 * Unified semantic status colours used identically across:
 * - Header status pill
 * - 6-step visual status track & mobile progress bar
 * - Timeline status transition icons
 * - Stage summary chips
 */
export const SEMANTIC_STAGE_STYLES: Record<CanonicalOrderStage, SemanticStageStyle> = {
  Pending: {
    stage: 'Pending',
    pillClass: 'bg-amber-50 text-amber-800 border-amber-200',
    solidClass: 'bg-amber-500 text-white',
    ringClass: 'ring-amber-200',
    dotClass: 'bg-amber-500',
    timelineIconClass: 'bg-amber-50 text-amber-700 border-amber-200',
    segmentClass: 'bg-amber-500',
  },
  Confirmed: {
    stage: 'Confirmed',
    pillClass: 'bg-teal-50 text-[#0F766E] border-teal-200',
    solidClass: 'bg-[#0F766E] text-white',
    ringClass: 'ring-teal-200',
    dotClass: 'bg-[#0F766E]',
    timelineIconClass: 'bg-teal-50 text-[#0F766E] border-teal-200',
    segmentClass: 'bg-[#0F766E]',
  },
  Processing: {
    stage: 'Processing',
    pillClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    solidClass: 'bg-indigo-600 text-white',
    ringClass: 'ring-indigo-200',
    dotClass: 'bg-indigo-600',
    timelineIconClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    segmentClass: 'bg-indigo-600',
  },
  Packed: {
    stage: 'Packed',
    pillClass: 'bg-violet-50 text-violet-800 border-violet-200',
    solidClass: 'bg-violet-600 text-white',
    ringClass: 'ring-violet-200',
    dotClass: 'bg-violet-600',
    timelineIconClass: 'bg-violet-50 text-violet-700 border-violet-200',
    segmentClass: 'bg-violet-600',
  },
  Shipped: {
    stage: 'Shipped',
    pillClass: 'bg-blue-50 text-blue-800 border-blue-200',
    solidClass: 'bg-blue-600 text-white',
    ringClass: 'ring-blue-200',
    dotClass: 'bg-blue-600',
    timelineIconClass: 'bg-blue-50 text-blue-700 border-blue-200',
    segmentClass: 'bg-blue-600',
  },
  Delivered: {
    stage: 'Delivered',
    pillClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    solidClass: 'bg-emerald-600 text-white',
    ringClass: 'ring-emerald-200',
    dotClass: 'bg-emerald-600',
    timelineIconClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    segmentClass: 'bg-emerald-600',
  },
  Hold: {
    stage: 'Hold',
    pillClass: 'bg-amber-100/80 text-amber-900 border-amber-300',
    solidClass: 'bg-[#F2A007] text-slate-950',
    ringClass: 'ring-amber-200',
    dotClass: 'bg-[#F2A007]',
    timelineIconClass: 'bg-amber-100/80 text-amber-900 border-amber-300',
    segmentClass: 'bg-[#F2A007]',
  },
  'Failed Delivery': {
    stage: 'Failed Delivery',
    pillClass: 'bg-orange-50 text-orange-800 border-orange-200',
    solidClass: 'bg-orange-600 text-white',
    ringClass: 'ring-orange-200',
    dotClass: 'bg-orange-600',
    timelineIconClass: 'bg-orange-50 text-orange-700 border-orange-200',
    segmentClass: 'bg-orange-600',
  },
  Cancelled: {
    stage: 'Cancelled',
    pillClass: 'bg-rose-50 text-rose-700 border-rose-200',
    solidClass: 'bg-rose-600 text-white',
    ringClass: 'ring-rose-200',
    dotClass: 'bg-rose-500',
    timelineIconClass: 'bg-rose-50 text-rose-700 border-rose-200',
    segmentClass: 'bg-rose-500',
  },
  Returned: {
    stage: 'Returned',
    pillClass: 'bg-slate-100 text-slate-700 border-slate-300',
    solidClass: 'bg-slate-600 text-white',
    ringClass: 'ring-slate-200',
    dotClass: 'bg-slate-500',
    timelineIconClass: 'bg-slate-100 text-slate-700 border-slate-300',
    segmentClass: 'bg-slate-500',
  },
};

export function getSemanticStageStyle(stage: CanonicalOrderStage): SemanticStageStyle {
  return SEMANTIC_STAGE_STYLES[stage] || SEMANTIC_STAGE_STYLES.Pending;
}

export function getSemanticAgeChipClass(severity: OrderAgeInfo['severity']): string {
  if (severity === 'red') {
    return 'bg-orange-50 text-orange-800 border-orange-200';
  }
  if (severity === 'amber') {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  return 'bg-white/90 text-slate-700 border-[#EAE0C8]';
}

export function getCustomerInitials(rawName?: string): string {
  const cleaned = (rawName || '').trim();
  if (!cleaned) return 'ক';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return Array.from(parts[0]).slice(0, 2).join('').toUpperCase();
  }
  const first = Array.from(parts[0])[0] || '';
  const last = Array.from(parts[parts.length - 1])[0] || '';
  return `${first}${last}`.toUpperCase();
}
