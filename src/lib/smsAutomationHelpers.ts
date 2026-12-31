import type {
  Order,
  SMSBalanceSnapshot,
  SMSEventType,
  SMSLog,
  SMSMonthlyTally,
  SMSPermissionKey,
  SMSPermissionsConfig,
  SMSQuietHoursConfig,
  SMSServiceProvider,
  SMSSettings,
  SMSTriggerId,
} from '../types/index.ts';
import {
  computeOrderFinancials,
  normalizeCanonicalStage,
  STAGE_META,
  toBanglaDigits,
} from '../utils/orderStatusMachine.ts';

// ---------------------------------------------------------------------------
// 1. OWNER DATA & PROVIDER METADATA (Real recharge guides & balance support)
// ---------------------------------------------------------------------------

export const OWNER_AUTHORIZED_ALERT_MOBILE = '01887713212';

export interface SMSProviderMeta {
  id: SMSServiceProvider;
  nameBn: string;
  supportsBalanceApi: boolean;
  defaultEndpoint: string;
  rechargeGuideBn: string;
  rechargeUrl?: string;
}

export const SMS_PROVIDER_CATALOG: Record<SMSServiceProvider, SMSProviderMeta> = {
  sendx_bd: {
    id: 'sendx_bd',
    nameBn: 'SendX BD',
    supportsBalanceApi: true,
    defaultEndpoint: 'https://sendxbd.web.app',
    rechargeGuideBn: 'sendxbd.web.app ড্যাশবোর্ডে লগইন করে প্ল্যান বা ব্যালেন্স রিচার্জ করুন। স্যান্ডবক্স কী শুধু টেস্টে ব্যবহার করুন (আসল SMS যায় না)।',
    rechargeUrl: 'https://sendxbd.web.app',
  },
  greenweb: {
    id: 'greenweb',
    nameBn: 'Greenweb BD',
    supportsBalanceApi: true,
    defaultEndpoint: 'https://api.greenweb.com.bd/api.php',
    rechargeGuideBn: 'bdbulksms.net প্যানেলে লগইন করে Recharge মেনু থেকে bKash/Nagad দিয়ে রিচার্জ করুন।',
    rechargeUrl: 'https://bdbulksms.net',
  },
  bulksmsbd: {
    id: 'bulksmsbd',
    nameBn: 'Bulk SMS BD',
    supportsBalanceApi: true,
    defaultEndpoint: 'http://bulksmsbd.net/api/smsapi',
    rechargeGuideBn: 'bulksmsbd.net ড্যাশবোর্ডে লগইন করে Add Balance থেকে রিচার্জ করুন।',
    rechargeUrl: 'https://bulksmsbd.net',
  },
  mimsms: {
    id: 'mimsms',
    nameBn: 'MiMSMS BD',
    supportsBalanceApi: true,
    defaultEndpoint: 'https://api.mimsms.com/api/SmsSending/SMS',
    rechargeGuideBn: 'portal.mimsms.com প্যানেলে Billing → Top Up থেকে রিচার্জ করুন।',
    rechargeUrl: 'https://portal.mimsms.com',
  },
  reve: {
    id: 'reve',
    nameBn: 'REVE SMS',
    supportsBalanceApi: false,
    defaultEndpoint: 'https://smpp.revesms.com:7790/sendtext',
    rechargeGuideBn: 'আপনার REVE SMS অ্যাকাউন্ট ম্যানেজার বা REVE প্যানেল থেকে ব্যালেন্স রিচার্জ করুন।',
    rechargeUrl: 'https://www.revesms.com',
  },
  custom: {
    id: 'custom',
    nameBn: 'নিজের gateway',
    supportsBalanceApi: false,
    defaultEndpoint: '',
    rechargeGuideBn: 'আপনার নিজস্ব SMS গেটওয়ে বা সিম অ্যাকাউন্টে সরাসরি রিচার্জ করুন।',
  },
  android_sim: {
    id: 'android_sim',
    nameBn: 'Android SIM Gateway',
    supportsBalanceApi: false,
    defaultEndpoint: '',
    rechargeGuideBn: 'গেটওয়ে হিসেবে ব্যবহৃত ফোনের সিম ব্যালেন্স / SMS প্যাক রিচার্জ করুন।',
  },
};

export function getSmsProviderMeta(provider?: string): SMSProviderMeta {
  const key = (provider || 'greenweb') as SMSServiceProvider;
  return SMS_PROVIDER_CATALOG[key] || SMS_PROVIDER_CATALOG.custom;
}

// ---------------------------------------------------------------------------
// 2. BD PHONE NORMALIZATION & MASKING (For Number Research & Logs)
// ---------------------------------------------------------------------------

/**
 * Normalizes any Bangladesh mobile format (+8801..., 8801..., 01..., 1...)
 * to canonical 11-digit local format `01XXXXXXXXX` for exact matching.
 */
export function normalizeBDPhoneComparable(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('8801') && digits.length === 13) {
    return `0${digits.slice(3)}`;
  }
  if (digits.startsWith('01') && digits.length === 11) {
    return digits;
  }
  if (digits.startsWith('1') && digits.length === 10) {
    return `0${digits}`;
  }
  // Fallback: take last 11 digits if prefixed with country code
  if (digits.length > 11 && digits.slice(-11).startsWith('01')) {
    return digits.slice(-11);
  }
  return digits;
}

