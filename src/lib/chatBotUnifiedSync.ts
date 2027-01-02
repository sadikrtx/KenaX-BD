import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import {
  DEFAULT_RETENTION_CONFIG,
  isTestOrderRecord,
} from './chatBotBrainEngine';
import {
  evaluateChatBotRules,
  searchCatalogHierarchicalMatrix,
} from './chatBotRuleMatcher';
import { isPreviewEnvironment } from '../utils/envHelper';
import { canonicalizeBdPhone } from '../utils/phoneUtils';
import { getCalibratedNowIso, getCalibratedNowMs } from '../utils/formatters';
import type { ChatBotOverviewResponse } from './chatBotApiClient';
import type {
  AiBrainConfig,
  ChatBotConversation,
  ChatBotCustomerMemory,
  ChatOfferCardSnapshot,
  ChatBotDailyAggregate,
  ChatBotMessage,
  ChatBotRuleStat,
  ChatMessageButtonItem,
  ChatProductCardSnapshot,
  MessageQuoteSnapshot,
  MessageReactionEntry,
  Order,
  Product,
  SiteSettings,
} from '../types';
import { mergeTypingFields, type TypingActor } from './chatTypingAndPresence.ts';
import { sanitizeMessageButtons } from './chatButtonSets.ts';
import {
  mergeMessageReactions,
  mergeMessageReceiptFields,
  toggleMessageReactionList,
} from './chatMessageInteractions';

import {
  isGenericCustomerName,
  resolveConversationChannel,
} from './chatBotChannelHelpers.ts';
import {
  getCachedStaffMessageAuthor,
  normalizeAiEngineMeta,
  rememberStaffMessageAuthor,
} from './chatBotDisplayLabels.ts';
import {
  applyPersistentReadState,
  applyPersistentReadStateList,
  markConversationSeenPersistently,
} from './chatReadState.ts';
import {
  normalizeConversationProfilePicture,
  pickBestProfilePictureUrl,
  resolveConversationProfilePicture,
  resolveProfilePictureFromRecord,
} from './chatProfilePicture.ts';
import {
  isConversationNeedsReply,
  isConversationTodayDhaka,
  isConversationUnanswered,
  parseInboxTimestampMs,
  resolveConversationLastActivityMs,
  sortInboxConversations,
  type InboxSortKey,
} from './inboxSortFilterHelpers.ts';

export function isGenericStaffFallback(v?: string | null): boolean {
  const s = String(v || '').trim().toLowerCase();
  return (
    !s ||
    s === 'admin' ||
    s === 'staff' ||
    s === 'xadik' ||
    s === 'xadik ai' ||
    s === 'human' ||
    s === 'মানুষ' ||
    s === 'support' ||
    s === 'support team' ||
    s === 'সাপোর্ট টিম'
  );
}

export function pickPreferredStaffName(...candidates: Array<string | null | undefined>): string | undefined {
  for (const c of candidates) {
    if (!isGenericStaffFallback(c)) return String(c).trim();
  }
  for (const c of candidates) {
    const trimmed = String(c || '').trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

const PLACEHOLDER_NAMES = new Set([
  '',
  'ভিজিটর',
  'অজ্ঞাত ভিজিটর',
  'স্টোরফ্রন্ট ক্রেতা',
  'ক্রেতা',
  'কাস্টমার',
  'messenger ক্রেতা',
  'messenger customer',
  'whatsapp ক্রেতা',
  'instagram ক্রেতা',
  'tiktok ক্রেতা',
  'কমেন্টার',
  'guest',
  'visitor',
  'unknown',
  'customer',
]);

function isPlaceholderCustomerName(name?: string | null): boolean {
  const clean = String(name || '').trim().toLowerCase();
  return PLACEHOLDER_NAMES.has(clean) || isGenericCustomerName(name);
}

function getConvCanonicalPhone(conv?: Partial<ChatBotConversation> | null): string {
  if (!conv) return '';
  const direct = canonicalizeBdPhone(conv.customerPhone);
  if (direct) return direct;
  return canonicalizeBdPhone(conv.sessionMemory?.collectedPhone);
}

export function getCustomerMergeKey(conv?: Partial<ChatBotConversation> | null): string {
  if (resolveConversationChannel(conv) === 'comments') {
    const cid = String(conv?.commentId || conv?.id || '').trim();
    return `comment:${cid || 'unknown'}`;
  }
  const phone = getConvCanonicalPhone(conv);
  if (phone) return `phone:${phone}`;
  const sid = String(conv?.sessionId || conv?.id || '').trim();
  return `session:${sid || 'unknown'}`;
}

export function getCanonicalThreadId(customerPhone?: string | null, fallbackId?: string): string {
  const phone = canonicalizeBdPhone(customerPhone);
  if (phone) return `cust-${phone}`;
  return String(fallbackId || '').trim();
}

function normalizeSourceShort(src?: string | null): string {
  const low = String(src || '').trim().toLowerCase();
  if (!low || low === 'customer' || low === 'user') return '';
  if (low.includes('xadik')) return 'XADIK';
  if (low.includes('gemini')) return 'Gemini';
  if (low.includes('openai') || low.includes('gpt')) return 'OpenAI';
  if (low.includes('claude') || low.includes('anthropic')) return 'Claude';
  if (low.includes('grok') || low.includes('xai')) return 'Grok';
  if (low.includes('muse') || low.includes('custom')) return 'Custom';
  if (low === 'human' || low === 'staff') return 'Human';
  if (low.includes('kenax') || low.includes('built')) return 'Built-in';
  return String(src || '').trim();
}

export function mergeDuplicateCustomerThreads(
  convs: ChatBotConversation[]
): ChatBotConversation[] {
  const groups = new Map<string, { customerKey: string; items: ChatBotConversation[] }>();
  for (const c of convs || []) {
    if (!c || typeof c !== 'object' || !c.id) continue;
    const ch = resolveConversationChannel(c);
    const customerKey = getCustomerMergeKey(c);
    // Preserve channel identity: Messenger/WhatsApp/Comments never merge into Website threads
    const groupKey = ch === 'website' ? customerKey : `${ch}::${customerKey}`;
    const bucket = groups.get(groupKey);
    if (bucket) bucket.items.push(c);
    else groups.set(groupKey, { customerKey, items: [c] });
  }

  const out: ChatBotConversation[] = [];
  for (const { customerKey: key, items: group } of groups.values()) {
    if (group.length === 1) {
      const only = group[0];
      const canonicalPhone = getConvCanonicalPhone(only);
      const normalizedSingleMsgs = (only.messages || []).filter(Boolean).map((m) => {
        const anyM = m as ChatBotMessage & { eventType?: string };
        const isMerchantHuman =
          anyM.eventType === 'human_reply' ||
          anyM.eventType === 'merchant_reply' ||
          m.sourceBot === 'xadik_human' ||
          String(m.sourceBotLabel || '').includes('মানুষ · XADIK');
        if (!isMerchantHuman) return m;
        return {
          ...m,
          sender: 'staff' as const,
          sourceBot: 'xadik_human',
          sourceBotLabel: 'মানুষ · XADIK',
        };
      });
      const messages = dedupeConversationMessages(normalizedSingleMsgs).sort(
        (a, b) => parseInboxTimestampMs(a.timestamp) - parseInboxTimestampMs(b.timestamp)
      );
      const srcSet = new Set<string>();
      for (const m of messages) {
        if (m.sender === 'customer') continue;
        const lbl = normalizeSourceShort(m.sender === 'staff' ? 'human' : m.sourceBot || m.sourceBotLabel || only.sourceBot || only.botId);
        if (lbl) srcSet.add(lbl);
      }
      const singlePic = resolveConversationProfilePicture({
        ...only,
        messages,
      });
      out.push(
        normalizeConversationProfilePicture({
          ...only,
          ...(singlePic ? { profilePictureUrl: singlePic } : {}),
          customerPhone: canonicalPhone || only.customerPhone,
          customerKey: key,
          mergedIds: only.mergedIds?.length ? Array.from(new Set([only.id, ...only.mergedIds])) : [only.id],
          mergedSources: Array.from(srcSet),
          messages,
        })
      );
      continue;
    }

    // Sort threads oldest -> newest by canonical lastActivityAt with deterministic tie-breakers
    const sorted = [...group].sort((a, b) => {
      const diff =
        resolveConversationLastActivityMs(a) - resolveConversationLastActivityMs(b);
      if (diff !== 0) return diff;
      const aLocal = String(a.id || '').startsWith('sf-conv-') ? 0 : 1;
      const bLocal = String(b.id || '').startsWith('sf-conv-') ? 0 : 1;
      if (aLocal !== bLocal) return aLocal - bLocal;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });
    const newest = sorted[sorted.length - 1];
    // Prefer newest non-sf-conv-* server thread ID so backend API calls target a real server conversation
    const serverThreads = sorted.filter((c) => !String(c.id || '').startsWith('sf-conv-'));
    const primary = serverThreads.length > 0 ? serverThreads[serverThreads.length - 1] : newest;

    const mergedIdsSet = new Set<string>();
    const allMsgs: ChatBotMessage[] = [];
    let bestName = '';
    let bestAddress = '';
    let earliestCreatedAt = sorted[0].createdAt || sorted[0].updatedAt || new Date().toISOString();
    let latestUpdatedAt = newest.updatedAt || newest.createdAt || earliestCreatedAt;
    let totalUnread = 0;
    let anyBlocked = false;
    let anyTest = false;
    let anyOrdered = false;
    let orderId: string | undefined;
    let mergedSessionMemory: ChatBotConversation['sessionMemory'] = {};
    let latestTakeover = false;
    let latestHumanRequested = false;
    let latestHumanReqAt = '';
    let visitorIp = primary.visitorIp || 'browser';

    for (const c of sorted) {
      mergedIdsSet.add(c.id);
      if (Array.isArray(c.mergedIds)) {
        for (const mid of c.mergedIds) if (mid) mergedIdsSet.add(mid);
      }
      if (!bestName && !isPlaceholderCustomerName(c.customerName)) {
        bestName = String(c.customerName).trim();
      } else if (!isPlaceholderCustomerName(c.customerName)) {
        bestName = String(c.customerName).trim();
      }
      if (c.customerAddress && String(c.customerAddress).trim()) {
        bestAddress = String(c.customerAddress).trim();
      }
      if (c.createdAt && (!earliestCreatedAt || Date.parse(c.createdAt) < Date.parse(earliestCreatedAt))) {
        earliestCreatedAt = c.createdAt;
      }
      const cUpd = c.updatedAt || c.createdAt || '';
      if (cUpd && (!latestUpdatedAt || Date.parse(cUpd) > Date.parse(latestUpdatedAt))) {
        latestUpdatedAt = cUpd;
      }
      totalUnread += Number(c.unreadCount || 0);
      if (c.customerBlocked || c.isBlockedIp) anyBlocked = true;
      if (c.isTest) anyTest = true;
      if (c.outcome === 'ordered' || c.orderId) {
        anyOrdered = true;
        if (c.orderId) orderId = c.orderId;
      }
      // Track humanTakeover & humanRequested strictly in chronological order so stale threads never flip Human 0->1
      if (c.humanTakeover === true) {
        latestTakeover = true;
        latestHumanRequested = false;
        latestHumanReqAt = '';
      } else if (c.humanTakeover === false) {
        latestTakeover = false;
      }
      if (!latestTakeover) {
        if (c.humanRequested === true) {
          latestHumanRequested = true;
          latestHumanReqAt = c.humanRequestedAt || c.updatedAt || c.createdAt || latestHumanReqAt;
        } else if (c.humanRequested === false) {
          latestHumanRequested = false;
          latestHumanReqAt = '';
        } else if (c.outcome !== 'agent_handoff') {
          // A newer normal inquiry/order thread without explicit handoff clears an older stale request
          const reqMs = Date.parse(latestHumanReqAt || '') || 0;
          const cMs = Date.parse(c.updatedAt || c.createdAt || '') || 0;
          if (reqMs && cMs > reqMs) {
            latestHumanRequested = false;
            latestHumanReqAt = '';
          }
        }
      }
      if (c.visitorIp && c.visitorIp !== 'unknown' && c.visitorIp !== 'browser') {
        visitorIp = c.visitorIp;
      }
      if (c.sessionMemory && typeof c.sessionMemory === 'object') {
        mergedSessionMemory = { ...mergedSessionMemory, ...c.sessionMemory };
      }
      for (const m of c.messages || []) {
        if (!m) continue;
        const anyM = m as ChatBotMessage & { eventType?: string };
        const isMerchantHuman =
          anyM.eventType === 'human_reply' ||
          anyM.eventType === 'merchant_reply' ||
          m.sourceBot === 'xadik_human' ||
          String(m.sourceBotLabel || '').includes('মানুষ · XADIK');
        const effectiveSender = isMerchantHuman ? ('staff' as const) : m.sender;
        // Preserve each message's exact sourceBot/sourceBotLabel from its original thread
        const msgSourceBot = isMerchantHuman
          ? 'xadik_human'
          : effectiveSender === 'staff'
            ? 'human'
            : effectiveSender === 'customer'
              ? 'customer'
              : m.sourceBot || c.sourceBot || c.botId;
        const msgSourceLabel = isMerchantHuman
          ? 'মানুষ · XADIK'
          : effectiveSender === 'staff'
            ? m.sourceBotLabel || 'Human'
            : effectiveSender === 'customer'
              ? m.sourceBotLabel || 'Customer'
              : m.sourceBotLabel || c.sourceBotLabel;
        allMsgs.push({
          ...m,
          sender: effectiveSender,
          sourceBot: msgSourceBot,
          sourceBotLabel: msgSourceLabel,
        });
      }
    }

    // Sort all messages chronologically ascending, then idempotently dedupe
    const sortedMsgs = allMsgs.sort(
      (a, b) => (Date.parse(a.timestamp || '') || 0) - (Date.parse(b.timestamp || '') || 0)
    );
    const mergedMessages = dedupeConversationMessages(sortedMsgs);

    const lastMsgTs = mergedMessages.length > 0 ? mergedMessages[mergedMessages.length - 1].timestamp : '';
    if (lastMsgTs && Date.parse(lastMsgTs) > Date.parse(latestUpdatedAt)) {
      latestUpdatedAt = lastMsgTs;
    }

    const srcSet = new Set<string>();
    for (const m of mergedMessages) {
      if (m.sender === 'customer') continue;
      const lbl = normalizeSourceShort(m.sender === 'staff' ? 'human' : m.sourceBot || m.sourceBotLabel);
      if (lbl) srcSet.add(lbl);
    }

    const canonicalPhone = getConvCanonicalPhone(newest) || key.replace(/^phone:/, '');
    const humanRequested = !latestTakeover && latestHumanRequested;
    const lastNonCustomerMsg = [...mergedMessages].reverse().find((m) => m.sender !== 'customer');
    const resolvedOutcome = anyOrdered
      ? 'ordered'
      : humanRequested
        ? 'agent_handoff'
        : newest.outcome === 'agent_handoff' && !humanRequested
          ? 'inquiry'
          : newest.outcome || primary.outcome || 'inquiry';

    const bestProfilePicture = pickBestProfilePictureUrl(
      newest,
      primary,
      ...[...sorted].reverse(),
      { messages: mergedMessages }
    );

    out.push(
      applyPersistentReadState(
        normalizeConversationProfilePicture({
          ...primary,
          id: primary.id,
          ...(bestProfilePicture ? { profilePictureUrl: bestProfilePicture } : {}),
          customerPhone: key.startsWith('phone:') ? canonicalPhone : primary.customerPhone,
          customerName: bestName || newest.customerName || primary.customerName || 'অজ্ঞাত ভিজিটর',
          customerAddress: bestAddress || primary.customerAddress,
          visitorIp,
          botId: newest.botId || primary.botId,
          botName: newest.botName || primary.botName,
          sourceBot:
            lastNonCustomerMsg && lastNonCustomerMsg.sender === 'bot'
              ? lastNonCustomerMsg.sourceBot || newest.sourceBot || primary.sourceBot
              : newest.sourceBot || primary.sourceBot,
          sourceBotLabel:
            lastNonCustomerMsg && lastNonCustomerMsg.sender === 'bot'
              ? lastNonCustomerMsg.sourceBotLabel || newest.sourceBotLabel || primary.sourceBotLabel
              : newest.sourceBotLabel || primary.sourceBotLabel,
          outcome: resolvedOutcome,
          orderId: orderId || primary.orderId,
          humanTakeover: latestTakeover,
          takenOverBy: latestTakeover
            ? pickPreferredStaffName(
                ...sorted.map((item) => item.takenOverBy).reverse(),
                ...mergedMessages
                  .filter((m) => m.sender === 'staff' || m.senderType === 'staff')
                  .map((m) => m.staffName)
                  .reverse()
              )
            : undefined,
          takenOverAt: latestTakeover ? newest.takenOverAt || primary.takenOverAt : undefined,
          humanRequested,
          humanRequestedAt: humanRequested ? latestHumanReqAt : undefined,
          unreadCount: totalUnread,
          customerBlocked: anyBlocked,
          isBlockedIp: anyBlocked,
          channel: newest.channel || primary.channel,
          channelLabel: newest.channelLabel || primary.channelLabel,
          messengerPsid: newest.messengerPsid || primary.messengerPsid,
          pageId: newest.pageId || primary.pageId,
          profileName: newest.profileName || primary.profileName,
          username: newest.username || primary.username,
          commentId: newest.commentId || primary.commentId,
          postId: newest.postId || primary.postId,
          postTitle: newest.postTitle || primary.postTitle,
          videoTitle: newest.videoTitle || primary.videoTitle,
          isComment: Boolean(newest.isComment || primary.isComment),
          isTest: anyTest,
          sessionMemory: {
            ...mergedSessionMemory,
            ...(key.startsWith('phone:') ? { collectedPhone: canonicalPhone } : {}),
          },
          messages: mergedMessages,
          createdAt: earliestCreatedAt,
          updatedAt: latestUpdatedAt,
          customerKey: key,
          mergedIds: Array.from(mergedIdsSet),
          mergedSources: Array.from(srcSet),
        })
      )
    );
  }

  return sortInboxConversations(out, 'newest');
}

export function mergeDuplicateCustomerMemories(
  memories: ChatBotCustomerMemory[]
): ChatBotCustomerMemory[] {
  const groups = new Map<string, ChatBotCustomerMemory[]>();
  for (const m of memories || []) {
    if (!m || !m.phone) continue;
    const canon = canonicalizeBdPhone(m.phone);
    const key = canon || String(m.phone).trim();
    const list = groups.get(key);
    if (list) list.push(m);
    else groups.set(key, [m]);
  }
  const out: ChatBotCustomerMemory[] = [];
  for (const [key, group] of groups.entries()) {
    const sorted = [...group].sort(
      (a, b) =>
        (Date.parse((b as any).updatedAt || b.lastOrderDate || '') || 0) -
        (Date.parse((a as any).updatedAt || a.lastOrderDate || '') || 0)
    );
    const newest = sorted[0];
    const orderIds = new Set<string>();
    const products = new Set<string>();
    const historyById = new Map<string, NonNullable<ChatBotCustomerMemory['orderHistory']>[number]>();
    let bestName = '';
    let bestAddr = '';
    let bestArea = '';
    let bestDistrict = '';
    let bestNotes = '';
    let lastOrderDate = '';
    let maxOrderCount = 0;

    for (const m of [...sorted].reverse()) {
      if (m.name && !isPlaceholderCustomerName(m.name)) bestName = m.name;
      if (m.address) bestAddr = m.address;
      if (m.area) bestArea = m.area;
      if (m.district) bestDistrict = m.district;
      if (m.notes) bestNotes = m.notes;
      if (m.lastOrderDate && (!lastOrderDate || Date.parse(m.lastOrderDate) > Date.parse(lastOrderDate))) {
        lastOrderDate = m.lastOrderDate;
      }
      maxOrderCount = Math.max(maxOrderCount, Number(m.totalOrders || m.orderCount || 0));
      for (const oid of m.pastOrderIds || []) if (oid) orderIds.add(String(oid));
      for (const p of m.productsBought || []) if (p) products.add(String(p));
      for (const h of m.orderHistory || []) if (h?.orderId) historyById.set(h.orderId, h);
    }

    const totalOrders = Math.max(maxOrderCount, orderIds.size, historyById.size);
    out.push({
      ...newest,
      phone: key,
      name: bestName || newest.name,
      address: bestAddr || newest.address,
      area: bestArea || newest.area,
      district: bestDistrict || newest.district,
      notes: bestNotes || newest.notes,
      pastOrderIds: Array.from(orderIds),
      productsBought: Array.from(products),
      orderHistory: Array.from(historyById.values()),
      orderCount: totalOrders,
      totalOrders,
      lastOrderDate: lastOrderDate || newest.lastOrderDate,
    });
  }
  return out;
}

export const CHATBOT_CONVS_STORAGE_KEY = 'kenax_chatbot_unified_conversations_v1';
export const CHATBOT_INBOX_CACHE_STORAGE_KEY = 'kenax_chatbot_inbox_cache_v1';
export const CHATBOT_RUNTIME_STORAGE_KEY = 'kenax_chatbot_runtime_snapshot_v1';
export const CHATBOT_UNIFIED_UPDATED_EVENT = 'kenax-chatbot-unified-updated';
const CHATBOT_RUNTIME_DOC_ID = 'chatBotRuntime';

export function cacheInboxSnapshot(items: ChatBotConversation[]): void {
  if (typeof window === 'undefined' || !Array.isArray(items)) return;
  try {
    const merged = mergeDuplicateCustomerThreads(items);
    localStorage.setItem(
      CHATBOT_INBOX_CACHE_STORAGE_KEY,
      JSON.stringify({ updatedAt: getCalibratedNowIso(), items: merged.slice(0, 120) })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function readCachedInboxSnapshot(): ChatBotConversation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CHATBOT_INBOX_CACHE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
    const valid = list.filter((c: any) => c && typeof c === 'object' && typeof c.id === 'string');
    const merged = mergeDuplicateCustomerThreads(valid);
    if (merged.length < valid.length) {
      try {
        localStorage.setItem(
          CHATBOT_INBOX_CACHE_STORAGE_KEY,
          JSON.stringify({ updatedAt: getCalibratedNowIso(), items: merged.slice(0, 120) })
        );
      } catch {
        // Ignore storage quota errors
      }
    }
    return merged;
  } catch {
    return [];
  }
}

export interface ChatBotRuntimeSnapshot {
  brains?: AiBrainConfig[];
  connectedCount?: number;
  activeBrainId?: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
  updatedAt?: string;
}

const CHATBOT_SYNC_CHANNEL = 'kenax_chatbot_sync_v1';
let sharedSyncChannel: BroadcastChannel | null = null;
function getSyncChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!sharedSyncChannel) {
    try {
      sharedSyncChannel = new BroadcastChannel(CHATBOT_SYNC_CHANNEL);
    } catch {
      sharedSyncChannel = null;
    }
  }
  return sharedSyncChannel;
}

export function notifyChatBotUnifiedUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHATBOT_UNIFIED_UPDATED_EVENT));
  }
  try {
    getSyncChannel()?.postMessage({ type: 'unified_updated', at: getCalibratedNowIso() });
  } catch {}
}

