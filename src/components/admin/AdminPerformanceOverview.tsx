import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownUp,
  ArrowLeftRight,
  ArrowUpRight,
  Award,
  Bell,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Lock,
  Search,
  Settings,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  ActivityLog,
  Order,
  Review,
  StaffAttendanceRecord,
  StaffAttendanceStatus,
  StaffLeaveRequest,
  StaffPerformanceMemberConfig,
  StaffPerformanceSettings,
  StaffSalaryRecord,
  StaffUser,
  UserRole,
} from '../../types';
import { AdminTab } from './AdminSidebar';
import { useLanguage } from '../../context/LanguageContext';
import { getCanonicalOrderBucket } from '../../utils/salesAnalytics';
import {
  DEFAULT_STAFF_PERFORMANCE_SETTINGS,
  deleteStaffSalaryDeductionFromDB,
  logActivityToDB,
  saveStaffAttendanceRecordToDB,
  saveStaffLeaveRequestToDB,
  saveStaffPerformanceProfileToDB,
  saveStaffPerformanceSettingsToDB,
  saveStaffSalaryAmountToDB,
  saveStaffSalaryDeductionToDB,
  subscribeToStaffAttendance,
  subscribeToStaffLeaveRequests,
  subscribeToStaffPerformanceProfiles,
  subscribeToStaffPerformanceSettings,
  subscribeToStaffSalaries,
  toSafeStaffKeyDocId,
} from '../../lib/firebase';
import { dispatchAlertRule } from '../../lib/integrationsApiClient';
import { formatActivityLogAction, formatActivityLogDetails } from '../../utils/activityLogFormatter';
import {
  AggregatedPerfStaffMember,
  buildEarliestActivityByDateForMember,
  computeFullTeamPerformanceAnalytics,
  computeMonthlyAttendanceForMember,
  computeMonthlyPerformanceScore,
  computeMonthlyStaffOrderSnapshot,
  computePeriodBounds,
  computeWorkAgainstSalaryMetrics,
  enumerateDateKeysBetween,
  extractOrderLifecycleTimestamps,
  getDhakaHourAndMinute,
  parsePerfTimestampMs,
  resolveDayAttendanceForMember,
  StaffMemberFullAnalytics,
  StaffPerfPeriodKey,
  toBnDigitsPerf,
  toDhakaDateKey,
} from '../../utils/staffPerformanceAnalytics';
import {
  DailyOrdersPoint,
  formatPerfNumber,
  formatPerfTaka,
  OutcomeDonutSlice,
  PERF_PALETTE,
  PerfOrderOutcomesDonut,
  PerfOrdersPerDayChart,
} from './AdminPerformanceCharts';
import { StaffProfileView } from './StaffProfileView';
import { StaffAttendanceRegister } from './StaffAttendanceRegister';
import { StaffCompareModal } from './StaffCompareModal';
import { StaffSalarySheet } from './StaffSalarySheet';

interface AdminPerformanceOverviewProps {
  staffList: StaffUser[];
  orders: Order[];
  reviews: Review[];
  activityLogs: ActivityLog[];
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  onSelectTab?: (tab: AdminTab) => void;
  onOpenOrder?: (orderId: string) => void;
  onUpdateStaff?: (staff: StaffUser) => Promise<void> | void;
  onRecordAuditLog?: (
    action: string,
    module: ActivityLog['module'],
    targetId?: string,
    details?: string
  ) => void;
  initialSelectedStaffKey?: string | null;
}

type SortField = 'delivered' | 'revenue' | 'successRate' | 'auditActions';
type RoleFilterKey = 'all' | 'moderator' | 'manager' | 'admin';
type MainViewTab = 'ledger' | 'attendance' | 'salary';

interface GroupedActivityItem {
  id: string;
  action: string;
  module: string;
  entries: ActivityLog[];
  latestTimestamp: string;
}

const WEEKDAY_OPTIONS: Array<{ value: number; bn: string; en: string }> = [
  { value: 5, bn: 'শুক্রবার', en: 'Friday' },
  { value: 6, bn: 'শনিবার', en: 'Saturday' },
  { value: 0, bn: 'রবিবার', en: 'Sunday' },
  { value: 1, bn: 'সোমবার', en: 'Monday' },
  { value: 2, bn: 'মঙ্গলবার', en: 'Tuesday' },
  { value: 3, bn: 'বুধবার', en: 'Wednesday' },
  { value: 4, bn: 'বৃহস্পতিবার', en: 'Thursday' },
];

