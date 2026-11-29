import type { SiteSettings } from '../types/index.ts';

export const AUTHORIZED_STORE_PROFILE_DEFAULTS = {
  siteNameBn: 'কেনা এক্স বিডি',
  siteNameEn: 'KenaX BD',
  siteName: 'KenaX BD',
  tagline: 'Your Need, Our Promise.',
  phone: '+880 1887-713212',
  primaryPhoneLabel: 'call' as const,
  secondaryPhone: '',
  secondaryPhoneLabel: 'whatsapp' as const,
  whatsappNumber: '01887713212',
  email: 'kenaxbd@gmail.com',
  address: 'Tangail, Bangladesh',
  supportHours: 'সকাল ৯টা – রাত ১০টা',
  announcementBarEnabled: true,
  announcementBarText: 'সারা বাংলাদেশে দ্রুত ক্যাশ অন ডেলিভারি | হটলাইন: +880 1887-713212',
  announcementBarStyle: 'normal' as const,
  footerAboutLine:
    'সারা বাংলাদেশে ৬৪ জেলায় দ্রুত ক্যাশ অন ডেলিভারিতে মানসম্মত ফ্যাশন ও লাইফস্টাইল পণ্য।',
  footerShowBkash: true,
  footerShowNagad: true,
  footerShowCod: true,
  tradeLicenceNumber: '',
  showQrContactCard: false,
};

export type DayOfWeekKey =
  | 'saturday'
  | 'sunday'
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday';

export interface StoreDayHours {
  day: DayOfWeekKey;
  labelBn: string;
  labelEn: string;
  isOpen: boolean;
  openTime: string; // "09:00"
  closeTime: string; // "22:00"
}

export const DEFAULT_WEEKLY_HOURS: StoreDayHours[] = [
  { day: 'saturday', labelBn: 'শনিবার', labelEn: 'Saturday', isOpen: true, openTime: '09:00', closeTime: '22:00' },
  { day: 'sunday', labelBn: 'রবিবার', labelEn: 'Sunday', isOpen: true, openTime: '09:00', closeTime: '22:00' },
  { day: 'monday', labelBn: 'সোমবার', labelEn: 'Monday', isOpen: true, openTime: '09:00', closeTime: '22:00' },
  { day: 'tuesday', labelBn: 'মঙ্গলবার', labelEn: 'Tuesday', isOpen: true, openTime: '09:00', closeTime: '22:00' },
  { day: 'wednesday', labelBn: 'বুধবার', labelEn: 'Wednesday', isOpen: true, openTime: '09:00', closeTime: '22:00' },
  { day: 'thursday', labelBn: 'বৃহস্পতিবার', labelEn: 'Thursday', isOpen: true, openTime: '09:00', closeTime: '22:00' },
  { day: 'friday', labelBn: 'শুক্রবার', labelEn: 'Friday', isOpen: true, openTime: '09:00', closeTime: '22:00' },
];

export interface StoreProfileSnapshot {
  siteNameBn: string;
  siteNameEn: string;
  tagline: string;
  announcementBarEnabled: boolean;
  announcementBarText: string;
  announcementBarStyle: 'normal' | 'urgent';
  announcementStartAt: string;
  announcementEndAt: string;
  customLogo: string;
  customDarkLogo: string;
  faviconUrl: string;
  shareImageUrl: string;
  phone: string;
  primaryPhoneLabel: 'call' | 'whatsapp';
  secondaryPhone: string;
  secondaryPhoneLabel: 'call' | 'whatsapp';
  whatsappNumber: string;
  email: string;
  extraEmails: string[];
  address: string;
  facebookUrl: string;
  messengerLink: string;
  youtubeUrl: string;
  tiktokUrl: string;
  instagramUrl: string;
  supportHours: string;
  weeklyHours: StoreDayHours[];
  footerAboutLine: string;
  footerShowBkash: boolean;
  footerShowNagad: boolean;
  footerShowCod: boolean;
  tradeLicenceNumber: string;
  showQrContactCard: boolean;
}

const FAKE_TEMPLATE_PHONES = ['1700-123456', '1700123456', '1911-987654', '1911987654', '1700-000000', '1700000000'];
const FAKE_TEMPLATE_EMAILS = ['support@kenaxbd.com', 'sales@kenaxbd.com'];
const FAKE_TEMPLATE_ADDRESS_PATTERNS = ['road 27, dhanmondi', 'house 45, road 27', 'house 12, road 27'];

