import { buildStaffAuthHeaders } from './firebase';
import { getEnvApiHeaders } from '../utils/envHelper';
import {
  clearUnifiedBotConversations,
  deleteUnifiedBotConversation,
  deleteUnifiedBotConversationsByPhone,
  isJsonContentResponse,
  mergeConversationsWithUnified,
  purgeUnifiedBotTestConversations,
} from './chatBotUnifiedSync';
import type {
  AiBrainConfig,
  AiBrainConnectionMethod,
  AiBrainProvider,
  ChatBotConversation,
  ChatBotCustomerMemory,
  ChatBotDailyAggregate,
  ChatBotRetentionConfig,
  ChatBotRule,
  ChatBotRuleStat,
  ChatBotSavedQA,
  ChatBotSessionMemory,
  ChatBotUnansweredItem,
  Product,
  SiteSettings,
} from '../types';

export const AI_BRAINS_UPDATED_EVENT = 'kenax-ai-brains-updated';

export function notifyAiBrainsUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AI_BRAINS_UPDATED_EVENT));
  }
}

async function parseJsonResponseSafe<T>(res: Response, errMsg: string): Promise<T> {
  if (!res.ok || !isJsonContentResponse(res)) {
    let serverErr = '';
    if (isJsonContentResponse(res)) {
      try {
        const j = await res.json();
        serverErr = j?.error || j?.message || '';
      } catch {}
    }
    throw new Error(serverErr || errMsg);
  }
  return res.json();
}

export interface AiBrainsPublicStatus {
  hasConnectedBrain: boolean;
  connectedCount: number;
  totalCount: number;
  activeBrainId: string | null;
  activeBrainName: string | null;
  activeModel: string | null;
  brains: AiBrainConfig[];
}

export async function fetchAiBrainsStatus(): Promise<AiBrainsPublicStatus> {
  const res = await fetch('/api/ai-brains/status', {
    headers: { Accept: 'application/json', ...getEnvApiHeaders() },
  });
  return parseJsonResponseSafe<AiBrainsPublicStatus>(res, 'AI ব্রেইন স্ট্যাটাস লোড ব্যর্থ');
}

export async function fetchAdminAiBrains(): Promise<AiBrainConfig[]> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch('/api/admin/ai-brains', { headers });
  const data = await parseJsonResponseSafe<{ brains?: AiBrainConfig[] }>(res, 'AI ব্রেইন তালিকা লোড ব্যর্থ');
  return Array.isArray(data.brains) ? data.brains : [];
}

export async function saveAdminAiBrain(payload: {
  id?: string;
  name: string;
  provider: AiBrainProvider;
  connectionMethod: AiBrainConnectionMethod;
  model: string;
  baseUrl?: string;
  apiKey?: string;
}): Promise<AiBrainConfig> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch('/api/admin/ai-brains', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponseSafe<{ brain: AiBrainConfig }>(res, 'AI ব্রেইন সংরক্ষণ ব্যর্থ');
  notifyAiBrainsUpdated();
  return data.brain;
}

export async function testAdminAiBrain(
  brainId: string,
  connectOnSuccess = true
): Promise<{ ok: boolean; message: string; latencyMs?: number; brain?: AiBrainConfig; unavailable?: boolean }> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(`/api/admin/ai-brains/${encodeURIComponent(brainId)}/test`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ connectOnSuccess }),
  });
  if (!isJsonContentResponse(res)) {
    return { ok: false, message: 'সার্ভার টেস্ট এন্ডপয়েন্ট পাওয়া যায়নি', unavailable: true };
  }
  const data = await res.json().catch(() => ({ ok: false, message: 'টেস্ট ব্যর্থ হয়েছে' }));
  notifyAiBrainsUpdated();
  return data;
}

export async function toggleAdminAiBrain(
  brainId: string,
  isConnected: boolean
): Promise<AiBrainConfig> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(`/api/admin/ai-brains/${encodeURIComponent(brainId)}/toggle`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ isConnected }),
  });
  const data = await parseJsonResponseSafe<{ brain: AiBrainConfig }>(res, 'সংযোগ পরিবর্তন ব্যর্থ');
  notifyAiBrainsUpdated();
  return data.brain;
}

export async function deleteAdminAiBrain(brainId: string): Promise<boolean> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(`/api/admin/ai-brains/${encodeURIComponent(brainId)}`, {
    method: 'DELETE',
    headers,
  });
  const data = await parseJsonResponseSafe<{ ok?: boolean }>(res, 'AI ব্রেইন মুছতে ব্যর্থ');
  notifyAiBrainsUpdated();
  return Boolean(data.ok);
}

// =========================================================================
// CHAT BOT ADMIN OVERVIEW, CONVERSATIONS, MEMORY, UNANSWERED, TESTER
// =========================================================================

