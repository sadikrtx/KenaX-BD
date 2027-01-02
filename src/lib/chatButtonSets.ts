import type {
  AutoButtonRuleCategory,
  AutoButtonRuleConfig,
  ChatButtonActionType,
  ChatMessageButtonItem,
  SavedStaffButtonSet,
  SiteSettings,
} from '../types';
import { getCalibratedNowIso } from '../utils/formatters.ts';

export const MAX_STAFF_MESSAGE_BUTTONS = 3;
export const MAX_BUTTON_LABEL_LEN = 28;
export const MAX_BUTTON_MESSAGE_TEXT_LEN = 320;
export const MAX_SAVED_BUTTON_SETS = 25;

export const SAVED_BUTTON_SETS_STORAGE_KEY = 'kenax_staff_saved_button_sets_v1';
export const AUTO_BUTTON_RULES_STORAGE_KEY = 'kenax_auto_button_rules_v1';

export const AUTO_BUTTON_CATEGORIES: Array<{
  key: AutoButtonRuleCategory;
  labelBn: string;
  descriptionBn: string;
}> = [
  {
    key: 'greeting',
    labelBn: 'অভিবাদন (Greeting)',
    descriptionBn: 'সালাম বা প্রথম স্বাগত উত্তরের সাথে বাটন যোগ হবে',
  },
  {
    key: 'order',
    labelBn: 'অর্ডার (Order)',
    descriptionBn: 'অর্ডার বা পণ্যের দাম-স্টক সংক্রান্ত উত্তরের সাথে বাটন যোগ হবে',
  },
  {
    key: 'delivery',
    labelBn: 'ডেলিভারি (Delivery)',
    descriptionBn: 'ডেলিভারি চার্জ বা পৌঁছানোর সময় সংক্রান্ত উত্তরের সাথে বাটন যোগ হবে',
  },
];

export const BUTTON_ACTION_META: Record<
  ChatButtonActionType,
  { labelBn: string; shortBn: string; placeholderBn: string }
> = {
  reply_text: {
    labelBn: 'উত্তর টেক্সট',
    shortBn: 'টেক্সট রিপ্লাই',
    placeholderBn: 'কাস্টমার চাপলে যে লেখা পাঠাবে (যেমন: বিস্তারিত বলুন)',
  },
  open_link: {
    labelBn: 'লিংক খুলুন',
    shortBn: 'লিংক',
    placeholderBn: 'https://... অথবা /shop',
  },
  order_form: {
    labelBn: 'অর্ডার ফর্ম',
    shortBn: 'অর্ডার ফর্ম',
    placeholderBn: 'পণ্য বেছে নিন অথবা /?order_form=1',
  },
  call: {
    labelBn: 'কল করুন',
    shortBn: 'কল',
    placeholderBn: '01XXXXXXXXX',
  },
};

export function isValidButtonOpenUrl(raw?: string | null): boolean {
  const val = String(raw || '').trim();
  if (!val) return false;
  if (val.startsWith('/') && !val.startsWith('//')) return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeBangladeshCallNumber(raw?: string | null): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^\d+]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) {
    return cleaned.length >= 8 ? cleaned : '';
  }
  return cleaned.length >= 6 ? cleaned : '';
}

export function sanitizeMessageButtons(
  items?: Array<Partial<ChatMessageButtonItem>> | null
): ChatMessageButtonItem[] {
  if (!Array.isArray(items)) return [];
  const out: ChatMessageButtonItem[] = [];
  for (let i = 0; i < items.length && out.length < MAX_STAFF_MESSAGE_BUTTONS; i += 1) {
    const raw = items[i];
    if (!raw || typeof raw !== 'object') continue;
    const label = String(raw.label || '').trim().slice(0, MAX_BUTTON_LABEL_LEN);
    if (!label) continue;
    const action: ChatButtonActionType =
      raw.action === 'open_link' ||
      raw.action === 'order_form' ||
      raw.action === 'call' ||
      raw.action === 'reply_text'
        ? raw.action
        : 'reply_text';

    const id = String(raw.id || `btn-${i + 1}-${Math.random().toString(36).slice(2, 6)}`).trim();
    const replyText =
      action === 'reply_text'
        ? String(raw.replyText || label).trim().slice(0, 160)
        : undefined;
    const url =
      action === 'open_link' || action === 'order_form'
        ? String(raw.url || '').trim() || undefined
        : undefined;
    const phone =
      action === 'call' ? normalizeBangladeshCallNumber(raw.phone) || undefined : undefined;
    const productId =
      action === 'order_form' && raw.productId ? String(raw.productId).trim() : undefined;
    const productName =
      action === 'order_form' && raw.productName ? String(raw.productName).trim() : undefined;

    if (action === 'open_link' && !isValidButtonOpenUrl(url)) continue;
    if (action === 'call' && !phone) continue;

    out.push({
      id,
      label,
      action,
      ...(replyText ? { replyText } : {}),
      ...(url ? { url } : {}),
      ...(productId ? { productId } : {}),
      ...(productName ? { productName } : {}),
      ...(phone ? { phone } : {}),
    });
  }
  return out;
}

