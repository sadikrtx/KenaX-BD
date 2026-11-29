import type { ActivityLog } from '../types';
import { maskGatewayAccountNumber } from './paymentGatewaysHelpers';

interface FieldLabel {
  bn: string;
  en: string;
}

const FIELD_LABELS: Record<string, FieldLabel> = {
  // Staff attribution fields
  handledByStaffId: { bn: 'দায়িত্বপ্রাপ্ত স্টাফ', en: 'Assigned Staff' },
  handledByStaffName: { bn: 'দায়িত্বপ্রাপ্ত স্টাফ', en: 'Assigned Staff' },
  handledByStaffRole: { bn: 'স্টাফ ভূমিকা', en: 'Staff Role' },
  confirmedByStaffId: { bn: 'নিশ্চিতকারী স্টাফ', en: 'Confirmed By Staff' },
  confirmedByStaffName: { bn: 'নিশ্চিতকারী স্টাফ', en: 'Confirmed By Staff' },
  confirmedByStaffRole: { bn: 'নিশ্চিতকারী ভূমিকা', en: 'Confirmer Role' },
  createdByStaffId: { bn: 'তৈরিকারী স্টাফ', en: 'Created By Staff' },
  createdByStaffName: { bn: 'তৈরিকারী স্টাফ', en: 'Created By Staff' },
  confirmedAt: { bn: 'নিশ্চিতকরণের সময়', en: 'Confirmed At' },

  // Order status & payment
  orderStatus: { bn: 'অর্ডার স্ট্যাটাস', en: 'Order Status' },
  status: { bn: 'স্ট্যাটাস', en: 'Status' },
  paymentStatus: { bn: 'পেমেন্ট স্ট্যাটাস', en: 'Payment Status' },
  paymentMethod: { bn: 'পেমেন্ট মাধ্যম', en: 'Payment Method' },
  transactionId: { bn: 'ট্রানজেকশন আইডি', en: 'Transaction ID' },
  totalAmount: { bn: 'মোট মূল্য', en: 'Total Amount' },
  subtotal: { bn: 'সাবটোটাল', en: 'Subtotal' },
  deliveryCharge: { bn: 'ডেলিভারি চার্জ', en: 'Delivery Charge' },
  discount: { bn: 'ছাড়', en: 'Discount' },
  discountAmount: { bn: 'ছাড়ের পরিমাণ', en: 'Discount Amount' },
  couponCode: { bn: 'কুপন কোড', en: 'Coupon Code' },
  paidAmount: { bn: 'পরিশোধিত টাকা', en: 'Paid Amount' },
  dueAmount: { bn: 'বকেয়া টাকা', en: 'Due Amount' },
  advanceAmount: { bn: 'অগ্রিম টাকা', en: 'Advance Amount' },
  codAmount: { bn: 'ক্যাশ অন ডেলিভারি', en: 'COD Amount' },

  // Delivery & courier
  courierName: { bn: 'কুরিয়ার', en: 'Courier' },
  trackingNumber: { bn: 'ট্র্যাকিং নম্বর', en: 'Tracking Number' },
  consignmentId: { bn: 'কনসাইনমেন্ট আইডি', en: 'Consignment ID' },
  courierStatus: { bn: 'কুরিয়ার স্ট্যাটাস', en: 'Courier Status' },
  deliveryZone: { bn: 'ডেলিভারি এলাকা', en: 'Delivery Zone' },
  deliveryAddress: { bn: 'ডেলিভারি ঠিকানা', en: 'Delivery Address' },
  fullAddress: { bn: 'পূর্ণাঙ্গ ঠিকানা', en: 'Full Address' },
  address: { bn: 'ঠিকানা', en: 'Address' },
  division: { bn: 'বিভাগ', en: 'Division' },
  district: { bn: 'জেলা', en: 'District' },
  upazila: { bn: 'উপজেলা', en: 'Upazila' },
  area: { bn: 'এলাকা', en: 'Area' },
  deliveryInstructions: { bn: 'ডেলিভারি নির্দেশনা', en: 'Delivery Instructions' },

  // Customer info
  customerName: { bn: 'গ্রাহকের নাম', en: 'Customer Name' },
  customerMobile: { bn: 'গ্রাহকের মোবাইল', en: 'Customer Mobile' },
  customerEmail: { bn: 'গ্রাহকের ইমেইল', en: 'Customer Email' },
  deliveryName: { bn: 'প্রাপকের নাম', en: 'Recipient Name' },
  deliveryMobile: { bn: 'প্রাপকের মোবাইল', en: 'Recipient Mobile' },
  customerNotes: { bn: 'গ্রাহকের নোট', en: 'Customer Note' },
  adminNotes: { bn: 'অ্যাডমিন নোট', en: 'Admin Note' },
  internalNote: { bn: 'অভ্যন্তরীণ নোট', en: 'Internal Note' },
  manualTag: { bn: 'কাস্টমার ট্যাগ', en: 'Customer Tag' },
  isBlocked: { bn: 'ব্লক স্ট্যাটাস', en: 'Block Status' },

  // Order items / metadata
  items: { bn: 'অর্ডারের পণ্য', en: 'Order Items' },
  timeline: { bn: 'টাইমলাইন', en: 'Timeline' },
  isTestOrder: { bn: 'টেস্ট অর্ডার চিহ্ন', en: 'Test Order Flag' },
  updatedAt: { bn: 'সর্বশেষ আপডেট', en: 'Last Updated' },
  stock: { bn: 'স্টক', en: 'Stock' },
  price: { bn: 'মূল্য', en: 'Price' },
  regularPrice: { bn: 'নিয়মিত মূল্য', en: 'Regular Price' },
  discountPrice: { bn: 'ছাড় মূল্য', en: 'Discount Price' },
  name: { bn: 'নাম', en: 'Name' },
  role: { bn: 'ভূমিকা', en: 'Role' },
  permissions: { bn: 'পারমিশন', en: 'Permissions' },
  accountNumber: { bn: 'অ্যাকাউন্ট নম্বর', en: 'Account Number' },
  accountType: { bn: 'অ্যাকাউন্ট ধরন', en: 'Account Type' },
  txType: { bn: 'লেনদেনের ধরন', en: 'Transaction Type' },
  bkashNumber: { bn: 'বিকাশ নম্বর', en: 'bKash Number' },
  bkashType: { bn: 'বিকাশ ধরন', en: 'bKash Type' },
  nagadNumber: { bn: 'নগদ নম্বর', en: 'Nagad Number' },
  nagadType: { bn: 'নগদ ধরন', en: 'Nagad Type' },
  rocketNumber: { bn: 'রকেট নম্বর', en: 'Rocket Number' },
  paymentGateways: { bn: 'পেমেন্ট গেটওয়ে', en: 'Payment Gateways' },
  paymentInstructionsNotice: { bn: 'পেমেন্ট নির্দেশনা নোটিশ', en: 'Payment Notice' },
  enableCod: { bn: 'ক্যাশ অন ডেলিভারি', en: 'Cash on Delivery' },
  enableFullPayment: { bn: 'পূর্ণ অগ্রিম পেমেন্ট', en: 'Full Advance Payment' },
  enableDeliveryOnlyPayment: { bn: 'শুধু ডেলিভারি চার্জ', en: 'Delivery Fee Only' },
  productName: { bn: 'পণ্যের নাম', en: 'Product Name' },
  category: { bn: 'ক্যাটাগরি', en: 'Category' },
  sku: { bn: 'এসকেইউ', en: 'SKU' },
  courierOrderId: { bn: 'কুরিয়ার অর্ডার আইডি', en: 'Courier Order ID' },
  courierTrackingCode: { bn: 'ট্র্যাকিং কোড', en: 'Tracking Code' },
  fraudScore: { bn: 'ফ্রড স্কোর', en: 'Fraud Score' },
  riskLevel: { bn: 'ঝুঁকির মাত্রা', en: 'Risk Level' },
  pixelId: { bn: 'পিক্সেল আইডি', en: 'Pixel ID' },
  senderEmail: { bn: 'প্রেরকের ইমেইল', en: 'Sender Email' },
  senderName: { bn: 'প্রেরকের নাম', en: 'Sender Name' },
  apiKey: { bn: 'এপিআই কী', en: 'API Key' },
  secretKey: { bn: 'সিক্রেট কী', en: 'Secret Key' },
  capiToken: { bn: 'সিএপিআই টোকেন', en: 'CAPI Token' },
  botToken: { bn: 'বট টোকেন', en: 'Bot Token' },
};

