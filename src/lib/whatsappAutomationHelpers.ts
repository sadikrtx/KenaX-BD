import type {
  Order,
  OrderStatusMappingKey,
  WhatsAppEventType,
  WhatsAppMessageRecord,
  WhatsAppSettings,
  WhatsAppTemplate,
} from '../types';

export interface VariableChipMeta {
  token: string;
  labelBn: string;
  sampleValue: string;
  inPalette?: boolean;
}

/**
 * Complete variable-to-Bangla-chip registry covering every token across all 15 stored
 * templates plus numbered Meta parameters ({{1}}..{{6}}) and delivery-charge breakdown.
 * Raw {{ }} syntax NEVER appears in the UI — only these Bangla chip labels.
 */
export const WHATSAPP_VARIABLE_CHIPS: VariableChipMeta[] = [
  { token: 'customerName', labelBn: 'কাস্টমারের নাম', sampleValue: 'রহিম উদ্দিন', inPalette: true },
  { token: 'orderId', labelBn: 'অর্ডার নম্বর', sampleValue: 'KNX-4821', inPalette: true },
  { token: 'itemsList', labelBn: 'প্রোডাক্ট তালিকা', sampleValue: '১. প্রিমিয়াম কটন টি-শার্ট (১টি)', inPalette: true },
  { token: 'subtotalAmount', labelBn: 'সাবটোটাল', sampleValue: '১,৩৮০', inPalette: true },
  { token: 'deliveryCharge', labelBn: 'ডেলিভারি চার্জ', sampleValue: '১২০', inPalette: true },
  { token: 'totalAmount', labelBn: 'মোট টাকা', sampleValue: '১,৫০০', inPalette: true },
  { token: 'paidAmount', labelBn: 'পরিশোধিত টাকা', sampleValue: '৫০০', inPalette: true },
  { token: 'dueAmount', labelBn: 'বাকি টাকা', sampleValue: '১,০০০', inPalette: true },
  { token: 'paymentMethod', labelBn: 'পেমেন্ট মাধ্যম', sampleValue: 'Cash on Delivery', inPalette: true },
  { token: 'fullAddress', labelBn: 'ডেলিভারি ঠিকানা', sampleValue: 'বাড়ি ১২, রোড ৫, ধানমন্ডি, ঢাকা', inPalette: true },
  { token: 'phone', labelBn: 'ফোন নম্বর', sampleValue: '01711-000000', inPalette: true },
  { token: 'courierName', labelBn: 'কুরিয়ার', sampleValue: 'SteadFast', inPalette: true },
  { token: 'trackingNumber', labelBn: 'ট্র্যাকিং নম্বর', sampleValue: 'SF-984512', inPalette: true },
  { token: 'trackingUrl', labelBn: 'ট্র্যাকিং লিংক', sampleValue: 'https://kenaxbd.com/track/KNX-4821', inPalette: true },
  { token: 'cancelReason', labelBn: 'বাতিলের কারণ', sampleValue: 'কাস্টমারের অনুরোধে বাতিল', inPalette: true },
  { token: 'siteName', labelBn: 'দোকানের নাম', sampleValue: 'KenaX BD', inPalette: true },
  { token: 'helpline', labelBn: 'হেল্পলাইন', sampleValue: '01719-143897', inPalette: true },
  { token: 'email', labelBn: 'ইমেইল', sampleValue: 'rahim@example.com' },
  { token: 'upazila', labelBn: 'উপজেলা', sampleValue: 'ধানমন্ডি' },
  { token: 'district', labelBn: 'জেলা', sampleValue: 'ঢাকা' },
  { token: 'division', labelBn: 'বিভাগ', sampleValue: 'ঢাকা' },
  { token: 'userId', labelBn: 'অ্যাকাউন্ট নম্বর', sampleValue: 'USR-1042' },
  { token: 'staffName', labelBn: 'স্টাফের নাম', sampleValue: 'সাদিক রহমান' },
  { token: 'staffRole', labelBn: 'স্টাফের পদবি', sampleValue: 'ম্যানেজার' },
  { token: 'staffId', labelBn: 'স্টাফ আইডি', sampleValue: 'STF-01' },
  { token: 'oldStatus', labelBn: 'আগের স্ট্যাটাস', sampleValue: 'পেন্ডিং' },
  { token: 'newStatus', labelBn: 'নতুন স্ট্যাটাস', sampleValue: 'কনফার্ম' },
  { token: 'costPrice', labelBn: 'ক্রয়মূল্য', sampleValue: '৯৫০' },
  { token: 'supplierInfo', labelBn: 'সরবরাহকারী তথ্য', sampleValue: 'ঢাকা হোলসেল হাব' },
  { token: 'newNumber', labelBn: 'নতুন নম্বর', sampleValue: '01812-345678' },
  { token: 'instructions', labelBn: 'নির্দেশনা', sampleValue: 'বিকাশ সেন্ড মানি করে ট্রানজ্যাকশন আইডি দিন' },
  { token: 'timestamp', labelBn: 'সময়', sampleValue: 'আজ দুপুর ২:৩০' },
  { token: 'telegramBotUrl', labelBn: 'টেলিগ্রাম লিংক', sampleValue: 'https://t.me/KenaXBD_Bot' },
  // Meta numbered placeholders mapped to plain Bangla meanings
  { token: '1', labelBn: 'কাস্টমারের নাম', sampleValue: 'রহিম উদ্দিন' },
  { token: '2', labelBn: 'অর্ডার নম্বর', sampleValue: 'KNX-4821' },
  { token: '3', labelBn: 'মোট টাকা', sampleValue: '১,৫০০' },
  { token: '4', labelBn: 'প্রোডাক্ট তালিকা', sampleValue: 'প্রিমিয়াম কটন টি-শার্ট (১টি)' },
  { token: '5', labelBn: 'ডেলিভারি ঠিকানা', sampleValue: 'ধানমন্ডি, ঢাকা' },
  { token: '6', labelBn: 'ট্র্যাকিং নম্বর', sampleValue: 'SF-984512' },
];

