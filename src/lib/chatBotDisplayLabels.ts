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

export function isSameStaffName(a?: string | null, b?: string | null): boolean {
  const ca = stripLegacyPrefix(String(a || '')).toLowerCase();
  const cb = stripLegacyPrefix(String(b || '')).toLowerCase();
  return Boolean(ca && cb && ca === cb);
}

