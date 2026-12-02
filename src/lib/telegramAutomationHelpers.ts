import type {
  Order,
  Product,
  TelegramAlertGroupKey,
  TelegramBotSettings,
  TelegramEventType,
  TelegramLog,
  TelegramPermissionKey,
  TelegramPermissionsConfig,
  TelegramStaffChatLink,
  TelegramTemplate,
  UserRole,
} from '../types/index.ts';
import {
  computeOrderAgeInfo,
  computeOrderFinancials,
  formatMoney,
  getAllowedOrderTransitions,
  normalizeCanonicalStage,
  STAGE_META,
  toBanglaDigits,
  validateOrderStatusTransition,
  type CanonicalOrderStage,
} from '../utils/orderStatusMachine.ts';

// ---------------------------------------------------------------------------
// 1. MASTER VARIABLE CATALOG (Single source of truth — ZERO raw {{ }} in UI)
// ---------------------------------------------------------------------------

export interface TelegramVariableDef {
  token: string; // e.g. 'orderId' (maps to {{orderId}} in stored template)
  labelBn: string; // Friendly Bangla chip label, e.g. 'অর্ডার নম্বর'
  sourceBn: string; // Where this data comes from
  sampleValue: string;
}

export const TELEGRAM_MASTER_VARIABLES: TelegramVariableDef[] = [
  { token: 'siteName', labelBn: 'দোকানের নাম', sourceBn: 'স্টোর সেটিংস', sampleValue: 'KenaX BD' },
  { token: 'orderId', labelBn: 'অর্ডার নম্বর', sourceBn: 'অর্ডার আইডি', sampleValue: 'KNX-2045' },
  { token: 'customerName', labelBn: 'কাস্টমারের নাম', sourceBn: 'অর্ডার / কাস্টমার প্রোফাইল', sampleValue: 'তানভীর আহমেদ' },
  { token: 'customerPhone', labelBn: 'কাস্টমারের ফোন', sourceBn: 'অর্ডার ডেলিভারি নম্বর', sampleValue: '01712-345678' },
  { token: 'customerMobile', labelBn: 'কাস্টমারের মোবাইল', sourceBn: 'অর্ডার ডেলিভারি নম্বর', sampleValue: '01712-345678' },
  { token: 'customerEmail', labelBn: 'কাস্টমারের ইমেইল', sourceBn: 'অর্ডার / কাস্টমার অ্যাকাউন্ট', sampleValue: 'tanvir@example.com' },
  { token: 'fullAddress', labelBn: 'সম্পূর্ণ ঠিকানা', sourceBn: 'অর্ডার শিপিং ঠিকানা', sampleValue: 'বাড়ি ১২, রোড ৫, ধানমন্ডি, ঢাকা' },
  { token: 'customerAddress', labelBn: 'ডেলিভারি ঠিকানা', sourceBn: 'অর্ডার শিপিং ঠিকানা', sampleValue: 'বাড়ি ১২, রোড ৫, ধানমন্ডি, ঢাকা' },
  { token: 'district', labelBn: 'জেলা', sourceBn: 'অর্ডার ঠিকানা', sampleValue: 'ঢাকা' },
  { token: 'upazila', labelBn: 'উপজেলা / থানা', sourceBn: 'অর্ডার ঠিকানা', sampleValue: 'ধানমন্ডি' },
  { token: 'division', labelBn: 'বিভাগ', sourceBn: 'অর্ডার ঠিকানা', sampleValue: 'ঢাকা' },
  { token: 'itemsList', labelBn: 'পণ্যের তালিকা', sourceBn: 'অর্ডারের আইটেম সমূহ', sampleValue: '১. প্রিমিয়াম পাঞ্জাবি (M) × ১ = ৳১,৩৮০' },
  { token: 'subtotal', labelBn: 'পণ্যের দাম (সাবটোটাল)', sourceBn: 'অর্ডার হিসাব', sampleValue: '৳১,৩৮০' },
  { token: 'deliveryCharge', labelBn: 'ডেলিভারি চার্জ', sourceBn: 'অর্ডার হিসাব', sampleValue: '৳১২০' },
  { token: 'discount', labelBn: 'ডিসকাউন্ট', sourceBn: 'অর্ডার হিসাব', sampleValue: '৳১০০' },
  { token: 'discountAmount', labelBn: 'ডিসকাউন্ট', sourceBn: 'অর্ডার হিসাব', sampleValue: '৳১০০' },
  { token: 'totalAmount', labelBn: 'মোট টাকা', sourceBn: 'সাবটোটাল + ডেলিভারি − ডিসকাউন্ট', sampleValue: '৳১,৪০০' },
  { token: 'paidAmount', labelBn: 'পরিশোধিত টাকা', sourceBn: 'অর্ডার পেমেন্ট', sampleValue: '৳৪০০' },
  { token: 'advancePaid', labelBn: 'অগ্রিম পরিশোধ', sourceBn: 'অর্ডার পেমেন্ট', sampleValue: '৳৪০০' },
  { token: 'dueAmount', labelBn: 'বাকি টাকা', sourceBn: 'মোট টাকা − অগ্রিম', sampleValue: '৳১,০০০' },
  { token: 'paymentMethod', labelBn: 'পেমেন্ট মাধ্যম', sourceBn: 'অর্ডার পেমেন্ট', sampleValue: 'ক্যাশ অন ডেলিভারি' },
  { token: 'orderStatus', labelBn: 'অর্ডার স্ট্যাটাস', sourceBn: 'অর্ডারের বর্তমান অবস্থা', sampleValue: 'পেন্ডিং' },
  { token: 'statusMessage', labelBn: 'স্ট্যাটাস বার্তা', sourceBn: 'স্ট্যাটাস অনুযায়ী নোট', sampleValue: 'আপনার অর্ডারটি নিশ্চিত করা হয়েছে।' },
  { token: 'trackingInfo', labelBn: 'কুরিয়ার ট্র্যাকিং', sourceBn: 'কুরিয়ার বুকিং', sampleValue: 'Steadfast · SF-992817' },
  { token: 'orderDate', labelBn: 'তারিখ ও সময়', sourceBn: 'অর্ডার / ইভেন্টের সময়', sampleValue: '২৪ নভে ২০২৬, ২:৩০ PM' },
  { token: 'orderTime', labelBn: 'অর্ডারের সময়', sourceBn: 'অর্ডার সময় (ঢাকা)', sampleValue: '২৪ নভে ২০২৬, ২:৩০ PM' },
  { token: 'time', labelBn: 'সময়', sourceBn: 'বর্তমান সময় (ঢাকা)', sampleValue: '২:৩০ PM' },
  { token: 'userName', labelBn: 'ব্যবহারকারীর নাম', sourceBn: 'রেজিস্ট্রেশন ফর্ম', sampleValue: 'রাফি হাসান' },
  { token: 'userPhone', labelBn: 'ব্যবহারকারীর ফোন', sourceBn: 'রেজিস্ট্রেশন ফর্ম', sampleValue: '01811-223344' },
  { token: 'userEmail', labelBn: 'ব্যবহারকারীর ইমেইল', sourceBn: 'রেজিস্ট্রেশন ফর্ম', sampleValue: 'rafi@example.com' },
  { token: 'date', labelBn: 'তারিখ', sourceBn: 'বর্তমান তারিখ', sampleValue: '২৪ নভে ২০২৬' },
  { token: 'staffName', labelBn: 'স্টাফের নাম', sourceBn: 'অ্যাক্টিভিটি লগ', sampleValue: 'নাহিদ ইসলাম' },
  { token: 'staffRole', labelBn: 'স্টাফের পদবি', sourceBn: 'স্টাফ রোল', sampleValue: 'ম্যানেজার' },
  { token: 'action', labelBn: 'কাজের ধরন', sourceBn: 'অ্যাক্টিভিটি লগ', sampleValue: 'অর্ডার কনফার্ম' },
  { token: 'module', labelBn: 'বিভাগ', sourceBn: 'অ্যাক্টিভিটি লগ', sampleValue: 'অর্ডার' },
  { token: 'details', labelBn: 'বিস্তারিত বিবরণ', sourceBn: 'ইভেন্ট ডিটেইলস', sampleValue: 'অর্ডার #KNX-2045 কনফার্ম করা হয়েছে' },
  { token: 'productName', labelBn: 'পণ্যের নাম', sourceBn: 'প্রোডাক্ট ক্যাটালগ', sampleValue: 'প্রিমিয়াম কটন পাঞ্জাবি' },
  { token: 'category', labelBn: 'ক্যাটাগরি', sourceBn: 'প্রোডাক্ট ক্যাটালগ', sampleValue: 'ছেলেদের ফ্যাশন' },
  { token: 'price', labelBn: 'বর্তমান দাম', sourceBn: 'প্রোডাক্ট ক্যাটালগ', sampleValue: '১,৩৮০' },
  { token: 'originalPrice', labelBn: 'আগের দাম', sourceBn: 'প্রোডাক্ট ক্যাটালগ', sampleValue: '১,৬৫০' },
  { token: 'discountText', labelBn: 'ছাড়ের পরিমাণ', sourceBn: 'ডিসকাউন্ট হিসাব', sampleValue: '১৬% ছাড়' },
  { token: 'shortDescription', labelBn: 'সংক্ষিপ্ত বিবরণ', sourceBn: 'প্রোডাক্ট বিবরণ', sampleValue: '১০০% পিওর কটন, আরামদায়ক ফিটিং।' },
  { token: 'productUrl', labelBn: 'পণ্যের লিংক', sourceBn: 'স্টোর URL', sampleValue: 'https://kenaxbd.com/?product=101' },
  { token: 'stock', labelBn: 'মজুদ স্টক', sourceBn: 'ইনভেন্টরি', sampleValue: '৪ পিস' },
  { token: 'offerTitle', labelBn: 'অফারের শিরোনাম', sourceBn: 'ডিসকাউন্ট / ক্যাম্পেইন', sampleValue: 'উইন্টার ফ্ল্যাশ সেল' },
  { token: 'discountValue', labelBn: 'ছাড়ের মান', sourceBn: 'ডিসকাউন্ট / কুপন', sampleValue: '২০%' },
  { token: 'validUntil', labelBn: 'মেয়াদ শেষ', sourceBn: 'কুপন / অফার সেটিংস', sampleValue: '৩০ নভে ২০২৬' },
  { token: 'shopUrl', labelBn: 'দোকানের লিংক', sourceBn: 'স্টোর URL', sampleValue: 'https://kenaxbd.com' },
  { token: 'couponCode', labelBn: 'কুপন কোড', sourceBn: 'কুপন সেটিংস', sampleValue: 'KENAX20' },
  { token: 'minOrder', labelBn: 'সর্বনিম্ন অর্ডার', sourceBn: 'কুপন শর্ত', sampleValue: '১,০০০' },
  { token: 'activityType', labelBn: 'কাজের ধরন', sourceBn: 'স্টাফ অ্যাক্টিভিটি', sampleValue: 'নতুন কুপন তৈরি' },
  { token: 'title', labelBn: 'শিরোনাম', sourceBn: 'কুপন / ডিসকাউন্ট', sampleValue: 'উইন্টার স্পেশাল' },
  { token: 'value', labelBn: 'মান', sourceBn: 'অ্যাক্টিভিটি ডেটা', sampleValue: '২০% ছাড়' },
  { token: 'riskLevel', labelBn: 'ঝুঁকির মাত্রা', sourceBn: 'ফ্রড চেকার', sampleValue: 'উচ্চ ঝুঁকি' },
  { token: 'riskScore', labelBn: 'ঝুঁকির স্কোর', sourceBn: 'ফ্রড চেকার', sampleValue: '৮৪/১০০' },
  { token: 'courierRatio', labelBn: 'কুরিয়ার সফলতার হার', sourceBn: 'কুরিয়ার ফ্রড হিস্ট্রি', sampleValue: '২২% ডেলিভারি (৭টি রিটার্ন)' },
  { token: 'customerIp', labelBn: 'কাস্টমার আইপি', sourceBn: 'সিকিউরিটি লগ', sampleValue: '103.145.118.24' },
  { token: 'reasons', labelBn: 'সতর্কতার কারণ', sourceBn: 'ফ্রড চেকার বিশ্লেষণ', sampleValue: 'একাধিক রিটার্ন রেকর্ড রয়েছে' },
  { token: 'courierDuesTotal', labelBn: 'কুরিয়ারের কাছে পাওনা', sourceBn: 'কুরিয়ার খাতা', sampleValue: '৳১৮,৪৫০' },
  { token: 'courierBreakdown', labelBn: 'কুরিয়ারভিত্তিক হিসাব', sourceBn: 'কুরিয়ার খাতা', sampleValue: 'Steadfast: ৳১২,০০০ · Pathao: ৳৬,৪৫০' },
  { token: 'todayOrdersCount', labelBn: 'আজকের মোট অর্ডার', sourceBn: 'অর্ডার হিসাব', sampleValue: '২৮টি' },
  { token: 'todaySalesTotal', labelBn: 'আজকের মোট বিক্রি', sourceBn: 'অর্ডার হিসাব', sampleValue: '৳৪২,৬০০' },
  { token: 'todayDeliveredCount', labelBn: 'আজকের ডেলিভারি', sourceBn: 'অর্ডার হিসাব', sampleValue: '১৯টি' },
  { token: 'courierName', labelBn: 'কুরিয়ারের নাম', sourceBn: 'কুরিয়ার বুকিং', sampleValue: 'Steadfast' },
  { token: 'failureReason', labelBn: 'ব্যর্থতার কারণ', sourceBn: 'কুরিয়ার স্ট্যাটাস', sampleValue: 'কাস্টমার ফোন রিসিভ করেননি' },
  { token: 'rating', labelBn: 'রেটিং', sourceBn: 'কাস্টমার রিভিউ', sampleValue: '১/৫ স্টার' },
  { token: 'reviewComment', labelBn: 'রিভিউ মন্তব্য', sourceBn: 'কাস্টমার রিভিউ', sampleValue: 'সাইজ একটু ছোট মনে হয়েছে।' },
  { token: 'customerQuestion', labelBn: 'কাস্টমারের প্রশ্ন', sourceBn: 'চ্যাটবট ইনবক্স', sampleValue: 'সিলেটে কবে ডেলিভারি পাব?' },
  { token: 'returnReason', labelBn: 'রিটার্নের কারণ', sourceBn: 'রিটার্ন আবেদন', sampleValue: 'ভুল রঙ এসেছে' },
  { token: 'thresholdAmount', labelBn: 'বড় অর্ডারের সীমা', sourceBn: 'টেলিগ্রাম অ্যালার্ট সেটিংস', sampleValue: '৳৫,০০০' },
];