export function subscribeChatBotUnifiedSync(listener: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === CHATBOT_CONVS_STORAGE_KEY || e.key === CHATBOT_INBOX_CACHE_STORAGE_KEY) {
      listener();
    }
  };
  const ch = getSyncChannel();
  const onChannel = () => listener();
  if (typeof window !== 'undefined') {
    window.addEventListener(CHATBOT_UNIFIED_UPDATED_EVENT, listener);
    window.addEventListener('storage', onStorage);
  }
  if (ch) {
    ch.addEventListener('message', onChannel);
  }
  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(CHATBOT_UNIFIED_UPDATED_EVENT, listener);
      window.removeEventListener('storage', onStorage);
    }
    if (ch) {
      ch.removeEventListener('message', onChannel);
    }
  };
}

export function isJsonContentResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return ct.toLowerCase().includes('application/json');
}

export function loadUnifiedBotConversations(): ChatBotConversation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CHATBOT_CONVS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter((c) => c && typeof c === 'object' && typeof c.id === 'string');
    const merged = mergeDuplicateCustomerThreads(valid);
    // Persist deduplicated merge back to localStorage when duplicates were collapsed
    if (merged.length < valid.length) {
      try {
        localStorage.setItem(CHATBOT_CONVS_STORAGE_KEY, JSON.stringify(merged.slice(0, 150)));
      } catch {
        // Ignore storage quota errors
      }
    }
    return applyPersistentReadStateList(merged);
  } catch {
    return [];
  }
}

export function saveUnifiedBotConversations(convs: ChatBotConversation[]) {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = sortInboxConversations(convs, 'newest').slice(0, 150);
    localStorage.setItem(CHATBOT_CONVS_STORAGE_KEY, JSON.stringify(trimmed));
    notifyChatBotUnifiedUpdated();
  } catch {
    // Ignore storage quota errors
  }
}

function collectMatchingThreadSelector(
  list: ChatBotConversation[],
  convId: string
): { targetIds: Set<string>; canonicalPhone: string } {
  const targetIds = new Set<string>(convId ? [convId] : []);
  let canonicalPhone = '';
  for (const c of list) {
    const cMerged = Array.isArray(c.mergedIds) ? c.mergedIds : [];
    if (c.id === convId || (convId && cMerged.includes(convId))) {
      targetIds.add(c.id);
      for (const mid of cMerged) if (mid) targetIds.add(mid);
      const p = getConvCanonicalPhone(c);
      if (p) canonicalPhone = p;
    }
  }
  if (!canonicalPhone && convId.startsWith('cust-')) {
    canonicalPhone = canonicalizeBdPhone(convId.slice(5));
  }
  if (canonicalPhone) {
    for (const c of list) {
      if (getConvCanonicalPhone(c) === canonicalPhone) {
        targetIds.add(c.id);
        for (const mid of c.mergedIds || []) if (mid) targetIds.add(mid);
      }
    }
  }
  return { targetIds, canonicalPhone };
}

function isThreadMatchedBySelector(
  c: ChatBotConversation,
  selector: { targetIds: Set<string>; canonicalPhone: string }
): boolean {
  if (selector.targetIds.has(c.id)) return true;
  if (Array.isArray(c.mergedIds) && c.mergedIds.some((mid) => selector.targetIds.has(mid))) return true;
  if (selector.canonicalPhone && getConvCanonicalPhone(c) === selector.canonicalPhone) return true;
  return false;
}

