const FORBIDDEN_STAFF_TOKENS = new Set([
  'xadik',
  'xadik ai',
  'xadik bot',
  'xadik_human',
  'xadik_ai',
  'merchant',
  'human',
  'মানুষ',
  'staff',
  'স্টাফ',
  'admin',
  'administrator',
  'bot',
  'ai',
  'test',
  'system',
  'kenax',
  'kenax ai',
  'kenax bot',
  'kenax ai bot',
  'gemini',
  'openai',
  'claude',
  'grok',
  'muse',
  'support',
  'support team',
  'সাপোর্ট টিম',
  'merchant_reply',
  'human_reply',
]);

function stripLegacyPrefix(raw: string): string {
  return raw
    .replace(/^(human|মানুষ|staff|স্টাফ)\s*[·:\-]\s*/i, '')
    .replace(/\s*[·\-]\s*xadik(\s+ai)?$/i, '')
    .trim();
}

function looksLikeUsernameOrEmail(value: string): boolean {
  if (value.includes('@')) return true;
  // Single lowercase token mixing letters and digits (e.g. sadikrtx3060)
  if (!value.includes(' ') && /^[a-z0-9._-]+$/.test(value) && /\d/.test(value) && /[a-z]/.test(value)) {
    return true;
  }
  return false;
}

/**
 * Shared display-name sanitizer for staff/human replies on BOTH surfaces
 * (Admin Inbox and Storefront Widget).
 * Never returns "মানুষ", "Human", "XADIK", "merchant", "test", emails, or login handles.
 */
export function resolveDisplayStaffName(
  rawStaffName?: string | null,
  rawSourceLabel?: string | null
): string {
  const candidates = [rawStaffName, rawSourceLabel];
  for (const cand of candidates) {
    if (!cand) continue;
    const cleaned = stripLegacyPrefix(String(cand));
    if (!cleaned) continue;
    if (FORBIDDEN_STAFF_TOKENS.has(cleaned.toLowerCase())) continue;
    if (looksLikeUsernameOrEmail(cleaned)) continue;
    return cleaned;
  }
  return 'সাপোর্ট টিম';
}

/**
 * Canonical AI engine key + display label for storing on AI messages
 * and rendering in the ADMIN INBOX ONLY (never in the storefront widget).
 */
export function normalizeAiEngineMeta(
  rawEngine?: string | null,
  rawBotName?: string | null,
  rawSourceLabel?: string | null
): { aiEngine: string; aiEngineLabel: string } {
  const combined = `${rawEngine || ''} ${rawSourceLabel || ''} ${rawBotName || ''}`.trim().toLowerCase();
  const key = String(rawEngine || '').trim().toLowerCase();

  if (
    key === 'xadik' ||
    key === 'xadik_ai' ||
    key === 'brain-xadik-ai' ||
    key === 'brain-xadik_ai' ||
    combined.includes('xadik')
  ) {
    return { aiEngine: 'xadik', aiEngineLabel: 'XADIK AI' };
  }

  if (
    key === 'openai' ||
    key === 'brain-openai' ||
    key === 'gpt' ||
    /\bopenai\b|\bgpt-?4|\bchatgpt\b/.test(combined)
  ) {
    return { aiEngine: 'openai', aiEngineLabel: 'OpenAI' };
  }

  if (
    key === 'grok' ||
    key === 'xai_grok' ||
    key === 'xai' ||
    key === 'brain-grok' ||
    /\bgrok\b|\bxai\b/.test(combined)
  ) {
    return { aiEngine: 'grok', aiEngineLabel: 'Grok' };
  }

  if (
    key === 'claude' ||
    key === 'anthropic' ||
    key === 'brain-claude' ||
    /\bclaude\b|\banthropic\b/.test(combined)
  ) {
    return { aiEngine: 'claude', aiEngineLabel: 'Claude' };
  }

  if (
    key === 'muse' ||
    key === 'muse_custom' ||
    key === 'custom' ||
    key === 'brain-custom' ||
    /\bmuse\b/.test(combined)
  ) {
    return { aiEngine: 'muse', aiEngineLabel: 'Muse AI' };
  }

  if (
    key === 'builtin-gemini' ||
    key === 'kenax' ||
    key === 'kenax_default' ||
    key === 'brain-kenax-default' ||
    combined.includes('built-in') ||
    combined.includes('builtin') ||
    combined.includes('kenax built-in')
  ) {
    return { aiEngine: 'builtin-gemini', aiEngineLabel: 'Built-in Gemini' };
  }

  if (key === 'gemini' || key === 'brain-gemini' || /\bgemini\b/.test(combined)) {
    return { aiEngine: 'gemini', aiEngineLabel: 'Google Gemini' };
  }

  return { aiEngine: 'ai', aiEngineLabel: 'AI' };
}

