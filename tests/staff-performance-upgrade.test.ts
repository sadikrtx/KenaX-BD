import assert from 'node:assert/strict';
import {
  aggregatePerfStaffMembers,
  attributeOrderToStaffMember,
  buildEarliestActivityByDateForMember,
  computeBonusAndSalarySummary,
  computeFullTeamPerformanceAnalytics,
  computeMonthlyAttendanceForMember,
  computeMonthlyPerformanceScore,
  computeOrderLinkedCustomerRating,
  computePeriodBounds,
  evaluateStaffInactive7Days,
  resolveDayAttendanceForMember,
  toDhakaDateKey,
} from '../src/utils/staffPerformanceAnalytics';
import {
  ActivityLog,
  Order,
  Review,
  StaffAttendanceRecord,
  StaffLeaveRequest,
  StaffPerformanceMemberConfig,
  StaffPerformanceSettings,
  StaffUser,
} from '../src/types';
import { DEFAULT_STAFF_PERFORMANCE_SETTINGS } from '../src/lib/firebase';

console.log('Running Staff Performance Upgrade (§1–§9) Verification Suite...');

const staffA: StaffUser = {
  id: 'staff-a',
  name: 'রাফি আহমেদ',
  email: 'rafi@kenax.com',
  role: 'moderator',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  ownerNote: 'সকাল শিফটে খুব ভালো কাজ করে',
};

