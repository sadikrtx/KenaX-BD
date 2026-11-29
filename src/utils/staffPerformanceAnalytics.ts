import {
  ActivityLog,
  Order,
  Review,
  StaffAttendanceRecord,
  StaffAttendanceSource,
  StaffAttendanceStatus,
  StaffBonusRuleType,
  StaffLeaveRequest,
  StaffPerformanceMemberConfig,
  StaffPerformanceScoreWeights,
  StaffPerformanceSettings,
  StaffSalaryDeduction,
  StaffSalaryRecord,
  StaffUser,
  UserRole,
} from '../types';
import { deduplicateOrdersById, getCanonicalOrderBucket } from './salesAnalytics';

export const DHAKA_TIMEZONE = 'Asia/Dhaka';

export type StaffPerfPeriodKey = 'all' | 'today' | '7d' | '30d' | 'this_month' | 'custom';
export type StaffRoleFilterKey = 'all' | 'moderator' | 'manager' | 'admin';

export interface AggregatedPerfStaffMember {
  key: string;
  safeDocId: string;
  email: string;
  displayName: string;
  primaryName: string;
  aliases: string[];
  role: UserRole;
  avatar?: string;
  phone?: string;
  ownerNote: string;
  primaryStaffId: string;
  staffIds: Set<string>;
  lowerNames: Set<string>;
  isActive: boolean;
  isRemoved: boolean;
  joinedAtMs: number | null;
  lastLoginTs: number | null;
  lastKnownTs: number | null;
  recordCount: number;
  rawStaffRecord: StaffUser;
}

export interface PeriodBounds {
  startMs: number | null;
  endMs: number | null;
  prevStartMs: number | null;
  prevEndMs: number | null;
  startDateKey: string | null;
  endDateKey: string | null;
  dayCount: number;
}

export interface StaffInHandWorkload {
  inHandOrders: Order[];
  inHandCount: number;
  oldestOrderAgeHours: number | null;
  oldestOrderId: string | null;
  hasOver24h: boolean;
  over24hCount: number;
}

export interface StaffSpeedMetrics {
  avgOrderToConfirmMinutes: number | null;
  avgConfirmToShipMinutes: number | null;
  timedConfirmCount: number;
  timedShipCount: number;
  missingTimestampCount: number;
}

export interface StaffQualityMetrics {
  returnedCount: number;
  failedDeliveryCount: number;
  totalReturnAndFailCount: number;
  statusCorrectionsCount: number;
}

export interface StaffCallsAndNotesMetrics {
  callsCount: number;
  notesCount: number;
}

export interface StaffPeakPatternMetrics {
  bestWeekdayIndex: number | null;
  bestWeekdayLabelBn: string | null;
  bestWeekdayCount: number;
  peakHourStart: number | null; // 0-23
  peakHourLabelBn: string | null;
  peakHourCount: number;
}

export interface StaffCustomerRatingMetrics {
  averageRating: number | null;
  linkedReviewCount: number;
  reviews: Review[];
}

export interface SixMonthTrendBucket {
  monthKey: string; // YYYY-MM
  labelBn: string;
  labelEn: string;
  handledCount: number;
  deliveredCount: number;
  deliveredRevenue: number;
}

export interface StaffDailyActiveSpan {
  dateKey: string;
  firstActivityMs: number;
  lastActivityMs: number;
  durationMinutes: number;
}

export interface ResolvedDayAttendance {
  staffKey: string;
  dateKey: string;
  status: StaffAttendanceStatus | 'not_yet' | 'scheduled';
  shortCodeBn: 'হা' | 'অন' | 'ছু' | 'সা' | 'অ' | 'নি' | 'ছু*' | '—';
  labelBn: string;
  source: StaffAttendanceSource | 'auto_derived';
  isLate: boolean;
  lateMinutes: number;
  checkInTimeIso?: string;
  leaveRequestId?: string;
  note?: string;
}

export interface MonthlyAttendanceSummary {
  monthKey: string; // YYYY-MM
  presentDays: number;
  halfDays: number;
  absentDays: number;
  leaveDays: number;
  weeklyOffDays: number;
  lateDays: number;
  workingDaysElapsed: number;
  effectivePresentUnits: number; // present + 0.5 * half_day
  attendanceRatePct: number | null;
  days: ResolvedDayAttendance[];
}

export interface MonthlyPerformanceScoreBreakdown {
  totalScore: number | null; // 0..100 or null when no data
  deliveryRatePct: number | null;
  deliveryWeight: number;
  deliveryPoints: number | null;
  attendanceRatePct: number | null;
  attendanceWeight: number;
  attendancePoints: number | null;
  targetProgressPct: number | null;
  targetWeight: number;
  targetPoints: number | null;
  appliedWeightSum: number;
}

export interface StaffBonusAndSalarySummary {
  bonusType: StaffBonusRuleType;
  bonusValue: number;
  earnedBonusTaka: number;
  hasBaseSalary: boolean;
  monthlyBaseSalary: number | null;
  totalPayableTaka: number;
}

export interface StaffMemberFullAnalytics {
  member: AggregatedPerfStaffMember;
  handledOrders: Order[];
  confirmedCount: number;
  pendingAssignedCount: number;
  processingCount: number;
  deliveredCount: number;
  cancelledCount: number;
  returnedCount: number;
  failedDeliveryCount: number;
  deliveredRevenue: number;
  successRate: number | null;
  returnRate: number | null;
  auditActionsCount: number;
  reviewsModeratedCount: number;
  activeDaysCount: number;
  lastActiveMs: number | null;
  logs: ActivityLog[];
  // Deltas vs equal-length previous period
  prevConfirmedCount: number;
  prevDeliveredCount: number;
  prevDeliveredRevenue: number;
  prevSuccessRate: number | null;
  confirmedDeltaPct: number | null;
  deliveredDeltaPct: number | null;
  revenueDeltaPct: number | null;
  successRateDeltaPts: number | null;
  // Detailed sections
  speed: StaffSpeedMetrics;
  workload: StaffInHandWorkload;
  quality: StaffQualityMetrics;
  callsAndNotes: StaffCallsAndNotesMetrics;
  peakPattern: StaffPeakPatternMetrics;
  customerRating: StaffCustomerRatingMetrics;
  sixMonthTrend: SixMonthTrendBucket[];
  dailySpans: StaffDailyActiveSpan[];
  avgDailySpanMinutes: number | null;
  isInactive7d: boolean;
  // Targets & Team avg comparison
  orderTarget: number | null;
  revenueTarget: number | null;
  orderTargetProgressPct: number | null;
  revenueTargetProgressPct: number | null;
  vsTeamAvgHandledDiffPct: number | null;
  vsTeamAvgDeliveredDiffPct: number | null;
  // Bonus & Score
  bonusAndSalary: StaffBonusAndSalarySummary;
}

const ROLE_PRIORITY: Record<string, number> = {
  super_admin: 5,
  admin: 4,
  manager: 3,
  moderator: 2,
  staff: 1,
};

const WEEKDAY_NAMES_BN = [
  'রবিবার',
  'সোমবার',
  'মঙ্গলবার',
  'বুধবার',
  'বৃহস্পতিবার',
  'শুক্রবার',
  'শনিবার',
];

const MONTH_SHORT_BN = [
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

const MONTH_SHORT_EN = [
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

export function toBnDigitsPerf(input: string | number): string {
  return String(input).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
}

export function parsePerfTimestampMs(raw: unknown): number | null {
  if (!raw) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === 'function') {
      const ms = obj.toDate().getTime();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000;
    }
  }
  const parsed = new Date(String(raw)).getTime();
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function toDhakaDateKey(ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DHAKA_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  } catch {
    const d = new Date(ms + 6 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  }
}

export function getDhakaHourAndMinute(ms: number): { hour: number; minute: number; weekday: number } {
  const d = new Date(ms + 6 * 3600 * 1000);
  return {
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    weekday: d.getUTCDay(),
  };
}

export function getWeekdayFromDateKey(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return 0;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDaysToDhakaDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function enumerateDateKeysBetween(fromKey: string, toKey: string): string[] {
  if (!fromKey || !toKey || fromKey > toKey) return [];
  const list: string[] = [];
  let cur = fromKey;
  let guard = 0;
  while (cur <= toKey && guard < 400) {
    list.push(cur);
    cur = addDaysToDhakaDateKey(cur, 1);
    guard++;
  }
  return list;
}

export function dhakaDateKeyToStartEndMs(dateKey: string): { startMs: number; endMs: number } {
  const [y, m, d] = dateKey.split('-').map(Number);
  // Asia/Dhaka is UTC+06:00 (no DST)
  const startMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) - 6 * 3600 * 1000;
  const endMs = Date.UTC(y, m - 1, d, 23, 59, 59, 999) - 6 * 3600 * 1000;
  return { startMs, endMs };
}

export function computePeriodBounds(
  period: StaffPerfPeriodKey,
  customFrom: string,
  customTo: string,
  nowMs: number = Date.now()
): PeriodBounds {
  const todayKey = toDhakaDateKey(nowMs);
  const { endMs: endOfToday } = dhakaDateKeyToStartEndMs(todayKey);

  if (period === 'all') {
    return {
      startMs: null,
      endMs: null,
      prevStartMs: null,
      prevEndMs: null,
      startDateKey: null,
      endDateKey: null,
      dayCount: 30,
    };
  }

  let startKey = todayKey;
  let endKey = todayKey;

  if (period === 'today') {
    startKey = todayKey;
    endKey = todayKey;
  } else if (period === '7d') {
    startKey = addDaysToDhakaDateKey(todayKey, -6);
    endKey = todayKey;
  } else if (period === '30d') {
    startKey = addDaysToDhakaDateKey(todayKey, -29);
    endKey = todayKey;
  } else if (period === 'this_month') {
    startKey = `${todayKey.slice(0, 7)}-01`;
    endKey = todayKey;
  } else if (period === 'custom') {
    startKey = customFrom || addDaysToDhakaDateKey(todayKey, -29);
    endKey = customTo || todayKey;
    if (startKey > endKey) {
      const tmp = startKey;
      startKey = endKey;
      endKey = tmp;
    }
  }

  const { startMs } = dhakaDateKeyToStartEndMs(startKey);
  const { endMs: rawEndMs } = dhakaDateKeyToStartEndMs(endKey);
  const endMs = period === 'custom' ? rawEndMs : Math.min(rawEndMs, endOfToday);

  const days = enumerateDateKeysBetween(startKey, endKey);
  const dayCount = Math.max(1, days.length);
  const prevEndKey = addDaysToDhakaDateKey(startKey, -1);
  const prevStartKey = addDaysToDhakaDateKey(prevEndKey, -(dayCount - 1));
  const { startMs: prevStartMs } = dhakaDateKeyToStartEndMs(prevStartKey);
  const { endMs: prevEndMs } = dhakaDateKeyToStartEndMs(prevEndKey);

  return {
    startMs,
    endMs,
    prevStartMs,
    prevEndMs,
    startDateKey: startKey,
    endDateKey: endKey,
    dayCount,
  };
}

export function normalizeStaffSafeDocId(rawKey: string): string {
  return (
    String(rawKey || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_@.-]/g, '_')
      .slice(0, 120) || 'unknown_staff'
  );
}