/**
 * Resolves the exact AI engine name for the ADMIN INBOX (thread bubble & list preview).
 * Prefers stored aiEngineLabel on the message, then normalizes legacy engine/source fields.
 */
export function resolveAdminInboxAiLabel(
  msg?: {
    aiEngine?: string | null;
    aiEngineLabel?: string | null;
    sourceBot?: string | null;
    sourceBotLabel?: string | null;
  } | null,
  conv?: {
    sourceBot?: string | null;
    botId?: string | null;
    botName?: string | null;
  } | null
): string {
  const explicitLabel = String(msg?.aiEngineLabel || '').trim();
  if (explicitLabel && explicitLabel.toLowerCase() !== 'bot') {
    if (explicitLabel.toLowerCase() === 'xadik') return 'XADIK AI';
    return explicitLabel;
  }
  const hasMsgSource = Boolean(msg?.aiEngine || msg?.sourceBot || msg?.sourceBotLabel);
  if (hasMsgSource) {
    const meta = normalizeAiEngineMeta(
      msg?.aiEngine || msg?.sourceBot,
      conv?.botName,
      msg?.sourceBotLabel
    );
    return meta.aiEngineLabel;
  }
  if (conv?.sourceBot || conv?.botId || conv?.botName) {
    const meta = normalizeAiEngineMeta(conv?.sourceBot || conv?.botId, conv?.botName, undefined);
    return meta.aiEngineLabel;
  }
  return 'AI';
}

/**
 * Backward-compatible alias used by older call sites.
 */
export function resolveAdminInboxBotLabel(rawBotName?: string | null): string {
  const cleaned = String(rawBotName || '').trim();
  if (!cleaned) return 'AI';
  return normalizeAiEngineMeta(cleaned, cleaned, cleaned).aiEngineLabel;
}

const STAFF_AUTHOR_CACHE_KEY = 'kenax_staff_msg_authors_v1';

interface StaffAuthorCacheShape {
  byMsgId: Record<string, string>;
  byConvText: Record<string, string>;
  byConvId: Record<string, string>;
  byStaffRef: Record<string, string>;
}

export interface StaffDirectoryEntryLike {
  id?: string | null;
  email?: string | null;
  name?: string | null;
  role?: string | null;
  isRemoved?: boolean;
  isActive?: boolean;
}

function readStaffAuthorCache(): StaffAuthorCacheShape {
  const empty: StaffAuthorCacheShape = {
    byMsgId: {},
    byConvText: {},
    byConvId: {},
    byStaffRef: {},
  };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(STAFF_AUTHOR_CACHE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<StaffAuthorCacheShape> | null;
    if (!parsed || typeof parsed !== 'object') return empty;
    return {
      byMsgId: parsed.byMsgId && typeof parsed.byMsgId === 'object' ? { ...parsed.byMsgId } : {},
      byConvText: parsed.byConvText && typeof parsed.byConvText === 'object' ? { ...parsed.byConvText } : {},
      byConvId: parsed.byConvId && typeof parsed.byConvId === 'object' ? { ...parsed.byConvId } : {},
      byStaffRef: parsed.byStaffRef && typeof parsed.byStaffRef === 'object' ? { ...parsed.byStaffRef } : {},
    };
  } catch {
    return empty;
  }
}

function trimMapToLimit(record: Record<string, string>, limit = 250): Record<string, string> {
  const keys = Object.keys(record);
  if (keys.length <= limit) return record;
  const trimmed: Record<string, string> = {};
  for (const k of keys.slice(-limit)) {
    trimmed[k] = record[k];
  }
  return trimmed;
}

function writeStaffAuthorCache(cache: StaffAuthorCacheShape): void {
  if (typeof window === 'undefined') return;
  try {
    const compacted: StaffAuthorCacheShape = {
      byMsgId: trimMapToLimit(cache.byMsgId, 300),
      byConvText: trimMapToLimit(cache.byConvText, 300),
      byConvId: trimMapToLimit(cache.byConvId, 200),
      byStaffRef: trimMapToLimit(cache.byStaffRef, 120),
    };
    window.localStorage.setItem(STAFF_AUTHOR_CACHE_KEY, JSON.stringify(compacted));
  } catch {
    // Ignore storage quota errors
  }
}

function sanitizeRealStaffName(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = stripLegacyPrefix(String(raw));
  if (!cleaned) return null;
  if (FORBIDDEN_STAFF_TOKENS.has(cleaned.toLowerCase())) return null;
  if (cleaned === 'অ্যাডমিন স্টাফ') return null;
  if (looksLikeUsernameOrEmail(cleaned)) return null;
  return cleaned;
}