export function validateStaffButtonsDraft(
  messageText: string,
  draftButtons: Array<Partial<ChatMessageButtonItem>>
): { ok: true; text: string; buttons: ChatMessageButtonItem[] } | { ok: false; error: string } {
  const cleanText = String(messageText || '').trim();
  if (!cleanText) {
    return { ok: false, error: 'বাটনের সাথে পাঠানোর জন্য একটি মেসেজ লিখুন' };
  }
  if (cleanText.length > MAX_BUTTON_MESSAGE_TEXT_LEN) {
    return {
      ok: false,
      error: `মেসেজ সর্বোচ্চ ${MAX_BUTTON_MESSAGE_TEXT_LEN} অক্ষরের মধ্যে রাখুন`,
    };
  }
  if (!Array.isArray(draftButtons) || draftButtons.length === 0) {
    return { ok: false, error: 'কমপক্ষে ১টি বাটন যোগ করুন' };
  }
  if (draftButtons.length > MAX_STAFF_MESSAGE_BUTTONS) {
    return { ok: false, error: 'সর্বোচ্চ ৩টি বাটন পাঠানো যাবে' };
  }

  for (let i = 0; i < draftButtons.length; i += 1) {
    const b = draftButtons[i];
    const lbl = String(b?.label || '').trim();
    if (!lbl) {
      return { ok: false, error: `${i + 1} নম্বর বাটনের নাম লিখুন` };
    }
    if (lbl.length > MAX_BUTTON_LABEL_LEN) {
      return {
        ok: false,
        error: `${i + 1} নম্বর বাটনের নাম সর্বোচ্চ ${MAX_BUTTON_LABEL_LEN} অক্ষর হতে হবে`,
      };
    }
    if (b?.action === 'open_link' && !isValidButtonOpenUrl(b.url)) {
      return {
        ok: false,
        error: `${i + 1} নম্বর বাটনে সঠিক লিংক দিন (https://... বা /...)`,
      };
    }
    if (b?.action === 'call' && !normalizeBangladeshCallNumber(b.phone)) {
      return {
        ok: false,
        error: `${i + 1} নম্বর বাটনে সঠিক ফোন নম্বর দিন`,
      };
    }
  }

  const sanitized = sanitizeMessageButtons(draftButtons);
  if (sanitized.length === 0) {
    return { ok: false, error: 'বাটনের তথ্য সম্পূর্ণ করুন' };
  }

  return { ok: true, text: cleanText, buttons: sanitized };
}

export function normalizeSavedButtonSets(
  rawSets?: Array<Partial<SavedStaffButtonSet>> | null
): SavedStaffButtonSet[] {
  if (!Array.isArray(rawSets)) return [];
  const seenIds = new Set<string>();
  const out: SavedStaffButtonSet[] = [];
  for (const raw of rawSets) {
    if (!raw || typeof raw !== 'object') continue;
    const name = String(raw.name || '').trim().slice(0, 48);
    if (!name) continue;
    const buttons = sanitizeMessageButtons(raw.buttons);
    if (buttons.length === 0) continue;
    const id = String(raw.id || `bset-${out.length + 1}`).trim();
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    out.push({
      id,
      name,
      ...(raw.messageText ? { messageText: String(raw.messageText).trim().slice(0, MAX_BUTTON_MESSAGE_TEXT_LEN) } : {}),
      buttons,
      ...(raw.createdAt ? { createdAt: String(raw.createdAt) } : {}),
      ...(raw.updatedAt ? { updatedAt: String(raw.updatedAt) } : {}),
      ...(raw.updatedBy ? { updatedBy: String(raw.updatedBy) } : {}),
    });
    if (out.length >= MAX_SAVED_BUTTON_SETS) break;
  }
  return out;
}

