import type {
  ActivityLog,
  ActivityLogEntityType,
  ActivityLogRetentionDays,
  StaffUser,
} from '../../../types';
import {
  formatActivityLogAction,
  formatActivityLogDetails,
  humanizeFieldKey,
  maskSensitiveLogText,
} from '../../../utils/activityLogFormatter';
import { maskGatewayAccountNumber } from '../../../utils/paymentGatewaysHelpers';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnNumber(val: number | string): string {
  const formatted =
    typeof val === 'number' && Number.isFinite(val)
      ? Math.round(val).toLocaleString('en-US')
      : String(val);
  return formatted.replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatCount(val: number | string, isBn = true): string {
  if (isBn) return toBnNumber(val);
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.round(val).toLocaleString('en-US');
  }
  return String(val);
}

export const MODULE_LABELS_BN: Record<string, string> = {
  orders: 'অর্ডার',
  products: 'পণ্য',
  inventory: 'ইনভেন্টরি',
  staff: 'স্টাফ',
  roles: 'রোল ও পারমিশন',
  permissions: 'পারমিশন',
  settings: 'সেটিংস',
  auth: 'লগইন ও নিরাপত্তা',
  accounting: 'অ্যাকাউন্টিং',
  costs: 'খরচ ও লাভ',
  payments: 'পেমেন্ট',
  integration: 'ইন্টিগ্রেশন',
  maintenance: 'মেইনটেন্যান্স',
  coupons: 'কুপন',
  customers: 'কাস্টমার',
  reviews: 'রিভিউ',
  delivery: 'ডেলিভারি',
  'courier khata': 'কুরিয়ার খাতা',
  system: 'সিস্টেম',
  other: 'অন্যান্য',
};

export const MODULE_COLORS: Record<string, string> = {
  orders: '#0F766E',
  products: '#115E59',
  inventory: '#D97706',
  staff: '#0D9488',
  roles: '#14B8A6',
  permissions: '#0F766E',
  settings: '#475569',
  auth: '#DC2626',
  accounting: '#F2A007',
  costs: '#CA8A04',
  payments: '#15803D',
  integration: '#0284C7',
  maintenance: '#EA580C',
  coupons: '#B45309',
  customers: '#0369A1',
  reviews: '#64748B',
  delivery: '#0E7490',
  'courier khata': '#1D4ED8',
  system: '#334155',
  other: '#94A3B8',
};

export const CHART_FALLBACK_PALETTE = [
  '#0F766E',
  '#F2A007',
  '#0E7490',
  '#D97706',
  '#334155',
  '#15803D',
  '#B45309',
  '#0284C7',
  '#DC2626',
  '#64748B',
];

export const MODULE_LABELS_EN: Record<string, string> = {
  orders: 'Orders',
  products: 'Products',
  inventory: 'Inventory',
  staff: 'Staff',
  roles: 'Roles & Permissions',
  permissions: 'Permissions',
  settings: 'Settings',
  auth: 'Login & Security',
  accounting: 'Accounting',
  costs: 'Expenses & Profit',
  payments: 'Payments',
  integration: 'Integrations',
  maintenance: 'Maintenance',
  coupons: 'Coupons',
  customers: 'Customers',
  reviews: 'Reviews',
  delivery: 'Delivery',
  'courier khata': 'Courier Ledger',
  system: 'System',
  other: 'Other',
};

export function normalizeModuleKey(raw?: string | null): string {
  const v = String(raw || 'other').trim().toLowerCase();
  return v || 'other';
}

export function getModuleLabelBn(raw?: string | null): string {
  const key = normalizeModuleKey(raw);
  return MODULE_LABELS_BN[key] || (raw ? String(raw) : 'অন্যান্য');
}

export function getModuleLabel(raw?: string | null, isBn = true): string {
  const key = normalizeModuleKey(raw);
  if (isBn) {
    return MODULE_LABELS_BN[key] || (raw ? String(raw) : 'অন্যান্য');
  }
  return MODULE_LABELS_EN[key] || (raw ? String(raw) : 'Other');
}

export function getModuleColor(raw: string, fallbackIndex = 0): string {
  const key = normalizeModuleKey(raw);
  return MODULE_COLORS[key] || CHART_FALLBACK_PALETTE[fallbackIndex % CHART_FALLBACK_PALETTE.length];
}

export interface ActionCategoryInfo {
  key: string;
  labelBn: string;
  labelEn: string;
  label: string;
  color: string;
}