export function isFakeTemplatePhone(val?: string | null): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  return FAKE_TEMPLATE_PHONES.some((p) => trimmed.includes(p));
}

export function isFakeTemplateEmail(val?: string | null): boolean {
  if (!val) return false;
  const lower = val.trim().toLowerCase();
  return FAKE_TEMPLATE_EMAILS.includes(lower);
}

export function isFakeTemplateAddress(val?: string | null): boolean {
  if (!val) return false;
  const lower = val.trim().toLowerCase();
  return FAKE_TEMPLATE_ADDRESS_PATTERNS.some((p) => lower.includes(p));
}

/**
 * §3 Cleans any legacy fake template contact values on a SiteSettings record
 * and replaces them with the owner-authorized KenaX BD contact values.
 */
export function sanitizeAuthorizedStoreIdentity<T extends Partial<SiteSettings>>(raw: T): T {
  const next = { ...raw };

  if (!next.phone || isFakeTemplatePhone(next.phone)) {
    next.phone = AUTHORIZED_STORE_PROFILE_DEFAULTS.phone;
  }

  if (next.secondaryPhone && isFakeTemplatePhone(next.secondaryPhone)) {
    next.secondaryPhone = '';
  }

  if (!next.email || isFakeTemplateEmail(next.email)) {
    next.email = AUTHORIZED_STORE_PROFILE_DEFAULTS.email;
  }

  if (!next.address || isFakeTemplateAddress(next.address)) {
    next.address = AUTHORIZED_STORE_PROFILE_DEFAULTS.address;
  }

  if (next.experienceCenterAddress && isFakeTemplateAddress(next.experienceCenterAddress)) {
    next.experienceCenterAddress = AUTHORIZED_STORE_PROFILE_DEFAULTS.address;
  }

  if (
    !next.whatsappNumber ||
    isFakeTemplatePhone(next.whatsappNumber) ||
    next.whatsappNumber.trim() === '01719143897'
  ) {
    next.whatsappNumber = AUTHORIZED_STORE_PROFILE_DEFAULTS.whatsappNumber;
  }

  if (
    !next.officialWhatsAppAgentNumber ||
    isFakeTemplatePhone(next.officialWhatsAppAgentNumber) ||
    next.officialWhatsAppAgentNumber.trim() === '01719143897'
  ) {
    next.officialWhatsAppAgentNumber = next.whatsappNumber || AUTHORIZED_STORE_PROFILE_DEFAULTS.whatsappNumber;
  }

  if (Array.isArray(next.helplines)) {
    const cleanedHelplines = next.helplines.filter((h) => h && !isFakeTemplatePhone(h));
    next.helplines = cleanedHelplines.length > 0 ? cleanedHelplines : [next.phone];
  }

  if (Array.isArray(next.officialEmails)) {
    const cleanedEmails = next.officialEmails.filter((e) => e && !isFakeTemplateEmail(e));
    next.officialEmails = cleanedEmails.length > 0 ? cleanedEmails : [next.email];
  }

  if (next.announcementBarText) {
    if (isFakeTemplatePhone(next.announcementBarText)) {
      next.announcementBarText = next.announcementBarText
        .replace(/\+?880\s*1700-?000000/g, AUTHORIZED_STORE_PROFILE_DEFAULTS.phone)
        .replace(/\+?880\s*1700-?123456/g, AUTHORIZED_STORE_PROFILE_DEFAULTS.phone)
        .replace(/\+?880\s*1911-?987654/g, AUTHORIZED_STORE_PROFILE_DEFAULTS.phone);
    }
    if (isFakeTemplateAddress(next.announcementBarText)) {
      next.announcementBarText = next.announcementBarText
        .replace(/House\s*\d+,\s*Road\s*27,\s*Dhanmondi(?:,\s*Dhaka)?/gi, AUTHORIZED_STORE_PROFILE_DEFAULTS.address);
    }
  }

  if (next.emailFooterHotline && isFakeTemplatePhone(next.emailFooterHotline)) {
    next.emailFooterHotline = AUTHORIZED_STORE_PROFILE_DEFAULTS.phone;
  }
  if (next.emailFooterEmail && isFakeTemplateEmail(next.emailFooterEmail)) {
    next.emailFooterEmail = AUTHORIZED_STORE_PROFILE_DEFAULTS.email;
  }
  if (next.emailFooterAddress && isFakeTemplateAddress(next.emailFooterAddress)) {
    next.emailFooterAddress = AUTHORIZED_STORE_PROFILE_DEFAULTS.address;
  }

  return next;
}