export function aggregatePerfStaffMembers(staffList: StaffUser[]): AggregatedPerfStaffMember[] {
  const grouped = new Map<string, StaffUser[]>();

  for (const staff of staffList || []) {
    if (!staff) continue;
    const normEmail = String(staff.email || '').trim().toLowerCase();
    const key = normEmail || `id:${staff.id}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.push(staff);
    } else {
      grouped.set(key, [staff]);
    }
  }

  const result: AggregatedPerfStaffMember[] = [];

  for (const [key, records] of grouped.entries()) {
    const sorted = [...records].sort((a, b) => {
      const aTs =
        parsePerfTimestampMs(a.lastLogin) ??
        parsePerfTimestampMs(a.updatedAt) ??
        parsePerfTimestampMs(a.createdAt) ??
        0;
      const bTs =
        parsePerfTimestampMs(b.lastLogin) ??
        parsePerfTimestampMs(b.updatedAt) ??
        parsePerfTimestampMs(b.createdAt) ??
        0;
      return bTs - aTs;
    });

    const primaryRecord = sorted[0];
    const primaryName = String(primaryRecord.name || primaryRecord.email || 'Staff').trim();

    const seenLower = new Set<string>([primaryName.toLowerCase()]);
    const aliases: string[] = [];
    for (const rec of sorted) {
      const candidate = String(rec.name || '').trim();
      if (candidate && !seenLower.has(candidate.toLowerCase())) {
        seenLower.add(candidate.toLowerCase());
        aliases.push(candidate);
      }
    }

    const displayName = aliases.length > 0 ? `${primaryName} (${aliases.join(', ')})` : primaryName;

    let bestRole: UserRole = primaryRecord.role;
    let bestRoleScore = ROLE_PRIORITY[String(bestRole)] ?? 0;
    for (const rec of sorted) {
      const score = ROLE_PRIORITY[String(rec.role)] ?? 0;
      if (score > bestRoleScore) {
        bestRole = rec.role;
        bestRoleScore = score;
      }
    }

    let maxLoginTs: number | null = null;
    let maxKnownTs: number | null = null;
    let minJoinedTs: number | null = null;
    const staffIds = new Set<string>();
    const lowerNames = new Set<string>();

    let anyActiveNonRemoved = false;
    let allRemoved = true;
    let ownerNote = '';

    for (const rec of sorted) {
      if (rec.id) staffIds.add(rec.id);
      const recName = String(rec.name || '').trim().toLowerCase();
      if (recName) lowerNames.add(recName);

      if (!ownerNote && rec.ownerNote && String(rec.ownerNote).trim()) {
        ownerNote = String(rec.ownerNote).trim();
      }

      const createdTs = parsePerfTimestampMs(rec.createdAt);
      if (createdTs !== null && (minJoinedTs === null || createdTs < minJoinedTs)) {
        minJoinedTs = createdTs;
      }

      const loginTs = parsePerfTimestampMs(rec.lastLogin);
      if (loginTs !== null && (maxLoginTs === null || loginTs > maxLoginTs)) {
        maxLoginTs = loginTs;
      }

      const knownTs =
        loginTs ??
        parsePerfTimestampMs(rec.updatedAt) ??
        createdTs;
      if (knownTs !== null && (maxKnownTs === null || knownTs > maxKnownTs)) {
        maxKnownTs = knownTs;
      }

      if (!rec.isRemoved) {
        allRemoved = false;
        if (rec.isActive !== false && rec.status !== 'suspended') {
          anyActiveNonRemoved = true;
        }
      }
    }

    const displayEmail = String(primaryRecord.email || '').trim();

    result.push({
      key,
      safeDocId: normalizeStaffSafeDocId(key),
      email: displayEmail,
      displayName,
      primaryName,
      aliases,
      role: bestRole,
      avatar: primaryRecord.avatar,
      phone: primaryRecord.phone,
      ownerNote,
      primaryStaffId: primaryRecord.id,
      staffIds,
      lowerNames,
      isActive: anyActiveNonRemoved,
      isRemoved: allRemoved,
      joinedAtMs: minJoinedTs,
      lastLoginTs: maxLoginTs,
      lastKnownTs: maxKnownTs,
      recordCount: records.length,
      rawStaffRecord: primaryRecord,
    });
  }

  return result;
}

/**
 * Checks if an actor identifier (staffId, updatedBy, name, email) matches a specific aggregated staff member.
 */
export function doesActorMatchMember(
  actorId: string | undefined | null,
  actorNameOrEmail: string | undefined | null,
  member: AggregatedPerfStaffMember
): boolean {
  const idClean = String(actorId || '').trim();
  if (idClean && member.staffIds.has(idClean)) return true;

  const textClean = String(actorNameOrEmail || '').trim().toLowerCase();
  if (!textClean) return false;

  const emailLower = member.email.toLowerCase();
  if (emailLower && (textClean === emailLower || textClean.includes(emailLower))) {
    return true;
  }

  for (const lowerName of member.lowerNames) {
    if (lowerName.length >= 2 && (textClean === lowerName || textClean.startsWith(`${lowerName} (`))) {
      return true;
    }
  }
  return false;
}

/**
 * STRICT ATTRIBUTION RULE:
 * 1. An order counts for the staff member who CONFIRMED it:
 *    - Checks order.confirmedByStaffId / order.confirmedByStaffName
 *    - Checks order.timeline for the confirmation event (status Confirmed or toStatus Confirmed)
 * 2. A manually created order counts for its creator (order.createdByStaffId / order.createdByStaffName or timeline 'created' event by staff)
 *    if no separate confirmer is recorded, or if it was manually created by that staff member.
 * 3. Fallback to handledByStaffId / handledByStaffName ONLY when confirmed/created fields are absent on non-pending orders.
 * 4. Unconfirmed pending orders with no confirmer/creator stay unattributed.
 */
export function attributeOrderToStaffMember(
  order: Order,
  team: AggregatedPerfStaffMember[]
): AggregatedPerfStaffMember | null {
  if (!order || team.length === 0) return null;

  // 1. Direct confirmedByStaffId / confirmedByStaffName
  if (order.confirmedByStaffId || order.confirmedByStaffName) {
    for (const member of team) {
      if (doesActorMatchMember(order.confirmedByStaffId, order.confirmedByStaffName, member)) {
        return member;
      }
    }
  }

  // 2. Timeline confirmation event (status == 'Confirmed' or toStatus == 'Confirmed')
  if (Array.isArray(order.timeline) && order.timeline.length > 0) {
    for (const ev of order.timeline) {
      const st = String(ev?.status || ev?.toStatus || '').trim().toLowerCase();
      if (st === 'confirmed') {
        for (const member of team) {
          if (doesActorMatchMember(ev.staffId, ev.updatedBy, member)) {
            return member;
          }
        }
      }
    }
  }

  // 3. Manually created order counts for its creator
  if (order.createdByStaffId || order.createdByStaffName) {
    for (const member of team) {
      if (doesActorMatchMember(order.createdByStaffId, order.createdByStaffName, member)) {
        return member;
      }
    }
  }
  if (Array.isArray(order.timeline) && order.timeline.length > 0) {
    for (const ev of order.timeline) {
      if (ev?.eventType === 'created') {
        for (const member of team) {
          if (doesActorMatchMember(ev.staffId, ev.updatedBy, member)) {
            return member;
          }
        }
      }
    }
  }

  // 4. Fallback for legacy confirmed orders with handledByStaffId/handledByStaffName
  const bucket = getCanonicalOrderBucket(order);
  if (bucket !== 'pending') {
    if (order.handledByStaffId || order.handledByStaffName) {
      for (const member of team) {
        if (doesActorMatchMember(order.handledByStaffId, order.handledByStaffName, member)) {
          return member;
        }
      }
    }
    if (Array.isArray(order.timeline) && order.timeline.length > 0) {
      for (const ev of order.timeline) {
        for (const member of team) {
          if (doesActorMatchMember(ev?.staffId, ev?.updatedBy, member)) {
            return member;
          }
        }
      }
    }
  }

  return null;
}

export function matchesActivityLogToMember(
  log: ActivityLog,
  member: AggregatedPerfStaffMember
): boolean {
  if (!log || log.isTombstone) return false;
  const emailLower = member.email.toLowerCase();
  const logEmail = String(log.staffEmail || '').trim().toLowerCase();
  if (emailLower && logEmail && logEmail === emailLower) return true;
  if (log.staffId && member.staffIds.has(log.staffId)) return true;
  const logName = String(log.staffName || '').trim().toLowerCase();
  if (logName && member.lowerNames.has(logName)) return true;
  return false;
}

/**
 * Extracts key order lifecycle timestamps (createdMs, confirmedMs, shippedMs) from real fields & timeline.
 * Never fabricates timestamps.
 */
export function extractOrderLifecycleTimestamps(order: Order): {
  createdMs: number | null;
  confirmedMs: number | null;
  shippedMs: number | null;
  primaryEventMs: number | null;
} {
  let createdMs = parsePerfTimestampMs(order.createdAt);
  let confirmedMs = parsePerfTimestampMs(order.confirmedAt);
  let shippedMs = parsePerfTimestampMs(order.courierBookedAt);

  if (Array.isArray(order.timeline)) {
    for (const ev of order.timeline) {
      const ts = parsePerfTimestampMs(ev?.timestamp);
      if (ts === null) continue;
      const st = String(ev?.status || ev?.toStatus || '').trim().toLowerCase();

      if (ev?.eventType === 'created' || st === 'pending') {
        if (createdMs === null || ts < createdMs) createdMs = ts;
      }
      if (st === 'confirmed') {
        if (confirmedMs === null || ts < confirmedMs) confirmedMs = ts;
      }
      if (
        st === 'processing' ||
        st === 'ready to ship' ||
        st === 'packed' ||
        st === 'shipped' ||
        st === 'in transit' ||
        st === 'out for delivery' ||
        ev?.eventType === 'courier'
      ) {
        if (shippedMs === null || ts < shippedMs) shippedMs = ts;
      }
    }
  }

  const primaryEventMs =
    confirmedMs ??
    parsePerfTimestampMs(order.updatedAt) ??
    createdMs;

  return { createdMs, confirmedMs, shippedMs, primaryEventMs };
}

export function computeSpeedMetricsForOrders(orders: Order[]): StaffSpeedMetrics {
  let confirmTotalMins = 0;
  let timedConfirmCount = 0;
  let shipTotalMins = 0;
  let timedShipCount = 0;
  let missingTimestampCount = 0;

  for (const o of orders) {
    const bucket = getCanonicalOrderBucket(o);
    if (bucket === 'pending') continue;
    const { createdMs, confirmedMs, shippedMs } = extractOrderLifecycleTimestamps(o);

    if (createdMs !== null && confirmedMs !== null && confirmedMs >= createdMs) {
      const diffMins = (confirmedMs - createdMs) / 60000;
      if (diffMins <= 60 * 24 * 30) {
        confirmTotalMins += diffMins;
        timedConfirmCount++;
      }
    } else {
      missingTimestampCount++;
    }

    if (confirmedMs !== null && shippedMs !== null && shippedMs >= confirmedMs) {
      const diffMins = (shippedMs - confirmedMs) / 60000;
      if (diffMins <= 60 * 24 * 30) {
        shipTotalMins += diffMins;
        timedShipCount++;
      }
    }
  }

  return {
    avgOrderToConfirmMinutes:
      timedConfirmCount > 0 ? Math.round(confirmTotalMins / timedConfirmCount) : null,
    avgConfirmToShipMinutes:
      timedShipCount > 0 ? Math.round(shipTotalMins / timedShipCount) : null,
    timedConfirmCount,
    timedShipCount,
    missingTimestampCount,
  };
}

export function formatDurationMinutesBn(mins: number | null, isBn = true): string {
  if (mins === null || !Number.isFinite(mins) || mins < 0) return '—';
  const rounded = Math.round(mins);
  if (rounded < 1) return isBn ? '১ মিনিটের কম' : '< 1 min';
  if (rounded < 60) {
    return isBn ? `গড়ে ${toBnDigitsPerf(rounded)} মিনিট` : `Avg ${rounded}m`;
  }
  const hrs = Math.floor(rounded / 60);
  const rem = rounded % 60;
  if (rem === 0) {
    return isBn ? `গড়ে ${toBnDigitsPerf(hrs)} ঘণ্টা` : `Avg ${hrs}h`;
  }
  return isBn
    ? `গড়ে ${toBnDigitsPerf(hrs)} ঘণ্টা ${toBnDigitsPerf(rem)} মিনিট`
    : `Avg ${hrs}h ${rem}m`;
}

export function computeInHandWorkloadForMember(
  allMemberOrders: Order[],
  nowMs: number = Date.now()
): StaffInHandWorkload {
  const inHandOrders: Order[] = [];
  let oldestOrderAgeHours: number | null = null;
  let oldestOrderId: string | null = null;
  let over24hCount = 0;

  for (const order of allMemberOrders) {
    const bucket = getCanonicalOrderBucket(order);
    // In-hand = confirmed, processing, ready_to_ship, or in_transit (not yet delivered, cancelled, or returned)
    if (
      bucket === 'confirmed' ||
      bucket === 'processing' ||
      bucket === 'ready_to_ship' ||
      bucket === 'in_transit'
    ) {
      inHandOrders.push(order);
      const { confirmedMs, createdMs, primaryEventMs } = extractOrderLifecycleTimestamps(order);
      const refMs = confirmedMs ?? createdMs ?? primaryEventMs;
      if (refMs !== null && nowMs >= refMs) {
        const ageHrs = (nowMs - refMs) / 3600000;
        if (oldestOrderAgeHours === null || ageHrs > oldestOrderAgeHours) {
          oldestOrderAgeHours = ageHrs;
          oldestOrderId = order.id;
        }
        if (ageHrs >= 24) {
          over24hCount++;
        }
      }
    }
  }

  return {
    inHandOrders,
    inHandCount: inHandOrders.length,
    oldestOrderAgeHours: oldestOrderAgeHours !== null ? Math.round(oldestOrderAgeHours * 10) / 10 : null,
    oldestOrderId,
    hasOver24h: over24hCount > 0,
    over24hCount,
  };
}

export function computeQualityMetrics(
  periodOrders: Order[],
  memberLogs: ActivityLog[]
): StaffQualityMetrics {
  let returnedCount = 0;
  let failedDeliveryCount = 0;
  let statusCorrectionsCount = 0;
  const orderIdsInPeriod = new Set<string>();

  for (const order of periodOrders) {
    orderIdsInPeriod.add(order.id);
    const bucket = getCanonicalOrderBucket(order);
    if (bucket === 'returned') returnedCount++;
    else if (bucket === 'failed_delivery') failedDeliveryCount++;

    if (Array.isArray(order.timeline)) {
      for (const ev of order.timeline) {
        if (ev?.isCorrection === true || ev?.eventType === 'correction') {
          statusCorrectionsCount++;
        }
      }
    }
  }

  // Also count correction logs if not already captured in timeline
  for (const log of memberLogs) {
    const actLow = String(log.action || '').toLowerCase();
    const detLow = String(log.details || '').toLowerCase();
    if (
      (actLow.includes('correction') || detLow.includes('সংশোধন') || detLow.includes('correction')) &&
      (!log.orderId || !orderIdsInPeriod.has(log.orderId))
    ) {
      statusCorrectionsCount++;
    }
  }

  return {
    returnedCount,
    failedDeliveryCount,
    totalReturnAndFailCount: returnedCount + failedDeliveryCount,
    statusCorrectionsCount,
  };
}

export function computeCallsAndNotesForMember(
  allOrders: Order[],
  member: AggregatedPerfStaffMember,
  startMs: number | null,
  endMs: number | null
): StaffCallsAndNotesMetrics {
  let callsCount = 0;
  let notesCount = 0;

  const isWithinPeriod = (ms: number | null) => {
    if (ms === null) return startMs === null && endMs === null;
    if (startMs !== null && ms < startMs) return false;
    if (endMs !== null && ms > endMs) return false;
    return true;
  };

  for (const order of allOrders) {
    if (Array.isArray(order.timeline)) {
      for (const ev of order.timeline) {
        const ts = parsePerfTimestampMs(ev?.timestamp);
        if (!isWithinPeriod(ts)) continue;
        if (!doesActorMatchMember(ev?.staffId, ev?.updatedBy, member)) continue;

        if (ev?.eventType === 'call_log' || (ev?.eventType as string) === 'call') {
          callsCount++;
        } else if (ev?.eventType === 'note') {
          notesCount++;
        } else if (ev?.note && String(ev.note).trim() && ev?.eventType !== 'created') {
          // If staff left an explicit note on a timeline event
          notesCount++;
        }
      }
    }

    if (Array.isArray(order.internalNotesList)) {
      for (const n of order.internalNotesList) {
        const ts = parsePerfTimestampMs(n?.createdAt);
        if (!isWithinPeriod(ts)) continue;
        if (doesActorMatchMember(undefined, n?.authorName, member)) {
          notesCount++;
        }
      }
    }
  }

  return { callsCount, notesCount };
}

export function computePeakPatternForOrders(orders: Order[]): StaffPeakPatternMetrics {
  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];
  const hourCounts = new Array<number>(24).fill(0);
  let anyCounted = false;

  for (const order of orders) {
    const bucket = getCanonicalOrderBucket(order);
    if (bucket === 'pending') continue;
    const { confirmedMs, createdMs, primaryEventMs } = extractOrderLifecycleTimestamps(order);
    const ts = confirmedMs ?? primaryEventMs ?? createdMs;
    if (ts === null) continue;

    const { hour, weekday } = getDhakaHourAndMinute(ts);
    weekdayCounts[weekday]++;
    hourCounts[hour]++;
    anyCounted = true;
  }

  if (!anyCounted) {
    return {
      bestWeekdayIndex: null,
      bestWeekdayLabelBn: null,
      bestWeekdayCount: 0,
      peakHourStart: null,
      peakHourLabelBn: null,
      peakHourCount: 0,
    };
  }

  let bestWeekdayIndex = 0;
  for (let i = 1; i < 7; i++) {
    if (weekdayCounts[i] > weekdayCounts[bestWeekdayIndex]) {
      bestWeekdayIndex = i;
    }
  }

  let peakHourStart = 0;
  for (let h = 1; h < 24; h++) {
    if (hourCounts[h] > hourCounts[peakHourStart]) {
      peakHourStart = h;
    }
  }

  const formatHourBn = (h: number): string => {
    const period =
      h < 6 ? 'রাত' : h < 12 ? 'সকাল' : h < 15 ? 'দুপুর' : h < 18 ? 'বিকাল' : 'রাত';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    const nextH12 = (h + 1) % 12 === 0 ? 12 : (h + 1) % 12;
    return `${period} ${toBnDigitsPerf(h12)}টা–${toBnDigitsPerf(nextH12)}টা`;
  };

  return {
    bestWeekdayIndex,
    bestWeekdayLabelBn: WEEKDAY_NAMES_BN[bestWeekdayIndex],
    bestWeekdayCount: weekdayCounts[bestWeekdayIndex],
    peakHourStart,
    peakHourLabelBn: formatHourBn(peakHourStart),
    peakHourCount: hourCounts[peakHourStart],
  };
}

/**
 * §7.3 Customer ratings from ORDER-LINKED reviews ONLY.
 * Unlinked / admin-added reviews NEVER count.
 */
export function computeOrderLinkedCustomerRating(
  memberOrders: Order[],
  allReviews: Review[]
): StaffCustomerRatingMetrics {
  const memberOrderIds = new Set<string>();
  for (const o of memberOrders) {
    if (o.id) memberOrderIds.add(String(o.id).trim());
    if (o.siteOrderNumber) memberOrderIds.add(String(o.siteOrderNumber).trim());
  }

  const linkedReviews: Review[] = [];
  for (const rev of allReviews || []) {
    if (!rev) continue;
    if (rev.isAdminAdded === true || rev.source === 'admin_manual' || rev.isDemo === true) {
      continue;
    }
    const rawOrderId = String(rev.orderId || '').trim().replace(/^#/, '');
    if (!rawOrderId) continue;
    if (memberOrderIds.has(rawOrderId) || memberOrderIds.has(`#${rawOrderId}`)) {
      const ratingNum = Number(rev.rating);
      if (Number.isFinite(ratingNum) && ratingNum >= 1 && ratingNum <= 5) {
        linkedReviews.push(rev);
      }
    }
  }

  if (linkedReviews.length === 0) {
    return {
      averageRating: null,
      linkedReviewCount: 0,
      reviews: [],
    };
  }

  const sum = linkedReviews.reduce((acc, r) => acc + Number(r.rating || 0), 0);
  return {
    averageRating: Math.round((sum / linkedReviews.length) * 10) / 10,
    linkedReviewCount: linkedReviews.length,
    reviews: linkedReviews,
  };
}