export function classifyActionType(log: ActivityLog, isBn = true): ActionCategoryInfo {
  const mk = (key: string, labelBn: string, labelEn: string, color: string): ActionCategoryInfo => ({
    key,
    labelBn,
    labelEn,
    label: isBn ? labelBn : labelEn,
    color,
  });

  if (log.isTombstone) {
    return mk('cleanup', 'লগ মুছে ফেলা (টুম্বস্টোন)', 'Log Cleanup (Tombstone)', '#334155');
  }
  const action = String(log.action || '').toLowerCase();
  const mod = normalizeModuleKey(log.module);

  if (action.includes('failed login') || action.includes('login failed')) {
    return mk('failed_login', 'ব্যর্থ লগইন', 'Failed Login', '#DC2626');
  }
  if (action.includes('logged in') || action.includes('login') || mod === 'auth') {
    return mk('login', 'লগইন', 'Login', '#0284C7');
  }
  if (action.includes('permission') || mod === 'permissions' || mod === 'roles') {
    return mk('permission', 'পারমিশন পরিবর্তন', 'Permission Change', '#0F766E');
  }
  if (action.includes('maintenance') || mod === 'maintenance') {
    return mk('maintenance', 'মেইনটেন্যান্স', 'Maintenance', '#EA580C');
  }
  if (action.includes('delete') || action.includes('removed') || action.includes('purge')) {
    return mk('delete', 'মুছে ফেলা', 'Deletion', '#B91C1C');
  }
  if (action.includes('suspend') || action.includes('block')) {
    return mk('suspend', 'স্থগিত / ব্লক', 'Suspend / Block', '#D97706');
  }
  if (
    mod === 'accounting' ||
    mod === 'costs' ||
    mod === 'payments' ||
    action.includes('expense') ||
    action.includes('profit') ||
    action.includes('payment')
  ) {
    return mk('money', 'আর্থিক কাজ', 'Financial Action', '#F2A007');
  }
  if (mod === 'integration' || action.includes('integration') || action.includes('webhook') || action.includes('smtp')) {
    return mk('integration', 'ইন্টিগ্রেশন', 'Integration', '#0E7490');
  }
  if (mod === 'orders' || action.includes('order')) {
    return mk('order', 'অর্ডার কাজ', 'Order Action', '#0F766E');
  }
  if (mod === 'products' || mod === 'inventory' || action.includes('product') || action.includes('stock')) {
    return mk('product', 'পণ্য ও স্টক', 'Products & Stock', '#115E59');
  }
  if (mod === 'staff' || action.includes('staff')) {
    return mk('staff', 'স্টাফ ব্যবস্থাপনা', 'Staff Management', '#14B8A6');
  }
  if (mod === 'settings' || action.includes('setting')) {
    return mk('settings', 'সেটিংস পরিবর্তন', 'Settings Change', '#475569');
  }
  if (mod === 'coupons' || action.includes('coupon')) {
    return mk('coupon', 'কুপন', 'Coupon', '#B45309');
  }
  return mk('other', 'অন্যান্য কাজ', 'Other Action', '#64748B');
}

export interface ActorIdentity {
  key: string;
  label: string;
  roleLabelBn: string;
  roleLabel: string;
  isMuse: boolean;
}

export function getRoleLabelBn(role?: string): string {
  return getRoleLabel(role, true);
}

export function getRoleLabel(role?: string, isBn = true): string {
  const r = String(role || '').trim().toLowerCase().replace(/\s+/g, '_');
  if (r === 'super_admin') return isBn ? 'সুপার অ্যাডমিন' : 'Super Admin';
  if (r === 'admin') return isBn ? 'অ্যাডমিন' : 'Admin';
  if (r === 'manager') return isBn ? 'ম্যানেজার' : 'Manager';
  if (r === 'moderator') return isBn ? 'মডারেটর' : 'Moderator';
  if (r === 'integration') return 'Muse AI';
  if (r === 'system') return isBn ? 'সিস্টেম' : 'System';
  if (r === 'unknown') return isBn ? 'অপরিচিত' : 'Unknown';
  return role || (isBn ? 'স্টাফ' : 'Staff');
}

export function getActorIdentity(log: ActivityLog, isBn = true): ActorIdentity {
  const roleLow = String(log.staffRole || '').toLowerCase();
  const nameRaw = String(log.staffName || 'System').trim();
  const nameLow = nameRaw.toLowerCase();
  const isMuse =
    roleLow === 'integration' ||
    log.source === 'muse_integration' ||
    nameLow.includes('muse ai') ||
    nameLow === 'muse';

  if (isMuse) {
    return {
      key: 'muse_ai',
      label: 'Muse AI',
      roleLabelBn: 'Muse AI',
      roleLabel: 'Muse AI',
      isMuse: true,
    };
  }

  const emailNorm = String(log.staffEmail || '').trim().toLowerCase();
  const key = emailNorm || `name:${nameLow}`;
  const roleLabel = getRoleLabel(log.staffRole, isBn);
  return {
    key,
    label: nameRaw || emailNorm || 'System',
    roleLabelBn: getRoleLabel(log.staffRole, true),
    roleLabel,
    isMuse: false,
  };
}

export function isCurrentUserLog(log: ActivityLog, currentStaff?: StaffUser | null): boolean {
  if (!currentStaff) return false;
  const actor = getActorIdentity(log);
  if (actor.isMuse) return false;
  if (currentStaff.id && log.staffId && currentStaff.id === log.staffId) return true;
  const staffEmail = String(currentStaff.email || '').trim().toLowerCase();
  const logEmail = String(log.staffEmail || '').trim().toLowerCase();
  if (staffEmail && logEmail && staffEmail === logEmail) return true;
  const staffName = String(currentStaff.name || '').trim().toLowerCase();
  const logName = String(log.staffName || '').trim().toLowerCase();
  if (staffName && logName && staffName === logName) return true;
  return false;
}