const ORDER_STATUS_BN: Record<string, string> = {
  pending: 'পেন্ডিং',
  confirmed: 'নিশ্চিত',
  processing: 'প্রসেসিং',
  packed: 'প্যাকড',
  shipped: 'শিপড',
  'in transit': 'ট্রানজিটে',
  in_transit: 'ট্রানজিটে',
  delivered: 'ডেলিভার্ড',
  cancelled: 'বাতিল',
  canceled: 'বাতিল',
  returned: 'ফেরত',
  'partial returned': 'আংশিক ফেরত',
  partial_returned: 'আংশিক ফেরত',
  failed: 'ব্যর্থ',
  'delivery failed': 'ডেলিভারি ব্যর্থ',
};

const ROLE_LABELS: Record<string, FieldLabel> = {
  super_admin: { bn: 'সুপার অ্যাডমিন', en: 'Super Admin' },
  admin: { bn: 'অ্যাডমিন', en: 'Admin' },
  manager: { bn: 'ম্যানেজার', en: 'Manager' },
  moderator: { bn: 'মডারেটর', en: 'Moderator' },
  staff: { bn: 'স্টাফ', en: 'Staff' },
};

const ACTION_TRANSLATIONS: Record<string, FieldLabel> = {
  'order updated': { bn: 'অর্ডার আপডেট করা হয়েছে', en: 'Order Updated' },
  'order created': { bn: 'নতুন অর্ডার তৈরি করা হয়েছে', en: 'Order Created' },
  'order confirmed': { bn: 'অর্ডার নিশ্চিত করা হয়েছে', en: 'Order Confirmed' },
  'order status updated': { bn: 'অর্ডার স্ট্যাটাস পরিবর্তন', en: 'Order Status Updated' },
  'order cancelled': { bn: 'অর্ডার বাতিল করা হয়েছে', en: 'Order Cancelled' },
  'order delivered': { bn: 'অর্ডার ডেলিভার্ড হয়েছে', en: 'Order Delivered' },
  'order returned': { bn: 'অর্ডার ফেরত এসেছে', en: 'Order Returned' },
  'order deleted': { bn: 'অর্ডার মুছে ফেলা হয়েছে', en: 'Order Deleted' },
  'staff assigned': { bn: 'স্টাফ নির্ধারণ করা হয়েছে', en: 'Staff Assigned' },
  'product created': { bn: 'নতুন পণ্য যোগ করা হয়েছে', en: 'Product Created' },
  'product updated': { bn: 'পণ্য আপডেট করা হয়েছে', en: 'Product Updated' },
  'product deleted': { bn: 'পণ্য মুছে ফেলা হয়েছে', en: 'Product Deleted' },
  'settings updated': { bn: 'সেটিংস আপডেট করা হয়েছে', en: 'Settings Updated' },
  'alert settings updated': { bn: 'অ্যালার্ট সেটিংস আপডেট', en: 'Alert Settings Updated' },
  'alert rule updated': { bn: 'অ্যালার্ট রুল আপডেট', en: 'Alert Rule Updated' },
  'alert rule created': { bn: 'নতুন অ্যালার্ট রুল তৈরি', en: 'Alert Rule Created' },
  'staff created': { bn: 'নতুন স্টাফ যোগ করা হয়েছে', en: 'Staff Created' },
  'staff updated': { bn: 'স্টাফ তথ্য আপডেট', en: 'Staff Updated' },
  'staff login': { bn: 'স্টাফ লগইন', en: 'Staff Login' },
  'admin login': { bn: 'অ্যাডমিন লগইন', en: 'Admin Login' },
  login: { bn: 'লগইন', en: 'Login' },
  logout: { bn: 'লগআউট', en: 'Logout' },
  'review approved': { bn: 'রিভিউ অনুমোদিত', en: 'Review Approved' },
  'review rejected': { bn: 'রিভিউ প্রত্যাখ্যাত', en: 'Review Rejected' },
  'coupon created': { bn: 'কুপন তৈরি করা হয়েছে', en: 'Coupon Created' },
  'coupon updated': { bn: 'কুপন আপডেট করা হয়েছে', en: 'Coupon Updated' },
  'expense added': { bn: 'খরচ যোগ করা হয়েছে', en: 'Expense Added' },
  'muse custom permission added': { bn: 'Muse কাস্টম পারমিশন যুক্ত', en: 'Muse Custom Permission Added' },
  'muse custom permission updated': { bn: 'Muse কাস্টম পারমিশন আপডেট', en: 'Muse Custom Permission Updated' },
  'muse custom permission deleted': { bn: 'Muse কাস্টম পারমিশন মুছে ফেলা', en: 'Muse Custom Permission Deleted' },
  'muse permission updated': { bn: 'Muse পারমিশন আপডেট', en: 'Muse Permission Updated' },
  'muse permissions updated': { bn: 'Muse পারমিশন আপডেট', en: 'Muse Permissions Updated' },
  'payment gateways updated': { bn: 'পেমেন্ট গেটওয়ে আপডেট', en: 'Payment Gateways Updated' },
  'payment gateway updated': { bn: 'পেমেন্ট গেটওয়ে আপডেট', en: 'Payment Gateway Updated' },
  'payment methods updated': { bn: 'পেমেন্ট মাধ্যম আপডেট', en: 'Payment Methods Updated' },
  'courier booked': { bn: 'কুরিয়ারে বুকিং সম্পন্ন', en: 'Courier Booked' },
  'courier assigned': { bn: 'কুরিয়ার নির্ধারণ করা হয়েছে', en: 'Courier Assigned' },
  'integration connected': { bn: 'ইন্টিগ্রেশন সংযুক্ত হয়েছে', en: 'Integration Connected' },
  'integration disconnected': { bn: 'ইন্টিগ্রেশন বিচ্ছিন্ন হয়েছে', en: 'Integration Disconnected' },
  'role updated': { bn: 'রোল আপডেট করা হয়েছে', en: 'Role Updated' },
  'fraud check': { bn: 'ফ্রড চেক সম্পন্ন', en: 'Fraud Check Completed' },
};