const staffB: StaffUser = {
  id: 'staff-b',
  name: 'তানভীর হাসান',
  email: 'tanvir@kenax.com',
  role: 'manager',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const team = aggregatePerfStaffMembers([staffA, staffB]);
assert.equal(team.length, 2, 'Team should have 2 aggregated members');
assert.equal(team[0].ownerNote, 'সকাল শিফটে খুব ভালো কাজ করে', 'Single-source ownerNote preserved');

// 1. Attribution Rule Test:
// - Confirmed order counts for the staff who CONFIRMED it
// - Manually created order counts for its creator
// - Unconfirmed storefront order stays unattributed
const nowMs = Date.now();
const order1ConfirmedByRafi: Order = {
  id: 'KB-1001',
  customerId: 'c1',
  customerName: 'Customer 1',
  customerEmail: 'c1@test.com',
  customerMobile: '01711111111',
  deliveryName: 'Customer 1',
  deliveryMobile: '01711111111',
  division: 'Dhaka',
  district: 'Dhaka',
  upazila: 'Savar',
  area: 'Savar',
  fullAddress: 'Savar, Dhaka',
  items: [],
  subtotal: 1200,
  deliveryCharge: 60,
  discount: 0,
  totalAmount: 1260,
  paymentMethod: 'Cash on Delivery',
  paymentStatus: 'Paid',
  orderStatus: 'Delivered',
  confirmedByStaffId: 'staff-a',
  confirmedByStaffName: 'রাফি আহমেদ',
  createdAt: new Date(nowMs - 4 * 3600 * 1000).toISOString(),
  confirmedAt: new Date(nowMs - 3.5 * 3600 * 1000).toISOString(),
  shippedAt: new Date(nowMs - 2 * 3600 * 1000).toISOString(),
  deliveredAt: new Date(nowMs - 1 * 3600 * 1000).toISOString(),
  updatedAt: new Date(nowMs - 1 * 3600 * 1000).toISOString(),
  timeline: [
    {
      status: 'Pending',
      timestamp: new Date(nowMs - 4 * 3600 * 1000).toISOString(),
      note: 'Order placed',
      updatedBy: 'Customer',
    },
    {
      status: 'Confirmed',
      timestamp: new Date(nowMs - 3.5 * 3600 * 1000).toISOString(),
      note: 'Called customer and confirmed',
      updatedBy: 'রাফি আহমেদ',
      staffId: 'staff-a',
      eventType: 'call_log',
    },
    {
      status: 'Shipped',
      timestamp: new Date(nowMs - 2 * 3600 * 1000).toISOString(),
      note: 'Handed to courier',
      updatedBy: 'রাফি আহমেদ',
      staffId: 'staff-a',
    },
    {
      status: 'Delivered',
      timestamp: new Date(nowMs - 1 * 3600 * 1000).toISOString(),
      note: 'Delivered',
      updatedBy: 'রাফি আহমেদ',
      staffId: 'staff-a',
    },
  ],
};

const order2ManualByTanvir: Order = {
  ...order1ConfirmedByRafi,
  id: 'KB-1002',
  totalAmount: 2500,
  orderStatus: 'Processing',
  confirmedByStaffId: undefined,
  confirmedByStaffName: undefined,
  createdByStaffId: 'staff-b',
  createdByStaffName: 'তানভীর হাসান',
  orderSource: 'manual',
  createdAt: new Date(nowMs - 30 * 3600 * 1000).toISOString(), // 30h ago -> triggers 24h+ overdue!
  confirmedAt: new Date(nowMs - 30 * 3600 * 1000).toISOString(),
  shippedAt: undefined,
  deliveredAt: undefined,
  timeline: [],
};

const order3UnconfirmedStorefront: Order = {
  ...order1ConfirmedByRafi,
  id: 'KB-1003',
  orderStatus: 'Pending',
  confirmedByStaffId: undefined,
  confirmedByStaffName: undefined,
  createdByStaffId: undefined,
  createdByStaffName: undefined,
  timeline: [],
};

const attr1 = attributeOrderToStaffMember(order1ConfirmedByRafi, team);
assert.equal(attr1?.primaryName, 'রাফি আহমেদ', 'Order 1 must attribute to Rafi (confirmer)');

const attr2 = attributeOrderToStaffMember(order2ManualByTanvir, team);
assert.equal(attr2?.primaryName, 'তানভীর হাসান', 'Order 2 must attribute to Tanvir (manual creator)');

const attr3 = attributeOrderToStaffMember(order3UnconfirmedStorefront, team);
assert.equal(attr3, null, 'Unconfirmed storefront order must remain unattributed');

// 2. Customer Ratings from ORDER-LINKED Reviews ONLY (§7.3)
const reviews: Review[] = [
  {
    id: 'rev-1',
    productId: 'p1',
    orderId: 'KB-1001',
    customerName: 'Customer 1',
    rating: 5,
    comment: 'দারুণ সার্ভিস',
    createdAt: new Date().toISOString(),
    status: 'approved',
  },
  {
    id: 'rev-2-admin',
    productId: 'p1',
    orderId: 'KB-1001',
    customerName: 'Admin Fake',
    rating: 1,
    comment: 'Admin added review',
    createdAt: new Date().toISOString(),
    status: 'approved',
    isAdminAdded: true,
  },
  {
    id: 'rev-3-unlinked',
    productId: 'p1',
    customerName: 'Unlinked',
    rating: 2,
    comment: 'No orderId',
    createdAt: new Date().toISOString(),
    status: 'approved',
  },
];

const rafiRatings = computeOrderLinkedCustomerRating([order1ConfirmedByRafi], reviews);
assert.equal(rafiRatings.linkedReviewCount, 1, 'Only real order-linked review should count');
assert.equal(rafiRatings.averageRating, 5, 'Average rating should be 5.0');

// 3. Commission / Bonus & Private Base Salary Summary (§7.4 & §8.4)
const bonusNoSalary = computeBonusAndSalarySummary({
  deliveredCount: 10,
  deliveredRevenue: 20000,
  config: {
    id: 'rafi',
    staffKey: 'rafi@kenax.com',
    staffId: 'staff-a',
    email: 'rafi@kenax.com',
    bonusType: 'per_delivered_order',
    bonusValue: 25,
    monthlyBaseSalary: null, // Unset!
    updatedAt: new Date().toISOString(),
  },
});
assert.equal(bonusNoSalary.earnedBonusTaka, 250, '10 delivered * ৳25 = ৳250');
assert.equal(bonusNoSalary.hasBaseSalary, false, 'Unset base salary must have hasBaseSalary=false');
assert.equal(bonusNoSalary.monthlyBaseSalary, null, 'Unset base salary must be null');
assert.equal(bonusNoSalary.totalPayableTaka, 250, 'Total payable without base salary equals bonus');

const bonusWithSalary = computeBonusAndSalarySummary({
  deliveredCount: 10,
  deliveredRevenue: 20000,
  config: {
    id: 'rafi',
    staffKey: 'rafi@kenax.com',
    staffId: 'staff-a',
    email: 'rafi@kenax.com',
    bonusType: 'revenue_percent',
    bonusValue: 2,
    monthlyBaseSalary: 15000,
    updatedAt: new Date().toISOString(),
  },
});
assert.equal(bonusWithSalary.earnedBonusTaka, 400, '2% of 20000 = ৳400');
assert.equal(bonusWithSalary.hasBaseSalary, true, 'Base salary set -> hasBaseSalary=true');
assert.equal(bonusWithSalary.totalPayableTaka, 15400, '15000 + 400 = 15400');

// 4. Attendance Resolution Precedence (§8.1): Owner Override > Approved Leave > Self Check-In > Auto Login
const todayKey = toDhakaDateKey(nowMs);
const rafiMember = team.find((m) => m.email === 'rafi@kenax.com')!;
const settings: StaffPerformanceSettings = {
  ...DEFAULT_STAFF_PERFORMANCE_SETTINGS,
  workStartTime: '10:00',
};

const earliestMap = new Map<string, number>([[todayKey, nowMs]]);
const attMap = new Map<string, StaffAttendanceRecord>();

// Auto login when no explicit record exists
const autoResolved = resolveDayAttendanceForMember({
  member: rafiMember,
  dateKey: todayKey,
  todayKey,
  settings,
  attendanceByKeyAndDate: attMap,
  approvedLeaves: [],
  earliestActivityMsByDate: earliestMap,
});
assert.equal(autoResolved.status, 'present', 'Auto login marks day present');
assert.equal(autoResolved.source, 'auto_login', 'Source should be auto_login');

// Owner override wins over everything
attMap.set(`${rafiMember.key.toLowerCase()}__${todayKey}`, {
  id: `${rafiMember.safeDocId}__${todayKey}`,
  staffKey: rafiMember.key.toLowerCase(),
  staffId: rafiMember.primaryStaffId,
  staffEmail: rafiMember.email,
  staffName: rafiMember.primaryName,
  dateKey: todayKey,
  status: 'half_day',
  source: 'owner_override',
  isLate: true,
  updatedAt: new Date().toISOString(),
});
const overrideResolved = resolveDayAttendanceForMember({
  member: rafiMember,
  dateKey: todayKey,
  todayKey,
  settings,
  attendanceByKeyAndDate: attMap,
  approvedLeaves: [],
  earliestActivityMsByDate: earliestMap,
});
assert.equal(overrideResolved.status, 'half_day', 'Owner override must win over auto_login');
assert.equal(overrideResolved.source, 'owner_override', 'Source must be owner_override');
assert.equal(overrideResolved.isLate, true, 'Late flag preserved');

// 5. Monthly Performance Score (0–100) with Transparent Breakdown (§9.5)
const scoreBreakdown = computeMonthlyPerformanceScore({
  deliveryRatePct: 80,
  attendanceRatePct: 90,
  orderTargetProgressPct: 100,
  revenueTargetProgressPct: null,
  weights: {
    deliveryRate: 40,
    attendanceRate: 30,
    targetProgress: 30,
  },
});
// 80*0.4 (32) + 90*0.3 (27) + 100*0.3 (30) = 89
assert.equal(scoreBreakdown.totalScore, 89, 'Weighted score should be 89 / 100');
assert.equal(scoreBreakdown.deliveryPoints, 32, 'Delivery points = 32');
assert.equal(scoreBreakdown.attendancePoints, 27, 'Attendance points = 27');
assert.equal(scoreBreakdown.targetPoints, 30, 'Target points = 30');

// 6. Full Team Analytics Engine (Speed, 24h+ Overdue Workload, Unattributed Summary)
const periodBounds = computePeriodBounds('all', todayKey, todayKey, nowMs);
const fullResult = computeFullTeamPerformanceAnalytics({
  staffList: [staffA, staffB],
  orders: [order1ConfirmedByRafi, order2ManualByTanvir, order3UnconfirmedStorefront],
  reviews,
  activityLogs: [] as ActivityLog[],
  periodBounds,
  settings,
  profileConfigsByKey: new Map<string, StaffPerformanceMemberConfig>(),
  attendanceRecords: [],
  leaveRequests: [] as StaffLeaveRequest[],
  nowMs,
});

const rafiAn = fullResult.analyticsByKey.get('rafi@kenax.com')!;
const tanvirAn = fullResult.analyticsByKey.get('tanvir@kenax.com')!;

assert.equal(rafiAn.confirmedCount, 1, 'Rafi handled 1 confirmed order');
assert.equal(rafiAn.deliveredCount, 1, 'Rafi delivered 1 order');
assert.equal(rafiAn.deliveredRevenue, 1260, 'Rafi delivered revenue is 1260');
assert.equal(rafiAn.speed.avgOrderToConfirmMinutes, 30, 'Order placed -> confirmed = 30 minutes');
assert.equal(rafiAn.speed.avgConfirmToShipMinutes, 90, 'Confirmed -> shipped = 90 minutes');
assert.equal(rafiAn.callsAndNotes.callsCount, 1, 'Rafi logged 1 call event');

assert.equal(tanvirAn.workload.inHandCount, 1, 'Tanvir has 1 processing order in hand');
assert.equal(tanvirAn.workload.over24hCount, 1, 'Tanvir in-hand order is >24h overdue');

assert.equal(
  fullResult.unattributedSummary.pendingCount,
  1,
  'Unconfirmed storefront order is counted in unattributed pending'
);

console.log('All Staff Performance Upgrade (§1–§9) assertions passed!');