// ============================================================================
// ASIA/DHAKA TIME & DATE UTILITIES
// ============================================================================

export function getDhakaDateKey(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value || '';
  const m = parts.find((p) => p.type === 'month')?.value || '';
  const day = parts.find((p) => p.type === 'day')?.value || '';
  return y && m && day ? `${y}-${m}-${day}` : '';
}

export function getDhakaHour(ts: string): number {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return -1;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const h = Number(parts.find((p) => p.type === 'hour')?.value);
  return Number.isFinite(h) ? h % 24 : -1;
}

export function formatDhakaAbsolute(ts: string, isBn = true): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return d.toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' });
  }
}

export function formatDhakaShortDate(tsOrYmd: string, isBn = true): string {
  const raw = /^\d{4}-\d{2}-\d{2}$/.test(tsOrYmd) ? `${tsOrYmd}T12:00:00+06:00` : tsOrYmd;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return tsOrYmd;
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
    }).format(d);
  } catch {
    return tsOrYmd;
  }
}

export function formatDhakaFullDate(tsOrYmd: string, isBn = true): string {
  const raw = /^\d{4}-\d{2}-\d{2}$/.test(tsOrYmd) ? `${tsOrYmd}T12:00:00+06:00` : tsOrYmd;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return tsOrYmd;
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return tsOrYmd;
  }
}

