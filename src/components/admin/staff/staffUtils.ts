import { ActivityLog, Order, StaffUser, UserRole } from '../../../types';
import {
  ALL_PERMISSIONS,
  getEffectiveRolePermissions,
  getLiveRoleById,
} from '../../../lib/permissions';
import { normalizeBDPhoneNumber } from '../../../utils/phoneUtils';

export type StaffRoleKey = 'super_admin' | 'admin' | 'manager' | 'moderator';

export const STAFF_ROLE_ORDER: StaffRoleKey[] = ['super_admin', 'admin', 'manager', 'moderator'];

const STAFF_SORT_ROLE_RANK: Record<string, number> = {
  super_admin: 0,
  admin: 1,
  manager: 2,
  moderator: 3,
};

/**
 * Deterministic staff list sorter so rows never flicker or jump order across snapshots.
 * Order: Active -> Suspended -> Removed, then Role hierarchy, then createdAt asc, then ID asc.
 */
export function sortStaffDeterministically(list: StaffUser[]): StaffUser[] {
  return [...list].sort((a, b) => {
    const remA = a.isRemoved ? 1 : 0;
    const remB = b.isRemoved ? 1 : 0;
    if (remA !== remB) return remA - remB;

    const suspA = a.isActive === false || a.status === 'suspended' ? 1 : 0;
    const suspB = b.isActive === false || b.status === 'suspended' ? 1 : 0;
    if (suspA !== suspB) return suspA - suspB;

    const rankA = STAFF_SORT_ROLE_RANK[String(a.role || '').toLowerCase()] ?? 9;
    const rankB = STAFF_SORT_ROLE_RANK[String(b.role || '').toLowerCase()] ?? 9;
    if (rankA !== rankB) return rankA - rankB;

    const timeA = a.createdAt ? Date.parse(a.createdAt) : Number.MAX_SAFE_INTEGER;
    const timeB = b.createdAt ? Date.parse(b.createdAt) : Number.MAX_SAFE_INTEGER;
    const safeA = Number.isFinite(timeA) ? timeA : Number.MAX_SAFE_INTEGER;
    const safeB = Number.isFinite(timeB) ? timeB : Number.MAX_SAFE_INTEGER;
    if (safeA !== safeB) return safeA - safeB;

    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

export interface StaffRoleMeta {
  key: StaffRoleKey;
  labelBn: string;
  labelEn: string;
  chartColor: string;
  badgeClass: string;
  dotClass: string;
}

/**
 * Palette strictly locked to Deep Teal (#0F766E), muted teal/slate/amber tones.
 * Zero purple/indigo anywhere.
 */
export const STAFF_ROLE_META: Record<StaffRoleKey, StaffRoleMeta> = {
  super_admin: {
    key: 'super_admin',
    labelBn: 'সুপার অ্যাডমিন',
    labelEn: 'Super Admin',
    chartColor: '#0F766E',
    badgeClass: 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25',
    dotClass: 'bg-[#0F766E]',
  },
  admin: {
    key: 'admin',
    labelBn: 'অ্যাডমিন',
    labelEn: 'Admin',
    chartColor: '#1E6F7E',
    badgeClass: 'bg-cyan-900/10 text-cyan-900 border-cyan-800/20',
    dotClass: 'bg-[#1E6F7E]',
  },
  manager: {
    key: 'manager',
    labelBn: 'ম্যানেজার',
    labelEn: 'Manager',
    chartColor: '#475569',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-[#475569]',
  },
  moderator: {
    key: 'moderator',
    labelBn: 'মডারেটর',
    labelEn: 'Moderator',
    chartColor: '#B45309',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300/70',
    dotClass: 'bg-[#B45309]',
  },
};

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatNum(value: number | string, isBn: boolean): string {
  return isBn ? toBnDigits(value) : String(value);
}

export function normalizeRoleKey(role: UserRole | string | undefined): string {
  const clean = String(role || 'moderator').trim().toLowerCase();
  if (clean === 'super_admin' || clean === 'admin' || clean === 'manager' || clean === 'moderator') {
    return clean;
  }
  if (/^custom_[a-z0-9_]{2,48}$/.test(clean) || getLiveRoleById(clean)) {
    return clean;
  }
  return 'moderator';
}

const CUSTOM_ROLE_META_THEMES: Record<'teal' | 'cyan' | 'slate' | 'amber', Omit<StaffRoleMeta, 'key' | 'labelBn' | 'labelEn'>> = {
  teal: {
    chartColor: '#0F766E',
    badgeClass: 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25',
    dotClass: 'bg-[#0F766E]',
  },
  cyan: {
    chartColor: '#1E6F7E',
    badgeClass: 'bg-cyan-900/10 text-cyan-900 border-cyan-800/20',
    dotClass: 'bg-[#1E6F7E]',
  },
  slate: {
    chartColor: '#475569',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-[#475569]',
  },
  amber: {
    chartColor: '#B45309',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300/70',
    dotClass: 'bg-[#B45309]',
  },
};

export function getRoleLabel(role: UserRole | string | undefined, isBn: boolean): string {
  const key = normalizeRoleKey(role);
  if (key in STAFF_ROLE_META) {
    const meta = STAFF_ROLE_META[key as StaffRoleKey];
    return isBn ? meta.labelBn : meta.labelEn;
  }
  const live = getLiveRoleById(key);
  if (live) {
    return isBn ? live.nameBn || live.name : live.name || live.nameBn;
  }
  return key;
}

export function getRoleMeta(role: UserRole | string | undefined): StaffRoleMeta {
  const key = normalizeRoleKey(role);
  if (key in STAFF_ROLE_META) {
    return STAFF_ROLE_META[key as StaffRoleKey];
  }
  const live = getLiveRoleById(key);
  const theme = CUSTOM_ROLE_META_THEMES[live?.colorKey || 'teal'] || CUSTOM_ROLE_META_THEMES.teal;
  return {
    key: 'moderator',
    labelBn: live?.nameBn || live?.name || key,
    labelEn: live?.name || live?.nameBn || key,
    ...theme,
  };
}

/**
 * Display-only phone formatter (Fix 6):
 * Normalizes any BD phone format (01712345678, +8801712345678, 8801712-345678, etc.)
 * into `+880 1XXX-XXXXXX` without altering stored data.
 */
export function formatStaffPhoneDisplay(phone: string | null | undefined): string {
  if (!phone || !phone.trim() || phone.trim().toUpperCase() === 'N/A') {
    return '—';
  }
  const normalized = normalizeBDPhoneNumber(phone);
  if (normalized.length === 11 && normalized.startsWith('01')) {
    const body = normalized.slice(1); // 10 digits: 1XXX XXXXXX
    return `+880 ${body.slice(0, 4)}-${body.slice(4)}`;
  }
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('1')) {
    return `+880 ${digits.slice(0, 4)}-${digits.slice(4)}`;
  }
  return phone.trim();
}

const BN_MONTHS_SHORT = [
  'জানু',
  'ফেব্রু',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টে',
  'অক্টো',
  'নভে',
  'ডিসে',
];

const EN_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function parseValidDate(iso?: string | null): Date | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

/**
 * Single consistent Bangla date + time format (Fix 6):
 * e.g. `২২ নভে ২০২৬ · ১৯:০২` (or `22 Nov 2026 · 19:02` in EN mode).
 */
export function formatStaffDateTime(iso: string | null | undefined, isBn: boolean): string {
  const d = parseValidDate(iso);
  if (!d) return isBn ? 'কখনো নয়' : 'Never';
  const day = d.getDate();
  const month = isBn ? BN_MONTHS_SHORT[d.getMonth()] : EN_MONTHS_SHORT[d.getMonth()];
  const year = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const raw = `${day} ${month} ${year} · ${hh}:${mm}`;
  return isBn ? toBnDigits(raw) : raw;
}

export function formatStaffDateOnly(iso: string | null | undefined, isBn: boolean): string {
  const d = parseValidDate(iso);
  if (!d) return '—';
  const day = d.getDate();
  const month = isBn ? BN_MONTHS_SHORT[d.getMonth()] : EN_MONTHS_SHORT[d.getMonth()];
  const year = d.getFullYear();
  const raw = `${day} ${month} ${year}`;
  return isBn ? toBnDigits(raw) : raw;
}

export function isStaffActiveStatus(staff: StaffUser): boolean {
  return !staff.isRemoved && staff.isActive !== false && staff.status !== 'suspended';
}

export function isStaffSuspendedStatus(staff: StaffUser): boolean {
  return !staff.isRemoved && (staff.isActive === false || staff.status === 'suspended');
}

/**
 * Online / Active Session check (Fix 6 & F2):
 * Returns true ONLY on the signed-in user's own record representing their active session.
 * When duplicate records share the signed-in email, matches strictly by `id` first so only
 * the actual signed-in record shows "এখন সক্রিয়" / muted-green dot.
 */
export function isStaffOnlineNow(
  staff: StaffUser,
  currentStaff: StaffUser | null | undefined,
  allStaff: StaffUser[] = []
): boolean {
  if (!currentStaff || !isStaffActiveStatus(staff)) return false;
  if (currentStaff.id && staff.id) {
    if (currentStaff.id === staff.id) return true;
    // If another record in the list explicitly matches currentStaff.id, do not mark a duplicate ID as online
    if (allStaff.some((s) => s.id === currentStaff.id)) return false;
  }
  const curEmail = (currentStaff.email || '').trim().toLowerCase();
  const staffEmail = (staff.email || '').trim().toLowerCase();
  if (!curEmail || curEmail !== staffEmail) return false;
  const sameEmailRows = allStaff.filter(
    (s) => !s.isRemoved && (s.email || '').trim().toLowerCase() === curEmail
  );
  return sameEmailRows.length <= 1;
}

/**
 * Inactive 30+ days hint (F12):
 * Returns true ONLY when `lastLogin` is a valid date older than 30 days, the account is not
 * removed, and it is not currently active in this session. Accounts with NO `lastLogin`
 * are NEVER flagged.
 */
export function isStaffInactive30Days(
  staff: StaffUser,
  currentStaff: StaffUser | null | undefined,
  allStaff: StaffUser[] = [],
  nowMs: number = Date.now()
): boolean {
  if (staff.isRemoved) return false;
  if (isStaffOnlineNow(staff, currentStaff, allStaff)) return false;
  const loginDate = parseValidDate(staff.lastLogin);
  if (!loginDate) return false;
  const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
  return nowMs - loginDate.getTime() >= THIRTY_DAYS_MS;
}

/**
 * Duplicate email detection (Fix 1):
 * Groups non-removed staff records by normalized lowercase email.
 */
export function getDuplicateEmailGroups(staffList: StaffUser[]): Map<string, StaffUser[]> {
  const byEmail = new Map<string, StaffUser[]>();
  for (const s of staffList) {
    if (s.isRemoved) continue;
    const email = (s.email || '').trim().toLowerCase();
    if (!email) continue;
    const existing = byEmail.get(email) || [];
    existing.push(s);
    byEmail.set(email, existing);
  }
  const duplicates = new Map<string, StaffUser[]>();
  for (const [email, rows] of byEmail.entries()) {
    if (rows.length >= 2) {
      duplicates.set(email, rows);
    }
  }
  return duplicates;
}

export interface StaffPermissionSummary {
  grantedCount: number;
  totalCount: number;
  isFullAccess: boolean;
  effectiveKeys: string[];
}

const VALID_PERMISSION_SET = new Set(ALL_PERMISSIONS.map((p) => p.id));

/**
 * True permission count (Fix 3):
 * Full-access roles (`super_admin` or `permissions.includes('*')`) equal `ALL_PERMISSIONS.length`
 * with `isFullAccess: true`. Other roles report their real unique valid permission count.
 */
export function getStaffPermissionSummary(staff: StaffUser): StaffPermissionSummary {
  const totalCount = ALL_PERMISSIONS.length;
  const perms = Array.isArray(staff.permissions) ? staff.permissions : [];
  if (staff.role === 'super_admin' || perms.includes('*')) {
    return {
      grantedCount: totalCount,
      totalCount,
      isFullAccess: true,
      effectiveKeys: ALL_PERMISSIONS.map((p) => p.id),
    };
  }
  const effectiveSource =
    perms.length > 0 ? perms : getEffectiveRolePermissions(staff.role);
  if (effectiveSource.includes('*')) {
    return {
      grantedCount: totalCount,
      totalCount,
      isFullAccess: true,
      effectiveKeys: ALL_PERMISSIONS.map((p) => p.id),
    };
  }
  const uniqueValid: string[] = Array.from(
    new Set<string>(effectiveSource.filter((k): k is string => typeof k === 'string' && VALID_PERMISSION_SET.has(k)))
  );
  return {
    grantedCount: uniqueValid.length,
    totalCount,
    isFullAccess: uniqueValid.length >= totalCount,
    effectiveKeys: uniqueValid,
  };
}

export const MODULE_LABEL_BN: Record<string, string> = {
  Dashboard: 'ড্যাশবোর্ড',
  Orders: 'অর্ডার ব্যবস্থাপনা',
  Products: 'পণ্য ক্যাটালগ',
  Categories: 'ক্যাটাগরি',
  Inventory: 'ইনভেন্টরি ও স্টক',
  Customers: 'ক্রেতা তালিকা',
  Coupons: 'কুপন ও প্রোমো',
  Accounting: 'অ্যাকাউন্টিং ও খরচ',
  Analytics: 'রিপোর্ট ও বিশ্লেষণ',
  Settings: 'স্টোর সেটিংস',
  Staff: 'স্টাফ ও রোল',
  Logs: 'অ্যাক্টিভিটি লগ',
  Content: 'কনটেন্ট ও মার্কেটিং',
  Reviews: 'রিভিউ ও কমেন্ট',
  Suppliers: 'সাপ্লায়ার ও সোর্সিং',
};

export interface RoleCapabilityPreview {
  role: string;
  grantedCount: number;
  totalCount: number;
  isFullAccess: boolean;
  areasBn: string[];
  areasEn: string[];
}

/**
 * Inline Role Capability Preview (F3 + G2):
 * Derived directly from ALL_PERMISSIONS + live role definitions / DEFAULT_ROLE_PERMISSIONS.
 */
export function getRoleCapabilityPreview(role: UserRole | string): RoleCapabilityPreview {
  const roleKey = normalizeRoleKey(role);
  const totalCount = ALL_PERMISSIONS.length;
  const defaults = getEffectiveRolePermissions(roleKey);
  const isFullAccess = roleKey === 'super_admin' || defaults.includes('*');

  if (isFullAccess) {
    const allModules = Array.from(new Set(ALL_PERMISSIONS.map((p) => p.module)));
    return {
      role: roleKey,
      grantedCount: totalCount,
      totalCount,
      isFullAccess: true,
      areasBn: allModules.slice(0, 6).map((m) => MODULE_LABEL_BN[m] || m),
      areasEn: allModules.slice(0, 6),
    };
  }

  const permSet = new Set(defaults.filter((k) => VALID_PERMISSION_SET.has(k)));
  const moduleCounts = new Map<string, number>();
  for (const p of ALL_PERMISSIONS) {
    if (permSet.has(p.id)) {
      moduleCounts.set(p.module, (moduleCounts.get(p.module) || 0) + 1);
    }
  }
  const sortedModules = Array.from(moduleCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([mod]) => mod);

  return {
    role: roleKey,
    grantedCount: permSet.size,
    totalCount,
    isFullAccess: false,
    areasBn: sortedModules.slice(0, 6).map((m) => MODULE_LABEL_BN[m] || m),
    areasEn: sortedModules.slice(0, 6),
  };
}

export interface StaffGuardState {
  isSelf: boolean;
  isLastActiveSuperAdmin: boolean;
  canSuspendOrToggle: boolean;
  canDelete: boolean;
  canDemote: boolean;
  suspendReasonBn?: string;
  suspendReasonEn?: string;
  deleteReasonBn?: string;
  deleteReasonEn?: string;
  demoteReasonBn?: string;
  demoteReasonEn?: string;
}

/**
 * Self-Lockout & Last Active Super Admin Guard (F7):
 * - Signed-in user cannot Suspend or Remove themselves.
 * - Last remaining active Super Admin cannot be suspended, removed, or demoted.
 */
export function getStaffGuardState(
  target: StaffUser,
  staffList: StaffUser[],
  currentStaff: StaffUser | null | undefined
): StaffGuardState {
  const isSelfById = Boolean(currentStaff?.id && target.id && currentStaff.id === target.id);
  const curEmail = (currentStaff?.email || '').trim().toLowerCase();
  const targetEmail = (target.email || '').trim().toLowerCase();
  const sameEmailCount = curEmail
    ? staffList.filter((s) => !s.isRemoved && (s.email || '').trim().toLowerCase() === curEmail).length
    : 0;
  const isSelf = isSelfById || (Boolean(curEmail) && curEmail === targetEmail && sameEmailCount <= 1);

  const activeSuperAdmins = staffList.filter(
    (s) => s.role === 'super_admin' && isStaffActiveStatus(s)
  );
  const isTargetActiveSuper = target.role === 'super_admin' && isStaffActiveStatus(target);
  const isLastActiveSuperAdmin = isTargetActiveSuper && activeSuperAdmins.length <= 1;

  let canSuspendOrToggle = true;
  let suspendReasonBn: string | undefined;
  let suspendReasonEn: string | undefined;

  if (isSelf && isStaffActiveStatus(target)) {
    canSuspendOrToggle = false;
    suspendReasonBn = 'নিজের অ্যাকাউন্ট স্থগিত করা যাবে না';
    suspendReasonEn = 'You cannot suspend your own account';
  } else if (isLastActiveSuperAdmin) {
    canSuspendOrToggle = false;
    suspendReasonBn = 'সর্বশেষ সক্রিয় সুপার অ্যাডমিন স্থগিত করা যাবে না';
    suspendReasonEn = 'Cannot suspend the last active Super Admin';
  }

  let canDelete = true;
  let deleteReasonBn: string | undefined;
  let deleteReasonEn: string | undefined;

  if (isSelf) {
    canDelete = false;
    deleteReasonBn = 'নিজের অ্যাকাউন্ট মুছে ফেলা যাবে না';
    deleteReasonEn = 'You cannot remove your own account';
  } else if (isLastActiveSuperAdmin) {
    canDelete = false;
    deleteReasonBn = 'সর্বশেষ সক্রিয় সুপার অ্যাডমিন মুছে ফেলা যাবে না';
    deleteReasonEn = 'Cannot remove the last active Super Admin';
  }

  let canDemote = true;
  let demoteReasonBn: string | undefined;
  let demoteReasonEn: string | undefined;

  if (isLastActiveSuperAdmin) {
    canDemote = false;
    demoteReasonBn = 'সর্বশেষ সক্রিয় সুপার অ্যাডমিনের রোল কমানো যাবে না';
    demoteReasonEn = 'Cannot demote the last active Super Admin';
  }

  return {
    isSelf,
    isLastActiveSuperAdmin,
    canSuspendOrToggle,
    canDelete,
    canDemote,
    suspendReasonBn,
    suspendReasonEn,
    deleteReasonBn,
    deleteReasonEn,
    demoteReasonBn,
    demoteReasonEn,
  };
}

export interface StaffActivitySnapshot {
  ordersHandledCount: number | null; // null if orders array wasn't supplied
  recordedActionsCount: number | null; // null if activityLogs wasn't supplied
  recentActions: ActivityLog[];
  loginEvents: ActivityLog[]; // F9: strictly real recorded login events, empty if not recorded
}

/**
 * Strictly derived activity snapshot (F1 & F9) from existing `orders` & `activityLogs`.
 * Never invents metrics.
 */
export function computeStaffActivitySnapshot(
  staff: StaffUser,
  orders?: Order[],
  activityLogs?: ActivityLog[]
): StaffActivitySnapshot {
  const targetId = (staff.id || '').trim();
  const targetEmail = (staff.email || '').trim().toLowerCase();
  const targetName = (staff.name || '').trim().toLowerCase();

  let ordersHandledCount: number | null = null;
  if (Array.isArray(orders)) {
    let count = 0;
    for (const o of orders) {
      const anyOrder = o as any;
      const matchesId =
        targetId &&
        (anyOrder.handledByStaffId === targetId ||
          anyOrder.confirmedByStaffId === targetId ||
          anyOrder.assignedTo === targetId);
      const matchesName =
        targetName &&
        ((typeof anyOrder.handledByStaffName === 'string' &&
          anyOrder.handledByStaffName.trim().toLowerCase() === targetName) ||
          (typeof anyOrder.confirmedByStaffName === 'string' &&
            anyOrder.confirmedByStaffName.trim().toLowerCase() === targetName) ||
          (typeof anyOrder.assignedTo === 'string' &&
            anyOrder.assignedTo.trim().toLowerCase() === targetName));
      if (matchesId || matchesName) {
        count += 1;
      }
    }
    ordersHandledCount = count;
  }

  let recordedActionsCount: number | null = null;
  let recentActions: ActivityLog[] = [];
  let loginEvents: ActivityLog[] = [];

  if (Array.isArray(activityLogs)) {
    const matchedLogs = activityLogs.filter((log) => {
      const logStaffId = (log.staffId || '').trim();
      const logStaffName = (log.staffName || '').trim().toLowerCase();
      const logTarget = (log.targetId || '').trim().toLowerCase();
      const byActor =
        (targetId && logStaffId === targetId) ||
        (targetName && logStaffName === targetName) ||
        (targetEmail && logStaffName === targetEmail);
      const isLoginForUser =
        /login|sign[\s-]*in/i.test(log.action || '') &&
        (byActor || (targetEmail && logTarget === targetEmail));
      return byActor || isLoginForUser;
    });

    const sorted = [...matchedLogs].sort((a, b) => {
      const ta = parseValidDate(a.timestamp)?.getTime() || 0;
      const tb = parseValidDate(b.timestamp)?.getTime() || 0;
      return tb - ta;
    });

    recordedActionsCount = sorted.length;
    recentActions = sorted.slice(0, 6);
    loginEvents = sorted
      .filter((log) => /login|sign[\s-]*in/i.test(log.action || ''))
      .slice(0, 10);
  }

  return {
    ordersHandledCount,
    recordedActionsCount,
    recentActions,
    loginEvents,
  };
}

export function getStaffInitials(name?: string | null): string {
  const clean = (name || '').trim();
  if (!clean) return 'ST';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

/**
 * Formula-injection safe CSV cell escaping (F6).
 */
function csvCell(raw: string | number | null | undefined): string {
  let str = String(raw ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Export filtered staff list as UTF-8 BOM CSV (F6). Never includes passwords or private notes.
 */
export function exportStaffCsv(rows: StaffUser[], isBn: boolean, currentStaff?: StaffUser | null, allStaff: StaffUser[] = []): void {
  const headers = isBn
    ? ['নাম', 'ইমেইল', 'ফোন', 'রোল', 'পারমিশন', 'অবস্থা', 'যোগদান', 'সর্বশেষ লগইন']
    : ['Name', 'Email', 'Phone', 'Role', 'Permissions', 'Status', 'Joined', 'Last Login'];

  const lines = [headers.map(csvCell).join(',')];

  for (const s of rows) {
    const perm = getStaffPermissionSummary(s);
    const permLabel = perm.isFullAccess
      ? isBn
        ? `${toBnDigits(perm.grantedCount)} (সব)`
        : `${perm.grantedCount} (All)`
      : formatNum(perm.grantedCount, isBn);
    const statusLabel = s.isRemoved
      ? isBn
        ? 'অপসারিত'
        : 'Removed'
      : isStaffSuspendedStatus(s)
      ? isBn
        ? 'স্থগিত'
        : 'Suspended'
      : isBn
      ? 'সক্রিয়'
      : 'Active';
    const lastLoginLabel = isStaffOnlineNow(s, currentStaff, allStaff)
      ? isBn
        ? 'এখন সক্রিয়'
        : 'Active now'
      : formatStaffDateTime(s.lastLogin, isBn);

    lines.push(
      [
        s.name || '',
        s.email || '',
        formatStaffPhoneDisplay(s.phone),
        getRoleLabel(s.role, isBn),
        permLabel,
        statusLabel,
        formatStaffDateOnly(s.createdAt, isBn),
        lastLoginLabel,
      ]
        .map(csvCell)
        .join(',')
    );
  }

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `kenax-staff-${dateTag}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeHtml(text: string | number | null | undefined): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Print filtered staff list via hidden iframe (F6 — no window.open, XSS-escaped, zero passwords).
 */
export function printStaffList(
  rows: StaffUser[],
  filterSummary: string,
  isBn: boolean,
  currentStaff?: StaffUser | null,
  allStaff: StaffUser[] = []
): void {
  const title = isBn ? 'স্টাফ তালিকা — KenaX BD' : 'Staff Directory — KenaX BD';
  const generated = formatStaffDateTime(new Date().toISOString(), isBn);

  const tableRowsHtml = rows
    .map((s) => {
      const perm = getStaffPermissionSummary(s);
      const permText = perm.isFullAccess
        ? isBn
          ? `${toBnDigits(perm.grantedCount)} (সব)`
          : `${perm.grantedCount} (All)`
        : formatNum(perm.grantedCount, isBn);
      const statusText = s.isRemoved
        ? isBn
          ? 'অপসারিত'
          : 'Removed'
        : isStaffSuspendedStatus(s)
        ? isBn
          ? 'স্থগিত'
          : 'Suspended'
        : isBn
        ? 'সক্রিয়'
        : 'Active';
      const lastLoginText = isStaffOnlineNow(s, currentStaff, allStaff)
        ? isBn
          ? 'এখন সক্রিয়'
          : 'Active now'
        : formatStaffDateTime(s.lastLogin, isBn);

      return `<tr>
        <td>${escapeHtml(s.name)}</td>
        <td>${escapeHtml(s.email)}</td>
        <td>${escapeHtml(formatStaffPhoneDisplay(s.phone))}</td>
        <td>${escapeHtml(getRoleLabel(s.role, isBn))}</td>
        <td>${escapeHtml(permText)}</td>
        <td>${escapeHtml(statusText)}</td>
        <td>${escapeHtml(formatStaffDateOnly(s.createdAt, isBn))}</td>
        <td>${escapeHtml(lastLoginText)}</td>
      </tr>`;
    })
    .join('');

  const html = `<!doctype html>
<html lang="${isBn ? 'bn' : 'en'}">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; padding: 24px; margin: 0; }
  h1 { font-size: 18px; margin: 0 0 6px; color: #0F766E; }
  .meta { font-size: 12px; color: #475569; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  th { background: #f8fafc; font-weight: 700; color: #334155; }
  tr:nth-child(even) td { background: #fffdf8; }
</style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">${escapeHtml(filterSummary)} · ${escapeHtml(generated)}</div>
  <table>
    <thead>
      <tr>
        <th>${escapeHtml(isBn ? 'নাম' : 'Name')}</th>
        <th>${escapeHtml(isBn ? 'ইমেইল' : 'Email')}</th>
        <th>${escapeHtml(isBn ? 'ফোন' : 'Phone')}</th>
        <th>${escapeHtml(isBn ? 'রোল' : 'Role')}</th>
        <th>${escapeHtml(isBn ? 'পারমিশন' : 'Permissions')}</th>
        <th>${escapeHtml(isBn ? 'অবস্থা' : 'Status')}</th>
        <th>${escapeHtml(isBn ? 'যোগদান' : 'Joined')}</th>
        <th>${escapeHtml(isBn ? 'সর্বশেষ লগইন' : 'Last Login')}</th>
      </tr>
    </thead>
    <tbody>${tableRowsHtml}</tbody>
  </table>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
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
      } finally {
        window.setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1200);
      }
    }, 200);
  } else if (iframe.parentNode) {
    iframe.parentNode.removeChild(iframe);
  }
}
