import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import type { ChatBotConversation, ChatBotQuickReply, Order, SiteSettings } from '../types';
import { canonicalizeBdPhone } from '../utils/phoneUtils';
import { resolveCustomerDisplayName } from './chatBotChannelHelpers';

export const CHAT_QUICK_REPLIES_STORAGE_KEY = 'kenax_chat_quick_replies_v1';
export const CHAT_QUICK_REPLIES_INIT_KEY = 'kenax_chat_quick_replies_init_v1';
export const CHAT_QUICK_REPLIES_UPDATED_EVENT = 'kenax-chat-quick-replies-updated';

const FIRESTORE_QUICK_REPLIES_COLLECTION = 'whatsapp_metadata';
const FIRESTORE_QUICK_REPLIES_DOC = 'chatbot_quick_replies_v1';

export const DEFAULT_CHAT_QUICK_REPLIES: ChatBotQuickReply[] = [
  {
    id: 'qr-default-delivery',
    title: 'ডেলিভারি তথ্য',
    shortcut: '/delivery',
    message:
      'ঢাকায় ডেলিভারি চার্জ ৮০ টাকা এবং সময় ১-২ দিন। ঢাকার বাইরে ১৩০ টাকা এবং সময় ২-৩ দিন। অর্ডার কনফার্ম করতে আপনার নাম, ঠিকানা ও মোবাইল নম্বর দিন।',
    active: true,
    order: 0,
  },
  {
    id: 'qr-default-thanks',
    title: 'ধন্যবাদ মেসেজ',
    shortcut: '/thanks',
    message:
      'ধন্যবাদ {customer_name}। আমাদের সাথে থাকার জন্য কৃতজ্ঞ। যেকোনো প্রয়োজনে মেসেজ করুন।',
    active: true,
    order: 1,
  },
  {
    id: 'qr-default-order',
    title: 'অর্ডার স্ট্যাটাস',
    shortcut: '/order',
    message:
      'আপনার অর্ডার #{order_id} প্রসেসিং চলছে। কোনো পরিবর্তনের প্রয়োজন হলে আমাদের জানান।',
    active: true,
    order: 2,
  },
  {
    id: 'qr-default-address',
    title: 'ঠিকানা চাওয়া',
    shortcut: '/address',
    message:
      'আপনার অর্ডার সম্পন্ন করতে অনুগ্রহ করে পূর্ণ ঠিকানা ও চালু মোবাইল নম্বরটি লিখে দিন।',
    active: true,
    order: 3,
  },
  {
    id: 'qr-default-wait',
    title: 'অপেক্ষা করুন',
    shortcut: '/wait',
    message:
      'অনুগ্রহ করে একটু অপেক্ষা করুন, আমি এখনই বিষয়টি দেখে আপনাকে জানাচ্ছি। {shop_name}',
    active: true,
    order: 4,
  },
];

export const QUICK_REPLY_PLACEHOLDERS: Array<{ token: string; label: string }> = [
  { token: '{customer_name}', label: 'কাস্টমারের নাম' },
  { token: '{order_id}', label: 'অর্ডার আইডি' },
  { token: '{total}', label: 'মোট মূল্য' },
  { token: '{shop_name}', label: 'দোকানের নাম' },
];

export function normalizeQuickReplyShortcut(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const withoutLeadingSlashes = trimmed.replace(/^\/+/, '');
  // Keep letters, combining marks (Bangla kar/hasanta), numbers, underscore, and hyphen
  const sanitized = withoutLeadingSlashes.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '');
  if (!sanitized) return '';
  return `/${sanitized}`;
}

export function validateQuickReplyDraft(
  draft: { id?: string; title: string; shortcut?: string; message: string },
  existingList: ChatBotQuickReply[]
): { ok: true; normalizedShortcut: string } | { ok: false; error: string } {
  const title = String(draft.title || '').trim();
  const message = String(draft.message || '').trim();
  if (!title) {
    return { ok: false, error: 'শিরোনাম লিখুন' };
  }
  if (!message) {
    return { ok: false, error: 'মেসেজ লিখুন' };
  }
  const normalizedShortcut = normalizeQuickReplyShortcut(draft.shortcut);
  const rawShortcut = String(draft.shortcut || '').trim();
  if (rawShortcut && !normalizedShortcut) {
    return { ok: false, error: 'শর্টকাটে শুধু অক্ষর, সংখ্যা, _ বা - দিন' };
  }
  if (normalizedShortcut) {
    const targetLower = normalizedShortcut.toLowerCase();
    const conflict = existingList.find(
      (item) =>
        item.id !== draft.id &&
        normalizeQuickReplyShortcut(item.shortcut).toLowerCase() === targetLower
    );
    if (conflict) {
      return {
        ok: false,
        error: `শর্টকাট ${normalizedShortcut} আগে থেকেই আছে`,
      };
    }
  }
  return { ok: true, normalizedShortcut };
}