export function computeSixMonthTrendForMember(
  allMemberOrders: Order[],
  nowMs: number = Date.now()
): SixMonthTrendBucket[] {
  const todayKey = toDhakaDateKey(nowMs);
  const [curYear, curMonth] = todayKey.split('-').map(Number);

  const buckets: SixMonthTrendBucket[] = [];
  const bucketMap = new Map<string, SixMonthTrendBucket>();

  for (let offset = 5; offset >= 0; offset--) {
    const dt = new Date(Date.UTC(curYear, curMonth - 1 - offset, 1));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth(); // 0..11
    const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
    const b: SixMonthTrendBucket = {
      monthKey,
      labelBn: `${MONTH_SHORT_BN[m]} ${toBnDigitsPerf(String(y).slice(-2))}`,
      labelEn: `${MONTH_SHORT_EN[m]} ${String(y).slice(-2)}`,
      handledCount: 0,
      deliveredCount: 0,
      deliveredRevenue: 0,
    };
    buckets.push(b);
    bucketMap.set(monthKey, b);
  }

  for (const order of allMemberOrders) {
    const bucket = getCanonicalOrderBucket(order);
    if (bucket === 'pending') continue;
    const { primaryEventMs } = extractOrderLifecycleTimestamps(order);
    if (primaryEventMs === null) continue;
    const monthKey = toDhakaDateKey(primaryEventMs).slice(0, 7);
    const target = bucketMap.get(monthKey);
    if (!target) continue;
    target.handledCount++;
    if (bucket === 'delivered') {
      target.deliveredCount++;
      target.deliveredRevenue += Number(order.totalAmount) || 0;
    }
  }

  return buckets;
}

