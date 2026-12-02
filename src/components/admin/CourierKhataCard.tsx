import React from 'react';
import {
  CheckCircle2,
  Edit3,
  FileText,
  FolderOpen,
  RotateCcw,
  SlidersHorizontal,
  Star,
  Truck,
  Wallet,
} from 'lucide-react';
import { SiteSettings } from '../../types';
import {
  CourierAccountSummary,
  getCourierRateForZone,
} from '../../utils/deliveryZoneHelper';
import {
  computeAgingBarSegments,
  formatBanglaTaka,
  getCourierBrandTheme,
  getCourierRatingDisplay,
  getCourierSuccessDisplay,
  isCourierSettlementActionActive,
  toBanglaDigits,
} from '../../utils/courierKhataCardHelper';

export interface CourierRateDraft {
  inside: number;
  sub: number;
  outside: number;
}

interface CourierKhataCardProps {
  courier: CourierAccountSummary;
  settings?: SiteSettings;
  isSelected: boolean;
  invoiceCount: number;
  isEditingRates: boolean;
  rateDraft: CourierRateDraft | null;
  isSavingRates: boolean;
  onToggleOpenKhata: () => void;
  onOpenProfile: () => void;
  onStartEditRates: (initial: CourierRateDraft) => void;
  onChangeRateDraft: (next: CourierRateDraft) => void;
  onCancelEditRates: () => void;
  onSaveRates: () => Promise<void> | void;
  onOpenSettlement: () => void;
  onOpenInvoices: () => void;
}