export function maskSmsPhoneNumber(raw?: string | null): string {
  const clean = normalizeBDPhoneComparable(raw) || String(raw || '').trim();
  if (!clean) return '—';
  if (clean.length <= 5) return '•••••';
  return `${clean.slice(0, 3)}••••${clean.slice(-4)}`;
}

// ---------------------------------------------------------------------------
// 3. MASTER VARIABLE CATALOG + NO-BRACKET CHIP EDITOR ENGINE
// ---------------------------------------------------------------------------

export interface SMSVariableDef {
  token: string;
  labelBn: string;
  sourceBn: string;
  sampleValue: string;
}

export const SMS_MASTER_VARIABLES: SMSVariableDef[] = [
  { token: 'siteName', labelBn: 'দোকানের নাম', sourceBn: 'স্টোর প্রোফাইল', sampleValue: 'KenaX BD' },
  { token: 'customerName', labelBn: 'কাস্টমারের নাম', sourceBn: 'অর্ডার / কাস্টমার', sampleValue: 'তানভীর আহমেদ' },
  { token: 'orderId', labelBn: 'অর্ডার নম্বর', sourceBn: 'অর্ডার আইডি', sampleValue: 'KNX-2045' },
  { token: 'totalAmount', labelBn: 'মোট টাকা', sourceBn: 'অর্ডার হিসাব', sampleValue: '1400' },
  { token: 'paidAmount', labelBn: 'অগ্রিম / পরিশোধিত', sourceBn: 'অর্ডার পেমেন্ট', sampleValue: '400' },
  { token: 'dueAmount', labelBn: 'বাকি টাকা', sourceBn: 'মোট − অগ্রিম', sampleValue: '1000' },
  { token: 'itemsCount', labelBn: 'পণ্যের সংখ্যা', sourceBn: 'অর্ডার আইটেম', sampleValue: '2' },
  { token: 'courierName', labelBn: 'কুরিয়ারের নাম', sourceBn: 'কুরিয়ার বুকিং', sampleValue: 'Steadfast' },
  { token: 'trackingNumber', labelBn: 'ট্র্যাকিং নম্বর', sourceBn: 'কুরিয়ার বুকিং', sampleValue: 'SF-992817' },
  { token: 'trackingUrl', labelBn: 'ট্র্যাকিং লিংক', sourceBn: 'কুরিয়ার লিংক', sampleValue: 'https://steadfast.com.bd/t/SF-992817' },
  { token: 'paymentMethod', labelBn: 'পেমেন্ট মাধ্যম', sourceBn: 'অর্ডার পেমেন্ট', sampleValue: 'bKash' },
  { token: 'supportPhone', labelBn: 'সাপোর্ট নম্বর', sourceBn: 'স্টোর প্রোফাইল (আসল নম্বর)', sampleValue: OWNER_AUTHORIZED_ALERT_MOBILE },
];

export const SMS_VARIABLE_MAP: Record<string, SMSVariableDef> = Object.fromEntries(
  SMS_MASTER_VARIABLES.map((v) => [v.token, v])
);

export function getSmsVariableLabelBn(token: string): string {
  const clean = token.replace(/^\{+|\}+$/g, '').trim();
  return SMS_VARIABLE_MAP[clean]?.labelBn || clean;
}

export type SMSEditorSegment =
  | { kind: 'text'; text: string }
  | { kind: 'var'; token: string };

/**
 * Parses stored SMS template bodies (handling both `{{var}}` and `{var}`) into
 * clean visual segments with ZERO bracket syntax exposed to the owner!
 */
export function parseSmsTemplateToSegments(templateText: string): SMSEditorSegment[] {
  const raw = String(templateText || '');
  const segments: SMSEditorSegment[] = [];
  const regex = /\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: 'text', text: raw.slice(lastIndex, match.index) });
    }
    segments.push({ kind: 'var', token: match[1] });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < raw.length) {
    segments.push({ kind: 'text', text: raw.slice(lastIndex) });
  }
  if (segments.length === 0) {
    segments.push({ kind: 'text', text: '' });
  }
  return segments;
}

export function serializeSmsSegmentsToTemplate(segments: SMSEditorSegment[]): string {
  return segments
    .map((s) => (s.kind === 'var' ? `{{${s.token}}}` : s.text))
    .join('');
}

export function hasRawSmsBraces(displayText: string): boolean {
  return /\{\{?\s*[a-zA-Z0-9_]+\s*\}?\}/.test(displayText);
}

// ---------------------------------------------------------------------------
// 4. HONEST GSM-7 vs UNICODE SEGMENTATION + COST HINT (§3 & (p))
// ---------------------------------------------------------------------------

// Standard GSM 03.38 7-bit basic character set + extended characters (count as 2 septets)
const GSM7_BASIC_CHARS = new Set(
  Array.from(
    '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'
  )
);
const GSM7_EXTENDED_CHARS = new Set(Array.from('^{}\\[~]|€'));

export interface SMSSegmentAnalysis {
  chars: number;
  parts: number;
  isUnicode: boolean;
  encoding: 'GSM-7' | 'Unicode';
  perPartLimit: number;
  singlePartLimit: number;
  estimatedCostBdt: number | null;
  costLabelBn: string;
  explanationBn: string;
  unicodeHintBn: string | null;
}