export function loadSavedStaffButtonSets(siteSettings?: SiteSettings | null): SavedStaffButtonSet[] {
  const fromSettings = normalizeSavedButtonSets(siteSettings?.staffSavedButtonSets);
  if (fromSettings.length > 0) return fromSettings;
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SAVED_BUTTON_SETS_STORAGE_KEY);
    if (!raw) return [];
    return normalizeSavedButtonSets(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function persistSavedStaffButtonSetsLocally(sets: SavedStaffButtonSet[]): SavedStaffButtonSet[] {
  const normalized = normalizeSavedButtonSets(sets);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SAVED_BUTTON_SETS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {}
  }
  return normalized;
}

export function getDefaultAutoButtonsForCategory(
  category: AutoButtonRuleCategory,
  siteSettings?: SiteSettings | null
): ChatMessageButtonItem[] {
  const storePhone = normalizeBangladeshCallNumber(
    siteSettings?.phone || siteSettings?.helplines?.[0] || siteSettings?.whatsappNumber
  );

  if (category === 'greeting') {
    const btns: ChatMessageButtonItem[] = [
      { id: 'auto-greet-popular', label: 'জনপ্রিয় পণ্য দেখুন', action: 'reply_text', replyText: 'জনপ্রিয় পণ্যগুলো দেখান' },
      { id: 'auto-greet-offer', label: 'অফার দেখুন', action: 'reply_text', replyText: 'আজকের অফার ও ডিসকাউন্ট বলুন' },
      { id: 'auto-greet-order', label: 'অর্ডার করতে চাই', action: 'order_form', url: '/shop' },
    ];
    return sanitizeMessageButtons(btns);
  }

  if (category === 'order') {
    const btns: ChatMessageButtonItem[] = [
      { id: 'auto-order-form', label: 'অর্ডার ফর্ম খুলুন', action: 'order_form', url: '/shop' },
      { id: 'auto-order-delivery', label: 'ডেলিভারি চার্জ', action: 'reply_text', replyText: 'ডেলিভারি চার্জ ও সময় কত?' },
      ...(storePhone
        ? [{ id: 'auto-order-call', label: 'সরাসরি কল করুন', action: 'call' as const, phone: storePhone }]
        : [{ id: 'auto-order-support', label: 'মানুষের সাথে কথা বলুন', action: 'reply_text' as const, replyText: 'আমি সাপোর্ট টিমের সাথে কথা বলতে চাই' }]),
    ];
    return sanitizeMessageButtons(btns);
  }

  // delivery
  const btns: ChatMessageButtonItem[] = [
    { id: 'auto-del-order', label: 'এখনই অর্ডার করুন', action: 'order_form', url: '/shop' },
    { id: 'auto-del-cod', label: 'ক্যাশ অন ডেলিভারি', action: 'reply_text', replyText: 'ক্যাশ অন ডেলিভারি সুবিধা আছে?' },
    { id: 'auto-del-track', label: 'অর্ডার ট্র্যাক', action: 'reply_text', replyText: 'আমার অর্ডার ট্র্যাক করতে চাই' },
  ];
  return sanitizeMessageButtons(btns);
}

export function normalizeAutoButtonRules(
  raw?: Partial<Record<AutoButtonRuleCategory, Partial<AutoButtonRuleConfig>>> | null
): Record<AutoButtonRuleCategory, AutoButtonRuleConfig> {
  const src = raw || {};
  const normalizeOne = (cat: AutoButtonRuleCategory): AutoButtonRuleConfig => {
    const entry = src[cat];
    const buttons = Array.isArray(entry?.buttons)
      ? sanitizeMessageButtons(entry.buttons)
      : undefined;
    return {
      enabled: Boolean(entry?.enabled),
      ...(entry?.buttonSetId ? { buttonSetId: String(entry.buttonSetId).trim() } : {}),
      ...(buttons && buttons.length > 0 ? { buttons } : {}),
      ...(entry?.updatedAt ? { updatedAt: String(entry.updatedAt) } : {}),
    };
  };
  return {
    greeting: normalizeOne('greeting'),
    order: normalizeOne('order'),
    delivery: normalizeOne('delivery'),
  };
}