export const TELEGRAM_VARIABLE_MAP: Record<string, TelegramVariableDef> = Object.fromEntries(
  TELEGRAM_MASTER_VARIABLES.map((v) => [v.token, v])
);

export function getVariableLabelBn(token: string): string {
  const clean = token.replace(/^\{\{|\}\}$/g, '').trim();
  return TELEGRAM_VARIABLE_MAP[clean]?.labelBn || clean;
}

// ---------------------------------------------------------------------------
// 2. VISUAL NO-HTML RICH EDITOR ENGINE (ZERO raw HTML tags or {{ }} in UI!)
// ---------------------------------------------------------------------------

export type TelegramVisualRun =
  | { type: 'text'; text: string; bold?: boolean; italic?: boolean }
  | { type: 'variable'; token: string; labelBn: string; bold?: boolean; italic?: boolean }
  | { type: 'divider' }
  | { type: 'newline' };

export const TELEGRAM_DIVIDER_LINE = '━━━━━━━━━━━━━━━━━━';

export function escapeTelegramHtmlText(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function unescapeHtmlEntities(raw: string): string {
  return String(raw || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * Parses stored Telegram HTML (including legacy <b>, <i>, <code>, <s>, <a href="...">
 * and {{variable}} tokens) into clean visual runs with ZERO HTML syntax exposed.
 */
export function parseTelegramHtmlToRuns(html: string): TelegramVisualRun[] {
  const normalized = String(html || '').replace(/\r\n/g, '\n');
  const runs: TelegramVisualRun[] = [];

  // Convert <a href="URL">Label</a> into "Label (URL)" cleanly without exposing <a> tags
  const withoutLinks = normalized.replace(
    /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_m, href, inner) => {
      const cleanInner = String(inner || '').trim();
      const cleanHref = String(href || '').trim();
      if (!cleanHref || cleanInner === cleanHref) return cleanInner || cleanHref;
      return `${cleanInner} (${cleanHref})`;
    }
  );

  // Tokenize HTML tags and text safely
  const tagRegex = /<\/?(b|strong|i|em|code|s|strike|u|pre)\b[^>]*>/gi;
  let boldDepth = 0;
  let italicDepth = 0;
  let lastIndex = 0;

  const pushChunk = (chunk: string) => {
    if (!chunk) return;
    const decoded = unescapeHtmlEntities(chunk);
    const lines = decoded.split('\n');
    lines.forEach((line, lineIdx) => {
      if (lineIdx > 0) {
        runs.push({ type: 'newline' });
      }
      if (/^[━─═—\-_]{6,}$/.test(line.trim())) {
        runs.push({ type: 'divider' });
        return;
      }
      // Split by {{variable}}
      const varRegex = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
      let vLast = 0;
      let vm: RegExpExecArray | null;
      while ((vm = varRegex.exec(line)) !== null) {
        if (vm.index > vLast) {
          runs.push({
            type: 'text',
            text: line.slice(vLast, vm.index),
            bold: boldDepth > 0,
            italic: italicDepth > 0,
          });
        }
        const token = vm[1];
        runs.push({
          type: 'variable',
          token,
          labelBn: getVariableLabelBn(token),
          bold: boldDepth > 0,
          italic: italicDepth > 0,
        });
        vLast = vm.index + vm[0].length;
      }
      if (vLast < line.length) {
        runs.push({
          type: 'text',
          text: line.slice(vLast),
          bold: boldDepth > 0,
          italic: italicDepth > 0,
        });
      }
    });
  };

  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(withoutLinks)) !== null) {
    if (match.index > lastIndex) {
      pushChunk(withoutLinks.slice(lastIndex, match.index));
    }
    const full = match[0].toLowerCase();
    const tag = match[1].toLowerCase();
    const isClose = full.startsWith('</');
    if (tag === 'b' || tag === 'strong') {
      boldDepth = isClose ? Math.max(0, boldDepth - 1) : boldDepth + 1;
    } else if (tag === 'i' || tag === 'em') {
      italicDepth = isClose ? Math.max(0, italicDepth - 1) : italicDepth + 1;
    }
    // <code>, <s>, <u> are flattened transparently into plain visual text so no raw tags survive
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < withoutLinks.length) {
    pushChunk(withoutLinks.slice(lastIndex));
  }

  return runs;
}

/**
 * Serializes visual runs back into clean, safe Telegram HTML for persistence & dispatch.
 */
export function serializeRunsToTelegramHtml(runs: TelegramVisualRun[]): string {
  const parts: string[] = [];
  for (const run of runs) {
    if (run.type === 'newline') {
      parts.push('\n');
      continue;
    }
    if (run.type === 'divider') {
      parts.push(TELEGRAM_DIVIDER_LINE);
      continue;
    }
    const rawCore =
      run.type === 'variable'
        ? `{{${run.token}}}`
        : escapeTelegramHtmlText(run.text);
    if (!rawCore) continue;
    let wrapped = rawCore;
    if (run.italic) wrapped = `<i>${wrapped}</i>`;
    if (run.bold) wrapped = `<b>${wrapped}</b>`;
    parts.push(wrapped);
  }
  // Merge adjacent identical tags for clean output
  return parts
    .join('')
    .replace(/<\/b><b>/g, '')
    .replace(/<\/i><i>/g, '');
}

/**
 * Line-based visual block model for the WYSIWYG no-HTML editor:
 * Each line is either a visual divider or a styled paragraph containing text + Bangla variable chips.
 */
export interface TelegramVisualLineBlock {
  id: string;
  kind: 'line' | 'divider';
  bold?: boolean;
  italic?: boolean;
  /** Stored internally using friendly chip tokens «token» so the editable display NEVER shows {{ }} or HTML! */
  segments: Array<{ kind: 'text'; text: string } | { kind: 'var'; token: string }>;
}