/**
 * Masks payment receiving numbers and secret API keys/tokens/passwords
 * anywhere they appear in log details, diffs, CSV exports, or print views.
 */
export function maskSensitiveLogText(text: string): string {
  const input = String(text || '');
  if (!input) return '';

  let masked = input;

  // 1. Redact Bearer tokens and prefixed secret keys (AIza..., sk-..., EAAG..., knx_..., re_..., whsec_...)
  masked = masked.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer ••••••••');
  masked = masked.replace(
    /\b(AIza|sk-|pk_|rk_|re_|whsec_|knx_|EAAG|EAA)[A-Za-z0-9_-]{8,}\b/g,
    (_full, prefix: string) => `${prefix}••••••••`
  );

  // 2. Redact key=value / key: value credential pairs
  masked = masked.replace(
    /\b(api[_-]?key|secret[_-]?key|capi[_-]?token|events[_-]?api[_-]?token|bot[_-]?token|access[_-]?token|smtp[_-]?pass|app[_-]?password|password|webhook[_-]?url|webhook[_-]?secret|store[_-]?key|client[_-]?secret|permanent[_-]?key)\b(\s*[:=]\s*)([^\s,;|\n)]+)/gi,
    (_full, keyName: string, sep: string) => `${keyName}${sep}••••••••`
  );

  // 3. Mask payment receiving numbers following gateway/payment labels
  // e.g. "bKash Personal: 01887713212 (Personal), Nagad: 01887713212 (Merchant)"
  masked = masked.replace(
    /(\b(?:bKash|Nagad|Rocket|Upay|Cellfin|বিকাশ|নগদ|রকেট|উপায়|bkashNumber|nagadNumber|rocketNumber|accountNumber)\b[^:\n,;]{0,30}[:=]\s*)(\+?88)?(01\d[\d\s-]{6,13}\d|\d{8,18})/gi,
    (_full, prefix: string, _cc: string, num: string) =>
      `${prefix}${maskGatewayAccountNumber(num.replace(/\s+/g, ''))}`
  );

  // 4. Catch any remaining Bangladesh mobile / account numbers when sentence relates to payment gateways/methods
  if (
    /(?:payment\s+method|payment\s+gateway|updated\s+payment|পেমেন্ট\s+মাধ্যম|পেমেন্ট\s+গেটওয়ে|receiving\s+number)/i.test(
      masked
    )
  ) {
    masked = masked.replace(
      /\b(?:\+?88)?(01[3-9]\d[\d-]{7,10})\b/g,
      (_full, num: string) => maskGatewayAccountNumber(num)
    );
  }

  return masked;
}