function normalizeCacheTextKey(convId?: string | null, text?: string | null): string {
  const c = String(convId || '').trim();
  const t = String(text || '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
  return c && t ? `${c}::${t}` : '';
}

function extractEmailHandle(email?: string | null): string {
  const s = String(email || '').trim().toLowerCase();
  const atIdx = s.indexOf('@');
  return atIdx > 0 ? s.slice(0, atIdx) : '';
}

export function registerStaffDirectoryEntries(entries: StaffDirectoryEntryLike[] = []): void {
  if (!Array.isArray(entries) || entries.length === 0) return;
  const cache = readStaffAuthorCache();
  let changed = false;
  for (const entry of entries) {
    if (!entry) continue;
    const realName = sanitizeRealStaffName(entry.name);
    if (!realName) continue;
    const refs = [
      String(entry.id || '').trim(),
      String(entry.email || '').trim().toLowerCase(),
      extractEmailHandle(entry.email),
    ].filter(Boolean);
    for (const ref of refs) {
      if (cache.byStaffRef[ref] !== realName) {
        cache.byStaffRef[ref] = realName;
        changed = true;
      }
    }
  }
  if (changed) writeStaffAuthorCache(cache);
}

export function rememberStaffMessageAuthor(params: {
  messageId?: string | null;
  externalMessageId?: string | null;
  conversationId?: string | null;
  text?: string | null;
  staffId?: string | null;
  staffEmail?: string | null;
  staffName?: string | null;
}): void {
  const realName = sanitizeRealStaffName(params.staffName);
  if (!realName) return;
  const cache = readStaffAuthorCache();
  let changed = false;

  for (const mid of [params.messageId, params.externalMessageId]) {
    const cleanId = String(mid || '').trim();
    if (cleanId && cache.byMsgId[cleanId] !== realName) {
      cache.byMsgId[cleanId] = realName;
      changed = true;
    }
  }
  const convTxtKey = normalizeCacheTextKey(params.conversationId, params.text);
  if (convTxtKey && cache.byConvText[convTxtKey] !== realName) {
    cache.byConvText[convTxtKey] = realName;
    changed = true;
  }
  const cleanConvId = String(params.conversationId || '').trim();
  if (cleanConvId && cache.byConvId[cleanConvId] !== realName) {
    cache.byConvId[cleanConvId] = realName;
    changed = true;
  }
  for (const ref of [
    String(params.staffId || '').trim(),
    String(params.staffEmail || '').trim().toLowerCase(),
    extractEmailHandle(params.staffEmail),
  ]) {
    if (ref && cache.byStaffRef[ref] !== realName) {
      cache.byStaffRef[ref] = realName;
      changed = true;
    }
  }

  if (changed) writeStaffAuthorCache(cache);
}

export function getCachedStaffMessageAuthor(params: {
  messageId?: string | null;
  externalMessageId?: string | null;
  conversationId?: string | null;
  text?: string | null;
  staffId?: string | null;
  staffName?: string | null;
}): string | null {
  const cache = readStaffAuthorCache();
  for (const mid of [params.externalMessageId, params.messageId]) {
    const cleanId = String(mid || '').trim();
    if (cleanId && cache.byMsgId[cleanId]) {
      const hit = sanitizeRealStaffName(cache.byMsgId[cleanId]);
      if (hit) return hit;
    }
  }
  const convTxtKey = normalizeCacheTextKey(params.conversationId, params.text);
  if (convTxtKey && cache.byConvText[convTxtKey]) {
    const hit = sanitizeRealStaffName(cache.byConvText[convTxtKey]);
    if (hit) return hit;
  }
  for (const ref of [
    String(params.staffId || '').trim(),
    String(params.staffName || '').trim().toLowerCase(),
    extractEmailHandle(params.staffName),
  ]) {
    if (ref && cache.byStaffRef[ref]) {
      const hit = sanitizeRealStaffName(cache.byStaffRef[ref]);
      if (hit) return hit;
    }
  }
  return null;
}

function lookupStaffInDirectory(
  refValue: string | null | undefined,
  directory: StaffDirectoryEntryLike[]
): string | null {
  const ref = String(refValue || '').trim();
  if (!ref) return null;
  const low = ref.toLowerCase();
  const handle = extractEmailHandle(low);
  for (const st of directory) {
    if (!st) continue;
    const real = sanitizeRealStaffName(st.name);
    if (!real) continue;
    const stId = String(st.id || '').trim();
    const stEmail = String(st.email || '').trim().toLowerCase();
    const stHandle = extractEmailHandle(stEmail);
    if ((stId && stId === ref) || (stEmail && (stEmail === low || stEmail === handle)) || (stHandle && (stHandle === low || stHandle === handle))) {
      return real;
    }
  }
  return null;
}

/**
 * ADMIN INBOX ONLY resolver for human/staff display names (thread bubbles,
 * conversation preview, and human support banner).
 *
 * Rules:
 * - Always resolves to the staff member's real name (e.g. `MD SADIKUL ISLAM`).
 * - Resolves staffId, email, username/handle, cached message author, or `takenOverBy` when Worker omits `staffName`.
 * - NEVER returns "সাপোর্ট টিম", emails, or login usernames inside Admin Inbox.
 */
export function resolveAdminInboxStaffName(
  msg?: {
    id?: string | null;
    externalMessageId?: string | null;
    text?: string | null;
    staffId?: string | null;
    staffName?: string | null;
    sourceBotLabel?: string | null;
  } | null,
  conv?: {
    id?: string | null;
    mergedIds?: string[] | null;
    takenOverBy?: string | null;
    messages?: Array<{
      id?: string | null;
      externalMessageId?: string | null;
      text?: string | null;
      sender?: string | null;
      senderType?: string | null;
      staffId?: string | null;
      staffName?: string | null;
      sourceBotLabel?: string | null;
    }>;
  } | null,
  staffDirectory: StaffDirectoryEntryLike[] = [],
  currentStaff?: StaffDirectoryEntryLike | null
): string {
  const combinedDirectory: StaffDirectoryEntryLike[] = currentStaff
    ? [currentStaff, ...staffDirectory]
    : staffDirectory;

  // 1. Direct real name on message
  for (const cand of [msg?.staffName, msg?.sourceBotLabel]) {
    const clean = sanitizeRealStaffName(cand);
    if (clean) return clean;
    const fromDir = lookupStaffInDirectory(cand, combinedDirectory);
    if (fromDir) return fromDir;
  }

  // 2. Match message staffId against staff directory / currentStaff
  const byIdFromDir = lookupStaffInDirectory(msg?.staffId, combinedDirectory);
  if (byIdFromDir) return byIdFromDir;

  // 3. Cached staff author by messageId / externalMessageId / conv+text / staffId
  const convCandidates = Array.from(
    new Set([conv?.id, ...(Array.isArray(conv?.mergedIds) ? conv.mergedIds : [])].filter(Boolean))
  );
  for (const cid of convCandidates.length > 0 ? convCandidates : [undefined]) {
    const cached = getCachedStaffMessageAuthor({
      messageId: msg?.id,
      externalMessageId: msg?.externalMessageId,
      conversationId: cid,
      text: msg?.text,
      staffId: msg?.staffId,
      staffName: msg?.staffName,
    });
    if (cached) return cached;
  }

  // 4. Conversation takenOverBy (direct or resolved via directory / cache)
  if (conv?.takenOverBy) {
    const cleanTaken = sanitizeRealStaffName(conv.takenOverBy);
    if (cleanTaken) return cleanTaken;
    const dirTaken = lookupStaffInDirectory(conv.takenOverBy, combinedDirectory);
    if (dirTaken) return dirTaken;
  }
  const cache = readStaffAuthorCache();
  for (const cid of convCandidates) {
    if (cid && cache.byConvId[cid]) {
      const hit = sanitizeRealStaffName(cache.byConvId[cid]);
      if (hit) return hit;
    }
  }

  // 5. Sibling staff messages in the same thread carrying a real name
  const threadMsgs = Array.isArray(conv?.messages) ? conv.messages : [];
  for (let i = threadMsgs.length - 1; i >= 0; i--) {
    const m = threadMsgs[i];
    if (!m || (m.sender !== 'staff' && m.senderType !== 'staff')) continue;
    const siblingReal =
      sanitizeRealStaffName(m.staffName) ||
      lookupStaffInDirectory(m.staffId || m.staffName, combinedDirectory);
    if (siblingReal) return siblingReal;
  }

  // 6. Legacy fallback: if directory has a single active owner/super-admin (or single active staff)
  const activeRealStaff = combinedDirectory
    .filter((s) => !s?.isRemoved && s?.isActive !== false && sanitizeRealStaffName(s?.name))
    .map((s) => sanitizeRealStaffName(s?.name) as string);
  const uniqueNames = Array.from(new Set(activeRealStaff));
  if (uniqueNames.length === 1) return uniqueNames[0];

  const currentReal = sanitizeRealStaffName(currentStaff?.name);
  if (currentReal) return currentReal;

  return 'অ্যাডমিন স্টাফ';
}

export function isSameStaffName(a?: string | null, b?: string | null): boolean {
  const ca = stripLegacyPrefix(String(a || '')).toLowerCase();
  const cb = stripLegacyPrefix(String(b || '')).toLowerCase();
  return Boolean(ca && cb && ca === cb);
}