export function computeDailyActiveSpansForMember(
  memberOrders: Order[],
  memberLogs: ActivityLog[],
  attendanceRecords: StaffAttendanceRecord[],
  member: AggregatedPerfStaffMember
): { spans: StaffDailyActiveSpan[]; avgMinutes: number | null } {
  const timestampsByDay = new Map<string, number[]>();

  const pushTs = (ms: number | null) => {
    if (ms === null || !Number.isFinite(ms)) return;
    const dk = toDhakaDateKey(ms);
    const arr = timestampsByDay.get(dk);
    if (arr) arr.push(ms);
    else timestampsByDay.set(dk, [ms]);
  };

  if (member.lastLoginTs) pushTs(member.lastLoginTs);

  for (const log of memberLogs) {
    pushTs(parsePerfTimestampMs(log.timestamp));
  }

  for (const order of memberOrders) {
    const { confirmedMs } = extractOrderLifecycleTimestamps(order);
    if (confirmedMs) pushTs(confirmedMs);
    if (Array.isArray(order.timeline)) {
      for (const ev of order.timeline) {
        if (doesActorMatchMember(ev?.staffId, ev?.updatedBy, member)) {
          pushTs(parsePerfTimestampMs(ev?.timestamp));
        }
      }
    }
  }

  for (const att of attendanceRecords) {
    if (att.staffKey.toLowerCase() === member.key.toLowerCase() && att.checkInTimeIso) {
      pushTs(parsePerfTimestampMs(att.checkInTimeIso));
    }
  }

  const spans: StaffDailyActiveSpan[] = [];
  for (const [dateKey, list] of timestampsByDay.entries()) {
    if (list.length === 0) continue;
    const minMs = Math.min(...list);
    const maxMs = Math.max(...list);
    const durationMinutes = Math.max(0, Math.round((maxMs - minMs) / 60000));
    spans.push({
      dateKey,
      firstActivityMs: minMs,
      lastActivityMs: maxMs,
      durationMinutes,
    });
  }

  spans.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  const nonZeroSpans = spans.filter((s) => s.durationMinutes > 0);
  const avgMinutes =
    nonZeroSpans.length > 0
      ? Math.round(nonZeroSpans.reduce((s, x) => s + x.durationMinutes, 0) / nonZeroSpans.length)
      : null;

  return { spans, avgMinutes };
}

/**
 * Checks if a given Dhaka dateKey is an approved or owner-marked leave day for a staff member.
 */
export function isStaffOnLeaveOnDate(
  staffKey: string,
  dateKey: string,
  attendanceByKeyAndDate: Map<string, StaffAttendanceRecord>,
  approvedLeaves: StaffLeaveRequest[]
): { onLeave: boolean; leaveRequestId?: string } {
  const normKey = staffKey.toLowerCase();
  const att = attendanceByKeyAndDate.get(`${normKey}__${dateKey}`);
  if (att && att.status === 'leave') {
    return { onLeave: true, leaveRequestId: att.leaveRequestId };
  }
  for (const req of approvedLeaves) {
    if (
      req.status === 'approved' &&
      req.staffKey.toLowerCase() === normKey &&
      dateKey >= req.fromDate &&
      dateKey <= req.toDate
    ) {
      return { onLeave: true, leaveRequestId: req.id };
    }
  }
  return { onLeave: false };
}

/**
 * Parses "HH:mm" workStartTime and checks if a check-in timestamp in Asia/Dhaka is late.
 */
export function evaluateLateArrival(
  activityMs: number | null,
  workStartTime: string = '10:00'
): { isLate: boolean; lateMinutes: number } {
  if (activityMs === null || !Number.isFinite(activityMs)) {
    return { isLate: false, lateMinutes: 0 };
  }
  const [startH, startM] = String(workStartTime || '10:00')
    .split(':')
    .map((v) => Number(v) || 0);
  const startTotalMins = startH * 60 + startM;

  const { hour, minute } = getDhakaHourAndMinute(activityMs);
  const actualTotalMins = hour * 60 + minute;

  if (actualTotalMins > startTotalMins) {
    return {
      isLate: true,
      lateMinutes: actualTotalMins - startTotalMins,
    };
  }
  return { isLate: false, lateMinutes: 0 };
}

/**
 * §8 & §9 Attendance Resolver for a single (member, dateKey):
 * Precedence:
 * 1. Owner override (`source === 'owner_override'`) ALWAYS wins.
 * 2. Approved leave request or leave record (`ছুটি`).
 * 3. Explicit self check-in or auto-login stored in `staffAttendance`.
 * 4. Auto-derived from day's first login or recorded activity (`লগইন থেকে`).
 * 5. Weekly off-day (`সাপ্তাহিক ছুটি`).
 * 6. If dateKey === todayKey -> `not_yet` (`এখনো আসেনি`).
 *    If dateKey < todayKey (and on/after staff joined date) -> `absent` (`অনুপস্থিত`).
 */
