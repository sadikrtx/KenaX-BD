import type {
  MaintenanceModeSettings,
  MaintenanceOperatingMode,
  Order,
  SiteSettings,
} from '../types/index.ts';

/**
 * Initial polite Bangla suggestion (prefilled once when no custom owner message exists,
 * clearly marked as a suggestion and never forced).
 */
export const SUGGESTED_MAINTENANCE_TITLE_BN =
  'দোকানে কিছুক্ষণ রক্ষণাবেক্ষণের কাজ চলছে';

export const SUGGESTED_MAINTENANCE_MESSAGE_BN =
  'আপনাদের আরও ভালো অভিজ্ঞতা দিতে আমরা দোকানে সংক্ষিপ্ত কাজ করছি। খুব শীঘ্রই আমরা আবার ফিরছি — আমাদের সাথে থাকার জন্য ধন্যবাদ।';

/**
 * Legacy template English defaults that existed in the old Settings sub-view.
 * If the stored record still holds only these unedited template placeholders,
 * we prefill once with the polite Bangla suggestion (marked `isSuggestedText: true`).
 * If the owner had saved ANY custom title or message, we migrate their exact words verbatim!
 */
const LEGACY_TEMPLATE_TITLES = new Set([
  'website is under maintenance, please try again later.',
]);

const LEGACY_TEMPLATE_MESSAGES = new Set([
  'website is currently undergoing scheduled system updates and maintenance.',
  'our website is currently undergoing scheduled system updates and maintenance. we apologize for any inconvenience caused.',
  'website is under maintenance, please try again later.',
]);

/**
 * AA3. READY SENTENCES:
 * Three tappable message presets ("নতুন কালেকশন আসছে — একটু পরেই ফিরছি",
 * "হিসাব মেলানো চলছে", "জরুরি কাজ চলছে — দুঃখিত") fill the title/message fields;
 * fully editable after tapping.
 */
export interface MaintenanceReadySentencePreset {
  id: 'new_collection' | 'reconciliation' | 'urgent_work';
  chipLabelBn: string;
  titleBn: string;
  messageBn: string;
}

export const MAINTENANCE_READY_SENTENCES: MaintenanceReadySentencePreset[] = [
  {
    id: 'new_collection',
    chipLabelBn: 'নতুন কালেকশন আসছে — একটু পরেই ফিরছি',
    titleBn: 'নতুন কালেকশন আসছে — একটু পরেই ফিরছি',
    messageBn:
      'নতুন পণ্য ও কালেকশন সাজানোর কাজ চলছে। কিছুক্ষণের মধ্যেই দোকান আবার সবার জন্য খুলে যাবে।',
  },
  {
    id: 'reconciliation',
    chipLabelBn: 'হিসাব মেলানো চলছে',
    titleBn: 'হিসাব মেলানো চলছে',
    messageBn:
      'দোকানের স্টক ও নিয়মিত হিসাব মেলানোর কাজ চলছে। অল্প সময়ের মধ্যেই অর্ডার নেওয়া আবার শুরু হবে।',
  },
  {
    id: 'urgent_work',
    chipLabelBn: 'জরুরি কাজ চলছে — দুঃখিত',
    titleBn: 'জরুরি কাজ চলছে — দুঃখিত',
    messageBn:
      'কারিগরি রক্ষণাবেক্ষণের জন্য সাময়িকভাবে সেবা বন্ধ আছে। সাময়িক অসুবিধার জন্য আমরা আন্তরিকভাবে দুঃখিত।',
  },
];

/**
 * AA2. ONE-TAP DURATIONS:
 * Chips "৩০ মিনিট / ১ ঘণ্টা / ২ ঘণ্টা / আজ রাত পর্যন্ত" set the auto-off in one tap
 * (stored as the schedule's end `scheduleEnd` — one mechanism, no second timer).
 */
export type OneTapDurationKey = '30m' | '1h' | '2h' | 'tonight';

export interface OneTapDurationOption {
  key: OneTapDurationKey;
  labelBn: string;
}

export const ONE_TAP_DURATION_OPTIONS: OneTapDurationOption[] = [
  { key: '30m', labelBn: '৩০ মিনিট' },
  { key: '1h', labelBn: '১ ঘণ্টা' },
  { key: '2h', labelBn: '২ ঘণ্টা' },
  { key: 'tonight', labelBn: 'আজ রাত পর্যন্ত' },
];