export function parseTelegramHtmlToLineBlocks(html: string): TelegramVisualLineBlock[] {
  const runs = parseTelegramHtmlToRuns(html);
  const blocks: TelegramVisualLineBlock[] = [];
  let currentSegments: TelegramVisualLineBlock['segments'] = [];
  let currentBold = false;
  let currentItalic = false;
  let hasBoldRun = false;
  let hasNonBoldRun = false;
  let hasItalicRun = false;
  let hasNonItalicRun = false;

  const flushLine = () => {
    const lineBold = hasBoldRun && !hasNonBoldRun;
    const lineItalic = hasItalicRun && !hasNonItalicRun;
    blocks.push({
      id: `blk_${blocks.length + 1}`,
      kind: 'line',
      bold: lineBold,
      italic: lineItalic,
      segments: currentSegments.length > 0 ? currentSegments : [{ kind: 'text', text: '' }],
    });
    currentSegments = [];
    currentBold = false;
    currentItalic = false;
    hasBoldRun = false;
    hasNonBoldRun = false;
    hasItalicRun = false;
    hasNonItalicRun = false;
  };

  for (const r of runs) {
    if (r.type === 'newline') {
      flushLine();
      continue;
    }
    if (r.type === 'divider') {
      if (currentSegments.length > 0) flushLine();
      blocks.push({ id: `blk_${blocks.length + 1}`, kind: 'divider', segments: [] });
      continue;
    }
    if (r.bold) hasBoldRun = true;
    else if (r.type === 'variable' || r.text.trim()) hasNonBoldRun = true;
    if (r.italic) hasItalicRun = true;
    else if (r.type === 'variable' || r.text.trim()) hasNonItalicRun = true;
    currentBold = Boolean(r.bold);
    currentItalic = Boolean(r.italic);

    if (r.type === 'variable') {
      currentSegments.push({ kind: 'var', token: r.token });
    } else if (r.text) {
      const prev = currentSegments[currentSegments.length - 1];
      if (prev && prev.kind === 'text') {
        prev.text += r.text;
      } else {
        currentSegments.push({ kind: 'text', text: r.text });
      }
    }
  }
  if (currentSegments.length > 0 || blocks.length === 0) {
    flushLine();
  }
  void currentBold;
  void currentItalic;
  return blocks;
}

export function serializeLineBlocksToTelegramHtml(blocks: TelegramVisualLineBlock[]): string {
  const lines = blocks.map((b) => {
    if (b.kind === 'divider') return TELEGRAM_DIVIDER_LINE;
    const inner = b.segments
      .map((s) => (s.kind === 'var' ? `{{${s.token}}}` : escapeTelegramHtmlText(s.text)))
      .join('');
    if (!inner.trim()) return '';
    let out = inner;
    if (b.italic) out = `<i>${out}</i>`;
    if (b.bold) out = `<b>${out}</b>`;
    return out;
  });
  return lines.join('\n');
}

export function stripTelegramHtmlToPlainText(html: string): string {
  const runs = parseTelegramHtmlToRuns(html);
  return runs
    .map((r) => {
      if (r.type === 'newline') return '\n';
      if (r.type === 'divider') return TELEGRAM_DIVIDER_LINE;
      if (r.type === 'variable') return `[${r.labelBn}]`;
      return r.text;
    })
    .join('');
}

/**
 * Guard helper used in tests & UI assertions to guarantee ZERO raw HTML tags
 * or raw {{mustache}} braces leak into visible UI strings.
 */
export function hasRawHtmlOrMustache(text: string): boolean {
  return /<\/?(b|i|code|s|a|strong|em|u|pre)\b[^>]*>/i.test(text) || /\{\{[^}]+\}\}/.test(text);
}

// ---------------------------------------------------------------------------
// 3. REAL-ORDER TEMPLATE RENDERER (Exact arithmetic + missing-var detection)
// ---------------------------------------------------------------------------

export interface RenderedTelegramPreview {
  renderedHtml: string;
  visualRuns: TelegramVisualRun[];
  plainText: string;
  missingVariables: string[];
  isSyntheticSample: boolean;
  arithmeticSummary: {
    subtotal: number;
    delivery: number;
    discount: number;
    total: number;
    advance: number;
    due: number;
    reconciles: boolean;
  };
}

export function buildRealOrderVariableValues(
  order: Order | null | undefined,
  extra?: {
    siteName?: string;
    shopUrl?: string;
    largeOrderThreshold?: number;
    extraVars?: Record<string, string>;
  }
): {
  values: Record<string, string>;
  isSyntheticSample: boolean;
  arithmeticSummary: RenderedTelegramPreview['arithmeticSummary'];
} {
  const siteName = String(extra?.siteName || 'KenaX BD').trim() || 'KenaX BD';
  const shopUrl = String(extra?.shopUrl || 'https://kenaxbd.com').trim();
  const nowStr = new Date().toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' });
  const dateStr = new Date().toLocaleDateString('bn-BD', { timeZone: 'Asia/Dhaka' });
  const timeStr = new Date().toLocaleTimeString('bn-BD', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
  });

  if (!order) {
    // Synthetic sample with EXACT arithmetic: 1380 + 120 - 100 = 1400; advance 400 -> due 1000
    const subtotal = 1380;
    const delivery = 120;
    const discount = 100;
    const total = subtotal + delivery - discount;
    const advance = 400;
    const due = Math.max(0, total - advance);

    const sampleMap: Record<string, string> = {};
    for (const v of TELEGRAM_MASTER_VARIABLES) {
      sampleMap[v.token] = v.sampleValue;
    }
    sampleMap.siteName = siteName;
    sampleMap.shopUrl = shopUrl;
    sampleMap.subtotal = formatMoney(subtotal, true);
    sampleMap.deliveryCharge = formatMoney(delivery, true);
    sampleMap.discount = formatMoney(discount, true);
    sampleMap.discountAmount = formatMoney(discount, true);
    sampleMap.totalAmount = formatMoney(total, true);
    sampleMap.paidAmount = formatMoney(advance, true);
    sampleMap.advancePaid = formatMoney(advance, true);
    sampleMap.dueAmount = formatMoney(due, true);
    sampleMap.orderTime = nowStr;
    sampleMap.thresholdAmount = formatMoney(extra?.largeOrderThreshold || 5000, true);
    if (extra?.extraVars) {
      Object.assign(sampleMap, extra.extraVars);
    }

    return {
      values: sampleMap,
      isSyntheticSample: true,
      arithmeticSummary: {
        subtotal,
        delivery,
        discount,
        total,
        advance,
        due,
        reconciles: subtotal + delivery - discount === total && total - advance === due,
      },
    };
  }

  const fin = computeOrderFinancials(order);
  const canonicalStage = normalizeCanonicalStage(order.orderStatus);
  const stageLabel = STAGE_META[canonicalStage]?.labelBn || order.orderStatus || 'পেন্ডিং';

  const itemsList = Array.isArray(order.items) && order.items.length > 0
    ? order.items
        .map((it, idx) => {
          const qty = Number(it.quantity || 1);
          const price = Number(it.price || 0);
          const variant = it.selectedVariation ? ` (${it.selectedVariation})` : '';
          return `${toBanglaDigits(idx + 1)}. ${it.name}${variant} × ${toBanglaDigits(qty)} = ${formatMoney(price * qty, true)}`;
        })
        .join('\n')
    : 'পণ্যের তালিকা নেই';

  const addressParts = [
    order.fullAddress,
    order.area,
    order.upazila,
    order.district,
    order.division,
  ].filter((x) => typeof x === 'string' && x.trim().length > 0);

  const trackingInfo = order.courierName
    ? `${order.courierName}${order.trackingNumber || order.trackingId ? ` · ${order.trackingNumber || order.trackingId}` : ''}`
    : 'কুরিয়ার এখনো নির্ধারিত হয়নি';

  const values: Record<string, string> = {};
  for (const v of TELEGRAM_MASTER_VARIABLES) {
    values[v.token] = v.sampleValue;
  }

  const rawPhone = String(order.customerMobile || order.deliveryMobile || '').trim() || '—';
  const resolvedFullAddress =
    String(order.fullAddress || '').trim() || addressParts.join(', ') || '—';
  const formattedOrderTime = order.orderDate
    ? (() => {
        const d = new Date(order.orderDate);
        return Number.isNaN(d.getTime())
          ? String(order.orderDate)
          : d.toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' });
      })()
    : nowStr;

  Object.assign(values, {
    siteName,
    shopUrl,
    orderId: String(order.id || ''),
    customerName: String(order.customerName || 'কাস্টমার'),
    customerPhone: rawPhone,
    customerMobile: rawPhone,
    customerEmail: String(order.customerEmail || '—'),
    district: String(order.district || '—'),
    upazila: String(order.upazila || '—'),
    division: String(order.division || '—'),
    fullAddress: resolvedFullAddress,
    customerAddress: resolvedFullAddress === '—' ? 'ঠিকানা দেওয়া হয়নি' : resolvedFullAddress,
    itemsList,
    subtotal: formatMoney(fin.subtotal, true),
    deliveryCharge: formatMoney(fin.deliveryCharge, true),
    discount: formatMoney(fin.discount, true),
    discountAmount: formatMoney(fin.discount, true),
    totalAmount: formatMoney(fin.totalAmount, true),
    paidAmount: formatMoney(fin.paidAmount, true),
    advancePaid: formatMoney(fin.paidAmount, true),
    dueAmount: fin.dueAmount === 0 ? '৳০ (পরিশোধিত)' : formatMoney(fin.dueAmount, true),
    paymentMethod: String(order.paymentMethod || 'ক্যাশ অন ডেলিভারি'),
    orderStatus: stageLabel,
    statusMessage: `আপনার অর্ডার #${order.id} এখন "${stageLabel}" অবস্থায় আছে।`,
    trackingInfo,
    orderDate: formattedOrderTime,
    orderTime: formattedOrderTime,
    date: dateStr,
    time: timeStr,
    courierName: String(order.courierName || 'কুরিয়ার নির্ধারিত নয়'),
    customerIp: String(order.customerIp || 'অজানা'),
    thresholdAmount: formatMoney(extra?.largeOrderThreshold || 5000, true),
    productName: order.items?.[0]?.name || values.productName,
    price: order.items?.[0]?.price != null ? formatMoney(Number(order.items[0].price), true) : values.price,
  });

  if (extra?.extraVars) {
    Object.assign(values, extra.extraVars);
  }

  return {
    values,
    isSyntheticSample: false,
    arithmeticSummary: {
      subtotal: fin.subtotal,
      delivery: fin.deliveryCharge,
      discount: fin.discount,
      total: fin.totalAmount,
      advance: fin.paidAmount,
      due: fin.dueAmount,
      reconciles:
        fin.subtotal + fin.deliveryCharge - fin.discount === fin.totalAmount &&
        Math.max(0, fin.totalAmount - fin.paidAmount) === fin.dueAmount,
    },
  };
}