export function resolveDayAttendanceForMember(params: {
  member: AggregatedPerfStaffMember;
  dateKey: string;
  todayKey: string;
  settings: StaffPerformanceSettings;
  attendanceByKeyAndDate: Map<string, StaffAttendanceRecord>;
  approvedLeaves: StaffLeaveRequest[];
  earliestActivityMsByDate: Map<string, number>;
}): ResolvedDayAttendance {
  const {
    member,
    dateKey,
    todayKey,
    settings,
    attendanceByKeyAndDate,
    approvedLeaves,
    earliestActivityMsByDate,
  } = params;

  const normKey = member.key.toLowerCase();
  const stored = attendanceByKeyAndDate.get(`${normKey}__${dateKey}`);

  const statusMeta = (
    st: StaffAttendanceStatus | 'not_yet' | 'scheduled',
    isLate = false
  ): { shortCodeBn: 'হা' | 'অন' | 'ছু' | 'সা' | 'অ' | 'নি' | 'ছু*' | '—'; labelBn: string } => {
    switch (st) {
      case 'present':
        return { shortCodeBn: 'হা', labelBn: isLate ? 'হাজির (দেরি)' : 'হাজির' };
      case 'half_day':
        return { shortCodeBn: 'অ', labelBn: 'অর্ধদিবস' };
      case 'leave':
        return { shortCodeBn: 'ছু', labelBn: 'ছুটি' };
      case 'weekly_off':
        return { shortCodeBn: 'সা', labelBn: 'সাপ্তাহিক ছুটি' };
      case 'absent':
        return { shortCodeBn: 'অন', labelBn: 'অনুপস্থিত' };
      case 'scheduled':
        return { shortCodeBn: 'নি', labelBn: 'নির্ধারিত (আসন্ন)' };
      default:
        return { shortCodeBn: '—', labelBn: 'এখনো আসেনি' };
    }
  };

  // 0a. Future dates (dateKey > todayKey) MUST NEVER be marked as attendance (present/half_day/absent).
  // Any pre-approved leave or pre-scheduled owner override renders distinctly as 'scheduled' (not counted as attendance).
  if (dateKey > todayKey) {
    const futureLeaveCheck = isStaffOnLeaveOnDate(
      member.key,
      dateKey,
      attendanceByKeyAndDate,
      approvedLeaves
    );
    if (futureLeaveCheck.onLeave) {
      return {
        staffKey: member.key,
        dateKey,
        status: 'scheduled',
        shortCodeBn: 'ছু*',
        labelBn: 'নির্ধারিত ছুটি (আসন্ন)',
        source: 'leave_approved',
        isLate: false,
        lateMinutes: 0,
        leaveRequestId: futureLeaveCheck.leaveRequestId,
      };
    }
    if (stored && stored.source === 'owner_override') {
      return {
        staffKey: member.key,
        dateKey,
        status: 'scheduled',
        shortCodeBn: stored.status === 'leave' ? 'ছু*' : 'নি',
        labelBn:
          stored.status === 'leave'
            ? 'নির্ধারিত ছুটি (আসন্ন)'
            : stored.status === 'weekly_off'
              ? 'নির্ধারিত ছুটি (সাপ্তাহিক)'
              : 'নির্ধারিত (আসন্ন)',
        source: 'owner_override',
        isLate: false,
        lateMinutes: 0,
        note: stored.note,
      };
    }
    return {
      staffKey: member.key,
      dateKey,
      status: 'not_yet',
      shortCodeBn: '—',
      labelBn: 'আসন্ন দিন',
      source: 'auto_derived',
      isLate: false,
      lateMinutes: 0,
    };
  }

  // 0b. Dates strictly before the staff member joined MUST consistently show 'যোগদানের পূর্বে'
  // (never mark 1 Nov as 'হাজির' while 2–23 Nov say 'যোগদানের পূর্বে').
  if (member.joinedAtMs !== null) {
    const joinedDateKey = toDhakaDateKey(member.joinedAtMs);
    if (dateKey < joinedDateKey) {
      return {
        staffKey: member.key,
        dateKey,
        status: 'not_yet',
        shortCodeBn: '—',
        labelBn: 'যোগদানের পূর্বে',
        source: 'auto_derived',
        isLate: false,
        lateMinutes: 0,
      };
    }
  }

  // 1. Owner override wins (for today or past dates on/after join date)
  if (stored && stored.source === 'owner_override') {
    const checkMs = parsePerfTimestampMs(stored.checkInTimeIso) ?? earliestActivityMsByDate.get(dateKey) ?? null;
    const lateEval =
      stored.status === 'present' || stored.status === 'half_day'
        ? stored.isLate !== undefined
          ? { isLate: Boolean(stored.isLate), lateMinutes: Number(stored.lateMinutes || 0) }
          : evaluateLateArrival(checkMs, settings.workStartTime)
        : { isLate: false, lateMinutes: 0 };
    const meta = statusMeta(stored.status, lateEval.isLate);
    return {
      staffKey: member.key,
      dateKey,
      status: stored.status,
      shortCodeBn: meta.shortCodeBn,
      labelBn: meta.labelBn,
      source: 'owner_override',
      isLate: lateEval.isLate,
      lateMinutes: lateEval.lateMinutes,
      checkInTimeIso: stored.checkInTimeIso,
      note: stored.note,
    };
  }

  // 2. Approved leave request or stored leave
  const leaveCheck = isStaffOnLeaveOnDate(member.key, dateKey, attendanceByKeyAndDate, approvedLeaves);
  if (leaveCheck.onLeave) {
    const meta = statusMeta('leave', false);
    return {
      staffKey: member.key,
      dateKey,
      status: 'leave',
      shortCodeBn: meta.shortCodeBn,
      labelBn: meta.labelBn,
      source: 'leave_approved',
      isLate: false,
      lateMinutes: 0,
      leaveRequestId: leaveCheck.leaveRequestId,
    };
  }

  // 3. Stored self check-in or auto_login record
  if (stored && (stored.status === 'present' || stored.status === 'half_day')) {
    const checkMs =
      parsePerfTimestampMs(stored.checkInTimeIso) ?? earliestActivityMsByDate.get(dateKey) ?? null;
    const lateEval =
      stored.isLate !== undefined
        ? { isLate: Boolean(stored.isLate), lateMinutes: Number(stored.lateMinutes || 0) }
        : evaluateLateArrival(checkMs, settings.workStartTime);
    const meta = statusMeta(stored.status, lateEval.isLate);
    return {
      staffKey: member.key,
      dateKey,
      status: stored.status,
      shortCodeBn: meta.shortCodeBn,
      labelBn: meta.labelBn,
      source: stored.source,
      isLate: lateEval.isLate,
      lateMinutes: lateEval.lateMinutes,
      checkInTimeIso: stored.checkInTimeIso,
      note: stored.note,
    };
  }

  // 4. Auto-derived from day's first login or recorded activity
  const earliestActMs = earliestActivityMsByDate.get(dateKey) ?? null;
  if (earliestActMs !== null) {
    const lateEval = evaluateLateArrival(earliestActMs, settings.workStartTime);
    const meta = statusMeta('present', lateEval.isLate);
    return {
      staffKey: member.key,
      dateKey,
      status: 'present',
      shortCodeBn: meta.shortCodeBn,
      labelBn: meta.labelBn,
      source: 'auto_login',
      isLate: lateEval.isLate,
      lateMinutes: lateEval.lateMinutes,
      checkInTimeIso: new Date(earliestActMs).toISOString(),
    };
  }

  // 5. Weekly off-day
  const weekday = getWeekdayFromDateKey(dateKey);
  if (weekday === (settings.weeklyOffDay ?? 5)) {
    const meta = statusMeta('weekly_off', false);
    return {
      staffKey: member.key,
      dateKey,
      status: 'weekly_off',
      shortCodeBn: meta.shortCodeBn,
      labelBn: meta.labelBn,
      source: 'weekly_off_auto',
      isLate: false,
      lateMinutes: 0,
    };
  }

  // 6. Today (no check-in yet) vs past working day (absent)
  if (dateKey === todayKey) {
    const meta = statusMeta('not_yet', false);
    return {
      staffKey: member.key,
      dateKey,
      status: 'not_yet',
      shortCodeBn: meta.shortCodeBn,
      labelBn: meta.labelBn,
      source: 'auto_derived',
      isLate: false,
      lateMinutes: 0,
    };
  }

  const meta = statusMeta('absent', false);
  return {
    staffKey: member.key,
    dateKey,
    status: 'absent',
    shortCodeBn: meta.shortCodeBn,
    labelBn: meta.labelBn,
    source: 'auto_derived',
    isLate: false,
    lateMinutes: 0,
  };
}

export function buildEarliestActivityByDateForMember(
  member: AggregatedPerfStaffMember,
  allOrders: Order[],
  allLogs: ActivityLog[]
): Map<string, number> {
  const map = new Map<string, number>();
  const recordMs = (ms: number | null) => {
    if (ms === null || !Number.isFinite(ms)) return;
    const dk = toDhakaDateKey(ms);
    const existing = map.get(dk);
    if (existing === undefined || ms < existing) {
      map.set(dk, ms);
    }
  };

  if (member.lastLoginTs) recordMs(member.lastLoginTs);

  for (const log of allLogs) {
    if (matchesActivityLogToMember(log, member)) {
      recordMs(parsePerfTimestampMs(log.timestamp));
    }
  }

  for (const order of allOrders) {
    if (
      doesActorMatchMember(order.confirmedByStaffId, order.confirmedByStaffName, member) &&
      order.confirmedAt
    ) {
      recordMs(parsePerfTimestampMs(order.confirmedAt));
    }
    if (
      doesActorMatchMember(order.createdByStaffId, order.createdByStaffName, member) &&
      order.createdAt
    ) {
      recordMs(parsePerfTimestampMs(order.createdAt));
    }
    if (Array.isArray(order.timeline)) {
      for (const ev of order.timeline) {
        if (doesActorMatchMember(ev?.staffId, ev?.updatedBy, member)) {
          recordMs(parsePerfTimestampMs(ev?.timestamp));
        }
      }
    }
  }

  return map;
}

export function computeMonthlyAttendanceForMember(params: {
  member: AggregatedPerfStaffMember;
  monthKey: string; // YYYY-MM
  todayKey: string;
  settings: StaffPerformanceSettings;
  attendanceRecords: StaffAttendanceRecord[];
  leaveRequests: StaffLeaveRequest[];
  earliestActivityMsByDate: Map<string, number>;
}): MonthlyAttendanceSummary {
  const {
    member,
    monthKey,
    todayKey,
    settings,
    attendanceRecords,
    leaveRequests,
    earliestActivityMsByDate,
  } = params;

  const [y, m] = monthKey.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

  const attendanceByKeyAndDate = new Map<string, StaffAttendanceRecord>();
  for (const rec of attendanceRecords) {
    attendanceByKeyAndDate.set(`${rec.staffKey.toLowerCase()}__${rec.dateKey}`, rec);
  }
  const approvedLeaves = leaveRequests.filter((r) => r.status === 'approved');

  const days: ResolvedDayAttendance[] = [];
  let presentDays = 0;
  let halfDays = 0;
  let absentDays = 0;
  let leaveDays = 0;
  let weeklyOffDays = 0;
  let lateDays = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const dateKey = `${monthKey}-${String(d).padStart(2, '0')}`;
    const resolved = resolveDayAttendanceForMember({
      member,
      dateKey,
      todayKey,
      settings,
      attendanceByKeyAndDate,
      approvedLeaves,
      earliestActivityMsByDate,
    });
    days.push(resolved);

    if (dateKey <= todayKey) {
      if (resolved.status === 'present') {
        presentDays++;
        if (resolved.isLate) lateDays++;
      } else if (resolved.status === 'half_day') {
        halfDays++;
        if (resolved.isLate) lateDays++;
      } else if (resolved.status === 'absent') {
        absentDays++;
      } else if (resolved.status === 'leave') {
        leaveDays++;
      } else if (resolved.status === 'weekly_off') {
        weeklyOffDays++;
      }
    }
  }

  // Working days elapsed (excluding leave & weekly off)
  const workingDaysElapsed = presentDays + halfDays + absentDays;
  const effectivePresentUnits = presentDays + halfDays * 0.5;
  const attendanceRatePct =
    workingDaysElapsed > 0
      ? Math.min(100, Math.round((effectivePresentUnits / workingDaysElapsed) * 1000) / 10)
      : null;

  return {
    monthKey,
    presentDays,
    halfDays,
    absentDays,
    leaveDays,
    weeklyOffDays,
    lateDays,
    workingDaysElapsed,
    effectivePresentUnits,
    attendanceRatePct,
    days,
  };
}

/**
 * §5 & §7.7 Inactive Flag:
 * A staff member with NO recorded activity for 7+ days while the shop had orders in those 7 days
 * gets an amber "নিষ্ক্রিয়" badge. Approved leave days and weekly off-days do NOT trigger the inactive flag.
 */