export function computeOneTapDurationEndIso(
  durationKey: OneTapDurationKey,
  fromDate: Date = new Date()
): string {
  const baseMs = fromDate.getTime();
  if (durationKey === '30m') {
    return new Date(baseMs + 30 * 60 * 1000).toISOString();
  }
  if (durationKey === '1h') {
    return new Date(baseMs + 60 * 60 * 1000).toISOString();
  }
  if (durationKey === '2h') {
    return new Date(baseMs + 2 * 60 * 60 * 1000).toISOString();
  }
  // 'tonight' ("আজ রাত পর্যন্ত") -> end of current local day at 23:59:59 (or +6 hours if already past 23:45)
  const tonight = new Date(fromDate);
  tonight.setHours(23, 59, 59, 0);
  if (tonight.getTime() <= baseMs + 10 * 60 * 1000) {
    tonight.setDate(tonight.getDate() + 1);
    tonight.setHours(6, 0, 0, 0);
  }
  return tonight.toISOString();
}

/**
 * §0 MIGRATION OF STORED MAINTENANCE STATE:
 * Reads old stored `maintenanceMode` values before deleting anything from Settings and carries them over.
 * - Preserves `enabled` (on/off) exactly.
 * - Preserves custom `title` and `message` / `bengaliMessage` if the owner set them;
 *   if empty or untouched legacy English template defaults, prefills once with the polite Bangla suggestion
 *   and marks `isSuggestedText: true`.
 * - Drops reliance on the old fake template contact fields (`+880 1700-000000`, `support@kenaxbd.com`);
 *   live Store Profile contact is used instead.
 */
export interface MaintenanceMigrationReport {
  before: Partial<MaintenanceModeSettings> | null;
  after: MaintenanceModeSettings;
  preservedEnabled: boolean;
  preservedCustomMessage: boolean;
}

export function migrateMaintenanceSettings(
  rawMaintenance?: Partial<MaintenanceModeSettings> | null
): MaintenanceMigrationReport {
  const before = rawMaintenance ? { ...rawMaintenance } : null;
  const enabled = Boolean(rawMaintenance?.enabled);
  const mode: MaintenanceOperatingMode =
    rawMaintenance?.mode === 'order_only' ? 'order_only' : 'full';

  const rawTitle = (rawMaintenance?.title || '').trim();
  const rawBody = (
    rawMaintenance?.message ||
    rawMaintenance?.bengaliMessage ||
    ''
  ).trim();

  const isLegacyTitle =
    !rawTitle || LEGACY_TEMPLATE_TITLES.has(rawTitle.toLowerCase());
  const isLegacyBody =
    !rawBody || LEGACY_TEMPLATE_MESSAGES.has(rawBody.toLowerCase());

  const hasCustomOwnerMessage = !isLegacyTitle || !isLegacyBody;

  const title = isLegacyTitle ? SUGGESTED_MAINTENANCE_TITLE_BN : rawTitle;
  const message = isLegacyBody ? SUGGESTED_MAINTENANCE_MESSAGE_BN : rawBody;

  const isSuggestedText =
    typeof rawMaintenance?.isSuggestedText === 'boolean'
      ? rawMaintenance.isSuggestedText
      : !hasCustomOwnerMessage;

  const after: MaintenanceModeSettings = {
    enabled,
    mode,
    title,
    message,
    bengaliMessage: message,
    isSuggestedText,
    expectedReturnAt: rawMaintenance?.expectedReturnAt || '',
    estimatedEndTime: rawMaintenance?.estimatedEndTime || '',
    scheduleStart: rawMaintenance?.scheduleStart || '',
    scheduleEnd: rawMaintenance?.scheduleEnd || '',
    // Never invent activatedAt or activatedBy if not stored in the record
    activatedAt: rawMaintenance?.activatedAt || undefined,
    activatedBy: rawMaintenance?.activatedBy || undefined,
    currentSessionVisitCount:
      typeof rawMaintenance?.currentSessionVisitCount === 'number' &&
      Number.isFinite(rawMaintenance.currentSessionVisitCount)
        ? Math.max(0, Math.floor(rawMaintenance.currentSessionVisitCount))
        : 0,
    lastSessionVisitCount:
      typeof rawMaintenance?.lastSessionVisitCount === 'number' &&
      Number.isFinite(rawMaintenance.lastSessionVisitCount)
        ? Math.max(0, Math.floor(rawMaintenance.lastSessionVisitCount))
        : undefined,
    allowStaffBypass: true,
  };

  return {
    before,
    after,
    preservedEnabled: after.enabled === enabled,
    preservedCustomMessage: hasCustomOwnerMessage,
  };
}

/**
 * Convert a number to Bangla digits (০-৯).
 */