export const CHIP_META_BY_TOKEN: Record<string, VariableChipMeta> = Object.fromEntries(
  WHATSAPP_VARIABLE_CHIPS.map((c) => [c.token, c])
);

export const PALETTE_CHIPS: VariableChipMeta[] = WHATSAPP_VARIABLE_CHIPS.filter((c) => c.inPalette);

export function getChipMeta(token: string): VariableChipMeta {
  const clean = String(token || '').trim();
  if (CHIP_META_BY_TOKEN[clean]) return CHIP_META_BY_TOKEN[clean];
  return {
    token: clean,
    labelBn: `তথ্য (${clean})`,
    sampleValue: 'নমুনা মান',
  };
}

export type TemplateSegment =
  | { id: string; type: 'text'; value: string }
  | { id: string; type: 'chip'; token: string; labelBn: string };

const TOKEN_REGEX = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/**
 * Converts a stored template body containing {{variable}} tokens into structured
 * text + Bangla chip segments with zero content loss.
 */
export function parseTemplateToSegments(rawBody: string): TemplateSegment[] {
  const source = String(rawBody || '');
  const segments: TemplateSegment[] = [];
  let lastIndex = 0;
  let seq = 0;
  TOKEN_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = TOKEN_REGEX.exec(source)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        id: `seg_txt_${seq++}`,
        type: 'text',
        value: source.slice(lastIndex, match.index),
      });
    }
    const token = match[1].trim();
    const meta = getChipMeta(token);
    segments.push({
      id: `seg_chip_${seq++}`,
      type: 'chip',
      token,
      labelBn: meta.labelBn,
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < source.length) {
    segments.push({
      id: `seg_txt_${seq++}`,
      type: 'text',
      value: source.slice(lastIndex),
    });
  }

  if (segments.length === 0) {
    segments.push({ id: 'seg_txt_0', type: 'text', value: '' });
  }

  return segments;
}

/**
 * Serializes editor segments back into real {{variable}} template syntax for storage/sending.
 */
export function serializeSegmentsToTemplate(segments: TemplateSegment[]): string {
  return segments
    .map((seg) => (seg.type === 'chip' ? `{{${seg.token}}}` : seg.value))
    .join('');
}