/**
 * §2 BD Phone Validation:
 * Accepts 01XXXXXXXXX (11 digits, 013–019) or +880 1XXX-XXXXXX / 8801XXXXXXXXX.
 * Returns normalized 11-digit local string ("01887713212") and international digits ("8801887713212").
 */
export function validateStoreBDPhone(
  rawPhone?: string | null,
  required = false
): {
  valid: boolean;
  localDigits: string;
  intlDigits: string;
  formattedDisplay: string;
  errorBn?: string;
} {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) {
    if (required) {
      return {
        valid: false,
        localDigits: '',
        intlDigits: '',
        formattedDisplay: '',
        errorBn: 'ফোন নম্বর ফাঁকা রাখা যাবে না। সঠিক ১১ সংখ্যার বাংলাদেশী নম্বর দিন (যেমন: 01887713212)।',
      };
    }
    return { valid: true, localDigits: '', intlDigits: '', formattedDisplay: '' };
  }

  // Convert Bangla digits to ASCII if typed in Bangla
  const ascii = trimmed.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
  // Reject letters or unexpected characters
  if (/[^0-9+\-\s()]/.test(ascii)) {
    return {
      valid: false,
      localDigits: '',
      intlDigits: '',
      formattedDisplay: trimmed,
      errorBn: 'সঠিক বাংলাদেশী মোবাইল নম্বর দিন (০১ দিয়ে শুরু ১১ সংখ্যা, যেমন: 01887713212)।',
    };
  }

  let digits = ascii.replace(/\D/g, '');
  if (digits.startsWith('880') && digits.length === 13) {
    digits = '0' + digits.slice(3);
  }

  if (!/^01[3-9]\d{8}$/.test(digits)) {
    return {
      valid: false,
      localDigits: digits,
      intlDigits: digits ? `88${digits}` : '',
      formattedDisplay: trimmed,
      errorBn: 'সঠিক বাংলাদেশী মোবাইল নম্বর দিন (০১৩–০১৯ দিয়ে শুরু ১১ সংখ্যা, যেমন: 01887713212)।',
    };
  }

  const intlDigits = `88${digits}`;
  const formattedDisplay = `+880 ${digits.slice(1, 5)}-${digits.slice(5)}`;
  return {
    valid: true,
    localDigits: digits,
    intlDigits,
    formattedDisplay,
  };
}

/**
 * §2 Generates the clean https://wa.me/8801XXXXXXXXX link from a BD phone or WhatsApp number.
 */
export function buildStoreWaMeLink(rawNumber?: string | null, prefilledText?: string): string {
  const check = validateStoreBDPhone(rawNumber, false);
  if (!check.valid || !check.intlDigits) {
    // Fallback if non-standard digits exist
    const rawDigits = String(rawNumber || '').replace(/\D/g, '');
    if (rawDigits.length < 10) return '';
    const norm = rawDigits.startsWith('88')
      ? rawDigits
      : rawDigits.startsWith('0')
      ? `88${rawDigits}`
      : `880${rawDigits}`;
    return prefilledText
      ? `https://wa.me/${norm}?text=${encodeURIComponent(prefilledText)}`
      : `https://wa.me/${norm}`;
  }
  return prefilledText
    ? `https://wa.me/${check.intlDigits}?text=${encodeURIComponent(prefilledText)}`
    : `https://wa.me/${check.intlDigits}`;
}

/**
 * §2 Email Validation
 */
export function validateStoreEmail(
  rawEmail?: string | null,
  required = false
): { valid: boolean; cleaned: string; errorBn?: string } {
  const trimmed = String(rawEmail || '').trim();
  if (!trimmed) {
    if (required) {
      return {
        valid: false,
        cleaned: '',
        errorBn: 'ইমেইল ঠিকানা ফাঁকা রাখা যাবে না।',
      };
    }
    return { valid: true, cleaned: '' };
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!emailRegex.test(trimmed)) {
    return {
      valid: false,
      cleaned: trimmed,
      errorBn: 'সঠিক ইমেইল ঠিকানা দিন (যেমন: kenaxbd@gmail.com)।',
    };
  }
  return { valid: true, cleaned: trimmed };
}