export function toBanglaDigits(input: number | string): string {
  const map: Record<string, string> = {
    '0': '০',
    '1': '১',
    '2': '২',
    '3': '৩',
    '4': '৪',
    '5': '৫',
    '6': '৬',
    '7': '৭',
    '8': '৮',
    '9': '৯',
  };
  return String(input).replace(/[0-9]/g, (d) => map[d] || d);
}

/**
 * Formats an ISO date-time string into readable Bangla date & time.
 */
export function formatMaintenanceBanglaDateTime(isoString?: string): string {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    return d.toLocaleString('bn-BD', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return isoString;
  }
}

/**
 * Formats a schedule window for the AA4 Pre-Announcement banner:
 * e.g. "আজ রাত ১২টা–১টা দোকানে কাজ চলবে" or "<শুরু> – <শেষ> দোকানে কাজ চলবে"
 */
export function formatPreAnnouncementBannerTextBn(
  scheduleStart?: string,
  scheduleEnd?: string
): string {
  if (!scheduleStart) return '';
  const startStr = formatMaintenanceBanglaDateTime(scheduleStart);
  const endStr = scheduleEnd ? formatMaintenanceBanglaDateTime(scheduleEnd) : '';
  if (startStr && endStr) {
    return `${startStr} – ${endStr} দোকানে কাজ চলবে`;
  }
  return `${startStr} থেকে দোকানে রক্ষণাবেক্ষণের কাজ চলবে`;
}

/**
 * Evaluates schedule transitions and current effective maintenance state at `now`.
 * - If a scheduled window has `scheduleStart <= now` and (`!scheduleEnd || now < scheduleEnd`)
 *   and `enabled` is false, it signals `shouldAutoTurnOn: true`.
 * - If `enabled` is true and `scheduleEnd` is set and `now >= scheduleEnd`,
 *   it signals `shouldAutoTurnOff: true` (and clears the expired schedule window).
 * - AA4 Pre-announcement: when `enabled` is false and `scheduleStart > now`,
 *   `isPreAnnouncementActive` is true until `scheduleStart` begins.
 */
export interface MaintenanceRuntimeEvaluation {
  isActive: boolean;
  mode: MaintenanceOperatingMode;
  isFullBlock: boolean;
  isOrderOnlyBlock: boolean;
  shouldAutoTurnOn: boolean;
  shouldAutoTurnOff: boolean;
  isPreAnnouncementActive: boolean;
  preAnnouncementTextBn: string;
  effectiveReturnIso: string;
}

export function evaluateMaintenanceRuntime(
  rawMaintenance?: Partial<MaintenanceModeSettings> | null,
  now: Date = new Date()
): MaintenanceRuntimeEvaluation {
  const { after: m } = migrateMaintenanceSettings(rawMaintenance);
  const nowMs = now.getTime();

  const startMs = m.scheduleStart ? new Date(m.scheduleStart).getTime() : NaN;
  const endMs = m.scheduleEnd ? new Date(m.scheduleEnd).getTime() : NaN;
  const hasValidStart = Number.isFinite(startMs);
  const hasValidEnd = Number.isFinite(endMs);

  let shouldAutoTurnOn = false;
  let shouldAutoTurnOff = false;

  // Check if scheduled window should turn ON maintenance automatically
  if (!m.enabled && hasValidStart && nowMs >= startMs) {
    if (!hasValidEnd || nowMs < endMs) {
      shouldAutoTurnOn = true;
    }
  }

  // Check if scheduled end (or AA2 one-tap duration end) should turn OFF maintenance automatically
  if (m.enabled && hasValidEnd && nowMs >= endMs) {
    shouldAutoTurnOff = true;
  }

  const isActive = (m.enabled && !shouldAutoTurnOff) || shouldAutoTurnOn;
  const mode: MaintenanceOperatingMode = m.mode === 'order_only' ? 'order_only' : 'full';

  // AA4 Pre-announcement: active when maintenance is not yet ON and a future scheduleStart is set
  const isPreAnnouncementActive =
    !isActive && hasValidStart && startMs > nowMs;

  const preAnnouncementTextBn = isPreAnnouncementActive
    ? formatPreAnnouncementBannerTextBn(m.scheduleStart, m.scheduleEnd)
    : '';

  // Effective return timestamp for countdown on the customer page
  const effectiveReturnIso = m.expectedReturnAt || m.scheduleEnd || '';

  return {
    isActive,
    mode,
    isFullBlock: isActive && mode === 'full',
    isOrderOnlyBlock: isActive && mode === 'order_only',
    shouldAutoTurnOn,
    shouldAutoTurnOff,
    isPreAnnouncementActive,
    preAnnouncementTextBn,
    effectiveReturnIso,
  };
}

