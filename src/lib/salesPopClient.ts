import { buildStaffAuthHeaders } from './firebase';
import { getEnvApiHeaders } from '../utils/envHelper';
import type {
  SalesPopConfig,
  SalesPopPublicConfig,
  SalesPopPublicItem,
} from '../utils/salesPopEngine';

export const SALES_POP_UPDATED_EVENT = 'kenax:sales-pop-updated';

export interface PublicSalesPopFeedResponse {
  config: SalesPopPublicConfig;
  items: SalesPopPublicItem[];
}

export interface AdminSalesPopResponse {
  config: SalesPopConfig;
  eligibleRealOrdersCount: number;
}

export async function fetchPublicSalesPopFeed(): Promise<PublicSalesPopFeedResponse | null> {
  try {
    const res = await fetch('/api/sales-pop/public', {
      method: 'GET',
      headers: getEnvApiHeaders(),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.success && data?.config) {
      return {
        config: data.config as SalesPopPublicConfig,
        items: Array.isArray(data.items) ? (data.items as SalesPopPublicItem[]) : [],
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchAdminSalesPopConfig(): Promise<AdminSalesPopResponse> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch('/api/sales-pop/admin', {
    method: 'GET',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success === false) {
    throw new Error(data?.error || `তথ্য লোড করা যায়নি (${res.status})`);
  }
  return {
    config: data.config as SalesPopConfig,
    eligibleRealOrdersCount: Number(data.eligibleRealOrdersCount || 0),
  };
}

export async function saveAdminSalesPopConfig(
  config: Partial<SalesPopConfig>
): Promise<AdminSalesPopResponse> {
  const headers = await buildStaffAuthHeaders();
  const res = await fetch('/api/sales-pop/admin', {
    method: 'PUT',
    headers,
    body: JSON.stringify(config),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success === false) {
    throw new Error(data?.error || `সংরক্ষণ ব্যর্থ হয়েছে (${res.status})`);
  }
  try {
    window.dispatchEvent(new CustomEvent(SALES_POP_UPDATED_EVENT));
  } catch {}
  return {
    config: data.config as SalesPopConfig,
    eligibleRealOrdersCount: Number(data.eligibleRealOrdersCount || 0),
  };
}