export function computeSmsSegmentsAndCost(
  text: string,
  perSmsRateBdt?: number | null
): SMSSegmentAnalysis {
  const str = String(text || '');
  let isUnicode = false;
  let gsmSeptets = 0;

  for (const ch of str) {
    if (GSM7_BASIC_CHARS.has(ch)) {
      gsmSeptets += 1;
    } else if (GSM7_EXTENDED_CHARS.has(ch)) {
      gsmSeptets += 2;
    } else {
      isUnicode = true;
      break;
    }
  }

  const chars = isUnicode ? str.length : gsmSeptets;
  const singlePartLimit = isUnicode ? 70 : 160;
  const multiPartLimit = isUnicode ? 67 : 153;
  const parts =
    chars === 0
      ? 0
      : chars <= singlePartLimit
        ? 1
        : Math.ceil(chars / multiPartLimit);

  const hasValidRate =
    typeof perSmsRateBdt === 'number' && Number.isFinite(perSmsRateBdt) && perSmsRateBdt > 0;
  const estimatedCostBdt = hasValidRate
    ? Math.round(parts * perSmsRateBdt * 1000) / 1000
    : null;

  const costLabelBn =
    estimatedCostBdt !== null
      ? `আনুমানিক খরচ: ৳${estimatedCostBdt.toFixed(2)}`
      : 'খরচের rate দেওয়া নেই';

  const explanationBn = isUnicode
    ? 'বাংলা/ইউনিকোড: ১ম পার্ট ৭০ অক্ষর, একাধিক হলে প্রতি পার্ট ৬৭ অক্ষর।'
    : 'ইংরেজি/GSM: ১ম পার্ট ১৬০ অক্ষর, একাধিক হলে প্রতি পার্ট ১৫৩ অক্ষর।';

  const unicodeHintBn =
    isUnicode && parts > 1
      ? 'বাংলা অক্ষরে part বেড়ে খরচ বাড়ে — সংক্ষিপ্ত করলে খরচ কমবে।'
      : isUnicode && chars > 55
        ? 'বাংলা অক্ষরে ৭০ অক্ষর পেরোলেই ২য় part শুরু হয়ে খরচ বাড়বে।'
        : null;

  return {
    chars,
    parts,
    isUnicode,
    encoding: isUnicode ? 'Unicode' : 'GSM-7',
    perPartLimit: parts > 1 ? multiPartLimit : singlePartLimit,
    singlePartLimit,
    estimatedCostBdt,
    costLabelBn,
    explanationBn,
    unicodeHintBn,
  };
}

/**
 * Resolves a template cleanly using real Store Profile phone (never vanity string!)
 * and real Order / Customer values.
 */
export function renderSmsForRealOrderOrCustomer(params: {
  templateText: string;
  order?: Order | null;
  customerName?: string;
  storeName?: string;
  supportPhone?: string;
}): string {
  const realSupportPhone =
    String(params.supportPhone || '').trim() || OWNER_AUTHORIZED_ALERT_MOBILE;
  const siteName = String(params.storeName || 'KenaX BD').trim() || 'KenaX BD';

  const order = params.order;
  const fin = order ? computeOrderFinancials(order) : null;
  const values: Record<string, string> = {
    siteName,
    supportPhone: realSupportPhone,
    customerName:
      order?.customerName ||
      order?.deliveryName ||
      params.customerName ||
      'তানভীর আহমেদ',
    orderId: order?.id || 'KNX-2045',
    totalAmount: fin ? String(fin.totalAmount) : '1400',
    paidAmount: fin ? String(fin.paidAmount) : '400',
    dueAmount: fin ? String(fin.dueAmount) : '1000',
    itemsCount: order?.items ? String(order.items.length) : '2',
    courierName: order?.courierName || 'Steadfast',
    trackingNumber: order?.trackingNumber || order?.trackingId || 'SF-992817',
    trackingUrl:
      order?.trackingUrl ||
      (order?.trackingNumber || order?.trackingId
        ? `https://steadfast.com.bd/t/${order.trackingNumber || order.trackingId}`
        : 'https://steadfast.com.bd/t/SF-992817'),
    paymentMethod: String(order?.paymentMethod || 'Cash on Delivery'),
  };

  return String(params.templateText || '')
    .replace(/\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g, (_m, token: string) => {
      return values[token] !== undefined ? values[token] : '';
    })
    .trim();
}

// ---------------------------------------------------------------------------
// 5. TRIGGERS + TEMPLATE MAPPING TABLE (Resolves 6 Triggers + 3 Orphans!)
// ---------------------------------------------------------------------------

export interface SMSTriggerDefinition {
  id: SMSTriggerId;
  labelBn: string;
  isCoreMigrated: boolean;
  defaultTemplateId: SMSEventType | 'none';
  permissionKey: SMSPermissionKey;
  isAdminAlert?: boolean;
  readEnabled: (s: SMSSettings) => boolean;
  writeEnabled: (s: SMSSettings, next: boolean) => SMSSettings;
}