export interface ChatBotOverviewResponse {
  brains: AiBrainConfig[];
  connectedCount: number;
  retention: ChatBotRetentionConfig;
  cleanupJustRan: boolean;
  cleanupJustRemoved: number;
  ruleStats: Record<string, ChatBotRuleStat>;
  analytics: {
    daily: ChatBotDailyAggregate[];
    byBot: Array<{
      botId: string;
      botName: string;
      conversations: number;
      orders: number;
      unanswered: number;
      agentHandoffs: number;
      conversionRate: number;
    }>;
    totals: {
      conversations: number;
      orders: number;
      unanswered: number;
      agentHandoffs: number;
      conversionRate: number;
    };
    deletedConversationIds: string[];
  };
  testSummary: {
    testConversations: number;
    testUnanswered: number;
    testMemories: number;
    testOrderIds: string[];
  };
  unansweredOpen: number;
}

export async function fetchChatBotOverview(params?: {
  from?: string;
  to?: string;
}): Promise<ChatBotOverviewResponse> {
  const headers = await buildStaffAuthHeaders();
  const qs = new URLSearchParams();
  if (params?.from) qs.set('from', params.from);
  if (params?.to) qs.set('to', params.to);
  const res = await fetch(`/api/admin/chatbot/overview${qs.toString() ? `?${qs}` : ''}`, { headers });
  return parseJsonResponseSafe<ChatBotOverviewResponse>(res, 'চ্যাটবট ওভারভিউ লোড ব্যর্থ');
}

export async function sendRealChatBotMessage(payload: {
  message: string;
  conversationId?: string;
  brainId?: string;
  botSettings?: Partial<SiteSettings>;
  rules?: ChatBotRule[];
  productsList?: Product[];
  sessionMemory?: ChatBotSessionMemory;
  isTest?: boolean;
}) {
  const res = await fetch('/api/chatbot/respond', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'চ্যাট উত্তর আনা যায়নি');
  return data;
}

export async function recordBotOrderLink(payload: {
  orderId: string;
  conversationId?: string;
  botId?: string;
  botName?: string;
  customerPhone?: string;
  customerName?: string;
  customerAddress?: string;
  isTest?: boolean;
}) {
  await fetch('/api/chatbot/record-order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getEnvApiHeaders() },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

export async function fetchChatBotConversations(params: {
  page?: number;
  limit?: number;
  search?: string;
  outcome?: string;
  botId?: string;
  includeTest?: boolean;
  onlyTest?: boolean;
}): Promise<{
  items: ChatBotConversation[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  storageStartedAt: string;
}> {
  const headers = await buildStaffAuthHeaders();
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.search) qs.set('search', params.search);
  if (params.outcome && params.outcome !== 'all') qs.set('outcome', params.outcome);
  if (params.botId && params.botId !== 'all') qs.set('botId', params.botId);
  if (params.includeTest) qs.set('includeTest', 'true');
  if (params.onlyTest) qs.set('onlyTest', 'true');
  try {
    const res = await fetch(`/api/admin/chatbot/conversations?${qs}`, { headers });
    if (res.ok && isJsonContentResponse(res)) {
      const serverData = await res.json();
      return mergeConversationsWithUnified(serverData.items || [], params);
    }
  } catch {
    // Fall back to unified storefront conversations
  }
  return mergeConversationsWithUnified(null, params);
}

export async function fetchSingleChatBotConversation(
  conversationId: string
): Promise<{ conversation: ChatBotConversation | null; deleted: boolean }> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(
    `/api/admin/chatbot/conversations/${encodeURIComponent(conversationId)}`,
    { headers }
  );
  if (!res.ok) throw new Error('চ্যাট লোড ব্যর্থ');
  return res.json();
}

export async function sendStaffHumanReply(
  conversationId: string,
  text: string
): Promise<ChatBotConversation> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(
    `/api/admin/chatbot/conversations/${encodeURIComponent(conversationId)}/staff-reply`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ text }),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'রিপ্লাই পাঠানো ব্যর্থ');
  return data.conversation;
}

export async function releaseConversationToBot(
  conversationId: string
): Promise<ChatBotConversation> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(
    `/api/admin/chatbot/conversations/${encodeURIComponent(conversationId)}/release`,
    {
      method: 'POST',
      headers,
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'রিলিজ ব্যর্থ');
  return data.conversation;
}

export async function deleteSingleConversation(conversationId: string): Promise<boolean> {
  deleteUnifiedBotConversation(conversationId);
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch(
      `/api/admin/chatbot/conversations/${encodeURIComponent(conversationId)}`,
      { method: 'DELETE', headers }
    );
    return res.ok;
  } catch {
    return true;
  }
}