export type SocialFieldKey = 'facebook' | 'messenger' | 'youtube' | 'tiktok' | 'instagram';
export type SocialPlatformKey = SocialFieldKey;

const SOCIAL_PLATFORM_CONFIG: Record<
  SocialFieldKey,
  {
    labelBn: string;
    allowedHosts: string[];
    buildFromHandle: (handle: string) => string;
  }
> = {
  facebook: {
    labelBn: 'Facebook Page',
    allowedHosts: ['facebook.com', 'www.facebook.com', 'fb.com', 'www.fb.com', 'm.facebook.com'],
    buildFromHandle: (h) => `https://www.facebook.com/${h.replace(/^@/, '')}`,
  },
  messenger: {
    labelBn: 'Messenger',
    allowedHosts: ['m.me', 'www.m.me', 'messenger.com', 'www.messenger.com'],
    buildFromHandle: (h) => `https://m.me/${h.replace(/^@/, '')}`,
  },
  youtube: {
    labelBn: 'YouTube',
    allowedHosts: ['youtube.com', 'www.youtube.com', 'youtu.be', 'm.youtube.com'],
    buildFromHandle: (h) =>
      h.startsWith('@') || h.startsWith('channel/') || h.startsWith('c/')
        ? `https://www.youtube.com/${h}`
        : `https://www.youtube.com/@${h}`,
  },
  tiktok: {
    labelBn: 'TikTok',
    allowedHosts: ['tiktok.com', 'www.tiktok.com', 'vm.tiktok.com'],
    buildFromHandle: (h) => `https://www.tiktok.com/@${h.replace(/^@/, '')}`,
  },
  instagram: {
    labelBn: 'Instagram',
    allowedHosts: ['instagram.com', 'www.instagram.com', 'instagr.am'],
    buildFromHandle: (h) => `https://www.instagram.com/${h.replace(/^@/, '')}`,
  },
};

/**
 * Addendum Y4: Social Auto-Fix & Validation
 * - Empty field is valid and hides the icon everywhere.
 * - Pasting a handle (@kenaxbd), page slug (kenaxbd), or domain without https:// (facebook.com/kenaxbd)
 *   automatically normalizes into the full canonical https:// URL.
 * - Invalid values (spaces, dead "#", wrong domain, broken URL) are flagged in Bangla and blocked from saving.
 */
export function normalizeAndValidateSocialLink(
  platform: SocialFieldKey,
  rawInput?: string | null
): {
  valid: boolean;
  normalizedUrl: string;
  wasAutoFixed: boolean;
  errorBn?: string;
} {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { valid: true, normalizedUrl: '', wasAutoFixed: false };
  }

  const cfg = SOCIAL_PLATFORM_CONFIG[platform];

  // Reject dead '#' links or spaces or invalid chars
  if (trimmed === '#' || trimmed.startsWith('#') || /\s/.test(trimmed)) {
    return {
      valid: false,
      normalizedUrl: trimmed,
      wasAutoFixed: false,
      errorBn: `${cfg.labelBn}-এর জন্য সঠিক লিংক বা পেজ হ্যান্ডেল দিন।`,
    };
  }

  // Case 1: Looks like a full or protocol-relative URL or domain/path
  const looksLikeUrlOrDomain =
    /^https?:\/\//i.test(trimmed) ||
    trimmed.includes('.') ||
    trimmed.includes('/');

  if (looksLikeUrlOrDomain && !trimmed.startsWith('@')) {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(withProtocol);
      const host = parsed.hostname.toLowerCase();
      const path = parsed.pathname.replace(/\/+$/, '');
      if (!cfg.allowedHosts.includes(host)) {
        return {
          valid: false,
          normalizedUrl: trimmed,
          wasAutoFixed: false,
          errorBn: `এটি সঠিক ${cfg.labelBn} লিংক নয় (${cfg.allowedHosts[0]} হতে হবে)।`,
        };
      }
      if (!path || path === '/' || path === '/@') {
        return {
          valid: false,
          normalizedUrl: trimmed,
          wasAutoFixed: false,
          errorBn: `${cfg.labelBn} পেজের নাম বা ইউজারনেমসহ সম্পূর্ণ লিংক দিন।`,
        };
      }
      const cleanUrl = `${parsed.protocol}//${parsed.host}${path}${parsed.search}`;
      return {
        valid: true,
        normalizedUrl: cleanUrl,
        wasAutoFixed: cleanUrl !== trimmed,
      };
    } catch {
      return {
        valid: false,
        normalizedUrl: trimmed,
        wasAutoFixed: false,
        errorBn: `${cfg.labelBn}-এর লিংকটি সঠিক নয়।`,
      };
    }
  }

  // Case 2: Handle or page name (e.g. "@kenaxbd" or "kenaxbd")
  const cleanHandle = trimmed.replace(/^@/, '');
  if (!/^[a-zA-Z0-9._-]{2,64}$/.test(cleanHandle)) {
    return {
      valid: false,
      normalizedUrl: trimmed,
      wasAutoFixed: false,
      errorBn: `${cfg.labelBn}-এর জন্য সঠিক ইউজারনেম বা সম্পূর্ণ https:// লিংক দিন।`,
    };
  }

  const normalizedUrl = cfg.buildFromHandle(trimmed);
  return {
    valid: true,
    normalizedUrl,
    wasAutoFixed: normalizedUrl !== trimmed,
  };
}

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function isLightHexColor(hex: string): boolean {
  const clean = (hex || '').trim();
  if (!HEX_COLOR_RE.test(clean)) return false;
  let full = clean.slice(1);
  if (full.length === 3) {
    full = full
      .split('')
      .map((ch) => ch + ch)
      .join('');
  }
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const toLin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
  return luminance > 0.45;
}

