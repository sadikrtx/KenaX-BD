import { CourierAccountSummary } from './deliveryZoneHelper';

import { toBanglaDigits as _toBanglaDigits } from './formatters.ts';

/**
 * Converts all ASCII digits (0-9) in a number or string to Bangla digits (০-৯).
 */
export function toBanglaDigits(value: number | string): string {
  return _toBanglaDigits(value);
}

/**
 * Formats a non-negative or integer number with standard grouping and Bangla digits.
 */
export function formatBanglaNumber(value: number): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const abs = Math.abs(safe);
  const grouped = abs.toLocaleString('en-BD');
  const bn = toBanglaDigits(grouped);
  return safe < 0 ? `-${bn}` : bn;
}

/**
 * Formats a currency figure in Taka using Bangla digits (e.g. `৳০`, `৳১,২৫০`).
 * Zero NEVER gets a minus sign (`-৳০` is impossible).
 */
export function formatBanglaTaka(amount: number, opts?: { signedDeduction?: boolean }): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  if (safe === 0) {
    return '৳০';
  }
  const absFormatted = toBanglaDigits(Math.abs(safe).toLocaleString('en-BD'));
  if (opts?.signedDeduction && safe > 0) {
    return `-৳${absFormatted}`;
  }
  return safe < 0 ? `-৳${absFormatted}` : `৳${absFormatted}`;
}

export interface CourierBrandTheme {
  monogram: string;
  brandColor: string;
  softBg: string;
  softBorder: string;
}

const KNOWN_COURIER_BRANDS: Record<string, CourierBrandTheme> = {
  steadfast: {
    monogram: 'SF',
    brandColor: '#009E7E',
    softBg: 'rgba(0, 158, 126, 0.12)',
    softBorder: 'rgba(0, 158, 126, 0.24)',
  },
  pathao: {
    monogram: 'PA',
    brandColor: '#D9264B',
    softBg: 'rgba(217, 38, 75, 0.11)',
    softBorder: 'rgba(217, 38, 75, 0.24)',
  },
  redx: {
    monogram: 'RX',
    brandColor: '#DC2626',
    softBg: 'rgba(220, 38, 38, 0.11)',
    softBorder: 'rgba(220, 38, 38, 0.24)',
  },
  carrybee: {
    monogram: 'CB',
    brandColor: '#D97706',
    softBg: 'rgba(217, 119, 6, 0.12)',
    softBorder: 'rgba(217, 119, 6, 0.26)',
  },
};

export function getCourierBrandTheme(courierId: string, courierName: string): CourierBrandTheme {
  const key = String(courierId || '').trim().toLowerCase();
  if (KNOWN_COURIER_BRANDS[key]) {
    return KNOWN_COURIER_BRANDS[key];
  }
  const cleanName = String(courierName || 'CR').trim();
  const words = cleanName.split(/\s+/).filter(Boolean);
  const monogram =
    words.length >= 2
      ? `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase()
      : cleanName.slice(0, 2).toUpperCase() || 'CR';
  return {
    monogram,
    brandColor: '#0F766E',
    softBg: 'rgba(15, 118, 110, 0.12)',
    softBorder: 'rgba(15, 118, 110, 0.24)',
  };
}

export interface CourierSuccessDisplay {
  hasCompletedParcels: boolean;
  percent: number | null;
  labelText: string; // e.g. '৯২%' or '—'
}

/**
 * Computes the সাফল্য display state.
 * If the courier has NO completed parcels (delivered + returned + failed === 0)
 * or `successRatePercent === null`, returns `—` (NEVER `০%`).
 */
export function getCourierSuccessDisplay(
  c: Pick<CourierAccountSummary, 'deliveredCount' | 'returnedCount' | 'cancelledCount' | 'successRatePercent'>
): CourierSuccessDisplay {
  const completedCount =
    Math.max(0, Number(c.deliveredCount || 0)) +
    Math.max(0, Number(c.returnedCount || 0)) +
    Math.max(0, Number(c.cancelledCount || 0));

  if (completedCount === 0 || c.successRatePercent === null || !Number.isFinite(c.successRatePercent)) {
    return {
      hasCompletedParcels: false,
      percent: null,
      labelText: '—',
    };
  }

  const clamped = Math.max(0, Math.min(100, Math.round(c.successRatePercent)));
  return {
    hasCompletedParcels: true,
    percent: clamped,
    labelText: `${toBanglaDigits(clamped)}%`,
  };
}

export interface CourierRatingDisplay {
  hasDeliveries: boolean;
  rating: number;
  labelText: string;
}

/**
 * Returns courier rating display. Before any delivery has ever been made
 * (deliveredCount === 0), returns "এখনো ডেলিভারি হয়নি" instead of "5/5".
 */
export function getCourierRatingDisplay(
  c: Pick<CourierAccountSummary, 'deliveredCount' | 'profile'>
): CourierRatingDisplay {
  const delivered = Math.max(0, Number(c.deliveredCount || 0));
  if (delivered === 0) {
    return {
      hasDeliveries: false,
      rating: 0,
      labelText: 'এখনো ডেলিভারি হয়নি',
    };
  }
  const rating = Math.max(1, Math.min(5, Math.round(Number(c.profile?.starRating || 5))));
  return {
    hasDeliveries: true,
    rating,
    labelText: `${toBanglaDigits(rating)}/৫`,
  };
}

export interface AgingSegmentWidths {
  total: number;
  hasAny: boolean;
  pct0to3: number;
  pct4to7: number;
  pct7Plus: number;
  hasOverdue7Plus: boolean;
}

/**
 * Calculates proportional horizontal bar widths for the 3 aging buckets
 * (`০–৩ দিন`, `৪–৭ দিন`, `৭+ দিন`). All-zero returns `hasAny: false` and 0% widths.
 */
export function computeAgingBarSegments(
  aging0to3Amount: number,
  aging4to7Amount: number,
  aging7PlusAmount: number
): AgingSegmentWidths {
  const a0 = Math.max(0, Number(aging0to3Amount || 0));
  const a4 = Math.max(0, Number(aging4to7Amount || 0));
  const a7 = Math.max(0, Number(aging7PlusAmount || 0));
  const total = a0 + a4 + a7;

  if (total <= 0) {
    return {
      total: 0,
      hasAny: false,
      pct0to3: 0,
      pct4to7: 0,
      pct7Plus: 0,
      hasOverdue7Plus: false,
    };
  }

  return {
    total,
    hasAny: true,
    pct0to3: Number(((a0 / total) * 100).toFixed(2)),
    pct4to7: Number(((a4 / total) * 100).toFixed(2)),
    pct7Plus: Number(((a7 / total) * 100).toFixed(2)),
    hasOverdue7Plus: a7 > 0,
  };
}

/**
 * Determines whether the Marigold `আদায়` button on a courier card should be active.
 * Active when `পাওনা > ০` (or net receivable > 0), muted & disabled when `পাওনা = ৳০`.
 */
export function isCourierSettlementActionActive(
  c: Pick<CourierAccountSummary, 'grossHeldUnsettled' | 'netReceivableNow'>
): boolean {
  return Number(c.grossHeldUnsettled || 0) > 0 || Number(c.netReceivableNow || 0) > 0;
}