export async function deleteCustomerConversations(phone: string): Promise<number> {
  deleteUnifiedBotConversationsByPhone(phone);
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch(
      `/api/admin/chatbot/conversations/by-customer/${encodeURIComponent(phone)}`,
      { method: 'DELETE', headers }
    );
    if (!isJsonContentResponse(res)) return 1;
    const data = await res.json().catch(() => ({}));
    return Number(data.removedCount || 0);
  } catch {
    return 1;
  }
}

export async function clearAllChatBotConversations(): Promise<number> {
  clearUnifiedBotConversations();
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch('/api/admin/chatbot/conversations', { method: 'DELETE', headers });
    if (!isJsonContentResponse(res)) return 0;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'সব চ্যাট মুছতে ব্যর্থ');
    return Number(data.removedCount || 0);
  } catch {
    return 0;
  }
}

export async function updateChatBotRetention(
  patch: Partial<ChatBotRetentionConfig>
): Promise<{ retention: ChatBotRetentionConfig; removedCount: number }> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch('/api/admin/chatbot/retention', {
    method: 'PUT',
    headers,
    body: JSON.stringify(patch),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'রিটেনশন সেটিংস সংরক্ষণ ব্যর্থ');
  return data;
}

export async function fetchChatBotMemories(
  includeTest = false
): Promise<{ memories: ChatBotCustomerMemory[]; retention: ChatBotRetentionConfig }> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(
    `/api/admin/chatbot/memory${includeTest ? '?includeTest=true' : ''}`,
    { headers }
  );
  if (!res.ok || !isJsonContentResponse(res)) {
    return {
      memories: [],
      retention: { autoDeleteEnabled: false, autoDeletePeriod: '7d', memoryRetentionDays: 90 },
    };
  }
  return res.json();
}

export async function forgetCustomerMemoryApi(phone: string): Promise<boolean> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(`/api/admin/chatbot/memory/${encodeURIComponent(phone)}`, {
    method: 'DELETE',
    headers,
  });
  return res.ok && isJsonContentResponse(res);
}

export async function fetchChatBotUnanswered(
  includeTest = false
): Promise<{ unanswered: ChatBotUnansweredItem[]; savedQAs: ChatBotSavedQA[] }> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(
    `/api/admin/chatbot/unanswered${includeTest ? '?includeTest=true' : ''}`,
    { headers }
  );
  if (!res.ok || !isJsonContentResponse(res)) {
    return { unanswered: [], savedQAs: [] };
  }
  return res.json();
}

export async function resolveUnansweredItemApi(
  unansweredId: string,
  reply: string,
  question?: string
): Promise<{ item: ChatBotUnansweredItem; qa: ChatBotSavedQA }> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(
    `/api/admin/chatbot/unanswered/${encodeURIComponent(unansweredId)}/resolve`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ reply, question }),
    }
  );
  return parseJsonResponseSafe<{ item: ChatBotUnansweredItem; qa: ChatBotSavedQA }>(
    res,
    'উত্তর সংরক্ষণ ব্যর্থ'
  );
}

export async function saveChatBotQAPair(payload: {
  id?: string;
  question: string;
  reply: string;
}): Promise<ChatBotSavedQA> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch('/api/admin/chatbot/qa', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponseSafe<{ qa: ChatBotSavedQA }>(res, 'সংরক্ষণ ব্যর্থ');
  return data.qa;
}

export async function deleteChatBotQAPair(id: string): Promise<boolean> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch(`/api/admin/chatbot/qa/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  return res.ok && isJsonContentResponse(res);
}

export async function purgeAllChatBotTestDataApi(): Promise<{
  removedConversations: number;
  removedUnanswered: number;
  removedMemories: number;
  removedOrderIds: string[];
  serverOrdersDeleted: number;
}> {
  const localRemoved = purgeUnifiedBotTestConversations();
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch('/api/admin/chatbot/test-data/purge', {
      method: 'POST',
      headers,
    });
    if (res.ok && isJsonContentResponse(res)) {
      const data = await res.json();
      return {
        ...data,
        removedConversations: Math.max(Number(data.removedConversations || 0), localRemoved),
      };
    }
  } catch {
    // Offline/static hosting fallback handled below
  }
  return {
    removedConversations: localRemoved,
    removedUnanswered: 0,
    removedMemories: 0,
    removedOrderIds: [],
    serverOrdersDeleted: 0,
  };
}

export async function blockVisitorIpViaIpTab(ip: string, reason: string): Promise<boolean> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch('/api/ip-management/block', {
    method: 'POST',
    headers,
    body: JSON.stringify({ ip, reason }),
  });
  return res.ok;
}
