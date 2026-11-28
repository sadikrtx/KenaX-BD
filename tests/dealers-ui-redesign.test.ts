import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  getDealers,
  getDealerTransactions,
  getDealerPayments,
  getDealerReturns,
  getDealerDocuments,
} from '../src/lib/dealerStorage';
import { computeUnifiedDealersData } from '../src/components/admin/dealers/dealerAnalyticsEngine';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. Verify stored seeded dealers (DLR-1001, DLR-1002, DLR-1003) & analytics are untouched
const dealers = getDealers();
const txns = getDealerTransactions();
const payments = getDealerPayments();
const returns = getDealerReturns();
const docs = getDealerDocuments();

assert.equal(dealers.length, 3, 'Expected 3 seeded dealers');
assert.deepEqual(
  dealers.map((d) => d.id),
  ['DLR-1001', 'DLR-1002', 'DLR-1003'],
  'Expected DLR-1001, DLR-1002, DLR-1003 to remain intact'
);

const computed = computeUnifiedDealersData(dealers, txns, payments, returns, docs);
assert.equal(computed.nonArchivedDealerRows.length, 3);
assert.equal(computed.activeDealersCount, 3);
assert.equal(computed.totalPurchases, 0);
assert.equal(computed.totalPaid, 0);
assert.equal(computed.totalDue, 0);

// 2. Part 1: Icon-only action buttons with Bangla tooltips in page header, summary list, and profile header
const iconBtnSrc = read('src/components/admin/dealers/DealerIconActionButton.tsx');
assert.ok(iconBtnSrc.includes('role="tooltip"'), 'DealerIconActionButton must render tooltip');
assert.ok(iconBtnSrc.includes('onTouchStart'), 'DealerIconActionButton must support mobile long-press tooltip');
assert.ok(iconBtnSrc.includes('aria-label={label}'), 'DealerIconActionButton must set aria-label');
assert.ok(iconBtnSrc.includes('title={label}'), 'DealerIconActionButton must set native title');

const adminDealersSrc = read('src/components/admin/AdminDealers.tsx');
for (const tooltip of ['নতুন ডিলার যোগ করুন', 'নতুন ক্রয় যোগ করুন', 'পেমেন্ট রেকর্ড করুন']) {
  assert.ok(
    adminDealersSrc.includes(`label="${tooltip}"`),
    `AdminDealers header must use icon-only button with tooltip "${tooltip}"`
  );
}
assert.ok(
  adminDealersSrc.includes('+ প্রথম লেনদেন যোগ করুন'),
  'Ledger empty-state invitation button must keep its text'
);

// 3. Part 2: Dealer Summary List uniform divider-separated rows & icon-only row actions
const dashboardSrc = read('src/components/admin/dealers/DealerDashboardView.tsx');
assert.ok(dashboardSrc.includes('divide-y divide-slate-100'), 'Summary list must use thin dividers');
assert.ok(dashboardSrc.includes('w-10 h-10 rounded-full'), 'Summary list must use 40px avatar');
assert.ok(dashboardSrc.includes('label="পেমেন্ট দিন"'), 'Summary list row must have icon-only পেমেন্ট দিন tooltip');
assert.ok(dashboardSrc.includes('label="দেখুন"'), 'Summary list row must have icon-only দেখুন tooltip');
assert.ok(dashboardSrc.includes('পরিশোধিত'), 'Summary list must show পরিশোধিত column');
assert.ok(dashboardSrc.includes('বকেয়া'), 'Summary list must show বকেয়া column');
assert.ok(dashboardSrc.includes('+ প্রথম লেনদেন যোগ করুন'), 'Empty state invitation keeps text');
assert.ok(dashboardSrc.includes('+ নতুন ক্রয় যোগ করুন'), 'Empty state invitation keeps text');

