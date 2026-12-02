import React from 'react';
import {
  ShoppingBag,
  Pencil,
  Percent,
  ExternalLink,
  Tag,
} from 'lucide-react';
import type { Order, Product, SiteSettings } from '../../../../types/index.ts';
import {
  computeOrderFinancials,
  formatCount,
  formatMoney,
} from '../../../../utils/orderStatusMachine.ts';
import {
  getZoneShortBanglaLabel,
  normalizeCourierBrandName,
  resolveAreaToDeliveryZone,
} from '../../../../utils/deliveryZoneHelper.ts';
import { getOptimizedImageUrl, handleImageError } from '../../../../utils/imageOptimizer.ts';
import { formatOrderItemVariantLabel } from '../../../../utils/variantSystem.ts';
import type { InlineAdjustKind } from './OrderInlineAdjustDrawer.tsx';
import {
  ORDER_CARD_CLASS,
  ORDER_SECTION_HEADER_CLASS,
  ORDER_SECTION_ICON_CLASS,
  ORDER_SECTION_TITLE_CLASS,
} from './orderDetailTheme.ts';

interface OrderItemsCardProps {
  order: Order;
  products: Product[];
  settings?: SiteSettings | null;
  isSuperAdmin?: boolean;
  canEditFinancials: boolean;
  canRecordPayment?: boolean;
  isReadOnly: boolean;
  isEditLocked: boolean;
  isBn: boolean;
  onOpenProductPerformance: (productId: string) => void;
  onOpenInlineAdjust: (kind: InlineAdjustKind) => void;
  onCollectCustomerDue?: () => void;
}

/**
 * Main Column Card 1: পণ্যসমূহ + হিসাব (Items + Ledger Totals).
 * Preserves all totals reconciliation, zone source & rate mismatch, inline edit triggers,
 * Delivered edit lock, and A10 3-state money handling.
 * Profit Snapshot lives in its own dedicated right-rail OrderProfitCard (Super Admin only).
 */