export function recordStorefrontChatExchange(params: {
  conversationId?: string;
  customerText: string;
  botReplyText: string;
  botId?: string;
  botName?: string;
  sourceBot?: string;
  sourceBotLabel?: string;
  customerName?: string;
  customerPhone?: string;
  outcome?: ChatBotConversation['outcome'];
  orderId?: string;
  matchedRuleId?: string;
  humanRequested?: boolean;
  isTest?: boolean;
  customerMessageId?: string;
  botMessageId?: string;
  timestamp?: string;
  suggestedProducts?: ChatProductCardSnapshot[];
  suggestedProductIds?: string[];
  aiEngine?: string;
  aiEngineLabel?: string;
  customerReplyTo?: MessageQuoteSnapshot;
  customerAiReaction?: MessageReactionEntry;
  botReplyTo?: MessageQuoteSnapshot;
  botButtons?: ChatMessageButtonItem[];
  buttonSetId?: string;
  buttonSetName?: string;
}): string {
  const nowIso =
    params.timestamp && !Number.isNaN(Date.parse(params.timestamp))
      ? params.timestamp
      : getCalibratedNowIso();
  const nowMs = Date.parse(nowIso) || getCalibratedNowMs();
  const canonicalPhone = canonicalizeBdPhone(params.customerPhone);
  const existingList = loadUnifiedBotConversations();
  // Match existing thread by canonical phone first (1 customer = 1 thread), else by conversationId
  const phoneIdx = canonicalPhone
    ? existingList.findIndex((c) => getConvCanonicalPhone(c) === canonicalPhone)
    : -1;
  const idIdx = params.conversationId
    ? existingList.findIndex(
        (c) => c.id === params.conversationId || (Array.isArray(c.mergedIds) && c.mergedIds.includes(params.conversationId!))
      )
    : -1;
  const idx = phoneIdx >= 0 ? phoneIdx : idIdx;
  const existing = idx >= 0 ? existingList[idx] : null;
  const convId =
    existing?.id ||
    params.conversationId ||
    (canonicalPhone
      ? getCanonicalThreadId(canonicalPhone)
      : `sf-conv-${nowMs}-${Math.random().toString(36).slice(2, 7)}`);
  const srcBot = params.sourceBot || existing?.sourceBot || params.botId || 'kenax';
  const srcLabel = params.sourceBotLabel || existing?.sourceBotLabel || params.botName || 'KenaX Built-in';

  const userItem: ChatBotMessage = {
    id: params.customerMessageId || `msg-u-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
    sender: 'customer',
    sourceBot: 'customer',
    sourceBotLabel: 'Customer',
    text: params.customerText,
    timestamp: nowIso,
    ...(params.customerReplyTo
      ? {
          replyTo: params.customerReplyTo,
          replyToMessageId: params.customerReplyTo.messageId,
        }
      : {}),
    ...(params.customerAiReaction
      ? {
          messageReactions: [params.customerAiReaction],
          aiReaction: params.customerAiReaction,
        }
      : {}),
  };
  const nextMessages: ChatBotMessage[] = [...(existing?.messages || []), userItem];
  if (params.botReplyText && params.botReplyText.trim()) {
    const resolvedAiMeta = normalizeAiEngineMeta(
      params.aiEngine || params.sourceBot || srcBot,
      params.botName || existing?.botName,
      params.aiEngineLabel || params.sourceBotLabel || srcLabel
    );
    const botItem: ChatBotMessage = {
      id: params.botMessageId || `msg-b-${nowMs + 1}-${Math.random().toString(36).slice(2, 5)}`,
      sender: 'bot',
      senderType: 'ai',
      sourceBot: params.sourceBot || srcBot,
      sourceBotLabel: params.sourceBotLabel || srcLabel,
      aiEngine: params.aiEngine || resolvedAiMeta.aiEngine,
      aiEngineLabel: params.aiEngineLabel || resolvedAiMeta.aiEngineLabel,
      text: params.botReplyText,
      ruleMatchedId: params.matchedRuleId,
      readStatus: 'read',
      timestamp: new Date(nowMs + 1).toISOString(),
      ...(Array.isArray(params.suggestedProducts) && params.suggestedProducts.length > 0
        ? {
            suggestedProducts: params.suggestedProducts,
            productCards: params.suggestedProducts,
          }
        : {}),
      ...(params.botReplyTo
        ? {
            replyTo: params.botReplyTo,
            replyToMessageId: params.botReplyTo.messageId,
          }
        : {}),
      ...(Array.isArray(params.suggestedProductIds) && params.suggestedProductIds.length > 0
        ? { suggestedProductIds: params.suggestedProductIds }
        : {}),
      ...(() => {
        const cleanBtns = sanitizeMessageButtons(params.botButtons);
        return cleanBtns.length > 0
          ? {
              buttons: cleanBtns,
              ...(params.buttonSetId ? { buttonSetId: params.buttonSetId } : {}),
              ...(params.buttonSetName ? { buttonSetName: params.buttonSetName } : {}),
            }
          : {};
      })(),
    };
    nextMessages.push(botItem);
  }
  const dedupedMessages = dedupeConversationMessages(nextMessages);

  const humanRequested = Boolean(
    params.humanRequested ||
      params.outcome === 'agent_handoff' ||
      (existing?.humanRequested && !existing?.humanTakeover)
  );

  const existingCustomerCount = (existing?.messages || []).filter(
    (m) => m.sender === 'customer' || m.senderType === 'customer'
  ).length;
  const nextCustomerCount = dedupedMessages.filter(
    (m) => m.sender === 'customer' || m.senderType === 'customer'
  ).length;
  const addedCustomerMessage = nextCustomerCount > existingCustomerCount;

  const rawNextConv: ChatBotConversation = {
    id: convId,
    customerPhone:
      params.customerPhone || existing?.customerPhone || 'ভিজিটর',
    customerName:
      params.customerName || existing?.customerName || 'স্টোরফ্রন্ট ক্রেতা',
    visitorIp: existing?.visitorIp || 'browser',
    botId: existing?.botId || params.botId || 'brain-kenax-default',
    botName: existing?.botName || params.botName || 'KenaX AI Assistant',
    sourceBot: existing?.sourceBot || srcBot,
    sourceBotLabel: existing?.sourceBotLabel || srcLabel,
    messages: dedupedMessages.slice(-60),
    sessionMemory: existing?.sessionMemory || {},
    outcome:
      params.outcome ||
      (params.orderId ? 'ordered' : humanRequested ? 'agent_handoff' : existing?.outcome || 'inquiry'),
    orderId: params.orderId || existing?.orderId,
    isTest: Boolean(params.isTest || existing?.isTest),
    humanTakeover: existing?.humanTakeover || false,
    takenOverBy: existing?.takenOverBy,
    takenOverAt: existing?.takenOverAt,
    humanRequested,
    humanRequestedAt: humanRequested ? existing?.humanRequestedAt || nowIso : undefined,
    unreadCount: addedCustomerMessage
      ? (existing?.unreadCount || 0) + 1
      : existing?.unreadCount || 0,
    customerBlocked: existing?.customerBlocked || false,
    customerTyping: false,
    customerTypingAt: undefined,
    ...(existing?.staffTyping !== undefined ? { staffTyping: existing.staffTyping } : {}),
    ...(existing?.staffTypingAt !== undefined ? { staffTypingAt: existing.staffTypingAt } : {}),
    ...(existing?.profilePictureUrl ? { profilePictureUrl: existing.profilePictureUrl } : {}),
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };
  const nextConv = applyPersistentReadState(
    normalizeConversationProfilePicture(rawNextConv, existing),
    existing
  );

  const rawNextList =
    idx >= 0
      ? existingList.map((item, i) => (i === idx ? nextConv : item))
      : [nextConv, ...existingList];
  // If a visitor thread just acquired a phone matching an existing customer thread, collapse them cleanly
  const mergedNextList = mergeDuplicateCustomerThreads(
    rawNextList.map((item, i) => {
      if (!canonicalPhone) return item;
      if (item.id === nextConv.id) {
        return { ...item, customerPhone: canonicalPhone };
      }
      if (phoneIdx >= 0 && idIdx >= 0 && idIdx !== phoneIdx && i === idIdx) {
        return { ...item, customerPhone: canonicalPhone };
      }
      return item;
    })
  );
  saveUnifiedBotConversations(mergedNextList);
  const resolved = canonicalPhone
    ? mergedNextList.find((c) => getConvCanonicalPhone(c) === canonicalPhone)
    : mergedNextList.find((c) => c.id === convId);
  return resolved?.id || convId;
}

export function addUnifiedStaffReply(
  convId: string,
  text: string,
  staffName = 'Staff',
  imageUrl?: string,
  options?: {
    messageId?: string;
    sourceBot?: string;
    sourceBotLabel?: string;
    eventType?: 'human_reply' | 'merchant_reply';
    timestamp?: string;
    staffId?: string;
    replyTo?: MessageQuoteSnapshot;
    replyToMessageId?: string;
    deliveryStatus?: ChatBotMessage['deliveryStatus'];
    deliveryError?: string;
    productCards?: ChatProductCardSnapshot[];
    suggestedProducts?: ChatProductCardSnapshot[];
    suggestedProductIds?: string[];
    offerCard?: ChatOfferCardSnapshot;
    offerCards?: ChatOfferCardSnapshot[];
    orderFormUrl?: string;
    orderFormCard?: ChatBotMessage['orderFormCard'];
    buttons?: ChatMessageButtonItem[];
    buttonSetId?: string;
    buttonSetName?: string;
    messageType?: string;
  }
): ChatBotConversation | null {
  const list = loadUnifiedBotConversations();
  const selector = collectMatchingThreadSelector(list, convId);
  const firstIdx = list.findIndex((c) => isThreadMatchedBySelector(c, selector));
  if (firstIdx < 0) return null;
  const nowIso =
    options?.timestamp && !Number.isNaN(Date.parse(options.timestamp))
      ? options.timestamp
      : getCalibratedNowIso();
  const nowMs = Date.parse(nowIso) || getCalibratedNowMs();
  const isMerchantXadik =
    options?.eventType === 'human_reply' ||
    options?.eventType === 'merchant_reply' ||
    options?.sourceBot === 'xadik_human' ||
    String(options?.sourceBotLabel || '').includes('মানুষ · XADIK');
  const initialDeliveryStatus: ChatBotMessage['deliveryStatus'] =
    options?.deliveryStatus || 'sending';
  const cards =
    Array.isArray(options?.productCards) && options.productCards.length > 0
      ? options.productCards
      : Array.isArray(options?.suggestedProducts) && options.suggestedProducts.length > 0
        ? options.suggestedProducts
        : undefined;
  const cardIds =
    Array.isArray(options?.suggestedProductIds) && options.suggestedProductIds.length > 0
      ? options.suggestedProductIds
      : cards
        ? cards.map((c) => c.id).filter(Boolean)
        : undefined;
  const nextMsg: ChatBotMessage = {
    id: options?.messageId || `staff-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
    externalMessageId: options?.messageId || undefined,
    sender: 'staff' as const,
    senderType: 'staff' as const,
    sourceBot: isMerchantXadik ? 'xadik_human' : options?.sourceBot || 'human',
    sourceBotLabel: isMerchantXadik ? 'মানুষ · XADIK' : options?.sourceBotLabel || 'Human',
    ...(options?.eventType ? { eventType: options.eventType } : {}),
    text: text.trim(),
    staffName: isMerchantXadik ? staffName || 'XADIK' : staffName,
    ...(options?.staffId ? { staffId: options.staffId } : {}),
    imageUrl: imageUrl || undefined,
    ...(cards ? { productCards: cards, suggestedProducts: cards } : {}),
    ...(cardIds ? { suggestedProductIds: cardIds } : {}),
    ...(options?.offerCard
      ? {
          offerCard: options.offerCard,
          offerCards:
            Array.isArray(options.offerCards) && options.offerCards.length > 0
              ? options.offerCards
              : [options.offerCard],
        }
      : Array.isArray(options?.offerCards) && options.offerCards.length > 0
        ? {
            offerCard: options.offerCards[0],
            offerCards: options.offerCards,
          }
        : {}),
    ...(options?.orderFormUrl ? { orderFormUrl: options.orderFormUrl } : {}),
    ...(options?.orderFormCard ? { orderFormCard: options.orderFormCard } : {}),
    ...(() => {
      const cleanBtns = sanitizeMessageButtons(options?.buttons);
      return cleanBtns.length > 0
        ? {
            buttons: cleanBtns,
            ...(options?.buttonSetId ? { buttonSetId: options.buttonSetId } : {}),
            ...(options?.buttonSetName ? { buttonSetName: options.buttonSetName } : {}),
          }
        : {};
    })(),
    ...(options?.messageType ? { messageType: options.messageType } : {}),
    deliveryStatus: initialDeliveryStatus,
    syncStatus:
      initialDeliveryStatus === 'sent' ||
      initialDeliveryStatus === 'delivered' ||
      initialDeliveryStatus === 'seen'
        ? 'synced'
        : initialDeliveryStatus === 'failed'
          ? 'failed'
          : 'sending',
    ...(options?.deliveryError ? { deliveryError: options.deliveryError } : {}),
    ...(initialDeliveryStatus === 'sent' ? { readStatus: 'sent' as const } : {}),
    timestamp: nowIso,
    ...(options?.replyTo
      ? {
          replyTo: options.replyTo,
          replyToMessageId: options.replyToMessageId || options.replyTo.messageId,
        }
      : {}),
  };
  rememberStaffMessageAuthor({
    messageId: nextMsg.id,
    externalMessageId: nextMsg.externalMessageId,
    conversationId: convId,
    text: nextMsg.text,
    staffId: options?.staffId,
    staffName: isMerchantXadik ? staffName || 'XADIK' : staffName,
  });
  let updatedPrimary: ChatBotConversation | null = null;
  const nextList = list.map((c, i) => {
    if (!isThreadMatchedBySelector(c, selector)) return c;
    const isPrimary = i === firstIdx;
    const mergedMessages = isPrimary
      ? dedupeConversationMessages([...(c.messages || []), nextMsg]).slice(-80)
      : dedupeConversationMessages(c.messages || []).slice(-80);
    const preferredTakenOverBy = pickPreferredStaffName(
      isMerchantXadik ? staffName || 'XADIK' : staffName,
      c.takenOverBy
    );
    const seenEntry = markConversationSeenPersistently(
      { ...c, messages: mergedMessages },
      { staffName: isMerchantXadik ? staffName || 'XADIK' : staffName }
    );
    const isConfirmedReply =
      initialDeliveryStatus === 'sent' ||
      initialDeliveryStatus === 'delivered' ||
      initialDeliveryStatus === 'seen';
    const nextConv: ChatBotConversation = {
      ...c,
      humanTakeover: true,
      humanRequested: false,
      aiEnabled: false,
      unreadCount: 0,
      ...(seenEntry?.lastSeenMessageId ? { lastSeenMessageId: seenEntry.lastSeenMessageId } : {}),
      ...(seenEntry?.lastSeenIso ? { lastSeenAt: seenEntry.lastSeenIso } : {}),
      takenOverBy: preferredTakenOverBy || staffName,
      takenOverAt: c.takenOverAt || nowIso,
      staffTyping: false,
      staffTypingAt: undefined,
      ...(isConfirmedReply ? { lastStaffReplyAt: nowIso } : {}),
      messages: mergedMessages,
      updatedAt: nowIso,
    };
    if (isPrimary) updatedPrimary = nextConv;
    return nextConv;
  });
  saveUnifiedBotConversations(nextList);
  return updatedPrimary;
}

/**
 * Updates persisted delivery status (`sending` | `failed` | `sent`) on a specific staff message
 * so failed or pending replies survive reloads honestly and retries overwrite cleanly.
 */
export function updateUnifiedStaffMessageDelivery(
  convId: string,
  messageId: string,
  patch: {
    deliveryStatus: ChatBotMessage['deliveryStatus'];
    deliveryError?: string | null;
    messengerDelivered?: boolean;
    messengerError?: string | null;
    timestamp?: string;
    aiResumeAt?: string | number | null;
    lastStaffReplyAt?: string | null;
  }
): ChatBotConversation | null {
  if (!convId || !messageId) return null;
  const list = loadUnifiedBotConversations();
  const selector = collectMatchingThreadSelector(list, convId);
  const firstIdx = list.findIndex((c) => isThreadMatchedBySelector(c, selector));
  if (firstIdx < 0) return null;
  let updatedPrimary: ChatBotConversation | null = null;
  let changed = false;
  const nextList = list.map((c, i) => {
    if (!isThreadMatchedBySelector(c, selector)) return c;
    let msgChanged = false;
    const nextMsgs = (c.messages || []).map((m) => {
      if (m.id !== messageId && m.externalMessageId !== messageId) return m;
      msgChanged = true;
      const nextStatus = patch.deliveryStatus;
      const nextSync =
        nextStatus === 'failed'
          ? 'failed'
          : nextStatus === 'sending' || nextStatus === 'pending'
            ? 'sending'
            : 'synced';
      const nextMsg: ChatBotMessage = {
        ...m,
        deliveryStatus: nextStatus,
        syncStatus: nextSync,
        ...(nextStatus === 'sent' && !m.readStatus ? { readStatus: 'sent' as const } : {}),
        ...(typeof patch.messengerDelivered === 'boolean'
          ? { messengerDelivered: patch.messengerDelivered }
          : {}),
        ...(patch.timestamp ? { timestamp: patch.timestamp } : {}),
      };
      if (nextStatus !== 'failed') {
        delete nextMsg.deliveryError;
        delete nextMsg.messengerError;
        if (nextStatus === 'sending' || nextStatus === 'pending') {
          delete nextMsg.readStatus;
        }
      } else {
        if (patch.deliveryError) nextMsg.deliveryError = patch.deliveryError;
        if (patch.messengerError) nextMsg.messengerError = patch.messengerError;
      }
      return nextMsg;
    });
    if (!msgChanged && patch.aiResumeAt === undefined && patch.lastStaffReplyAt === undefined) {
      return c;
    }
    changed = true;
    const nextConv: ChatBotConversation = {
      ...c,
      messages: nextMsgs,
      ...(patch.aiResumeAt !== undefined ? { aiResumeAt: patch.aiResumeAt } : {}),
      ...(patch.lastStaffReplyAt !== undefined ? { lastStaffReplyAt: patch.lastStaffReplyAt } : {}),
    };
    if (i === firstIdx) updatedPrimary = nextConv;
    return nextConv;
  });
  if (changed) saveUnifiedBotConversations(nextList);
  return updatedPrimary;
}

/**
 * Toggle a thread message reaction in the unified store so both storefront chat
 * and admin inbox stay synchronized immediately and persist across reloads.
 */