export const SMS_TRIGGER_DEFINITIONS: SMSTriggerDefinition[] = [
  {
    id: 'admin_new_order',
    labelBn: 'নতুন অর্ডারে মালিক/অ্যাডমিন অ্যালার্ট SMS',
    isCoreMigrated: true,
    defaultTemplateId: 'order_placed',
    permissionKey: 'adminAlertSms',
    isAdminAlert: true,
    readEnabled: (s) => Boolean(s.notifyAdminOnNewOrder),
    writeEnabled: (s, next) => ({ ...s, notifyAdminOnNewOrder: next }),
  },
  {
    id: 'customer_order_placed',
    labelBn: 'অর্ডার পাওয়ার সময় কাস্টমার কনফার্মেশন SMS',
    isCoreMigrated: true,
    defaultTemplateId: 'order_placed',
    permissionKey: 'customerOrderPlaced',
    readEnabled: (s) => Boolean(s.notifyCustomerOnOrderPlaced),
    writeEnabled: (s, next) => ({ ...s, notifyCustomerOnOrderPlaced: next }),
  },
  {
    id: 'customer_order_confirmed',
    labelBn: 'অর্ডার কনফার্ম হওয়ার সময় কাস্টমার SMS',
    isCoreMigrated: true,
    defaultTemplateId: 'order_confirmed',
    permissionKey: 'customerOrderConfirmed',
    readEnabled: (s) => Boolean(s.notifyCustomerOnConfirmed),
    writeEnabled: (s, next) => ({ ...s, notifyCustomerOnConfirmed: next }),
  },
  {
    id: 'customer_order_shipped',
    labelBn: 'কুরিয়ারে শিপড হলে কাস্টমার SMS',
    isCoreMigrated: true,
    defaultTemplateId: 'courier_shipped',
    permissionKey: 'customerOrderShipped',
    readEnabled: (s) => Boolean(s.notifyCustomerOnShipped),
    writeEnabled: (s, next) => ({ ...s, notifyCustomerOnShipped: next }),
  },
  {
    id: 'customer_order_delivered',
    labelBn: 'ডেলিভারি সম্পন্ন হলে কাস্টমার SMS',
    isCoreMigrated: true,
    defaultTemplateId: 'delivered',
    permissionKey: 'customerOrderDelivered',
    readEnabled: (s) => Boolean(s.notifyCustomerOnDelivered),
    writeEnabled: (s, next) => ({ ...s, notifyCustomerOnDelivered: next }),
  },
  {
    id: 'customer_payment_verified',
    labelBn: 'পেমেন্ট / অগ্রিম যাচাই হলে কাস্টমার SMS',
    isCoreMigrated: true,
    defaultTemplateId: 'payment_received',
    permissionKey: 'paymentVerificationSms',
    readEnabled: (s) => Boolean(s.notifyCustomerOnPayment),
    writeEnabled: (s, next) => ({ ...s, notifyCustomerOnPayment: next }),
  },
  // Optional triggers to resolve previously orphaned templates honestly
  {
    id: 'customer_out_for_delivery',
    labelBn: 'ডেলিভারির পথে (Out for Delivery) কাস্টমার SMS',
    isCoreMigrated: false,
    defaultTemplateId: 'none',
    permissionKey: 'customerOrderShipped',
    readEnabled: (s) => Boolean(s.notifyCustomerOnOutForDelivery),
    writeEnabled: (s, next) => ({ ...s, notifyCustomerOnOutForDelivery: next }),
  },
  {
    id: 'customer_order_cancelled',
    labelBn: 'অর্ডার ক্যানসেল হলে কাস্টমার SMS',
    isCoreMigrated: false,
    defaultTemplateId: 'none',
    permissionKey: 'customerOrderCancelled',
    readEnabled: (s) => Boolean(s.notifyCustomerOnCancelled),
    writeEnabled: (s, next) => ({ ...s, notifyCustomerOnCancelled: next }),
  },
  {
    id: 'customer_review_request',
    labelBn: 'ডেলিভারির পর রিভিউ অনুরোধ SMS',
    isCoreMigrated: false,
    defaultTemplateId: 'none',
    permissionKey: 'reviewRequestSms',
    readEnabled: (s) => Boolean(s.notifyCustomerOnReviewRequest),
    writeEnabled: (s, next) => ({ ...s, notifyCustomerOnReviewRequest: next }),
  },
];

export const SMS_TEMPLATE_LABELS_BN: Record<SMSEventType, string> = {
  order_placed: 'অর্ডার গ্রহণ (Order Placed)',
  order_confirmed: 'অর্ডার কনফার্ম (Order Confirmed)',
  courier_shipped: 'কুরিয়ার হ্যান্ডওভার ও ট্র্যাকিং',
  out_for_delivery: 'ডেলিভারির পথে (Out for Delivery)',
  delivered: 'ডেলিভারি সম্পন্ন (Delivered)',
  payment_received: 'পেমেন্ট / অগ্রিম যাচাই',
  order_cancelled: 'অর্ডার বাতিল (Order Cancelled)',
};

export function getEffectiveTriggerTemplateId(
  trigger: SMSTriggerDefinition,
  settings: SMSSettings
): SMSEventType | 'none' {
  const override = settings.triggerTemplateMap?.[trigger.id];
  if (override !== undefined) return override;
  return trigger.defaultTemplateId;
}

