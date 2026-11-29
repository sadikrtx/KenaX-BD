/**
 * Single source of truth for no-email placeholder detection and display
 * across Orders, Customers, Checkout, and Admin UI.
 *
 * Ensures we NEVER display real-looking fake addresses like
 * `customer@kenaxbd.com` or `customer@kenax.com.bd` that could be
 * mistaken for a real customer email.
 */

export const NO_EMAIL_DISPLAY_BN = 'ইমেইল দেওয়া হয়নি';
export const NO_EMAIL_DISPLAY_EN = 'No email provided';

const LEGACY_PLACEHOLDER_EMAILS = new Set<string>([
  'customer@kenaxbd.com',
  'customer@kenax.com.bd',
  'guest@kenaxbd.com',
  'guest@kenax.com.bd',
  'support@kenax.com.bd',
  'support@kenaxbd.com',
  'no-email@kenaxbd.com',
  'no-email@kenax.com.bd',
  'noemail@kenaxbd.com',
  'noemail@kenax.com.bd',
  'none@kenaxbd.com',
  'none@kenax.com.bd',
]);

const SYNTHETIC_PHONE_EMAIL_RE = /^\+?\d{7,15}@kenax\.(com\.bd|bd|com)$/i;
const SYNTHETIC_VISITOR_EMAIL_RE = /^visitor-[a-z0-9_-]+@guest\.bd$/i;

/**
 * Returns true if the given email value is empty or a known system/legacy placeholder
 * rather than a real customer email address.
 */
export function isPlaceholderCustomerEmail(raw?: string | null): boolean {
  const cleaned = String(raw || '').trim().toLowerCase();
  if (!cleaned) return true;
  if (LEGACY_PLACEHOLDER_EMAILS.has(cleaned)) return true;
  if (cleaned.startsWith('guest@') || cleaned.startsWith('no-email@') || cleaned.startsWith('noemail@')) {
    return true;
  }
  if (cleaned.endsWith('@guest.bd')) return true;
  if (SYNTHETIC_PHONE_EMAIL_RE.test(cleaned)) return true;
  if (SYNTHETIC_VISITOR_EMAIL_RE.test(cleaned)) return true;
  return false;
}

/**
 * Extracts a genuine customer email or returns '' when absent/placeholder.
 */
export function getRealCustomerEmail(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || isPlaceholderCustomerEmail(trimmed)) return '';
  if (!trimmed.includes('@')) return '';
  return trimmed;
}

/**
 * Normalizes email for storage: preserves real emails, stores '' for placeholders.
 */
export function sanitizeCustomerEmailForStorage(raw?: string | null): string {
  return getRealCustomerEmail(raw).toLowerCase();
}

/**
 * Unified UI display helper: returns either the real customer email or the
 * single unmistakable placeholder label (never a fake email address).
 */
export function formatCustomerEmailDisplay(
  raw?: string | null,
  isBn = true
): { text: string; isPlaceholder: boolean } {
  const real = getRealCustomerEmail(raw);
  if (real) {
    return { text: real, isPlaceholder: false };
  }
  return {
    text: isBn ? NO_EMAIL_DISPLAY_BN : NO_EMAIL_DISPLAY_EN,
    isPlaceholder: true,
  };
}