export function renderTelegramTemplateForOrder(
  templateHtml: string,
  order: Order | null | undefined,
  extra?: {
    siteName?: string;
    shopUrl?: string;
    largeOrderThreshold?: number;
    extraVars?: Record<string, string>;
  }
): RenderedTelegramPreview {
  const { values, isSyntheticSample, arithmeticSummary } = buildRealOrderVariableValues(order, extra);
  const missingSet = new Set<string>();

  const rawRenderedHtml = String(templateHtml || '').replace(
    /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g,
    (_m, token: string) => {
      const val = values[token];
      if (val === undefined || val === null || String(val).trim() === '') {
        missingSet.add(token);
        return `[মান নেই: ${getVariableLabelBn(token)}]`;
      }
      return escapeTelegramHtmlText(String(val));
    }
  );
  // Prevent duplicate currency prefixes (e.g., template `৳{{subtotal}}` + `৳১,৩৮০` -> `৳১,৩৮০`)
  const renderedHtml = rawRenderedHtml.replace(/৳\s*৳/g, '৳');

  const visualRuns = parseTelegramHtmlToRuns(renderedHtml);
  const plainText = stripTelegramHtmlToPlainText(renderedHtml);

  return {
    renderedHtml,
    visualRuns,
    plainText,
    missingVariables: Array.from(missingSet),
    isSyntheticSample,
    arithmeticSummary,
  };
}

// ---------------------------------------------------------------------------
// 4. 10 NEW OWNER-APPROVED DEFAULT TEMPLATES (added alongside 12 migrated)
// ---------------------------------------------------------------------------

export const NEW_TELEGRAM_TEMPLATES: Record<
  | 'low_stock_alert'
  | 'high_risk_fraud_order'
  | 'courier_dues_summary'
  | 'daily_sales_summary'
  | 'delivery_failed_alert'
  | 'bad_rating_review'
  | 'incomplete_order_alert'
  | 'chatbot_unanswered'
  | 'large_order_alert'
  | 'return_request_alert',
  TelegramTemplate
> = {
  low_stock_alert: {
    id: 'low_stock_alert',
    title: 'Low / Out of Stock Alert',
    banglaTitle: 'স্টক কমে গেছে / শেষ হয়ে গেছে',
    recipientType: 'admin',
    enabled: false,
    message: `📦 <b>স্টক সতর্কতা — {{siteName}}</b>\n${TELEGRAM_DIVIDER_LINE}\nপণ্য: <b>{{productName}}</b>\nক্যাটাগরি: {{category}}\nবর্তমান মজুদ: <b>{{stock}}</b>\nসময়: {{time}}\n${TELEGRAM_DIVIDER_LINE}\n<i>দ্রুত রিস্টক করার ব্যবস্থা নিন।</i>`,
    variables: ['siteName', 'productName', 'category', 'stock', 'time'],
  },
  high_risk_fraud_order: {
    id: 'high_risk_fraud_order',
    title: 'High-Risk Fraud Order Alert',
    banglaTitle: 'উচ্চ ঝুঁকির অর্ডার (ফ্রড চেক)',
    recipientType: 'super_admin',
    enabled: false,
    message: `🚨 <b>উচ্চ ঝুঁকির অর্ডার শনাক্ত হয়েছে</b>\n${TELEGRAM_DIVIDER_LINE}\nঅর্ডার নম্বর: <b>#{{orderId}}</b>\nকাস্টমার: {{customerName}} ({{customerPhone}})\nমোট টাকা: <b>{{totalAmount}}</b>\nঝুঁকির মাত্রা: <b>{{riskLevel}}</b> ({{riskScore}})\nকুরিয়ার রেকর্ড: {{courierRatio}}\nকারণ: {{reasons}}\n${TELEGRAM_DIVIDER_LINE}\n<i>কনফার্ম করার আগে কল করে নিশ্চিত হয়ে নিন।</i>`,
    variables: ['orderId', 'customerName', 'customerPhone', 'totalAmount', 'riskLevel', 'riskScore', 'courierRatio', 'reasons'],
  },
  courier_dues_summary: {
    id: 'courier_dues_summary',
    title: 'Courier Dues Summary',
    banglaTitle: 'কুরিয়ারের কাছে পাওনার হিসাব',
    recipientType: 'super_admin',
    enabled: false,
    message: `🚚 <b>কুরিয়ারের কাছে পাওনার সামারি</b>\n${TELEGRAM_DIVIDER_LINE}\nমোট পাওনা: <b>{{courierDuesTotal}}</b>\nবিস্তারিত:\n{{courierBreakdown}}\nতারিখ: {{date}}`,
    variables: ['courierDuesTotal', 'courierBreakdown', 'date'],
  },
  daily_sales_summary: {
    id: 'daily_sales_summary',
    title: 'Daily Sales Summary (Pinned)',
    banglaTitle: 'প্রতিদিনের বিক্রির হিসাব (পিন করা)',
    recipientType: 'super_admin',
    enabled: false,
    message: `📊 <b>আজকের বিক্রির চূড়ান্ত হিসাব — {{date}}</b>\n${TELEGRAM_DIVIDER_LINE}\nমোট অর্ডার: <b>{{todayOrdersCount}}</b>\nমোট বিক্রি: <b>{{todaySalesTotal}}</b>\nসফল ডেলিভারি: <b>{{todayDeliveredCount}}</b>\nকুরিয়ার পাওনা: {{courierDuesTotal}}\n${TELEGRAM_DIVIDER_LINE}\n<i>আসল অর্ডার ডেটা থেকে তৈরি · {{siteName}}</i>`,
    variables: ['date', 'todayOrdersCount', 'todaySalesTotal', 'todayDeliveredCount', 'courierDuesTotal', 'siteName'],
  },
  delivery_failed_alert: {
    id: 'delivery_failed_alert',
    title: 'Delivery Failed Alert',
    banglaTitle: 'ডেলিভারি ব্যর্থ অ্যালার্ট',
    recipientType: 'admin',
    enabled: false,
    message: `⚠️ <b>ডেলিভারি ব্যর্থ হয়েছে</b>\n${TELEGRAM_DIVIDER_LINE}\nঅর্ডার: <b>#{{orderId}}</b>\nকাস্টমার: {{customerName}} ({{customerPhone}})\nকুরিয়ার: {{courierName}}\nকারণ: {{failureReason}}\nমোট টাকা: {{totalAmount}}`,
    variables: ['orderId', 'customerName', 'customerPhone', 'courierName', 'failureReason', 'totalAmount'],
  },
  bad_rating_review: {
    id: 'bad_rating_review',
    title: 'Bad Rating Review Alert',
    banglaTitle: 'খারাপ রেটিং-এর রিভিউ',
    recipientType: 'admin',
    enabled: false,
    message: `⭐ <b>কম রেটিং-এর রিভিউ এসেছে</b>\n${TELEGRAM_DIVIDER_LINE}\nপণ্য: <b>{{productName}}</b>\nকাস্টমার: {{customerName}}\nরেটিং: <b>{{rating}}</b>\nমন্তব্য: {{reviewComment}}\nসময়: {{time}}`,
    variables: ['productName', 'customerName', 'rating', 'reviewComment', 'time'],
  },
  incomplete_order_alert: {
    id: 'incomplete_order_alert',
    title: 'Incomplete Order Alert',
    banglaTitle: 'অসম্পূর্ণ অর্ডার অ্যালার্ট',
    recipientType: 'admin',
    enabled: false,
    message: `🛒 <b>অসম্পূর্ণ অর্ডার শনাক্ত</b>\n${TELEGRAM_DIVIDER_LINE}\nকাস্টমার: {{customerName}} ({{customerPhone}})\nঠিকানা: {{customerAddress}}\nপণ্য:\n{{itemsList}}\nআনুমানিক মোট: <b>{{totalAmount}}</b>`,
    variables: ['customerName', 'customerPhone', 'customerAddress', 'itemsList', 'totalAmount'],
  },
  chatbot_unanswered: {
    id: 'chatbot_unanswered',
    title: 'ChatBot Unanswered Question',
    banglaTitle: 'চ্যাটবট উত্তর দিতে পারেনি',
    recipientType: 'staff',
    enabled: false,
    message: `💬 <b>চ্যাটবট উত্তর দিতে পারেনি — স্টাফ সহায়তা প্রয়োজন</b>\n${TELEGRAM_DIVIDER_LINE}\nকাস্টমার: {{customerName}} ({{customerPhone}})\nপ্রশ্ন: <i>{{customerQuestion}}</i>\nসময়: {{time}}`,
    variables: ['customerName', 'customerPhone', 'customerQuestion', 'time'],
  },
  large_order_alert: {
    id: 'large_order_alert',
    title: 'Large Order Alert',
    banglaTitle: 'বড় অর্ডার অ্যালার্ট (সীমার বেশি)',
    recipientType: 'super_admin',
    enabled: false,
    message: `💎 <b>বড় অর্ডার এসেছে! (সীমা {{thresholdAmount}}-এর বেশি)</b>\n${TELEGRAM_DIVIDER_LINE}\nঅর্ডার নম্বর: <b>#{{orderId}}</b>\nকাস্টমার: {{customerName}} ({{customerPhone}})\nপণ্য:\n{{itemsList}}\nমোট টাকা: <b>{{totalAmount}}</b> · বাকি: {{dueAmount}}\n${TELEGRAM_DIVIDER_LINE}\n<i>অগ্রাধিকার ভিত্তিতে যাচাই করুন।</i>`,
    variables: ['thresholdAmount', 'orderId', 'customerName', 'customerPhone', 'itemsList', 'totalAmount', 'dueAmount'],
  },
  return_request_alert: {
    id: 'return_request_alert',
    title: 'Return Request Alert',
    banglaTitle: 'রিটার্ন-এর আবেদন',
    recipientType: 'admin',
    enabled: false,
    message: `↩️ <b>নতুন রিটার্ন আবেদন এসেছে</b>\n${TELEGRAM_DIVIDER_LINE}\nঅর্ডার: <b>#{{orderId}}</b>\nকাস্টমার: {{customerName}} ({{customerPhone}})\nকারণ: {{returnReason}}\nমোট টাকা: {{totalAmount}}`,
    variables: ['orderId', 'customerName', 'customerPhone', 'returnReason', 'totalAmount'],
  },
};

// ---------------------------------------------------------------------------
// 5. ALL 28 TRIGGERS IN 5 HONEST GROUPS (18 Migrated + 10 New)
// ---------------------------------------------------------------------------