export function computeActiveTriggerStats(settings: SMSSettings): {
  coreActive: number;
  coreTotal: number;
  allActive: number;
  allTotal: number;
} {
  const core = SMS_TRIGGER_DEFINITIONS.filter((t) => t.isCoreMigrated);
  return {
    coreActive: core.filter((t) => t.readEnabled(settings)).length,
    coreTotal: core.length,
    allActive: SMS_TRIGGER_DEFINITIONS.filter((t) => t.readEnabled(settings)).length,
    allTotal: SMS_TRIGGER_DEFINITIONS.length,
  };
}

/**
 * Reports for each of the 7 templates which trigger(s) fire it, or explicitly
 * flags `"কোনো trigger নেই"` so nothing is hidden or fires silently!
 */
export function buildTemplateTriggerCoverage(settings: SMSSettings): Array<{
  templateId: SMSEventType;
  labelBn: string;
  mappedTriggers: SMSTriggerDefinition[];
  isOrphan: boolean;
  statusTextBn: string;
}> {
  const templateIds: SMSEventType[] = [
    'order_placed',
    'order_confirmed',
    'courier_shipped',
    'out_for_delivery',
    'delivered',
    'payment_received',
    'order_cancelled',
  ];

  return templateIds.map((tplId) => {
    const mapped = SMS_TRIGGER_DEFINITIONS.filter(
      (tr) => getEffectiveTriggerTemplateId(tr, settings) === tplId
    );
    const activeMapped = mapped.filter((tr) => tr.readEnabled(settings));
    return {
      templateId: tplId,
      labelBn: SMS_TEMPLATE_LABELS_BN[tplId],
      mappedTriggers: mapped,
      isOrphan: mapped.length === 0,
      statusTextBn:
        mapped.length === 0
          ? 'কোনো trigger নেই'
          : activeMapped.length > 0
            ? `${activeMapped.map((t) => t.labelBn).join(' · ')}`
            : `${mapped.map((t) => t.labelBn).join(' · ')} (বর্তমানে বন্ধ)`,
    };
  });
}

// ---------------------------------------------------------------------------
// 6. SMS PERMISSIONS (§1 — Migrated from existing trigger states, rest OFF)
// ---------------------------------------------------------------------------

export const DEFAULT_SMS_PERMISSIONS: SMSPermissionsConfig = {
  customerOrderPlaced: false,
  customerOrderConfirmed: false,
  customerOrderShipped: false,
  customerOrderDelivered: false,
  customerOrderCancelled: false,
  adminAlertSms: false,
  reviewRequestSms: false,
  paymentVerificationSms: false,
  testSms: false,
  manualQuickSms: false,
};

export function buildMigratedSmsPermissionsFromSettings(
  settings?: Partial<SMSSettings> | null
): SMSPermissionsConfig {
  return {
    customerOrderPlaced: Boolean(settings?.notifyCustomerOnOrderPlaced),
    customerOrderConfirmed: Boolean(settings?.notifyCustomerOnConfirmed),
    customerOrderShipped: Boolean(settings?.notifyCustomerOnShipped),
    customerOrderDelivered: Boolean(settings?.notifyCustomerOnDelivered),
    customerOrderCancelled: Boolean(settings?.notifyCustomerOnCancelled),
    adminAlertSms: Boolean(settings?.notifyAdminOnNewOrder),
    reviewRequestSms: Boolean(settings?.notifyCustomerOnReviewRequest),
    paymentVerificationSms: Boolean(settings?.notifyCustomerOnPayment),
    testSms: false,
    manualQuickSms: false,
  };
}

export interface SMSPermissionGroupDef {
  id: 'customer' | 'admin_ops' | 'manual_test';
  titleBn: string;
  items: Array<{
    key: SMSPermissionKey;
    labelBn: string;
    enforcedByBn: string;
  }>;
}

export const SMS_PERMISSION_GROUPS: SMSPermissionGroupDef[] = [
  {
    id: 'customer',
    titleBn: 'কাস্টমার অর্ডার SMS',
    items: [
      { key: 'customerOrderPlaced', labelBn: 'অর্ডার পাওয়ার সময় SMS', enforcedByBn: 'SMS Worker · order_placed' },
      { key: 'customerOrderConfirmed', labelBn: 'অর্ডার কনফার্ম SMS', enforcedByBn: 'SMS Worker · order_confirmed' },
      { key: 'customerOrderShipped', labelBn: 'শিপড / কুরিয়ার ট্র্যাকিং SMS', enforcedByBn: 'SMS Worker · courier_shipped' },
      { key: 'customerOrderDelivered', labelBn: 'ডেলিভার্ড SMS', enforcedByBn: 'SMS Worker · delivered' },
      { key: 'customerOrderCancelled', labelBn: 'অর্ডার ক্যানসেল SMS', enforcedByBn: 'SMS Worker · order_cancelled' },
    ],
  },
  {
    id: 'admin_ops',
    titleBn: 'অ্যাডমিন, রিভিউ ও পেমেন্ট SMS',
    items: [
      { key: 'adminAlertSms', labelBn: 'অ্যাডমিন / মালিক অ্যালার্ট SMS', enforcedByBn: 'SMS Worker · admin_alert' },
      { key: 'paymentVerificationSms', labelBn: 'পেমেন্ট / অগ্রিম যাচাই SMS', enforcedByBn: 'SMS Worker · payment_received' },
      { key: 'reviewRequestSms', labelBn: 'রিভিউ অনুরোধ SMS', enforcedByBn: 'SMS Worker · review_request' },
    ],
  },
  {
    id: 'manual_test',
    titleBn: 'টেস্ট ও হেডার ম্যানুয়াল SMS',
    items: [
      { key: 'testSms', labelBn: 'টেস্ট SMS পাঠানো', enforcedByBn: 'SMS Worker · test_sms' },
      { key: 'manualQuickSms', labelBn: 'হেডার কুইক-SMS (ম্যানুয়াল পাঠানো)', enforcedByBn: 'SMS Worker · Header Quick-SMS' },
    ],
  },
];