export function sanitizeQuickReplyList(rawList: unknown): ChatBotQuickReply[] {
  if (!Array.isArray(rawList)) return [];
  const seenIds = new Set<string>();
  const out: ChatBotQuickReply[] = [];
  rawList.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const item = raw as Partial<ChatBotQuickReply>;
    const title = String(item.title || '').trim();
    const message = String(item.message || '').trim();
    if (!title || !message) return;
    let id = String(item.id || `qr-${idx + 1}`).trim();
    if (seenIds.has(id)) id = `${id}-${idx}`;
    seenIds.add(id);
    const shortcut = normalizeQuickReplyShortcut(item.shortcut);
    out.push({
      id,
      title,
      ...(shortcut ? { shortcut } : {}),
      message,
      active: item.active !== false,
      order: typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : idx,
      ...(item.createdAt ? { createdAt: String(item.createdAt) } : {}),
      ...(item.updatedAt ? { updatedAt: String(item.updatedAt) } : {}),
    });
  });
  return out
    .sort((a, b) => a.order - b.order)
    .map((item, idx) => ({ ...item, order: idx }));
}

function readLocalQuickReplyState(): {
  list: ChatBotQuickReply[] | null;
  initialized: boolean;
} {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return { list: null, initialized: false };
  }
  try {
    const initialized = localStorage.getItem(CHAT_QUICK_REPLIES_INIT_KEY) === 'true';
    const raw = localStorage.getItem(CHAT_QUICK_REPLIES_STORAGE_KEY);
    if (!raw) return { list: initialized ? [] : null, initialized };
    const parsed = JSON.parse(raw);
    return { list: sanitizeQuickReplyList(parsed), initialized: true };
  } catch {
    return { list: null, initialized: false };
  }
}

export function writeLocalQuickReplyState(list: ChatBotQuickReply[], initialized = true): void {
  const clean = sanitizeQuickReplyList(list);
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(CHAT_QUICK_REPLIES_STORAGE_KEY, JSON.stringify(clean));
      if (initialized) {
        localStorage.setItem(CHAT_QUICK_REPLIES_INIT_KEY, 'true');
      }
      window.dispatchEvent(new CustomEvent(CHAT_QUICK_REPLIES_UPDATED_EVENT, { detail: clean }));
    } catch {}
  }
}

/**
 * Resolves quick replies with ONE-TIME seeding guarantee:
 * - If already initialized (via siteSettings or localStorage), returns the persisted list verbatim
 *   (even if empty because the owner deleted all items).
 * - Only seeds DEFAULT_CHAT_QUICK_REPLIES when never initialized and empty everywhere.
 */
export function resolveQuickRepliesWithOneTimeSeed(siteSettings?: SiteSettings | null): {
  replies: ChatBotQuickReply[];
  wasSeededNow: boolean;
} {
  if (siteSettings && Array.isArray(siteSettings.chatBotQuickReplies)) {
    const cleanSettings = sanitizeQuickReplyList(siteSettings.chatBotQuickReplies);
    if (cleanSettings.length > 0 || siteSettings.chatBotQuickRepliesInitialized === true) {
      return { replies: cleanSettings, wasSeededNow: false };
    }
  }

  const local = readLocalQuickReplyState();
  if (local.list !== null && (local.list.length > 0 || local.initialized)) {
    return { replies: local.list, wasSeededNow: false };
  }

  // First-time ever initialization: seed the 5 defaults once and mark initialized locally
  const seeded = DEFAULT_CHAT_QUICK_REPLIES.map((r, i) => ({ ...r, order: i }));
  writeLocalQuickReplyState(seeded, true);
  return { replies: seeded, wasSeededNow: true };
}

export async function saveQuickRepliesShared(
  nextList: ChatBotQuickReply[],
  options?: {
    siteSettings?: SiteSettings | null;
    onUpdateSettings?: (next: SiteSettings) => Promise<void> | void;
    updatedBy?: string;
  }
): Promise<ChatBotQuickReply[]> {
  const clean = sanitizeQuickReplyList(nextList);
  writeLocalQuickReplyState(clean, true);

  if (options?.onUpdateSettings && options?.siteSettings) {
    try {
      await options.onUpdateSettings({
        ...options.siteSettings,
        chatBotQuickReplies: clean,
        chatBotQuickRepliesInitialized: true,
      });
    } catch {}
  }

  if (db) {
    try {
      await setDoc(
        doc(db, FIRESTORE_QUICK_REPLIES_COLLECTION, FIRESTORE_QUICK_REPLIES_DOC),
        {
          replies: clean,
          initialized: true,
          updatedAt: new Date().toISOString(),
          ...(options?.updatedBy ? { updatedBy: options.updatedBy } : {}),
        },
        { merge: true }
      );
    } catch {}
  }

  return clean;
}