export function evaluateStaffInactive7Days(params: {
  member: AggregatedPerfStaffMember;
  allOrders: Order[];
  todayKey: string;
  settings: StaffPerformanceSettings;
  attendanceByKeyAndDate: Map<string, StaffAttendanceRecord>;
  approvedLeaves: StaffLeaveRequest[];
  earliestActivityMsByDate: Map<string, number>;
}): boolean {
  const {
    member,
    allOrders,
    todayKey,
    settings,
    attendanceByKeyAndDate,
    approvedLeaves,
    earliestActivityMsByDate,
  } = params;

  if (member.isRemoved || !member.isActive) return false;

  const sevenDaysAgoKey = addDaysToDhakaDateKey(todayKey, -6);
  const { startMs: windowStartMs } = dhakaDateKeyToStartEndMs(sevenDaysAgoKey);
  const { endMs: windowEndMs } = dhakaDateKeyToStartEndMs(todayKey);

  // If the staff member joined within the last 7 days, don't flag them inactive yet
  if (member.joinedAtMs !== null && member.joinedAtMs >= windowStartMs) {
    return false;
  }

  // Did the shop have any orders in the last 7 days?
  let shopHadOrdersInWindow = false;
  for (const order of allOrders) {
    const ms = parsePerfTimestampMs(order.createdAt || order.updatedAt);
    if (ms !== null && ms >= windowStartMs && ms <= windowEndMs) {
      shopHadOrdersInWindow = true;
      break;
    }
  }
  if (!shopHadOrdersInWindow) return false;

  // Check each of the last 7 days
  const windowDates = enumerateDateKeysBetween(sevenDaysAgoKey, todayKey);
  let activeOrPresentInWindow = false;
  let workingDaysWithoutLeaveCount = 0;

  for (const dk of windowDates) {
    if (earliestActivityMsByDate.has(dk)) {
      activeOrPresentInWindow = true;
      break;
    }
    const att = attendanceByKeyAndDate.get(`${member.key.toLowerCase()}__${dk}`);
    if (att && (att.status === 'present' || att.status === 'half_day')) {
      activeOrPresentInWindow = true;
      break;
    }

    const leaveCheck = isStaffOnLeaveOnDate(member.key, dk, attendanceByKeyAndDate, approvedLeaves);
    const isWeeklyOff = getWeekdayFromDateKey(dk) === (settings.weeklyOffDay ?? 5);
    if (!leaveCheck.onLeave && !isWeeklyOff) {
      workingDaysWithoutLeaveCount++;
    }
  }

  if (activeOrPresentInWindow) return false;
  // Require at least 5 non-leave working days in the 7-day window without any activity
  return workingDaysWithoutLeaveCount >= 5;
}

export interface MonthlyStaffOrderSnapshot {
  monthKey: string;
  monthHandledCount: number;
  monthDeliveredCount: number;
  monthDeliveredRevenue: number;
}

export interface StaffWorkAgainstSalaryMetrics {
  monthKey: string;
  hasSalary: boolean;
  monthlySalary: number | null;
  monthHandledCount: number;
  monthDeliveredCount: number;
  monthDeliveredRevenue: number;
  salesToSalaryRatio: number | null; // deliveredSales / salary, 1 decimal, null if unset or <=0 sales
  costPerOrderTaka: number | null; // salary / monthHandledCount, null if unset or 0 handled orders
  earnedBonusTaka: number;
  deductionsForMonth: StaffSalaryDeduction[];
  deductionsTotalTaka: number;
  netPayableTaka: number | null;
}

/**
 * Pure helper for selected-month order counts and delivered revenue (used for work-against-salary & salary sheet).
 */
export function computeMonthlyStaffOrderSnapshot(
  allMemberOrders: Order[],
  monthKey: string
): MonthlyStaffOrderSnapshot {
  const [yy, mm] = monthKey.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(yy || 2026, mm || 1, 0)).getUTCDate();
  const startDateKey = `${monthKey}-01`;
  const endDateKey = `${monthKey}-${String(daysInMonth).padStart(2, '0')}`;
  const { startMs } = dhakaDateKeyToStartEndMs(startDateKey);
  const { endMs } = dhakaDateKeyToStartEndMs(endDateKey);

  let monthHandledCount = 0;
  let monthDeliveredCount = 0;
  let monthDeliveredRevenue = 0;

  for (const order of allMemberOrders || []) {
    const { primaryEventMs } = extractOrderLifecycleTimestamps(order);
    if (primaryEventMs === null || primaryEventMs < startMs || primaryEventMs > endMs) continue;
    const bucket = getCanonicalOrderBucket(order);
    if (bucket === 'pending') continue;
    monthHandledCount++;
    if (bucket === 'delivered') {
      monthDeliveredCount++;
      monthDeliveredRevenue += Number(order.totalAmount) || 0;
    }
  }

  return {
    monthKey,
    monthHandledCount,
    monthDeliveredCount,
    monthDeliveredRevenue,
  };
}

/**
 * Pure Work-Against-Salary & Month-End Salary Summary helper (Super Admin ONLY).
 * Zero division guard: unset/0 salary or 0 orders or 0 sales safely return null ("—").
 */
export function computeWorkAgainstSalaryMetrics(params: {
  monthKey: string;
  salaryRecord?: StaffSalaryRecord | null;
  legacyBaseSalary?: number | null;
  monthSnapshot: MonthlyStaffOrderSnapshot;
  bonusConfig?: StaffPerformanceMemberConfig | null;
}): StaffWorkAgainstSalaryMetrics {
  const { monthKey, salaryRecord, legacyBaseSalary, monthSnapshot, bonusConfig } = params;

  const rawSalary =
    salaryRecord && salaryRecord.monthlySalary !== undefined
      ? salaryRecord.monthlySalary
      : legacyBaseSalary;

  const hasSalary =
    rawSalary !== null &&
    rawSalary !== undefined &&
    Number.isFinite(Number(rawSalary)) &&
    Number(rawSalary) > 0;
  const monthlySalary = hasSalary ? Math.round(Number(rawSalary)) : null;

  const { monthHandledCount, monthDeliveredCount, monthDeliveredRevenue } = monthSnapshot;

  const bonusSummary = computeBonusAndSalarySummary({
    deliveredCount: monthDeliveredCount,
    deliveredRevenue: monthDeliveredRevenue,
    config: bonusConfig
      ? { ...bonusConfig, monthlyBaseSalary: monthlySalary }
      : { id: 'tmp', staffKey: 'tmp', monthlyBaseSalary: monthlySalary },
  });

  const deductionsForMonth = (salaryRecord?.deductions || []).filter(
    (d) => d.monthKey === monthKey
  );
  const deductionsTotalTaka = deductionsForMonth.reduce(
    (sum, d) => sum + Math.max(0, Math.round(Number(d.amount) || 0)),
    0
  );

  let salesToSalaryRatio: number | null = null;
  if (hasSalary && monthlySalary && monthlySalary > 0 && monthDeliveredRevenue > 0) {
    salesToSalaryRatio = Math.round((monthDeliveredRevenue / monthlySalary) * 10) / 10;
  }

  let costPerOrderTaka: number | null = null;
  if (hasSalary && monthlySalary && monthlySalary > 0 && monthHandledCount > 0) {
    costPerOrderTaka = Math.round(monthlySalary / monthHandledCount);
  }

  const netPayableTaka = hasSalary && monthlySalary !== null
    ? Math.max(0, monthlySalary + bonusSummary.earnedBonusTaka - deductionsTotalTaka)
    : null;

  return {
    monthKey,
    hasSalary,
    monthlySalary,
    monthHandledCount,
    monthDeliveredCount,
    monthDeliveredRevenue,
    salesToSalaryRatio,
    costPerOrderTaka,
    earnedBonusTaka: bonusSummary.earnedBonusTaka,
    deductionsForMonth,
    deductionsTotalTaka,
    netPayableTaka,
  };
}

/**
 * Commission / Bonus and Salary-Ready Summary.
 * Privacy guard: callers should pass null/strip salary when viewer is not Super Admin.
 */
export function computeBonusAndSalarySummary(params: {
  deliveredCount: number;
  deliveredRevenue: number;
  config?: StaffPerformanceMemberConfig | null;
  includeSalary?: boolean;
}): StaffBonusAndSalarySummary {
  const { deliveredCount, deliveredRevenue, config, includeSalary = true } = params;
  const bonusType: StaffBonusRuleType = config?.bonusType || 'none';
  const bonusValue = Math.max(0, Number(config?.bonusValue || 0));

  let earnedBonusTaka = 0;
  if (bonusType === 'per_delivered_order' && bonusValue > 0) {
    earnedBonusTaka = Math.round(deliveredCount * bonusValue);
  } else if (bonusType === 'revenue_percent' && bonusValue > 0) {
    earnedBonusTaka = Math.round((deliveredRevenue * bonusValue) / 100);
  }

  const rawSalary = includeSalary ? config?.monthlyBaseSalary : null;
  const hasBaseSalary =
    rawSalary !== null &&
    rawSalary !== undefined &&
    Number.isFinite(Number(rawSalary)) &&
    Number(rawSalary) > 0;
  const monthlyBaseSalary = hasBaseSalary ? Math.round(Number(rawSalary)) : null;

  return {
    bonusType,
    bonusValue,
    earnedBonusTaka,
    hasBaseSalary,
    monthlyBaseSalary,
    totalPayableTaka: (monthlyBaseSalary || 0) + earnedBonusTaka,
  };
}

/**
 * §9.5 Monthly performance score (0–100) on profile and monthly report ONLY.
 * Computed from:
 * - Delivered rate (delivered / confirmed)
 * - Attendance rate (effectivePresent / workingDaysElapsed)
 * - Target progress (average of configured monthlyOrderTarget and/or monthlyRevenueTarget progress, capped at 100%)
 * With owner-editable weights. If a factor has no applicable data (e.g., no target set), its weight is either
 * omitted from the denominator or shown transparently in the breakdown. If NO factors have data, returns null ("—").
 */
