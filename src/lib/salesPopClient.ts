import { doc, getDoc, setDoc } from 'firebase/firestore';
import { buildStaffAuthHeaders, db } from './firebase';
import { getEnvApiHeaders } from '../utils/envHelper';
import {
  DEFAULT_SALES_POP_CONFIG,
  sanitizeSalesPopConfig,
  type SalesPopConfig,
  type SalesPopPublicConfig,
  type SalesPopPublicItem,
} from '../utils/salesPopEngine';

export const SALES_POP_UPDATED_EVENT = 'kenax:sales-pop-updated';
const SALES_POP_FIRESTORE_COLLECTION = 'settings';
const SALES_POP_FIRESTORE_DOC = 'salesPopConfig';

export interface PublicSalesPopFeedResponse {
  config: SalesPopPublicConfig;
  items: SalesPopPublicItem[];
}

export interface AdminSalesPopResponse {
  config: SalesPopConfig;
  eligibleRealOrdersCount: number;
  source?: 'api' | 'firestore' | 'default';
}

function isJsonResponse(res: Response): boolean {
  const ct = String(res.headers.get('content-type') || '').toLowerCase();
  return ct.includes('application/json');
}

async function readSalesPopConfigFromFirestore(): Promise<SalesPopConfig | null> {
  try {
    const snap = await getDoc(doc(db, SALES_POP_FIRESTORE_COLLECTION, SALES_POP_FIRESTORE_DOC));
    if (snap.exists()) {
      return sanitizeSalesPopConfig(snap.data() as Partial<SalesPopConfig>);
    }
    return null;
  } catch {
    return null;
  }
}

async function writeSalesPopConfigToFirestore(config: SalesPopConfig): Promise<SalesPopConfig> {
  const sanitized = sanitizeSalesPopConfig({
    ...config,
    updatedAt: new Date().toISOString(),
  });
  await setDoc(
    doc(db, SALES_POP_FIRESTORE_COLLECTION, SALES_POP_FIRESTORE_DOC),
    sanitized,
    { merge: true }
  );
  return sanitized;
}

export async function fetchPublicSalesPopFeed(preview = false): Promise<PublicSalesPopFeedResponse | null> {
  try {
    const res = await fetch(`/api/sales-pop/public${preview ? '?preview=1' : ''}`, {
      method: 'GET',
      headers: getEnvApiHeaders(),
    });
    if (res.ok && isJsonResponse(res)) {
      const data = await res.json().catch(() => null);
      if (data?.success && data?.config && typeof data.config === 'object') {
        return {
          config: data.config as SalesPopPublicConfig,
          items: Array.isArray(data.items) ? (data.items as SalesPopPublicItem[]) : [],
        };
      }
    }
  } catch {
    // Fall through to safe Firestore read
  }

  const fsConfig = await readSalesPopConfigFromFirestore();
  if (!fsConfig) return null;
  return {
    config: {
      enabled: preview ? true : fsConfig.enabled,
      sourceMode: fsConfig.sourceMode,
      position: fsConfig.position,
      initialDelaySeconds: preview ? 0 : fsConfig.initialDelaySeconds,
      displayDurationSeconds: fsConfig.displayDurationSeconds,
      gapBetweenSeconds:
        fsConfig.gapBetweenUnit === 'minutes'
          ? fsConfig.gapBetweenValue * 60
          : fsConfig.gapBetweenValue,
      snoozeAfterCloseSeconds:
        fsConfig.snoozeAfterCloseUnit === 'minutes'
          ? fsConfig.snoozeAfterCloseValue * 60
          : fsConfig.snoozeAfterCloseValue,
      updatedAt: fsConfig.updatedAt,
    },
    items: [],
  };
}

export async function fetchAdminSalesPopConfig(): Promise<AdminSalesPopResponse> {
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch('/api/sales-pop/admin', {
      method: 'GET',
      headers,
    });
    if (res.ok && isJsonResponse(res)) {
      const data = await res.json().catch(() => null);
      if (data?.success === true && data?.config && typeof data.config === 'object') {
        return {
          config: sanitizeSalesPopConfig(data.config),
          eligibleRealOrdersCount: Math.max(0, Number(data.eligibleRealOrdersCount || 0) || 0),
          source: 'api',
        };
      }
      if (data?.success === false) {
        throw new Error(data?.error || `তথ্য লোড করা যায়নি (${res.status})`);
      }
    }
  } catch (apiErr) {
    // Only rethrow explicit authorization/server rejection errors; otherwise fall back to Firestore/default
    if (apiErr instanceof Error && apiErr.message && apiErr.message.includes('অনুমতি')) {
      throw apiErr;
    }
  }

  const fsConfig = await readSalesPopConfigFromFirestore();
  if (fsConfig) {
    return {
      config: fsConfig,
      eligibleRealOrdersCount: 0,
      source: 'firestore',
    };
  }

  return {
    config: sanitizeSalesPopConfig(DEFAULT_SALES_POP_CONFIG),
    eligibleRealOrdersCount: 0,
    source: 'default',
  };
}

export async function saveAdminSalesPopConfig(
  config: Partial<SalesPopConfig>
): Promise<AdminSalesPopResponse> {
  const sanitizedPayload = sanitizeSalesPopConfig(config);

  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch('/api/sales-pop/admin', {
      method: 'PUT',
      headers,
      body: JSON.stringify(sanitizedPayload),
    });
    if (res.ok && isJsonResponse(res)) {
      const data = await res.json().catch(() => null);
      if (data?.success === true && data?.config && typeof data.config === 'object') {
        // Mirror to Firestore so both API & Hosting read the same state
        writeSalesPopConfigToFirestore(sanitizeSalesPopConfig(data.config)).catch(() => {});
        try {
          window.dispatchEvent(new CustomEvent(SALES_POP_UPDATED_EVENT));
        } catch {}
        return {
          config: sanitizeSalesPopConfig(data.config),
          eligibleRealOrdersCount: Math.max(0, Number(data.eligibleRealOrdersCount || 0) || 0),
          source: 'api',
        };
      }
      if (data?.success === false) {
        throw new Error(data?.error || `সংরক্ষণ ব্যর্থ হয়েছে (${res.status})`);
      }
    }
  } catch (apiErr) {
    if (apiErr instanceof Error && apiErr.message && apiErr.message.includes('সংরক্ষণ ব্যর্থ')) {
      throw apiErr;
    }
  }

  const savedFs = await writeSalesPopConfigToFirestore(sanitizedPayload);
  try {
    window.dispatchEvent(new CustomEvent(SALES_POP_UPDATED_EVENT));
  } catch {}
  return {
    config: savedFs,
    eligibleRealOrdersCount: 0,
    source: 'firestore',
  };
}