export async function fetchSharedQuickRepliesFromDB(): Promise<{
  replies: ChatBotQuickReply[];
  initialized: boolean;
} | null> {
  if (!db) return null;
  try {
    const snap = await getDoc(
      doc(db, FIRESTORE_QUICK_REPLIES_COLLECTION, FIRESTORE_QUICK_REPLIES_DOC)
    );
    if (!snap.exists()) return null;
    const data = snap.data() as { replies?: unknown; initialized?: boolean };
    const clean = sanitizeQuickReplyList(data?.replies);
    const initialized = Boolean(data?.initialized) || clean.length > 0;
    if (initialized) {
      writeLocalQuickReplyState(clean, true);
    }
    return { replies: clean, initialized };
  } catch {
    return null;
  }
}

export function subscribeSharedQuickReplies(
  onUpdate: (replies: ChatBotQuickReply[], initialized: boolean) => void
): () => void {
  const onLocal = (ev: Event) => {
    const detail = (ev as CustomEvent<ChatBotQuickReply[]>).detail;
    if (Array.isArray(detail)) {
      onUpdate(sanitizeQuickReplyList(detail), true);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(CHAT_QUICK_REPLIES_UPDATED_EVENT, onLocal);
  }

  let unsubFirestore: (() => void) | null = null;
  if (db) {
    try {
      unsubFirestore = onSnapshot(
        doc(db, FIRESTORE_QUICK_REPLIES_COLLECTION, FIRESTORE_QUICK_REPLIES_DOC),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data() as { replies?: unknown; initialized?: boolean };
          const clean = sanitizeQuickReplyList(data?.replies);
          const initialized = Boolean(data?.initialized) || clean.length > 0;
          if (initialized) {
            writeLocalQuickReplyState(clean, true);
            onUpdate(clean, true);
          }
        },
        () => {}
      );
    } catch {}
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(CHAT_QUICK_REPLIES_UPDATED_EVENT, onLocal);
    }
    if (unsubFirestore) {
      try {
        unsubFirestore();
      } catch {}
    }
  };
}

/**
 * Extracts slash query ONLY when '/' is the first character of the composer text.
 * Returns null if text is empty or '/' appears mid-sentence.
 */
export function extractSlashQuickReplyQuery(composerValue: string): string | null {
  if (!composerValue || !composerValue.startsWith('/')) return null;
  // Do not trigger if multiline text already started beyond first slash line
  if (composerValue.includes('\n')) return null;
  return composerValue.slice(1).normalize('NFC').trim();
}

export function filterQuickReplies(
  replies: ChatBotQuickReply[],
  query: string
): ChatBotQuickReply[] {
  const activeOnly = (replies || [])
    .filter((r) => r && r.active !== false)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const q = String(query || '').normalize('NFC').toLowerCase().trim();
  if (!q) return activeOnly;
  const qWithSlash = `/${q}`;

  const matched = activeOnly.filter((r) => {
    const shortcut = normalizeQuickReplyShortcut(r.shortcut).normalize('NFC').toLowerCase();
    const shortcutBare = shortcut.replace(/^\/+/, '');
    const title = String(r.title || '').normalize('NFC').toLowerCase();
    const message = String(r.message || '').normalize('NFC').toLowerCase();
    return (
      (shortcut && (shortcut.includes(qWithSlash) || shortcutBare.includes(q))) ||
      title.includes(q) ||
      message.includes(q)
    );
  });

  // Prioritize shortcut prefix matches first while preserving relative order
  return matched.sort((a, b) => {
    const sa = normalizeQuickReplyShortcut(a.shortcut).toLowerCase().replace(/^\/+/, '');
    const sb = normalizeQuickReplyShortcut(b.shortcut).toLowerCase().replace(/^\/+/, '');
    const aStarts = Boolean(sa && sa.startsWith(q));
    const bStarts = Boolean(sb && sb.startsWith(q));
    if (aStarts && !bStarts) return -1;
    if (!aStarts && bStarts) return 1;
    return (a.order ?? 0) - (b.order ?? 0);
  });
}