// 4. Part 3: DealerModal 4 groups, zero per-field helper sentences, slim preview, sticky footer, mobile sheet
const dealerModalSrc = read('src/components/admin/dealers/DealerModal.tsx');
for (const group of ['প্রতিষ্ঠান', 'যোগাযোগ', 'ক্রেডিট', 'অতিরিক্ত তথ্য (ঐচ্ছিক)']) {
  assert.ok(dealerModalSrc.includes(group), `DealerModal must contain group "${group}"`);
}
const removedHelpers = [
  'ডিলারের দোকান বা কোম্পানির মূল নাম লিখুন',
  'মালিক বা দায়িত্বপ্রাপ্ত প্রতিনিধির নাম',
  'কল ও হোয়াটসঅ্যাপ যোগাযোগের মূল নম্বর',
  'অফিশিয়াল স্টেটমেন্ট বা চালান পাঠানোর ইমেইল',
  'থানা বা মার্কেট এলাকা',
  'জেলা বা শহরের নাম',
  'দোকান বা অফিসের ঠিকানা',
  'ডিরেক্টরিতে ক্যাটাগরি অনুযায়ী আলাদা ফিল্টার হবে',
  'ব্যবসার ধরন ক্যাটাগরি থেকে আলাদা কলামে দেখায়',
  'ক্রেডিট মেয়াদ দিন হিসেবে গণনা হবে',
  'সীমা দেওয়া থাকলে ডিলার সারিতে বকেয়া ব্যবহারের বার দেখাবে',
];
for (const helper of removedHelpers) {
  assert.ok(!dealerModalSrc.includes(helper), `DealerModal helper sentence must be removed: ${helper}`);
}
assert.ok(dealerModalSrc.includes('items-end sm:items-center'), 'DealerModal must be mobile bottom sheet');
assert.ok(dealerModalSrc.includes('shrink-0 px-4 sm:px-5 py-3 border-t'), 'DealerModal must have sticky footer');

// 5. Part 4: DealerProfileView header structure, 5 icon actions, 4 uniform white stat boxes, single যুক্ত date
const profileSrc = read('src/components/admin/dealers/DealerProfileView.tsx');
for (const tooltip of [
  'কল করুন',
  'বকেয়া হোয়াটসঅ্যাপ মেসেজ',
  'পেমেন্ট দিন',
  'নতুন ক্রয় যোগ করুন',
  'এডিট',
]) {
  assert.ok(
    profileSrc.includes(`label="${tooltip}"`),
    `DealerProfileView header must have icon-only action with tooltip "${tooltip}"`
  );
}
const joinedMatches = profileSrc.match(/যুক্ত:\s*\{formatBanglaDate\(dealer\.createdAt\)\}/g) || [];
assert.equal(joinedMatches.length, 1, 'Joined date must appear only once (in details card, not duplicated in header)');
assert.ok(
  (profileSrc.match(/p-3\.5 rounded-xl bg-white border border-slate-200\/90/g) || []).length === 4,
  'Profile header must render 4 uniform white stat boxes'
);

// 6. Part 5: Purchase & Payment modals
const txModalSrc = read('src/components/admin/dealers/DealerTransactionModal.tsx');
assert.ok(txModalSrc.includes('items-end sm:items-center'), 'Purchase modal must be mobile bottom sheet');
assert.ok(txModalSrc.includes('Sticky Totals Summary Bar'), 'Purchase modal must have sticky totals summary bar');
assert.ok(txModalSrc.includes('Sticky Footer'), 'Purchase modal must have sticky footer');

const payModalSrc = read('src/components/admin/dealers/DealerPaymentModal.tsx');
assert.ok(payModalSrc.includes('items-end sm:items-center'), 'Payment modal must be mobile bottom sheet');
assert.ok(payModalSrc.includes('role="radiogroup"'), 'Payment modal must have segmented control for direction');
assert.ok(payModalSrc.includes('ডিলারকে পরিশোধ') && payModalSrc.includes('ডিলার থেকে প্রাপ্ত'), 'Payment direction labels intact');
assert.ok(payModalSrc.includes('Sticky Footer'), 'Payment modal must have sticky footer');

console.log('ALL DEALERS UI REDESIGN CHECKS PASSED');