export function toggleUnifiedMessageReaction(
  convId: string,
  messageId: string,
  entry: MessageReactionEntry
): ChatBotConversation | null {
  if (!convId || !messageId) return null;
  const list = loadUnifiedBotConversations();
  const selector = collectMatchingThreadSelector(list, convId);
  let updatedPrimary: ChatBotConversation | null = null;
  let changed = false;

  const nextList = list.map((c) => {
    if (!isThreadMatchedBySelector(c, selector)) return c;
    const msgs = Array.isArray(c.messages) ? c.messages : [];
    const nextMsgs = msgs.map((m) => {
      if (m.id !== messageId && m.externalMessageId !== messageId) return m;
      changed = true;
      const nextReactions = toggleMessageReactionList(m.messageReactions, entry);
      return {
        ...m,
        messageReactions: nextReactions,
      };
    });
    if (!changed) return c;
    const nextConv: ChatBotConversation = { ...c, messages: nextMsgs };
    if (!updatedPrimary) updatedPrimary = nextConv;
    return nextConv;
  });

  if (changed) {
    saveUnifiedBotConversations(nextList);
  }
  return updatedPrimary;
}

export function recordUnifiedMerchantReply(params: {
  conversationId?: string;
  customerPhone?: string;
  customerName?: string;
  text: string;
  eventId?: string;
  eventType?: 'human_reply' | 'merchant_reply';
  staffName?: string;
  timestamp?: string;
}): ChatBotConversation | null {
  const cleanText = String(params.text || '').trim();
  if (!cleanText) return null;
  let list = loadUnifiedBotConversations();
  const canon = canonicalizeBdPhone(params.customerPhone);
  let target =
    (params.conversationId
      ? list.find(
          (c) =>
            c.id === params.conversationId ||
            (Array.isArray(c.mergedIds) && c.mergedIds.includes(params.conversationId!))
        )
      : undefined) ||
    (canon ? list.find((c) => getConvCanonicalPhone(c) === canon) : undefined);

  if (!target) {
    if (!params.conversationId && !canon) return null;
    const nowIso =
      params.timestamp && !Number.isNaN(Date.parse(params.timestamp))
        ? params.timestamp
        : getCalibratedNowIso();
    const fallbackId = params.conversationId || getCanonicalThreadId(canon);
    const created: ChatBotConversation = {
      id: fallbackId,
      customerPhone: canon || 'ভিজিটর',
      customerName: params.customerName || 'স্টোরফ্রন্ট ক্রেতা',
      visitorIp: 'xadik-sync',
      botId: 'brain-xadik_ai',
      botName: 'XADIK AI',
      sourceBot: 'xadik_ai',
      sourceBotLabel: 'XADIK',
      messages: [],
      sessionMemory: canon ? { collectedPhone: canon } : {},
      outcome: 'inquiry',
      isTest: true,
      humanTakeover: true,
      aiEnabled: false,
      takenOverBy: params.staffName || 'XADIK',
      takenOverAt: nowIso,
      unreadCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    list = mergeDuplicateCustomerThreads([created, ...list]);
    saveUnifiedBotConversations(list);
    target =
      list.find(
        (c) =>
          c.id === fallbackId ||
          (canon && getConvCanonicalPhone(c) === canon)
      ) || created;
  }

  return addUnifiedStaffReply(target.id, cleanText, params.staffName || 'XADIK', undefined, {
    messageId: params.eventId || undefined,
    sourceBot: 'xadik_human',
    sourceBotLabel: 'মানুষ · XADIK',
    eventType: params.eventType || 'merchant_reply',
    timestamp: params.timestamp,
    deliveryStatus: 'sent',
  });
}

export function setUnifiedTypingState(
  convId: string,
  actor: TypingActor,
  isTyping: boolean,
  timestampMs: number = getCalibratedNowMs()
): ChatBotConversation | null {
  if (!convId) return null;
  const list = loadUnifiedBotConversations();
  const selector = collectMatchingThreadSelector(list, convId);
  let updatedPrimary: ChatBotConversation | null = null;
  const tsIso = new Date(timestampMs).toISOString();
  const nextList = list.map((c) => {
    if (!isThreadMatchedBySelector(c, selector)) return c;
    const nextConv: ChatBotConversation =
      actor === 'customer'
        ? {
            ...c,
            customerTyping: Boolean(isTyping),
            customerTypingAt: tsIso,
          }
        : {
            ...c,
            staffTyping: Boolean(isTyping),
            staffTypingAt: tsIso,
          };
    if (!updatedPrimary) updatedPrimary = nextConv;
    return nextConv;
  });
  if (updatedPrimary) {
    saveUnifiedBotConversations(nextList);
  }
  return updatedPrimary;
}

export function setUnifiedHumanTakeover(
  convId: string,
  takeover: boolean,
  staffName = 'Staff',
  customerPhone?: string
): ChatBotConversation | null {
  const list = loadUnifiedBotConversations();
  const canon = canonicalizeBdPhone(customerPhone);
  let resolvedConvId = convId;
  let selector = collectMatchingThreadSelector(list, resolvedConvId);
  let firstIdx = list.findIndex((c) => isThreadMatchedBySelector(c, selector));
  if (firstIdx < 0 && canon) {
    const phoneMatch = list.find((c) => getConvCanonicalPhone(c) === canon);
    if (phoneMatch) {
      resolvedConvId = phoneMatch.id;
      selector = collectMatchingThreadSelector(list, resolvedConvId);
      firstIdx = list.findIndex((c) => isThreadMatchedBySelector(c, selector));
    }
  }
  if (firstIdx < 0) return null;
  const nowIso = getCalibratedNowIso();
  let updatedPrimary: ChatBotConversation | null = null;
  if (takeover) {
    rememberStaffMessageAuthor({
      conversationId: resolvedConvId,
      staffName,
    });
  }
  const nextList = list.map((c, i) => {
    if (!isThreadMatchedBySelector(c, selector)) return c;
    const nextOutcome = !takeover && c.outcome === 'agent_handoff' ? 'inquiry' : c.outcome;
    const nextTakenOverBy = takeover
      ? pickPreferredStaffName(staffName, c.takenOverBy) || staffName
      : undefined;
    const seenEntry = takeover
      ? markConversationSeenPersistently(c, { staffName })
      : null;
    const nextConv: ChatBotConversation = applyPersistentReadState({
      ...c,
      humanTakeover: takeover,
      humanRequested: false,
      aiEnabled: !takeover,
      outcome: nextOutcome,
      unreadCount: takeover ? 0 : c.unreadCount,
      ...(seenEntry?.lastSeenMessageId ? { lastSeenMessageId: seenEntry.lastSeenMessageId } : {}),
      ...(seenEntry?.lastSeenIso ? { lastSeenAt: seenEntry.lastSeenIso } : {}),
      takenOverBy: nextTakenOverBy,
      takenOverAt: takeover ? (c.humanTakeover && c.takenOverAt ? c.takenOverAt : nowIso) : undefined,
      ...(!takeover ? { aiResumeAt: null, lastStaffReplyAt: null } : {}),
      updatedAt: nowIso,
    });
    if (i === firstIdx) updatedPrimary = nextConv;
    return nextConv;
  });
  saveUnifiedBotConversations(nextList);
  return updatedPrimary;
}

export function applyUnifiedXadikStateSyncEvent(ev: {
  eventId?: string;
  eventType?: string;
  conversationId?: string;
  customerPhone?: string;
  text?: string;
  staffName?: string;
  timestamp?: string;
  humanTakeover?: boolean;
  aiEnabled?: boolean;
}): {
  applied: boolean;
  kind: 'reply' | 'state' | 'ignored';
  conversation: ChatBotConversation | null;
  humanTakeover?: boolean;
} {
  const rawType = String(ev?.eventType || '').trim().toLowerCase();
  if (rawType === 'merchant_reply' || rawType === 'human_reply') {
    const updated = recordUnifiedMerchantReply({
      conversationId: ev.conversationId,
      customerPhone: ev.customerPhone,
      text: String(ev.text || ''),
      eventId: ev.eventId,
      eventType: rawType === 'human_reply' ? 'human_reply' : 'merchant_reply',
      staffName: ev.staffName || 'XADIK',
      timestamp: ev.timestamp,
    });
    return {
      applied: Boolean(updated),
      kind: updated ? 'reply' : 'ignored',
      conversation: updated,
      humanTakeover: updated ? Boolean(updated.humanTakeover) : undefined,
    };
  }

  let nextTakeover: boolean | null = null;
  if (rawType === 'human_takeover' || rawType === 'takeover' || rawType === 'ai_paused') {
    nextTakeover = true;
  } else if (
    rawType === 'ai_resumed' ||
    rawType === 'human_release' ||
    rawType === 'bot_resumed' ||
    rawType === 'release' ||
    rawType === 'ai_enabled'
  ) {
    nextTakeover = false;
  } else if (rawType === 'conversation_state' || rawType === 'state_sync') {
    if (typeof ev.humanTakeover === 'boolean') nextTakeover = ev.humanTakeover;
    else if (typeof ev.aiEnabled === 'boolean') nextTakeover = !ev.aiEnabled;
  }

  if (nextTakeover === null) {
    return { applied: false, kind: 'ignored', conversation: null };
  }

  const list = loadUnifiedBotConversations();
  const canon = canonicalizeBdPhone(ev.customerPhone);
  const target =
    (ev.conversationId
      ? list.find(
          (c) =>
            c.id === ev.conversationId ||
            (Array.isArray(c.mergedIds) && c.mergedIds.includes(ev.conversationId!))
        )
      : undefined) ||
    (canon ? list.find((c) => getConvCanonicalPhone(c) === canon) : undefined);

  if (!target) {
    return { applied: false, kind: 'ignored', conversation: null };
  }

  // Only skip stale historical events older than the latest local state change
  const evMs = ev.timestamp ? Date.parse(ev.timestamp) || 0 : 0;
  const targetMs = Date.parse(target.updatedAt || target.createdAt || '') || 0;
  if (evMs > 0 && targetMs > 0 && evMs + 2_000 < targetMs && Boolean(target.humanTakeover) === nextTakeover) {
    return { applied: true, kind: 'state', conversation: target, humanTakeover: nextTakeover };
  }

  const updated = setUnifiedHumanTakeover(
    target.id,
    nextTakeover,
    ev.staffName || 'XADIK',
    ev.customerPhone
  );
  return {
    applied: Boolean(updated),
    kind: updated ? 'state' : 'ignored',
    conversation: updated,
    humanTakeover: nextTakeover,
  };
}

export function markUnifiedConversationRead(
  convId: string,
  convHint?: Partial<ChatBotConversation> | null,
  staffName?: string
): ChatBotConversation | null {
  const list = loadUnifiedBotConversations();
  const selector = collectMatchingThreadSelector(list, convId);
  if (convHint) {
    if (convHint.id) selector.targetIds.add(convHint.id);
    for (const mid of convHint.mergedIds || []) {
      if (mid) selector.targetIds.add(mid);
    }
    const hintPhone = getConvCanonicalPhone(convHint as ChatBotConversation);
    if (hintPhone) selector.canonicalPhone = selector.canonicalPhone || hintPhone;
  }
  const firstIdx = list.findIndex((c) => isThreadMatchedBySelector(c, selector));
  if (firstIdx < 0) {
    if (convHint && convHint.id) {
      markConversationSeenPersistently(convHint, { staffName });
      return applyPersistentReadState({ ...(convHint as ChatBotConversation), unreadCount: 0 });
    }
    return null;
  }
  let updatedPrimary: ChatBotConversation | null = null;
  let changed = false;
  const nextList = list.map((c, i) => {
    if (!isThreadMatchedBySelector(c, selector)) return c;
    const seenEntry = markConversationSeenPersistently(
      convHint && convHint.messages && convHint.messages.length >= (c.messages || []).length
        ? { ...c, ...convHint, id: c.id, mergedIds: Array.from(new Set([...(c.mergedIds || []), ...(convHint.mergedIds || [])])) }
        : c,
      { staffName }
    );
    const ch = String(c.channel || '').toLowerCase();
    const isWebsiteConv =
      ch !== 'messenger' &&
      ch !== 'whatsapp' &&
      ch !== 'comment' &&
      !String(c.id || '').startsWith('messenger-') &&
      !String(c.id || '').startsWith('wa-') &&
      !String(c.id || '').startsWith('comment-');
    const seenIso = seenEntry?.lastSeenIso || getCalibratedNowIso();
    let messagesUpdated = false;
    const nextMessages =
      isWebsiteConv && Array.isArray(c.messages)
        ? c.messages.map((m) => {
            if (m.sender !== 'customer') return m;
            if (m.seenAt || m.readAt || m.readStatus === 'read') return m;
            messagesUpdated = true;
            return {
              ...m,
              deliveredAt: m.deliveredAt || seenIso,
              seenAt: seenIso,
              readAt: seenIso,
              readStatus: 'read' as const,
              deliveryStatus: 'seen' as const,
            };
          })
        : c.messages;
    const nextConv: ChatBotConversation = {
      ...c,
      unreadCount: 0,
      ...(isWebsiteConv && !c.staffLastDeliveredAt ? { staffLastDeliveredAt: seenIso } : {}),
      ...(seenEntry?.lastSeenMessageId ? { lastSeenMessageId: seenEntry.lastSeenMessageId } : {}),
      ...(seenEntry?.lastSeenIso ? { lastSeenAt: seenEntry.lastSeenIso } : {}),
      ...(messagesUpdated ? { messages: nextMessages } : {}),
    };
    if (
      (c.unreadCount || 0) !== 0 ||
      c.lastSeenAt !== nextConv.lastSeenAt ||
      c.lastSeenMessageId !== nextConv.lastSeenMessageId ||
      messagesUpdated
    ) {
      changed = true;
    }
    if (i === firstIdx) updatedPrimary = nextConv;
    return nextConv;
  });
  if (changed) saveUnifiedBotConversations(nextList);
  return updatedPrimary;
}

function isWebsiteOnlyConv(c: ChatBotConversation): boolean {
  const ch = String(c.channel || '').toLowerCase();
  return (
    ch !== 'messenger' &&
    ch !== 'whatsapp' &&
    ch !== 'comment' &&
    !String(c.id || '').startsWith('messenger-') &&
    !String(c.id || '').startsWith('wa-') &&
    !String(c.id || '').startsWith('comment-')
  );
}

/**
 * Stamps honest app-side delivery receipt when admin inbox receives/loads
 * website customer messages. Never touches Messenger/WhatsApp threads.
 */
export function markUnifiedStaffDelivered(convId: string, receiptIso?: string): boolean {
  if (!convId) return false;
  const list = loadUnifiedBotConversations();
  const selector = collectMatchingThreadSelector(list, convId);
  const nowIso = receiptIso || getCalibratedNowIso();
  let changed = false;
  const nextList = list.map((c) => {
    if (!isThreadMatchedBySelector(c, selector) || !isWebsiteOnlyConv(c)) return c;
    let msgChanged = false;
    const nextMsgs = (c.messages || []).map((m) => {
      if (m.sender !== 'customer') return m;
      if (m.deliveredAt || m.seenAt || m.readAt || m.readStatus === 'delivered' || m.readStatus === 'read') {
        return m;
      }
      msgChanged = true;
      return {
        ...m,
        deliveredAt: nowIso,
        readStatus: 'delivered' as const,
        deliveryStatus: 'delivered' as const,
      };
    });
    const prevWm = Date.parse(c.staffLastDeliveredAt || '') || 0;
    const nextWm = Date.parse(nowIso) || 0;
    const wmChanged = nextWm > prevWm;
    if (!msgChanged && !wmChanged) return c;
    changed = true;
    return {
      ...c,
      staffLastDeliveredAt: wmChanged ? nowIso : c.staffLastDeliveredAt,
      messages: nextMsgs,
    };
  });
  if (changed) saveUnifiedBotConversations(nextList);
  return changed;
}

/**
 * Stamps honest app-side receipt when the customer's storefront widget receives
 * (delivered) or actively opens/views (seen) staff/AI messages in a website thread.
 * Never touches Messenger/WhatsApp threads.
 */
export function markUnifiedCustomerReceipt(
  convId: string,
  mode: 'delivered' | 'seen',
  receiptIso?: string
): boolean {
  if (!convId) return false;
  const list = loadUnifiedBotConversations();
  const selector = collectMatchingThreadSelector(list, convId);
  const nowIso = receiptIso || getCalibratedNowIso();
  const nowMs = Date.parse(nowIso) || Date.now();
  let changed = false;
  const nextList = list.map((c) => {
    if (!isThreadMatchedBySelector(c, selector) || !isWebsiteOnlyConv(c)) return c;
    let msgChanged = false;
    const nextMsgs = (c.messages || []).map((m) => {
      if (m.sender === 'customer') return m;
      if (mode === 'seen') {
        if (m.seenAt || m.readAt || m.readStatus === 'read') return m;
        msgChanged = true;
        return {
          ...m,
          deliveredAt: m.deliveredAt || nowIso,
          seenAt: nowIso,
          readAt: nowIso,
          readStatus: 'read' as const,
          deliveryStatus: 'seen' as const,
        };
      }
      if (m.deliveredAt || m.seenAt || m.readAt || m.readStatus === 'delivered' || m.readStatus === 'read') {
        return m;
      }
      msgChanged = true;
      return {
        ...m,
        deliveredAt: nowIso,
        readStatus: 'delivered' as const,
        deliveryStatus: 'delivered' as const,
      };
    });
    const prevDelMs = Date.parse(c.customerLastDeliveredAt || '') || 0;
    const prevSeenMs = Date.parse(c.customerLastSeenAt || '') || 0;
    const delWmChanged = nowMs > prevDelMs;
    const seenWmChanged = mode === 'seen' && nowMs > prevSeenMs;
    if (!msgChanged && !delWmChanged && !seenWmChanged) return c;
    changed = true;
    return {
      ...c,
      ...(delWmChanged ? { customerLastDeliveredAt: nowIso } : {}),
      ...(seenWmChanged ? { customerLastSeenAt: nowIso } : {}),
      messages: nextMsgs,
    };
  });
  if (changed) saveUnifiedBotConversations(nextList);
  return changed;
}

export function flagUnifiedHumanRequest(convId: string): ChatBotConversation | null {
  const list = loadUnifiedBotConversations();
  const selector = collectMatchingThreadSelector(list, convId);
  const firstIdx = list.findIndex((c) => isThreadMatchedBySelector(c, selector));
  if (firstIdx < 0) return null;
  const nowIso = getCalibratedNowIso();
  let updatedPrimary: ChatBotConversation | null = null;
  const nextList = list.map((c, i) => {
    if (!isThreadMatchedBySelector(c, selector)) return c;
    const nextConv: ChatBotConversation = {
      ...c,
      humanRequested: true,
      humanRequestedAt: nowIso,
      outcome: c.outcome === 'ordered' ? 'ordered' : 'agent_handoff',
      unreadCount: (c.unreadCount || 0) + 1,
      updatedAt: nowIso,
    };
    if (i === firstIdx) updatedPrimary = nextConv;
    return nextConv;
  });
  saveUnifiedBotConversations(nextList);
  return updatedPrimary;
}

export function setUnifiedCustomerBlocked(
  convId: string,
  blocked: boolean
): ChatBotConversation | null {
  const list = loadUnifiedBotConversations();
  const selector = collectMatchingThreadSelector(list, convId);
  const firstIdx = list.findIndex((c) => isThreadMatchedBySelector(c, selector));
  if (firstIdx < 0) return null;
  const nowIso = getCalibratedNowIso();
  let updatedPrimary: ChatBotConversation | null = null;
  const nextList = list.map((c, i) => {
    if (!isThreadMatchedBySelector(c, selector)) return c;
    const nextConv: ChatBotConversation = {
      ...c,
      customerBlocked: blocked,
      isBlockedIp: blocked,
      updatedAt: nowIso,
    };
    if (i === firstIdx) updatedPrimary = nextConv;
    return nextConv;
  });
  saveUnifiedBotConversations(nextList);
  return updatedPrimary;
}

export function reconcileUnifiedConversationFromServer(
  serverConv: ChatBotConversation,
  options?: { forceServerHumanState?: boolean }
): ChatBotConversation | null {
  if (!serverConv || !serverConv.id) return null;
  const list = loadUnifiedBotConversations();
  const selector = collectMatchingThreadSelector(list, serverConv.id);
  const serverPhone = getConvCanonicalPhone(serverConv);
  if (serverPhone) {
    selector.canonicalPhone = selector.canonicalPhone || serverPhone;
    for (const c of list) {
      if (getConvCanonicalPhone(c) === serverPhone) {
        selector.targetIds.add(c.id);
      }
    }
  }
  const serverMs = Date.parse(serverConv.updatedAt || serverConv.createdAt || '') || 0;
  let found = false;
  const nextList = list.map((c) => {
    if (!isThreadMatchedBySelector(c, selector)) return c;
    found = true;
    const localMs = Date.parse(c.updatedAt || c.createdAt || '') || 0;
    const preferLocalHumanState = !options?.forceServerHumanState && localMs > serverMs;
    const effectiveHumanTakeover = preferLocalHumanState
      ? Boolean(c.humanTakeover)
      : Boolean(serverConv.humanTakeover);
    const mergedMessages = dedupeConversationMessages([
      ...(c.messages || []),
      ...(serverConv.messages || []),
    ]);
    const resolvedPic = resolveConversationProfilePicture(
      { ...serverConv, messages: mergedMessages },
      c
    );
    return applyPersistentReadState(
      normalizeConversationProfilePicture(
        {
          ...c,
          ...serverConv,
          id: c.id === serverConv.id ? serverConv.id : c.id,
          ...(resolvedPic ? { profilePictureUrl: resolvedPic } : {}),
          humanTakeover: effectiveHumanTakeover,
          humanRequested: preferLocalHumanState ? Boolean(c.humanRequested) : Boolean(serverConv.humanRequested),
          aiEnabled: preferLocalHumanState ? c.aiEnabled : serverConv.aiEnabled,
          takenOverBy: effectiveHumanTakeover
            ? pickPreferredStaffName(
                c.takenOverBy,
                serverConv.takenOverBy,
                ...mergedMessages
                  .filter((m) => m.sender === 'staff' || m.senderType === 'staff')
                  .map((m) => m.staffName)
                  .reverse()
              )
            : undefined,
          takenOverAt: effectiveHumanTakeover
            ? (preferLocalHumanState ? c.takenOverAt : serverConv.takenOverAt)
            : undefined,
          aiResumeAt: effectiveHumanTakeover
            ? (serverConv.aiResumeAt ?? c.aiResumeAt)
            : null,
          lastStaffReplyAt: effectiveHumanTakeover
            ? (serverConv.lastStaffReplyAt ?? c.lastStaffReplyAt)
            : null,
          ...mergeTypingFields(c, serverConv),
          messages: mergedMessages.slice(-80),
          updatedAt:
            serverMs >= localMs && serverConv.updatedAt
              ? serverConv.updatedAt
              : c.updatedAt || serverConv.updatedAt,
        },
        c
      ),
      c
    );
  });
  const merged = applyPersistentReadStateList(
    mergeDuplicateCustomerThreads(
      found ? nextList : [normalizeConversationProfilePicture(serverConv), ...nextList]
    )
  );
  saveUnifiedBotConversations(merged);
  return (
    merged.find(
      (c) =>
        c.id === serverConv.id ||
        (Array.isArray(c.mergedIds) && c.mergedIds.includes(serverConv.id)) ||
        (serverPhone && getConvCanonicalPhone(c) === serverPhone)
    ) || null
  );
}

export function getUnifiedConversationById(convId: string): ChatBotConversation | null {
  return (
    loadUnifiedBotConversations().find(
      (c) => c.id === convId || (Array.isArray(c.mergedIds) && c.mergedIds.includes(convId))
    ) || null
  );
}

export function getUnifiedConversationByPhone(phone: string): ChatBotConversation | null {
  const canon = canonicalizeBdPhone(phone);
  if (!canon) return null;
  return loadUnifiedBotConversations().find((c) => getConvCanonicalPhone(c) === canon) || null;
}

export function deleteUnifiedBotConversation(convId: string) {
  const list = loadUnifiedBotConversations().filter(
    (c) => c.id !== convId && !(Array.isArray(c.mergedIds) && c.mergedIds.includes(convId))
  );
  saveUnifiedBotConversations(list);
}

export function patchUnifiedCommentConversationState(
  conversationId: string,
  patch: Partial<ChatBotConversation>
): ChatBotConversation | null {
  if (!conversationId) return null;
  const list = loadUnifiedBotConversations();
  const selector = collectMatchingThreadSelector(list, conversationId);
  let updated: ChatBotConversation | null = null;
  const nextList = list.map((c) => {
    if (!isThreadMatchedBySelector(c, selector)) return c;
    const nextConv: ChatBotConversation = {
      ...c,
      ...patch,
    };
    updated = nextConv;
    return nextConv;
  });
  if (updated) {
    saveUnifiedBotConversations(nextList);
  }
  return updated;
}

export function deleteUnifiedBotConversationsByPhone(phone: string) {
  const canon = canonicalizeBdPhone(phone);
  const normalized = String(phone || '').trim();
  const list = loadUnifiedBotConversations().filter((c) => {
    const cCanon = getConvCanonicalPhone(c);
    if (canon && cCanon) return cCanon !== canon;
    return String(c.customerPhone || '').trim() !== normalized;
  });
  saveUnifiedBotConversations(list);
}

export function clearUnifiedBotConversations() {
  saveUnifiedBotConversations([]);
}

export function purgeUnifiedBotTestConversations(): number {
  const all = loadUnifiedBotConversations();
  const kept = all.filter((c) => !c.isTest);
  saveUnifiedBotConversations(kept);
  return all.length - kept.length;
}

export interface ChatInboxFilterCounts {
  all: number;
  unread: number;
  human_needed: number;
  ai_active: number;
  human_takeover: number;
}

export function normalizeSearchText(input?: string | null): string {
  return String(input || '').normalize('NFC').toLowerCase().trim();
}

function isOptimisticClientMessageId(id?: string): boolean {
  const s = String(id || '').trim();
  return /^(?:staff-|msg-u-|msg-b-|ai-u-|ai-b-|ai-handoff-|ai-err-)/.test(s);
}

function isCanonicalServerMessage(m: ChatBotMessage & { eventId?: string }): boolean {
  const s = String(m.id || '').trim();
  if (/^(?:m-c-|m-b-|m-s-|u-|b-|xdk-)/.test(s)) return true;
  if (m.externalMessageId || m.eventId) return true;
  return Boolean(s && !isOptimisticClientMessageId(s));
}

export function dedupeConversationMessages(msgs: ChatBotMessage[] = []): ChatBotMessage[] {
  const out: ChatBotMessage[] = [];
  const seenIds = new Set<string>();
  const outIdxByKey = new Map<string, number>();
  const seenPairs = new Map<string, { custIdx: number; botIdx: number }>();
  const norm = (s?: string) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();

  const getMsgKeys = (m: ChatBotMessage): string[] => {
    const anyM = m as ChatBotMessage & { eventId?: string };
    return [m.externalMessageId, anyM.eventId, m.id]
      .map((v) => String(v || '').trim())
      .filter(Boolean);
  };

  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (!m) continue;
    const keys = getMsgKeys(m);
    const hitKey = keys.find((k) => seenIds.has(k));
    if (hitKey !== undefined) {
      const hitIdx = outIdxByKey.get(hitKey);
      if (hitIdx !== undefined && out[hitIdx]) {
        const prev = out[hitIdx];
        const receiptFields = mergeMessageReceiptFields(prev, m);
        const mergedReactions = mergeMessageReactions(prev.messageReactions, m.messageReactions);
        const prevErr = prev.deliveryError || prev.messengerError;
        const nextErr = m.deliveryError || m.messengerError;
        const prevButtons = sanitizeMessageButtons(prev.buttons);
        const nextButtons = sanitizeMessageButtons(m.buttons);
        const keptButtons = nextButtons.length > 0 ? nextButtons : prevButtons;
        const nextMerged: ChatBotMessage = {
          ...prev,
          ...m,
          text: norm(m.text).length >= norm(prev.text).length ? m.text : prev.text,
          staffName: pickPreferredStaffName(m.staffName, prev.staffName),
          ...(keptButtons.length > 0 ? { buttons: keptButtons } : {}),
          ...(m.buttonSetId || prev.buttonSetId ? { buttonSetId: m.buttonSetId || prev.buttonSetId } : {}),
          ...(m.buttonSetName || prev.buttonSetName ? { buttonSetName: m.buttonSetName || prev.buttonSetName } : {}),
          ...receiptFields,
          ...(mergedReactions.length > 0 ? { messageReactions: mergedReactions } : {}),
        };
        if (receiptFields.deliveryStatus === 'failed') {
          if (nextErr || prevErr) nextMerged.deliveryError = nextErr || prevErr;
        } else {
          delete nextMerged.deliveryError;
          delete nextMerged.messengerError;
        }
        out[hitIdx] = nextMerged;
        keys.forEach((k) => {
          seenIds.add(k);
          outIdxByKey.set(k, hitIdx);
        });
      }
      continue;
    }

    const mNorm = norm(m.text);
    const mMs = Date.parse(m.timestamp || '') || 0;

    // Detect replayed identical (customer -> bot) exchange pair and upgrade optimistic copies to canonical server timestamps/IDs
    const nextMsg = msgs[i + 1];
    if (m.sender === 'customer' && mNorm && nextMsg && nextMsg.sender === 'bot') {
      const nextNorm = norm(nextMsg.text);
      if (nextNorm) {
        const pairKey = `${mNorm}\u0000${nextNorm}`;
        const existingPair = seenPairs.get(pairKey);
        if (existingPair) {
          const prevCust = out[existingPair.custIdx];
          const prevBot = out[existingPair.botIdx];
          const mServer = isCanonicalServerMessage(m as ChatBotMessage & { eventId?: string });
          const nextServer = isCanonicalServerMessage(nextMsg as ChatBotMessage & { eventId?: string });
          if (prevCust && isOptimisticClientMessageId(prevCust.id) && mServer) {
            const custPic =
              resolveProfilePictureFromRecord(m) || resolveProfilePictureFromRecord(prevCust);
            const mergedReactions = mergeMessageReactions(prevCust.messageReactions, m.messageReactions);
            out[existingPair.custIdx] = {
              ...prevCust,
              ...m,
              ...(custPic ? { profilePictureUrl: custPic } : {}),
              ...(prevCust.replyTo || m.replyTo ? { replyTo: m.replyTo || prevCust.replyTo } : {}),
              ...(mergedReactions.length > 0 ? { messageReactions: mergedReactions } : {}),
              text: mNorm.length >= norm(prevCust.text).length ? m.text : prevCust.text,
              timestamp: m.timestamp || prevCust.timestamp,
            };
          }
          if (prevBot && isOptimisticClientMessageId(prevBot.id) && nextServer) {
            out[existingPair.botIdx] = {
              ...prevBot,
              ...nextMsg,
              text: nextNorm.length >= norm(prevBot.text).length ? nextMsg.text : prevBot.text,
              timestamp: nextMsg.timestamp || prevBot.timestamp,
              sourceBot: nextMsg.sourceBot || prevBot.sourceBot,
              sourceBotLabel: nextMsg.sourceBotLabel || prevBot.sourceBotLabel,
              senderType: nextMsg.senderType || prevBot.senderType,
              staffName: pickPreferredStaffName(nextMsg.staffName, prevBot.staffName),
              staffId: nextMsg.staffId || prevBot.staffId,
              aiEngine: nextMsg.aiEngine || prevBot.aiEngine,
              aiEngineLabel: nextMsg.aiEngineLabel || prevBot.aiEngineLabel,
              suggestedProducts:
                (Array.isArray(nextMsg.suggestedProducts) && nextMsg.suggestedProducts.length > 0
                  ? nextMsg.suggestedProducts
                  : undefined) ||
                (Array.isArray(nextMsg.productCards) && nextMsg.productCards.length > 0
                  ? nextMsg.productCards
                  : undefined) ||
                (Array.isArray(prevBot.suggestedProducts) && prevBot.suggestedProducts.length > 0
                  ? prevBot.suggestedProducts
                  : undefined) ||
                (Array.isArray(prevBot.productCards) && prevBot.productCards.length > 0
                  ? prevBot.productCards
                  : undefined),
              productCards:
                (Array.isArray(nextMsg.productCards) && nextMsg.productCards.length > 0
                  ? nextMsg.productCards
                  : undefined) ||
                (Array.isArray(nextMsg.suggestedProducts) && nextMsg.suggestedProducts.length > 0
                  ? nextMsg.suggestedProducts
                  : undefined) ||
                (Array.isArray(prevBot.productCards) && prevBot.productCards.length > 0
                  ? prevBot.productCards
                  : undefined) ||
                (Array.isArray(prevBot.suggestedProducts) && prevBot.suggestedProducts.length > 0
                  ? prevBot.suggestedProducts
                  : undefined),
              suggestedProductIds:
                (Array.isArray(nextMsg.suggestedProductIds) && nextMsg.suggestedProductIds.length > 0
                  ? nextMsg.suggestedProductIds
                  : undefined) ||
                (Array.isArray(prevBot.suggestedProductIds) && prevBot.suggestedProductIds.length > 0
                  ? prevBot.suggestedProductIds
                  : undefined),
              offerCard: nextMsg.offerCard || prevBot.offerCard,
              offerCards:
                (Array.isArray(nextMsg.offerCards) && nextMsg.offerCards.length > 0
                  ? nextMsg.offerCards
                  : undefined) ||
                (Array.isArray(prevBot.offerCards) && prevBot.offerCards.length > 0
                  ? prevBot.offerCards
                  : undefined),
              orderFormUrl: nextMsg.orderFormUrl || prevBot.orderFormUrl,
              orderFormCard: nextMsg.orderFormCard || prevBot.orderFormCard,
            };
          }
          keys.forEach((k) => seenIds.add(k));
          getMsgKeys(nextMsg).forEach((k) => seenIds.add(k));
          i += 1;
          continue;
        }
      }
    }

    const isTruncatedTail = (a: string, b: string): boolean => {
      if (a === b) return false;
      const shorter = a.length <= b.length ? a : b;
      const longer = a.length > b.length ? a : b;
      if (shorter.length < 4) return false;
      if (longer.includes(`(${shorter})`)) return true;
      const idx = longer.lastIndexOf(shorter);
      if (idx > 0 && idx + shorter.length === longer.length) {
        const beforeChar = longer[idx - 1];
        return /[\s(\-—:]/.test(beforeChar) && shorter.length >= 6 && !/^\d/.test(shorter);
      }
      return false;
    };

    const dupIdx = mNorm
      ? out.findIndex((existing) => {
          if (existing.sender !== m.sender) return false;
          const eNorm = norm(existing.text);
          if (!eNorm) return false;
          const isExact = eNorm === mNorm;
          const isSub = !isExact && isTruncatedTail(eNorm, mNorm);
          if (!isExact && !isSub) return false;
          const eMs = Date.parse(existing.timestamp || '') || 0;
          if (!mMs || !eMs) return true;
          const diff = Math.abs(mMs - eMs);
          if (diff <= 120_000) return true;
          if (isSub && diff <= 3_600_000) return true;
          // Skew-resilient match: if one copy is a client optimistic message and the other is
          // a canonical server record (e.g. -52min local clock vs server UTC), merge within 3.3 hours!
          const existingOpt = isOptimisticClientMessageId(existing.id);
          const mOpt = isOptimisticClientMessageId(m.id);
          const existingServer = isCanonicalServerMessage(existing as ChatBotMessage & { eventId?: string });
          const mServer = isCanonicalServerMessage(m as ChatBotMessage & { eventId?: string });
          if ((existingOpt && mServer) || (mOpt && existingServer)) {
            return diff <= 12_000_000;
          }
          return false;
        })
      : -1;

    if (dupIdx >= 0) {
      const existing = out[dupIdx];
      const existingOpt = isOptimisticClientMessageId(existing.id);
      const existingServer = isCanonicalServerMessage(existing as ChatBotMessage & { eventId?: string });
      const mServer = isCanonicalServerMessage(m as ChatBotMessage & { eventId?: string });
      const keepMText = mNorm.length >= norm(existing.text).length;
      const preferServerMeta = (existingOpt && mServer) || (!existingServer && mServer);
      const eMs = Date.parse(existing.timestamp || '') || 0;
      const chosenTimestamp = preferServerMeta
        ? m.timestamp || existing.timestamp
        : isOptimisticClientMessageId(m.id) && !existingOpt
          ? existing.timestamp
          : Math.max(eMs, mMs) > 0 && Math.abs(mMs - eMs) <= 12_000_000
            ? existing.timestamp
            : m.timestamp || existing.timestamp;
      const mergedMsgPic =
        resolveProfilePictureFromRecord(m) || resolveProfilePictureFromRecord(existing);
      out[dupIdx] = {
        ...existing,
        ...(preferServerMeta ? m : {}),
        ...(mergedMsgPic ? { profilePictureUrl: mergedMsgPic } : {}),
        id: preferServerMeta ? m.id : existing.id,
        externalMessageId: m.externalMessageId || existing.externalMessageId,
        text: keepMText ? m.text : existing.text,
        timestamp: chosenTimestamp,
        staffName: pickPreferredStaffName(m.staffName, existing.staffName),
        senderType: m.senderType || existing.senderType,
        staffId: m.staffId || existing.staffId,
        aiEngine: m.aiEngine || existing.aiEngine,
        aiEngineLabel: m.aiEngineLabel || existing.aiEngineLabel,
        imageUrl: m.imageUrl || existing.imageUrl,
        audioUrl: m.audioUrl || existing.audioUrl,
        mediaUrl: m.mediaUrl || existing.mediaUrl,
        mediaType: m.mediaType || existing.mediaType,
        fileUrl: m.fileUrl || existing.fileUrl,
        filename: m.filename || existing.filename,
        audioTranscript: m.audioTranscript || existing.audioTranscript,
        transcript: m.transcript || existing.transcript,
        mediaCaption: m.mediaCaption || existing.mediaCaption,
        messageType: m.messageType || existing.messageType,
        suggestedProducts:
          (Array.isArray(m.suggestedProducts) && m.suggestedProducts.length > 0
            ? m.suggestedProducts
            : undefined) ||
          (Array.isArray(m.productCards) && m.productCards.length > 0
            ? m.productCards
            : undefined) ||
          (Array.isArray(existing.suggestedProducts) && existing.suggestedProducts.length > 0
            ? existing.suggestedProducts
            : undefined) ||
          (Array.isArray(existing.productCards) && existing.productCards.length > 0
            ? existing.productCards
            : undefined),
        productCards:
          (Array.isArray(m.productCards) && m.productCards.length > 0
            ? m.productCards
            : undefined) ||
          (Array.isArray(m.suggestedProducts) && m.suggestedProducts.length > 0
            ? m.suggestedProducts
            : undefined) ||
          (Array.isArray(existing.productCards) && existing.productCards.length > 0
            ? existing.productCards
            : undefined) ||
          (Array.isArray(existing.suggestedProducts) && existing.suggestedProducts.length > 0
            ? existing.suggestedProducts
            : undefined),
        suggestedProductIds:
          (Array.isArray(m.suggestedProductIds) && m.suggestedProductIds.length > 0
            ? m.suggestedProductIds
            : undefined) ||
          (Array.isArray(existing.suggestedProductIds) && existing.suggestedProductIds.length > 0
            ? existing.suggestedProductIds
            : undefined),
        offerCard: m.offerCard || existing.offerCard,
        offerCards:
          (Array.isArray(m.offerCards) && m.offerCards.length > 0 ? m.offerCards : undefined) ||
          (Array.isArray(existing.offerCards) && existing.offerCards.length > 0
            ? existing.offerCards
            : undefined),
        orderFormUrl: m.orderFormUrl || existing.orderFormUrl,
        orderFormCard: m.orderFormCard || existing.orderFormCard,
        sourceBot: m.sourceBot === 'xadik_human' ? 'xadik_human' : m.sourceBot || existing.sourceBot,
        sourceBotLabel:
          String(m.sourceBotLabel || '').includes('মানুষ · XADIK') || m.sourceBot === 'xadik_human'
            ? 'মানুষ · XADIK'
            : m.sourceBotLabel || existing.sourceBotLabel,
        ...mergeMessageReceiptFields(existing, m),
      };
      keys.forEach((k) => {
        seenIds.add(k);
        outIdxByKey.set(k, dupIdx);
      });
      continue;
    }

    out.push(m);
    const pushedIdx = out.length - 1;
    keys.forEach((k) => {
      seenIds.add(k);
      outIdxByKey.set(k, pushedIdx);
    });
    if (m.sender === 'bot' && mNorm && pushedIdx > 0 && out[pushedIdx - 1]?.sender === 'customer') {
      const prevCustNorm = norm(out[pushedIdx - 1].text);
      if (prevCustNorm) {
        const pk = `${prevCustNorm}\u0000${mNorm}`;
        if (!seenPairs.has(pk)) {
          seenPairs.set(pk, { custIdx: pushedIdx - 1, botIdx: pushedIdx });
        }
      }
    }
  }
  return sortChatBotMessagesChronologically(out);
}

export function sortChatBotMessagesChronologically<
  T extends {
    id?: string;
    sender?: string;
    timestamp?: string;
    rawTimestamp?: string;
    seq?: number;
  },
>(msgs: T[]): T[] {
  const senderRank = (s?: string) => (s === 'customer' ? 0 : s === 'bot' ? 1 : 2);
  const items = msgs.map((m, origIdx) => {
    const rawStr = m.rawTimestamp || m.timestamp || '';
    let ms = Date.parse(rawStr) || 0;
    if (!ms && m.id) {
      const idMatch = String(m.id).match(/(\d{13})/);
      if (idMatch) ms = Number(idMatch[1]) || 0;
    }
    return { m, origIdx, ms, seq: typeof m.seq === 'number' ? m.seq : null };
  });

  // Normalize small clock recalibration skew (<= 15s) along explicit seq-ordered items before sorting
  for (let i = 1; i < items.length; i++) {
    const prev = items[i - 1];
    const curr = items[i];
    if (
      prev.seq !== null &&
      curr.seq !== null &&
      curr.seq > prev.seq &&
      curr.ms > 0 &&
      prev.ms > 0 &&
      curr.ms <= prev.ms &&
      prev.ms - curr.ms <= 15_000
    ) {
      curr.ms = prev.ms + 1;
    }
  }

  return items
    .sort((a, b) => {
      const aw = String(a.m.id || '').startsWith('welcome-') ? 0 : 1;
      const bw = String(b.m.id || '').startsWith('welcome-') ? 0 : 1;
      if (aw !== bw) return aw - bw;
      if (a.ms > 0 && b.ms > 0 && a.ms !== b.ms) return a.ms - b.ms;
      if (a.seq !== null && b.seq !== null && a.seq !== b.seq) return a.seq - b.seq;
      if (a.ms === b.ms) {
        const ra = senderRank(a.m.sender);
        const rb = senderRank(b.m.sender);
        if (ra !== rb) return ra - rb;
      }
      return a.origIdx - b.origIdx;
    })
    .map((x) => x.m);
}

function dedupeMessagesList(msgs: ChatBotMessage[] = []): ChatBotMessage[] {
  return dedupeConversationMessages(msgs);
}

export function isConversationHumanNeeded(c: ChatBotConversation): boolean {
  return (
    !c.humanTakeover &&
    (c.humanRequested === true || (c.outcome === 'agent_handoff' && c.humanRequested !== false))
  );
}

export function isConversationHumanActiveOrNeeded(c: ChatBotConversation): boolean {
  return Boolean(c.humanTakeover) || isConversationHumanNeeded(c);
}

export function computeInboxFilterCounts(convs: ChatBotConversation[]): ChatInboxFilterCounts {
  const humanTakeoverCount = convs.filter((c) => Boolean(c.humanTakeover)).length;
  const humanNeededCount = convs.filter(isConversationHumanNeeded).length;
  const aiActiveCount = convs.filter(
    (c) => !isConversationHumanActiveOrNeeded(c) && c.aiEnabled !== false
  ).length;
  return {
    all: convs.length,
    unread: convs.filter((c) => (c.unreadCount || 0) > 0).length,
    human_needed: humanNeededCount,
    ai_active: aiActiveCount,
    human_takeover: humanTakeoverCount,
  };
}

export function filterAndSearchConversations(
  convs: ChatBotConversation[],
  params: {
    filter?: string;
    sort?: InboxSortKey;
    channel?: string;
    search?: string;
    outcome?: string;
    botId?: string;
  }
): ChatBotConversation[] {
  let list = convs;
  if (params.channel === 'all') {
    list = list.filter((c) => resolveConversationChannel(c) !== 'comments');
  } else if (params.channel) {
    list = list.filter((c) => resolveConversationChannel(c) === params.channel);
  }
  if (params.filter === 'unread') {
    list = list.filter((c) => (c.unreadCount || 0) > 0);
  } else if (params.filter === 'unanswered') {
    list = list.filter((c) => isConversationNeedsReply(c));
  } else if (params.filter === 'today') {
    list = list.filter((c) => isConversationTodayDhaka(c));
  } else if (params.filter === 'human') {
    list = list.filter(isConversationHumanActiveOrNeeded);
  } else if (params.filter === 'human_needed') {
    list = list.filter(isConversationHumanNeeded);
  } else if (params.filter === 'ai_active') {
    list = list.filter((c) => !isConversationHumanActiveOrNeeded(c) && c.aiEnabled !== false);
  }

  if (params.outcome && params.outcome !== 'all') {
    list = list.filter((c) => c.outcome === params.outcome);
  }
  if (params.botId && params.botId !== 'all') {
    list = list.filter((c) => c.botId === params.botId);
  }
  if (params.search && params.search.trim()) {
    const q = normalizeSearchText(params.search);
    const qCanonPhone = canonicalizeBdPhone(params.search);
    const qDigits = params.search.replace(/\D/g, '');
    list = list.filter((c) => {
      const cPhone = getConvCanonicalPhone(c);
      const phoneMatch =
        (qCanonPhone && cPhone === qCanonPhone) ||
        (qDigits.length >= 4 && cPhone.includes(qDigits.replace(/^88/, '')));
      return (
        phoneMatch ||
        normalizeSearchText(c.customerName).includes(q) ||
        normalizeSearchText(c.customerPhone).includes(q) ||
        normalizeSearchText(c.visitorIp).includes(q) ||
        normalizeSearchText(c.botName).includes(q) ||
        normalizeSearchText(c.postTitle).includes(q) ||
        normalizeSearchText(c.videoTitle).includes(q) ||
        normalizeSearchText(c.postId).includes(q) ||
        normalizeSearchText(c.commentId).includes(q) ||
        normalizeSearchText(c.keywordMatched).includes(q) ||
        normalizeSearchText(c.linkedOrderNumber || c.orderId).includes(q) ||
        (c.messages || []).some((m) => normalizeSearchText(m.text).includes(q))
      );
    });
  }

  return sortInboxConversations(list, params.sort || 'newest');
}

function mergeMessagesPreservingFullText(
  prevMsgs: ChatBotMessage[] = [],
  nextMsgs: ChatBotMessage[] = [],
  convId?: string
): ChatBotMessage[] {
  const enrichStaffMsg = (msg: ChatBotMessage, fallback?: ChatBotMessage): ChatBotMessage => {
    const isStaff =
      msg.sender === 'staff' ||
      msg.senderType === 'staff' ||
      fallback?.sender === 'staff' ||
      fallback?.senderType === 'staff';
    if (!isStaff) {
      const msgPic = resolveProfilePictureFromRecord(msg) || resolveProfilePictureFromRecord(fallback);
      return {
        ...msg,
        ...(msgPic ? { profilePictureUrl: msgPic } : {}),
        staffName: pickPreferredStaffName(msg.staffName, fallback?.staffName),
        staffId: msg.staffId || fallback?.staffId,
        aiEngine: msg.aiEngine || fallback?.aiEngine,
        aiEngineLabel: msg.aiEngineLabel || fallback?.aiEngineLabel,
      };
    }
    const cachedAuthor = getCachedStaffMessageAuthor({
      messageId: msg.id || fallback?.id,
      externalMessageId: msg.externalMessageId || fallback?.externalMessageId,
      conversationId: convId,
      text: msg.text || fallback?.text,
      staffId: msg.staffId || fallback?.staffId,
      staffName: msg.staffName || fallback?.staffName,
    });
    const bestStaffName = pickPreferredStaffName(
      msg.staffName,
      fallback?.staffName,
      cachedAuthor
    );
    if (bestStaffName && !isGenericStaffFallback(bestStaffName)) {
      rememberStaffMessageAuthor({
        messageId: msg.id,
        externalMessageId: msg.externalMessageId,
        conversationId: convId,
        text: msg.text || fallback?.text,
        staffId: msg.staffId || fallback?.staffId,
        staffName: bestStaffName,
      });
    }
    return {
      ...msg,
      staffName: bestStaffName,
      staffId: msg.staffId || fallback?.staffId,
      senderType: msg.senderType || fallback?.senderType || 'staff',
    };
  };

  if (!prevMsgs.length) return dedupeMessagesList(nextMsgs.map((nm) => enrichStaffMsg(nm)));
  if (!nextMsgs.length) return dedupeMessagesList(prevMsgs.map((pm) => enrichStaffMsg(pm)));
  const prevById = new Map<string, ChatBotMessage>();
  for (const m of prevMsgs) {
    if (m?.id) prevById.set(m.id, m);
  }
  const result = nextMsgs.map((nm) => {
    const pm = nm?.id ? prevById.get(nm.id) : undefined;
    if (pm) {
      const prevText = String(pm.text || '');
      const nextText = String(nm.text || '');
      // Never let a truncated server copy overwrite a richer local UTF-8/Bangla message
      const keepPrevText =
        prevText.length > nextText.length &&
        (nextText.length === 0 || prevText.normalize('NFC').includes(nextText.normalize('NFC')));
      const keptButtons =
        sanitizeMessageButtons(nm.buttons).length > 0
          ? sanitizeMessageButtons(nm.buttons)
          : sanitizeMessageButtons(pm.buttons);
      return enrichStaffMsg(
        {
          ...pm,
          ...nm,
          text: keepPrevText ? prevText : nextText,
          ...(keptButtons.length > 0 ? { buttons: keptButtons } : {}),
          ...(nm.buttonSetId || pm.buttonSetId ? { buttonSetId: nm.buttonSetId || pm.buttonSetId } : {}),
          ...(nm.buttonSetName || pm.buttonSetName ? { buttonSetName: nm.buttonSetName || pm.buttonSetName } : {}),
          timestamp:
            nm.timestamp && !Number.isNaN(Date.parse(nm.timestamp))
              ? nm.timestamp
              : pm.timestamp || nm.timestamp,
          sourceBot: nm.sourceBot || pm.sourceBot,
          sourceBotLabel: nm.sourceBotLabel || pm.sourceBotLabel,
          ...mergeMessageReceiptFields(pm, nm),
        },
        pm
      );
    }
    // Check if an identical sender message exists locally with fuller Bangla text or richer staff metadata
    const nextText = String(nm.text || '').normalize('NFC').trim();
    if (nextText) {
      const fullerMatch = prevMsgs.find((pmItem) => {
        if (pmItem.sender !== nm.sender) return false;
        const pNorm = String(pmItem.text || '').normalize('NFC').trim();
        if (pNorm !== nextText && (pNorm.length <= nextText.length || !pNorm.includes(nextText))) return false;
        const tDiff = Math.abs(
          new Date(pmItem.timestamp || 0).getTime() - new Date(nm.timestamp || 0).getTime()
        );
        return Number.isFinite(tDiff) && tDiff <= 12_000_000;
      });
      if (fullerMatch) {
        const keepFuller = String(fullerMatch.text || '').length > nextText.length;
        return enrichStaffMsg(
          {
            ...nm,
            text: keepFuller ? fullerMatch.text : nm.text,
            sourceBot: nm.sourceBot || fullerMatch.sourceBot,
            sourceBotLabel: nm.sourceBotLabel || fullerMatch.sourceBotLabel,
          },
          fullerMatch
        );
      }
    }
    return enrichStaffMsg(nm);
  });
  return dedupeMessagesList([...result, ...prevMsgs]);
}

export function mergeConversationsWithUnified(
  serverItems: ChatBotConversation[] | null,
  params: {
    page?: number;
    limit?: number;
    search?: string;
    outcome?: string;
    filter?: string;
    botId?: string;
    includeTest?: boolean;
    onlyTest?: boolean;
  }
): {
  items: ChatBotConversation[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  filterCounts: ChatInboxFilterCounts;
  storageStartedAt: string;
} {
  const unified = loadUnifiedBotConversations();
  const map = new Map<string, ChatBotConversation>();

  for (const item of unified) {
    map.set(item.id, item);
  }
  for (const item of serverItems || []) {
    if (!item?.id) continue;
    const prev = map.get(item.id);
    if (!prev) {
      const seededMessages = mergeMessagesPreservingFullText([], item.messages || [], item.id);
      const seededStaffNames = seededMessages
        .filter((m) => m.sender === 'staff' || m.senderType === 'staff')
        .map((m) => m.staffName)
        .reverse();
      const seededPic = resolveConversationProfilePicture({
        ...item,
        messages: seededMessages,
      });
      map.set(
        item.id,
        applyPersistentReadState(
          normalizeConversationProfilePicture({
            ...item,
            ...(seededPic ? { profilePictureUrl: seededPic } : {}),
            takenOverBy: item.humanTakeover
              ? pickPreferredStaffName(item.takenOverBy, ...seededStaffNames)
              : item.takenOverBy,
            messages: seededMessages,
          })
        )
      );
      continue;
    }
    const prevUpdMs = Date.parse(prev.updatedAt || prev.createdAt || '') || 0;
    const itemUpdMs = Date.parse(item.updatedAt || item.createdAt || '') || 0;
    const mergedMessages = mergeMessagesPreservingFullText(
      prev.messages || [],
      item.messages || [],
      item.id
    );
    const fallbackCombined =
      (prev.messages?.length || 0) > mergedMessages.length
        ? dedupeMessagesList([...(item.messages || []), ...(prev.messages || [])])
        : mergedMessages;
    const latestMerchantReplyMs = fallbackCombined.reduce((maxMs, m) => {
      const isXadikStaff =
        m.sender === 'staff' &&
        (m.sourceBot === 'xadik_human' ||
          m.eventType === 'merchant_reply' ||
          m.eventType === 'human_reply' ||
          String(m.sourceBotLabel || '').includes('মানুষ · XADIK'));
      if (!isXadikStaff) return maxMs;
      return Math.max(maxMs, Date.parse(m.timestamp || '') || 0);
    }, 0);
    const hasUnrefutedMerchantTakeover =
      Boolean(prev.humanTakeover) &&
      latestMerchantReplyMs > 0 &&
      latestMerchantReplyMs >= itemUpdMs - 2_000;
    const preferLocalHumanState = prevUpdMs > itemUpdMs || hasUnrefutedMerchantTakeover;
    const effectiveHumanTakeover = preferLocalHumanState
      ? Boolean(prev.humanTakeover)
      : Boolean(item.humanTakeover);
    const staffMsgNames = fallbackCombined
      .filter((m) => m.sender === 'staff' || m.senderType === 'staff')
      .map((m) => m.staffName)
      .reverse();
    const resolvedPic = resolveConversationProfilePicture(
      { ...item, messages: fallbackCombined },
      prev
    );
    map.set(
      item.id,
      applyPersistentReadState(
        normalizeConversationProfilePicture(
          {
            ...prev,
            ...item,
            ...(resolvedPic ? { profilePictureUrl: resolvedPic } : {}),
            messages: fallbackCombined,
            sourceBot: item.sourceBot || prev.sourceBot,
            sourceBotLabel: item.sourceBotLabel || prev.sourceBotLabel,
            humanTakeover: effectiveHumanTakeover,
            humanRequested: preferLocalHumanState
              ? Boolean(prev.humanRequested)
              : (item.humanRequested ?? prev.humanRequested ?? false),
            ...mergeTypingFields(prev, item),
            aiEnabled: preferLocalHumanState ? prev.aiEnabled : item.aiEnabled,
            takenOverBy: effectiveHumanTakeover
              ? pickPreferredStaffName(
                  preferLocalHumanState ? prev.takenOverBy : item.takenOverBy,
                  prev.takenOverBy,
                  item.takenOverBy,
                  ...staffMsgNames
                )
              : undefined,
            takenOverAt: effectiveHumanTakeover
              ? (preferLocalHumanState ? prev.takenOverAt : item.takenOverAt)
              : undefined,
            aiResumeAt: effectiveHumanTakeover
              ? (item.aiResumeAt !== undefined && item.aiResumeAt !== null && item.aiResumeAt !== ''
                  ? item.aiResumeAt
                  : prev.aiResumeAt ?? item.aiResumeAt)
              : null,
            lastStaffReplyAt: effectiveHumanTakeover
              ? (item.lastStaffReplyAt ?? prev.lastStaffReplyAt)
              : null,
            unreadCount: item.unreadCount ?? prev.unreadCount ?? 0,
            customerBlocked: item.customerBlocked ?? prev.customerBlocked ?? false,
            postImageUrl: item.postImageUrl || prev.postImageUrl,
            postUrl: item.postUrl || prev.postUrl,
            commentUrl: item.commentUrl || prev.commentUrl,
            linkedOrderId: item.linkedOrderId || item.orderId || prev.linkedOrderId || prev.orderId,
            linkedOrderNumber: item.linkedOrderNumber || prev.linkedOrderNumber,
            orderLinkFailed:
              item.linkedOrderId || item.orderId ? false : prev.orderLinkFailed,
            orderLinkError:
              item.linkedOrderId || item.orderId ? undefined : prev.orderLinkError,
            updatedAt:
              itemUpdMs >= prevUpdMs && item.updatedAt ? item.updatedAt : prev.updatedAt || item.updatedAt,
          },
          prev
        ),
        prev
      )
    );
  }

  // Only collapse a local sf-conv-* into a matching server thread when:
  // - Its ID is explicitly listed in sc.mergedIds, OR
  // - Both threads are anonymous (!canonicalPhone) and match exact sessionId OR exact first customer text within 60s.
  // Never let a known-phone customer thread swallow an anonymous visitor thread!
  const serverValues = Array.from(map.values()).filter((c) => !String(c.id || '').startsWith('sf-conv-'));
  const normTxt = (s?: string) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const baseMergedRaw = Array.from(map.values()).filter((c) => {
    if (!String(c.id || '').startsWith('sf-conv-') || serverValues.length === 0) return true;
    const cPhone = getConvCanonicalPhone(c);
    const explicitlyMerged = serverValues.some(
      (sc) => Array.isArray(sc.mergedIds) && sc.mergedIds.includes(c.id)
    );
    if (explicitlyMerged) return false;
    // Known-phone local threads are merged cleanly by mergeDuplicateCustomerThreads below
    if (cPhone) return true;
    const cFirstCust = normTxt((c.messages || []).find((m) => m.sender === 'customer')?.text);
    const cMs = Date.parse(c.createdAt || c.updatedAt || '') || 0;
    const matchedAnonServer = serverValues.some((sc) => {
      if (getConvCanonicalPhone(sc)) return false;
      if (c.sessionId && sc.sessionId && c.sessionId === sc.sessionId) return true;
      if (!cFirstCust) return false;
      const scMs = Date.parse(sc.createdAt || sc.updatedAt || '') || 0;
      if (!cMs || !scMs || Math.abs(cMs - scMs) > 60_000) return false;
      return (sc.messages || []).some((m) => m.sender === 'customer' && normTxt(m.text) === cFirstCust);
    });
    return !matchedAnonServer;
  });
  let baseMerged = applyPersistentReadStateList(mergeDuplicateCustomerThreads(baseMergedRaw));

  // Persist merged local copy whenever duplicates were collapsed or server returned merged threads
  // (Always preserves local-only anonymous visitor threads via mergeDuplicateCustomerThreads!)
  if (typeof window !== 'undefined') {
    const serverHadDups = Array.isArray(serverItems) && mergeDuplicateCustomerThreads(serverItems).length < serverItems.length;
    if (baseMerged.length < unified.length || serverHadDups) {
      try {
        const nextLocal = mergeDuplicateCustomerThreads([
          ...unified,
          ...(serverItems || []),
        ]).slice(0, 150);
        localStorage.setItem(CHATBOT_CONVS_STORAGE_KEY, JSON.stringify(nextLocal));
      } catch {
        // Ignore storage quota errors
      }
    }
  }

  const includeTest = params.includeTest ?? isPreviewEnvironment();
  if (params.onlyTest) {
    baseMerged = baseMerged.filter((c) => Boolean(c.isTest));
  } else if (!includeTest) {
    baseMerged = baseMerged.filter((c) => !c.isTest);
  }

  const filterCounts = computeInboxFilterCounts(baseMerged);
  const merged = filterAndSearchConversations(baseMerged, {
    filter: params.filter,
    outcome: params.outcome,
    botId: params.botId,
    search: params.search,
  });

  const page = Math.max(1, params.page || 1);
  const limit = Math.max(1, params.limit || 50);
  const total = merged.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  const paged = merged.slice(start, start + limit);

  const oldest = merged.length > 0 ? merged[merged.length - 1].createdAt : '';

  return {
    items: paged,
    total,
    page,
    limit,
    totalPages,
    filterCounts,
    storageStartedAt: oldest || '',
  };
}

export function loadLocalRuntimeSnapshot(): ChatBotRuntimeSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CHATBOT_RUNTIME_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ChatBotRuntimeSnapshot;
  } catch {
    return null;
  }
}

