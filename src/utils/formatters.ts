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

const CLOCK_OFFSET_STORAGE_KEY = 'kenax_server_clock_offset_ms_v1';
let inMemoryServerClockOffsetMs: number | null = null;
let inMemoryClockCalibrated = false;

function loadStoredClockOffsetMs(): number {
  if (inMemoryServerClockOffsetMs !== null) return inMemoryServerClockOffsetMs;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage?.getItem(CLOCK_OFFSET_STORAGE_KEY);
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && Math.abs(parsed) <= 24 * 3600_000) {
          inMemoryServerClockOffsetMs = parsed;
          if (Math.abs(parsed) >= 10_000) {
            inMemoryClockCalibrated = true;
          }
          return parsed;
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }
  inMemoryServerClockOffsetMs = 0;
  return 0;
}

/**
 * Calibrates the client clock against an authoritative server UTC timestamp
 * (e.g. HTTP Date header, JSON `serverTime`, or `/api/health` timestamp).
 * Eliminates client-clock skew (such as a -52 min local PC clock) while leaving
 * accurate (<10s) clocks untouched.
 */
export function calibrateServerClock(serverTimeInput?: string | number | Date | null): number {
  if (serverTimeInput === null || serverTimeInput === undefined || serverTimeInput === '') {
    return loadStoredClockOffsetMs();
  }
  const serverMs =
    serverTimeInput instanceof Date
      ? serverTimeInput.getTime()
      : typeof serverTimeInput === 'number'
        ? serverTimeInput
        : Date.parse(String(serverTimeInput));
  if (!Number.isFinite(serverMs) || serverMs <= 0) {
    return loadStoredClockOffsetMs();
  }
  const delta = serverMs - Date.now();
  if (Math.abs(delta) > 24 * 3600_000) {
    return loadStoredClockOffsetMs();
  }
  const nextOffset = Math.abs(delta) >= 10_000 ? delta : 0;
  inMemoryServerClockOffsetMs = nextOffset;
  inMemoryClockCalibrated = true;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage?.setItem(CLOCK_OFFSET_STORAGE_KEY, String(Math.round(nextOffset)));
    } catch {
      // Ignore storage quota/access errors
    }
  }
  return nextOffset;
}

export function hasServerClockCalibrated(): boolean {
  loadStoredClockOffsetMs();
  return inMemoryClockCalibrated;
}

export function getServerClockOffsetMs(): number {
  return loadStoredClockOffsetMs();
}

export function resetServerClockOffset(): void {
  inMemoryServerClockOffsetMs = 0;
  inMemoryClockCalibrated = false;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage?.removeItem(CLOCK_OFFSET_STORAGE_KEY);
    } catch {}
  }
}

export function getCalibratedNowMs(): number {
  return Date.now() + loadStoredClockOffsetMs();
}

export function getCalibratedNowIso(): string {
  return new Date(getCalibratedNowMs()).toISOString();
}

/**
 * Formats an ISO string, Date, or timestamp strictly in Asia/Dhaka (UTC+6).
 * Preserves already-formatted short clock strings (e.g. "09:04 PM") unchanged.
 * Uses server-calibrated current time when called with no timestamp.
 */
export function formatDhakaTime(input?: string | number | Date | null): string {
  if (input === null || input === undefined || input === '') {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(getCalibratedNowMs()));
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