export function resolvePermissionKeyForSmsEvent(params: {
  eventType: SMSLog['eventType'];
  isTest?: boolean;
  isManual?: boolean;
  isAdminAlert?: boolean;
}): SMSPermissionKey {
  if (params.isTest || params.eventType === 'test_sms') return 'testSms';
  if (params.isManual || params.eventType === 'custom') return 'manualQuickSms';
  if (params.isAdminAlert || params.eventType === 'admin_alert') return 'adminAlertSms';
  switch (params.eventType) {
    case 'order_placed':
      return 'customerOrderPlaced';
    case 'order_confirmed':
      return 'customerOrderConfirmed';
    case 'courier_shipped':
    case 'out_for_delivery':
      return 'customerOrderShipped';
    case 'delivered':
      return 'customerOrderDelivered';
    case 'order_cancelled':
      return 'customerOrderCancelled';
    case 'payment_received':
      return 'paymentVerificationSms';
    case 'review_request':
      return 'reviewRequestSms';
    default:
      return 'manualQuickSms';
  }
}

// ---------------------------------------------------------------------------
// 7. GUARDS: PERMISSION + BALANCE (t) + COST CAP (m) + QUIET HOURS (r)
// ---------------------------------------------------------------------------

export function isWithinSmsQuietHours(
  now: Date,
  quietHours?: SMSQuietHoursConfig
): boolean {
  if (!quietHours || !quietHours.enabled) return false;
  const parseHHMM = (s: string, fallback: number): number => {
    const [h, m] = String(s || '').split(':').map(Number);
    if (!Number.isFinite(h)) return fallback;
    return (((h % 24) + 24) % 24) * 60 + (Number.isFinite(m) ? Math.max(0, Math.min(59, m)) : 0);
  };
  const startMin = parseHHMM(quietHours.startHour, 22 * 60);
  const endMin = parseHHMM(quietHours.endHour, 8 * 60);
  const currentMin = now.getHours() * 60 + now.getMinutes();
  if (startMin === endMin) return false;
  if (startMin < endMin) return currentMin >= startMin && currentMin < endMin;
  return currentMin >= startMin || currentMin < endMin;
}

export function computeBalanceHealthState(
  balance: SMSBalanceSnapshot | null | undefined,
  lowThresholdBdt?: number | null
): {
  tone: 'unknown' | 'healthy' | 'low' | 'zero';
  labelBn: string;
  isBlocked: boolean;
} {
  if (balance?.isSandbox) {
    return {
      tone: 'healthy',
      labelBn: 'স্যান্ডবক্স মোড — সিমুলেটেড ডেলিভারি (আসল ব্যালেন্স কাটা হয় না)',
      isBlocked: false,
    };
  }
  if (!balance || !balance.supportsBalanceApi || balance.balanceBdt === null) {
    return {
      tone: 'unknown',
      labelBn: 'এই gateway ব্যালেন্স জানায় না',
      isBlocked: false,
    };
  }
  const minCost =
    typeof balance.perSmsRateBdt === 'number' && balance.perSmsRateBdt > 0
      ? balance.perSmsRateBdt
      : 0.01;

  if (balance.balanceBdt <= 0 || balance.balanceBdt < minCost) {
    return {
      tone: 'zero',
      labelBn: 'ব্যালেন্স নেই — SMS পাঠানো যাচ্ছে না',
      isBlocked: true,
    };
  }
  const threshold =
    typeof lowThresholdBdt === 'number' && lowThresholdBdt > 0 ? lowThresholdBdt : 20;
  if (balance.balanceBdt <= threshold) {
    return {
      tone: 'low',
      labelBn: `ব্যালেন্স কম (৳${balance.balanceBdt.toFixed(2)}) — দ্রুত রিচার্জ করুন`,
      isBlocked: false,
    };
  }
  return {
    tone: 'healthy',
    labelBn: `ব্যালেন্স স্বাভাবিক (৳${balance.balanceBdt.toFixed(2)})`,
    isBlocked: false,
  };
}