export async function loadChatBotRuntimeSnapshot(): Promise<ChatBotRuntimeSnapshot | null> {
  const local = loadLocalRuntimeSnapshot();
  try {
    if (db) {
      const snap = await getDoc(doc(db, 'websiteSettings', CHATBOT_RUNTIME_DOC_ID));
      if (snap.exists()) {
        const remote = snap.data() as ChatBotRuntimeSnapshot;
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(CHATBOT_RUNTIME_STORAGE_KEY, JSON.stringify(remote));
          } catch {}
        }
        return remote;
      }
    }
  } catch {
    // Fall back to local cache silently
  }
  return local;
}

export async function saveChatBotRuntimeSnapshot(
  snapshot: ChatBotRuntimeSnapshot
): Promise<void> {
  const nowIso = new Date().toISOString();
  const sanitized: ChatBotRuntimeSnapshot = {
    brains: (snapshot.brains || []).map((b) => ({
      id: b.id,
      name: b.name,
      provider: b.provider,
      connectionMethod: b.connectionMethod,
      model: b.model,
      baseUrl: b.baseUrl,
      isConnected: Boolean(b.isConnected),
      hasKey: Boolean(b.hasKey),
      maskedKey: b.maskedKey,
      lastTestedAt: b.lastTestedAt,
      lastTestOk: b.lastTestOk,
      lastTestMessage: b.lastTestMessage,
      isBuiltIn: b.isBuiltIn,
      createdAt: b.createdAt || snapshot.updatedAt || nowIso,
      updatedAt: b.updatedAt || nowIso,
    })),
    connectedCount: Number(snapshot.connectedCount || 0),
    activeBrainId: snapshot.activeBrainId,
    lastTestedAt: snapshot.lastTestedAt,
    lastTestOk: snapshot.lastTestOk,
    lastTestMessage: snapshot.lastTestMessage,
    updatedAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(CHATBOT_RUNTIME_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {}
  }

  try {
    if (db) {
      await setDoc(doc(db, 'websiteSettings', CHATBOT_RUNTIME_DOC_ID), sanitized, {
        merge: true,
      });
    }
  } catch {
    // Expected when non-admin views storefront or offline
  }
}

export function buildUnifiedBotOverviewFallback(params: {
  siteSettings: SiteSettings;
  orders?: Order[];
  runtimeSnapshot?: ChatBotRuntimeSnapshot | null;
  geminiConnectedFromHub?: boolean;
}): ChatBotOverviewResponse {
  const { siteSettings, orders = [], runtimeSnapshot, geminiConnectedFromHub } = params;
  const botEnabled = siteSettings.aiBotEnabled !== false;
  const activeBrainId = siteSettings.aiBotActiveBrainId || 'brain-gemini-default';
  const configuredBotName = (siteSettings.aiBotName || 'KenaX AI Assistant').trim();

  let brains: AiBrainConfig[] = [];
  if (runtimeSnapshot?.brains && runtimeSnapshot.brains.length > 0) {
    brains = runtimeSnapshot.brains.map((b) => ({ ...b }));
  }

  const hasChosenBrain = brains.some((b) => b.id === activeBrainId);
  if (!hasChosenBrain) {
    const hasAiModel = Boolean(geminiConnectedFromHub);
    brains.unshift({
      id: activeBrainId,
      name: configuredBotName,
      provider: 'gemini_builtin',
      connectionMethod: 'api_key',
      model: hasAiModel ? 'gemini-helium' : 'rules-catalog-engine',
      isConnected: botEnabled,
      hasKey: botEnabled,
      lastTestedAt:
        runtimeSnapshot?.lastTestedAt ||
        siteSettings.aiBotPromptLastSavedAt ||
        undefined,
      lastTestOk: botEnabled ? (runtimeSnapshot?.lastTestOk ?? true) : false,
      lastTestMessage: botEnabled
        ? runtimeSnapshot?.lastTestMessage ||
          (hasAiModel
            ? 'স্টোরফ্রন্ট বট ও Gemini AI ইঞ্জিন সক্রিয়'
            : 'স্টোরফ্রন্ট রুলস ও ক্যাটালগ বট সক্রিয়')
        : 'বট সেটিংস থেকে বন্ধ রাখা হয়েছে',
      isBuiltIn: true,
      createdAt:
        runtimeSnapshot?.updatedAt ||
        siteSettings.aiBotPromptLastSavedAt ||
        getCalibratedNowIso(),
      updatedAt: siteSettings.aiBotPromptLastSavedAt || getCalibratedNowIso(),
    });
  } else if (botEnabled) {
    brains = brains.map((b) =>
      b.id === activeBrainId
        ? {
            ...b,
            name: b.name || configuredBotName,
            isConnected: b.isConnected || botEnabled,
            hasKey: b.hasKey || botEnabled,
            lastTestOk: b.lastTestOk ?? true,
            lastTestMessage:
              b.lastTestMessage || 'স্টোরফ্রন্ট রুলস ও ক্যাটালগ বট সক্রিয়',
          }
        : b
    );
  }

  const connectedCount = brains.filter((b) => b.isConnected).length;
  const allConvs = loadUnifiedBotConversations();
  const isTestEnv = isPreviewEnvironment();
  const realConvs = isTestEnv ? allConvs : allConvs.filter((c) => !c.isTest);
  const testConvs = allConvs.filter((c) => Boolean(c.isTest));

  const botOrders = (orders || []).filter(
    (o: any) =>
      Boolean(o?.isAiBotOrder || o?.orderSource === 'chatbot') &&
      (isTestEnv || !isTestOrderRecord(o))
  );
  const testOrders = (orders || []).filter(
    (o: any) => Boolean(o?.isAiBotOrder || o?.orderSource === 'chatbot') && isTestOrderRecord(o)
  );

  const ruleStats: Record<string, ChatBotRuleStat> = {};
  const byBotMap = new Map<
    string,
    {
      botId: string;
      botName: string;
      conversations: number;
      orders: number;
      unanswered: number;
      agentHandoffs: number;
    }
  >();
  const dailyMap = new Map<string, ChatBotDailyAggregate>();

  for (const conv of realConvs) {
    const bId = conv.botId || activeBrainId;
    const bName = conv.botName || configuredBotName;
    const botBucket = byBotMap.get(bId) || {
      botId: bId,
      botName: bName,
      conversations: 0,
      orders: 0,
      unanswered: 0,
      agentHandoffs: 0,
    };
    botBucket.conversations += 1;
    if (conv.outcome === 'ordered') botBucket.orders += 1;
    if (conv.outcome === 'unanswered') botBucket.unanswered += 1;
    if (conv.outcome === 'agent_handoff') botBucket.agentHandoffs += 1;
    byBotMap.set(bId, botBucket);

    const dateKey = String(conv.createdAt || getCalibratedNowIso()).slice(0, 10);
    const dailyKey = `${dateKey}__${bId}`;
    const dayBucket = dailyMap.get(dailyKey) || {
      date: dateKey,
      botId: bId,
      botName: bName,
      conversations: 0,
      orders: 0,
      unanswered: 0,
      agentHandoffs: 0,
    };
    dayBucket.conversations += 1;
    if (conv.outcome === 'ordered') dayBucket.orders += 1;
    if (conv.outcome === 'unanswered') dayBucket.unanswered += 1;
    if (conv.outcome === 'agent_handoff') dayBucket.agentHandoffs += 1;
    dailyMap.set(dailyKey, dayBucket);

    for (const m of conv.messages || []) {
      if (m.ruleMatchedId) {
        const cur = ruleStats[m.ruleMatchedId] || {
          ruleId: m.ruleMatchedId,
          hitCount: 0,
        };
        cur.hitCount += 1;
        cur.lastTriggeredAt = m.timestamp || conv.updatedAt;
        ruleStats[m.ruleMatchedId] = cur;
      }
    }
  }

  const totalConversations = realConvs.length;
  const totalOrders = Math.max(
    realConvs.filter((c) => c.outcome === 'ordered').length,
    botOrders.length
  );
  const totalUnanswered = realConvs.filter((c) => c.outcome === 'unanswered').length;
  const totalHandoffs = realConvs.filter((c) => c.outcome === 'agent_handoff').length;

  return {
    brains,
    connectedCount,
    retention: DEFAULT_RETENTION_CONFIG,
    cleanupJustRan: false,
    cleanupJustRemoved: 0,
    ruleStats,
    analytics: {
      daily: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      byBot: Array.from(byBotMap.values()).map((b) => ({
        ...b,
        conversionRate: b.conversations > 0 ? Math.round((b.orders / b.conversations) * 100) : 0,
      })),
      totals: {
        conversations: totalConversations,
        orders: totalOrders,
        unanswered: totalUnanswered,
        agentHandoffs: totalHandoffs,
        conversionRate:
          totalConversations > 0 ? Math.round((totalOrders / totalConversations) * 100) : 0,
      },
      deletedConversationIds: [],
    },
    testSummary: {
      testConversations: testConvs.length,
      testUnanswered: testConvs.filter((c) => c.outcome === 'unanswered').length,
      testMemories: 0,
      testOrderIds: testOrders.map((o) => o.id),
    },
    unansweredOpen: totalUnanswered,
  };
}

export async function runClientStorefrontBotProbe(params: {
  siteSettings: SiteSettings;
  products: Product[];
  activeBrain: AiBrainConfig;
}): Promise<{ ok: boolean; message: string; updatedBrain: AiBrainConfig }> {
  const { siteSettings, products, activeBrain } = params;
  const nowIso = getCalibratedNowIso();

  if (siteSettings.aiBotEnabled === false) {
    const failedBrain: AiBrainConfig = {
      ...activeBrain,
      isConnected: false,
      lastTestedAt: nowIso,
      lastTestOk: false,
      lastTestMessage: 'চ্যাট বট সেটিংস থেকে বন্ধ আছে',
      updatedAt: nowIso,
    };
    await saveChatBotRuntimeSnapshot({
      brains: [failedBrain],
      connectedCount: 0,
      activeBrainId: failedBrain.id,
      lastTestedAt: nowIso,
      lastTestOk: false,
      lastTestMessage: failedBrain.lastTestMessage,
    });
    return { ok: false, message: failedBrain.lastTestMessage!, updatedBrain: failedBrain };
  }

  // Test local rule + catalog matrix pipeline used live by CustomerFloatingChat
  const ruleProbe = evaluateChatBotRules(
    'ডেলিভারি চার্জ কত',
    siteSettings.chatBotRules,
    siteSettings,
    'bn'
  );
  const catalogProbe = searchCatalogHierarchicalMatrix(
    'product',
    products as any,
    (siteSettings.categories as any) || [],
    'bn'
  );

  // Also probe /api/gemini/chat non-destructively (will succeed on Express, HTML fallback on Hosting)
  let serverAiLive = false;
  try {
    const res = await fetch('/api/gemini/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'ping',
        language: 'bn',
        isTest: true,
        productsList: (products || []).slice(0, 1),
      }),
    });
    if (res.ok && isJsonContentResponse(res)) {
      const data = await res.json();
      if (data?.reply) serverAiLive = true;
    }
  } catch {
    // Ignore when Express backend is absent
  }

  const storefrontReady = Boolean(ruleProbe || catalogProbe || (products && products.length > 0));
  const ok = serverAiLive || storefrontReady;
  const message = serverAiLive
    ? 'সার্ভার AI এবং স্টোরফ্রন্ট বট সফলভাবে যাচাই হয়েছে'
    : storefrontReady
      ? 'স্টোরফ্রন্ট রুলস ও ক্যাটালগ বট যাচাই সম্পন্ন'
      : 'স্টোরফ্রন্ট ক্যাটালগ বা রুল পাওয়া যায়নি';

  const updatedBrain: AiBrainConfig = {
    ...activeBrain,
    isConnected: ok,
    hasKey: ok,
    lastTestedAt: nowIso,
    lastTestOk: ok,
    lastTestMessage: message,
    updatedAt: nowIso,
  };

  await saveChatBotRuntimeSnapshot({
    brains: [updatedBrain],
    connectedCount: ok ? 1 : 0,
    activeBrainId: updatedBrain.id,
    lastTestedAt: nowIso,
    lastTestOk: ok,
    lastTestMessage: message,
  });

  return { ok, message, updatedBrain };
}