/**
 * Returns true if any raw {{ or }} template syntax remains in a rendered display string.
 */
export function hasRawTemplateBraces(text: string): boolean {
  return /\{\{|\}\}/.test(String(text || ''));
}

/**
 * Extracts unique variable token names used in a template body.
 */
export function extractTemplateTokens(rawBody: string): string[] {
  const source = String(rawBody || '');
  const seen = new Set<string>();
  TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_REGEX.exec(source)) !== null) {
    seen.add(match[1].trim());
  }
  return Array.from(seen);
}

/**
 * Renders a live sample preview with realistic Bangla sample values and
 * guarantees subtotal + delivery charge = total reconciliation.
 */
export function renderTemplateSamplePreview(rawBody: string): {
  previewText: string;
  reconciliationLineBn: string;
} {
  const source = String(rawBody || '');
  const replaced = source.replace(TOKEN_REGEX, (_full, rawToken) => {
    const meta = getChipMeta(String(rawToken || '').trim());
    return meta.sampleValue;
  });

  const reconciliationLineBn = 'নমুনা হিসাব: সাবটোটাল ৳১,৩৮০ + ডেলিভারি চার্জ ৳১২০ = মোট ৳১,৫০০';
  const mentionsMoney = /\{\{\s*(totalAmount|paidAmount|dueAmount|subtotalAmount|deliveryCharge|3)\s*\}\}/.test(source);
  const mentionsDeliveryCharge = /\{\{\s*deliveryCharge\s*\}\}/.test(source);

  const previewText =
    mentionsMoney && !mentionsDeliveryCharge
      ? `${replaced}\n\n📦 ডেলিভারি চার্জ: ৳১২০ (সাবটোটাল ৳১,৩৮০ + ডেলিভারি চার্জ ৳১২০ = মোট ৳১,৫০০)`
      : replaced;

  return {
    previewText,
    reconciliationLineBn,
  };
}

export interface OrderTemplateRenderResult {
  renderedText: string;
  customerName: string;
  customerPhone: string;
  hasCustomerPhone: boolean;
  missingVariables: Array<{ token: string; labelBn: string }>;
  canSend: boolean;
  subtotalAmount: number;
  deliveryCharge: number;
  totalAmount: number;
}

/**
 * Strictly renders a template for a specific Order.
 * - Uses ONLY the order's real customer name & phone (NEVER store's own number).
 * - Blocks sending whenever ANY variable in the template cannot be filled from the order.
 */