export interface TelegramTriggerDef {
  id: string;
  groupId: 'new_order' | 'customer_status' | 'staff_activity' | 'public_channel' | 'smart_alerts';
  labelBn: string;
  templateId: TelegramEventType;
  destinationNeed: 'super_admin' | 'admin' | 'staff' | 'customer' | 'channel';
  isNew?: boolean;
  isUrgent?: boolean;
  readEnabled: (s: TelegramBotSettings) => boolean;
  writeEnabled: (s: TelegramBotSettings, next: boolean) => TelegramBotSettings;
}

export interface TelegramTriggerGroupDef {
  id: 'new_order' | 'customer_status' | 'staff_activity' | 'public_channel' | 'smart_alerts';
  titleBn: string;
  routingKey: TelegramAlertGroupKey;
  triggers: TelegramTriggerDef[];
}

export const TELEGRAM_TRIGGER_GROUPS: TelegramTriggerGroupDef[] = [
  {
    id: 'new_order',
    titleBn: 'নতুন অর্ডার',
    routingKey: 'new_order',
    triggers: [
      {
        id: 'notifyAdminOnNewOrder',
        groupId: 'new_order',
        labelBn: 'অ্যাডমিন ও মালিককে নতুন অর্ডার অ্যালার্ট',
        templateId: 'admin_new_order',
        destinationNeed: 'admin',
        readEnabled: (s) => Boolean(s.notifyAdminOnNewOrder),
        writeEnabled: (s, next) => ({ ...s, notifyAdminOnNewOrder: next }),
      },
      {
        id: 'notifyStaffOnNewOrder',
        groupId: 'new_order',
        labelBn: 'স্টাফ / মডারেটরকে নতুন অর্ডার অ্যালার্ট',
        templateId: 'admin_new_order',
        destinationNeed: 'staff',
        readEnabled: (s) => Boolean(s.notifyStaffOnNewOrder),
        writeEnabled: (s, next) => ({ ...s, notifyStaffOnNewOrder: next }),
      },
      {
        id: 'notifyCustomerOnOrderPlaced',
        groupId: 'new_order',
        labelBn: 'কাস্টমারকে অর্ডার কনফার্মেশন',
        templateId: 'customer_order_placed',
        destinationNeed: 'customer',
        readEnabled: (s) => Boolean(s.notifyCustomerOnOrderPlaced),
        writeEnabled: (s, next) => ({ ...s, notifyCustomerOnOrderPlaced: next }),
      },
    ],
  },
  {
    id: 'customer_status',
    titleBn: 'কাস্টমার স্ট্যাটাস',
    routingKey: 'customer_status',
    triggers: [
      {
        id: 'status_confirmed',
        groupId: 'customer_status',
        labelBn: 'কনফার্মড (Confirmed)',
        templateId: 'customer_order_status_update',
        destinationNeed: 'customer',
        readEnabled: (s) => Boolean(s.notifyCustomerOnStatusUpdate && s.customerNotifyStatuses?.confirmed),
        writeEnabled: (s, next) => ({
          ...s,
          notifyCustomerOnStatusUpdate: next ? true : s.notifyCustomerOnStatusUpdate,
          customerNotifyStatuses: { ...s.customerNotifyStatuses, confirmed: next },
        }),
      },
      {
        id: 'status_processing',
        groupId: 'customer_status',
        labelBn: 'প্রসেসিং / প্যাকিং (Processing)',
        templateId: 'customer_order_status_update',
        destinationNeed: 'customer',
        readEnabled: (s) => Boolean(s.notifyCustomerOnStatusUpdate && s.customerNotifyStatuses?.processing),
        writeEnabled: (s, next) => ({
          ...s,
          notifyCustomerOnStatusUpdate: next ? true : s.notifyCustomerOnStatusUpdate,
          customerNotifyStatuses: { ...s.customerNotifyStatuses, processing: next },
        }),
      },
      {
        id: 'status_picked',
        groupId: 'customer_status',
        labelBn: 'পিকড / কুরিয়ারে প্রস্তুত (Picked)',
        templateId: 'customer_order_status_update',
        destinationNeed: 'customer',
        readEnabled: (s) => Boolean(s.notifyCustomerOnStatusUpdate && s.customerNotifyStatuses?.picked),
        writeEnabled: (s, next) => ({
          ...s,
          notifyCustomerOnStatusUpdate: next ? true : s.notifyCustomerOnStatusUpdate,
          customerNotifyStatuses: { ...s.customerNotifyStatuses, picked: next },
        }),
      },
      {
        id: 'status_shipped',
        groupId: 'customer_status',
        labelBn: 'শিপড / পথে আছে (Shipped)',
        templateId: 'customer_order_status_update',
        destinationNeed: 'customer',
        readEnabled: (s) => Boolean(s.notifyCustomerOnStatusUpdate && s.customerNotifyStatuses?.shipped),
        writeEnabled: (s, next) => ({
          ...s,
          notifyCustomerOnStatusUpdate: next ? true : s.notifyCustomerOnStatusUpdate,
          customerNotifyStatuses: { ...s.customerNotifyStatuses, shipped: next },
        }),
      },
      {
        id: 'status_delivered',
        groupId: 'customer_status',
        labelBn: 'ডেলিভার্ড (Delivered)',
        templateId: 'customer_order_delivered',
        destinationNeed: 'customer',
        readEnabled: (s) => Boolean(s.notifyCustomerOnStatusUpdate && s.customerNotifyStatuses?.delivered),
        writeEnabled: (s, next) => ({
          ...s,
          notifyCustomerOnStatusUpdate: next ? true : s.notifyCustomerOnStatusUpdate,
          customerNotifyStatuses: { ...s.customerNotifyStatuses, delivered: next },
        }),
      },
      {
        id: 'status_cancelled',
        groupId: 'customer_status',
        labelBn: 'ক্যানসেল্ড (Cancelled)',
        templateId: 'customer_order_status_update',
        destinationNeed: 'customer',
        readEnabled: (s) => Boolean(s.notifyCustomerOnStatusUpdate && s.customerNotifyStatuses?.cancelled),
        writeEnabled: (s, next) => ({
          ...s,
          notifyCustomerOnStatusUpdate: next ? true : s.notifyCustomerOnStatusUpdate,
          customerNotifyStatuses: { ...s.customerNotifyStatuses, cancelled: next },
        }),
      },
      {
        id: 'status_refunded',
        groupId: 'customer_status',
        labelBn: 'রিফান্ডেড (Refunded)',
        templateId: 'customer_order_status_update',
        destinationNeed: 'customer',
        readEnabled: (s) => Boolean(s.notifyCustomerOnStatusUpdate && s.customerNotifyStatuses?.refunded),
        writeEnabled: (s, next) => ({
          ...s,
          notifyCustomerOnStatusUpdate: next ? true : s.notifyCustomerOnStatusUpdate,
          customerNotifyStatuses: { ...s.customerNotifyStatuses, refunded: next },
        }),
      },
    ],
  },
  {
    id: 'staff_activity',
    titleBn: 'স্টাফ অ্যাক্টিভিটি',
    routingKey: 'staff_activity',
    triggers: [
      {
        id: 'notifySuperAdminOnStaffActivity',
        groupId: 'staff_activity',
        labelBn: 'স্টাফদের গুরুত্বপূর্ণ কাজের অ্যালার্ট',
        templateId: 'super_admin_staff_activity',
        destinationNeed: 'super_admin',
        readEnabled: (s) => Boolean(s.notifySuperAdminOnStaffActivity),
        writeEnabled: (s, next) => ({ ...s, notifySuperAdminOnStaffActivity: next }),
      },
      {
        id: 'notifyAdminOnUserRegister',
        groupId: 'staff_activity',
        labelBn: 'নতুন কাস্টমার রেজিস্ট্রেশন',
        templateId: 'admin_user_registered',
        destinationNeed: 'admin',
        readEnabled: (s) => Boolean(s.notifyAdminOnUserRegister),
        writeEnabled: (s, next) => ({ ...s, notifyAdminOnUserRegister: next }),
      },
      {
        id: 'notifySuperAdminOnProductCreated',
        groupId: 'staff_activity',
        labelBn: 'নতুন পণ্য যোগ করলে মালিককে অ্যালার্ট',
        templateId: 'super_admin_product_created',
        destinationNeed: 'super_admin',
        readEnabled: (s) => Boolean(s.notifySuperAdminOnProductCreated),
        writeEnabled: (s, next) => ({ ...s, notifySuperAdminOnProductCreated: next }),
      },
      {
        id: 'notifySuperAdminOnDiscountCreated',
        groupId: 'staff_activity',
        labelBn: 'নতুন ডিসকাউন্ট তৈরি হলে মালিককে অ্যালার্ট',
        templateId: 'super_admin_discount_coupon_activity',
        destinationNeed: 'super_admin',
        readEnabled: (s) => Boolean(s.notifySuperAdminOnDiscountCreated),
        writeEnabled: (s, next) => ({ ...s, notifySuperAdminOnDiscountCreated: next }),
      },
      {
        id: 'notifySuperAdminOnCouponCreated',
        groupId: 'staff_activity',
        labelBn: 'নতুন কুপন তৈরি হলে মালিককে অ্যালার্ট',
        templateId: 'super_admin_discount_coupon_activity',
        destinationNeed: 'super_admin',
        readEnabled: (s) => Boolean(s.notifySuperAdminOnCouponCreated),
        writeEnabled: (s, next) => ({ ...s, notifySuperAdminOnCouponCreated: next }),
      },
    ],
  },
  {
    id: 'public_channel',
    titleBn: 'পাবলিক চ্যানেল',
    routingKey: 'public_channel',
    triggers: [
      {
        id: 'postNewProductsToChannel',
        groupId: 'public_channel',
        labelBn: 'নতুন পণ্য চ্যানেলে পোস্ট',
        templateId: 'channel_new_product',
        destinationNeed: 'channel',
        readEnabled: (s) => Boolean(s.postNewProductsToChannel),
        writeEnabled: (s, next) => ({ ...s, postNewProductsToChannel: next }),
      },
      {
        id: 'postDiscountsToChannel',
        groupId: 'public_channel',
        labelBn: 'নতুন ডিসকাউন্ট অফার চ্যানেলে পোস্ট',
        templateId: 'channel_discount_alert',
        destinationNeed: 'channel',
        readEnabled: (s) => Boolean(s.postDiscountsToChannel),
        writeEnabled: (s, next) => ({ ...s, postDiscountsToChannel: next }),
      },
      {
        id: 'postCouponsToChannel',
        groupId: 'public_channel',
        labelBn: 'নতুন কুপন কোড চ্যানেলে পোস্ট',
        templateId: 'channel_coupon_alert',
        destinationNeed: 'channel',
        readEnabled: (s) => Boolean(s.postCouponsToChannel),
        writeEnabled: (s, next) => ({ ...s, postCouponsToChannel: next }),
      },
    ],
  },
  {
    id: 'smart_alerts',
    titleBn: 'স্মার্ট ও নতুন অ্যালার্ট',
    routingKey: 'smart_alerts',
    triggers: [
      {
        id: 'notifyLowStockAlert',
        groupId: 'smart_alerts',
        labelBn: 'স্টক কমে গেলে / শেষ হলে',
        templateId: 'low_stock_alert',
        destinationNeed: 'admin',
        isNew: true,
        readEnabled: (s) => Boolean(s.notifyLowStockAlert),
        writeEnabled: (s, next) => ({ ...s, notifyLowStockAlert: next }),
      },
      {
        id: 'notifyHighRiskFraudOrder',
        groupId: 'smart_alerts',
        labelBn: 'উচ্চ ঝুঁকির অর্ডার (ফ্রড চেক)',
        templateId: 'high_risk_fraud_order',
        destinationNeed: 'super_admin',
        isNew: true,
        isUrgent: true,
        readEnabled: (s) => Boolean(s.notifyHighRiskFraudOrder),
        writeEnabled: (s, next) => ({ ...s, notifyHighRiskFraudOrder: next }),
      },
      {
        id: 'notifyCourierDuesSummary',
        groupId: 'smart_alerts',
        labelBn: 'কুরিয়ারের কাছে পাওনার সামারি',
        templateId: 'courier_dues_summary',
        destinationNeed: 'super_admin',
        isNew: true,
        readEnabled: (s) => Boolean(s.notifyCourierDuesSummary),
        writeEnabled: (s, next) => ({ ...s, notifyCourierDuesSummary: next }),
      },
      {
        id: 'notifyDailySalesSummary',
        groupId: 'smart_alerts',
        labelBn: 'প্রতিদিন নির্দিষ্ট সময়ে আজকের বিক্রির সামারি (পিন করা)',
        templateId: 'daily_sales_summary',
        destinationNeed: 'super_admin',
        isNew: true,
        readEnabled: (s) => Boolean(s.notifyDailySalesSummary),
        writeEnabled: (s, next) => ({ ...s, notifyDailySalesSummary: next }),
      },
      {
        id: 'notifyDeliveryFailedAlert',
        groupId: 'smart_alerts',
        labelBn: 'ডেলিভারি ব্যর্থ',
        templateId: 'delivery_failed_alert',
        destinationNeed: 'admin',
        isNew: true,
        isUrgent: true,
        readEnabled: (s) => Boolean(s.notifyDeliveryFailedAlert),
        writeEnabled: (s, next) => ({ ...s, notifyDeliveryFailedAlert: next }),
      },
      {
        id: 'notifyBadRatingReview',
        groupId: 'smart_alerts',
        labelBn: 'খারাপ রেটিং-এর রিভিউ',
        templateId: 'bad_rating_review',
        destinationNeed: 'admin',
        isNew: true,
        readEnabled: (s) => Boolean(s.notifyBadRatingReview),
        writeEnabled: (s, next) => ({ ...s, notifyBadRatingReview: next }),
      },
      {
        id: 'notifyIncompleteOrderAlert',
        groupId: 'smart_alerts',
        labelBn: 'অসম্পূর্ণ অর্ডার (Incomplete Order)',
        templateId: 'incomplete_order_alert',
        destinationNeed: 'admin',
        isNew: true,
        readEnabled: (s) => Boolean(s.notifyIncompleteOrderAlert),
        writeEnabled: (s, next) => ({ ...s, notifyIncompleteOrderAlert: next }),
      },
      {
        id: 'notifyChatbotUnanswered',
        groupId: 'smart_alerts',
        labelBn: 'চ্যাটবট উত্তর দিতে পারেনি',
        templateId: 'chatbot_unanswered',
        destinationNeed: 'staff',
        isNew: true,
        readEnabled: (s) => Boolean(s.notifyChatbotUnanswered),
        writeEnabled: (s, next) => ({ ...s, notifyChatbotUnanswered: next }),
      },
      {
        id: 'notifyLargeOrderAlert',
        groupId: 'smart_alerts',
        labelBn: 'বড় অর্ডার (মালিকের নির্ধারিত সীমার বেশি)',
        templateId: 'large_order_alert',
        destinationNeed: 'super_admin',
        isNew: true,
        isUrgent: true,
        readEnabled: (s) => Boolean(s.notifyLargeOrderAlert),
        writeEnabled: (s, next) => ({ ...s, notifyLargeOrderAlert: next }),
      },
      {
        id: 'notifyReturnRequestAlert',
        groupId: 'smart_alerts',
        labelBn: 'রিটার্ন-এর আবেদন',
        templateId: 'return_request_alert',
        destinationNeed: 'admin',
        isNew: true,
        readEnabled: (s) => Boolean(s.notifyReturnRequestAlert),
        writeEnabled: (s, next) => ({ ...s, notifyReturnRequestAlert: next }),
      },
    ],
  },
];