export function formatRelativeTime(ts: string, isBn = true, nowMs: number = Date.now()): string {
  const t = Date.parse(ts);
  if (Number.isNaN(t)) return '';
  const diffSec = Math.floor((nowMs - t) / 1000);
  if (diffSec < 45) return isBn ? 'এইমাত্র' : 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return isBn ? `${toBnNumber(diffMin)} মিনিট আগে` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return isBn ? `${toBnNumber(diffHr)} ঘণ্টা আগে` : `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return isBn ? `${toBnNumber(diffDay)} দিন আগে` : `${diffDay}d ago`;
  const diffMonth = Math.floor(diffDay / 30);
  if (diffMonth < 12) return isBn ? `${toBnNumber(diffMonth)} মাস আগে` : `${diffMonth}mo ago`;
  const years = Math.floor(diffDay / 365);
  return isBn ? `${toBnNumber(years)} বছর আগে` : `${years}y ago`;
}

export function formatRelativeBn(ts: string, nowMs: number = Date.now()): string {
  return formatRelativeTime(ts, true, nowMs);
}

// ============================================================================
// WEEKLY SUMMARY & COVERAGE METADATA
// ============================================================================

export function computeWeeklySummary(
  logs: ActivityLog[],
  currentStaff?: StaffUser | null,
  nowMs: number = Date.now(),
  isBn = true
): { selfCount: number; museCount: number; otherStaffCount: number; totalWeek: number; textBn: string; text: string } {
  const cutoff = nowMs - 7 * 24 * 60 * 60 * 1000;
  let selfCount = 0;
  let museCount = 0;
  let otherStaffCount = 0;

  for (const log of logs) {
    if (log.isTombstone) continue;
    const t = Date.parse(log.timestamp);
    if (Number.isNaN(t) || t < cutoff) continue;
    const actor = getActorIdentity(log, isBn);
    if (actor.isMuse) {
      museCount += 1;
    } else if (isCurrentUserLog(log, currentStaff)) {
      selfCount += 1;
    } else {
      otherStaffCount += 1;
    }
  }

  const totalWeek = selfCount + museCount + otherStaffCount;
  const textBn = `গত ৭ দিনে — আপনি ${toBnNumber(selfCount)} টি কাজ · Muse AI ${toBnNumber(museCount)} টি · অন্যান্য সদস্য ${toBnNumber(otherStaffCount)} টি (সপ্তাহে মোট ${toBnNumber(totalWeek)} টি)`;
  const textEn = `Last 7 days — You ${selfCount} · Muse AI ${museCount} · Other members ${otherStaffCount} (Total ${totalWeek})`;
  return {
    selfCount,
    museCount,
    otherStaffCount,
    totalWeek,
    textBn,
    text: isBn ? textBn : textEn,
  };
}

export const WIRED_COVERAGE_POINTS_BN: string[] = [
  'অর্ডার স্ট্যাটাস ও এডিট',
  'পণ্য যোগ/এডিট/মুছা',
  'স্টাফ যোগ/স্থগিত/রোল',
  'লগইন ও ব্যর্থ লগইন',
  'সেটিংস',
  'পারমিশন',
  'হিসাব ও খরচ',
  'ইন্টিগ্রেশন ও টেস্ট',
  'মেইনটেন্যান্স',
];

export const WIRED_COVERAGE_POINTS_EN: string[] = [
  'Order status & edits',
  'Product create/edit/delete',
  'Staff add/suspend/roles',
  'Logins & failed attempts',
  'Settings',
  'Permissions',
  'Accounting & expenses',
  'Integrations & tests',
  'Maintenance',
];

export function computeEntryDateBounds(
  logs: ActivityLog[],
  isBn = true
): { firstDate: string | null; lastDate: string | null } {
  let minMs = Infinity;
  let maxMs = -Infinity;
  let minTs: string | null = null;
  let maxTs: string | null = null;

  for (const log of logs) {
    const ms = Date.parse(log.timestamp);
    if (Number.isNaN(ms)) continue;
    if (ms < minMs) {
      minMs = ms;
      minTs = log.timestamp;
    }
    if (ms > maxMs) {
      maxMs = ms;
      maxTs = log.timestamp;
    }
  }

  return {
    firstDate: minTs ? formatDhakaFullDate(minTs, isBn) : null,
    lastDate: maxTs ? formatDhakaFullDate(maxTs, isBn) : null,
  };
}

// ============================================================================
// SENSITIVE & SUSPICIOUS ("নজর দিন") DETECTION
// ============================================================================

export function isSensitiveActivity(
  log: ActivityLog,
  isBn = true
): { sensitive: boolean; tagBn?: string; tag?: string } {
  const mk = (bn: string, en: string) => ({ sensitive: true, tagBn: bn, tag: isBn ? bn : en });
  if (log.isTombstone) {
    return mk('লগ মুছা হয়েছে', 'Logs Cleaned');
  }
  const action = String(log.action || '').toLowerCase();
  const details = String(log.details || '').toLowerCase();
  const mod = normalizeModuleKey(log.module);

  if (
    action.includes('delete') ||
    action.includes('removed') ||
    action.includes('purge') ||
    action.includes('wipe')
  ) {
    return mk('মুছে ফেলা', 'Deletion');
  }
  if (action.includes('suspend') || action.includes('block')) {
    return mk('স্থগিত/ব্লক', 'Suspended/Blocked');
  }
  if (action.includes('failed login') || action.includes('login failed')) {
    return mk('ব্যর্থ লগইন', 'Failed Login');
  }
  if (
    mod === 'accounting' ||
    mod === 'costs' ||
    mod === 'payments' ||
    log.entityType === 'money' ||
    action.includes('expense') ||
    action.includes('profit') ||
    action.includes('payment') ||
    action.includes('refund')
  ) {
    return mk('আর্থিক', 'Financial');
  }
  if (
    (action.includes('permission') || mod === 'permissions' || mod === 'roles') &&
    (action.includes('off') ||
      action.includes('disable') ||
      action.includes('revoke') ||
      details.includes('→ off') ||
      details.includes('-> off') ||
      details.includes('→ false') ||
      details.includes('-> false') ||
      details.includes('disabled') ||
      details.includes('turned off') ||
      details.includes('revoked'))
  ) {
    return mk('পারমিশন বন্ধ', 'Permission Revoked');
  }
  if (mod === 'maintenance' && (action.includes('enabled') || details.includes('→ on'))) {
    return mk('মেইনটেন্যান্স চালু', 'Maintenance Enabled');
  }
  return { sensitive: false };
}

export const SUSPICIOUS_FAILED_LOGIN_THRESHOLD = 5;
export const SUSPICIOUS_FAILED_LOGIN_WINDOW_MS = 60 * 60 * 1000; // 1 hour
export const SUSPICIOUS_NIGHT_START_HOUR_DHAKA = 1; // 01:00
export const SUSPICIOUS_NIGHT_END_HOUR_DHAKA = 5; // 05:00 (exclusive: 01:00–04:59)

export function detectSuspiciousLogs(logs: ActivityLog[]): Map<string, string[]> {
  const flagged = new Map<string, string[]>();
  const addFlag = (id: string, reason: string) => {
    const existing = flagged.get(id) || [];
    if (!existing.includes(reason)) {
      flagged.set(id, [...existing, reason]);
    }
  };

  // Rule A: 5+ failed logins from the same IP within 1 hour
  const failedByIp = new Map<string, { id: string; ms: number }[]>();
  for (const log of logs) {
    const actionLow = String(log.action || '').toLowerCase();
    const isFailedLogin = actionLow.includes('failed login') || actionLow.includes('login failed');
    const ip = String(log.ipAddress || log.ip || '').trim();
    const ms = Date.parse(log.timestamp);
    if (isFailedLogin && ip && !Number.isNaN(ms)) {
      const list = failedByIp.get(ip) || [];
      list.push({ id: log.id, ms });
      failedByIp.set(ip, list);
    }

    // Rule B: delete or money actions between 01:00–05:00 Asia/Dhaka
    if (!log.isTombstone) {
      const mod = normalizeModuleKey(log.module);
      const isDeleteOrMoney =
        actionLow.includes('delete') ||
        actionLow.includes('removed') ||
        mod === 'accounting' ||
        mod === 'costs' ||
        mod === 'payments' ||
        log.entityType === 'money' ||
        actionLow.includes('expense') ||
        actionLow.includes('profit') ||
        actionLow.includes('refund');
      if (isDeleteOrMoney) {
        const dhakaHour = getDhakaHour(log.timestamp);
        if (dhakaHour >= SUSPICIOUS_NIGHT_START_HOUR_DHAKA && dhakaHour < SUSPICIOUS_NIGHT_END_HOUR_DHAKA) {
          addFlag(log.id, 'গভীর রাতে (০১:০০–০৫:০০) মুছা বা আর্থিক কাজ');
        }
      }
    }
  }

  for (const [ip, entries] of failedByIp.entries()) {
    if (entries.length < SUSPICIOUS_FAILED_LOGIN_THRESHOLD) continue;
    const sorted = [...entries].sort((a, b) => a.ms - b.ms);
    let left = 0;
    for (let right = 0; right < sorted.length; right++) {
      while (sorted[right].ms - sorted[left].ms > SUSPICIOUS_FAILED_LOGIN_WINDOW_MS) {
        left += 1;
      }
      const windowCount = right - left + 1;
      if (windowCount >= SUSPICIOUS_FAILED_LOGIN_THRESHOLD) {
        const msg = `একই IP (${ip}) থেকে ১ ঘণ্টায় ${toBnNumber(windowCount)}+ বার ব্যর্থ লগইন`;
        for (let k = left; k <= right; k++) {
          addFlag(sorted[k].id, msg);
        }
      }
    }
  }

  return flagged;
}

// ============================================================================
// BEFORE -> AFTER DIFF EXTRACTION (Read-only, never rewrites stored text)
// ============================================================================

export interface BeforeAfterItem {
  field: string;
  before: string;
  after: string;
}

function formatDiffVal(key: string, v: any, isBn = true): string {
  if (v === undefined || v === null || v === '') return '—';
  if (typeof v === 'boolean') {
    return v ? (isBn ? 'চালু (সক্রিয়)' : 'ON') : isBn ? 'বন্ধ (নিষ্ক্রিয়)' : 'OFF';
  }
  if (/apikey|secret|password|token|webhookurl|storekey|smtppass/i.test(key)) {
    return isBn ? 'গোপন তথ্য (লুকানো)' : 'Hidden secret';
  }
  if (/accountnumber|bkashnumber|nagadnumber|rocketnumber/i.test(key) && typeof v === 'string') {
    return maskGatewayAccountNumber(v);
  }
  if (typeof v === 'object') {
    try {
      return maskSensitiveLogText(JSON.stringify(v));
    } catch {
      return maskSensitiveLogText(String(v));
    }
  }
  return maskSensitiveLogText(String(v));
}

export function extractBeforeAfterDiff(log: ActivityLog, isBn = true): BeforeAfterItem[] {
  const items: BeforeAfterItem[] = [];

  const beforeObj = log.before !== undefined ? log.before : log.previousData;
  const afterObj = log.after !== undefined ? log.after : log.newData;

  if (
    beforeObj &&
    afterObj &&
    typeof beforeObj === 'object' &&
    typeof afterObj === 'object' &&
    !Array.isArray(beforeObj) &&
    !Array.isArray(afterObj)
  ) {
    const keys = Array.from(new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)]));
    for (const k of keys) {
      const bv = formatDiffVal(k, beforeObj[k], isBn);
      const av = formatDiffVal(k, afterObj[k], isBn);
      if (bv !== av) {
        items.push({ field: k, before: bv, after: av });
      }
    }
    if (items.length > 0) return items;
  } else if (beforeObj !== undefined || afterObj !== undefined) {
    if (beforeObj && typeof beforeObj === 'object' && !Array.isArray(beforeObj) && afterObj === undefined) {
      for (const [k, v] of Object.entries(beforeObj)) {
        items.push({
          field: k,
          before: formatDiffVal(k, v, isBn),
          after: isBn ? 'মুছে ফেলা হয়েছে' : 'Deleted',
        });
      }
      if (items.length > 0) return items;
    } else if (afterObj && typeof afterObj === 'object' && !Array.isArray(afterObj) && beforeObj === undefined) {
      for (const [k, v] of Object.entries(afterObj)) {
        items.push({ field: k, before: '—', after: formatDiffVal(k, v, isBn) });
      }
      if (items.length > 0) return items;
    } else {
      items.push({
        field: isBn ? 'মান' : 'Value',
        before: formatDiffVal('value', beforeObj, isBn),
        after: formatDiffVal('value', afterObj, isBn),
      });
      return items;
    }
  }

  if (log.fromStatus || log.toStatus) {
    items.push({
      field: isBn ? 'স্ট্যাটাস' : 'Status',
      before: log.fromStatus || '—',
      after: log.toStatus || '—',
    });
    return items;
  }

  // Fallback read-only parsing of legacy detail strings containing "A → B" or "A -> B"
  const rawDetails = maskSensitiveLogText(String(log.details || ''));
  const arrowSegments = rawDetails.split(/[|,]/).map((s) => s.trim());
  for (const seg of arrowSegments) {
    const match = seg.match(/^(?:([^:]{1,40}):\s*)?(.+?)\s*(?:→|->)\s*(.+)$/);
    if (match) {
      const rawField = (match[1] || (isBn ? 'পরিবর্তন' : 'Change')).trim();
      const field = humanizeFieldKey(rawField, isBn);
      const before = maskSensitiveLogText(match[2].trim());
      const after = maskSensitiveLogText(match[3].trim());
      if (before && after && before !== after) {
        items.push({ field, before, after });
      }
    }
  }

  return items;
}

// ============================================================================
// ENTITY JUMP LINK RESOLVER
// ============================================================================

export interface EntityJumpTarget {
  entityType: ActivityLogEntityType;
  entityId: string;
  labelBn: string;
  label: string;
}

export function resolveEntityJumpTarget(log: ActivityLog, isBn = true): EntityJumpTarget | null {
  if (log.isTombstone) return null;
  const mod = normalizeModuleKey(log.module);

  if (log.entityType === 'order' || log.orderId || mod === 'orders') {
    const id = log.orderId || log.entityId || log.targetId;
    if (id) {
      const bn = `অর্ডার দেখুন (${id})`;
      return { entityType: 'order', entityId: id, labelBn: bn, label: isBn ? bn : `View Order (${id})` };
    }
  }
  if (log.entityType === 'product' || log.productId || mod === 'products' || mod === 'inventory') {
    const id = log.productId || log.entityId || log.targetId;
    if (id) {
      const bn = `পণ্য দেখুন (${id})`;
      return { entityType: 'product', entityId: id, labelBn: bn, label: isBn ? bn : `View Product (${id})` };
    }
  }
  if (log.entityType === 'staff' || mod === 'staff') {
    const id = log.entityId || log.targetId;
    if (id) {
      const bn = 'স্টাফ প্রোফাইল দেখুন';
      return { entityType: 'staff', entityId: id, labelBn: bn, label: isBn ? bn : 'View Staff Profile' };
    }
  }
  if (log.entityType === 'money' || mod === 'accounting' || mod === 'costs') {
    const bn = 'হিসাবখাতা খুলুন';
    return {
      entityType: 'money',
      entityId: 'accounting',
      labelBn: bn,
      label: isBn ? bn : 'Open Accounting',
    };
  }
  if (log.entityType === 'permission' || mod === 'permissions' || mod === 'roles') {
    const bn = 'পারমিশন সেকশন খুলুন';
    return {
      entityType: 'permission',
      entityId: log.targetId || 'roles',
      labelBn: bn,
      label: isBn ? bn : 'Open Permissions',
    };
  }
  if (log.entityType === 'maintenance' || mod === 'maintenance') {
    const bn = 'মেইনটেন্যান্স খুলুন';
    return {
      entityType: 'maintenance',
      entityId: 'system-maintenance',
      labelBn: bn,
      label: isBn ? bn : 'Open Maintenance',
    };
  }
  if (log.entityType === 'setting' || mod === 'settings') {
    const bn = 'সেটিংস খুলুন';
    return {
      entityType: 'setting',
      entityId: log.targetId || 'settings',
      labelBn: bn,
      label: isBn ? bn : 'Open Settings',
    };
  }
  if (log.entityType === 'coupon' || mod === 'coupons') {
    const bn = 'কুপন খুলুন';
    return {
      entityType: 'coupon',
      entityId: log.targetId || 'coupons',
      labelBn: bn,
      label: isBn ? bn : 'Open Coupons',
    };
  }
  if (log.entityType === 'customer' || mod === 'customers') {
    const bn = 'কাস্টমার খুলুন';
    return {
      entityType: 'customer',
      entityId: log.targetId || 'customers',
      labelBn: bn,
      label: isBn ? bn : 'Open Customers',
    };
  }
  if (log.entityType === 'integration' || mod === 'integration') {
    const bn = 'ইন্টিগ্রেশন খুলুন';
    return {
      entityType: 'integration',
      entityId: log.targetId || 'integration',
      labelBn: bn,
      label: isBn ? bn : 'Open Integrations',
    };
  }
  return null;
}

// ============================================================================
// CONSECUTIVE BURST COLLAPSING
// ============================================================================

export interface SingleLogRow {
  type: 'single';
  id: string;
  log: ActivityLog;
}

export interface BurstLogRow {
  type: 'burst';
  id: string;
  items: ActivityLog[];
  count: number;
  leadLog: ActivityLog;
  actorKey: string;
  actionKey: string;
  newestTimestamp: string;
  oldestTimestamp: string;
}

export type DisplayLogRow = SingleLogRow | BurstLogRow;

export function groupConsecutiveBursts(logs: ActivityLog[]): DisplayLogRow[] {
  const rows: DisplayLogRow[] = [];
  let i = 0;

  while (i < logs.length) {
    const current = logs[i];
    if (current.isTombstone) {
      rows.push({ type: 'single', id: current.id, log: current });
      i += 1;
      continue;
    }

    const actorKey = getActorIdentity(current).key;
    const actionKey = String(current.action || '').trim().toLowerCase();
    const run: ActivityLog[] = [current];

    let j = i + 1;
    while (j < logs.length) {
      const next = logs[j];
      if (next.isTombstone) break;
      const nextActor = getActorIdentity(next).key;
      const nextAction = String(next.action || '').trim().toLowerCase();
      if (nextActor === actorKey && nextAction === actionKey) {
        run.push(next);
        j += 1;
      } else {
        break;
      }
    }

    if (run.length >= 2) {
      rows.push({
        type: 'burst',
        id: `burst-${run[0].id}-${run.length}`,
        items: run,
        count: run.length,
        leadLog: run[0],
        actorKey,
        actionKey,
        newestTimestamp: run[0].timestamp,
        oldestTimestamp: run[run.length - 1].timestamp,
      });
    } else {
      rows.push({
        type: 'single',
        id: current.id,
        log: current,
      });
    }

    i = j;
  }

  return rows;
}

// ============================================================================
// RETENTION FORECAST & TOMBSTONE BUILDER
// ============================================================================

export function computeRetentionCandidates(
  logs: ActivityLog[],
  retentionDays: ActivityLogRetentionDays,
  nowMs: number = Date.now()
): { candidates: ActivityLog[]; cutoffIso: string | null } {
  if (!retentionDays || retentionDays <= 0) {
    return { candidates: [], cutoffIso: null };
  }
  const cutoffMs = nowMs - retentionDays * 24 * 60 * 60 * 1000;
  const cutoffIso = new Date(cutoffMs).toISOString();
  const candidates = logs.filter((log) => {
    if (!log || log.isTombstone) return false;
    const t = Date.parse(log.timestamp);
    return !Number.isNaN(t) && t < cutoffMs;
  });
  return { candidates, cutoffIso };
}

export function buildDeletionTombstone(params: {
  deletedCount: number;
  mode: 'auto' | 'manual_expired' | 'manual_all';
  retentionDays: number | null;
  actorName: string;
  actorEmail?: string;
  actorRole: string;
  actorId?: string;
  nowIso?: string;
  reason?: string;
}): ActivityLog {
  const nowIso = params.nowIso || new Date().toISOString();
  const cleanReason = String(params.reason || '').trim();
  const modeLabelBn =
    params.mode === 'auto'
      ? 'নিজে থেকে (মেয়াদ অনুযায়ী)'
      : params.mode === 'manual_all'
      ? 'হাতে (সব মুছুন)'
      : 'হাতে (মেয়াদের বাইরের গুলো)';
  const dhakaTime = formatDhakaAbsolute(nowIso);
  const details = `${toBnNumber(params.deletedCount)} টি এন্ট্রি মুছা হয়েছে · কে: ${params.actorName}${
    params.actorEmail ? ` (${params.actorEmail})` : ''
  } · কখন: ${dhakaTime} · ধরন: ${modeLabelBn}${
    params.retentionDays ? ` · মেয়াদ: ${toBnNumber(params.retentionDays)} দিন` : ''
  }${cleanReason ? ` · কারণ: ${cleanReason}` : ''}`;

  return {
    id: `tombstone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    staffId: params.actorId || 'super-admin',
    staffName: params.actorName || 'Super Admin',
    staffEmail: params.actorEmail ? params.actorEmail.trim().toLowerCase() : undefined,
    staffRole: params.actorRole || 'super_admin',
    action: 'Activity Log Cleanup',
    module: 'System',
    targetId: params.mode,
    entityType: 'system',
    entityId: params.mode,
    source: 'admin',
    details,
    timestamp: nowIso,
    isTombstone: true,
    tombstoneMeta: {
      deletedCount: params.deletedCount,
      mode: params.mode,
      retentionDays: params.retentionDays,
      deletedBy: params.actorName || 'Super Admin',
      deletedByEmail: params.actorEmail ? params.actorEmail.trim().toLowerCase() : undefined,
      deletedAt: nowIso,
      ...(cleanReason ? { reason: cleanReason } : {}),
    },
  };
}