export function computeMonthlyPerformanceScore(params: {
  deliveryRatePct: number | null;
  attendanceRatePct: number | null;
  orderTargetProgressPct: number | null;
  revenueTargetProgressPct: number | null;
  weights: StaffPerformanceScoreWeights;
}): MonthlyPerformanceScoreBreakdown {
  const {
    deliveryRatePct,
    attendanceRatePct,
    orderTargetProgressPct,
    revenueTargetProgressPct,
    weights,
  } = params;

  const wDel = Math.max(0, Number(weights?.deliveryRate ?? 40));
  const wAtt = Math.max(0, Number(weights?.attendanceRate ?? 30));
  const wTgt = Math.max(0, Number(weights?.targetProgress ?? 30));

  let targetProgressPct: number | null = null;
  if (orderTargetProgressPct !== null && revenueTargetProgressPct !== null) {
    targetProgressPct = Math.min(100, (orderTargetProgressPct + revenueTargetProgressPct) / 2);
  } else if (orderTargetProgressPct !== null) {
    targetProgressPct = Math.min(100, orderTargetProgressPct);
  } else if (revenueTargetProgressPct !== null) {
    targetProgressPct = Math.min(100, revenueTargetProgressPct);
  }

  let weightedEarned = 0;
  let appliedWeightSum = 0;

  let deliveryPoints: number | null = null;
  if (deliveryRatePct !== null && wDel > 0) {
    const clamped = Math.max(0, Math.min(100, deliveryRatePct));
    deliveryPoints = Math.round(((clamped * wDel) / 100) * 10) / 10;
    weightedEarned += (clamped * wDel) / 100;
    appliedWeightSum += wDel;
  }

  let attendancePoints: number | null = null;
  if (attendanceRatePct !== null && wAtt > 0) {
    const clamped = Math.max(0, Math.min(100, attendanceRatePct));
    attendancePoints = Math.round(((clamped * wAtt) / 100) * 10) / 10;
    weightedEarned += (clamped * wAtt) / 100;
    appliedWeightSum += wAtt;
  }

  let targetPoints: number | null = null;
  if (targetProgressPct !== null && wTgt > 0) {
    const clamped = Math.max(0, Math.min(100, targetProgressPct));
    targetPoints = Math.round(((clamped * wTgt) / 100) * 10) / 10;
    weightedEarned += (clamped * wTgt) / 100;
    appliedWeightSum += wTgt;
  }

  // Do NOT award a misleading 100 performance score from attendance alone when
  // delivery performance carries weight (wDel > 0) but the staff member has zero
  // handled/confirmed orders in the period (deliveryRatePct === null).
  const hasRequiredOrderPerformance = wDel <= 0 || deliveryRatePct !== null;

  const totalScore =
    appliedWeightSum > 0 && hasRequiredOrderPerformance
      ? Math.max(0, Math.min(100, Math.round((weightedEarned / appliedWeightSum) * 100)))
      : null;

  return {
    totalScore,
    deliveryRatePct: deliveryRatePct !== null ? Math.round(deliveryRatePct * 10) / 10 : null,
    deliveryWeight: wDel,
    deliveryPoints,
    attendanceRatePct: attendanceRatePct !== null ? Math.round(attendanceRatePct * 10) / 10 : null,
    attendanceWeight: wAtt,
    attendancePoints,
    targetProgressPct: targetProgressPct !== null ? Math.round(targetProgressPct * 10) / 10 : null,
    targetWeight: wTgt,
    targetPoints,
    appliedWeightSum,
  };
}

