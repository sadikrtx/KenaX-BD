import type { IpBlockingRule } from '../types/index.ts';

/**
 * Polite Bangla checkout block message (Part B3) — never accuses or reveals internal rules.
 */
export const CHECKOUT_IP_BLOCKED_MESSAGE_BN =
  'দুঃখিত, এই মুহূর্তে আপনার অর্ডারটি নেওয়া যাচ্ছে না। প্রয়োজনে আমাদের সাথে যোগাযোগ করুন।';

/**
 * Default Firestore-seeded Bangla IP blocking rules (Part B2 — Area 3).
 */
export const DEFAULT_IP_BLOCKING_RULES: Array<Pick<IpBlockingRule, 'id' | 'title' | 'description' | 'sortOrder'>> = [
  {
    id: 'rule_block_no_orders',
    title: 'ব্লক করা IP থেকে কোনো অর্ডার নেওয়া হবে না',
    description:
      'সক্রিয় ব্লক তালিকায় থাকা যেকোনো IP অ্যাড্রেস থেকে স্টোরফ্রন্ট চেকআউটে অর্ডার করার চেষ্টা করলে তা স্বয়ংক্রিয়ভাবে বন্ধ করা হবে।',
    sortOrder: 1,
  },
  {
    id: 'rule_super_admin_only',
    title: 'ব্লক শুধু Super Admin করতে ও তুলতে পারবেন',
    description:
      'নিরাপত্তার স্বার্থে কোনো IP ব্লক করা, আনব্লক করা, তালিকা থেকে মুছে ফেলা বা নিয়ম পরিবর্তন করার ক্ষমতা কেবল সুপার অ্যাডমিনের হাতে থাকবে।',
    sortOrder: 2,
  },
];

/**
 * Validates IPv4 and IPv6 addresses (including compressed IPv6 and IPv4-mapped IPv6).
 */
export function isValidIpAddress(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const clean = raw.trim();
  if (!clean || clean.length > 64) return false;

  // Strict IPv4 (0-255 per octet, no leading zeros abuse except "0")
  const ipv4Regex =
    /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
  if (ipv4Regex.test(clean)) return true;

  // IPv4-mapped IPv6 (e.g. ::ffff:103.145.118.24)
  if (clean.toLowerCase().startsWith('::ffff:')) {
    return ipv4Regex.test(clean.slice(7));
  }

  // Standard & compressed IPv6
  if (!clean.includes(':')) return false;
  if (/[^0-9a-fA-F:]/.test(clean)) return false;
  const doubleColonParts = clean.split('::');
  if (doubleColonParts.length > 2) return false;

  const leftGroups = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
  const rightGroups =
    doubleColonParts.length === 2 && doubleColonParts[1] ? doubleColonParts[1].split(':') : [];

  const allGroups = [...leftGroups, ...rightGroups];
  if (doubleColonParts.length === 1 && allGroups.length !== 8) return false;
  if (doubleColonParts.length === 2 && allGroups.length >= 8) return false;

  return allGroups.every((g) => /^[0-9a-fA-F]{1,4}$/.test(g));
}

/**
 * Normalizes a valid IP string (strips brackets/port, strips ::ffff:, lowercases IPv6).
 * Returns empty string if input is blank or invalid.
 */
export function normalizeClientIp(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  let clean = raw.trim();
  if (!clean) return '';

  // Strip [ipv6]:port
  if (clean.startsWith('[') && clean.includes(']')) {
    clean = clean.slice(1, clean.indexOf(']'));
  } else if (clean.includes('.') && clean.split(':').length === 2) {
    clean = clean.split(':')[0];
  }

  if (clean.toLowerCase().startsWith('::ffff:')) {
    clean = clean.slice(7);
  }

  if (clean.toLowerCase() === 'localhost' || clean === '::1') {
    return '127.0.0.1';
  }

  const normalized = clean.toLowerCase();
  return isValidIpAddress(normalized) ? normalized : '';
}

/**
 * Converts a normalized IP address into a Firestore-safe document ID (letters, digits, underscore, hyphen).
 */
export function ipToSafeDocKey(rawIp: string): string {
  const norm = normalizeClientIp(rawIp);
  if (!norm) return '';
  return `ip_${norm.replace(/\./g, '_').replace(/:/g, '__')}`;
}

export function isLoopbackOrLocalIp(ip: string): boolean {
  const norm = normalizeClientIp(ip);
  if (!norm) return true;
  if (norm === '127.0.0.1' || norm === '0.0.0.0') return true;
  if (norm.startsWith('10.') || norm.startsWith('192.168.')) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(norm)) return true;
  return false;
}

// Lightweight session cache so multiple clicks don't spam external lookup
let cachedPublicIp: { value: string; fetchedAt: number } | null = null;
const IP_CACHE_TTL_MS = 5 * 60 * 1000;

export function getCachedCustomerPublicIp(): string {
  if (cachedPublicIp && Date.now() - cachedPublicIp.fetchedAt < IP_CACHE_TTL_MS) {
    return cachedPublicIp.value;
  }
  return '';
}

/**
 * Lightweight public IP detection (Part B1 & B4).
 * 1. Tries Express `/api/ip-management/client-ip` first (fast local/proxy headers, 900ms cap).
 * 2. If server returns a private/loopback IP (common in dev/proxied previews) or fails,
 *    attempts a fast public lookup via api64.ipify.org (1000ms cap).
 * 3. NEVER throws — returns '' on any error so storefront checkout always completes smoothly.
 */
export async function detectCustomerPublicIp(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedPublicIp && Date.now() - cachedPublicIp.fetchedAt < IP_CACHE_TTL_MS) {
    return cachedPublicIp.value;
  }

  let serverDetectedIp = '';

  // Step 1: Try our own server header detection first
  {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 900);
    try {
      const res = await fetch('/api/ip-management/client-ip', {
        method: 'GET',
        signal: controller.signal,
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const norm = normalizeClientIp(data?.clientIp);
        if (norm) {
          serverDetectedIp = norm;
          if (!isLoopbackOrLocalIp(norm)) {
            cachedPublicIp = { value: norm, fetchedAt: Date.now() };
            return norm;
          }
        }
      }
    } catch {
      // Silent fallback
    } finally {
      clearTimeout(timer);
    }
  }

  // Step 2: Lightweight public IP lookup (e.g., if running behind local proxy / localhost)
  {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1000);
    try {
      const res = await fetch('https://api64.ipify.org?format=json', {
        method: 'GET',
        signal: controller.signal,
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const norm = normalizeClientIp(data?.ip);
        if (norm) {
          cachedPublicIp = { value: norm, fetchedAt: Date.now() };
          return norm;
        }
      }
    } catch {
      // Silent fallback — never break checkout
    } finally {
      clearTimeout(timer);
    }
  }

  // Fallback to server-detected IP if it was valid (even private in local dev), else empty string
  const finalIp = serverDetectedIp && !isLoopbackOrLocalIp(serverDetectedIp) ? serverDetectedIp : serverDetectedIp;
  if (finalIp) {
    cachedPublicIp = { value: finalIp, fetchedAt: Date.now() };
  }
  return finalIp;
}