export function evaluateSmsSendGuard(params: {
  eventType: SMSLog['eventType'];
  isTest?: boolean;
  isManual?: boolean;
  isAdminAlert?: boolean;
  parts: number;
  permissions: SMSPermissionsConfig;
  balanceSnapshot?: SMSBalanceSnapshot | null;
  settings: Partial<SMSSettings>;
  monthlyTally: SMSMonthlyTally;
  now?: Date;
}): {
  allowed: boolean;
  blockStatus?: 'permission_blocked' | 'balance_blocked' | 'cap_paused' | 'queued';
  reasonBn?: string;
  permissionKey: SMSPermissionKey;
} {
  const permissionKey = resolvePermissionKeyForSmsEvent({
    eventType: params.eventType,
    isTest: params.isTest,
    isManual: params.isManual,
    isAdminAlert: params.isAdminAlert,
  });

  // 1. Real SMS Permissions enforcement (§1)
  if (!params.permissions[permissionKey]) {
    return {
      allowed: false,
      blockStatus: 'permission_blocked',
      reasonBn: 'Permissions ট্যাবে এই SMS পাঠানোর অনুমতি বন্ধ আছে।',
      permissionKey,
    };
  }

  // 2. Balance Guard (t): if provider exposes real balance and it cannot afford this SMS -> BLOCK BOTH customer & admin!
  // Sandbox mode uses simulated delivery without balance deduction, so never block on 0 sandbox balance.
  if (
    params.balanceSnapshot &&
    !params.balanceSnapshot.isSandbox &&
    params.balanceSnapshot.supportsBalanceApi &&
    params.balanceSnapshot.balanceBdt !== null
  ) {
    const rate =
      params.balanceSnapshot.perSmsRateBdt ?? params.settings.perSmsRateBdt ?? null;
    const neededBdt =
      typeof rate === 'number' && rate > 0 ? Math.max(1, params.parts) * rate : 0.01;
    if (params.balanceSnapshot.balanceBdt <= 0 || params.balanceSnapshot.balanceBdt < neededBdt) {
      return {
        allowed: false,
        blockStatus: 'balance_blocked',
        reasonBn: 'ব্যালেন্স নেই — SMS পাঠানো যাচ্ছে না',
        permissionKey,
      };
    }
  }

  const isAdmin = Boolean(params.isAdminAlert || params.eventType === 'admin_alert');
  const isManualOrTest = Boolean(params.isTest || params.isManual);

  // 3. Monthly Cost Cap (m): pauses CUSTOMER SMS when cap reached; ADMIN alert SMS keep sending!
  if (!isAdmin && !isManualOrTest && params.monthlyTally.capReached) {
    return {
      allowed: false,
      blockStatus: 'cap_paused',
      reasonBn:
        params.monthlyTally.capReasonBn ||
        'মাসিক SMS সীমা পূর্ণ হয়েছে — কাস্টমার SMS সাময়িকভাবে স্থগিত (অ্যাডমিন অ্যালার্ট চালু আছে)।',
      permissionKey,
    };
  }

  // 4. Customer Quiet Hours (r): holds CUSTOMER SMS inside night window; ADMIN alerts ignore window!
  if (
    !isAdmin &&
    !isManualOrTest &&
    isWithinSmsQuietHours(params.now || new Date(), params.settings.customerQuietHours)
  ) {
    return {
      allowed: false,
      blockStatus: 'queued',
      reasonBn: 'রাতের নীরব সময় (Quiet Hours) — সময় শেষ হলে কাস্টমারকে SMS পাঠানো হবে।',
      permissionKey,
    };
  }

  return { allowed: true, permissionKey };
}

// ---------------------------------------------------------------------------
// 8. MONTHLY TALLY & LOG FIGURES (ZERO CHARTS)
// ---------------------------------------------------------------------------

export function getMonthKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function computeSmsMonthlyTally(
  logs: SMSLog[],
  settings: Partial<SMSSettings>,
  now = new Date()
): SMSMonthlyTally {
  const monthKey = getMonthKey(now);
  let totalParts = 0;
  let customerParts = 0;
  let adminParts = 0;

  for (const log of logs) {
    if (log.status !== 'sent') continue;
    const d = new Date(log.timestamp);
    if (!Number.isFinite(d.getTime()) || getMonthKey(d) !== monthKey) continue;
    const p = Math.max(1, Number(log.parts || computeSmsSegmentsAndCost(log.message).parts || 1));
    totalParts += p;
    if (log.isAdminAlert || log.eventType === 'admin_alert') {
      adminParts += p;
    } else {
      customerParts += p;
    }
  }

  const rate =
    typeof settings.perSmsRateBdt === 'number' && settings.perSmsRateBdt > 0
      ? settings.perSmsRateBdt
      : null;
  const estimatedCostBdt =
    rate !== null ? Math.round(totalParts * rate * 100) / 100 : null;

  const capBdt =
    typeof settings.monthlyCapBdt === 'number' && settings.monthlyCapBdt > 0
      ? settings.monthlyCapBdt
      : null;
  const capParts =
    typeof settings.monthlyCapParts === 'number' && settings.monthlyCapParts > 0
      ? settings.monthlyCapParts
      : null;

  let capReached = false;
  let capReasonBn: string | null = null;
  if (capBdt !== null && estimatedCostBdt !== null && estimatedCostBdt >= capBdt) {
    capReached = true;
    capReasonBn = `মাসিক খরচের সীমা (৳${toBanglaDigits(capBdt)}) পূর্ণ হয়েছে — কাস্টমার SMS স্থগিত।`;
  } else if (capParts !== null && totalParts >= capParts) {
    capReached = true;
    capReasonBn = `মাসিক পার্ট সীমা (${toBanglaDigits(capParts)} পার্ট) পূর্ণ হয়েছে — কাস্টমার SMS স্থগিত।`;
  }

  return {
    monthKey,
    totalParts,
    customerParts,
    adminParts,
    estimatedCostBdt,
    capReached,
    capReasonBn,
  };
}