// ============================================================================
// CSV EXPORT & SINGLE-DAY CLEAN PRINT
// ============================================================================

function escapeCsvCell(val: any): string {
  const s = String(val ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

export function buildActivityLogsCsv(logs: ActivityLog[], isBn = true): string {
  const headers = [
    'Entry ID',
    'Timestamp (Asia/Dhaka)',
    'ISO Timestamp',
    'Staff User',
    'Staff Email',
    'Role',
    'Module',
    'Action Taken',
    'Audit Details',
    'Target ID',
    'IP Address',
    'Device / Browser',
    'Tombstone',
  ];

  const rows = logs.map((l) => [
    escapeCsvCell(l.id),
    escapeCsvCell(formatDhakaAbsolute(l.timestamp, isBn)),
    escapeCsvCell(l.timestamp),
    escapeCsvCell(l.staffName || ''),
    escapeCsvCell(l.staffEmail || ''),
    escapeCsvCell(getRoleLabel(l.staffRole, isBn)),
    escapeCsvCell(getModuleLabel(l.module, isBn)),
    escapeCsvCell(formatActivityLogAction(l.action, isBn)),
    escapeCsvCell(formatActivityLogDetails(l, isBn) || maskSensitiveLogText(l.details || '')),
    escapeCsvCell(l.targetId || ''),
    escapeCsvCell(l.ipAddress || l.ip || ''),
    escapeCsvCell(l.device || ''),
    escapeCsvCell(l.isTombstone ? 'YES' : 'NO'),
  ]);

  return '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
}

export function triggerCsvDownload(csvContent: string, filename: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function printDayActivityLogs(logs: ActivityLog[], dhakaDateYmd: string, isBn = true): void {
  if (typeof document === 'undefined') return;
  const dayLogs = logs.filter((l) => getDhakaDateKey(l.timestamp) === dhakaDateYmd);
  const formattedDay = formatDhakaFullDate(dhakaDateYmd, isBn);

  const rowsHtml =
    dayLogs.length === 0
      ? `<tr><td colspan="6" style="padding:20px;text-align:center;color:#64748b;">${escapeHtml(
          isBn ? 'এই তারিখে কোনো লগ এন্ট্রি নেই।' : 'No activity log entries for this date.'
        )}</td></tr>`
      : dayLogs
          .map((l) => {
            const safeDetails = formatActivityLogDetails(l, isBn) || maskSensitiveLogText(l.details || '');
            const safeAction = formatActivityLogAction(l.action, isBn);
            return `
            <tr>
              <td style="white-space:nowrap;">${escapeHtml(formatDhakaAbsolute(l.timestamp, isBn))}<div style="font-size:10px;color:#64748b;font-family:monospace;">${escapeHtml(l.id)}</div></td>
              <td><strong>${escapeHtml(l.staffName)}</strong><div style="font-size:10px;color:#64748b;">${escapeHtml(getRoleLabel(l.staffRole, isBn))}${l.staffEmail ? ' · ' + escapeHtml(l.staffEmail) : ''}</div></td>
              <td>${escapeHtml(getModuleLabel(l.module, isBn))}</td>
              <td><strong>${escapeHtml(safeAction)}</strong></td>
              <td>${escapeHtml(safeDetails)}${l.targetId ? `<div style="font-size:10px;color:#64748b;font-family:monospace;">Ref: ${escapeHtml(l.targetId)}</div>` : ''}</td>
              <td style="font-family:monospace;font-size:11px;">${escapeHtml(l.ipAddress || l.ip || '—')}${l.device ? `<div style="font-family:sans-serif;font-size:10px;color:#64748b;">${escapeHtml(l.device)}</div>` : ''}</td>
            </tr>
          `;
          })
          .join('');

  const html = `<!DOCTYPE html>
<html lang="${isBn ? 'bn' : 'en'}">
<head>
  <meta charset="utf-8" />
  <title>KenaX BD — ${escapeHtml(isBn ? 'অ্যাক্টিভিটি লগ' : 'Activity Logs')} (${escapeHtml(dhakaDateYmd)})</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: system-ui, -apple-system, 'Noto Sans Bengali', sans-serif; color: #0f172a; margin: 0; font-size: 12px; }
    .hdr { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #0F766E; padding-bottom: 8px; margin-bottom: 14px; }
    .hdr h1 { margin: 0; font-size: 18px; color: #0F766E; }
    .hdr .meta { font-size: 11px; color: #475569; }
    table { width: 100%; border-collapse: collapse; }
    th { background: #FFF9EC; color: #0f172a; text-align: left; font-size: 11px; padding: 7px 8px; border-bottom: 1.5px solid #cbd5e1; }
    td { padding: 7px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; line-height: 1.45; }
  </style>
</head>
<body>
  <div class="hdr">
    <h1>KenaX BD — ${escapeHtml(isBn ? 'অ্যাক্টিভিটি লগ' : 'Activity Logs')} (${escapeHtml(formattedDay)})</h1>
    <div class="meta">${escapeHtml(isBn ? 'মোট এন্ট্রি' : 'Total Entries')}: ${escapeHtml(formatCount(dayLogs.length, isBn))} · ${escapeHtml(isBn ? 'সময় অঞ্চল' : 'Timezone')}: Asia/Dhaka</div>
  </div>
  <table>
    <thead>
      <tr>
        <th>${escapeHtml(isBn ? 'সময় ও আইডি' : 'Time & ID')}</th>
        <th>${escapeHtml(isBn ? 'স্টাফ' : 'Staff')}</th>
        <th>${escapeHtml(isBn ? 'মডিউল' : 'Module')}</th>
        <th>${escapeHtml(isBn ? 'কাজ' : 'Action')}</th>
        <th>${escapeHtml(isBn ? 'বিস্তারিত' : 'Details')}</th>
        <th>${escapeHtml(isBn ? 'আইপি ও ডিভাইস' : 'IP & Device')}</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;

  // Hidden iframe printing (avoids window.open popup blocks inside iframes)
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const docObj = iframe.contentWindow?.document;
  if (docObj) {
    docObj.open();
    docObj.write(html);
    docObj.close();
    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {}
      window.setTimeout(() => {
        try {
          document.body.removeChild(iframe);
        } catch {}
      }, 1500);
    }, 250);
  }
}
