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
 * Small subtle AI/bot label for the ADMIN INBOX ONLY.
 * Never returns "XADIK", "merchant", or "test".
 */
export function resolveAdminInboxBotLabel(rawBotName?: string | null): string {
  const cleaned = String(rawBotName || '').trim();
  if (!cleaned) return 'AI';
  const low = cleaned.toLowerCase();
  if (
    low.includes('xadik') ||
    low.includes('merchant') ||
    low.includes('test') ||
    low === 'bot' ||
    low === 'ai'
  ) {
    return 'AI';
  }
  return cleaned;
}

export function isSameStaffName(a?: string | null, b?: string | null): boolean {
  const ca = stripLegacyPrefix(String(a || '')).toLowerCase();
  const cb = stripLegacyPrefix(String(b || '')).toLowerCase();
  return Boolean(ca && cb && ca === cb);
}
