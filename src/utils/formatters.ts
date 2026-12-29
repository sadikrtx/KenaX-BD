export const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

/**
 * Canonical Bangla numeral formatter (0-9 -> ০-৯).
 * Preserves signs, decimals, commas, and surrounding text unchanged.
 */
export function toBanglaDigits(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return '০';
  return String(value).replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] ?? d);
}

/**
 * Canonical Bangla-to-ASCII digit normalizer (০-৯ -> 0-9).
 */
export function normalizeAsciiDigits(input: string): string {
  return String(input || '').replace(/[০-৯]/g, (ch) => {
    const idx = BANGLA_DIGITS.indexOf(ch as (typeof BANGLA_DIGITS)[number]);
    return idx >= 0 ? String(idx) : ch;
  });
}

/**
 * Canonical BDT currency formatter with Bangla digits (e.g. ৳১,২৫০).
 */
export function formatTakaBn(amount: number | string | null | undefined): string {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? Math.round(num) : 0;
  return `৳${toBanglaDigits(safe.toLocaleString('en-US'))}`;
}

/**
 * Language-aware BDT currency formatter with comma separators
 * (e.g. isBn=true -> ৳২,৯৯৭, isBn=false -> ৳2,997).
 */
export function formatTaka(
  amount: number | string | null | undefined,
  isBn: boolean = true
): string {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? Math.round(num) : 0;
  const formatted = safe.toLocaleString('en-US');
  return isBn ? `৳${toBanglaDigits(formatted)}` : `৳${formatted}`;
}

/**
 * Formats an ISO string, Date, or timestamp strictly in Asia/Dhaka (UTC+6).
 * Preserves already-formatted short clock strings (e.g. "09:04 PM") unchanged.
 */
export function formatDhakaTime(input?: string | number | Date | null): string {
  if (input === null || input === undefined || input === '') {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date());
  }
  if (typeof input === 'string' && /^\d{1,2}:\d{2}(\s?[AP]M)?$/i.test(input.trim())) {
    return input.trim();
  }
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) {
    return typeof input === 'string' ? input : '';
  }
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}
