import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  ALL_CANONICAL_STAGES,
  computeOrderFinancials,
  computeOrderProfitSnapshot,
  getAllowedOrderTransitions,
  isOrderEditLocked,
  validateOrderStatusTransition,
} from '../src/utils/orderStatusMachine.ts';
import {
  getCustomerInitials,
  getSemanticAgeChipClass,
  getSemanticStageStyle,
  ORDER_CARD_CLASS,
} from '../src/components/admin/orders/detail/orderDetailTheme.ts';
import type { Order, Product } from '../src/types/index.ts';

const DETAIL_DIR = path.resolve(process.cwd(), 'src/components/admin/orders/detail');

function readDetailFile(name: string): string {
  return fs.readFileSync(path.join(DETAIL_DIR, name), 'utf8');
}

function makeSampleOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'KX-2026-9901',
    customerName: 'মোঃ তানভীর আহমেদ চৌধুরী',
    customerMobile: '01712345678',
    fullAddress:
      'বাড়ি ৪২, রোড ৭/বি, ব্লক ডি, বসুন্ধরা আবাসিক এলাকা, ভাটারা, ঢাকা-১২২৯ (অ্যাপার্টমেন্ট ৫সি, লিফটের বাম পাশে)',
    district: 'Dhaka',
    division: 'Dhaka',
    items: [
      {
        productId: 'p-1',
        productName: 'প্রিমিয়াম অর্গানিক মধু ও কালোজিরা কম্বো গিফট বক্স (১ কেজি + ৫০০ গ্রাম)',
        price: 1450,
        quantity: 2,
      },
    ],
    subtotal: 2900,
    deliveryCharge: 80,
    discount: 100,
    totalAmount: 2880,
    paymentMethod: 'Cash on Delivery',
    paymentStatus: 'Pending',
    orderStatus: 'Pending',
    createdAt: '2026-11-25T10:00:00.000Z',
    ...overrides,
  } as Order;
}