export function renderTemplateForOrderStrict(
  rawBody: string,
  order: Order | null | undefined,
  storeContext?: { siteName?: string; helpline?: string; telegramBotUrl?: string }
): OrderTemplateRenderResult {
  if (!order) {
    return {
      renderedText: '',
      customerName: '',
      customerPhone: '',
      hasCustomerPhone: false,
      missingVariables: [{ token: 'orderId', labelBn: 'অর্ডার নির্বাচন' }],
      canSend: false,
      subtotalAmount: 0,
      deliveryCharge: 0,
      totalAmount: 0,
    };
  }

  const customerName = String(order.customerName || order.deliveryName || '').trim();
  const customerPhone = String(order.deliveryMobile || order.customerMobile || '').trim();
  const hasCustomerPhone = customerPhone.replace(/[^0-9]/g, '').length >= 10;

  const totalAmount = Number(order.totalAmount ?? 0);
  const deliveryCharge = Number((order as any).deliveryCharge ?? (order as any).shippingFee ?? 0);
  const subtotalAmount =
    Number((order as any).subtotal ?? 0) > 0
      ? Number((order as any).subtotal)
      : Math.max(0, totalAmount - deliveryCharge);
  const paidAmount = Number(order.paidAmount ?? 0);
  const dueAmount = Number(order.dueAmount ?? Math.max(0, totalAmount - paidAmount));

  const itemsList =
    Array.isArray(order.items) && order.items.length > 0
      ? order.items
          .map((item, idx) => {
            const name = (item as any)?.product?.name || item?.name || 'প্রোডাক্ট';
            const qty = item?.quantity || 1;
            const variant = item?.selectedSize ? ` (${item.selectedSize})` : '';
            return `${idx + 1}. ${name}${variant} x${qty}`;
          })
          .join('\n')
      : '';

  const addressParts = [
    order.deliveryAddress,
    order.deliveryUpazila,
    order.deliveryDistrict,
    order.deliveryDivision,
  ]
    .map((p) => String(p || '').trim())
    .filter(Boolean);
  const fullAddress = addressParts.join(', ');

  const trackingNumber = String(order.trackingNumber || (order as any).courierTrackingCode || '').trim();
  const courierName = String((order as any).courierName || (order as any).courierProvider || '').trim();
  const siteName = String(storeContext?.siteName || 'KenaX BD').trim();
  const helpline = String(storeContext?.helpline || '').trim();
  const trackingUrl = order.id ? `https://kenaxbd.com/?track=${encodeURIComponent(order.id)}` : '';

  const valueMap: Record<string, string> = {
    customerName,
    orderId: String(order.id || '').trim(),
    itemsList,
    subtotalAmount: subtotalAmount.toLocaleString('en-US'),
    deliveryCharge: deliveryCharge.toLocaleString('en-US'),
    totalAmount: totalAmount.toLocaleString('en-US'),
    paidAmount: paidAmount.toLocaleString('en-US'),
    dueAmount: dueAmount.toLocaleString('en-US'),
    paymentMethod: String(order.paymentMethod || '').trim(),
    fullAddress,
    phone: customerPhone,
    courierName,
    trackingNumber,
    trackingUrl,
    cancelReason: String((order as any).cancelReason || (order as any).cancellationReason || '').trim(),
    siteName,
    helpline,
    email: String(order.customerEmail || '').trim(),
    upazila: String(order.deliveryUpazila || '').trim(),
    district: String(order.deliveryDistrict || '').trim(),
    division: String(order.deliveryDivision || '').trim(),
    userId: String(order.userId || '').trim(),
    oldStatus: String((order as any).previousStatus || '').trim(),
    newStatus: String(order.orderStatus || '').trim(),
    timestamp: new Date().toLocaleString('bn-BD'),
    telegramBotUrl: String(storeContext?.telegramBotUrl || '').trim(),
    // Numbered Meta variables
    '1': customerName,
    '2': String(order.id || '').trim(),
    '3': totalAmount.toLocaleString('en-US'),
    '4': itemsList,
    '5': fullAddress,
    '6': trackingNumber,
  };

  const tokens = extractTemplateTokens(rawBody);
  const missingVariables: Array<{ token: string; labelBn: string }> = [];

  for (const token of tokens) {
    const val = valueMap[token];
    if (val === undefined || String(val).trim() === '') {
      const meta = getChipMeta(token);
      missingVariables.push({ token, labelBn: meta.labelBn });
    }
  }

  const renderedText = String(rawBody || '').replace(TOKEN_REGEX, (_full, rawToken) => {
    const key = String(rawToken || '').trim();
    const val = valueMap[key];
    if (val === undefined || String(val).trim() === '') {
      const meta = getChipMeta(key);
      return `[${meta.labelBn} অনুপস্থিত]`;
    }
    return val;
  });

  const canSend =
    hasCustomerPhone &&
    missingVariables.length === 0 &&
    renderedText.trim().length > 0 &&
    !hasRawTemplateBraces(renderedText);

  return {
    renderedText,
    customerName,
    customerPhone,
    hasCustomerPhone,
    missingVariables,
    canSend,
    subtotalAmount,
    deliveryCharge,
    totalAmount,
  };
}

export interface OrderStatusMappingRow {
  key: OrderStatusMappingKey;
  labelBn: string;
  legacyDefaultTemplate: WhatsAppEventType | 'none';
}