/**
 * Addendum X1: Evaluates whether the announcement bar should be displayed right now,
 * and returns its text, style ('normal' | 'urgent'), and custom or default background color.
 */
export function evaluateAnnouncementBar(
  siteSettings?: Partial<SiteSettings> | null,
  nowMs: number = Date.now()
): {
  visible: boolean;
  isVisible: boolean;
  isEnabled: boolean;
  isOutsideSchedule: boolean;
  text: string;
  style: 'normal' | 'urgent';
  backgroundColorHex: string;
  isLightBg: boolean;
} {
  const style: 'normal' | 'urgent' =
    siteSettings?.announcementBarStyle === 'urgent' ? 'urgent' : 'normal';
  const rawCustomBg =
    typeof siteSettings?.announcementBarBgColor === 'string'
      ? siteSettings.announcementBarBgColor.trim()
      : '';
  const backgroundColorHex = HEX_COLOR_RE.test(rawCustomBg)
    ? rawCustomBg
    : style === 'urgent'
      ? '#B91C1C'
      : '#0E6B5C';
  const isLightBg = isLightHexColor(backgroundColorHex);
  const isEnabled = !siteSettings || siteSettings.announcementBarEnabled !== false;

  if (!siteSettings || siteSettings.announcementBarEnabled === false) {
    return {
      visible: false,
      isVisible: false,
      isEnabled: false,
      isOutsideSchedule: false,
      text: '',
      style,
      backgroundColorHex,
      isLightBg,
    };
  }

  let isOutsideSchedule = false;
  if (siteSettings.announcementStartAt) {
    const startMs = new Date(siteSettings.announcementStartAt).getTime();
    if (Number.isFinite(startMs) && nowMs < startMs) {
      isOutsideSchedule = true;
    }
  }

  if (siteSettings.announcementEndAt) {
    const endMs = new Date(siteSettings.announcementEndAt).getTime();
    if (Number.isFinite(endMs) && nowMs > endMs) {
      isOutsideSchedule = true;
    }
  }

  const text = String(siteSettings.announcementBarText || '').trim();
  if (!text || isOutsideSchedule) {
    return {
      visible: false,
      isVisible: false,
      isEnabled,
      isOutsideSchedule,
      text,
      style,
      backgroundColorHex,
      isLightBg,
    };
  }

  return {
    visible: true,
    isVisible: true,
    isEnabled,
    isOutsideSchedule: false,
    text,
    style,
    backgroundColorHex,
    isLightBg,
  };
}