function isGenericVisitorLabel(raw?: string): boolean {
  const s = String(raw || '').trim();
  if (!s) return true;
  if (
    /^(?:ভিজিটর|অজ্ঞাত ভিজিটর|স্টোরফ্রন্ট ক্রেতা|ক্রেতা|গ্রাহক|কাস্টমার|messenger\s*(?:ক্রেতা|customer|user)|whatsapp\s*(?:ক্রেতা|customer|user)|instagram\s*(?:ক্রেতা|customer|user)|tiktok\s*(?:ক্রেতা|customer|user)|কমেন্টার|visitor|guest|customer|unknown|anonymous)(?:\s*#[a-z0-9]+)?$/i.test(
      s
    )
  ) {
    return true;
  }
  // If purely phone number or IP, do not echo as customer's personal name
  if (/^(?:\+?88)?0?1[3-9]\d{8}$/.test(s.replace(/[\s-]/g, ''))) return true;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(s)) return true;
  return false;
}

function findLatestOrderForConversation(
  conv?: ChatBotConversation | null,
  orders: Order[] = []
): Order | null {
  if (!conv || !Array.isArray(orders) || orders.length === 0) return null;
  const mem = conv.sessionMemory as Record<string, unknown> | undefined;
  const targetOrderId = String(
    conv.orderId ||
      mem?.pendingOrderId ||
      mem?.orderId ||
      ''
  ).trim();
  if (targetOrderId) {
    const byId = orders.find(
      (o) =>
        o &&
        (String(o.id || '').trim() === targetOrderId ||
          String((o as any).orderNumber || '').trim() === targetOrderId)
    );
    if (byId) return byId;
  }
  const convPhone = canonicalizeBdPhone(conv.customerPhone || '');
  if (!convPhone) return null;
  const phoneOrders = orders
    .filter((o) => {
      if (!o) return false;
      const oPhone = canonicalizeBdPhone((o as any).customerMobile || (o as any).customerPhone || '');
      return Boolean(oPhone && oPhone === convPhone);
    })
    .sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0));
  return phoneOrders[0] || null;
}

export function resolveQuickReplyPlaceholders(
  template: string,
  context: {
    conv?: ChatBotConversation | null;
    orders?: Order[];
    siteSettings?: Partial<SiteSettings> | null;
  }
): string {
  const { conv, orders = [], siteSettings } = context;
  const matchedOrder = findLatestOrderForConversation(conv, orders);

  const candidates = [
    conv?.sessionMemory?.collectedName,
    conv?.profileName,
    conv?.customerName,
    conv ? resolveCustomerDisplayName(conv) : '',
    matchedOrder?.customerName,
  ];
  let customerName = '';
  for (const c of candidates) {
    const trimmed = String(c || '').trim();
    if (trimmed && !isGenericVisitorLabel(trimmed)) {
      customerName = trimmed;
      break;
    }
  }

  const orderIdRaw = String(
    (matchedOrder as any)?.orderNumber ||
      matchedOrder?.id ||
      conv?.orderId ||
      ''
  ).trim();
  const orderId =
    orderIdRaw && !/^(undefined|null|nan)$/i.test(orderIdRaw) ? orderIdRaw : '';

  const totalRaw = (matchedOrder as any)?.totalAmount ?? (matchedOrder as any)?.total;
  const totalNum = typeof totalRaw === 'number' ? totalRaw : Number(totalRaw);
  const total =
    matchedOrder && Number.isFinite(totalNum) && totalNum >= 0
      ? `${Math.round(totalNum)} টাকা`
      : '';

  const shopNameRaw = String(
    siteSettings?.siteNameBn || siteSettings?.siteName || (siteSettings as any)?.storeName || ''
  ).trim();
  const shopName = shopNameRaw || 'KenaX BD';

  let out = String(template || '');

  // If {order_id} is missing, clean preceding '#' so '#{order_id}' doesn't leave a stray '#'
  if (!orderId) {
    out = out.replace(/#\s*\{order_id\}/gi, '');
  }

  out = out
    .replace(/\{customer_name\}/gi, customerName)
    .replace(/\{order_id\}/gi, orderId)
    .replace(/\{total\}/gi, total)
    .replace(/\{shop_name\}/gi, shopName);

  // Clean dangling whitespace/punctuation/empty parens around omitted placeholders while keeping line breaks
  out = out
    .split('\n')
    .map((line) =>
      line
        .replace(/\(\s*\)/g, '')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\s+([।,.!?])/g, '$1')
        .trimEnd()
    )
    .join('\n')
    .trim();

  return out;
}