export interface TelegramIntegrationDestinations {
  connected: boolean;
  botUsername?: string;
  superAdminChatId?: string;
  adminChatIds: string[];
  moderatorChatIds: string[];
  channelId?: string;
}

export function parseChatIdList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v || '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Returns an honest Bangla warning if a trigger's required destination chat/channel
 * is not configured in the Integration tab; null when destination is ready.
 */
export function getTriggerDestinationWarningBn(
  trigger: TelegramTriggerDef,
  dest: TelegramIntegrationDestinations
): string | null {
  if (!dest.connected) {
    return 'Integration ট্যাবে Telegram সংযুক্ত নয় — এখন পাঠানো হবে না';
  }
  if (trigger.destinationNeed === 'super_admin' && !dest.superAdminChatId) {
    return 'Integration ট্যাবে মালিকের Chat ID বসানো নেই — এই অ্যালার্ট পাঠানো যাবে না';
  }
  if (
    trigger.destinationNeed === 'admin' &&
    !dest.superAdminChatId &&
    dest.adminChatIds.length === 0
  ) {
    return 'Integration ট্যাবে কোনো Admin/মালিক Chat ID বসানো নেই';
  }
  if (
    trigger.destinationNeed === 'staff' &&
    dest.moderatorChatIds.length === 0 &&
    dest.adminChatIds.length === 0
  ) {
    return 'Integration ট্যাবে কোনো Staff/Moderator Chat ID বসানো নেই';
  }
  if (trigger.destinationNeed === 'channel' && !dest.channelId) {
    return 'Integration ট্যাবে Public Channel ID বসানো নেই — চ্যানেলে পোস্ট যাবে না';
  }
  if (trigger.destinationNeed === 'customer') {
    return null; // Goes to customer's own linked Telegram Chat ID when available
  }
  return null;
}

export function getGroupActiveCounts(settings: TelegramBotSettings): Array<{
  groupId: TelegramTriggerGroupDef['id'];
  titleBn: string;
  active: number;
  total: number;
  labelBn: string;
}> {
  return TELEGRAM_TRIGGER_GROUPS.map((g) => {
    const active = g.triggers.filter((t) => t.readEnabled(settings)).length;
    const total = g.triggers.length;
    return {
      groupId: g.id,
      titleBn: g.titleBn,
      active,
      total,
      labelBn: `${g.titleBn} ${toBanglaDigits(active)}/${toBanglaDigits(total)}`,
    };
  });
}

// ---------------------------------------------------------------------------
// 6. ROUND-2 & ROUND-3 ENGINES: Routing, Quiet Hours, Retry, Briefing, Photo
// ---------------------------------------------------------------------------

export const URGENT_TELEGRAM_EVENTS = new Set<TelegramEventType>([
  'high_risk_fraud_order',
  'large_order_alert',
  'delivery_failed_alert',
  'admin_fake_order_alert',
]);

export function isUrgentTelegramEvent(eventType: TelegramEventType): boolean {
  return URGENT_TELEGRAM_EVENTS.has(eventType);
}

export function getEventRoutingGroup(eventType: TelegramEventType): TelegramAlertGroupKey {
  switch (eventType) {
    case 'admin_new_order':
    case 'large_order_alert':
    case 'incomplete_order_alert':
      return 'new_order';
    case 'customer_order_placed':
    case 'customer_order_status_update':
    case 'customer_order_delivered':
      return 'customer_status';
    case 'super_admin_staff_activity':
    case 'admin_user_registered':
    case 'super_admin_product_created':
    case 'super_admin_discount_coupon_activity':
      return 'staff_activity';
    case 'channel_new_product':
    case 'channel_discount_alert':
    case 'channel_coupon_alert':
      return 'public_channel';
    case 'daily_sales_summary':
    case 'courier_dues_summary':
      return 'finance_summary';
    case 'low_stock_alert':
    case 'delivery_failed_alert':
    case 'return_request_alert':
      return 'stock_ops';
    default:
      return 'smart_alerts';
  }
}

export function resolveTargetChatsForEvent(
  eventType: TelegramEventType,
  settings: TelegramBotSettings,
  dest: TelegramIntegrationDestinations
): string[] {
  const routingGroup = getEventRoutingGroup(eventType);
  if (routingGroup === 'public_channel') {
    return dest.channelId ? [dest.channelId] : [];
  }

  const candidateSet = new Set<string>();
  const needsSuperOnly =
    eventType === 'super_admin_staff_activity' ||
    eventType === 'super_admin_product_created' ||
    eventType === 'super_admin_discount_coupon_activity' ||
    eventType === 'daily_sales_summary' ||
    eventType === 'courier_dues_summary' ||
    eventType === 'large_order_alert' ||
    eventType === 'high_risk_fraud_order' ||
    eventType === 'admin_fake_order_alert';

  if (dest.superAdminChatId) candidateSet.add(dest.superAdminChatId);
  if (!needsSuperOnly) {
    dest.adminChatIds.forEach((id) => candidateSet.add(id));
    if (eventType === 'admin_new_order' || eventType === 'chatbot_unanswered' || eventType === 'low_stock_alert') {
      dest.moderatorChatIds.forEach((id) => candidateSet.add(id));
    }
  }

  const routing = settings.chatRouting || {};
  const result: string[] = [];
  for (const chatId of candidateSet) {
    const allowedGroups = routing[chatId];
    // If no custom per-chat filter is set for this chat, receive its default events
    if (!Array.isArray(allowedGroups) || allowedGroups.length === 0) {
      result.push(chatId);
    } else if (allowedGroups.includes(routingGroup)) {
      result.push(chatId);
    }
  }
  return result;
}