test('Semantic status styles cover every canonical stage consistently', () => {
  for (const stage of ALL_CANONICAL_STAGES) {
    const style = getSemanticStageStyle(stage);
    assert.equal(style.stage, stage);
    assert.ok(style.pillClass.length > 0, `Missing pillClass for ${stage}`);
    assert.ok(style.solidClass.length > 0, `Missing solidClass for ${stage}`);
    assert.ok(style.timelineIconClass.length > 0, `Missing timelineIconClass for ${stage}`);
    assert.ok(style.segmentClass.length > 0, `Missing segmentClass for ${stage}`);
  }
  assert.match(getSemanticStageStyle('Pending').pillClass, /amber/);
  assert.match(getSemanticStageStyle('Confirmed').pillClass, /#0F766E|teal/);
  assert.match(getSemanticStageStyle('Processing').pillClass, /indigo/);
  assert.match(getSemanticStageStyle('Packed').pillClass, /violet/);
  assert.match(getSemanticStageStyle('Shipped').pillClass, /blue/);
  assert.match(getSemanticStageStyle('Delivered').pillClass, /emerald/);
  assert.match(getSemanticStageStyle('Failed Delivery').pillClass, /orange/);
  assert.match(getSemanticStageStyle('Cancelled').pillClass, /rose/);
  assert.match(getSemanticStageStyle('Returned').pillClass, /slate/);

  assert.match(getSemanticAgeChipClass('red'), /orange/);
  assert.match(getSemanticAgeChipClass('amber'), /amber/);
  assert.ok(ORDER_CARD_CLASS.includes('rounded-[18px]'));
});

test('Customer initials helper handles Bangla, English, single-word, and empty names', () => {
  assert.equal(getCustomerInitials('Tanvir Ahmed'), 'TA');
  assert.equal(getCustomerInitials('তানভীর আহমেদ'), 'তআ');
  assert.equal(getCustomerInitials('Karim'), 'KA');
  assert.equal(getCustomerInitials(''), 'ক');
});

test('Responsive desktop/tablet/mobile architecture & zero-overflow safeguards in OrderDetailWorkspace', () => {
  const ws = readDetailFile('OrderDetailWorkspace.tsx');

  // Desktop 1440px max-width + 2fr / 1fr sticky rail (no flat row-valley 12-col pairing)
  assert.ok(ws.includes('max-w-[1440px]'), 'Outer container must use max-w-[1440px]');
  assert.ok(
    ws.includes('lg:grid-cols-[minmax(0,2fr)_minmax(340px,1fr)]'),
    'Desktop must use 2fr main + 1fr sticky rail'
  );
  assert.ok(ws.includes('lg:sticky lg:top-[68px]'), 'Right rail must be sticky on desktop');
  assert.ok(ws.includes('md:grid md:grid-cols-2'), 'Tablet must render 2-column rail below main');

  // Mobile exact §3 order via contents + order-1..order-7
  assert.ok(ws.includes('contents md:flex md:flex-col'), 'Main column must unwrap via contents on mobile');
  assert.ok(ws.includes('contents md:grid md:grid-cols-2'), 'Rail must unwrap via contents on mobile');
  assert.ok(ws.includes('order-1 md:order-none'), 'Customer must be order-1 on mobile');
  assert.ok(ws.includes('order-2 md:order-none'), 'Items+Totals must be order-2 on mobile');
  assert.ok(ws.includes('order-3 md:order-none'), 'Payment must be order-3 on mobile');
  assert.ok(ws.includes('order-4 md:order-none'), 'Fraud must be order-4 on mobile');
  assert.ok(ws.includes('order-5 md:order-none'), 'Delivery must be order-5 on mobile');
  assert.ok(ws.includes('order-6 md:order-none'), 'Timeline must be order-6 on mobile');
  assert.ok(ws.includes('order-7 md:order-none'), 'Profit must be order-7 on mobile');

  // Mobile sticky bottom bar >=48px with safe-area padding & bottom clearance + print:hidden
  assert.ok(ws.includes('pb-28 md:pb-8'), 'Page must clear mobile sticky bottom bar');
  assert.ok(ws.includes('overflow-x-clip'), 'Page root must prevent horizontal scroll at 360px');
  assert.ok(ws.includes('min-h-[48px]'), 'Mobile sticky bottom bar CTA must be >=48px');
  assert.ok(ws.includes('env(safe-area-inset-bottom)'), 'Mobile sticky bottom bar must respect safe-area');
  assert.ok(ws.includes('print:hidden'), 'Screen chrome must be hidden in print');
});

test('Header removes horizontal stepper overflow and adds mobile compact progress line + courier shortcut', () => {
  const header = readDetailFile('OrderDetailHeader.tsx');

  assert.ok(!header.includes('min-w-[330px]'), 'Old horizontal-scrolling 330px stepper must be removed');
  assert.ok(header.includes('md:hidden space-y-2'), 'Compact mobile 6-stage progress line must exist');
  assert.ok(header.includes('hidden md:grid grid-cols-6'), 'Desktop/tablet 6-step visual track must exist');
  assert.ok(header.includes('from-[#0F766E]/[0.075]'), 'Subtle Deep-Teal-tinted header surface required');
  assert.ok(header.includes('onOpenCourierBooking'), 'Header must wire courier booking shortcut');
  assert.ok(header.includes('getSemanticStageStyle'), 'Header must use unified semantic stage styles');
});

test('Items, Customer, Timeline, and Profit cards meet visual craft & responsive specs', () => {
  const items = readDetailFile('OrderItemsCard.tsx');
  const customer = readDetailFile('OrderCustomerCard.tsx');
  const timeline = readDetailFile('OrderTimelineCard.tsx');
  const profit = readDetailFile('OrderProfitCard.tsx');

  // Items: Grand total visual anchor + dedicated Profit removed from ItemsCard
  assert.ok(items.includes('text-xl sm:text-2xl font-black'), 'Grand total must be visual anchor');
  assert.ok(!items.includes('computeOrderProfitSnapshot'), 'Profit block must live in dedicated OrderProfitCard');

  // Profit: Dedicated Super Admin card using exact computeOrderProfitSnapshot
  assert.ok(profit.includes('if (!isSuperAdmin) return null;'), 'Profit card must be Super Admin only');
  assert.ok(profit.includes('computeOrderProfitSnapshot'), 'Profit card must preserve exact calculation');

  // Customer: Avatar circle + Google Maps link + long-text break-words
  assert.ok(customer.includes('getCustomerInitials'), 'Customer card must render initials avatar');
  assert.ok(
    customer.includes('https://www.google.com/maps/search/?api=1&query='),
    'Customer address must include Google Maps link'
  );
  assert.ok(customer.includes('break-words'), 'Customer card must wrap long addresses safely at 360px');

  // Timeline: Semantic status icons + distinct staff notes
  assert.ok(timeline.includes('getSemanticStageStyle'), 'Timeline must use unified semantic status colors');
  assert.ok(timeline.includes('border-l-[#F2A007]'), 'Staff notes must be visually distinct');
});

test('§5 Behaviour Contract: state machine, Delivered lock, financials, and profit calculation unchanged', () => {
  const pendingOrder = makeSampleOrder({ orderStatus: 'Pending' });
  const allowedPending = getAllowedOrderTransitions(pendingOrder, {
    role: 'admin',
    canChangeStatus: true,
    canCancelOrder: true,
    isSuperAdmin: false,
  });
  const confirmMove = allowedPending.find((m) => m.targetStage === 'Confirmed');
  assert.ok(confirmMove && !confirmMove.requiresNote, 'Pending -> Confirmed remains 1-tap');

  const cancelMove = allowedPending.find((m) => m.targetStage === 'Cancelled');
  assert.ok(cancelMove && cancelMove.requiresConfirmation, 'Cancel must require confirmation');

  // Backward transition without Super Admin override must remain blocked
  const shippedOrder = makeSampleOrder({ orderStatus: 'Shipped' });
  const backwardValidation = validateOrderStatusTransition(shippedOrder, 'Pending', {
    isSuperAdmin: false,
  });
  assert.equal(backwardValidation.allowed, false, 'Forward-only rule must block backward transition');

  // Super Admin correction override without mandatory note must remain blocked
  const correctionWithoutNote = validateOrderStatusTransition(shippedOrder, 'Pending', {
    isSuperAdmin: true,
    isCorrectionOverride: true,
    note: '',
  });
  assert.equal(correctionWithoutNote.allowed, false, 'Super Admin correction without note must remain blocked');

  const deliveredOrder = makeSampleOrder({
    orderStatus: 'Delivered',
    codCollectionState: 'courier_held',
    paymentStatus: 'Pending',
  });
  assert.equal(isOrderEditLocked(deliveredOrder), true, 'Delivered order edit lock must remain active');

  const fin = computeOrderFinancials(deliveredOrder);
  assert.equal(fin.subtotal, 2900);
  assert.equal(fin.totalAmount, 2880);
  assert.equal(fin.codMoneyState, 'courier_held');

  const sampleProducts: Product[] = [
    {
      id: 'p-1',
      name: 'মধু কম্বো',
      price: 1450,
      buyingPrice: 950,
      costPrice: 950,
      stock: 20,
      category: 'Food',
      images: [],
    } as unknown as Product,
  ];
  const profit = computeOrderProfitSnapshot(pendingOrder, sampleProducts);
  assert.ok(profit, 'Profit snapshot should compute when product cost is present');
  assert.equal(profit.totalCost, 1900);
  assert.equal(profit.sellingNet, 2800);
  assert.equal(profit.grossMargin, 900);
});
