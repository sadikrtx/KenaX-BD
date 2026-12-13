export const DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC = 30;
export const MIN_CATEGORY_AUTO_MOVE_DURATION_SEC = 8;
export const MAX_CATEGORY_AUTO_MOVE_DURATION_SEC = 120;

export interface CategoryAutoMovePreset {
  id: 'fast' | 'medium' | 'slow' | 'very_slow';
  durationSec: number;
  labelBn: string;
  labelEn: string;
}

export const CATEGORY_AUTO_MOVE_PRESETS: CategoryAutoMovePreset[] = [
  { id: 'fast', durationSec: 15, labelBn: 'দ্রুত', labelEn: 'Fast' },
  { id: 'medium', durationSec: 30, labelBn: 'মাঝারি', labelEn: 'Medium' },
  { id: 'slow', durationSec: 60, labelBn: 'ধীর', labelEn: 'Slow' },
  { id: 'very_slow', durationSec: 90, labelBn: 'খুব ধীর', labelEn: 'Very Slow' },
];

/**
 * Normalizes the storefront category auto-move cycle duration (in seconds).
 * Higher values = slower, gentler horizontal motion across one full category set.
 */
export function normalizeCategoryAutoMoveDuration(value: unknown): number {
  if (
    value === null ||
    value === undefined ||
    typeof value === 'boolean' ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    return DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC;
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC;
  const rounded = Math.round(num);
  return Math.min(
    MAX_CATEGORY_AUTO_MOVE_DURATION_SEC,
    Math.max(MIN_CATEGORY_AUTO_MOVE_DURATION_SEC, rounded)
  );
}

/**
 * Computes pixel displacement for a frame delta so one full set completes in `durationSec` seconds.
 */
export function computeAutoMoveStepPx(
  singleSetWidthPx: number,
  durationSec: number,
  deltaMs: number
): number {
  if (!Number.isFinite(singleSetWidthPx) || singleSetWidthPx <= 0) return 0;
  if (!Number.isFinite(deltaMs) || deltaMs <= 0) return 0;
  const safeDuration = normalizeCategoryAutoMoveDuration(durationSec);
  const clampedDeltaMs = Math.min(deltaMs, 100);
  return (singleSetWidthPx / (safeDuration * 1000)) * clampedDeltaMs;
}