export function isWithinQuietHours(
  now: Date,
  quietHours?: { enabled: boolean; startHour: string; endHour: string }
): boolean {
  if (!quietHours || !quietHours.enabled) return false;
  const parseHHMM = (s: string, fallback: number): number => {
    const [h, m] = String(s || '').split(':').map((n) => Number(n));
    if (!Number.isFinite(h)) return fallback;
    return ((h % 24) + 24) % 24 * 60 + (Number.isFinite(m) ? Math.max(0, Math.min(59, m)) : 0);
  };
  const startMin = parseHHMM(quietHours.startHour, 23 * 60);
  const endMin = parseHHMM(quietHours.endHour, 8 * 60);
  const currentMin = now.getHours() * 60 + now.getMinutes();
  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return currentMin >= startMin && currentMin < endMin;
  }
  // Overnight window (e.g. 23:00 -> 08:00)
  return currentMin >= startMin || currentMin < endMin;
}

export function shouldHoldForQuietHours(
  eventType: TelegramEventType,
  now: Date,
  quietHours?: { enabled: boolean; startHour: string; endHour: string }
): boolean {
  if (isUrgentTelegramEvent(eventType)) return false;
  return isWithinQuietHours(now, quietHours);
}

export function computeRetryBackoffMs(attemptNumber: number): number {
  // Exponential backoff: attempt 1 -> 2m, attempt 2 -> 10m, attempt 3+ -> 30m
  if (attemptNumber <= 1) return 2 * 60 * 1000;
  if (attemptNumber === 2) return 10 * 60 * 1000;
  return 30 * 60 * 1000;
}