/**
 * Converts any camelCase / snake_case field key to a clean human-readable label.
 */
export function humanizeFieldKey(key: string, isBn = true): string {
  const clean = String(key || '').trim();
  if (!clean) return '';
  const known = FIELD_LABELS[clean];
  if (known) return isBn ? known.bn : known.en;

  // Try case-insensitive lookup
  const lower = clean.toLowerCase();
  for (const [k, label] of Object.entries(FIELD_LABELS)) {
    if (k.toLowerCase() === lower) {
      return isBn ? label.bn : label.en;
    }
  }

  // Fallback: split camelCase and underscores into readable Title Case words
  const words = clean
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function formatFieldValue(key: string, value: unknown, isBn: boolean): string {
  if (value === null || value === undefined || value === '') {
    return isBn ? 'খালি' : 'empty';
  }
  if (typeof value === 'boolean') {
    return value ? (isBn ? 'হ্যাঁ' : 'Yes') : isBn ? 'না' : 'No';
  }
  if (/apikey|secret|password|token|webhookurl|storekey|smtppass/i.test(key)) {
    return isBn ? 'গোপন তথ্য (লুকানো)' : 'Hidden';
  }
  if (typeof value === 'number') {
    if (/amount|price|charge|discount|total|subtotal|paid|due|cod/i.test(key)) {
      return `৳${value.toLocaleString(isBn ? 'bn-BD' : 'en-US')}`;
    }
    return String(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return isBn ? 'খালি' : 'empty';
    if (/accountnumber|bkashnumber|nagadnumber|rocketnumber/i.test(key)) {
      return maskGatewayAccountNumber(trimmed);
    }
    const lower = trimmed.toLowerCase();
    if (key === 'orderStatus' || key === 'status') {
      return isBn ? ORDER_STATUS_BN[lower] || trimmed : trimmed;
    }
    if (key === 'handledByStaffRole' || key === 'confirmedByStaffRole' || key === 'role') {
      const rl = ROLE_LABELS[lower];
      return rl ? (isBn ? rl.bn : rl.en) : trimmed;
    }
    const safeTrimmed = maskSensitiveLogText(trimmed);
    return safeTrimmed.length > 90 ? `${safeTrimmed.slice(0, 87)}...` : safeTrimmed;
  }
  if (Array.isArray(value)) {
    return isBn ? `${value.length}টি আইটেম` : `${value.length} items`;
  }
  return isBn ? 'আপডেট করা হয়েছে' : 'Updated';
}

/**
 * Builds a clean, human-readable sentence describing an order update
 * from its before/after change maps. Never emits raw field keys.
 */
export function formatOrderUpdateSummary(params: {
  orderId: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  changedKeys?: string[];
  isBn?: boolean;
}): string {
  const { orderId, before = {}, after = {}, changedKeys = [], isBn = true } = params;
  const rawKeys =
    Object.keys(after).length > 0
      ? Object.keys(after)
      : changedKeys.length > 0
      ? changedKeys
      : Object.keys(before);

  const keySet = new Set(rawKeys);
  const parts: string[] = [];

  // Collapse staff handler triple (handledByStaffId / Name / Role) into one clean human clause
  if (
    keySet.has('handledByStaffId') ||
    keySet.has('handledByStaffName') ||
    keySet.has('handledByStaffRole')
  ) {
    const staffName = String(after.handledByStaffName || '').trim();
    const staffRoleRaw = String(after.handledByStaffRole || '').trim().toLowerCase();
    const roleLabel = ROLE_LABELS[staffRoleRaw]
      ? isBn
        ? ROLE_LABELS[staffRoleRaw].bn
        : ROLE_LABELS[staffRoleRaw].en
      : '';
    if (staffName) {
      parts.push(
        isBn
          ? `দায়িত্বপ্রাপ্ত স্টাফ: ${staffName}${roleLabel ? ` (${roleLabel})` : ''}`
          : `Assigned staff: ${staffName}${roleLabel ? ` (${roleLabel})` : ''}`
      );
    } else if (after.handledByStaffId === '' || after.handledByStaffName === '') {
      parts.push(isBn ? 'দায়িত্বপ্রাপ্ত স্টাফ: অনির্ধারিত' : 'Assigned staff: Unassigned');
    } else {
      parts.push(isBn ? 'দায়িত্বপ্রাপ্ত স্টাফ আপডেট' : 'Assigned staff updated');
    }
    keySet.delete('handledByStaffId');
    keySet.delete('handledByStaffName');
    keySet.delete('handledByStaffRole');
  }

  // Collapse confirmer triple (confirmedByStaffId / Name / Role)
  if (
    keySet.has('confirmedByStaffId') ||
    keySet.has('confirmedByStaffName') ||
    keySet.has('confirmedByStaffRole')
  ) {
    const confirmer = String(after.confirmedByStaffName || '').trim();
    if (confirmer) {
      parts.push(
        isBn ? `নিশ্চিতকারী স্টাফ: ${confirmer}` : `Confirmed by: ${confirmer}`
      );
    } else {
      parts.push(isBn ? 'নিশ্চিতকারী স্টাফ আপডেট' : 'Confirmer updated');
    }
    keySet.delete('confirmedByStaffId');
    keySet.delete('confirmedByStaffName');
    keySet.delete('confirmedByStaffRole');
  }

  // Drop purely technical timestamp/timeline noise when other meaningful fields exist
  if (keySet.size > 1) {
    keySet.delete('updatedAt');
    keySet.delete('timeline');
  }

  const seenLabels = new Set<string>();
  for (const key of Array.from(keySet).slice(0, 6)) {
    const label = humanizeFieldKey(key, isBn);
    if (!label || seenLabels.has(label)) continue;
    seenLabels.add(label);

    const hasAfter = Object.prototype.hasOwnProperty.call(after, key);
    const hasBefore = Object.prototype.hasOwnProperty.call(before, key);

    if (hasAfter && hasBefore && typeof after[key] !== 'object' && typeof before[key] !== 'object') {
      const bVal = formatFieldValue(key, before[key], isBn);
      const aVal = formatFieldValue(key, after[key], isBn);
      if (bVal !== aVal) {
        parts.push(`${label}: ${bVal} → ${aVal}`);
      } else {
        parts.push(`${label}: ${aVal}`);
      }
    } else if (hasAfter) {
      const aVal = formatFieldValue(key, after[key], isBn);
      parts.push(`${label}: ${aVal}`);
    } else {
      parts.push(label);
    }
  }

  const cleanOrderId = String(orderId || '').replace(/^#/, '');
  if (parts.length === 0) {
    return isBn
      ? `অর্ডার #${cleanOrderId} আপডেট করা হয়েছে।`
      : `Order #${cleanOrderId} was updated.`;
  }

  return isBn
    ? `অর্ডার #${cleanOrderId} — ${parts.join(' · ')}`
    : `Order #${cleanOrderId} — ${parts.join(' · ')}`;
}

/**
 * Translates raw action strings into clean, human-readable Bangla or English.
 */
export function formatActivityLogAction(action: string, isBn = true): string {
  const clean = String(action || '').trim();
  if (!clean) return isBn ? 'কার্যক্রম আপডেট' : 'Activity Updated';
  const lower = clean.toLowerCase();
  const exact = ACTION_TRANSLATIONS[lower];
  if (exact) return isBn ? exact.bn : exact.en;

  if (isBn) {
    if (lower.includes('permission') && lower.includes('added')) return 'কাস্টম পারমিশন যুক্ত';
    if (lower.includes('permission') && lower.includes('updated')) return 'পারমিশন আপডেট';
    if (lower.includes('permission') && lower.includes('deleted')) return 'পারমিশন মুছে ফেলা';
    if (lower.includes('order') && lower.includes('status')) return 'অর্ডার স্ট্যাটাস পরিবর্তন';
    if (lower.includes('order') && lower.includes('confirm')) return 'অর্ডার নিশ্চিত করা হয়েছে';
    if (lower.includes('order') && lower.includes('update')) return 'অর্ডার আপডেট করা হয়েছে';
    if (lower.includes('payment') && lower.includes('update')) return 'পেমেন্ট গেটওয়ে আপডেট';
    if (lower.includes('setting')) return 'সেটিংস আপডেট করা হয়েছে';
    if (lower.includes('login')) return 'লগইন';
  }
  return clean;
}

const RAW_KEY_LIST_RE =
  /^Updated\s+order\s+#?([A-Za-z0-9_-]+)\s*\(([^)]+)\)\.?$/i;

const CAMEL_OR_SNAKE_FIELD_TOKEN_RE =
  /\b(?:handledByStaffId|handledByStaffName|handledByStaffRole|confirmedByStaffId|confirmedByStaffName|confirmedByStaffRole|createdByStaffId|createdByStaffName|orderStatus|paymentStatus|paymentMethod|paymentGateways|paymentInstructionsNotice|enableCod|enableFullPayment|enableDeliveryOnlyPayment|accountNumber|bkashNumber|nagadNumber|rocketNumber|courierName|courierOrderId|courierTrackingCode|trackingNumber|consignmentId|deliveryCharge|totalAmount|paidAmount|dueAmount|discountAmount|regularPrice|discountPrice|productName|customerName|customerMobile|customerEmail|deliveryName|deliveryMobile|deliveryAddress|fullAddress|adminNotes|customerNotes|deliveryInstructions|isTestOrder|isBlocked|manualTag|fraudScore|riskLevel|updatedAt|confirmedAt)\b/g;

function localizeSystemLogPhrase(text: string, isBn: boolean): string {
  if (!isBn) return text;
  let out = text;
  out = out.replace(
    /^Staff updated payment methods:\s*/i,
    'স্টাফ পেমেন্ট মাধ্যম আপডেট করেছেন: '
  );
  out = out.replace(/^Updated settings\b/i, 'সেটিংস আপডেট করা হয়েছে');
  out = out.replace(/^Updated product\b/i, 'পণ্য আপডেট করা হয়েছে');
  out = out.replace(/^Created product\b/i, 'নতুন পণ্য যোগ করা হয়েছে');
  out = out.replace(/^Deleted product\b/i, 'পণ্য মুছে ফেলা হয়েছে');
  return out;
}

/**
 * Formats ANY activity log entry (both newly written and legacy stored entries)
 * into a clean, human-readable sentence with labelled values and masked secrets/numbers.
 * Raw camelCase field names never reach the UI.
 */
export function formatActivityLogDetails(
  log: Partial<
    Pick<
      ActivityLog,
      'action' | 'details' | 'orderId' | 'targetId' | 'before' | 'after' | 'fromStatus' | 'toStatus' | 'module'
    >
  >,
  isBn = true
): string {
  const rawDetails = maskSensitiveLogText(String(log.details || '').trim());
  const afterMap =
    log.after && typeof log.after === 'object' ? (log.after as Record<string, unknown>) : undefined;
  const beforeMap =
    log.before && typeof log.before === 'object' ? (log.before as Record<string, unknown>) : undefined;

  // 1. Legacy pattern: "Updated order KB-12345 (handledByStaffId, handledByStaffName, handledByStaffRole)"
  const legacyMatch = rawDetails.match(RAW_KEY_LIST_RE);
  if (legacyMatch) {
    const matchedOrderId = legacyMatch[1] || log.orderId || log.targetId || '';
    const listedKeys = legacyMatch[2]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return maskSensitiveLogText(
      formatOrderUpdateSummary({
        orderId: matchedOrderId,
        before: beforeMap,
        after: afterMap,
        changedKeys: listedKeys,
        isBn,
      })
    );
  }

  // 2. If details is empty, synthesize from structured fields
  if (!rawDetails) {
    if (log.orderId && (afterMap || beforeMap)) {
      return maskSensitiveLogText(
        formatOrderUpdateSummary({
          orderId: log.orderId,
          before: beforeMap,
          after: afterMap,
          isBn,
        })
      );
    }
    if (log.fromStatus && log.toStatus) {
      const fromLbl = isBn
        ? ORDER_STATUS_BN[log.fromStatus.toLowerCase()] || log.fromStatus
        : log.fromStatus;
      const toLbl = isBn
        ? ORDER_STATUS_BN[log.toStatus.toLowerCase()] || log.toStatus
        : log.toStatus;
      const prefix = log.orderId
        ? isBn
          ? `অর্ডার #${log.orderId} — `
          : `Order #${log.orderId} — `
        : '';
      return `${prefix}${isBn ? 'স্ট্যাটাস' : 'Status'}: ${fromLbl} → ${toLbl}`;
    }
    if (log.orderId) {
      return isBn ? `অর্ডার #${log.orderId}` : `Order #${log.orderId}`;
    }
    if (log.targetId) {
      return isBn ? `রেফারেন্স: ${log.targetId}` : `Reference: ${log.targetId}`;
    }
    return '';
  }

  // 3. If raw details contain any known camelCase field keys (e.g. inside parentheses or comma lists),
  //    replace them cleanly and collapse duplicate labels.
  if (CAMEL_OR_SNAKE_FIELD_TOKEN_RE.test(rawDetails)) {
    CAMEL_OR_SNAKE_FIELD_TOKEN_RE.lastIndex = 0;

    // If this is an order log with structured before/after, prefer full structured summary
    if ((log.orderId || log.targetId) && afterMap && Object.keys(afterMap).length > 0) {
      return maskSensitiveLogText(
        formatOrderUpdateSummary({
          orderId: String(log.orderId || log.targetId || ''),
          before: beforeMap,
          after: afterMap,
          isBn,
        })
      );
    }

    // Otherwise replace raw field tokens in-place and deduplicate adjacent repeated labels
    const replaced = localizeSystemLogPhrase(
      rawDetails.replace(CAMEL_OR_SNAKE_FIELD_TOKEN_RE, (tok) =>
        humanizeFieldKey(tok, isBn)
      ),
      isBn
    );
    // Clean up duplicated labels like "(দায়িত্বপ্রাপ্ত স্টাফ, দায়িত্বপ্রাপ্ত স্টাফ, স্টাফ ভূমিকা)"
    return maskSensitiveLogText(
      replaced.replace(/\(([^)]+)\)/g, (_full, inner: string) => {
        const uniqueParts = Array.from(
          new Set(
            inner
              .split(',')
              .map((p) => p.trim())
              .filter(Boolean)
          )
        );
        return `(${uniqueParts.join(', ')})`;
      })
    );
  }

  return maskSensitiveLogText(localizeSystemLogPhrase(rawDetails, isBn));
}