export const OrderItemsCard: React.FC<OrderItemsCardProps> = ({
  order,
  products,
  settings,
  canEditFinancials,
  canRecordPayment = false,
  isReadOnly,
  isEditLocked,
  isBn,
  onOpenProductPerformance,
  onOpenInlineAdjust,
  onCollectCustomerDue,
}) => {
  const items = Array.isArray(order.items) ? order.items : [];
  const fin = computeOrderFinancials(order, settings);
  const allowInlineEdit = canEditFinancials && !isReadOnly && !isEditLocked;

  const resolvedZone = resolveAreaToDeliveryZone(
    {
      division: order.division || order.customerDivision,
      district: order.district,
      upazila: order.upazila,
      area: order.area,
      address: order.fullAddress || order.deliveryAddress || order.address,
      deliveryZone:
        order.deliveryZoneName || (order as any).deliveryZone || (order as any).deliveryType,
    },
    settings
  );
  const zoneShortBn = getZoneShortBanglaLabel(resolvedZone);
  const liveZoneRate = Number(resolvedZone.charge || 0);
  const isDeliveryRateDifferent = Math.round(fin.deliveryCharge) !== Math.round(liveZoneRate);
  const courierLabel = normalizeCourierBrandName(order.courierName) || 'কুরিয়ার';

  const totalUnits = items.reduce((sum, i) => sum + Math.max(1, Number(i.quantity || 1)), 0);

  return (
    <section id="order-section-items" className={`${ORDER_CARD_CLASS} space-y-4`}>
      {/* Section Header */}
      <div className={ORDER_SECTION_HEADER_CLASS}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={ORDER_SECTION_ICON_CLASS}>
            <ShoppingBag className="w-4 h-4" />
          </span>
          <h2 className={ORDER_SECTION_TITLE_CLASS}>
            {isBn ? 'পণ্যসমূহ ও হিসাব' : 'Items & Totals'}
          </h2>
        </div>

        <span className="px-2.5 py-1 rounded-full bg-[#FFF9EC] border border-[#EAE0C8] text-[11px] font-extrabold text-slate-700 tabular-nums shrink-0">
          {isBn
            ? `${formatCount(items.length, true)}টি · ${formatCount(totalUnits, true)} পিস`
            : `${items.length} · ${totalUnits} pcs`}
        </span>
      </div>

      {/* Product Rows */}
      {items.length === 0 ? (
        <div className="rounded-2xl bg-[#FFF9EC] border border-[#EAE0C8] p-5 text-center text-xs font-semibold text-slate-600">
          {isBn ? 'এই অর্ডারে কোনো পণ্য যুক্ত নেই।' : 'No items attached to this order.'}
        </div>
      ) : (
        <>
          {/* Desktop & Tablet Table */}
          <div className="hidden md:block overflow-x-auto rounded-2xl border border-[#EAE0C8]/85">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FFF9EC]/75 border-b border-[#EAE0C8]/85 text-[11px] font-extrabold text-slate-600">
                  <th className="py-3 px-4">{isBn ? 'পণ্য' : 'Product'}</th>
                  <th className="py-3 px-3">{isBn ? 'ভ্যারিয়েন্ট / SKU' : 'Variant / SKU'}</th>
                  <th className="py-3 px-3 text-right">{isBn ? 'একক দাম' : 'Unit'}</th>
                  <th className="py-3 px-3 text-center">{isBn ? 'পরিমাণ' : 'Qty'}</th>
                  <th className="py-3 px-4 text-right">{isBn ? 'মোট' : 'Total'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {items.map((item, idx) => {
                  const matchedProd = products.find((p) => p.id === item.productId);
                  const imgSrc =
                    item.selectedColorImage ||
                    item.productImage ||
                    item.image ||
                    matchedProd?.images?.[0] ||
                    '';
                  const variantText = formatOrderItemVariantLabel(item);
                  const skuText = item.sku || matchedProd?.sku || '';
                  const lineTotal =
                    Math.max(0, Number(item.price || 0)) * Math.max(1, Number(item.quantity || 1));

                  return (
                    <tr
                      key={`${item.productId || idx}-${idx}`}
                      className="hover:bg-[#FFF9EC]/45 transition-colors duration-150"
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={getOptimizedImageUrl(imgSrc, 120)}
                            onError={handleImageError}
                            alt={item.productName}
                            className="w-12 h-12 rounded-xl object-cover border border-slate-200/90 bg-slate-50 shrink-0"
                          />
                          <div className="min-w-0">
                            {matchedProd ? (
                              <button
                                type="button"
                                onClick={() => onOpenProductPerformance(matchedProd.id)}
                                className="text-left text-[13px] font-bold text-slate-900 hover:text-[#0F766E] inline-flex items-start gap-1 cursor-pointer transition-colors"
                              >
                                <span className="line-clamp-2 break-words">{item.productName}</span>
                                <ExternalLink className="w-3 h-3 shrink-0 mt-1 opacity-55" />
                              </button>
                            ) : (
                              <p className="text-[13px] font-bold text-slate-900 line-clamp-2 break-words">
                                {item.productName}
                              </p>
                            )}
                            {Boolean(item.isPreOrder) && (
                              <div className="mt-1">
                                <span
                                  data-testid="admin-order-item-preorder-badge"
                                  className="inline-flex items-center px-2 py-0.5 rounded-md border border-[#0F766E] text-[#0F766E] bg-white text-[10px] font-bold"
                                >
                                  প্রি অর্ডার
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        {variantText ? (
                          <span className="inline-block px-2 py-0.5 rounded-lg bg-[#0F766E]/8 text-[#0F766E] font-semibold text-[11px]">
                            {variantText}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                        {skuText && (
                          <p className="font-mono text-[11px] text-slate-500 mt-1">{skuText}</p>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right font-semibold tabular-nums text-slate-700 whitespace-nowrap">
                        {formatMoney(item.price, isBn)}
                      </td>
                      <td className="py-3.5 px-3 text-center">
                        <span className="inline-flex items-center justify-center min-w-[30px] h-7 px-2 rounded-lg bg-slate-100 font-extrabold tabular-nums text-slate-900">
                          {formatCount(item.quantity, isBn)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right text-[13px] font-extrabold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatMoney(lineTotal, isBn)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Product Cards (Zero overflow at 360px) */}
          <div className="md:hidden space-y-2.5">
            {items.map((item, idx) => {
              const matchedProd = products.find((p) => p.id === item.productId);
              const imgSrc =
                item.selectedColorImage ||
                item.productImage ||
                item.image ||
                matchedProd?.images?.[0] ||
                '';
              const variantText = formatOrderItemVariantLabel(item);
              const skuText = item.sku || matchedProd?.sku || '';
              const lineTotal =
                Math.max(0, Number(item.price || 0)) * Math.max(1, Number(item.quantity || 1));

              return (
                <div
                  key={`${item.productId || idx}-${idx}`}
                  className="p-3 rounded-2xl border border-[#EAE0C8]/90 bg-[#FFF9EC]/35 flex gap-3 min-w-0"
                >
                  <img
                    src={getOptimizedImageUrl(imgSrc, 120)}
                    onError={handleImageError}
                    alt={item.productName}
                    className="w-14 h-14 rounded-xl object-cover border border-slate-200 bg-white shrink-0"
                  />
                  <div className="min-w-0 flex-1 flex flex-col justify-between gap-1.5">
                    <div className="min-w-0">
                      {matchedProd ? (
                        <button
                          type="button"
                          onClick={() => onOpenProductPerformance(matchedProd.id)}
                          className="text-left text-[13px] font-bold text-slate-900 hover:text-[#0F766E] inline-flex items-start gap-1 cursor-pointer max-w-full"
                        >
                          <span className="break-words">{item.productName}</span>
                          <ExternalLink className="w-3 h-3 shrink-0 mt-1 opacity-55" />
                        </button>
                      ) : (
                        <p className="text-[13px] font-bold text-slate-900 break-words">
                          {item.productName}
                        </p>
                      )}
                      {Boolean(item.isPreOrder) && (
                        <div className="mt-1">
                          <span
                            data-testid="admin-order-item-preorder-badge"
                            className="inline-flex items-center px-2 py-0.5 rounded-md border border-[#0F766E] text-[#0F766E] bg-white text-[10px] font-bold"
                          >
                            প্রি অর্ডার
                          </span>
                        </div>
                      )}

                      {(variantText || skuText) && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px]">
                          {variantText && (
                            <span className="px-2 py-0.5 rounded-md bg-[#0F766E]/10 text-[#0F766E] font-semibold break-words">
                              {variantText}
                            </span>
                          )}
                          {skuText && (
                            <span className="font-mono text-slate-500 break-all">{skuText}</span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#EAE0C8]/75 text-xs">
                      <span className="text-slate-600 font-semibold tabular-nums whitespace-nowrap">
                        {formatMoney(item.price, isBn)} × {formatCount(item.quantity, isBn)}
                      </span>
                      <span className="text-sm font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatMoney(lineTotal, isBn)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Clean Ledger Block: হিসাব */}
      <div className="rounded-2xl bg-[#FFF9EC]/85 border border-[#EAE0C8] p-4 sm:p-5 space-y-3 text-sm">
        {/* Subtotal */}
        <div className="flex items-center justify-between gap-3 text-slate-700">
          <span className="font-medium text-xs sm:text-sm">
            {isBn ? 'পণ্যের সাবটোটাল' : 'Items Subtotal'}
          </span>
          <span className="font-bold tabular-nums text-slate-900 whitespace-nowrap shrink-0">
            {formatMoney(fin.subtotal, isBn)}
          </span>
        </div>

        {/* Delivery Charge + Zone Source (A2) + Inline Edit */}
        <div className="flex items-start justify-between gap-3 text-slate-700">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-xs sm:text-sm break-words">
                {!isDeliveryRateDifferent
                  ? isBn
                    ? `ডেলিভারি চার্জ · ${zoneShortBn} (${formatMoney(liveZoneRate, true)})`
                    : `Delivery · ${resolvedZone.name} (${formatMoney(liveZoneRate, false)})`
                  : isBn
                  ? `ডেলিভারি চার্জ · ${zoneShortBn}`
                  : `Delivery · ${resolvedZone.name}`}
              </span>
              {allowInlineEdit && (
                <button
                  type="button"
                  onClick={() => onOpenInlineAdjust('delivery')}
                  className="min-h-[30px] px-2.5 rounded-lg border border-[#0F766E]/25 bg-white hover:bg-[#0F766E] hover:text-white text-[#0F766E] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors print:hidden"
                >
                  <Pencil className="w-3 h-3" />
                  <span>{isBn ? 'এডিট' : 'Edit'}</span>
                </button>
              )}
            </div>
            {isDeliveryRateDifferent && (
              <p className="text-[11px] font-semibold text-amber-800">
                {isBn
                  ? `জোন রেট এখন ${formatMoney(liveZoneRate, true)}`
                  : `Current zone rate is ${formatMoney(liveZoneRate, false)}`}
              </p>
            )}
          </div>
          <span className="font-bold tabular-nums text-slate-900 whitespace-nowrap shrink-0">
            {formatMoney(fin.deliveryCharge, isBn)}
          </span>
        </div>

        {/* Discount / Coupon + Inline Discount Trigger */}
        <div className="flex items-center justify-between gap-3 text-emerald-800">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-medium text-xs sm:text-sm">{isBn ? 'ডিসকাউন্ট' : 'Discount'}</span>
            {order.couponCode && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-teal-100/80 text-[#0F766E] font-mono text-[11px] font-bold">
                <Tag className="w-3 h-3" />
                {order.couponCode}
              </span>
            )}
            {allowInlineEdit && (
              <button
                type="button"
                onClick={() => onOpenInlineAdjust('discount')}
                className="min-h-[30px] px-2.5 rounded-lg border border-[#0F766E]/25 bg-white hover:bg-[#0F766E] hover:text-white text-[#0F766E] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors print:hidden"
              >
                <Percent className="w-3 h-3" />
                <span>{isBn ? 'ডিসকাউন্ট' : 'Discount'}</span>
              </button>
            )}
          </div>
          <span className="font-bold tabular-nums whitespace-nowrap shrink-0">
            {fin.discount > 0 ? `-${formatMoney(fin.discount, isBn)}` : formatMoney(0, isBn)}
          </span>
        </div>

        {/* GRAND TOTAL — Visual Anchor with Due Highlight Beside It */}
        <div className="pt-3.5 mt-1 border-t border-[#EAE0C8] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-base font-extrabold text-slate-900">
              {isBn ? 'সর্বমোট বিল' : 'Grand Total'}
            </span>
            {allowInlineEdit && (
              <button
                type="button"
                onClick={() => onOpenInlineAdjust('total')}
                className="min-h-[30px] px-2.5 rounded-lg border border-[#0F766E]/25 bg-white hover:bg-[#0F766E] hover:text-white text-[#0F766E] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors print:hidden"
              >
                <Pencil className="w-3 h-3" />
                <span>{isBn ? 'এডিট' : 'Edit'}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 ml-auto">
            {fin.dueAmount > 0 && fin.codMoneyState !== 'courier_held' && fin.codMoneyState !== 'paid' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100/90 border border-amber-300/90 text-amber-900 text-xs font-extrabold tabular-nums whitespace-nowrap">
                <span>{isBn ? 'বকেয়া' : 'Due'}</span>
                <span>{formatMoney(fin.dueAmount, isBn)}</span>
              </span>
            )}
            <span className="text-xl sm:text-2xl font-black tabular-nums tracking-tight text-[#0F766E] whitespace-nowrap">
              {formatMoney(fin.totalAmount, isBn)}
            </span>
          </div>
        </div>

        {/* A10: Paid & Visually Distinct Remaining Money State (Paid vs Courier-Held vs Customer-Due) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2.5 border-t border-[#EAE0C8]/80">
          <div className="rounded-xl bg-white border border-emerald-200/85 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-emerald-700">{isBn ? 'পরিশোধিত' : 'Paid'}</span>
            <span className="text-sm font-extrabold tabular-nums text-emerald-800 whitespace-nowrap">
              {formatMoney(fin.paidAmount, isBn)}
            </span>
          </div>

          {fin.codMoneyState === 'courier_held' ? (
            <div className="rounded-xl bg-indigo-50/90 border border-indigo-200 px-3.5 py-2.5 space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-indigo-900">
                  {isBn ? 'কুরিয়ারের কাছে জমা' : 'Held by Courier'}
                </span>
                <span className="text-sm font-extrabold tabular-nums text-indigo-900 whitespace-nowrap">
                  {formatMoney(fin.courierHeldAmount, isBn)}
                </span>
              </div>
              <p className="text-[11px] font-semibold text-indigo-700">
                {isBn
                  ? `${courierLabel} থেকে সেটেলমেন্ট বাকি`
                  : `Pending settlement from ${courierLabel}`}
              </p>
            </div>
          ) : fin.codMoneyState === 'customer_due' ? (
            <div className="rounded-xl bg-rose-50/90 border border-rose-200 px-3.5 py-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-rose-800">
                  {isBn ? 'বকেয়া (কাস্টমার)' : 'Customer Due'}
                </span>
                <span className="text-sm font-extrabold tabular-nums text-rose-900 whitespace-nowrap">
                  {formatMoney(fin.customerDueAmount, isBn)}
                </span>
              </div>
              {canRecordPayment && !isReadOnly && onCollectCustomerDue && (
                <button
                  type="button"
                  onClick={onCollectCustomerDue}
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold cursor-pointer transition-colors print:hidden"
                >
                  {isBn ? 'বকেয়া সংগ্রহ করুন' : 'Collect Due'}
                </button>
              )}
            </div>
          ) : fin.codMoneyState === 'paid' ? (
            <div className="rounded-xl bg-emerald-50/90 border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-emerald-800">
                {isBn
                  ? fin.isSettledInCourierKhata
                    ? 'কুরিয়ার সেটেল্ড'
                    : 'সম্পূর্ণ পরিশোধিত'
                  : 'Fully Paid'}
              </span>
              <span className="text-sm font-extrabold tabular-nums text-emerald-800 whitespace-nowrap">
                {formatMoney(0, isBn)}
              </span>
            </div>
          ) : (
            <div className="rounded-xl bg-amber-50/75 border border-amber-200 px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-amber-800">{isBn ? 'বকেয়া' : 'Due'}</span>
              <span className="text-sm font-extrabold tabular-nums text-amber-900 whitespace-nowrap">
                {formatMoney(fin.dueAmount, isBn)}
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default OrderItemsCard;