export function loadAutoButtonRules(
  siteSettings?: SiteSettings | null
): Record<AutoButtonRuleCategory, AutoButtonRuleConfig> {
  if (siteSettings?.autoButtonRules) {
    return normalizeAutoButtonRules(siteSettings.autoButtonRules);
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(AUTO_BUTTON_RULES_STORAGE_KEY);
      if (raw) {
        return normalizeAutoButtonRules(JSON.parse(raw));
      }
    } catch {}
  }
  return normalizeAutoButtonRules(null);
}

export function persistAutoButtonRulesLocally(
  rules: Partial<Record<AutoButtonRuleCategory, AutoButtonRuleConfig>>
): Record<AutoButtonRuleCategory, AutoButtonRuleConfig> {
  const normalized = normalizeAutoButtonRules(rules);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(AUTO_BUTTON_RULES_STORAGE_KEY, JSON.stringify(normalized));
    } catch {}
  }
  return normalized;
}

export function classifyBotReplyCategory(
  userText: string,
  replyText: string,
  meta?: { isWelcome?: boolean; isOrder?: boolean; ruleId?: string; ruleActionType?: string }
): AutoButtonRuleCategory | null {
  if (meta?.isWelcome) return 'greeting';
  if (meta?.isOrder || meta?.ruleActionType === 'suggest_products') return 'order';

  const u = String(userText || '').toLowerCase();
  const r = String(replyText || '').toLowerCase();
  const combined = `${u} ${r}`;

  if (
    /ডেলিভারি|delivery|courier|কুরিয়ার|চার্জ|charge|ঢাকার বাইরে|কত দিন|পৌঁছাবে|পৌঁছাতে/.test(
      combined
    )
  ) {
    return 'delivery';
  }

  if (
    /অর্ডার|order|কিনতে|দাম|price|টাকা|স্টক|stock|কার্ট|cart|পণ্য|product/.test(combined)
  ) {
    return 'order';
  }

  if (
    /সালাম|আসসালাম|স্বাগত|হ্যালো|হাই|hello|hi\b|hey\b|salam|assalam|কেমন আছেন|নমস্কার|শুভ/.test(
      u
    ) ||
    /স্বাগতম|আসসালামু আলাইকুম|কীভাবে সাহায্য করতে পারি/.test(r)
  ) {
    return 'greeting';
  }

  return null;
}

export function resolveAutoButtonsForBotReply(params: {
  category?: AutoButtonRuleCategory | null;
  userText?: string;
  replyText?: string;
  siteSettings?: SiteSettings | null;
  meta?: { isWelcome?: boolean; isOrder?: boolean; ruleId?: string; ruleActionType?: string };
}): { category: AutoButtonRuleCategory; buttons: ChatMessageButtonItem[]; buttonSetId?: string } | null {
  const category =
    params.category ??
    classifyBotReplyCategory(params.userText || '', params.replyText || '', params.meta);
  if (!category) return null;

  const rules = loadAutoButtonRules(params.siteSettings);
  const rule = rules[category];
  if (!rule || !rule.enabled) return null;

  const savedSets = loadSavedStaffButtonSets(params.siteSettings);
  const matchedSet = rule.buttonSetId
    ? savedSets.find((s) => s.id === rule.buttonSetId)
    : undefined;

  const rawButtons =
    (matchedSet?.buttons && matchedSet.buttons.length > 0 ? matchedSet.buttons : null) ||
    (rule.buttons && rule.buttons.length > 0 ? rule.buttons : null) ||
    getDefaultAutoButtonsForCategory(category, params.siteSettings);

  const buttons = sanitizeMessageButtons(rawButtons);
  if (buttons.length === 0) return null;

  return {
    category,
    buttons,
    ...(matchedSet?.id ? { buttonSetId: matchedSet.id } : {}),
  };
}

export function createSavedButtonSetRecord(params: {
  id?: string;
  name: string;
  messageText?: string;
  buttons: Array<Partial<ChatMessageButtonItem>>;
  updatedBy?: string;
}): SavedStaffButtonSet | null {
  const name = String(params.name || '').trim().slice(0, 48);
  const buttons = sanitizeMessageButtons(params.buttons);
  if (!name || buttons.length === 0) return null;
  const nowIso = getCalibratedNowIso();
  return {
    id: params.id || `bset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    ...(params.messageText ? { messageText: String(params.messageText).trim().slice(0, MAX_BUTTON_MESSAGE_TEXT_LEN) } : {}),
    buttons,
    createdAt: nowIso,
    updatedAt: nowIso,
    ...(params.updatedBy ? { updatedBy: params.updatedBy } : {}),
  };
}