export const ORDER_STATUS_MAPPING_ROWS: OrderStatusMappingRow[] = [
  { key: 'new_order', labelBn: 'নতুন অর্ডার', legacyDefaultTemplate: 'order_placed' },
  { key: 'confirmed', labelBn: 'কনফার্ম', legacyDefaultTemplate: 'order_confirmed' },
  { key: 'packed', labelBn: 'প্যাকড', legacyDefaultTemplate: 'none' },
  { key: 'shipped', labelBn: 'শিপড', legacyDefaultTemplate: 'order_shipped' },
  { key: 'delivered', labelBn: 'ডেলিভার্ড', legacyDefaultTemplate: 'order_delivered' },
  { key: 'delivery_failed', labelBn: 'ডেলিভারি ব্যর্থ', legacyDefaultTemplate: 'none' },
  { key: 'cancelled', labelBn: 'ক্যানসেল', legacyDefaultTemplate: 'order_cancelled' },
  { key: 'returned', labelBn: 'রিটার্ন', legacyDefaultTemplate: 'none' },
  { key: 'payment_due', labelBn: 'পেমেন্ট বাকি', legacyDefaultTemplate: 'none' },
];

export interface TriggerMigrationOutcome {
  statusTemplateMap: Record<OrderStatusMappingKey, WhatsAppEventType | 'none'>;
  flaggedLegacyTriggers: Array<{
    triggerKey: string;
    labelBn: string;
    wasEnabled: boolean;
    reasonBn: string;
  }>;
}

/**
 * Migrates the 5 legacy trigger checkboxes into the 9-row Status -> Template mapping table.
 * Any ticked legacy trigger without a clean 1-to-1 order status row is explicitly surfaced
 * rather than guessed silently.
 */
export function buildInitialStatusTemplateMap(settings: Partial<WhatsAppSettings>): TriggerMigrationOutcome {
  const existing = settings.statusTemplateMap || {};
  const newOrderOn = settings.autoSendOnNewOrder !== false;
  const statusChangeOn = settings.autoSendOnStatusChange !== false;
  const shippedOn = settings.autoSendOnShipped !== false && statusChangeOn;
  const deliveredOn = settings.autoSendOnDelivered !== false && statusChangeOn;

  const statusTemplateMap: Record<OrderStatusMappingKey, WhatsAppEventType | 'none'> = {
    new_order: existing.new_order ?? (newOrderOn ? 'order_placed' : 'none'),
    confirmed: existing.confirmed ?? (statusChangeOn ? 'order_confirmed' : 'none'),
    packed: existing.packed ?? 'none',
    shipped: existing.shipped ?? (shippedOn ? 'order_shipped' : 'none'),
    delivered: existing.delivered ?? (deliveredOn ? 'order_delivered' : 'none'),
    delivery_failed: existing.delivery_failed ?? 'none',
    cancelled: existing.cancelled ?? (statusChangeOn ? 'order_cancelled' : 'none'),
    returned: existing.returned ?? 'none',
    payment_due: existing.payment_due ?? 'none',
  };

  const flaggedLegacyTriggers: TriggerMigrationOutcome['flaggedLegacyTriggers'] = [];

  if (settings.autoSendToPinnedAdmin !== false) {
    flaggedLegacyTriggers.push({
      triggerKey: 'autoSendToPinnedAdmin',
      labelBn: 'পিন করা অ্যাডমিন নম্বরে অ্যালার্ট',
      wasEnabled: true,
      reasonBn: 'এটি কাস্টমার অর্ডার স্ট্যাটাস নয় (স্টাফ/অ্যাডমিন অভ্যন্তরীণ অ্যালার্ট) — পুরনো সেটিংস অক্ষুণ্ণ রাখা হয়েছে।',
    });
  }

  if (settings.autoSendOnRegistration !== false) {
    flaggedLegacyTriggers.push({
      triggerKey: 'autoSendOnRegistration',
      labelBn: 'নতুন ইউজার রেজিস্ট্রেশন স্বাগতম',
      wasEnabled: true,
      reasonBn: 'এটি অ্যাকাউন্ট তৈরির ইভেন্ট, অর্ডার স্ট্যাটাস নয় — রেজিস্ট্রেশন টেমপ্লেট অক্ষুণ্ণ আছে।',
    });
  }

  if (settings.autoSendOnPaymentUpdate !== false) {
    flaggedLegacyTriggers.push({
      triggerKey: 'autoSendOnPaymentUpdate',
      labelBn: 'স্টাফ পেমেন্ট নম্বর পরিবর্তন নিরাপত্তা অ্যালার্ট',
      wasEnabled: true,
      reasonBn: 'এটি স্টাফ সিকিউরিটি অ্যালার্ট (পেমেন্ট বাকি রিমাইন্ডার নয়) — অনুমান করে ম্যাপিং করা হয়নি।',
    });
  }

  return { statusTemplateMap, flaggedLegacyTriggers };
}