export function maskTelegramDestination(chatId: string): string {
  const clean = String(chatId || '').trim();
  if (!clean) return '—';
  if (clean.startsWith('@')) {
    return clean.length <= 5 ? clean : `${clean.slice(0, 4)}•••${clean.slice(-2)}`;
  }
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

export function buildNewOrderPhotoDispatchPayload(
  order: Order,
  renderedHtml: string,
  sendProductPhotoEnabled: boolean
): { method: 'sendPhoto'; photoUrl: string; caption: string } | { method: 'sendMessage'; text: string } {
  if (sendProductPhotoEnabled && Array.isArray(order.items)) {
    const firstImg = order.items
      .map((it) => String(it.image || '').trim())
      .find((url) => /^https?:\/\//i.test(url));
    if (firstImg) {
      return {
        method: 'sendPhoto',
        photoUrl: firstImg,
        caption: renderedHtml.slice(0, 1020),
      };
    }
  }
  return {
    method: 'sendMessage',
    text: renderedHtml,
  };
}

export function buildMorningBriefingMessage(params: {
  orders: Order[];
  products: Product[];
  courierDuesTotal: number;
  siteName?: string;
  now?: Date;
}): {
  html: string;
  yesterdaySalesTotal: number;
  yesterdayOrdersCount: number;
  pendingCount: number;
  lowStockCount: number;
  courierDuesTotal: number;
} {
  const now = params.now || new Date();
  const siteName = params.siteName || 'KenaX BD';
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;

  const yesterdayOrders = params.orders.filter((o) => {
    const ts = new Date(o.createdAt || o.orderDate || 0).getTime();
    if (!Number.isFinite(ts)) return false;
    const stage = normalizeCanonicalStage(o.orderStatus);
    return ts >= startOfYesterday && ts < startOfToday && stage !== 'Cancelled';
  });
  const yesterdaySalesTotal = yesterdayOrders.reduce(
    (sum, o) => sum + computeOrderFinancials(o).totalAmount,
    0
  );

  const pendingOrders = params.orders.filter(
    (o) => normalizeCanonicalStage(o.orderStatus) === 'Pending'
  );
  const pendingLines = pendingOrders.slice(0, 8).map((o) => {
    const age = computeOrderAgeInfo(o, now.getTime());
    const fin = computeOrderFinancials(o);
    return `• #${o.id} — ${escapeTelegramHtmlText(o.customerName)} (${formatMoney(fin.totalAmount, true)} · ${age.labelBn})`;
  });

  const lowStockProducts = params.products.filter((p) => {
    const stock = Number((p as any).stock ?? (p as any).quantity ?? 0);
    return Number.isFinite(stock) && stock <= 5;
  });
  const lowStockLines = lowStockProducts.slice(0, 8).map((p) => {
    const stock = Number((p as any).stock ?? (p as any).quantity ?? 0);
    return `• ${escapeTelegramHtmlText(p.name)} — ${toBanglaDigits(stock)} পিস`;
  });

  const dateLabel = now.toLocaleDateString('bn-BD', { timeZone: 'Asia/Dhaka' });
  const lines: string[] = [
    `☀️ <b>সকালের ব্রিফিং — ${escapeTelegramHtmlText(siteName)} (${dateLabel})</b>`,
    TELEGRAM_DIVIDER_LINE,
    `📈 <b>গতকালের বিক্রি:</b> ${formatMoney(yesterdaySalesTotal, true)} (${toBanglaDigits(yesterdayOrders.length)}টি অর্ডার)`,
    `⏳ <b>আজকের Pending অর্ডার:</b> ${toBanglaDigits(pendingOrders.length)}টি`,
    ...(pendingLines.length > 0 ? pendingLines : ['• কোনো Pending অর্ডার নেই']),
    `📦 <b>স্টক কম পণ্য (≤৫):</b> ${toBanglaDigits(lowStockProducts.length)}টি`,
    ...(lowStockLines.length > 0 ? lowStockLines : ['• সব পণ্যের স্টক স্বাভাবিক আছে']),
    `🚚 <b>কুরিয়ারের কাছে পাওনা:</b> ${formatMoney(params.courierDuesTotal || 0, true)}`,
  ];

  return {
    html: lines.join('\n'),
    yesterdaySalesTotal,
    yesterdayOrdersCount: yesterdayOrders.length,
    pendingCount: pendingOrders.length,
    lowStockCount: lowStockProducts.length,
    courierDuesTotal: params.courierDuesTotal || 0,
  };
}

// ---------------------------------------------------------------------------
// 7. TELEGRAM PERMISSIONS (ALL OFF BY DEFAULT) + REAL ROLE INTERSECTION
// ---------------------------------------------------------------------------

export const DEFAULT_TELEGRAM_PERMISSIONS: TelegramPermissionsConfig = {
  viewOrders: false,
  viewTodaySales: false,
  viewStock: false,
  statusConfirm: false,
  statusPacked: false,
  statusShipped: false,
  statusDeliveredPayment: false,
  statusCancel: false,
  channelBroadcast: false,
  testSend: false,
};

export interface TelegramPermissionGroupDef {
  id: 'view' | 'status' | 'send';
  titleBn: string;
  items: Array<{
    key: TelegramPermissionKey;
    labelBn: string;
    enforcedByBn: string;
  }>;
}

export const TELEGRAM_PERMISSION_GROUPS: TelegramPermissionGroupDef[] = [
  {
    id: 'view',
    titleBn: 'দেখা',
    items: [
      { key: 'viewOrders', labelBn: 'অর্ডার খোঁজা ও দেখা', enforcedByBn: 'Telegram Webhook · অর্ডার নম্বর ও Pending তালিকা' },
      { key: 'viewTodaySales', labelBn: 'আজকের হিসাব দেখা', enforcedByBn: 'Telegram Webhook · [আজকের হিসাব] বাটন' },
      { key: 'viewStock', labelBn: 'স্টক দেখা', enforcedByBn: 'Telegram Webhook · [Stock কম] বাটন' },
    ],
  },
  {
    id: 'status',
    titleBn: 'কাজ — স্ট্যাটাস বদলানো',
    items: [
      { key: 'statusConfirm', labelBn: 'কনফার্ম (Confirm)', enforcedByBn: 'Telegram Webhook · Pending → Confirmed' },
      { key: 'statusPacked', labelBn: 'প্যাকড (Packed)', enforcedByBn: 'Telegram Webhook · Confirmed → Packed' },
      { key: 'statusShipped', labelBn: 'শিপড (Shipped)', enforcedByBn: 'Telegram Webhook · Packed → Shipped' },
      { key: 'statusDeliveredPayment', labelBn: 'ডেলিভার্ড + টাকা (Delivered)', enforcedByBn: 'Telegram Webhook · Shipped → Delivered' },
      { key: 'statusCancel', labelBn: 'ক্যানসেল (Cancel)', enforcedByBn: 'Telegram Webhook · Shipped-এর আগে ক্যানসেল' },
    ],
  },
  {
    id: 'send',
    titleBn: 'পাঠানো',
    items: [
      { key: 'channelBroadcast', labelBn: 'চ্যানেল ব্রডকাস্ট', enforcedByBn: 'Server API · ব্রডকাস্ট ড্রাফট ও পোস্ট' },
      { key: 'testSend', labelBn: 'টেস্ট সেন্ড', enforcedByBn: 'Server API · লাইভ টেস্ট ডিসপ্যাচ' },
    ],
  },
];

const ROLE_ALLOWED_TELEGRAM_ACTIONS: Record<string, Set<TelegramPermissionKey>> = {
  super_admin: new Set<TelegramPermissionKey>([
    'viewOrders',
    'viewTodaySales',
    'viewStock',
    'statusConfirm',
    'statusPacked',
    'statusShipped',
    'statusDeliveredPayment',
    'statusCancel',
    'channelBroadcast',
    'testSend',
  ]),
  admin: new Set<TelegramPermissionKey>([
    'viewOrders',
    'viewTodaySales',
    'viewStock',
    'statusConfirm',
    'statusPacked',
    'statusShipped',
    'statusDeliveredPayment',
    'statusCancel',
    'channelBroadcast',
    'testSend',
  ]),
  manager: new Set<TelegramPermissionKey>([
    'viewOrders',
    'viewTodaySales',
    'viewStock',
    'statusConfirm',
    'statusPacked',
    'statusShipped',
    'statusDeliveredPayment',
    'statusCancel',
  ]),
  moderator: new Set<TelegramPermissionKey>([
    'viewOrders',
    'viewStock',
    'statusConfirm',
    'statusPacked',
    'statusShipped',
  ]),
  staff: new Set<TelegramPermissionKey>([
    'viewOrders',
    'viewStock',
    'statusConfirm',
    'statusPacked',
  ]),
  content_writer: new Set<TelegramPermissionKey>(['viewStock']),
  advertiser: new Set<TelegramPermissionKey>(['viewTodaySales']),
  dealer: new Set<TelegramPermissionKey>([]),
  user: new Set<TelegramPermissionKey>([]),
};

export function checkTelegramPermissionIntersection(params: {
  staffRole: UserRole;
  telegramPermissions: TelegramPermissionsConfig;
  action: TelegramPermissionKey;
}): { allowed: boolean; reasonBn?: string } {
  // 1. Check Telegram Permissions toggle FIRST (strict — even for admin/staff!)
  if (!params.telegramPermissions[params.action]) {
    return {
      allowed: false,
      reasonBn: 'Permissions ট্যাবে টেলিগ্রামের এই কাজের অনুমতি বন্ধ আছে।',
    };
  }
  // 2. Intersect with staff member's actual role permissions — Telegram can NEVER grant more than role allows!
  const roleSet = ROLE_ALLOWED_TELEGRAM_ACTIONS[params.staffRole] || new Set<TelegramPermissionKey>();
  if (!roleSet.has(params.action)) {
    return {
      allowed: false,
      reasonBn: `আপনার বর্তমান পদবির (${params.staffRole}) এই কাজ করার অনুমতি নেই।`,
    };
  }
  return { allowed: true };
}

export function mapStageToTelegramPermissionKey(stage: CanonicalOrderStage): TelegramPermissionKey | null {
  switch (stage) {
    case 'Confirmed':
      return 'statusConfirm';
    case 'Packed':
      return 'statusPacked';
    case 'Shipped':
      return 'statusShipped';
    case 'Delivered':
      return 'statusDeliveredPayment';
    case 'Cancelled':
      return 'statusCancel';
    default:
      return null;
  }
}

export interface TelegramInlineActionButton {
  text: string;
  callback_data: string;
  targetStage: CanonicalOrderStage;
}

/**
 * Computes ONLY the valid forward-only inline action buttons for an order,
 * strictly enforcing Order Status Machine + Telegram Permissions ∩ Staff Role.
 * NEVER includes courier booking buttons!
 */
export function buildTelegramOrderInlineButtons(
  order: Order,
  staff: TelegramStaffChatLink,
  tgPermissions: TelegramPermissionsConfig
): TelegramInlineActionButton[] {
  const canCancelByRole = checkTelegramPermissionIntersection({
    staffRole: staff.staffRole,
    telegramPermissions: tgPermissions,
    action: 'statusCancel',
  }).allowed;

  const allowedNext = getAllowedOrderTransitions(order, {
    role: staff.staffRole,
    canChangeStatus: true,
    canCancelOrder: canCancelByRole,
    isSuperAdmin: staff.staffRole === 'super_admin',
  });
  const buttons: TelegramInlineActionButton[] = [];

  for (const move of allowedNext) {
    if (move.disabled) continue;
    const stage = move.targetStage;
    const permKey = mapStageToTelegramPermissionKey(stage);
    if (!permKey) continue;
    const check = checkTelegramPermissionIntersection({
      staffRole: staff.staffRole,
      telegramPermissions: tgPermissions,
      action: permKey,
    });
    if (!check.allowed) continue;

    const label =
      stage === 'Confirmed'
        ? '✅ কনফার্ম করুন'
        : stage === 'Packed'
          ? '📦 প্যাকড করুন'
          : stage === 'Shipped'
            ? '🚚 শিপড করুন'
            : stage === 'Delivered'
              ? '🏁 ডেলিভার্ড + টাকা'
              : '❌ ক্যানসেল করুন';

    buttons.push({
      text: label,
      callback_data: `ord:${order.id}:${stage}`,
      targetStage: stage,
    });
  }
  return buttons;
}

export function buildTelegramOrderLookupSummaryHtml(order: Order): string {
  const fin = computeOrderFinancials(order);
  const stage = normalizeCanonicalStage(order.orderStatus);
  const stageLabel = STAGE_META[stage]?.labelBn || order.orderStatus;
  const age = computeOrderAgeInfo(order);
  const itemsText = (order.items || [])
    .slice(0, 5)
    .map((it) => `• ${escapeTelegramHtmlText(it.name)} × ${toBanglaDigits(it.quantity || 1)}`)
    .join('\n');

  return [
    `🧾 <b>অর্ডার #${escapeTelegramHtmlText(order.id)}</b>`,
    TELEGRAM_DIVIDER_LINE,
    `স্ট্যাটাস: <b>${escapeTelegramHtmlText(stageLabel)}</b> (${age.labelBn})`,
    `কাস্টমার: ${escapeTelegramHtmlText(order.customerName)} (${escapeTelegramHtmlText(order.customerMobile || '')})`,
    `মোট: <b>${formatMoney(fin.totalAmount, true)}</b> · অগ্রিম: ${formatMoney(fin.paidAmount, true)} · বাকি: <b>${formatMoney(fin.dueAmount, true)}</b>`,
    itemsText ? `পণ্য:\n${itemsText}` : '',
    stage === 'Delivered'
      ? '\n🔒 <i>ডেলিভার্ড অর্ডার লক করা আছে।</i>'
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function evaluateTelegramOrderTransition(params: {
  order: Order;
  targetStage: CanonicalOrderStage;
  staff: TelegramStaffChatLink;
  telegramPermissions: TelegramPermissionsConfig;
  cancelReason?: string;
  isUndo?: boolean;
}): {
  allowed: boolean;
  errorBn?: string;
  nextStatus?: CanonicalOrderStage;
  timelineEntry?: {
    id: string;
    timestamp: string;
    fromStage: string;
    toStage: string;
    actorName: string;
    actorRole: UserRole;
    sourceLabel: string;
    note?: string;
  };
  activityDetailsBn?: string;
} {
  const isSuperAdmin = params.staff.staffRole === 'super_admin';

  if (params.isUndo) {
    if (!isSuperAdmin) {
      return {
        allowed: false,
        errorBn: 'শুধুমাত্র Super Admin (মালিক) "ফিরিয়ে নিন" ব্যবহার করতে পারবেন।',
      };
    }
    const validation = validateOrderStatusTransition(params.order, params.targetStage as any, {
      isSuperAdmin: true,
      isCorrectionOverride: true,
      note: 'Telegram ভুল সংশোধন',
    });
    if (!validation.allowed) {
      return { allowed: false, errorBn: validation.reasonBn || 'স্ট্যাটাস ফেরানো যায়নি।' };
    }
    const nowIso = new Date().toISOString();
    const sourceLabel = `Telegram থেকে · ${params.staff.staffName}`;
    return {
      allowed: true,
      nextStatus: params.targetStage,
      timelineEntry: {
        id: `tl_tg_undo_${Date.now()}`,
        timestamp: nowIso,
        fromStage: normalizeCanonicalStage(params.order.orderStatus),
        toStage: params.targetStage,
        actorName: sourceLabel,
        actorRole: params.staff.staffRole,
        sourceLabel,
        note: 'Telegram ভুল সংশোধন',
      },
      activityDetailsBn: `${sourceLabel} — অর্ডার #${params.order.id} ভুল সংশোধন (${params.order.orderStatus} → ${params.targetStage})`,
    };
  }

  const permKey = mapStageToTelegramPermissionKey(params.targetStage);
  if (!permKey) {
    return { allowed: false, errorBn: 'এই স্ট্যাটাস পরিবর্তন টেলিগ্রাম থেকে সমর্থিত নয়।' };
  }

  const permCheck = checkTelegramPermissionIntersection({
    staffRole: params.staff.staffRole,
    telegramPermissions: params.telegramPermissions,
    action: permKey,
  });
  if (!permCheck.allowed) {
    return { allowed: false, errorBn: permCheck.reasonBn };
  }

  const validation = validateOrderStatusTransition(params.order, params.targetStage as any, {
    isSuperAdmin: false, // Telegram normal buttons ALWAYS obey forward-only + Delivered lock!
    note: params.cancelReason || '',
    canCancelOrder: permKey === 'statusCancel' ? true : undefined,
  });
  if (!validation.allowed) {
    return { allowed: false, errorBn: validation.reasonBn || 'এই স্ট্যাটাস পরিবর্তন বৈধ নয়।' };
  }

  const nowIso = new Date().toISOString();
  const sourceLabel = `Telegram থেকে · ${params.staff.staffName}`;
  return {
    allowed: true,
    nextStatus: params.targetStage,
    timelineEntry: {
      id: `tl_tg_${Date.now()}`,
      timestamp: nowIso,
      fromStage: normalizeCanonicalStage(params.order.orderStatus),
      toStage: params.targetStage,
      actorName: sourceLabel,
      actorRole: params.staff.staffRole,
      sourceLabel,
      note: params.cancelReason ? `কারণ: ${params.cancelReason}` : undefined,
    },
    activityDetailsBn: `${sourceLabel} — অর্ডার #${params.order.id} স্ট্যাটাস পরিবর্তন (${params.order.orderStatus} → ${params.targetStage})`,
  };
}

export const TELEGRAM_PERMANENT_MENU_BUTTONS = [
  ['আজকের হিসাব', 'Pending তালিকা'],
  ['Stock কম'],
];

// ---------------------------------------------------------------------------
// 8. DISPATCH LOG FIGURES (Strictly excludes isTest from production totals!)
// ---------------------------------------------------------------------------

export interface TelegramLogFigures {
  totalDispatches: number;
  successCount: number;
  failedCount: number;
  queuedCount: number;
  testCount: number;
  lastDispatchAt: string | null;
}

export function computeTelegramLogFigures(logs: TelegramLog[]): TelegramLogFigures {
  let totalDispatches = 0;
  let successCount = 0;
  let failedCount = 0;
  let queuedCount = 0;
  let testCount = 0;
  let lastDispatchAt: string | null = null;

  for (const log of logs) {
    if (log.isTest) {
      testCount++;
      continue;
    }
    totalDispatches++;
    if (log.status === 'sent') successCount++;
    else if (log.status === 'failed') failedCount++;
    else if (log.status === 'queued') queuedCount++;

    if (!lastDispatchAt || new Date(log.timestamp).getTime() > new Date(lastDispatchAt).getTime()) {
      lastDispatchAt = log.timestamp;
    }
  }

  return {
    totalDispatches,
    successCount,
    failedCount,
    queuedCount,
    testCount,
    lastDispatchAt,
  };
}
