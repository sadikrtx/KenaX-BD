import type { BlockedIpEntry, Order } from '../types/index.ts';
import { normalizeClientIp } from './ipBlockSystem.ts';

export interface IpBlockStats {
  activeBlockedCount: number;
  totalBlockCount: number;
}

export interface CustomerIpSuggestion {
  key: string;
  name: string;
  phone: string;
  ip: string;
  sourceOrderId?: string;
  displayLabel: string;
}

export interface PaginatedIpListResult {
  pageItems: BlockedIpEntry[];
  totalFiltered: number;
  totalPages: number;
  currentPage: number;
  startIndex: number;
  endIndex: number;
}

/**
 * Computes real stat numbers directly from stored blockedIps entries.
 * - activeBlockedCount ("ব্লক করা আইপি"): currently active blocked IPs
 * - totalBlockCount ("সর্বমোট ব্লক"): total recorded block entries
 */
export function computeIpBlockStats(blockedIps: BlockedIpEntry[]): IpBlockStats {
  const activeBlockedCount = blockedIps.filter((e) => e.status === 'blocked').length;
  return {
    activeBlockedCount,
    totalBlockCount: blockedIps.length,
  };
}

/**
 * Formats a customer display label cleanly as "নাম (ফোন)" or "নাম" or "ফোন".
 */
export function formatCustomerDisplay(name?: string, phone?: string): string {
  const cleanName = String(name || '').trim();
  const cleanPhone = String(phone || '').trim();
  if (cleanName && cleanPhone) {
    if (cleanName.includes(cleanPhone)) return cleanName;
    return `${cleanName} (${cleanPhone})`;
  }
  return cleanName || cleanPhone || '';
}

/**
 * Builds real customer auto-suggest entries from existing Orders + BlockedIpEntries
 * so typing a customer name or phone suggests matching customers and auto-fills their IP.
 */
export function buildCustomerIpSuggestions(
  orders: Order[],
  blockedIps: BlockedIpEntry[],
  query: string,
  limit = 6
): CustomerIpSuggestion[] {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];
  const qLower = trimmed.toLowerCase();
  const qDigits = trimmed.replace(/\D/g, '');

  const seen = new Map<string, CustomerIpSuggestion>();

  // 1. Real customers from orders (most recent first)
  for (const order of orders) {
    const rawIp = order.customerIp || (order as unknown as { ipAddress?: string }).ipAddress;
    const ip = normalizeClientIp(rawIp);
    if (!ip) continue;

    const name = String(order.customerName || '').trim();
    const phone = String(order.customerMobile || order.customerPhone || '').trim();
    if (!name && !phone) continue;

    const key = `${ip}__${phone || name.toLowerCase()}`;
    if (seen.has(key)) continue;

    const displayLabel = formatCustomerDisplay(name, phone);
    seen.set(key, {
      key,
      name,
      phone,
      ip,
      sourceOrderId: order.id,
      displayLabel,
    });
  }

  // 2. Existing entries from blockedIps that carry a customerName
  for (const entry of blockedIps) {
    const ip = normalizeClientIp(entry.ip);
    const name = String(entry.customerName || '').trim();
    if (!ip || !name) continue;

    const alreadyForIp = Array.from(seen.values()).some(
      (item) => item.ip === ip && item.name.toLowerCase() === name.toLowerCase()
    );
    if (alreadyForIp) continue;

    const key = `${ip}__entry_${name.toLowerCase()}`;
    seen.set(key, {
      key,
      name,
      phone: '',
      ip,
      sourceOrderId: entry.sourceOrderId,
      displayLabel: name,
    });
  }

  const matched: CustomerIpSuggestion[] = [];
  for (const item of seen.values()) {
    const nameHit = item.name.toLowerCase().includes(qLower);
    const phoneHit =
      item.phone.toLowerCase().includes(qLower) ||
      (qDigits.length >= 2 && item.phone.replace(/\D/g, '').includes(qDigits));
    const ipHit = item.ip.toLowerCase().includes(qLower);

    if (nameHit || phoneHit || ipHit) {
      matched.push(item);
      if (matched.length >= limit) break;
    }
  }

  return matched;
}

/**
 * Resolves the small "User: নাম (ফোন)" sub-line under an IP's reason column.
 * Uses entry.customerName first and enriches with phone from matching orders when available.
 */
export function resolveEntryUserDisplay(
  entry: BlockedIpEntry,
  orders: Order[] = []
): string {
  const entryName = String(entry.customerName || '').trim();
  const entryIp = normalizeClientIp(entry.ip);

  const matchingOrder = orders.find((o) => {
    if (entry.sourceOrderId && o.id === entry.sourceOrderId) return true;
    const oIp = normalizeClientIp(o.customerIp || (o as unknown as { ipAddress?: string }).ipAddress);
    return Boolean(entryIp && oIp && oIp === entryIp);
  });

  const orderPhone = String(
    matchingOrder?.customerMobile || matchingOrder?.customerPhone || ''
  ).trim();
  const orderName = String(matchingOrder?.customerName || '').trim();

  if (entryName) {
    // If entryName already includes parentheses/phone digits, return as-is
    if (/\d{6,}/.test(entryName)) return entryName;
    if (orderPhone) return formatCustomerDisplay(entryName, orderPhone);
    return entryName;
  }

  if (orderName || orderPhone) {
    return formatCustomerDisplay(orderName, orderPhone);
  }

  return '';
}

/**
 * Filters entries by IP, reason, customerName, or matched user display and slices by page/perPage.
 */
export function filterAndPaginateBlockedIps(
  entries: BlockedIpEntry[],
  options: {
    query: string;
    page: number;
    perPage: number;
    orders?: Order[];
  }
): PaginatedIpListResult {
  const q = String(options.query || '').trim().toLowerCase();
  const orders = options.orders || [];

  const filtered = q
    ? entries.filter((entry) => {
        const ipMatch = (entry.ip || '').toLowerCase().includes(q);
        const reasonMatch = (entry.reason || '').toLowerCase().includes(q);
        const nameMatch = (entry.customerName || '').toLowerCase().includes(q);
        const userDisplay = resolveEntryUserDisplay(entry, orders).toLowerCase();
        return ipMatch || reasonMatch || nameMatch || userDisplay.includes(q);
      })
    : entries;

  const safePerPage = Math.max(1, options.perPage || 25);
  const totalFiltered = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / safePerPage));
  const currentPage = Math.min(Math.max(1, options.page || 1), totalPages);
  const startIndex = (currentPage - 1) * safePerPage;
  const endIndex = Math.min(startIndex + safePerPage, totalFiltered);
  const pageItems = filtered.slice(startIndex, endIndex);

  return {
    pageItems,
    totalFiltered,
    totalPages,
    currentPage,
    startIndex,
    endIndex,
  };
}