/**
 * Honest Meta template approval check.
 * Never fabricates approval — only returns true when template explicitly records Meta approval.
 */
export function isTemplateApprovedForMeta(template?: WhatsAppTemplate | null): boolean {
  return String(template?.metaApprovalStatus || '').trim().toLowerCase() === 'approved';
}

export interface WhatsAppLogFigures {
  sentToday: number;
  receivedToday: number;
  totalConversations: number;
  unreadCount: number;
  totalMessages: number;
  hasAnyActivity: boolean;
}

function normalizePhoneForThread(raw?: string): string {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  if (digits.startsWith('1') && digits.length === 10) return `880${digits}`;
  return digits;
}

/**
 * Computes plain text figures strictly from the unified message log.
 * Zero fabricated counts, zero charts.
 */
export function computeWhatsAppLogFigures(
  messages: WhatsAppMessageRecord[],
  now: Date = new Date()
): WhatsAppLogFigures {
  const list = Array.isArray(messages) ? messages : [];
  const todayY = now.getFullYear();
  const todayM = now.getMonth();
  const todayD = now.getDate();

  let sentToday = 0;
  let receivedToday = 0;
  let unreadCount = 0;
  const threadPhones = new Set<string>();

  for (const m of list) {
    if (!m) continue;
    const customerPhone = normalizePhoneForThread(m.direction === 'incoming' ? m.from : m.to);
    if (customerPhone) threadPhones.add(customerPhone);

    const d = new Date(m.timestamp || 0);
    const isToday =
      Number.isFinite(d.getTime()) &&
      d.getFullYear() === todayY &&
      d.getMonth() === todayM &&
      d.getDate() === todayD;

    if (m.direction === 'outgoing') {
      if (isToday) sentToday += 1;
    } else if (m.direction === 'incoming') {
      if (isToday) receivedToday += 1;
      if (m.status !== 'read') unreadCount += 1;
    }
  }

  return {
    sentToday,
    receivedToday,
    totalConversations: threadPhones.size,
    unreadCount,
    totalMessages: list.length,
    hasAnyActivity: list.length > 0,
  };
}

export interface CustomerWindowState {
  isActive: boolean;
  lastIncomingAt: string | null;
  expiresAt: string | null;
  remainingHours: number;
  reasonBn: string;
}

/**
 * Honest Meta 24-hour Customer Service Window evaluator.
 * - Active ONLY if customer sent an incoming message within the last 24 hours.
 * - Outside 24h (or no customer message yet): explains why in plain Bangla and requires an approved template.
 */
export function evaluate24hCustomerWindow(
  messages: WhatsAppMessageRecord[],
  nowMs: number = Date.now()
): CustomerWindowState {
  const incoming = (messages || [])
    .filter((m) => m && m.direction === 'incoming')
    .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());

  if (incoming.length === 0) {
    return {
      isActive: false,
      lastIncomingAt: null,
      expiresAt: null,
      remainingHours: 0,
      reasonBn: 'কাস্টমার এখনো কোনো মেসেজ পাঠাননি। Meta নিয়ম অনুযায়ী নতুন কথোপকথন শুরু করতে অনুমোদিত টেমপ্লেট প্রয়োজন।',
    };
  }

  const lastTs = new Date(incoming[0].timestamp || 0).getTime();
  const windowMs = 24 * 60 * 60 * 1000;
  const expiresMs = lastTs + windowMs;
  const remainingMs = expiresMs - nowMs;

  if (remainingMs > 0) {
    return {
      isActive: true,
      lastIncomingAt: incoming[0].timestamp,
      expiresAt: new Date(expiresMs).toISOString(),
      remainingHours: Math.max(1, Math.ceil(remainingMs / (60 * 60 * 1000))),
      reasonBn: '২৪ ঘণ্টার কাস্টমার সার্ভিস উইন্ডো চালু আছে — যেকোনো উত্তর পাঠানো যাবে।',
    };
  }

  return {
    isActive: false,
    lastIncomingAt: incoming[0].timestamp,
    expiresAt: new Date(expiresMs).toISOString(),
    remainingHours: 0,
    reasonBn: 'কাস্টমারের শেষ মেসেজের ২৪ ঘণ্টা পার হয়ে গেছে। Meta নিয়ম অনুযায়ী এখন সাধারণ টেক্সট পাঠানো যাবে না — অনুমোদিত টেমপ্লেট বেছে নিন।',
  };
}

