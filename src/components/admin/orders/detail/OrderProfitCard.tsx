import React, { useMemo } from 'react';
import { TrendingUp, AlertTriangle } from 'lucide-react';
import type { Order, Product } from '../../../../types/index.ts';
import {
  computeOrderProfitSnapshot,
  formatMoney,
  toBanglaDigits,
} from '../../../../utils/orderStatusMachine.ts';
import {
  ORDER_CARD_CLASS,
  ORDER_SECTION_HEADER_CLASS,
  ORDER_SECTION_ICON_CLASS,
  ORDER_SECTION_TITLE_CLASS,
} from './orderDetailTheme.ts';

interface OrderProfitCardProps {
  order: Order;
  products: Product[];
  isSuperAdmin: boolean;
  isBn: boolean;
}

/**
 * Super Admin ONLY Profit Card (right rail on desktop, paired with Fraud on tablet, position ⑨ on mobile).
 * Uses the exact computeOrderProfitSnapshot calculation without changing any figure or rule.
 */
export const OrderProfitCard: React.FC<OrderProfitCardProps> = ({
  order,
  products,
  isSuperAdmin,
  isBn,
}) => {
  const profit = useMemo(
    () => (isSuperAdmin ? computeOrderProfitSnapshot(order, products) : null),
    [isSuperAdmin, order, products]
  );

  if (!isSuperAdmin) return null;

  const isPositive = profit ? profit.grossMargin >= 0 : true;
  const marginPctText = profit
    ? `${isBn ? toBanglaDigits(Math.round(profit.marginPercent)) : Math.round(profit.marginPercent)}%`
    : '—';

  return (
    <section id="order-section-profit" className={ORDER_CARD_CLASS}>
      <div className={ORDER_SECTION_HEADER_CLASS}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={ORDER_SECTION_ICON_CLASS}>
            <TrendingUp className="w-4 h-4" />
          </span>
          <h3 className={ORDER_SECTION_TITLE_CLASS}>
            {isBn ? 'লাভ' : 'Profit'}
          </h3>
        </div>
        <span className="px-2.5 py-0.5 rounded-full bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 text-[10px] font-extrabold shrink-0">
          {isBn ? 'সুপার অ্যাডমিন' : 'Super Admin'}
        </span>
      </div>

      {profit ? (
        <div className="space-y-3">
          {/* Primary Margin Hero */}
          <div
            className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${
              isPositive
                ? 'bg-emerald-50/70 border-emerald-200/80'
                : 'bg-rose-50/70 border-rose-200/80'
            }`}
          >
            <div className="min-w-0">
              <span className="text-[11px] font-bold text-slate-600 block">
                {isBn ? 'মার্জিন' : 'Margin'}
              </span>
              <span
                className={`text-xl font-black tabular-nums tracking-tight ${
                  isPositive ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatMoney(profit.grossMargin, isBn)}
              </span>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-extrabold border tabular-nums shrink-0 ${
                isPositive
                  ? 'bg-white text-emerald-700 border-emerald-200'
                  : 'bg-white text-rose-700 border-rose-200'
              }`}
            >
              {marginPctText}
            </span>
          </div>

          {/* Ledger Breakdown */}
          <div className="space-y-2 text-xs pt-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600 font-medium">
                {isBn ? 'নিট বিক্রয়' : 'Net Sale'}
              </span>
              <span className="font-extrabold text-slate-900 tabular-nums">
                {formatMoney(profit.sellingNet, isBn)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600 font-medium">
                {isBn ? 'মোট ক্রয়মূল্য' : 'Total Cost'}
              </span>
              <span className="font-extrabold text-slate-900 tabular-nums">
                {formatMoney(profit.totalCost, isBn)}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl bg-amber-50/70 border border-amber-200/90 px-3.5 py-3 flex items-start gap-2.5 text-xs">
          <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0 mt-0.5" />
          <span className="text-amber-950 font-semibold leading-relaxed">
            {isBn
              ? 'এক বা একাধিক পণ্যের ক্রয়মূল্য (Cost Price) নির্ধারিত নেই'
              : 'Cost price missing for one or more items'}
          </span>
        </div>
      )}
    </section>
  );
};

export default OrderProfitCard;