/**
 * Append a system event message (e.g. Messenger webview order submitted) to a unified conversation.
 */
export function addUnifiedSystemMessage(
  convId: string,
  text: string,
  meta?: {
    messageId?: string;
    orderId?: string;
    eventType?: string;
    timestamp?: string;
  }
): ChatBotConversation | null {
  const cleanConvId = String(convId || '').trim();
  const cleanText = String(text || '').trim();
  if (!cleanConvId || !cleanText) return null;

  const list = loadUnifiedBotConversations();
  const selector = collectMatchingThreadSelector(list, cleanConvId);
  const idx = list.findIndex((c) => isThreadMatchedBySelector(c, selector));
  if (idx < 0) return null;

  const nowIso =
    meta?.timestamp && !Number.isNaN(Date.parse(meta.timestamp))
      ? meta.timestamp
      : getCalibratedNowIso();
  const msgId =
    meta?.messageId ||
    (meta?.orderId
      ? `sys-order-${meta.orderId}`
      : `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);

  const conv = list[idx];
  const existingMsgs = Array.isArray(conv.messages) ? conv.messages : [];
  if (existingMsgs.some((m) => m && m.id === msgId)) {
    return conv;
  }

  const nextMsg: ChatBotMessage = {
    id: msgId,
    sender: 'bot',
    senderType: 'system' as any,
    text: cleanText,
    timestamp: nowIso,
    eventType: meta?.eventType || 'order_submitted',
    messageType: 'system',
    ...(meta?.orderId ? { orderId: meta.orderId } : {}),
  } as ChatBotMessage;

  const updatedConv: ChatBotConversation = {
    ...conv,
    updatedAt: nowIso,
    messages: [...existingMsgs, nextMsg],
  };

  const nextList = [...list];
  nextList[idx] = updatedConv;
  saveUnifiedBotConversations(nextList);
  return updatedConv;
}