export interface WhatsAppConfigStatusPayload {
  isConfigured?: boolean;
  isDisconnected?: boolean;
  connectionStatus?: string;
  deliveryMode?: 'cloud_api' | 'direct_link' | string;
  hasAccessToken?: boolean;
  hasPhoneNumberId?: boolean;
  activePhoneNumberId?: string;
  registeredPhoneName?: string;
  hasAppSecret?: boolean;
  hasVerifyToken?: boolean;
  endpointUrl?: string;
  lastTestedAt?: string | null;
  lastTestOk?: boolean | null;
  lastTestMessageBn?: string | null;
  lastActivityAt?: string | null;
  lastActivitySummary?: string | null;
}

export interface ResolvedWhatsAppConnectionState {
  badgeLabelBn: 'সংযুক্ত আছে' | 'যাচাই হয়নি';
  isVerified: boolean;
  isMetaCloudActive: boolean;
  deliveryModeLabelBn: string;
  detailBn: string;
}

/**
 * Resolves the honest top-header connection badge and actual delivery mode from real server/Integration state.
 * NEVER claims connected unless token + phoneNumberId are present AND real test or real activity exists.
 */
export function resolveWhatsAppConnectionState(
  configStatus?: WhatsAppConfigStatusPayload | null
): ResolvedWhatsAppConnectionState {
  const isMetaCloudActive = Boolean(
    configStatus &&
      !configStatus.isDisconnected &&
      configStatus.isConfigured &&
      configStatus.hasAccessToken &&
      configStatus.hasPhoneNumberId
  );

  const hasLiveEvidence = Boolean(
    configStatus?.lastTestOk === true || Boolean(configStatus?.lastActivityAt)
  );

  const isVerified = isMetaCloudActive && hasLiveEvidence;

  return {
    badgeLabelBn: isVerified ? 'সংযুক্ত আছে' : 'যাচাই হয়নি',
    isVerified,
    isMetaCloudActive,
    deliveryModeLabelBn: isMetaCloudActive ? 'Official Meta Cloud API' : 'ডিরেক্ট লিংক (wa.me)',
    detailBn: isVerified
      ? 'Meta Cloud API সক্রিয় ও যাচাইকৃত'
      : isMetaCloudActive
      ? 'টোকেন আছে, Integration ট্যাবে লাইভ পরীক্ষা করুন'
      : 'Meta Cloud API টোকেন যাচাই হয়নি — এখন ডিরেক্ট লিংক (wa.me) মোড চালু',
  };
}

/**
 * Non-destructive warning check for placeholder business numbers (e.g. 8801800000000).
 * Never modifies stored numbers — only flags a display warning for the owner.
 */
export function detectPlaceholderNumberWarning(phone?: string | null): string | null {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  if (!digits) return null;
  if (
    digits === '8801800000000' ||
    digits === '01800000000' ||
    digits === '8801700000000' ||
    digits === '01700000000' ||
    /^880?1\d0{8}$/.test(digits) ||
    /^0+$/.test(digits)
  ) {
    return `সংরক্ষিত বিজনেস নম্বরটি (${digits}) প্লেসহোল্ডার মনে হচ্ছে — আসল নম্বর Integration ট্যাবে যাচাই করুন।`;
  }
  return null;
}