export interface SMSLogFigures {
  totalSent: number;
  successCount: number;
  failedCount: number;
  blockedOrPausedCount: number;
  totalParts: number;
  testCount: number;
  manualCount: number;
  simulatedCount?: number;
}

export function computeSmsLogFigures(logs: SMSLog[]): SMSLogFigures {
  let totalSent = 0;
  let successCount = 0;
  let failedCount = 0;
  let blockedOrPausedCount = 0;
  let totalParts = 0;
  let testCount = 0;
  let manualCount = 0;
  let simulatedCount = 0;

  for (const log of logs) {
    if (log.isTest || log.eventType === 'test_sms') testCount++;
    if (log.isManual) manualCount++;

    if (log.status === 'sent') {
      totalSent++;
      successCount++;
      totalParts += Math.max(1, Number(log.parts || computeSmsSegmentsAndCost(log.message).parts || 1));
    } else if (log.status === 'simulated') {
      // Honest separation: sandbox simulated deliveries NEVER inflate live sent/delivered counts.
      simulatedCount++;
    } else if (log.status === 'failed') {
      totalSent++;
      failedCount++;
    } else if (
      log.status === 'balance_blocked' ||
      log.status === 'cap_paused' ||
      log.status === 'permission_blocked' ||
      log.status === 'queued'
    ) {
      blockedOrPausedCount++;
    }
  }

  return {
    totalSent,
    successCount,
    failedCount,
    blockedOrPausedCount,
    totalParts,
    testCount,
    manualCount,
    simulatedCount,
  };
}

// ---------------------------------------------------------------------------
// 9. NUMBER RESEARCH (s) — Combined Real Shop Records for Any Normalized Phone
// ---------------------------------------------------------------------------

export interface NumberResearchPaymentEntry {
  orderId: string;
  method: string;
  trxId: string;
  amount: number;
  verified: boolean;
  recordedAt?: string;
}

export interface NumberResearchResult {
  queryRaw: string;
  normalizedPhone: string;
  smsHistory: SMSLog[];
  orders: Array<{
    id: string;
    orderDate: string;
    statusLabelBn: string;
    totalAmount: number;
    paidAmount: number;
    dueAmount: number;
    customerName: string;
  }>;
  payments: NumberResearchPaymentEntry[];
  hasAnyRecords: boolean;
}

export function buildNumberResearchProfile(
  phoneQuery: string,
  data: { smsLogs: SMSLog[]; orders: Order[] }
): NumberResearchResult {
  const normalized = normalizeBDPhoneComparable(phoneQuery);
  if (!normalized) {
    return {
      queryRaw: phoneQuery,
      normalizedPhone: '',
      smsHistory: [],
      orders: [],
      payments: [],
      hasAnyRecords: false,
    };
  }

  const smsHistory = data.smsLogs.filter(
    (log) => normalizeBDPhoneComparable(log.recipientPhone) === normalized
  );

  const matchedOrders = data.orders.filter(
    (o) =>
      normalizeBDPhoneComparable(o.customerMobile) === normalized ||
      normalizeBDPhoneComparable(o.deliveryMobile) === normalized
  );

  const ordersSummary = matchedOrders.map((o) => {
    const fin = computeOrderFinancials(o);
    const stage = normalizeCanonicalStage(o.orderStatus);
    return {
      id: o.id,
      orderDate: o.orderDate || o.createdAt || '',
      statusLabelBn: STAGE_META[stage]?.labelBn || String(o.orderStatus || ''),
      totalAmount: fin.totalAmount,
      paidAmount: fin.paidAmount,
      dueAmount: fin.dueAmount,
      customerName: o.customerName || o.deliveryName || '',
    };
  });

  const payments: NumberResearchPaymentEntry[] = [];
  for (const o of matchedOrders) {
    if (Array.isArray(o.paymentRecords) && o.paymentRecords.length > 0) {
      for (const rec of o.paymentRecords) {
        const legacyRec = rec as unknown as { trxId?: string; status?: string; verified?: boolean };
        payments.push({
          orderId: o.id,
          method: String(rec.method || o.paymentMethod || 'অজানা'),
          trxId: String(rec.transactionId || legacyRec.trxId || '—'),
          amount: Number(rec.amount || 0),
          verified:
            legacyRec.status === 'verified' ||
            Boolean(legacyRec.verified) ||
            (rec.type === 'payment' && Boolean(rec.recordedBy)),
          recordedAt: rec.recordedAt,
        });
      }
    } else if (o.transactionId || Number(o.paidAmount || 0) > 0) {
      payments.push({
        orderId: o.id,
        method: String(o.paymentMethod || 'অজানা'),
        trxId: String(o.transactionId || '—'),
        amount: Number(o.paidAmount || 0),
        verified: String(o.paymentStatus || '').toLowerCase() === 'paid' || String(o.paymentStatus || '').toLowerCase() === 'verified',
        recordedAt: o.orderDate || o.createdAt,
      });
    }
  }

  return {
    queryRaw: phoneQuery,
    normalizedPhone: normalized,
    smsHistory,
    orders: ordersSummary,
    payments,
    hasAnyRecords: smsHistory.length > 0 || ordersSummary.length > 0 || payments.length > 0,
  };
}