function formatDateOnly(ms: number | null, isBn: boolean): string {
  if (!ms) return isBn ? 'তথ্য নেই' : 'Never';
  const d = new Date(ms);
  return d.toLocaleDateString(isBn ? 'bn-BD' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDateTimeFull(raw: string, isBn: boolean): string {
  const ms = parsePerfTimestampMs(raw);
  if (!ms) return '—';
  const d = new Date(ms);
  const datePart = d.toLocaleDateString(isBn ? 'bn-BD' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString(isBn ? 'bn-BD' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${datePart} · ${timePart}`;
}

function formatRoleLabel(role: UserRole | string, isBn: boolean): string {
  const normalized = String(role || '').toLowerCase();
  if (isBn) {
    switch (normalized) {
      case 'super_admin':
        return 'সুপার অ্যাডমিন';
      case 'admin':
        return 'অ্যাডমিন';
      case 'manager':
        return 'ম্যানেজার';
      case 'moderator':
        return 'মডারেটর';
      case 'staff':
        return 'স্টাফ';
      default:
        return normalized.replace(/_/g, ' ') || 'স্টাফ';
    }
  }
  switch (normalized) {
    case 'super_admin':
      return 'Super Admin';
    case 'admin':
      return 'Admin';
    case 'manager':
      return 'Manager';
    case 'moderator':
      return 'Moderator';
    case 'staff':
      return 'Staff';
    default:
      return normalized.replace(/_/g, ' ') || 'Staff';
  }
}

function translateAuditAction(action: string, isBn: boolean): string {
  return formatActivityLogAction(action, isBn);
}

function extractActivitySpecificDetail(log: ActivityLog, isBn = true): string {
  return formatActivityLogDetails(log, isBn);
}

function groupConsecutiveLogs(logs: ActivityLog[]): GroupedActivityItem[] {
  const groups: GroupedActivityItem[] = [];
  for (const log of logs) {
    const actionKey = String(log.action || '').trim();
    const moduleKey = String(log.module || '').trim();
    const prev = groups[groups.length - 1];
    if (prev && prev.action === actionKey && prev.module === moduleKey) {
      prev.entries.push(log);
    } else {
      groups.push({
        id: log.id || `${actionKey}-${log.timestamp}-${groups.length}`,
        action: actionKey,
        module: moduleKey,
        entries: [log],
        latestTimestamp: log.timestamp,
      });
    }
  }
  return groups;
}

function csvEscape(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const AdminPerformanceOverview: React.FC<AdminPerformanceOverviewProps> = ({
  staffList,
  orders,
  reviews,
  activityLogs,
  currentRole,
  currentStaff,
  onSelectTab,
  onOpenOrder,
  onUpdateStaff,
  onRecordAuditLog,
  initialSelectedStaffKey = null,
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';
  const fmtDigits = (v: string | number) => (isBn ? toBnDigitsPerf(v) : String(v));

  const isSuperAdmin = currentRole === 'super_admin';
  const isStrictRoleRestricted =
    currentRole === 'moderator' || currentRole === 'manager' || currentRole === 'staff';

  const [mainViewTab, setMainViewTab] = useState<MainViewTab>('ledger');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<RoleFilterKey>('all');
  const [period, setPeriod] = useState<StaffPerfPeriodKey>('all');
  const [customFrom, setCustomFrom] = useState<string>(() => {
    const d = new Date(Date.now() - 29 * 86400000);
    return toDhakaDateKey(d.getTime());
  });
  const [customTo, setCustomTo] = useState<string>(() => toDhakaDateKey(Date.now()));
  const [sortField, setSortField] = useState<SortField>('delivered');
  const [sortDesc, setSortDesc] = useState<boolean>(true);
  const [visibleLogsByMember, setVisibleLogsByMember] = useState<Record<string, number>>({});
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  // Selected Staff Profile state
  const [selectedStaffKey, setSelectedStaffKey] = useState<string | null>(initialSelectedStaffKey);
  const [isCompareModalOpen, setIsCompareModalOpen] = useState<boolean>(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Real-time Firestore state + initial skeleton hydration flag
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [perfSettings, setPerfSettings] = useState<StaffPerformanceSettings>(
    DEFAULT_STAFF_PERFORMANCE_SETTINGS
  );
  const [profileConfigs, setProfileConfigs] = useState<StaffPerformanceMemberConfig[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<StaffAttendanceRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<StaffLeaveRequest[]>([]);
  const [salaryRecords, setSalaryRecords] = useState<StaffSalaryRecord[]>([]);

  // Settings modal draft state
  const [draftWeeklyOffDay, setDraftWeeklyOffDay] = useState<number>(5);
  const [draftWorkStartTime, setDraftWorkStartTime] = useState<string>('10:00');
  const [draftAbsentCutoffTime, setDraftAbsentCutoffTime] = useState<string>('12:00');
  const [draftWeightDelivery, setDraftWeightDelivery] = useState<string>('40');
  const [draftWeightAttendance, setDraftWeightAttendance] = useState<string>('30');
  const [draftWeightTarget, setDraftWeightTarget] = useState<string>('30');
  const [draftPendingAlertOn, setDraftPendingAlertOn] = useState<boolean>(false);
  const [draftPendingThreshold, setDraftPendingThreshold] = useState<string>('15');
  const [draftSuccessDropAlertOn, setDraftSuccessDropAlertOn] = useState<boolean>(false);
  const [draftSuccessDropPct, setDraftSuccessDropPct] = useState<string>('20');
  const [draftAbsentAlertOn, setDraftAbsentAlertOn] = useState<boolean>(false);
  const [savingSettings, setSavingSettings] = useState<boolean>(false);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  useEffect(() => {
    let settled = false;
    const markSettled = () => {
      if (!settled) {
        settled = true;
        setIsInitialLoading(false);
      }
    };
    const fallbackTimer = window.setTimeout(markSettled, 650);

    const unsubSettings = subscribeToStaffPerformanceSettings((s) => {
      setPerfSettings(s);
      markSettled();
    });
    const unsubProfiles = subscribeToStaffPerformanceProfiles((p) => {
      setProfileConfigs(p);
      markSettled();
    });
    const unsubAttendance = subscribeToStaffAttendance((a) => setAttendanceRecords(a));
    const unsubLeaves = subscribeToStaffLeaveRequests((l) => setLeaveRequests(l));
    const unsubSalaries = subscribeToStaffSalaries((recs) => {
      setSalaryRecords(isSuperAdmin ? recs : []);
    }, isSuperAdmin);

    if (!isSuperAdmin && mainViewTab === 'salary') {
      setMainViewTab('ledger');
    }

    return () => {
      window.clearTimeout(fallbackTimer);
      unsubSettings();
      unsubProfiles();
      unsubAttendance();
      unsubLeaves();
      unsubSalaries();
    };
  }, [isSuperAdmin]);

  useEffect(() => {
    if (initialSelectedStaffKey) {
      setSelectedStaffKey(initialSelectedStaffKey);
    }
  }, [initialSelectedStaffKey]);

  const profileConfigsByKey = useMemo(() => {
    const map = new Map<string, StaffPerformanceMemberConfig>();
    for (const cfg of profileConfigs) {
      if (cfg.staffKey) map.set(cfg.staffKey.toLowerCase(), cfg);
      if (cfg.id) map.set(cfg.id, cfg);
    }
    return map;
  }, [profileConfigs]);

  const salaryByKey = useMemo(() => {
    const map = new Map<string, StaffSalaryRecord>();
    if (!isSuperAdmin) return map;
    for (const rec of salaryRecords) {
      if (rec.staffKey) map.set(rec.staffKey.toLowerCase(), rec);
      if (rec.id) map.set(rec.id, rec);
    }
    return map;
  }, [salaryRecords, isSuperAdmin]);

  const periodBounds = useMemo(
    () => computePeriodBounds(period, customFrom, customTo),
    [period, customFrom, customTo]
  );

  const activePeriodLabel = useMemo(() => {
    if (period === 'all') return isBn ? 'সব সময়' : 'All time';
    if (period === 'today') return isBn ? 'আজ' : 'Today';
    if (period === '7d') return isBn ? '৭ দিন' : '7 days';
    if (period === '30d') return isBn ? '৩০ দিন' : '30 days';
    if (period === 'this_month') return isBn ? 'এই মাস' : 'This Month';
    const fromLabel = periodBounds.startMs ? formatDateOnly(periodBounds.startMs, isBn) : '—';
    const toLabel = periodBounds.endMs ? formatDateOnly(periodBounds.endMs, isBn) : '—';
    return `${fromLabel} — ${toLabel}`;
  }, [period, periodBounds, isBn]);

  const effectiveStaffList = useMemo(() => {
    return staffList && staffList.length > 0 ? staffList : currentStaff ? [currentStaff] : [];
  }, [staffList, currentStaff]);

  const fullAnalytics = useMemo(() => {
    return computeFullTeamPerformanceAnalytics({
      staffList: effectiveStaffList,
      orders,
      reviews,
      activityLogs,
      periodBounds,
      settings: perfSettings,
      profileConfigsByKey,
      attendanceRecords,
      leaveRequests,
      salaryByKey,
      isSuperAdminViewer: isSuperAdmin,
    });
  }, [
    effectiveStaffList,
    orders,
    reviews,
    activityLogs,
    periodBounds,
    perfSettings,
    profileConfigsByKey,
    attendanceRecords,
    leaveRequests,
    salaryByKey,
    isSuperAdmin,
  ]);

  const {
    team: allAggregatedTeam,
    analyticsByKey,
    unattributedSummary,
    todayWorkloadBalance,
  } = fullAnalytics;

  // Determine signed-in staff member key for strict role isolation (§6)
  const myOwnMemberKey = useMemo(() => {
    if (!currentStaff) return allAggregatedTeam[0]?.key || null;
    const normEmail = String(currentStaff.email || '').trim().toLowerCase();
    const matched = allAggregatedTeam.find(
      (m) => (normEmail && m.email.toLowerCase() === normEmail) || m.staffIds.has(currentStaff.id)
    );
    return matched?.key || allAggregatedTeam[0]?.key || null;
  }, [allAggregatedTeam, currentStaff]);

  // Role filter + search filter (§3 & §6)
  const visibleTeam = useMemo(() => {
    if (isStrictRoleRestricted && myOwnMemberKey) {
      return allAggregatedTeam.filter((m) => m.key === myOwnMemberKey);
    }

    let list = allAggregatedTeam;
    if (roleFilter !== 'all') {
      list = list.filter((m) => {
        const r = String(m.role || '').toLowerCase();
        if (roleFilter === 'admin') return r === 'admin' || r === 'super_admin';
        if (roleFilter === 'manager') return r === 'manager';
        if (roleFilter === 'moderator') return r === 'moderator' || r === 'staff';
        return true;
      });
    }

    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (m) =>
        m.displayName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        formatRoleLabel(m.role, false).toLowerCase().includes(q) ||
        formatRoleLabel(m.role, true).toLowerCase().includes(q)
    );
  }, [allAggregatedTeam, isStrictRoleRestricted, myOwnMemberKey, roleFilter, searchQuery]);

  // Sorted visible team for Ledger
  const sortedVisibleTeam = useMemo(() => {
    const list = [...visibleTeam];
    list.sort((a, b) => {
      const ma = analyticsByKey.get(a.key);
      const mb = analyticsByKey.get(b.key);

      let diff = 0;
      if (sortField === 'delivered') {
        diff =
          (ma?.deliveredCount || 0) - (mb?.deliveredCount || 0) ||
          (ma?.confirmedCount || 0) - (mb?.confirmedCount || 0);
      } else if (sortField === 'revenue') {
        diff =
          (ma?.deliveredRevenue || 0) - (mb?.deliveredRevenue || 0) ||
          (ma?.deliveredCount || 0) - (mb?.deliveredCount || 0);
      } else if (sortField === 'successRate') {
        const ra = ma?.successRate ?? -1;
        const rb = mb?.successRate ?? -1;
        diff = ra - rb;
      } else if (sortField === 'auditActions') {
        diff = (ma?.auditActionsCount || 0) - (mb?.auditActionsCount || 0);
      }

      if (diff === 0) {
        return a.primaryName.localeCompare(b.primaryName);
      }
      return sortDesc ? -diff : diff;
    });
    return list;
  }, [visibleTeam, analyticsByKey, sortField, sortDesc]);

  // Top performer (§3): by delivered orders, tie-break -> delivered revenue. Shown ONLY when non-zero real data exists.
  const topPerformerAnalytics = useMemo<StaffMemberFullAnalytics | null>(() => {
    if (visibleTeam.length === 0) return null;
    let best: StaffMemberFullAnalytics | null = null;
    for (const m of visibleTeam) {
      const an = analyticsByKey.get(m.key);
      if (!an) continue;
      if (an.deliveredCount <= 0 && an.deliveredRevenue <= 0) continue;
      if (!best) {
        best = an;
      } else if (
        an.deliveredCount > best.deliveredCount ||
        (an.deliveredCount === best.deliveredCount && an.deliveredRevenue > best.deliveredRevenue)
      ) {
        best = an;
      }
    }
    return best;
  }, [visibleTeam, analyticsByKey]);

  const topPerformerKey = topPerformerAnalytics?.member.key || null;

  // Today's Attendance Strip (§9.3)
  const todayKey = useMemo(() => toDhakaDateKey(Date.now()), []);
  const todayAttendanceItems = useMemo(() => {
    const attendanceByKeyAndDate = new Map<string, StaffAttendanceRecord>();
    for (const rec of attendanceRecords) {
      attendanceByKeyAndDate.set(`${rec.staffKey.toLowerCase()}__${rec.dateKey}`, rec);
    }
    const approvedLeaves = leaveRequests.filter((r) => r.status === 'approved');
    const activeMembers = allAggregatedTeam.filter((m) => !m.isRemoved && m.isActive);

    return activeMembers.map((member) => {
      const earliestMap = buildEarliestActivityByDateForMember(member, orders, activityLogs);
      const resolved = resolveDayAttendanceForMember({
        member,
        dateKey: todayKey,
        todayKey,
        settings: perfSettings,
        attendanceByKeyAndDate,
        approvedLeaves,
        earliestActivityMsByDate: earliestMap,
      });
      return {
        member,
        resolved,
      };
    });
  }, [allAggregatedTeam, attendanceRecords, leaveRequests, orders, activityLogs, todayKey, perfSettings]);

  // Pending Leave Requests (§9.2)
  const pendingLeaveRequests = useMemo(() => {
    return leaveRequests.filter((r) => r.status === 'pending');
  }, [leaveRequests]);

  // Owner Alerts Evaluation (§7.6 & §9.4) — OFF by default; fires max once per day per key via Alert Center plumbing
  const firedAlertsSessionRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!isSuperAdmin) return;
    const alertsCfg = perfSettings.alerts;
    if (
      !alertsCfg.pendingThresholdEnabled &&
      !alertsCfg.successDropEnabled &&
      !alertsCfg.absentAlertEnabled
    ) {
      return;
    }

    const lastFiredMap = { ...(perfSettings.lastAlertFiredByKey || {}) };
    let anyFired = false;

    const triggerAlertOnceToday = async (alertKey: string, title: string, message: string) => {
      if (lastFiredMap[alertKey] === todayKey || firedAlertsSessionRef.current.has(alertKey)) {
        return;
      }
      firedAlertsSessionRef.current.add(alertKey);
      lastFiredMap[alertKey] = todayKey;
      anyFired = true;

      try {
        await dispatchAlertRule({
          ruleName: title,
          eventType: 'staff_performance_alert',
          channels: ['Email'],
        });
      } catch {
        // Fallback if backend endpoint is offline
      }

      await logActivityToDB({
        id: `perf-alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        staffId: currentStaff?.id || 'super_admin',
        staffName: currentStaff?.name || 'Super Admin',
        staffEmail: currentStaff?.email || '',
        staffRole: currentRole,
        action: title,
        module: 'Staff',
        targetId: alertKey,
        details: message,
        timestamp: new Date().toISOString(),
      });
    };

    const runAlertChecks = async () => {
      const activeMembers = allAggregatedTeam.filter((m) => !m.isRemoved && m.isActive);
      const { hour, minute } = getDhakaHourAndMinute(Date.now());
      const nowMin = hour * 60 + minute;
      const [cutH, cutM] = String(perfSettings.absentAlertCutoffTime || '12:00')
        .split(':')
        .map(Number);
      const cutoffMin = (Number.isFinite(cutH) ? cutH : 12) * 60 + (Number.isFinite(cutM) ? cutM : 0);

      for (const m of activeMembers) {
        const an = analyticsByKey.get(m.key);
        if (!an) continue;

        // (a) Staff in-hand pending exceeds threshold (§7.6a)
        if (
          alertsCfg.pendingThresholdEnabled &&
          an.workload.inHandCount > (alertsCfg.pendingThresholdCount || 15)
        ) {
          const key = `pending_${m.safeDocId}_${todayKey}`;
          await triggerAlertOnceToday(
            key,
            'স্টাফ কাজের চাপ সতর্কতা',
            `${m.primaryName}-এর হাতে এখন ${toBnDigitsPerf(an.workload.inHandCount)}টি অর্ডার প্রসেসিংয়ে আছে (সীমা: ${toBnDigitsPerf(alertsCfg.pendingThresholdCount)})।`
          );
        }

        // (b) Staff success rate drops sharply vs previous period (§7.6b)
        if (
          alertsCfg.successDropEnabled &&
          an.successRateDeltaPts !== null &&
          an.successRateDeltaPts <= -Math.abs(alertsCfg.successDropPct || 20)
        ) {
          const key = `drop_${m.safeDocId}_${todayKey}`;
          await triggerAlertOnceToday(
            key,
            'স্টাফ সফলতার হার হ্রাস সতর্কতা',
            `${m.primaryName}-এর সফলতার হার আগের সময়ের তুলনায় ${toBnDigitsPerf(Math.abs(an.successRateDeltaPts).toFixed(1))}% কমেছে।`
          );
        }
      }

      // (c) Absent alert on working day after cutoff time (§9.4)
      if (alertsCfg.absentAlertEnabled && nowMin >= cutoffMin) {
        for (const item of todayAttendanceItems) {
          if (item.resolved.status === 'not_yet' || item.resolved.status === 'absent') {
            const key = `absent_${item.member.safeDocId}_${todayKey}`;
            await triggerAlertOnceToday(
              key,
              'স্টাফ অনুপস্থিতি সতর্কতা',
              `${item.member.primaryName} আজ নির্ধারিত সময় (${toBnDigitsPerf(perfSettings.absentAlertCutoffTime)}) পর্যন্ত লগইন বা হাজিরা দেননি।`
            );
          }
        }
      }

      if (anyFired) {
        await saveStaffPerformanceSettingsToDB({
          ...perfSettings,
          lastAlertFiredByKey: lastFiredMap,
          updatedAt: new Date().toISOString(),
        });
      }
    };

    runAlertChecks();
  }, [
    isSuperAdmin,
    perfSettings,
    allAggregatedTeam,
    analyticsByKey,
    todayAttendanceItems,
    todayKey,
    currentStaff,
    currentRole,
  ]);

  const includeUnattributedInTable =
    !isStrictRoleRestricted &&
    roleFilter === 'all' &&
    searchQuery.trim() === '' &&
    (unattributedSummary.pendingCount > 0 || unattributedSummary.confirmedCount > 0);

  // Team totals row
  const teamTotals = useMemo(() => {
    let pending = 0;
    let confirmed = 0;
    let processing = 0;
    let delivered = 0;
    let cancelled = 0;
    let returned = 0;
    let revenue = 0;
    let auditActions = 0;

    for (const m of visibleTeam) {
      const met = analyticsByKey.get(m.key);
      if (!met) continue;
      pending += met.pendingAssignedCount;
      confirmed += met.confirmedCount;
      processing += met.processingCount;
      delivered += met.deliveredCount;
      cancelled += met.cancelledCount;
      returned += met.returnedCount;
      revenue += met.deliveredRevenue;
      auditActions += met.auditActionsCount;
    }

    if (includeUnattributedInTable) {
      pending += unattributedSummary.pendingCount;
      confirmed += unattributedSummary.confirmedCount;
      processing += unattributedSummary.processingCount;
      delivered += unattributedSummary.deliveredCount;
      cancelled += unattributedSummary.cancelledCount;
      returned += unattributedSummary.returnedCount;
      revenue += unattributedSummary.deliveredRevenue;
    }

    return {
      pending,
      confirmed,
      processing,
      delivered,
      cancelled,
      returned,
      revenue,
      auditActions,
      successRate: confirmed > 0 ? (delivered / confirmed) * 100 : null,
      returnRate: confirmed > 0 ? (returned / confirmed) * 100 : null,
    };
  }, [visibleTeam, analyticsByKey, includeUnattributedInTable, unattributedSummary]);

  const currentMonthKey = useMemo(() => todayKey.slice(0, 7), [todayKey]);

  const monthlySummaryByKey = useMemo(() => {
    const map = new Map<
      string,
      {
        monthlyScore: number | null;
        workSalary: ReturnType<typeof computeWorkAgainstSalaryMetrics> | null;
      }
    >();

    for (const member of visibleTeam) {
      const an = analyticsByKey.get(member.key);
      const earliest = buildEarliestActivityByDateForMember(member, orders, activityLogs);
      const att = computeMonthlyAttendanceForMember({
        member,
        monthKey: currentMonthKey,
        todayKey,
        settings: perfSettings,
        attendanceRecords,
        leaveRequests,
        earliestActivityMsByDate: earliest,
      });
      const score = computeMonthlyPerformanceScore({
        deliveryRatePct: an?.successRate ?? null,
        attendanceRatePct: att.attendanceRatePct,
        orderTargetProgressPct: an?.orderTargetProgressPct ?? null,
        revenueTargetProgressPct: an?.revenueTargetProgressPct ?? null,
        weights: perfSettings.scoreWeights,
      }).totalScore;

      let workSalary: ReturnType<typeof computeWorkAgainstSalaryMetrics> | null = null;
      if (isSuperAdmin) {
        const cfg =
          profileConfigsByKey.get(member.key.toLowerCase()) ||
          profileConfigsByKey.get(member.safeDocId) ||
          null;
        const salRec =
          salaryByKey.get(member.key.toLowerCase()) ||
          salaryByKey.get(member.safeDocId) ||
          null;
        const memberOrders = orders.filter((o) => {
          const sid = String(
            o.confirmedByStaffId || o.handledByStaffId || o.createdByStaffId || ''
          ).trim();
          const sname = String(
            o.confirmedByStaffName || o.handledByStaffName || o.createdByStaffName || ''
          )
            .trim()
            .toLowerCase();
          return (sid && member.staffIds.has(sid)) || (sname && member.lowerNames.has(sname));
        });
        const snap = computeMonthlyStaffOrderSnapshot(memberOrders, currentMonthKey);
        workSalary = computeWorkAgainstSalaryMetrics({
          monthKey: currentMonthKey,
          salaryRecord: salRec,
          legacyBaseSalary: cfg?.monthlyBaseSalary ?? null,
          monthSnapshot: snap,
          bonusConfig: cfg,
        });
      }

      map.set(member.key, { monthlyScore: score, workSalary });
    }
    return map;
  }, [
    visibleTeam,
    analyticsByKey,
    orders,
    activityLogs,
    currentMonthKey,
    todayKey,
    perfSettings,
    attendanceRecords,
    leaveRequests,
    isSuperAdmin,
    profileConfigsByKey,
    salaryByKey,
  ]);

  const c2Slices = useMemo<OutcomeDonutSlice[]>(() => {
    let delivered = 0;
    let processing = 0;
    let returned = 0;
    let cancelled = 0;

    for (const m of visibleTeam) {
      const met = analyticsByKey.get(m.key);
      if (!met) continue;
      delivered += met.deliveredCount;
      processing += met.processingCount;
      returned += met.returnedCount;
      cancelled += met.cancelledCount;
    }

    if (includeUnattributedInTable) {
      delivered += unattributedSummary.deliveredCount;
      processing += unattributedSummary.processingCount;
      returned += unattributedSummary.returnedCount;
      cancelled += unattributedSummary.cancelledCount;
    }

    return [
      {
        key: 'delivered',
        label: isBn ? 'ডেলিভার্ড' : 'Delivered',
        value: delivered,
        color: PERF_PALETTE.statusDelivered,
      },
      {
        key: 'processing',
        label: isBn ? 'প্রসেসিং' : 'Processing',
        value: processing,
        color: PERF_PALETTE.tealSoft,
      },
      {
        key: 'returned',
        label: isBn ? 'ফেরত' : 'Returned',
        value: returned,
        color: PERF_PALETTE.statusReturned,
      },
      {
        key: 'cancelled',
        label: isBn ? 'বাতিল' : 'Cancelled',
        value: cancelled,
        color: PERF_PALETTE.statusCancelled,
      },
    ];
  }, [visibleTeam, analyticsByKey, includeUnattributedInTable, unattributedSummary, isBn]);

  const c2TotalConfirmed = useMemo(() => {
    const teamSum = visibleTeam.reduce(
      (sum, m) => sum + (analyticsByKey.get(m.key)?.confirmedCount || 0),
      0
    );
    return teamSum + (includeUnattributedInTable ? unattributedSummary.confirmedCount : 0);
  }, [visibleTeam, analyticsByKey, includeUnattributedInTable, unattributedSummary.confirmedCount]);

  const c3DailyData = useMemo<DailyOrdersPoint[]>(() => {
    const uniqueConfirmed = new Map<string, Order>();
    for (const m of visibleTeam) {
      const met = analyticsByKey.get(m.key);
      if (!met) continue;
      for (const o of met.handledOrders) {
        const key = o.id || `${o.createdAt}-${o.totalAmount}`;
        if (!uniqueConfirmed.has(key)) uniqueConfirmed.set(key, o);
      }
    }
    if (includeUnattributedInTable) {
      for (const o of unattributedSummary.handledOrders || []) {
        const key = o.id || `${o.createdAt}-${o.totalAmount}`;
        if (!uniqueConfirmed.has(key)) uniqueConfirmed.set(key, o);
      }
    }

    const bucketMap = new Map<string, { confirmed: number; delivered: number }>();
    for (const o of uniqueConfirmed.values()) {
      const { primaryEventMs } = extractOrderLifecycleTimestamps(o);
      if (!primaryEventMs) continue;
      const dateKey = toDhakaDateKey(primaryEventMs);
      const entry = bucketMap.get(dateKey) || { confirmed: 0, delivered: 0 };
      entry.confirmed += 1;
      if (getCanonicalOrderBucket(o) === 'delivered') entry.delivered += 1;
      bucketMap.set(dateKey, entry);
    }

    const today = new Date();
    const days: Date[] = [];

    if (period === 'today') {
      days.push(new Date(today.getFullYear(), today.getMonth(), today.getDate()));
    } else if (period === '7d') {
      for (let i = 6; i >= 0; i--) {
        days.push(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i));
      }
    } else if (period === '30d' || period === 'this_month') {
      for (let i = 13; i >= 0; i--) {
        days.push(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i));
      }
    } else if (
      period === 'custom' &&
      periodBounds.startMs &&
      periodBounds.endMs &&
      periodBounds.endMs >= periodBounds.startMs
    ) {
      const totalDays = Math.min(
        14,
        Math.max(1, Math.round((periodBounds.endMs - periodBounds.startMs) / 86400000) + 1)
      );
      const endDate = new Date(periodBounds.endMs);
      for (let i = totalDays - 1; i >= 0; i--) {
        days.push(new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate() - i));
      }
    } else if (bucketMap.size > 0) {
      const sortedKeys = Array.from(bucketMap.keys()).sort();
      sortedKeys.slice(-14).forEach((k) => {
        const [y, m, d] = k.split('-').map(Number);
        days.push(new Date(y, m - 1, d));
      });
    } else {
      for (let i = 6; i >= 0; i--) {
        days.push(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i));
      }
    }

    return days.map((d) => {
      const key = toDhakaDateKey(d.getTime());
      const counts = bucketMap.get(key) || { confirmed: 0, delivered: 0 };
      return {
        dateKey: key,
        label: d.toLocaleDateString(isBn ? 'bn-BD' : 'en-GB', { day: '2-digit', month: 'short' }),
        fullLabel: d.toLocaleDateString(isBn ? 'bn-BD' : 'en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }),
        confirmed: counts.confirmed,
        delivered: counts.delivered,
      };
    });
  }, [visibleTeam, analyticsByKey, period, periodBounds, isBn]);

  const handleSortClick = (field: SortField) => {
    if (sortField === field) {
      setSortDesc((prev) => !prev);
    } else {
      setSortField(field);
      setSortDesc(true);
    }
  };

  const handleNavigateToLogs = () => {
    if (onSelectTab) {
      onSelectTab('logs');
    }
  };

  // Handlers for saving per-staff config, ownerNote, attendance override, leave approval, and settings
  const recordAudit = async (action: string, targetId: string, details: string) => {
    if (onRecordAuditLog) {
      onRecordAuditLog(action, 'Staff', targetId, details);
      return;
    }
    await logActivityToDB({
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      staffId: currentStaff?.id || 'super_admin',
      staffName: currentStaff?.name || 'Super Admin',
      staffEmail: currentStaff?.email || '',
      staffRole: currentRole,
      action,
      module: 'Staff',
      targetId,
      details,
      timestamp: new Date().toISOString(),
    });
  };

  const handleSaveMemberConfig = async (
    member: AggregatedPerfStaffMember,
    updates: Partial<StaffPerformanceMemberConfig>,
    auditDescription: string
  ) => {
    const existing =
      profileConfigsByKey.get(member.key.toLowerCase()) ||
      profileConfigsByKey.get(member.safeDocId);

    const payload: StaffPerformanceMemberConfig = {
      id: member.safeDocId,
      staffKey: member.key.toLowerCase(),
      staffId: member.primaryStaffId,
      email: member.email,
      monthlyOrderTarget:
        updates.monthlyOrderTarget !== undefined
          ? updates.monthlyOrderTarget
          : existing?.monthlyOrderTarget ?? null,
      monthlyRevenueTarget:
        updates.monthlyRevenueTarget !== undefined
          ? updates.monthlyRevenueTarget
          : existing?.monthlyRevenueTarget ?? null,
      bonusType: updates.bonusType !== undefined ? updates.bonusType : existing?.bonusType ?? 'none',
      bonusValue: updates.bonusValue !== undefined ? updates.bonusValue : existing?.bonusValue ?? 0,
      monthlyBaseSalary:
        updates.monthlyBaseSalary !== undefined
          ? updates.monthlyBaseSalary
          : existing?.monthlyBaseSalary ?? null,
      praiseWarningLogs:
        updates.praiseWarningLogs !== undefined
          ? updates.praiseWarningLogs
          : existing?.praiseWarningLogs ?? [],
      updatedAt: new Date().toISOString(),
      updatedBy: currentStaff?.name || 'Super Admin',
    };

    await saveStaffPerformanceProfileToDB(payload);
    await recordAudit('স্টাফ পারফরম্যান্স কনফিগারেশন আপডেট', member.email || member.primaryName, auditDescription);
    showToast(t('সফলভাবে সংরক্ষণ করা হয়েছে', 'Saved successfully'));
  };

  const handleSaveSalaryAmount = async (
    member: AggregatedPerfStaffMember,
    newSalary: number | null
  ) => {
    if (!isSuperAdmin) return;
    const existingRec =
      salaryByKey.get(member.key.toLowerCase()) ||
      salaryByKey.get(member.safeDocId) ||
      null;
    const legacyCfg =
      profileConfigsByKey.get(member.key.toLowerCase()) ||
      profileConfigsByKey.get(member.safeDocId) ||
      null;

    const prevAmount =
      existingRec && existingRec.monthlySalary !== undefined
        ? existingRec.monthlySalary
        : legacyCfg?.monthlyBaseSalary ?? null;

    await saveStaffSalaryAmountToDB({
      staffKey: member.key,
      staffId: member.primaryStaffId,
      staffName: member.primaryName,
      email: member.email,
      newSalary,
      actorName: currentStaff?.name || 'Super Admin',
      actorId: currentStaff?.id,
      existingRecord: existingRec,
      legacyPreviousSalary: prevAmount,
    });

    await recordAudit(
      'স্টাফ বেতন আপডেট',
      member.email || member.primaryName,
      `${member.primaryName}: Monthly salary ${
        prevAmount ? `৳${prevAmount}` : 'Unset'
      } -> ${newSalary ? `৳${newSalary}` : 'Unset'}`
    );
    showToast(t('বেতন সংরক্ষণ করা হয়েছে', 'Salary saved'));
  };

  const handleAddSalaryDeduction = async (params: {
    member: AggregatedPerfStaffMember;
    monthKey: string;
    amount: number;
    note: string;
  }) => {
    if (!isSuperAdmin) return;
    const { member, monthKey, amount, note } = params;
    const existingRec =
      salaryByKey.get(member.key.toLowerCase()) ||
      salaryByKey.get(member.safeDocId) ||
      null;
    await saveStaffSalaryDeductionToDB({
      staffKey: member.key,
      staffId: member.primaryStaffId,
      staffName: member.primaryName,
      email: member.email,
      monthKey,
      amount,
      note,
      actorName: currentStaff?.name || 'Super Admin',
      existingRecord: existingRec,
    });
    await recordAudit(
      'স্টাফ বেতন কর্তন যুক্ত',
      member.email || member.primaryName,
      `${member.primaryName} (${monthKey}): -৳${amount} (${note})`
    );
    showToast(t('কর্তন সংরক্ষণ করা হয়েছে', 'Deduction added'));
  };

  const handleDeleteSalaryDeduction = async (params: {
    member: AggregatedPerfStaffMember;
    deductionId: string;
  }) => {
    if (!isSuperAdmin) return;
    const { member, deductionId } = params;
    const existingRec =
      salaryByKey.get(member.key.toLowerCase()) ||
      salaryByKey.get(member.safeDocId) ||
      null;
    if (!existingRec) return;
    await deleteStaffSalaryDeductionFromDB({
      staffKey: member.key,
      deductionId,
      actorName: currentStaff?.name || 'Super Admin',
      existingRecord: existingRec,
    });
    await recordAudit(
      'স্টাফ বেতন কর্তন মুছে ফেলা',
      member.email || member.primaryName,
      `${member.primaryName}: Removed salary deduction (${deductionId})`
    );
    showToast(t('কর্তন মুছে ফেলা হয়েছে', 'Deduction removed'));
  };

  const handleSaveStaffOwnerNote = async (staff: StaffUser, note: string) => {
    if (onUpdateStaff) {
      await onUpdateStaff({
        ...staff,
        ownerNote: note,
        updatedAt: new Date().toISOString(),
      });
      showToast(t('মালিকের নোট সংরক্ষিত হয়েছে', 'Owner note saved'));
    }
  };

  const handleSaveAttendanceOverride = async (params: {
    member: AggregatedPerfStaffMember;
    dateKey: string;
    status: StaffAttendanceStatus;
    isLate?: boolean;
    note?: string;
  }) => {
    const { member, dateKey, status, isLate = false, note } = params;
    const recordId = `${member.safeDocId}__${dateKey}`;
    const record: StaffAttendanceRecord = {
      id: recordId,
      staffKey: member.key.toLowerCase(),
      staffId: member.primaryStaffId,
      staffEmail: member.email,
      staffName: member.primaryName,
      dateKey,
      status,
      source: 'owner_override',
      isLate,
      note: note || '',
      updatedAt: new Date().toISOString(),
      updatedBy: currentStaff?.name || 'Super Admin',
    };
    await saveStaffAttendanceRecordToDB(record);
    await recordAudit(
      'স্টাফ হাজিরা আপডেট',
      member.email || member.primaryName,
      `${member.primaryName}-এর ${dateKey} তারিখের হাজিরা '${status}' হিসেবে মার্ক করা হয়েছে।`
    );
    showToast(t('হাজিরা সংরক্ষিত হয়েছে', 'Attendance saved'));
  };

  const handleDecideLeaveRequest = async (
    req: StaffLeaveRequest,
    decision: 'approved' | 'rejected'
  ) => {
    if (!isSuperAdmin) return;
    const updatedReq: StaffLeaveRequest = {
      ...req,
      status: decision,
      decidedAt: new Date().toISOString(),
      decidedBy: currentStaff?.name || 'Super Admin',
    };
    await saveStaffLeaveRequestToDB(updatedReq);

    if (decision === 'approved') {
      const safeDocId = toSafeStaffKeyDocId(req.staffKey);
      const dates = enumerateDateKeysBetween(req.fromDate, req.toDate);
      for (const dk of dates) {
        const rec: StaffAttendanceRecord = {
          id: `${safeDocId}__${dk}`,
          staffKey: req.staffKey.toLowerCase(),
          staffId: req.staffId,
          staffEmail: req.staffEmail,
          staffName: req.staffName,
          dateKey: dk,
          status: 'leave',
          source: 'leave_approved',
          isLate: false,
          note: req.reason,
          updatedAt: new Date().toISOString(),
          updatedBy: currentStaff?.name || 'Super Admin',
        };
        await saveStaffAttendanceRecordToDB(rec);
      }
    }

    await recordAudit(
      decision === 'approved' ? 'ছুটির আবেদন অনুমোদিত' : 'ছুটির আবেদন বাতিল',
      req.staffEmail || req.staffName,
      `${req.staffName}-এর ছুটির আবেদন (${req.fromDate} থেকে ${req.toDate}: "${req.reason}") ${
        decision === 'approved' ? 'অনুমোদন' : 'বাতিল'
      } করা হয়েছে।`
    );
    showToast(
      decision === 'approved'
        ? t('ছুটি অনুমোদন করা হয়েছে', 'Leave approved')
        : t('ছুটির আবেদন বাতিল করা হয়েছে', 'Leave request rejected')
    );
  };

  const openSettingsModal = () => {
    setDraftWeeklyOffDay(perfSettings.weeklyOffDay ?? 5);
    setDraftWorkStartTime(perfSettings.workStartTime || '10:00');
    setDraftAbsentCutoffTime(perfSettings.absentAlertCutoffTime || '12:00');
    setDraftWeightDelivery(String(perfSettings.scoreWeights?.deliveryRate ?? 40));
    setDraftWeightAttendance(String(perfSettings.scoreWeights?.attendanceRate ?? 30));
    setDraftWeightTarget(String(perfSettings.scoreWeights?.targetProgress ?? 30));
    setDraftPendingAlertOn(Boolean(perfSettings.alerts?.pendingThresholdEnabled));
    setDraftPendingThreshold(String(perfSettings.alerts?.pendingThresholdCount ?? 15));
    setDraftSuccessDropAlertOn(Boolean(perfSettings.alerts?.successDropEnabled));
    setDraftSuccessDropPct(String(perfSettings.alerts?.successDropPct ?? 20));
    setDraftAbsentAlertOn(Boolean(perfSettings.alerts?.absentAlertEnabled));
    setIsSettingsModalOpen(true);
  };

  const handleSaveSettingsModal = async () => {
    if (!isSuperAdmin) return;
    setSavingSettings(true);
    try {
      const nextSettings: StaffPerformanceSettings = {
        ...perfSettings,
        weeklyOffDay: Number(draftWeeklyOffDay),
        workStartTime: draftWorkStartTime || '10:00',
        absentAlertCutoffTime: draftAbsentCutoffTime || '12:00',
        scoreWeights: {
          deliveryRate: Math.max(0, Number(draftWeightDelivery) || 0),
          attendanceRate: Math.max(0, Number(draftWeightAttendance) || 0),
          targetProgress: Math.max(0, Number(draftWeightTarget) || 0),
        },
        alerts: {
          pendingThresholdEnabled: draftPendingAlertOn,
          pendingThresholdCount: Math.max(1, Number(draftPendingThreshold) || 15),
          successDropEnabled: draftSuccessDropAlertOn,
          successDropPct: Math.max(5, Number(draftSuccessDropPct) || 20),
          absentAlertEnabled: draftAbsentAlertOn,
        },
        updatedAt: new Date().toISOString(),
        updatedBy: currentStaff?.name || 'Super Admin',
      };
      await saveStaffPerformanceSettingsToDB(nextSettings);
      await recordAudit(
        'স্টাফ পারফরম্যান্স নিয়ম ও অ্যালার্ট আপডেট',
        'staff_performance_settings',
        `সাপ্তাহিক ছুটি, অফিস শুরু (${nextSettings.workStartTime}), স্কোর ওজন ও অ্যালার্ট সেটিংস আপডেট করা হয়েছে।`
      );
      setIsSettingsModalOpen(false);
      showToast(t('সেটিংস সংরক্ষিত হয়েছে', 'Settings saved'));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Staff Member',
      'Email',
      'Role',
      'Pending / Unconfirmed',
      'Confirmed Orders',
      'Processing',
      'Delivered',
      'Cancelled',
      'Returned',
      'Success Rate (%)',
      'Return Rate (%)',
      'Audit Actions',
      'Delivered Revenue (BDT)',
      'Period',
    ];

    const rows = sortedVisibleTeam.map((m) => {
      const met = analyticsByKey.get(m.key);
      return [
        m.displayName,
        m.email,
        formatRoleLabel(m.role, false),
        met?.pendingAssignedCount || 0,
        met?.confirmedCount || 0,
        met?.processingCount || 0,
        met?.deliveredCount || 0,
        met?.cancelledCount || 0,
        met?.returnedCount || 0,
        met && met.successRate !== null ? met.successRate.toFixed(1) : '—',
        met && met.returnRate !== null ? met.returnRate.toFixed(1) : '—',
        met?.auditActionsCount || 0,
        met?.deliveredRevenue || 0,
        activePeriodLabel,
      ];
    });

    if (includeUnattributedInTable) {
      rows.push([
        'Unattributed / Storefront',
        '—',
        '—',
        unattributedSummary.pendingCount,
        unattributedSummary.confirmedCount,
        unattributedSummary.processingCount,
        unattributedSummary.deliveredCount,
        unattributedSummary.cancelledCount,
        unattributedSummary.returnedCount,
        '—',
        '—',
        0,
        unattributedSummary.deliveredRevenue,
        activePeriodLabel,
      ]);
    }

    rows.push([
      'Team Total',
      '',
      '',
      teamTotals.pending,
      teamTotals.confirmed,
      teamTotals.processing,
      teamTotals.delivered,
      teamTotals.cancelled,
      teamTotals.returned,
      teamTotals.successRate !== null ? teamTotals.successRate.toFixed(1) : '—',
      teamTotals.returnRate !== null ? teamTotals.returnRate.toFixed(1) : '—',
      teamTotals.auditActions,
      teamTotals.revenue,
      activePeriodLabel,
    ]);

    const csvContent =
      '\uFEFF' + [headers, ...rows].map((line) => line.map(csvEscape).join(',')).join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `kenax-staff-performance-${period}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const uniqueActiveCount = useMemo(
    () => visibleTeam.filter((m) => !m.isRemoved && m.isActive).length,
    [visibleTeam]
  );

  const periodOptions: Array<{ key: StaffPerfPeriodKey; label: string }> = [
    { key: 'all', label: t('সব সময়', 'All time') },
    { key: 'today', label: t('আজ', 'Today') },
    { key: '7d', label: t('৭ দিন', '7 days') },
    { key: '30d', label: t('৩০ দিন', '30 days') },
    { key: 'this_month', label: t('এই মাস', 'This Month') },
    { key: 'custom', label: t('কাস্টম', 'Custom') },
  ];

  const roleFilterOptions: Array<{ key: RoleFilterKey; label: string }> = [
    { key: 'all', label: t('সবাই', 'All') },
    { key: 'moderator', label: t('মডারেটর', 'Moderator') },
    { key: 'manager', label: t('ম্যানেজার', 'Manager') },
    { key: 'admin', label: t('অ্যাডমিন', 'Admin') },
  ];

  const sortOptions: Array<{ key: SortField; label: string }> = [
    { key: 'delivered', label: t('ডেলিভার্ড', 'Delivered') },
    { key: 'revenue', label: t('আয়', 'Revenue') },
    { key: 'successRate', label: t('সফলতার হার', 'Success Rate') },
    { key: 'auditActions', label: t('অডিট অ্যাকশন', 'Audit Actions') },
  ];

  const zeroOrdersNote = t(
    'এই সময়কালে কোনো নিশ্চিত অর্ডার নেই।',
    'No confirmed orders in this period yet.'
  );

  // Access control: restricted roles stay locked on their own profile; Super Admin / Admin can drill into any profile
  const effectiveProfileKey = isStrictRoleRestricted ? myOwnMemberKey : selectedStaffKey;
  const activeProfileAnalytics = effectiveProfileKey
    ? analyticsByKey.get(effectiveProfileKey) || null
    : null;

  const renderDeltaBadge = (deltaPct: number | null, suffix = '%') => {
    if (deltaPct === null || !Number.isFinite(deltaPct) || deltaPct === 0) return null;
    const isUp = deltaPct > 0;
    return (
      <span
        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums ${
          isUp
            ? 'bg-[#047857]/10 text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300'
            : 'bg-[#BE123C]/10 text-[#BE123C] dark:bg-rose-950/60 dark:text-rose-300'
        }`}
        title={t('আগের সমান সময়ের তুলনায় পরিবর্তন', 'Change vs. previous equal period')}
      >
        {isUp ? '↑' : '↓'}
        {fmtDigits(Math.abs(deltaPct).toFixed(1))}
        {suffix}
      </span>
    );
  };

  if (isInitialLoading) {
    return (
      <div className="space-y-5 min-w-0 max-w-full overflow-x-clip animate-pulse">
        <div className="p-4 sm:p-5 rounded-2xl bg-[#FFF9EC] dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="h-7 w-48 rounded-lg bg-[#EAE0C8]/70 dark:bg-slate-800" />
            <div className="h-10 w-60 rounded-xl bg-[#EAE0C8]/60 dark:bg-slate-800" />
          </div>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-9 w-20 rounded-lg bg-[#EAE0C8]/60 dark:bg-slate-800" />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-28 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800" />
          <div className="h-28 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800" />
        </div>
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-3">
          <div className="h-6 w-56 rounded-lg bg-[#EAE0C8]/60 dark:bg-slate-800" />
          {[1, 2, 3, 4].map((r) => (
            <div key={r} className="h-14 rounded-xl bg-[#FFF9EC]/70 dark:bg-slate-800/70" />
          ))}
        </div>
      </div>
    );
  }

  // Per-Staff Performance Profile view
  if (activeProfileAnalytics) {
    const memberCfg =
      profileConfigsByKey.get(activeProfileAnalytics.member.key.toLowerCase()) ||
      profileConfigsByKey.get(activeProfileAnalytics.member.safeDocId) ||
      null;

    const activeSalaryRecord = isSuperAdmin
      ? salaryByKey.get(activeProfileAnalytics.member.key.toLowerCase()) ||
        salaryByKey.get(activeProfileAnalytics.member.safeDocId) ||
        null
      : null;

    return (
      <div className="space-y-5 min-w-0 max-w-full overflow-x-clip">
        {toastMessage && (
          <div className="fixed top-4 right-4 z-50 px-4 py-3 rounded-xl bg-[#0F766E] text-white shadow-lg flex items-center gap-2 text-xs font-bold print:hidden">
            <Check className="w-4 h-4 shrink-0" />
            <span>{toastMessage}</span>
          </div>
        )}

        <StaffProfileView
          analytics={activeProfileAnalytics}
          allOrders={orders}
          allActivityLogs={activityLogs}
          period={period}
          periodLabel={activePeriodLabel}
          periodBounds={periodBounds}
          customFrom={customFrom}
          customTo={customTo}
          onChangePeriod={setPeriod}
          onChangeCustomFrom={setCustomFrom}
          onChangeCustomTo={setCustomTo}
          settings={perfSettings}
          memberConfig={memberCfg}
          attendanceRecords={attendanceRecords}
          leaveRequests={leaveRequests}
          salaryRecord={activeSalaryRecord}
          isSuperAdmin={isSuperAdmin}
          canSwitchStaff={!isStrictRoleRestricted}
          isBn={isBn}
          onBackToTeam={() => setSelectedStaffKey(null)}
          onOpenOrder={onOpenOrder}
          onSaveMemberConfig={handleSaveMemberConfig}
          onSaveStaffOwnerNote={handleSaveStaffOwnerNote}
          onSaveAttendanceOverride={handleSaveAttendanceOverride}
          onSaveSalaryAmount={isSuperAdmin ? handleSaveSalaryAmount : undefined}
          onAddSalaryDeduction={isSuperAdmin ? handleAddSalaryDeduction : undefined}
          onDeleteSalaryDeduction={isSuperAdmin ? handleDeleteSalaryDeduction : undefined}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5 min-w-0 max-w-full overflow-x-clip pb-24 md:pb-0">
      {toastMessage && (
        <div className="fixed top-4 right-4 z-50 px-4 py-3 rounded-xl bg-[#0F766E] text-white shadow-lg flex items-center gap-2 text-xs font-bold print:hidden">
          <Check className="w-4 h-4 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Bar: Heading, View Tabs, Search, Role Filter & Period Selector */}
      <div className="p-4 sm:p-5 rounded-2xl bg-[#FFF9EC] dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-4 min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
              {t('স্টাফ পারফরম্যান্স', 'Staff Performance')}
            </h2>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-800 text-[#0F766E] dark:text-teal-300 border border-[#EAE0C8] dark:border-slate-700">
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <span>{activePeriodLabel}</span>
            </span>

            {/* Main View Switcher: Ledger | Attendance | Salary Sheet (Super Admin only) */}
            <div className="hidden md:inline-flex items-center p-1 rounded-xl bg-white dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 gap-1">
              <button
                type="button"
                onClick={() => setMainViewTab('ledger')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors min-h-[38px] cursor-pointer ${
                  mainViewTab === 'ledger'
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0F766E] dark:hover:text-teal-300'
                }`}
              >
                {t('পারফরম্যান্স লেজার', 'Performance Ledger')}
              </button>
              <button
                type="button"
                onClick={() => setMainViewTab('attendance')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors min-h-[38px] cursor-pointer ${
                  mainViewTab === 'attendance'
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0F766E] dark:hover:text-teal-300'
                }`}
              >
                {t('হাজিরা খাতা', 'Attendance Register')}
              </button>
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => setMainViewTab('salary')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors min-h-[38px] cursor-pointer ${
                    mainViewTab === 'salary'
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#0F766E] dark:hover:text-teal-300'
                  }`}
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>{t('বেতন শিট', 'Salary Sheet')}</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="relative w-full sm:w-60 shrink-0">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('স্টাফের নাম বা ইমেইল খুঁজুন...', 'Search staff member...')}
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E] min-h-[44px]"
              />
            </div>

            {visibleTeam.length >= 2 && (
              <button
                type="button"
                onClick={() => setIsCompareModalOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 text-[#0F766E] dark:text-teal-300 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E] transition-colors min-h-[44px] cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>{t('দুই স্টাফ তুলনা', 'Compare Staff')}</span>
              </button>
            )}

            {isSuperAdmin && (
              <button
                type="button"
                onClick={openSettingsModal}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E] transition-colors min-h-[44px] cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                <span>{t('নিয়ম ও অ্যালার্ট', 'Rules & Alerts')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Period & Role Filter Row (shown on Ledger tab) */}
        {mainViewTab === 'ledger' && (
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-[#EAE0C8]/80 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              {periodOptions.map((opt) => {
                const isActive = period === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setPeriod(opt.key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors min-h-[40px] cursor-pointer ${
                      isActive
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E]/50 hover:text-[#0F766E]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}

              {period === 'custom' && (
                <div className="flex flex-wrap items-center gap-2 text-xs ml-1">
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    aria-label={t('শুরুর তারিখ', 'Start date')}
                    className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 min-h-[40px]"
                  />
                  <span className="text-slate-400 font-bold">—</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    aria-label={t('শেষ তারিখ', 'End date')}
                    className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 min-h-[40px]"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mr-1">
                {t('রোল:', 'Role:')}
              </span>
              {roleFilterOptions.map((rf) => {
                const active = roleFilter === rf.key;
                return (
                  <button
                    key={rf.key}
                    type="button"
                    onClick={() => setRoleFilter(rf.key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors min-h-[40px] cursor-pointer ${
                      active
                        ? 'bg-[#0F766E]/15 text-[#0F766E] dark:bg-teal-950/70 dark:text-teal-300 border border-[#0F766E]/40'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E]/40'
                    }`}
                  >
                    {rf.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Today's Attendance Strip */}
      {todayAttendanceItems.length > 0 && mainViewTab !== 'salary' && (
        <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <UserCheck className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
            <span className="text-xs font-extrabold text-slate-900 dark:text-white">
              {t('আজকের হাজিরা', "Today's Attendance")}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {todayAttendanceItems.map(({ member, resolved }) => {
              let badgeText = t('এখনো আসেনি', 'Not in yet');
              let badgeClass =
                'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700';

              if (resolved.status === 'present') {
                badgeText = resolved.isLate ? t('দেরি', 'Late') : t('হাজির', 'Present');
                badgeClass = resolved.isLate
                  ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                  : 'bg-[#047857]/10 text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300 border-[#047857]/25 dark:border-emerald-800';
              } else if (resolved.status === 'half_day') {
                badgeText = t('অর্ধদিবস', 'Half day');
                badgeClass =
                  'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800';
              } else if (resolved.status === 'leave') {
                badgeText = t('ছুটি', 'On leave');
                badgeClass =
                  'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200 dark:border-sky-800';
              } else if (resolved.status === 'weekly_off') {
                badgeText = t('সাপ্তাহিক ছুটি', 'Weekly off');
                badgeClass =
                  'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border-slate-200 dark:border-slate-700';
              } else if (resolved.status === 'absent') {
                badgeText = t('অনুপস্থিত', 'Absent');
                badgeClass =
                  'bg-rose-50 text-[#BE123C] dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800';
              }

              return (
                <button
                  key={member.key}
                  type="button"
                  onClick={() => setSelectedStaffKey(member.key)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold transition-transform hover:scale-[1.01] cursor-pointer ${badgeClass}`}
                >
                  <span>{member.primaryName}:</span>
                  <span className="font-black">{badgeText}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Pending Leave Requests Card (Super Admin 1-tap Approve / Reject) */}
      {isSuperAdmin && pendingLeaveRequests.length > 0 && mainViewTab !== 'salary' && (
        <div className="p-4 rounded-2xl bg-[#FFF9EC] dark:bg-slate-900 border border-[#F2A007]/50 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#9A5B00] dark:text-[#F2A007]" />
              <span>
                {t(
                  `অপেক্ষমাণ ছুটির আবেদন (${fmtDigits(pendingLeaveRequests.length)})`,
                  `Pending Leave Requests (${pendingLeaveRequests.length})`
                )}
              </span>
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingLeaveRequests.map((req) => (
              <div
                key={req.id}
                className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {req.staffName}
                  </div>
                  <div className="text-[11px] font-bold text-[#0F766E] dark:text-teal-400 tabular-nums">
                    {fmtDigits(req.fromDate)} {t('থেকে', 'to')} {fmtDigits(req.toDate)}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 break-words">
                    {req.reason}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDecideLeaveRequest(req, 'approved')}
                    className="px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold hover:bg-[#0D665F] min-h-[44px] cursor-pointer"
                  >
                    {t('অনুমোদন', 'Approve')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDecideLeaveRequest(req, 'rejected')}
                    className="px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold hover:bg-rose-100 dark:hover:bg-rose-900/50 min-h-[44px] cursor-pointer"
                  >
                    {t('বাতিল', 'Reject')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main View Content */}
      {mainViewTab === 'attendance' ? (
        <StaffAttendanceRegister
          team={visibleTeam}
          orders={orders}
          activityLogs={activityLogs}
          settings={perfSettings}
          attendanceRecords={attendanceRecords}
          leaveRequests={leaveRequests}
          isSuperAdmin={isSuperAdmin}
          isBn={isBn}
          onSaveAttendanceOverride={handleSaveAttendanceOverride}
        />
      ) : mainViewTab === 'salary' && isSuperAdmin ? (
        <StaffSalarySheet
          isSuperAdmin={isSuperAdmin}
          team={visibleTeam}
          orders={orders}
          profileConfigsByKey={profileConfigsByKey}
          salaryByKey={salaryByKey}
          onOpenStaffProfile={(key) => setSelectedStaffKey(key)}
          onAddDeduction={handleAddSalaryDeduction}
          onDeleteDeduction={handleDeleteSalaryDeduction}
        />
      ) : (
        <>
          {/* Top Leaderboard Strip & Today's Workload Balance */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
            {topPerformerAnalytics && (
              <div className="p-4 rounded-2xl bg-[#FFF9EC] dark:bg-slate-900 border border-[#F2A007]/50 flex items-center justify-between gap-3 min-w-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#F2A007]/20 text-[#9A5B00] dark:text-[#F2A007] flex items-center justify-center shrink-0">
                    <Award className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-extrabold text-[#9A5B00] dark:text-[#F2A007]">
                        {t('সেরা পারফর্মার', 'Top Performer')} ({activePeriodLabel})
                      </span>
                    </div>
                    <div className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                      {topPerformerAnalytics.member.displayName}
                    </div>
                    <div className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                      {t('ডেলিভার্ড:', 'Delivered:')}{' '}
                      {formatPerfNumber(topPerformerAnalytics.deliveredCount, isBn)} ·{' '}
                      {t('বিক্রি:', 'Sales:')}{' '}
                      {formatPerfTaka(topPerformerAnalytics.deliveredRevenue, isBn)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedStaffKey(topPerformerAnalytics.member.key)}
                  className="px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold hover:bg-[#0D665F] shrink-0 min-h-[44px] cursor-pointer"
                >
                  {t('প্রোফাইল দেখুন', 'View Profile')}
                </button>
              </div>
            )}

            {/* Today's Workload Balance */}
            <div
              className={`p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-2.5 min-w-0 ${
                !topPerformerAnalytics ? 'lg:col-span-2' : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                  <span>{t('আজকের কাজের ভারসাম্য', "Today's Workload Balance")}</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs font-extrabold text-[#B45309] dark:text-amber-300 tabular-nums">
                  {t('অনির্ধারিত পেন্ডিং:', 'Unassigned Pending:')}{' '}
                  {formatPerfNumber(todayWorkloadBalance.totalUnassignedPendingCount, isBn)}
                  {todayWorkloadBalance.unassignedPendingTodayCount > 0
                    ? ` (${t('আজ', 'Today')} ${formatPerfNumber(
                        todayWorkloadBalance.unassignedPendingTodayCount,
                        isBn
                      )})`
                    : ''}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {todayWorkloadBalance.perStaffTodayOrders.map((st) => (
                  <button
                    key={st.staffKey}
                    type="button"
                    onClick={() => setSelectedStaffKey(st.staffKey)}
                    className="px-2.5 py-1.5 rounded-xl bg-[#FFF9EC]/70 dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 hover:border-[#0F766E] tabular-nums cursor-pointer"
                  >
                    {st.name}: {t('আজ', 'Today')} {formatPerfNumber(st.count, isBn)} ·{' '}
                    {t('হাতে', 'In hand')} {formatPerfNumber(st.inHandCount, isBn)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Staff Order Handling Ledger & Attribution */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-4 min-w-0">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#EAE0C8]/80 dark:border-slate-800 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                  <span>{t('স্টাফ অর্ডার হ্যান্ডলিং লেজার', 'Staff Order Handling Ledger')}</span>
                </h3>
                <span className="text-[11px] font-bold text-[#0F766E] dark:text-teal-300 px-2.5 py-0.5 rounded-md bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 tabular-nums">
                  {t(
                    `${formatPerfNumber(uniqueActiveCount, true)} জন সক্রিয় স্টাফ`,
                    `${formatPerfNumber(uniqueActiveCount, false)} Active`
                  )}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <div className="flex flex-wrap items-center gap-1 text-[11px]">
                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 font-semibold mr-0.5">
                    <ArrowDownUp className="w-3 h-3" />
                    <span>{t('সাজান:', 'Sort:')}</span>
                  </span>
                  {sortOptions.map((opt) => {
                    const active = sortField === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => handleSortClick(opt.key)}
                        className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors min-h-[36px] cursor-pointer ${
                          active
                            ? 'bg-[#0F766E]/10 text-[#0F766E] dark:bg-teal-950/60 dark:text-teal-300 border border-[#0F766E]/30'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 border border-transparent'
                        }`}
                      >
                        {opt.label}
                        {active ? (sortDesc ? ' ↓' : ' ↑') : ''}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-300 border border-[#EAE0C8] dark:border-slate-700 hover:bg-[#0F766E] hover:text-white transition-colors shrink-0 min-h-[44px] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t('CSV ডাউনলোড', 'Export CSV')}</span>
                </button>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed mb-3.5 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
              {t(
                'হিসাবের নিয়ম (শুধু কনফার্মড অর্ডারে): সফলতার হার = ডেলিভার্ড ÷ কনফার্মড অর্ডার · ফেরত হার = ফেরত ÷ কনফার্মড অর্ডার (পেন্ডিং অর্ডার হিসাবের বাইরে)।',
                'Rate basis (Confirmed orders only): Success Rate = Delivered ÷ Confirmed Orders · Return Rate = Returned ÷ Confirmed Orders (pending orders excluded).'
              )}
            </p>

            {/* Mobile 360px Tappable Staff Cards */}
            <div className="md:hidden space-y-3">
              {sortedVisibleTeam.map((member) => {
                const met = analyticsByKey.get(member.key);
                const summary = monthlySummaryByKey.get(member.key);
                const isTop = topPerformerKey === member.key;
                const workSalary = isSuperAdmin ? summary?.workSalary : null;

                return (
                  <button
                    key={member.key}
                    type="button"
                    onClick={() => setSelectedStaffKey(member.key)}
                    className="w-full text-left p-3.5 rounded-2xl bg-[#FFF9EC]/60 dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 space-y-3 active:scale-[0.99] transition-transform cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white font-black text-sm flex items-center justify-center shrink-0">
                          {member.primaryName.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                            {member.displayName}
                          </div>
                          <div className="flex flex-wrap items-center gap-1 mt-0.5">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#0F766E]/10 dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300 border border-[#0F766E]/20">
                              {formatRoleLabel(member.role, isBn)}
                            </span>
                            {isTop && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#F2A007]/15 text-[#9A5B00] dark:text-[#F2A007] border border-[#F2A007]/40">
                                <Award className="w-3 h-3" />
                                <span>{t('সেরা', 'Top')}</span>
                              </span>
                            )}
                            {met?.isInactive7d && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                {t('নিষ্ক্রিয়', 'Inactive')}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400">
                          {t('মাসিক স্কোর', 'Score')}
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs font-black text-[#0F766E] dark:text-teal-300 tabular-nums">
                          {summary?.monthlyScore !== null && summary?.monthlyScore !== undefined
                            ? fmtDigits(summary.monthlyScore)
                            : '—'}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                      <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8]/80 dark:border-slate-700/80">
                        <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400">
                          {t('নিশ্চিত / ডেলিভার্ড', 'Confirmed / Del.')}
                        </span>
                        <span className="font-black text-slate-900 dark:text-white">
                          {formatPerfNumber(met?.confirmedCount || 0, isBn)} /{' '}
                          <span className="text-[#047857] dark:text-emerald-400">
                            {formatPerfNumber(met?.deliveredCount || 0, isBn)}
                          </span>
                        </span>
                      </div>
                      <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8]/80 dark:border-slate-700/80">
                        <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400">
                          {t('সফলতার হার / বিক্রি', 'Rate / Sales')}
                        </span>
                        <span className="font-black text-[#047857] dark:text-emerald-400">
                          {met && met.successRate !== null
                            ? `${fmtDigits(met.successRate.toFixed(0))}%`
                            : '—'}{' '}
                          · {formatPerfTaka(met?.deliveredRevenue || 0, isBn)}
                        </span>
                      </div>
                    </div>

                    {isSuperAdmin && (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-[11px] font-bold tabular-nums">
                        <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200">
                          <Lock className="w-3 h-3 text-[#0F766E] dark:text-teal-400" />
                          <span>
                            {workSalary?.monthlySalary
                              ? `${t('বেতন:', 'Salary:')} ${formatPerfTaka(workSalary.monthlySalary, isBn)}`
                              : t('বেতন সেট করা হয়নি', 'Salary not set')}
                          </span>
                        </span>
                        {workSalary?.salesToSalaryRatio !== null && workSalary?.salesToSalaryRatio !== undefined && (
                          <span className="text-[#0F766E] dark:text-teal-300 font-black">
                            {t(
                              `${fmtDigits(workSalary.salesToSalaryRatio.toFixed(1))}× বিক্রি`,
                              `${workSalary.salesToSalaryRatio.toFixed(1)}× sales`
                            )}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-between text-xs font-bold text-[#0F766E] dark:text-teal-300 pt-0.5">
                      <span>{t('সম্পূর্ণ প্রোফাইল ও কাজ দেখুন', 'Open full profile')}</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </div>
                  </button>
                );
              })}

              {includeUnattributedInTable && (
                <div className="p-3.5 rounded-2xl bg-[#FFF9EC]/40 dark:bg-slate-800/40 border border-[#EAE0C8] dark:border-slate-700 text-xs space-y-1.5 tabular-nums">
                  <div className="font-bold text-slate-800 dark:text-slate-200">
                    {t('অনির্ধারিত / স্টোরফ্রন্ট অর্ডার', 'Unattributed / Storefront')}
                  </div>
                  <div className="flex flex-wrap gap-3 text-slate-600 dark:text-slate-300">
                    <span>
                      {t('পেন্ডিং:', 'Pending:')} {formatPerfNumber(unattributedSummary.pendingCount, isBn)}
                    </span>
                    <span>
                      {t('ডেলিভার্ড:', 'Delivered:')}{' '}
                      {formatPerfNumber(unattributedSummary.deliveredCount, isBn)}
                    </span>
                    <span className="font-bold text-[#047857] dark:text-emerald-400">
                      {formatPerfTaka(unattributedSummary.deliveredRevenue, isBn)}
                    </span>
                  </div>
                </div>
              )}

              {sortedVisibleTeam.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  {t(
                    'আপনার অনুসন্ধানের সাথে কোনো স্টাফ সদস্য মেলেনি।',
                    'No staff members found matching your search query.'
                  )}
                </div>
              )}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0">
              <table className="w-full text-left text-xs min-w-[960px] border-collapse">
                <thead className="bg-[#FFF9EC] dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold border-y border-[#EAE0C8] dark:border-slate-700 text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3.5">{t('স্টাফ সদস্য', 'Staff Member')}</th>
                    <th className="py-2.5 px-2.5 text-center">{t('অনিশ্চিত / পেন্ডিং', 'Pending')}</th>
                    <th className="py-2.5 px-2.5 text-center">{t('হ্যান্ডল / নিশ্চিত', 'Confirmed')}</th>
                    <th className="py-2.5 px-2.5 text-center">{t('প্রসেসিং', 'Processing')}</th>
                    <th className="py-2.5 px-2.5 text-center">{t('ডেলিভার্ড', 'Delivered')}</th>
                    <th className="py-2.5 px-2.5 text-center">{t('বাতিল', 'Cancelled')}</th>
                    <th className="py-2.5 px-2.5 text-center">{t('ফেরত', 'Returned')}</th>
                    <th className="py-2.5 px-2.5 text-center">
                      <div>{t('সফলতার হার', 'Success Rate')}</div>
                      <div className="text-[9.5px] font-medium text-slate-500 dark:text-slate-400">
                        {t('শুধু কনফার্মড অর্ডারে', 'Confirmed only')}
                      </div>
                    </th>
                    <th className="py-2.5 px-2.5 text-center">
                      <div>{t('ফেরত হার', 'Return Rate')}</div>
                      <div className="text-[9.5px] font-medium text-slate-500 dark:text-slate-400">
                        {t('শুধু কনফার্মড অর্ডারে', 'Confirmed only')}
                      </div>
                    </th>
                    <th className="py-2.5 px-2.5 text-center">{t('অডিট অ্যাকশন', 'Audit Actions')}</th>
                    <th className="py-2.5 px-3.5 text-right">{t('ডেলিভার্ড বিক্রি', 'Delivered Revenue')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800 font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                  {sortedVisibleTeam.map((member) => {
                    const met = analyticsByKey.get(member.key);
                    const summary = monthlySummaryByKey.get(member.key);
                    const isTop = topPerformerKey === member.key;
                    const hasOrderTarget = met?.orderTarget !== null && met?.orderTarget !== undefined;
                    const hasRevTarget = met?.revenueTarget !== null && met?.revenueTarget !== undefined;
                    const workSalary = isSuperAdmin ? summary?.workSalary : null;

                    return (
                      <tr
                        key={member.key}
                        onClick={() => setSelectedStaffKey(member.key)}
                        className="hover:bg-[#FFF9EC]/70 dark:hover:bg-slate-800/50 transition-colors cursor-pointer group"
                      >
                        <td className="py-3 px-3.5">
                          <div className="flex items-start gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-[#0F766E] text-white flex items-center justify-center font-extrabold text-xs shrink-0 mt-0.5">
                              {member.primaryName.charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-extrabold text-slate-900 dark:text-white group-hover:text-[#0F766E] dark:group-hover:text-teal-300 underline-offset-2 group-hover:underline">
                                  {member.displayName}
                                </span>
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#0F766E]/10 dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300 border border-[#0F766E]/20">
                                  {formatRoleLabel(member.role, isBn)}
                                </span>
                                {isTop && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#F2A007]/15 text-[#9A5B00] dark:text-[#F2A007] border border-[#F2A007]/40">
                                    <Award className="w-3 h-3" />
                                    <span>{t('সেরা পারফর্মার', 'Top Performer')}</span>
                                  </span>
                                )}
                                {summary?.monthlyScore !== null && summary?.monthlyScore !== undefined && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700">
                                    {t('স্কোর:', 'Score:')} {fmtDigits(summary.monthlyScore)}
                                  </span>
                                )}
                                {isSuperAdmin &&
                                  workSalary?.salesToSalaryRatio !== null &&
                                  workSalary?.salesToSalaryRatio !== undefined && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-[#047857]/10 text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300 border border-[#047857]/25">
                                      {t(
                                        `বেতনের ${fmtDigits(workSalary.salesToSalaryRatio.toFixed(1))}× বিক্রি`,
                                        `${workSalary.salesToSalaryRatio.toFixed(1)}× salary`
                                      )}
                                    </span>
                                  )}
                                {met?.isInactive7d && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                                    {t('নিষ্ক্রিয়', 'Inactive')}
                                  </span>
                                )}
                                {met && met.workload.over24hCount > 0 && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-rose-50 text-[#BE123C] dark:bg-rose-950/70 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                                    {t(
                                      `২৪ঘণ্টা+ পেন্ডিং: ${fmtDigits(met.workload.over24hCount)}`,
                                      `24h+ pending: ${met.workload.over24hCount}`
                                    )}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                {member.email || '—'}
                              </div>

                              {(hasOrderTarget || hasRevTarget) && met && (
                                <div className="pt-1 space-y-1 max-w-xs">
                                  {hasOrderTarget && met.orderTarget && (
                                    <div className="space-y-0.5">
                                      <div className="flex items-center justify-between text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                        <span>
                                          {t('হয়েছে', 'Done')} {formatPerfNumber(met.confirmedCount, isBn)} /{' '}
                                          {t('টার্গেট', 'Target')} {formatPerfNumber(met.orderTarget, isBn)}
                                        </span>
                                        <span className="text-[#0F766E] dark:text-teal-400">
                                          {fmtDigits(Math.min(100, met.orderTargetProgressPct || 0).toFixed(0))}%
                                        </span>
                                      </div>
                                      <div className="w-full h-1.5 rounded-full bg-[#EAE0C8] dark:bg-slate-700 overflow-hidden">
                                        <div
                                          className="h-full rounded-full bg-[#0F766E]"
                                          style={{
                                            width: `${Math.min(100, Math.max(0, met.orderTargetProgressPct || 0))}%`,
                                          }}
                                        />
                                      </div>
                                    </div>
                                  )}
                                  {hasRevTarget && met.revenueTarget && (
                                    <div className="space-y-0.5">
                                      <div className="flex items-center justify-between text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                        <span>
                                          {t('হয়েছে', 'Done')} {formatPerfTaka(met.deliveredRevenue, isBn)} /{' '}
                                          {t('টার্গেট', 'Target')} {formatPerfTaka(met.revenueTarget, isBn)}
                                        </span>
                                        <span className="text-[#047857] dark:text-emerald-400">
                                          {fmtDigits(Math.min(100, met.revenueTargetProgressPct || 0).toFixed(0))}%
                                        </span>
                                      </div>
                                      <div className="w-full h-1.5 rounded-full bg-[#EAE0C8] dark:bg-slate-700 overflow-hidden">
                                        <div
                                          className="h-full rounded-full bg-[#047857]"
                                          style={{
                                            width: `${Math.min(100, Math.max(0, met.revenueTargetProgressPct || 0))}%`,
                                          }}
                                        />
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-2.5 text-center font-semibold text-slate-600 dark:text-slate-300">
                          {formatPerfNumber(met?.pendingAssignedCount || 0, isBn)}
                        </td>

                        <td className="py-3 px-2.5 text-center">
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span className="font-extrabold text-slate-900 dark:text-white">
                              {formatPerfNumber(met?.confirmedCount || 0, isBn)}
                            </span>
                            {renderDeltaBadge(met?.confirmedDeltaPct ?? null)}
                          </div>
                        </td>

                        <td
                          className={`py-3 px-2.5 text-center font-bold ${
                            (met?.processingCount || 0) > 0
                              ? 'text-[#0F766E] dark:text-teal-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {formatPerfNumber(met?.processingCount || 0, isBn)}
                        </td>

                        <td className="py-3 px-2.5 text-center">
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span
                              className={`font-bold ${
                                (met?.deliveredCount || 0) > 0
                                  ? 'text-[#047857] dark:text-emerald-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {formatPerfNumber(met?.deliveredCount || 0, isBn)}
                            </span>
                            {renderDeltaBadge(met?.deliveredDeltaPct ?? null)}
                          </div>
                        </td>

                        <td
                          className={`py-3 px-2.5 text-center font-bold ${
                            (met?.cancelledCount || 0) > 0
                              ? 'text-[#BE123C] dark:text-rose-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {formatPerfNumber(met?.cancelledCount || 0, isBn)}
                        </td>

                        <td
                          className={`py-3 px-2.5 text-center font-bold ${
                            (met?.returnedCount || 0) > 0
                              ? 'text-[#B45309] dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {formatPerfNumber(met?.returnedCount || 0, isBn)}
                        </td>

                        <td className="py-3 px-2.5 text-center">
                          {!met || met.successRate === null ? (
                            <span className="font-semibold text-slate-400 dark:text-slate-500">—</span>
                          ) : (
                            <div className="inline-flex flex-col items-center gap-0.5">
                              <span
                                className={`font-extrabold ${
                                  met.successRate > 0
                                    ? 'text-[#047857] dark:text-emerald-400'
                                    : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {fmtDigits(met.successRate.toFixed(1))}%
                              </span>
                              {renderDeltaBadge(met.successRateDeltaPts, 'pt')}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-2.5 text-center">
                          {!met || met.returnRate === null ? (
                            <span className="font-semibold text-slate-400 dark:text-slate-500">—</span>
                          ) : (
                            <span
                              className={`font-extrabold ${
                                met.returnRate > 0
                                  ? 'text-[#B45309] dark:text-amber-400'
                                  : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {fmtDigits(met.returnRate.toFixed(1))}%
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-2.5 text-center font-bold text-[#0F766E] dark:text-teal-400">
                          {formatPerfNumber(met?.auditActionsCount || 0, isBn)}
                        </td>

                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex flex-col items-end gap-0.5">
                            <span
                              className={`font-black ${
                                (met?.deliveredRevenue || 0) > 0
                                  ? 'text-[#047857] dark:text-emerald-400'
                                  : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {formatPerfTaka(met?.deliveredRevenue || 0, isBn)}
                            </span>
                            {renderDeltaBadge(met?.revenueDeltaPct ?? null)}
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {includeUnattributedInTable && (() => {
                    const uSucc =
                      unattributedSummary.confirmedCount > 0
                        ? (unattributedSummary.deliveredCount / unattributedSummary.confirmedCount) * 100
                        : null;
                    const uRet =
                      unattributedSummary.confirmedCount > 0
                        ? (unattributedSummary.returnedCount / unattributedSummary.confirmedCount) * 100
                        : null;
                    return (
                    <tr className="bg-[#FFF9EC]/40 dark:bg-slate-800/30 text-slate-600 dark:text-slate-300">
                      <td className="py-2.5 px-3.5">
                        <div className="font-bold text-slate-700 dark:text-slate-200">
                          {t('অনির্ধারিত / স্টোরফ্রন্ট অর্ডার', 'Unattributed / Storefront')}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-center font-extrabold text-[#B45309] dark:text-amber-400">
                        {formatPerfNumber(unattributedSummary.pendingCount, isBn)}
                      </td>
                      <td className="py-2.5 px-2.5 text-center font-bold">
                        {formatPerfNumber(unattributedSummary.confirmedCount, isBn)}
                      </td>
                      <td className="py-2.5 px-2.5 text-center">
                        {formatPerfNumber(unattributedSummary.processingCount, isBn)}
                      </td>
                      <td className="py-2.5 px-2.5 text-center">
                        {formatPerfNumber(unattributedSummary.deliveredCount, isBn)}
                      </td>
                      <td className="py-2.5 px-2.5 text-center">
                        {formatPerfNumber(unattributedSummary.cancelledCount, isBn)}
                      </td>
                      <td className="py-2.5 px-2.5 text-center">
                        {formatPerfNumber(unattributedSummary.returnedCount, isBn)}
                      </td>
                      <td className="py-2.5 px-2.5 text-center font-bold">
                        {uSucc === null ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          `${fmtDigits(uSucc.toFixed(1))}%`
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-center font-bold">
                        {uRet === null ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span className={uRet > 0 ? 'text-[#B45309] dark:text-amber-400' : ''}>
                            {fmtDigits(uRet.toFixed(1))}%
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-center text-slate-400">—</td>
                      <td
                        className={`py-2.5 px-3.5 text-right whitespace-nowrap font-bold ${
                          unattributedSummary.deliveredRevenue > 0
                            ? 'text-[#047857] dark:text-emerald-400'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {formatPerfTaka(unattributedSummary.deliveredRevenue, isBn)}
                      </td>
                    </tr>
                    );
                  })()}

                  {sortedVisibleTeam.length === 0 && (
                    <tr>
                      <td colSpan={11} className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        {t(
                          'আপনার অনুসন্ধানের সাথে কোনো স্টাফ সদস্য মেলেনি।',
                          'No staff members found matching your search query.'
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>

                {sortedVisibleTeam.length > 0 && (
                  <tfoot className="bg-[#FFF9EC] dark:bg-slate-800/90 border-t-2 border-[#EAE0C8] dark:border-slate-700 font-black text-slate-900 dark:text-white tabular-nums">
                    <tr>
                      <td className="py-3 px-3.5">
                        {t(`মোট টিম (${activePeriodLabel})`, `Team Total (${activePeriodLabel})`)}
                      </td>
                      <td className="py-3 px-2.5 text-center">
                        {formatPerfNumber(teamTotals.pending, isBn)}
                      </td>
                      <td className="py-3 px-2.5 text-center">
                        {formatPerfNumber(teamTotals.confirmed, isBn)}
                      </td>
                      <td className="py-3 px-2.5 text-center">
                        {formatPerfNumber(teamTotals.processing, isBn)}
                      </td>
                      <td className="py-3 px-2.5 text-center">
                        {formatPerfNumber(teamTotals.delivered, isBn)}
                      </td>
                      <td className="py-3 px-2.5 text-center">
                        {formatPerfNumber(teamTotals.cancelled, isBn)}
                      </td>
                      <td className="py-3 px-2.5 text-center">
                        {formatPerfNumber(teamTotals.returned, isBn)}
                      </td>
                      <td className="py-3 px-2.5 text-center">
                        {teamTotals.successRate === null ? (
                          <span className="text-slate-400 dark:text-slate-500 font-semibold">—</span>
                        ) : (
                          <span
                            className={
                              teamTotals.successRate > 0
                                ? 'text-[#047857] dark:text-emerald-400'
                                : 'text-slate-600 dark:text-slate-400'
                            }
                          >
                            {fmtDigits(teamTotals.successRate.toFixed(1))}%
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-2.5 text-center">
                        {teamTotals.returnRate === null ? (
                          <span className="text-slate-400 dark:text-slate-500 font-semibold">—</span>
                        ) : (
                          <span
                            className={
                              teamTotals.returnRate > 0
                                ? 'text-[#B45309] dark:text-amber-400'
                                : 'text-slate-600 dark:text-slate-400'
                            }
                          >
                            {fmtDigits(teamTotals.returnRate.toFixed(1))}%
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-2.5 text-center text-[#0F766E] dark:text-teal-400">
                        {formatPerfNumber(teamTotals.auditActions, isBn)}
                      </td>
                      <td
                        className={`py-3 px-3.5 text-right whitespace-nowrap ${
                          teamTotals.revenue > 0
                            ? 'text-[#047857] dark:text-emerald-400'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {formatPerfTaka(teamTotals.revenue, isBn)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* Visual Performance Charts (Outcome Donut + Confirmed Orders Per Day) */}
          {visibleTeam.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
              <PerfOrderOutcomesDonut
                title={t('টিম অর্ডার ফলাফল বিভাজন', 'Team Order Outcomes Distribution')}
                centerLabel={t('নিশ্চিত অর্ডার', 'Confirmed Orders')}
                slices={c2Slices}
                totalConfirmed={c2TotalConfirmed}
                isBn={isBn}
                zeroStateNote={zeroOrdersNote}
              />

              <PerfOrdersPerDayChart
                title={t('দৈনিক নিশ্চিত অর্ডার', 'Confirmed Orders Per Day')}
                data={c3DailyData}
                isBn={isBn}
                zeroStateNote={t(
                  'এই সময়কালে কোনো নিশ্চিত অর্ডার নেই।',
                  'No confirmed orders handled in this period.'
                )}
              />
            </div>
          )}

          {/* Staff Activity & Audit Detail Cards */}
          <div
            className={`grid gap-5 min-w-0 ${
              sortedVisibleTeam.length === 1 ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-2'
            }`}
          >
            {sortedVisibleTeam.map((member) => {
              const met = analyticsByKey.get(member.key);
              const memberLogs = met?.logs || [];
              const groupedLogs = groupConsecutiveLogs(memberLogs);
              const visibleLimit = visibleLogsByMember[member.key] ?? 10;

              const shownGroups: GroupedActivityItem[] = [];
              let shownRawCount = 0;
              for (const grp of groupedLogs) {
                if (shownRawCount >= visibleLimit && shownGroups.length > 0) break;
                shownGroups.push(grp);
                shownRawCount += grp.entries.length;
              }
              const hasMore = shownRawCount < memberLogs.length;

              return (
                <div
                  key={member.key}
                  className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between gap-4 min-w-0"
                >
                  {/* Card Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-[#EAE0C8]/80 dark:border-slate-800 min-w-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white font-black flex items-center justify-center text-sm shrink-0">
                        {member.primaryName.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedStaffKey(member.key)}
                            className="font-extrabold text-slate-900 dark:text-white hover:text-[#0F766E] dark:hover:text-teal-300 text-sm sm:text-base break-words text-left cursor-pointer"
                          >
                            {member.displayName}
                          </button>
                          {member.isRemoved && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-50 dark:bg-rose-950/60 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                              {t('অপসারিত', 'Removed')}
                            </span>
                          )}
                          {met?.isInactive7d && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                              {t('নিষ্ক্রিয়', 'Inactive')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 break-all">
                          {member.email || '—'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedStaffKey(member.key)}
                      className="px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold hover:bg-[#0D665F] transition-colors min-h-[44px] shrink-0 cursor-pointer"
                    >
                      {t('প্রোফাইল দেখুন', 'View Profile')}
                    </button>
                  </div>

                  {/* Activity Trail */}
                  <div className="space-y-2.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 font-extrabold text-slate-800 dark:text-slate-200">
                        <Activity className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
                        <span>{t('অ্যাক্টিভিটি লগ', 'Activity Log')}</span>
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                        {memberLogs.length > 0
                          ? t(
                              `${formatPerfNumber(memberLogs.length, true)}টির মধ্যে ${formatPerfNumber(
                                shownRawCount,
                                true
                              )}টি দেখানো হচ্ছে`,
                              `Showing ${formatPerfNumber(shownRawCount, false)} of ${formatPerfNumber(
                                memberLogs.length,
                                false
                              )}`
                            )
                          : t('০টি অ্যাক্টিভিটি', '0 activities')}
                      </span>
                    </div>

                    {shownGroups.length > 0 ? (
                      <div className="space-y-2 min-w-0">
                        {shownGroups.map((group) => {
                          const isMulti = group.entries.length > 1;
                          const groupStateKey = `${member.key}::${group.id}`;
                          const isExpanded = Boolean(expandedGroups[groupStateKey]);
                          const firstEntry = group.entries[0];
                          const firstDetail = extractActivitySpecificDetail(firstEntry, isBn);
                          const translatedAction = translateAuditAction(group.action, isBn);

                          return (
                            <div
                              key={groupStateKey}
                              className="p-3 rounded-xl bg-[#FFF9EC]/65 dark:bg-slate-800/70 border border-[#EAE0C8]/80 dark:border-slate-700/70 space-y-1.5 min-w-0"
                            >
                              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-1.5 min-w-0">
                                <div className="flex items-start gap-2 min-w-0">
                                  <span className="w-2 h-2 rounded-full bg-[#0F766E] mt-1.5 shrink-0" />
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                      {isMulti && (
                                        <span className="px-1.5 py-0.5 rounded bg-[#0F766E] text-white text-[10px] font-extrabold tabular-nums">
                                          {formatPerfNumber(group.entries.length, isBn)}×
                                        </span>
                                      )}
                                      <span className="font-bold text-slate-900 dark:text-white break-words">
                                        {translatedAction}
                                      </span>
                                      {group.module && (
                                        <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                          · {group.module}
                                        </span>
                                      )}
                                    </div>

                                    {(!isMulti || !isExpanded) && firstDetail && (
                                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words whitespace-normal">
                                        {firstDetail}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0 pl-4 sm:pl-2">
                                  {formatDateTimeFull(group.latestTimestamp, isBn)}
                                </span>
                              </div>

                              {isMulti && (
                                <div className="pl-4 pt-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedGroups((prev) => ({
                                        ...prev,
                                        [groupStateKey]: !prev[groupStateKey],
                                      }))
                                    }
                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                                  >
                                    {isExpanded ? (
                                      <>
                                        <ChevronUp className="w-3.5 h-3.5" />
                                        <span>{t('বিস্তারিত লুকান', 'Hide entries')}</span>
                                      </>
                                    ) : (
                                      <>
                                        <ChevronDown className="w-3.5 h-3.5" />
                                        <span>
                                          {t(
                                            `সব ${formatPerfNumber(group.entries.length, true)}টি এন্ট্রি দেখুন`,
                                            `Show all ${group.entries.length} entries`
                                          )}
                                        </span>
                                      </>
                                    )}
                                  </button>

                                  {isExpanded && (
                                    <div className="mt-2 space-y-1.5 border-l-2 border-[#EAE0C8] dark:border-slate-700 pl-3">
                                      {group.entries.map((entry, idx) => {
                                        const entryDetail = extractActivitySpecificDetail(entry, isBn);
                                        return (
                                          <div
                                            key={entry.id || `${groupStateKey}-${idx}`}
                                            className="flex flex-col sm:flex-row sm:items-start justify-between gap-1 text-[11px] py-1"
                                          >
                                            <span className="text-slate-700 dark:text-slate-200 break-words whitespace-normal leading-relaxed">
                                              {entryDetail || translateAuditAction(entry.action, isBn)}
                                            </span>
                                            <span className="text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                                              {formatDateTimeFull(entry.timestamp, isBn)}
                                            </span>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}

                        {(hasMore || visibleLimit > 10) && (
                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            {hasMore && (
                              <button
                                type="button"
                                onClick={() =>
                                  setVisibleLogsByMember((prev) => ({
                                    ...prev,
                                    [member.key]: (prev[member.key] ?? 10) + 15,
                                  }))
                                }
                                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-300 border border-[#EAE0C8] dark:border-slate-700 hover:bg-[#0F766E] hover:text-white transition-colors min-h-[40px] cursor-pointer"
                              >
                                {t(
                                  `আরও দেখুন (${formatPerfNumber(memberLogs.length - shownRawCount, true)}টি বাকি)`,
                                  `Show more (${memberLogs.length - shownRawCount} remaining)`
                                )}
                              </button>
                            )}
                            {visibleLimit > 10 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setVisibleLogsByMember((prev) => ({
                                    ...prev,
                                    [member.key]: 10,
                                  }))
                                }
                                className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                              >
                                {t('কম দেখুন', 'Show less')}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400 py-4 px-3 text-center bg-[#FFF9EC]/60 dark:bg-slate-800/50 rounded-xl border border-dashed border-[#EAE0C8] dark:border-slate-700">
                        {t(
                          `${member.primaryName}-এর জন্য এই সময়কালে কোনো অ্যাক্টিভিটি লগ রেকর্ড হয়নি।`,
                          `No activity logs recorded in this period for ${member.primaryName}.`
                        )}
                      </p>
                    )}
                  </div>

                  {/* Card Footer */}
                  <div className="pt-3 border-t border-[#EAE0C8]/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            member.isRemoved
                              ? 'bg-[#BE123C]'
                              : member.isActive
                              ? 'bg-[#0F766E]'
                              : 'bg-[#B45309]'
                          }`}
                        />
                        <span>
                          {member.isRemoved
                            ? t('অপসারিত', 'Removed')
                            : member.isActive
                            ? t('সক্রিয়', 'Active')
                            : t('স্থগিত', 'Suspended')}
                        </span>
                      </span>

                      <span className="tabular-nums">
                        {t(
                          `শেষ অ্যাক্টিভ: ${formatDateOnly(met?.lastActiveMs ?? member.lastLoginTs, true)}`,
                          `Last active: ${formatDateOnly(met?.lastActiveMs ?? member.lastLoginTs, false)}`
                        )}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={handleNavigateToLogs}
                      className="inline-flex items-center gap-1 font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      <span>{t('সব অ্যাক্টিভিটি দেখুন', 'View all activity')}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Mobile Sticky Bottom Navigation Bar (360px friendly) */}
      <div className="fixed bottom-0 inset-x-0 z-30 md:hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-t border-[#EAE0C8] dark:border-slate-800 px-3 py-2 flex items-center gap-1.5 shadow-lg print:hidden">
        <button
          type="button"
          onClick={() => setMainViewTab('ledger')}
          className={`flex-1 min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            mainViewTab === 'ledger'
              ? 'bg-[#0F766E] text-white'
              : 'bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700'
          }`}
        >
          {t('লেজার', 'Ledger')}
        </button>
        <button
          type="button"
          onClick={() => setMainViewTab('attendance')}
          className={`flex-1 min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            mainViewTab === 'attendance'
              ? 'bg-[#0F766E] text-white'
              : 'bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700'
          }`}
        >
          {t('হাজিরা', 'Attendance')}
        </button>
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => setMainViewTab('salary')}
            className={`flex-1 inline-flex items-center justify-center gap-1 min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              mainViewTab === 'salary'
                ? 'bg-[#0F766E] text-white'
                : 'bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>{t('বেতন শিট', 'Salary')}</span>
          </button>
        )}
      </div>

      {/* Two-Staff Side-by-Side Compare Modal */}
      {isCompareModalOpen && (
        <StaffCompareModal
          team={visibleTeam}
          analyticsByKey={analyticsByKey}
          periodLabel={activePeriodLabel}
          isBn={isBn}
          onClose={() => setIsCompareModalOpen(false)}
        />
      )}

      {/* Super Admin Settings Modal */}
      {isSettingsModalOpen && isSuperAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EAE0C8] dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Settings className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                  {t('হাজিরা, স্কোর ও অ্যালার্ট সেটিংস', 'Attendance, Score & Alert Settings')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                aria-label={t('বন্ধ করুন', 'Close')}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Section 1: Attendance & Work Start Time */}
            <div className="p-3.5 rounded-xl bg-[#FFF9EC]/70 dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 space-y-3">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                {t('হাজিরা ও অফিস সময়', 'Attendance & Office Hours')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('সাপ্তাহিক ছুটির দিন', 'Weekly Off Day')}
                  </label>
                  <select
                    value={draftWeeklyOffDay}
                    onChange={(e) => setDraftWeeklyOffDay(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 min-h-[44px]"
                  >
                    {WEEKDAY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {isBn ? opt.bn : opt.en}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('কাজ শুরুর সময়', 'Work Start Time')}
                  </label>
                  <input
                    type="time"
                    value={draftWorkStartTime}
                    onChange={(e) => setDraftWorkStartTime(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('অনুপস্থিত কাট-অফ সময়', 'Absent Cut-Off Time')}
                  </label>
                  <input
                    type="time"
                    value={draftAbsentCutoffTime}
                    onChange={(e) => setDraftAbsentCutoffTime(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 min-h-[44px]"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Monthly Score Weights */}
            <div className="p-3.5 rounded-xl bg-[#FFF9EC]/70 dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 space-y-3">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                {t('মাসিক পারফরম্যান্স স্কোর (০–১০০) ওজন', 'Monthly Score (0–100) Weights')}
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('ডেলিভারি হার (%)', 'Delivery Rate (%)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={draftWeightDelivery}
                    onChange={(e) => setDraftWeightDelivery(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('হাজিরা হার (%)', 'Attendance Rate (%)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={draftWeightAttendance}
                    onChange={(e) => setDraftWeightAttendance(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('টার্গেট পূরণ (%)', 'Target Progress (%)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={draftWeightTarget}
                    onChange={(e) => setDraftWeightTarget(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white min-h-[44px]"
                  />
                </div>
              </div>
            </div>

            {/* Section 3: Owner Alerts */}
            <div className="p-3.5 rounded-xl bg-[#FFF9EC]/70 dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white">
                <Bell className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                <span>{t('মালিক অ্যালার্ট', 'Owner Alerts')}</span>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <label className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftPendingAlertOn}
                      onChange={(e) => setDraftPendingAlertOn(e.target.checked)}
                      className="w-4 h-4 accent-[#0F766E] rounded"
                    />
                    <span>
                      {t('হাতে আটকে থাকা অর্ডার সীমা অতিক্রম করলে', 'When in-hand pending orders exceed')}
                    </span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={draftPendingThreshold}
                    onChange={(e) => setDraftPendingThreshold(e.target.value)}
                    className="w-20 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-center text-slate-900 dark:text-white min-h-[40px]"
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <label className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftSuccessDropAlertOn}
                      onChange={(e) => setDraftSuccessDropAlertOn(e.target.checked)}
                      className="w-4 h-4 accent-[#0F766E] rounded"
                    />
                    <span>
                      {t('সফলতার হার আগের সময়ের চেয়ে কমলে (%)', 'When success rate drops by (%)')}
                    </span>
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={100}
                    value={draftSuccessDropPct}
                    onChange={(e) => setDraftSuccessDropPct(e.target.value)}
                    className="w-20 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-center text-slate-900 dark:text-white min-h-[40px]"
                  />
                </div>

                <label className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={draftAbsentAlertOn}
                    onChange={(e) => setDraftAbsentAlertOn(e.target.checked)}
                    className="w-4 h-4 accent-[#0F766E] rounded"
                  />
                  <span>
                    {t(
                      'কাজের দিনে কাট-অফ সময়ের মধ্যে হাজিরা না দিলে',
                      'When absent past cut-off time on a working day'
                    )}
                  </span>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 min-h-[44px] cursor-pointer"
              >
                {t('বাতিল', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={savingSettings}
                onClick={handleSaveSettingsModal}
                className="px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold hover:bg-[#0D665F] disabled:opacity-50 min-h-[44px] cursor-pointer"
              >
                {savingSettings ? t('সংরক্ষণ হচ্ছে...', 'Saving...') : t('সংরক্ষণ করুন', 'Save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