export function computeDeltaPercent(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) {
    return null;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/**
 * Full team + per-staff analytics engine for a selected period.
 */
export function computeFullTeamPerformanceAnalytics(params: {
  staffList: StaffUser[];
  orders: Order[];
  reviews: Review[];
  activityLogs: ActivityLog[];
  periodBounds: PeriodBounds;
  settings: StaffPerformanceSettings;
  profileConfigsByKey: Map<string, StaffPerformanceMemberConfig>;
  attendanceRecords: StaffAttendanceRecord[];
  leaveRequests: StaffLeaveRequest[];
  salaryByKey?: Map<string, StaffSalaryRecord>;
  isSuperAdminViewer?: boolean;
  nowMs?: number;
}): {
  team: AggregatedPerfStaffMember[];
  analyticsByKey: Map<string, StaffMemberFullAnalytics>;
  unattributedSummary: {
    pendingCount: number;
    confirmedCount: number;
    processingCount: number;
    deliveredCount: number;
    cancelledCount: number;
    returnedCount: number;
    deliveredRevenue: number;
    handledOrders: Order[];
  };
  todayWorkloadBalance: {
    perStaffTodayOrders: Array<{ staffKey: string; name: string; count: number; inHandCount: number }>;
    unassignedPendingTodayCount: number;
    totalUnassignedPendingCount: number;
  };
  missingTimestampNoticeCount: number;
  earliestTimedOrderDateKey: string | null;
} {
  const {
    staffList,
    orders,
    reviews,
    activityLogs,
    periodBounds,
    settings,
    profileConfigsByKey,
    attendanceRecords,
    leaveRequests,
    salaryByKey,
    isSuperAdminViewer = false,
    nowMs = Date.now(),
  } = params;

  const todayKey = toDhakaDateKey(nowMs);
  const team = aggregatePerfStaffMembers(staffList);
  const dedupedOrders = deduplicateOrdersById(orders || []);

  const attendanceByKeyAndDate = new Map<string, StaffAttendanceRecord>();
  for (const rec of attendanceRecords || []) {
    attendanceByKeyAndDate.set(`${rec.staffKey.toLowerCase()}__${rec.dateKey}`, rec);
  }
  const approvedLeaves = (leaveRequests || []).filter((r) => r.status === 'approved');

  const isWithinBounds = (ms: number | null, startMs: number | null, endMs: number | null) => {
    if (startMs === null && endMs === null) return true;
    if (ms === null) return false;
    if (startMs !== null && ms < startMs) return false;
    if (endMs !== null && ms > endMs) return false;
    return true;
  };

  // Group all orders by attributed member (across all time, then filter for period and prevPeriod)
  const allOrdersByMemberKey = new Map<string, Order[]>();
  const periodOrdersByMemberKey = new Map<string, Order[]>();
  const prevPeriodOrdersByMemberKey = new Map<string, Order[]>();

  for (const m of team) {
    allOrdersByMemberKey.set(m.key, []);
    periodOrdersByMemberKey.set(m.key, []);
    prevPeriodOrdersByMemberKey.set(m.key, []);
  }

  const unattributedSummary = {
    pendingCount: 0,
    confirmedCount: 0,
    processingCount: 0,
    deliveredCount: 0,
    cancelledCount: 0,
    returnedCount: 0,
    deliveredRevenue: 0,
    handledOrders: [] as Order[],
  };

  let unassignedPendingTodayCount = 0;
  let totalUnassignedPendingCount = 0;
  const todayAssignedCountByKey = new Map<string, number>();

  let missingTimestampNoticeCount = 0;
  let earliestTimedOrderMs: number | null = null;

  for (const order of dedupedOrders) {
    const { confirmedMs, createdMs, primaryEventMs } = extractOrderLifecycleTimestamps(order);
    const bucket = getCanonicalOrderBucket(order);

    if (confirmedMs !== null && createdMs !== null) {
      if (earliestTimedOrderMs === null || createdMs < earliestTimedOrderMs) {
        earliestTimedOrderMs = createdMs;
      }
    } else if (bucket !== 'pending') {
      missingTimestampNoticeCount++;
    }

    const attributedMember = attributeOrderToStaffMember(order, team);
    const eventMs = primaryEventMs;
    const createdDateKey = createdMs !== null ? toDhakaDateKey(createdMs) : null;

    if (!attributedMember) {
      if (bucket === 'pending') {
        totalUnassignedPendingCount++;
        if (createdDateKey === todayKey) {
          unassignedPendingTodayCount++;
        }
      }
      if (isWithinBounds(eventMs, periodBounds.startMs, periodBounds.endMs)) {
        if (bucket === 'pending') {
          unattributedSummary.pendingCount++;
        } else {
          unattributedSummary.confirmedCount++;
          unattributedSummary.handledOrders.push(order);
          if (bucket === 'processing' || bucket === 'ready_to_ship' || bucket === 'in_transit') {
            unattributedSummary.processingCount++;
          } else if (bucket === 'delivered') {
            unattributedSummary.deliveredCount++;
            unattributedSummary.deliveredRevenue += Number(order.totalAmount) || 0;
          } else if (bucket === 'cancelled') {
            unattributedSummary.cancelledCount++;
          } else if (bucket === 'returned' || bucket === 'failed_delivery') {
            unattributedSummary.returnedCount++;
          }
        }
      }
      continue;
    }

    allOrdersByMemberKey.get(attributedMember.key)?.push(order);

    if (
      (confirmedMs !== null && toDhakaDateKey(confirmedMs) === todayKey) ||
      (createdDateKey === todayKey && bucket !== 'pending')
    ) {
      todayAssignedCountByKey.set(
        attributedMember.key,
        (todayAssignedCountByKey.get(attributedMember.key) || 0) + 1
      );
    }

    if (isWithinBounds(eventMs, periodBounds.startMs, periodBounds.endMs)) {
      periodOrdersByMemberKey.get(attributedMember.key)?.push(order);
    }
    if (
      periodBounds.prevStartMs !== null &&
      periodBounds.prevEndMs !== null &&
      isWithinBounds(eventMs, periodBounds.prevStartMs, periodBounds.prevEndMs)
    ) {
      prevPeriodOrdersByMemberKey.get(attributedMember.key)?.push(order);
    }
  }

  // First pass: compute basic counts to determine team average
  const analyticsByKey = new Map<string, StaffMemberFullAnalytics>();

  for (const member of team) {
    const allMemberOrders = allOrdersByMemberKey.get(member.key) || [];
    const periodOrders = periodOrdersByMemberKey.get(member.key) || [];
    const prevOrders = prevPeriodOrdersByMemberKey.get(member.key) || [];

    const memberAllLogs = (activityLogs || []).filter((l) => matchesActivityLogToMember(l, member));
    const periodLogs = memberAllLogs
      .filter((l) =>
        isWithinBounds(
          parsePerfTimestampMs(l.timestamp),
          periodBounds.startMs,
          periodBounds.endMs
        )
      )
      .sort(
        (a, b) =>
          (parsePerfTimestampMs(b.timestamp) ?? 0) - (parsePerfTimestampMs(a.timestamp) ?? 0)
      );

    let pendingAssignedCount = 0;
    let confirmedCount = 0;
    let processingCount = 0;
    let deliveredCount = 0;
    let cancelledCount = 0;
    let returnedCount = 0;
    let failedDeliveryCount = 0;
    let deliveredRevenue = 0;
    const handledOrders: Order[] = [];

    for (const o of periodOrders) {
      const bucket = getCanonicalOrderBucket(o);
      if (bucket === 'pending') {
        pendingAssignedCount++;
        continue;
      }
      handledOrders.push(o);
      confirmedCount++;
      if (bucket === 'processing' || bucket === 'ready_to_ship' || bucket === 'in_transit') {
        processingCount++;
      } else if (bucket === 'delivered') {
        deliveredCount++;
        deliveredRevenue += Number(o.totalAmount) || 0;
      } else if (bucket === 'cancelled') {
        cancelledCount++;
      } else if (bucket === 'returned') {
        returnedCount++;
      } else if (bucket === 'failed_delivery') {
        failedDeliveryCount++;
      }
    }

    handledOrders.sort((a, b) => {
      const aMs = extractOrderLifecycleTimestamps(a).primaryEventMs ?? 0;
      const bMs = extractOrderLifecycleTimestamps(b).primaryEventMs ?? 0;
      return bMs - aMs;
    });

    const totalReturnLike = returnedCount + failedDeliveryCount;
    const successRate = confirmedCount > 0 ? (deliveredCount / confirmedCount) * 100 : null;
    const returnRate = confirmedCount > 0 ? (totalReturnLike / confirmedCount) * 100 : null;

    // Previous period counts
    let prevConfirmedCount = 0;
    let prevDeliveredCount = 0;
    let prevDeliveredRevenue = 0;
    for (const o of prevOrders) {
      const bucket = getCanonicalOrderBucket(o);
      if (bucket === 'pending') continue;
      prevConfirmedCount++;
      if (bucket === 'delivered') {
        prevDeliveredCount++;
        prevDeliveredRevenue += Number(o.totalAmount) || 0;
      }
    }
    const prevSuccessRate =
      prevConfirmedCount > 0 ? (prevDeliveredCount / prevConfirmedCount) * 100 : null;

    const confirmedDeltaPct = computeDeltaPercent(confirmedCount, prevConfirmedCount);
    const deliveredDeltaPct = computeDeltaPercent(deliveredCount, prevDeliveredCount);
    const revenueDeltaPct = computeDeltaPercent(deliveredRevenue, prevDeliveredRevenue);
    const successRateDeltaPts =
      successRate !== null && prevSuccessRate !== null
        ? Math.round((successRate - prevSuccessRate) * 10) / 10
        : null;

    // Reviews moderated count
    let reviewsModeratedCount = 0;
    for (const rev of reviews || []) {
      const modBy = String(rev?.moderatedBy || '').trim().toLowerCase();
      if (!modBy) continue;
      const revTs = parsePerfTimestampMs(rev.moderatedAt || rev.createdAt);
      if (!isWithinBounds(revTs, periodBounds.startMs, periodBounds.endMs)) continue;
      if (doesActorMatchMember(undefined, modBy, member)) {
        reviewsModeratedCount++;
      }
    }
    for (const log of periodLogs) {
      const modLow = String(log.module || '').toLowerCase();
      const actLow = String(log.action || '').toLowerCase();
      if (modLow.includes('review') || actLow.includes('review')) {
        reviewsModeratedCount++;
      }
    }

    // Earliest activity by date across all time (for active days, attendance & inactive flag)
    const earliestActivityMsByDate = buildEarliestActivityByDateForMember(
      member,
      dedupedOrders,
      activityLogs || []
    );

    // Active days count in the chosen period (excluding leave days)
    const activeDateKeysInPeriod = new Set<string>();
    for (const o of handledOrders) {
      const { primaryEventMs } = extractOrderLifecycleTimestamps(o);
      if (primaryEventMs !== null) {
        const dk = toDhakaDateKey(primaryEventMs);
        if (!isStaffOnLeaveOnDate(member.key, dk, attendanceByKeyAndDate, approvedLeaves).onLeave) {
          activeDateKeysInPeriod.add(dk);
        }
      }
    }
    for (const log of periodLogs) {
      const ms = parsePerfTimestampMs(log.timestamp);
      if (ms !== null) {
        const dk = toDhakaDateKey(ms);
        if (!isStaffOnLeaveOnDate(member.key, dk, attendanceByKeyAndDate, approvedLeaves).onLeave) {
          activeDateKeysInPeriod.add(dk);
        }
      }
    }

    // Last active timestamp
    let lastActiveMs: number | null = member.lastLoginTs ?? member.lastKnownTs;
    for (const ms of earliestActivityMsByDate.values()) {
      if (lastActiveMs === null || ms > lastActiveMs) {
        lastActiveMs = ms;
      }
    }

    const speed = computeSpeedMetricsForOrders(handledOrders);
    const workload = computeInHandWorkloadForMember(allMemberOrders, nowMs);
    const quality = computeQualityMetrics(handledOrders, periodLogs);
    const callsAndNotes = computeCallsAndNotesForMember(
      dedupedOrders,
      member,
      periodBounds.startMs,
      periodBounds.endMs
    );
    const peakPattern = computePeakPatternForOrders(handledOrders);
    const customerRating = computeOrderLinkedCustomerRating(handledOrders, reviews || []);
    const sixMonthTrend = computeSixMonthTrendForMember(allMemberOrders, nowMs);
    const { spans: dailySpans, avgMinutes: avgDailySpanMinutes } = computeDailyActiveSpansForMember(
      handledOrders,
      periodLogs,
      attendanceRecords || [],
      member
    );

    const isInactive7d = evaluateStaffInactive7Days({
      member,
      allOrders: dedupedOrders,
      todayKey,
      settings,
      attendanceByKeyAndDate,
      approvedLeaves,
      earliestActivityMsByDate,
    });

    const memberConfig =
      profileConfigsByKey.get(member.key.toLowerCase()) ||
      profileConfigsByKey.get(member.safeDocId) ||
      null;

    const orderTarget =
      memberConfig?.monthlyOrderTarget && Number(memberConfig.monthlyOrderTarget) > 0
        ? Number(memberConfig.monthlyOrderTarget)
        : null;
    const revenueTarget =
      memberConfig?.monthlyRevenueTarget && Number(memberConfig.monthlyRevenueTarget) > 0
        ? Number(memberConfig.monthlyRevenueTarget)
        : null;

    const orderTargetProgressPct =
      orderTarget !== null ? Math.round((confirmedCount / orderTarget) * 1000) / 10 : null;
    const revenueTargetProgressPct =
      revenueTarget !== null ? Math.round((deliveredRevenue / revenueTarget) * 1000) / 10 : null;

    const salaryRec = isSuperAdminViewer
      ? salaryByKey?.get(member.key.toLowerCase()) ||
        salaryByKey?.get(member.safeDocId) ||
        null
      : null;

    const effectiveSalaryAmount = isSuperAdminViewer
      ? salaryRec && salaryRec.monthlySalary !== undefined
        ? salaryRec.monthlySalary
        : memberConfig?.monthlyBaseSalary ?? null
      : null;

    const bonusAndSalary = computeBonusAndSalarySummary({
      deliveredCount,
      deliveredRevenue,
      includeSalary: isSuperAdminViewer,
      config: memberConfig
        ? { ...memberConfig, monthlyBaseSalary: effectiveSalaryAmount }
        : isSuperAdminViewer && effectiveSalaryAmount
        ? { id: member.safeDocId, staffKey: member.key, monthlyBaseSalary: effectiveSalaryAmount }
        : null,
    });

    analyticsByKey.set(member.key, {
      member,
      handledOrders,
      confirmedCount,
      pendingAssignedCount,
      processingCount,
      deliveredCount,
      cancelledCount,
      returnedCount: totalReturnLike,
      failedDeliveryCount,
      deliveredRevenue,
      successRate,
      returnRate,
      auditActionsCount: periodLogs.length,
      reviewsModeratedCount,
      activeDaysCount: activeDateKeysInPeriod.size,
      lastActiveMs,
      logs: periodLogs,
      prevConfirmedCount,
      prevDeliveredCount,
      prevDeliveredRevenue,
      prevSuccessRate,
      confirmedDeltaPct,
      deliveredDeltaPct,
      revenueDeltaPct,
      successRateDeltaPts,
      speed,
      workload,
      quality,
      callsAndNotes,
      peakPattern,
      customerRating,
      sixMonthTrend,
      dailySpans,
      avgDailySpanMinutes,
      isInactive7d,
      orderTarget,
      revenueTarget,
      orderTargetProgressPct,
      revenueTargetProgressPct,
      vsTeamAvgHandledDiffPct: null,
      vsTeamAvgDeliveredDiffPct: null,
      bonusAndSalary,
    });
  }

  // Second pass: Team-average comparison (§7.1) across active non-removed staff
  const activeMembers = team.filter((m) => !m.isRemoved && m.isActive);
  if (activeMembers.length > 1) {
    const totalHandled = activeMembers.reduce(
      (s, m) => s + (analyticsByKey.get(m.key)?.confirmedCount || 0),
      0
    );
    const totalDeliv = activeMembers.reduce(
      (s, m) => s + (analyticsByKey.get(m.key)?.deliveredCount || 0),
      0
    );
    const avgHandled = totalHandled / activeMembers.length;
    const avgDelivered = totalDeliv / activeMembers.length;

    for (const m of team) {
      const item = analyticsByKey.get(m.key);
      if (!item) continue;
      if (avgHandled > 0) {
        item.vsTeamAvgHandledDiffPct =
          Math.round(((item.confirmedCount - avgHandled) / avgHandled) * 1000) / 10;
      }
      if (avgDelivered > 0) {
        item.vsTeamAvgDeliveredDiffPct =
          Math.round(((item.deliveredCount - avgDelivered) / avgDelivered) * 1000) / 10;
      }
    }
  }

  const perStaffTodayOrders = activeMembers.map((m) => ({
    staffKey: m.key,
    name: m.primaryName,
    count: todayAssignedCountByKey.get(m.key) || 0,
    inHandCount: analyticsByKey.get(m.key)?.workload.inHandCount || 0,
  }));

  return {
    team,
    analyticsByKey,
    unattributedSummary,
    todayWorkloadBalance: {
      perStaffTodayOrders,
      unassignedPendingTodayCount,
      totalUnassignedPendingCount,
    },
    missingTimestampNoticeCount,
    earliestTimedOrderDateKey:
      earliestTimedOrderMs !== null ? toDhakaDateKey(earliestTimedOrderMs) : null,
  };
}