const JS_DAY_TO_KEY: DayOfWeekKey[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

/**
 * Addendum X1 (Card ৫): Evaluates live "এখন খোলা আছে / এখন বন্ধ" status from day-wise hours.
 */
export function evaluateStoreOpenStatus(
  weeklyHoursOrSettings?: StoreDayHours[] | Partial<SiteSettings> | null,
  nowDate: Date = new Date()
): {
  isOpenNow: boolean;
  todayEntry: StoreDayHours;
  statusLabelBn: string;
  badgeTextBn: string;
  todayScheduleTextBn: string;
  closedHintBn: string;
  detailLineBn: string;
} {
  const rawHours = Array.isArray(weeklyHoursOrSettings)
    ? weeklyHoursOrSettings
    : weeklyHoursOrSettings?.weeklyHours;
  const list =
    Array.isArray(rawHours) && rawHours.length === 7
      ? rawHours.map((item, idx) => ({
          ...DEFAULT_WEEKLY_HOURS[idx],
          ...item,
          labelEn: item.labelEn || DEFAULT_WEEKLY_HOURS[idx]?.labelEn || 'Day',
        }))
      : DEFAULT_WEEKLY_HOURS;

  const dayKey = JS_DAY_TO_KEY[nowDate.getDay()];
  const todayEntry = list.find((d) => d.day === dayKey) || list[0];

  if (!todayEntry.isOpen) {
    const closedHintBn = 'এখন বন্ধ — জরুরি প্রয়োজনে WhatsApp-এ মেসেজ দিন';
    return {
      isOpenNow: false,
      todayEntry,
      statusLabelBn: 'এখন বন্ধ',
      badgeTextBn: 'এখন বন্ধ',
      todayScheduleTextBn: `${todayEntry.labelBn}: বন্ধ`,
      closedHintBn,
      detailLineBn: closedHintBn,
    };
  }

  const [openH, openM] = (todayEntry.openTime || '09:00').split(':').map(Number);
  const [closeH, closeM] = (todayEntry.closeTime || '22:00').split(':').map(Number);
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
  const openMinutes = (Number.isFinite(openH) ? openH : 9) * 60 + (Number.isFinite(openM) ? openM : 0);
  const closeMinutes =
    (Number.isFinite(closeH) ? closeH : 22) * 60 + (Number.isFinite(closeM) ? closeM : 0);

  const isOpenNow =
    closeMinutes >= openMinutes
      ? nowMinutes >= openMinutes && nowMinutes <= closeMinutes
      : nowMinutes >= openMinutes || nowMinutes <= closeMinutes;

  const statusLabelBn = isOpenNow ? 'এখন খোলা আছে' : 'এখন বন্ধ';
  const todayScheduleTextBn = `${todayEntry.labelBn}: ${todayEntry.openTime} – ${todayEntry.closeTime}`;
  const closedHintBn = isOpenNow
    ? `খোলা আছে (${todayEntry.openTime} – ${todayEntry.closeTime})`
    : 'এখন বন্ধ — জরুরি প্রয়োজনে WhatsApp-এ মেসেজ দিন';

  return {
    isOpenNow,
    todayEntry,
    statusLabelBn,
    badgeTextBn: statusLabelBn,
    todayScheduleTextBn,
    closedHintBn,
    detailLineBn: closedHintBn,
  };
}

export function hasRealDisplayedLogoAsset(settings?: Partial<SiteSettings> | null): boolean {
  const s = settings || {};
  if (String(s.customLogo || '').trim()) return true;
  if (typeof window !== 'undefined') {
    try {
      if (localStorage.getItem('kenax_custom_logo')) return true;
    } catch {
      // ignore storage errors
    }
  }
  const normalizedSiteName = String(s.siteNameEn || s.siteName || s.siteNameBn || '').trim().toLowerCase();
  const isDefaultKenaXSvgBrand =
    !normalizedSiteName ||
    normalizedSiteName === 'kenax bd' ||
    normalizedSiteName === 'কেনাক্স বিডি' ||
    normalizedSiteName === 'কেনা এক্স বিডি' ||
    normalizedSiteName === 'কেনাএক্স বিডি' ||
    normalizedSiteName === 'কেনাএক্সবিডি';
  return isDefaultKenaXSvgBrand;
}

export function hasRealDisplayedFaviconAsset(settings?: Partial<SiteSettings> | null): boolean {
  const s = settings || {};
  if (String(s.faviconUrl || s.customLogo || '').trim()) return true;
  if (typeof document !== 'undefined') {
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel*="icon"]');
    if (iconLink && String(iconLink.getAttribute('href') || '').trim()) {
      return true;
    }
  }
  return hasRealDisplayedLogoAsset(s);
}

/**
 * Addendum X2 & Store Design Rebuild §6:
 * Named-missing completeness chips (NO prose paragraph) judged by real asset presence.
 */