export const CourierKhataCard: React.FC<CourierKhataCardProps> = ({
  courier: c,
  settings,
  isSelected,
  invoiceCount,
  isEditingRates,
  rateDraft,
  isSavingRates,
  onToggleOpenKhata,
  onOpenProfile,
  onStartEditRates,
  onChangeRateDraft,
  onCancelEditRates,
  onSaveRates,
  onOpenSettlement,
  onOpenInvoices,
}) => {
  const brand = getCourierBrandTheme(c.courierId, c.courierName);
  const logoUrl = String((c.profile as any)?.logoUrl || '').trim();
  const ratingDisplay = getCourierRatingDisplay(c);
  const success = getCourierSuccessDisplay(c);
  const aging = computeAgingBarSegments(
    c.aging0to3Amount,
    c.aging4to7Amount,
    c.aging7PlusAmount
  );
  const canSettle = isCourierSettlementActionActive(c);

  // Single source of truth for per-courier zone rates (shared with Delivery Setup)
  const insideRate = getCourierRateForZone(c.courierId, 'inside_dhaka', settings);
  const subRate = getCourierRateForZone(c.courierId, 'sub_dhaka', settings);
  const outsideRate = getCourierRateForZone(c.courierId, 'outside_dhaka', settings);

  return (
    <article
      data-testid={`khata-courier-card-${c.courierId}`}
      className={`bg-white rounded-[18px] border transition-all flex flex-col justify-between h-full overflow-hidden ${
        isSelected
          ? 'border-[#0F766E] ring-2 ring-[#0F766E]/15 shadow-[0_6px_22px_rgba(15,118,110,0.12)]'
          : 'border-slate-200/90 shadow-[0_2px_10px_rgba(15,23,42,0.045)] hover:shadow-[0_6px_18px_rgba(15,23,42,0.08)]'
      }`}
    >
      {/* Top accent hairline in courier brand colour */}
      <div
        className="h-1 w-full shrink-0"
        style={{ backgroundColor: brand.brandColor }}
        aria-hidden="true"
      />

      <div className="p-4 sm:p-4.5 flex-1 flex flex-col gap-3.5">
        {/* 1. HEADER: Brand Avatar + Name + Truncated Hub + Top-Right Stars & Profile Trigger */}
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-10 h-10 rounded-full shrink-0 flex items-center justify-center font-extrabold text-xs tracking-wide border overflow-hidden select-none"
              style={{
                backgroundColor: brand.softBg,
                borderColor: brand.softBorder,
                color: brand.brandColor,
              }}
              aria-hidden="true"
            >
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={c.courierName}
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
              ) : (
                brand.monogram
              )}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={onToggleOpenKhata}
                  className="text-[15px] font-extrabold text-slate-900 hover:text-[#0F766E] transition-colors truncate cursor-pointer text-left"
                >
                  {c.courierName}
                </button>
                {c.isThresholdExceeded && (
                  <span className="px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold shrink-0">
                    সতর্ক
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500 truncate mt-0.5">
                হাব: {c.profile.hubName || 'সেট নেই'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {ratingDisplay.hasDeliveries ? (
              <div
                data-testid={`khata-rating-${c.courierId}`}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/30"
                aria-label={`রেটিং ${ratingDisplay.labelText}`}
              >
                <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((starIdx) => (
                    <Star
                      key={starIdx}
                      className={`w-3 h-3 ${
                        starIdx <= ratingDisplay.rating
                          ? 'fill-[#F2A007] text-[#F2A007]'
                          : 'fill-transparent text-slate-300'
                      }`}
                    />
                  ))}
                </span>
                <span className="text-[11px] font-extrabold text-slate-800 tabular-nums">
                  {ratingDisplay.labelText}
                </span>
              </div>
            ) : (
              <div
                data-testid={`khata-rating-${c.courierId}`}
                className="inline-flex items-center px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[10.5px] font-bold text-slate-600"
              >
                {ratingDisplay.labelText}
              </div>
            )}

            <button
              type="button"
              onClick={onOpenProfile}
              className="w-8 h-8 rounded-lg border border-slate-200/80 bg-slate-50 hover:bg-slate-100 text-slate-500 hover:text-[#0F766E] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
              aria-label="প্রোফাইল ও হাব"
              title="প্রোফাইল ও হাব"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 2. সাফল্য ROW: Slim Progress Bar + % (or —) + Delivery/Transit/Return Icon Chips */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-bold text-slate-600">সাফল্য</span>
            <span
              data-testid={`khata-success-${c.courierId}`}
              className={`font-extrabold tabular-nums ${
                success.hasCompletedParcels ? 'text-[#0F766E]' : 'text-slate-400'
              }`}
            >
              {success.labelText}
            </span>
          </div>

          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
            {success.hasCompletedParcels && success.percent !== null && success.percent > 0 && (
              <div
                className="h-full rounded-full bg-[#0F766E] transition-all duration-300"
                style={{ width: `${success.percent}%` }}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50/80 text-emerald-800 border border-emerald-200/60 tabular-nums">
              <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
              <span>ডেলিভারি {toBanglaDigits(c.deliveredCount)}</span>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50/80 text-[#0F766E] border border-[#0F766E]/20 tabular-nums">
              <Truck className="w-3 h-3 text-[#0F766E] shrink-0" />
              <span>পথে {toBanglaDigits(c.runningCount)}</span>
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border tabular-nums ${
                c.returnedCount > 0
                  ? 'bg-rose-50/80 text-rose-700 border-rose-200/70'
                  : 'bg-slate-50 text-slate-600 border-slate-200/70'
              }`}
            >
              <RotateCcw
                className={`w-3 h-3 shrink-0 ${
                  c.returnedCount > 0 ? 'text-rose-600' : 'text-slate-400'
                }`}
              />
              <span>ফেরত {toBanglaDigits(c.returnedCount)}</span>
            </span>
          </div>
        </div>

        {/* 3. MONEY PANEL: Soft Deep-Teal Hero (হাতে পাবো) + 3 Equal Mini-Stats */}
        <div className="rounded-2xl bg-[#0F766E]/[0.055] border border-[#0F766E]/15 p-3 space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-bold text-[#0F766E]">হাতে পাবো</span>
            <span
              data-testid={`khata-net-${c.courierId}`}
              className="text-xl sm:text-2xl font-extrabold text-[#0F766E] tracking-tight tabular-nums leading-none"
            >
              {formatBanglaTaka(c.netReceivableNow)}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <div className="rounded-xl bg-amber-50/90 border border-amber-200/70 px-2 py-1.5 min-w-0">
              <div className="text-[10px] font-bold text-amber-800 truncate">পাওনা</div>
              <div className="text-xs font-extrabold text-amber-950 tabular-nums truncate mt-0.5">
                {formatBanglaTaka(c.grossHeldUnsettled)}
              </div>
            </div>

            <div className="rounded-xl bg-emerald-50/90 border border-emerald-200/70 px-2 py-1.5 min-w-0">
              <div className="text-[10px] font-bold text-emerald-800 truncate">আদায়</div>
              <div className="text-xs font-extrabold text-emerald-950 tabular-nums truncate mt-0.5">
                {formatBanglaTaka(c.totalSettledAllTime)}
              </div>
            </div>

            <div className="rounded-xl bg-slate-100/90 border border-slate-200/80 px-2 py-1.5 min-w-0">
              <div className="text-[10px] font-bold text-slate-600 truncate">মোট চার্জ</div>
              <div
                data-testid={`khata-charge-${c.courierId}`}
                className="text-xs font-extrabold text-slate-900 tabular-nums truncate mt-0.5"
              >
                {formatBanglaTaka(c.totalDeductionsAllTime)}
              </div>
            </div>
          </div>
        </div>

        {/* 4. পাওনার বয়স: Single Segmented Horizontal Bar + 3 Amount Labels */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-slate-700">পাওনার বয়স</div>

          <div
            className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex gap-0.5"
            aria-label="পাওনার বয়স"
          >
            {aging.hasAny && (
              <>
                {aging.pct0to3 > 0 && (
                  <div
                    className="h-full bg-[#0F766E] rounded-l-full min-w-[6px] transition-all duration-300"
                    style={{ width: `${aging.pct0to3}%` }}
                  />
                )}
                {aging.pct4to7 > 0 && (
                  <div
                    className="h-full bg-[#F2A007] min-w-[6px] transition-all duration-300"
                    style={{ width: `${aging.pct4to7}%` }}
                  />
                )}
                {aging.pct7Plus > 0 && (
                  <div
                    className="h-full bg-rose-500 rounded-r-full min-w-[6px] transition-all duration-300"
                    style={{ width: `${aging.pct7Plus}%` }}
                  />
                )}
              </>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-center">
            <div
              className={`rounded-lg px-1.5 py-1 border ${
                c.aging0to3Amount > 0
                  ? 'bg-teal-50/70 border-[#0F766E]/20 text-[#0F766E]'
                  : 'bg-slate-50/80 border-slate-200/60 text-slate-400'
              }`}
            >
              <div className="text-[10px] font-semibold">০–৩ দিন</div>
              <div className="text-[11px] font-extrabold tabular-nums">
                {formatBanglaTaka(c.aging0to3Amount)}
              </div>
            </div>

            <div
              className={`rounded-lg px-1.5 py-1 border ${
                c.aging4to7Amount > 0
                  ? 'bg-amber-50/80 border-amber-200/80 text-amber-900'
                  : 'bg-slate-50/80 border-slate-200/60 text-slate-400'
              }`}
            >
              <div className="text-[10px] font-semibold">৪–৭ দিন</div>
              <div className="text-[11px] font-extrabold tabular-nums">
                {formatBanglaTaka(c.aging4to7Amount)}
              </div>
            </div>

            <div
              className={`rounded-lg px-1.5 py-1 border ${
                aging.hasOverdue7Plus
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : 'bg-slate-50/80 border-slate-200/60 text-slate-400'
              }`}
            >
              <div className="text-[10px] font-semibold">৭+ দিন</div>
              <div className="text-[11px] font-extrabold tabular-nums">
                {formatBanglaTaka(c.aging7PlusAmount)}
              </div>
            </div>
          </div>
        </div>

        {/* 5. জোন রেট: Compact 3-Column Mini-Table (Locked by Default, Shared Delivery Source) */}
        <div className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-700">জোন রেট</span>
            {!isEditingRates && (
              <button
                type="button"
                data-testid={`khata-rate-edit-${c.courierId}`}
                onClick={() =>
                  onStartEditRates({
                    inside: insideRate,
                    sub: subRate,
                    outside: outsideRate,
                  })
                }
                className="min-h-[30px] px-2.5 rounded-lg border border-[#0F766E]/30 bg-white hover:bg-teal-50 text-[#0F766E] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Edit3 className="w-3 h-3" />
                <span>এডিট</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <div className="rounded-lg bg-white border border-slate-200/70 px-2 py-1.5 text-center min-w-0">
              <div className="text-[10px] font-semibold text-slate-500 truncate">ভেতরে</div>
              {isEditingRates && rateDraft ? (
                <input
                  type="number"
                  min={0}
                  aria-label="ভেতরে রেট"
                  value={rateDraft.inside}
                  onChange={(e) =>
                    onChangeRateDraft({
                      ...rateDraft,
                      inside: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full min-h-[34px] mt-1 px-1.5 py-1 rounded-md border border-[#0F766E]/40 bg-white text-center text-xs font-extrabold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
                />
              ) : (
                <div className="text-xs font-extrabold text-slate-900 tabular-nums select-none mt-0.5">
                  {formatBanglaTaka(insideRate)}
                </div>
              )}
            </div>

            <div className="rounded-lg bg-white border border-slate-200/70 px-2 py-1.5 text-center min-w-0">
              <div className="text-[10px] font-semibold text-slate-500 truncate">সাব-ঢাকা</div>
              {isEditingRates && rateDraft ? (
                <input
                  type="number"
                  min={0}
                  aria-label="সাব-ঢাকা রেট"
                  value={rateDraft.sub}
                  onChange={(e) =>
                    onChangeRateDraft({
                      ...rateDraft,
                      sub: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full min-h-[34px] mt-1 px-1.5 py-1 rounded-md border border-[#0F766E]/40 bg-white text-center text-xs font-extrabold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
                />
              ) : (
                <div className="text-xs font-extrabold text-slate-900 tabular-nums select-none mt-0.5">
                  {formatBanglaTaka(subRate)}
                </div>
              )}
            </div>

            <div className="rounded-lg bg-white border border-slate-200/70 px-2 py-1.5 text-center min-w-0">
              <div className="text-[10px] font-semibold text-slate-500 truncate">বাইরে</div>
              {isEditingRates && rateDraft ? (
                <input
                  type="number"
                  min={0}
                  aria-label="বাইরে রেট"
                  value={rateDraft.outside}
                  onChange={(e) =>
                    onChangeRateDraft({
                      ...rateDraft,
                      outside: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full min-h-[34px] mt-1 px-1.5 py-1 rounded-md border border-[#0F766E]/40 bg-white text-center text-xs font-extrabold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
                />
              ) : (
                <div className="text-xs font-extrabold text-slate-900 tabular-nums select-none mt-0.5">
                  {formatBanglaTaka(outsideRate)}
                </div>
              )}
            </div>
          </div>

          {isEditingRates && rateDraft && (
            <div className="flex items-center justify-end gap-1.5 pt-0.5">
              <button
                type="button"
                disabled={isSavingRates}
                onClick={onCancelEditRates}
                className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={isSavingRates}
                data-testid={`khata-rate-save-${c.courierId}`}
                onClick={onSaveRates}
                className="min-h-[36px] px-3.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {isSavingRates ? 'সেভ...' : 'সেভ'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 6. ACTION FOOTER (Pinned to bottom, identical order on every card, all >= 44px) */}
      <div className="mt-auto px-3.5 py-3 bg-[#FFF9EC]/70 border-t border-slate-200/80 grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={onToggleOpenKhata}
          className={`min-h-[44px] px-2 rounded-full text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
            isSelected
              ? 'bg-[#0B5B54] text-white shadow-sm ring-2 ring-[#0F766E]/25'
              : 'bg-[#0F766E] hover:bg-[#0D655E] text-white shadow-sm'
          }`}
        >
          <FolderOpen className="w-3.5 h-3.5 shrink-0" />
          <span>খাতা খুলুন</span>
        </button>

        <button
          type="button"
          disabled={!canSettle}
          data-testid={`khata-settle-${c.courierId}`}
          onClick={onOpenSettlement}
          className={`min-h-[44px] px-2 rounded-xl text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
            canSettle
              ? 'bg-[#F2A007] hover:bg-[#D98F06] text-slate-950 shadow-sm cursor-pointer'
              : 'bg-slate-100 text-slate-400 border border-slate-200/80 cursor-not-allowed'
          }`}
        >
          <Wallet className="w-3.5 h-3.5 shrink-0" />
          <span>আদায়</span>
        </button>

        <button
          type="button"
          onClick={onOpenInvoices}
          className="min-h-[44px] px-2 rounded-xl bg-white hover:bg-teal-50/70 text-slate-700 hover:text-[#0F766E] border border-slate-200/90 hover:border-[#0F766E]/40 text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap tabular-nums"
        >
          <FileText className="w-3.5 h-3.5 shrink-0" />
          <span>ইনভয়েস ({toBanglaDigits(invoiceCount)})</span>
        </button>
      </div>
    </article>
  );
};

export default CourierKhataCard;