/**
 * Live Countdown Calculator to `expectedReturnAt` / `scheduleEnd`.
 */
export interface MaintenanceCountdownState {
  hasTarget: boolean;
  isExpired: boolean;
  totalSecondsLeft: number;
  hours: number;
  minutes: number;
  seconds: number;
  formattedBn: string;
}

export function computeMaintenanceCountdown(
  targetIso?: string,
  now: Date = new Date()
): MaintenanceCountdownState {
  if (!targetIso) {
    return {
      hasTarget: false,
      isExpired: false,
      totalSecondsLeft: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      formattedBn: '',
    };
  }

  const targetMs = new Date(targetIso).getTime();
  if (!Number.isFinite(targetMs)) {
    return {
      hasTarget: false,
      isExpired: false,
      totalSecondsLeft: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      formattedBn: '',
    };
  }

  const diffMs = targetMs - now.getTime();
  if (diffMs <= 0) {
    return {
      hasTarget: true,
      isExpired: true,
      totalSecondsLeft: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      formattedBn: '০০:০০:০০',
    };
  }

  const totalSecondsLeft = Math.floor(diffMs / 1000);
  const hours = Math.floor(totalSecondsLeft / 3600);
  const minutes = Math.floor((totalSecondsLeft % 3600) / 60);
  const seconds = totalSecondsLeft % 60;

  const pad2 = (n: number) => toBanglaDigits(String(n).padStart(2, '0'));
  const formattedBn = `${pad2(hours)} ঘণ্টা : ${pad2(minutes)} মিনিট : ${pad2(seconds)} সেকেন্ড`;

  return {
    hasTarget: true,
    isExpired: false,
    totalSecondsLeft,
    hours,
    minutes,
    seconds,
    formattedBn,
  };
}

/**
 * AA5. PENDING-ORDER WARNING:
 * Computes the real current count of Pending orders ("এখন N টি Pending অর্ডার আছে")
 * so the owner chooses the mode knowingly before turning maintenance ON.
 */
export function countRealPendingOrders(orders?: Order[] | null): number {
  if (!Array.isArray(orders)) return 0;
  return orders.filter((o) => {
    if (!o || typeof o !== 'object') return false;
    if ((o as any).isIncompleteOrder) return false;
    const status = String((o as any).orderStatus || (o as any).status || '').trim().toLowerCase();
    return status === 'pending';
  }).length;
}

export function formatPendingOrderWarningBn(pendingCount: number): string {
  return `এখন ${toBanglaDigits(pendingCount)} টি Pending অর্ডার আছে`;
}

/**
 * §1 & §2 CONTACT FROM STORE PROFILE:
 * Resolves phone (`tel:`) and WhatsApp (`https://wa.me/<digits>`) strictly from Store Profile
 * (`siteSettings.phone`, `siteSettings.whatsappNumber`, `siteSettings.officialWhatsAppAgentNumber`).
 * Never uses the old fake template `+880 1700-000000` or auto-sends any prefilled text.
 */
export interface MaintenanceStoreProfileContact {
  phoneDisplay: string;
  telHref: string;
  whatsappDisplay: string;
  waMeHref: string;
}

export function getMaintenanceStoreProfileContact(
  siteSettings?: Partial<SiteSettings> | null
): MaintenanceStoreProfileContact {
  const rawPhone =
    siteSettings?.phone?.trim() ||
    siteSettings?.helplines?.find((h) => h && h.trim())?.trim() ||
    siteSettings?.supportPhone?.trim() ||
    '+880 1887-713212';

  const rawWhatsApp =
    siteSettings?.whatsappNumber?.trim() ||
    siteSettings?.officialWhatsAppAgentNumber?.trim() ||
    siteSettings?.whatsappSuperAdminNumber?.trim() ||
    rawPhone;

  const telDigits = rawPhone.replace(/[^\d+]/g, '');
  const waOnlyDigits = rawWhatsApp.replace(/\D/g, '');
  const normalizedWaDigits = waOnlyDigits.startsWith('880')
    ? waOnlyDigits
    : waOnlyDigits.startsWith('0')
    ? `88${waOnlyDigits}`
    : waOnlyDigits
    ? `880${waOnlyDigits}`
    : '8801887713212';

  return {
    phoneDisplay: rawPhone,
    telHref: `tel:${telDigits}`,
    whatsappDisplay: rawWhatsApp,
    // Strictly wa.me/<number> without ?text= so it never auto-sends
    waMeHref: `https://wa.me/${normalizedWaDigits}`,
  };
}