export function computeStoreProfileMissingFields(
  settings?: Partial<SiteSettings> | null
): {
  isComplete: boolean;
  missingLabelsBn: string[];
  summaryLineBn: string;
} {
  const s = settings || {};
  const missing: string[] = [];

  if (!String(s.siteNameBn || s.siteName || '').trim()) missing.push('দোকানের নাম');
  if (!String(s.tagline || '').trim()) missing.push('ট্যাগলাইন');
  if (!hasRealDisplayedLogoAsset(s)) missing.push('লোগো');
  if (!hasRealDisplayedFaviconAsset(s)) missing.push('favicon');
  if (!String(s.phone || '').trim()) missing.push('প্রধান ফোন');
  if (!String(s.whatsappNumber || '').trim()) missing.push('WhatsApp');
  if (!String(s.email || '').trim()) missing.push('ইমেইল');
  if (!String(s.address || '').trim()) missing.push('ঠিকানা');
  if (!String(s.facebookUrl || '').trim()) missing.push('Facebook');
  if (!String(s.messengerLink || '').trim()) missing.push('Messenger');
  if (!String(s.youtubeUrl || '').trim()) missing.push('YouTube');
  if (!String(s.tiktokUrl || '').trim()) missing.push('TikTok');
  if (!String(s.instagramUrl || '').trim()) missing.push('Instagram');

  const summaryLineBn =
    missing.length === 0
      ? 'সম্পূর্ণ ✓'
      : missing.join(' · ');

  return {
    isComplete: missing.length === 0,
    missingLabelsBn: missing,
    summaryLineBn,
  };
}

/**
 * Addendum Y3: One-Tap Copy ("দোকানের তথ্য কপি করুন")
 * Composes the store's name, phones, WhatsApp, email, and address into one clean ready-to-send text.
 */
export function composeStoreInfoCopyText(settings?: Partial<SiteSettings> | null): string {
  const s = settings || {};
  const nameBn = String(s.siteNameBn || '').trim();
  const nameEn = String(s.siteNameEn || s.siteName || 'KenaX BD').trim();
  const displayTitle =
    nameBn && nameBn !== nameEn ? `${nameBn} (${nameEn})` : nameEn || nameBn;

  const lines: string[] = [displayTitle];
  if (s.tagline && s.tagline.trim()) {
    lines.push(s.tagline.trim());
  }
  if (s.phone && s.phone.trim()) {
    lines.push(`ফোন: ${s.phone.trim()}`);
  }
  if (s.secondaryPhone && s.secondaryPhone.trim()) {
    lines.push(`বিকল্প ফোন: ${s.secondaryPhone.trim()}`);
  }
  if (s.whatsappNumber && s.whatsappNumber.trim()) {
    const waLink = buildStoreWaMeLink(s.whatsappNumber);
    lines.push(`WhatsApp: ${s.whatsappNumber.trim()}${waLink ? ` (${waLink})` : ''}`);
  }
  if (s.email && s.email.trim()) {
    lines.push(`ইমেইল: ${s.email.trim()}`);
  }
  if (s.address && s.address.trim()) {
    lines.push(`ঠিকানা: ${s.address.trim()}`);
  }
  return lines.join('\n');
}

/**
 * Generates a square favicon DataURL (64x64 PNG) in the browser from any logo DataURL or image URL.
 */
export async function generateFaviconFromLogoDataUrl(logoSrc: string, size = 64): Promise<string> {
  if (typeof document === 'undefined' || !logoSrc) return logoSrc;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(logoSrc);
          return;
        }
        ctx.clearRect(0, 0, size, size);
        const scale = Math.min(size / img.width, size / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const offsetX = (size - drawW) / 2;
        const offsetY = (size - drawH) / 2;
        ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(logoSrc);
      }
    };
    img.onerror = () => resolve(logoSrc);
    img.src = logoSrc;
  });
}

/**
 * Compresses and optionally square-crops an uploaded image file in the browser so the logo stays light on every page.
 */
export async function compressAndCropLogoImage(
  dataUrl: string,
  options: {
    squareCrop?: boolean;
    maxDimension?: number;
    zoom?: number;
    offsetX?: number;
    offsetY?: number;
    offsetXPercent?: number;
    offsetYPercent?: number;
  } = {}
): Promise<string> {
  if (typeof document === 'undefined' || !dataUrl) return dataUrl;
  const {
    squareCrop = true,
    maxDimension = 320,
    zoom = 1,
    offsetX,
    offsetY,
    offsetXPercent = 0,
    offsetYPercent = 0,
  } = options;
  const effOffsetX = typeof offsetX === 'number' ? offsetX : offsetXPercent / 50;
  const effOffsetY = typeof offsetY === 'number' ? offsetY : offsetYPercent / 50;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }

        if (squareCrop) {
          canvas.width = maxDimension;
          canvas.height = maxDimension;
          ctx.clearRect(0, 0, maxDimension, maxDimension);
          const minSide = Math.min(img.width, img.height);
          const cropSide = minSide / Math.max(1, zoom);
          const centerX = img.width / 2 + effOffsetX * (img.width / 4);
          const centerY = img.height / 2 + effOffsetY * (img.height / 4);
          const sx = Math.max(0, Math.min(img.width - cropSide, centerX - cropSide / 2));
          const sy = Math.max(0, Math.min(img.height - cropSide, centerY - cropSide / 2));
          ctx.drawImage(img, sx, sy, cropSide, cropSide, 0, 0, maxDimension, maxDimension);
        } else {
          const ratio = Math.min(maxDimension / img.width, maxDimension / img.height, 1);
          canvas.width = Math.max(1, Math.round(img.width * ratio));
          canvas.height = Math.max(1, Math.round(img.height * ratio));
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }

        resolve(canvas.toDataURL('image/png', 0.9));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Applies the active favicon URL (or auto-generated logo favicon) to <link rel="icon"> in document.head.
 */
export function applyStoreFaviconToDOM(faviconUrl?: string | null, fallbackLogoUrl?: string | null) {
  if (typeof document === 'undefined') return;
  const effectiveHref = String(faviconUrl || fallbackLogoUrl || '').trim();
  if (!effectiveHref) return;

  const selectors = [
    'link[rel="icon"]',
    'link[rel="shortcut icon"]',
    'link[rel="apple-touch-icon"]',
  ];
  let updatedAny = false;
  for (const sel of selectors) {
    const links = document.querySelectorAll<HTMLLinkElement>(sel);
    links.forEach((link) => {
      link.href = effectiveHref;
      updatedAny = true;
    });
  }
  if (!updatedAny) {
    const link = document.createElement('link');
    link.rel = 'icon';
    link.href = effectiveHref;
    document.head.appendChild(link);
  }
}

/**
 * Builds a deterministic 21x21 QR-like finder & data matrix from the store's contact vCard payload
 * so the X1 QR contact card renders an instant, crisp SVG without external network requests.
 */
export function generateContactQrMatrix(settings?: Partial<SiteSettings> | null): {
  matrix: boolean[][];
  vCardPayload: string;
} {
  const s = settings || {};
  const name = String(s.siteNameEn || s.siteName || 'KenaX BD').trim();
  const phone = String(s.phone || AUTHORIZED_STORE_PROFILE_DEFAULTS.phone).trim();
  const wa = String(s.whatsappNumber || AUTHORIZED_STORE_PROFILE_DEFAULTS.whatsappNumber).trim();
  const email = String(s.email || AUTHORIZED_STORE_PROFILE_DEFAULTS.email).trim();
  const address = String(s.address || AUTHORIZED_STORE_PROFILE_DEFAULTS.address).trim();

  const vCardPayload = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${name}`,
    `TEL;TYPE=CELL:${phone}`,
    ...(wa ? [`TEL;TYPE=MSG:${wa}`] : []),
    ...(email ? [`EMAIL:${email}`] : []),
    ...(address ? [`ADR:;;${address};;;;`] : []),
    'END:VCARD',
  ].join('\n');

  const size = 21;
  const matrix: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const placeFinder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        reserved[rr][cc] = true;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6);
        const inInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        matrix[rr][cc] = inOuter || inInner;
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    reserved[6][i] = true;
    reserved[i][6] = true;
    matrix[6][i] = i % 2 === 0;
    matrix[i][6] = i % 2 === 0;
  }

  // Fill remaining modules deterministically from payload bytes
  let hash = 2166136261;
  for (let i = 0; i < vCardPayload.length; i++) {
    hash ^= vCardPayload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  let bitIndex = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (reserved[r][c]) continue;
      const charCode = vCardPayload.charCodeAt(bitIndex % vCardPayload.length);
      const mixed = (charCode ^ (hash >>> (bitIndex % 24)) ^ (r * 31 + c * 17)) & 1;
      matrix[r][c] = mixed === 1;
      bitIndex++;
    }
  }

  return { matrix, vCardPayload };
}
