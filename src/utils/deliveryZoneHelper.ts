import type { CustomCourierConfig, DeliveryZoneItem, Order, SiteSettings } from '../types/index.ts';

export interface CourierRegistryEntry {
  id: string;
  name: string;
  nameBn: string;
  matchKeys: string[];
  trackingUrlPattern: string;
  portalUrl: string;
  defaultApiBaseUrl: string;
  apiPlatformNoteBn?: string;
  isCustom?: boolean;
  customConfig?: CustomCourierConfig;
}

/**
 * Single Courier Registry (Built-in canonical brand names: "SteadFast", "Pathao", "RedX", "Carrybee")
 */
export const SINGLE_COURIER_REGISTRY: Array<
  CourierRegistryEntry & {
    id: 'steadfast' | 'pathao' | 'redx' | 'carrybee';
    name: 'SteadFast' | 'Pathao' | 'RedX' | 'Carrybee';
  }
> = [
  {
    id: 'steadfast',
    name: 'SteadFast',
    nameBn: 'SteadFast',
    matchKeys: ['steadfast', 'packzy', 'স্টেডফাস্ট'],
    trackingUrlPattern: 'https://steadfast.com.bd/t/{id}',
    portalUrl: 'https://steadfast.com.bd/merchant',
    defaultApiBaseUrl: 'https://portal.packzy.com/api/v1',
    apiPlatformNoteBn: 'SteadFast API — Packzy',
  },
  {
    id: 'pathao',
    name: 'Pathao',
    nameBn: 'Pathao',
    matchKeys: ['pathao', 'পাঠাও'],
    trackingUrlPattern: 'https://merchant.pathao.com/tracking?consignment_id={id}',
    portalUrl: 'https://merchant.pathao.com/',
    defaultApiBaseUrl: 'https://api-hermes.pathao.com',
  },
  {
    id: 'redx',
    name: 'RedX',
    nameBn: 'RedX',
    matchKeys: ['redx', 'red-x', 'রেডএক্স'],
    trackingUrlPattern: 'https://redx.com.bd/track-order?trackingId={id}',
    portalUrl: 'https://redx.com.bd/',
    defaultApiBaseUrl: 'https://openapi.redx.com.bd/v1.0.0-beta',
  },
  {
    id: 'carrybee',
    name: 'Carrybee',
    nameBn: 'Carrybee',
    matchKeys: ['carrybee', 'carry-bee', 'ক্যারিবী'],
    trackingUrlPattern: 'https://carrybee.com/track/{id}',
    portalUrl: 'https://carrybee.com/',
    defaultApiBaseUrl: 'https://api.carrybee.com/v1',
  },
];

export function makeCustomCourierId(name: string): string {
  const slug = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug ? `custom_${slug}` : `custom_${Date.now()}`;
}

/**
 * Returns all couriers: the 4 built-in partners + any custom couriers registered
 * in `settings.courierCredentials.customCouriers` or `customCourierNames`.
 */
export function getAllRegisteredCouriers(settings?: SiteSettings | null): CourierRegistryEntry[] {
  const creds = (settings as any)?.courierCredentials || {};
  const customConfigs: CustomCourierConfig[] = Array.isArray(creds.customCouriers)
    ? creds.customCouriers
    : [];
  const customNames: string[] = Array.isArray(creds.customCourierNames)
    ? creds.customCourierNames
    : [];

  const list: CourierRegistryEntry[] = [...SINGLE_COURIER_REGISTRY];
  const seenIds = new Set<string>(list.map((c) => c.id.toLowerCase()));
  const seenNames = new Set<string>(list.map((c) => c.name.toLowerCase()));

  for (const cfg of customConfigs) {
    const cleanName = String(cfg?.name || '').trim();
    if (!cleanName) continue;
    const id = String(cfg.id || makeCustomCourierId(cleanName));
    if (seenIds.has(id.toLowerCase()) || seenNames.has(cleanName.toLowerCase())) continue;
    seenIds.add(id.toLowerCase());
    seenNames.add(cleanName.toLowerCase());
    list.push({
      id,
      name: cleanName,
      nameBn: cleanName,
      matchKeys: [cleanName.toLowerCase(), id.toLowerCase()],
      trackingUrlPattern: String(cfg.trackingUrlPattern || ''),
      portalUrl: String(cfg.apiBaseUrl || ''),
      defaultApiBaseUrl: String(cfg.apiBaseUrl || ''),
      isCustom: true,
      customConfig: { ...cfg, id, name: cleanName },
    });
  }

  for (const rawName of customNames) {
    const cleanName = String(rawName || '').trim();
    if (!cleanName || seenNames.has(cleanName.toLowerCase())) continue;
    const id = makeCustomCourierId(cleanName);
    if (seenIds.has(id.toLowerCase())) continue;
    seenIds.add(id.toLowerCase());
    seenNames.add(cleanName.toLowerCase());
    list.push({
      id,
      name: cleanName,
      nameBn: cleanName,
      matchKeys: [cleanName.toLowerCase(), id.toLowerCase()],
      trackingUrlPattern: '',
      portalUrl: '',
      defaultApiBaseUrl: '',
      isCustom: true,
      customConfig: { id, name: cleanName, enabled: true },
    });
  }

  return list;
}

/**
 * Normalizes any stored courier string to its canonical brand spelling
 * ("SteadFast", "Pathao", "RedX", "Carrybee") without mutating stored order data (Fix 6).
 */
export function normalizeCourierBrandName(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  for (const entry of SINGLE_COURIER_REGISTRY) {
    if (entry.matchKeys.some((k) => lower.includes(k))) {
      return entry.name;
    }
  }
  if (lower === 'unassigned' || lower === 'none' || lower === 'n/a') return '';
  return trimmed;
}

export function getCourierRegistryEntry(
  raw?: string | null,
  settings?: SiteSettings | null
): CourierRegistryEntry | undefined {
  const lower = String(raw || '').trim().toLowerCase();
  if (!lower) return undefined;
  const all = settings ? getAllRegisteredCouriers(settings) : SINGLE_COURIER_REGISTRY;
  return all.find(
    (entry) =>
      entry.id.toLowerCase() === lower ||
      entry.name.toLowerCase() === lower ||
      entry.matchKeys.some((k) => lower.includes(k))
  );
}

export function buildCourierTrackingUrl(
  courierName?: string | null,
  trackingNumber?: string | null,
  settings?: SiteSettings | null
): string {
  const tid = String(trackingNumber || '').trim();
  if (!tid) return '';
  const entry = getCourierRegistryEntry(courierName, settings);
  if (entry && entry.trackingUrlPattern) {
    return entry.trackingUrlPattern.replace('{id}', encodeURIComponent(tid));
  }
  if (entry?.isCustom) return '';
  return `https://steadfast.com.bd/t/${encodeURIComponent(tid)}`;
}

export function maskCredentialSecret(raw?: string | null): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.length <= 4) return '••••';
  if (val.length <= 8) return `${val.slice(0, 2)}••••${val.slice(-2)}`;
  return `${val.slice(0, 4)}••••${val.slice(-4)}`;
}

/**
 * Checks whether a courier in the registry has required credentials configured in SiteSettings.
 */
export function isCourierConfiguredInSettings(
  courierId: string,
  settings?: SiteSettings | null
): boolean {
  const creds: Record<string, any> = (settings as any)?.courierCredentials || {};
  const idLower = String(courierId || '').toLowerCase();
  if (idLower === 'steadfast') {
    if (creds.hasSteadfastKeys === true) return true;
    const apiKey = String(creds.steadfastApiKey || settings?.steadfastApiKey || '').trim();
    const secretKey = String(creds.steadfastSecretKey || settings?.steadfastSecretKey || '').trim();
    return Boolean(apiKey && secretKey);
  }
  if (idLower === 'pathao') {
    if (creds.hasPathaoKeys === true) return true;
    const clientId = String(creds.pathaoClientId || settings?.pathaoApiKey || '').trim();
    const clientSecret = String(creds.pathaoClientSecret || settings?.pathaoSecretKey || '').trim();
    return Boolean(clientId && clientSecret);
  }
  if (idLower === 'redx') {
    if (creds.hasRedxToken === true) return true;
    const token = String(creds.redxApiToken || creds.redxAccessToken || '').trim();
    return Boolean(token);
  }
  if (idLower === 'carrybee') {
    if (creds.hasCarrybeeKeys === true) return true;
    const apiKey = String(creds.carrybeeApiKey || '').trim();
    const clientId = String(creds.carrybeeClientId || '').trim();
    const clientSecret = String(creds.carrybeeClientSecret || '').trim();
    return Boolean(apiKey || (clientId && clientSecret));
  }
  const customList: CustomCourierConfig[] = Array.isArray(creds.customCouriers)
    ? creds.customCouriers
    : [];
  const customMatch = customList.find(
    (c) => c.id.toLowerCase() === idLower || c.name.toLowerCase() === idLower
  );
  if (customMatch) {
    return Boolean(
      String(customMatch.apiKey || '').trim() && String(customMatch.apiBaseUrl || '').trim()
    );
  }
  return false;
}

export interface CourierVerificationRecord {
  status: 'untested' | 'success' | 'failed';
  checkedAt?: string;
  message?: string;
  httpStatus?: number;
}

export interface CourierHubStatusEntry {
  status: string;
  disconnected?: boolean;
  lastTestedAt?: string | null;
  lastTestMessageBn?: string | null;
}

export type CourierHubStatusMap = Record<string, CourierHubStatusEntry>;

export interface UnifiedCourierParcelStats {
  courierId: string;
  courierName: string;
  bookedCount: number;
  deliveredCount: number;
  returnedCount: number;
  inTransitCount: number;
  cancelledCount: number;
}

/**
 * Single canonical parcel-count calculator per courier across Delivery, Courier Ledger,
 * Fraud Checker, Order Details, and Integrations.
 * Uses the exact same assignment check as Delivery (`getOrderAssignmentState`).
 */
export function computeUnifiedCourierParcelStats(
  orders?: ReadonlyArray<Order> | null,
  settings?: SiteSettings | null
): Record<string, UnifiedCourierParcelStats> {
  const stats: Record<string, UnifiedCourierParcelStats> = {};
  const registry = getAllRegisteredCouriers(settings);

  for (const reg of registry) {
    stats[reg.id.toLowerCase()] = {
      courierId: reg.id,
      courierName: reg.name,
      bookedCount: 0,
      deliveredCount: 0,
      returnedCount: 0,
      inTransitCount: 0,
      cancelledCount: 0,
    };
  }

  if (!Array.isArray(orders) || orders.length === 0) {
    return stats;
  }

  for (const order of orders) {
    if (!order) continue;
    const assignment = getOrderAssignmentState(order);
    if (assignment.state === 'unassigned') continue;

    const assignedName = assignment.canonicalCourierName || assignment.rawCourierName;
    const entry = getCourierRegistryEntry(assignedName, settings);
    const idKey = (entry?.id || assignedName || '').trim().toLowerCase();
    if (!idKey) continue;

    if (!stats[idKey]) {
      stats[idKey] = {
        courierId: entry?.id || idKey,
        courierName: entry?.name || assignedName,
        bookedCount: 0,
        deliveredCount: 0,
        returnedCount: 0,
        inTransitCount: 0,
        cancelledCount: 0,
      };
    }

    const bucket = stats[idKey];
    bucket.bookedCount += 1;

    const rawOrderStatus = String(order.orderStatus || (order as any).status || '').toLowerCase();
    const cStatusLower = String(order.courierStatus || '').toLowerCase();
    const isDelivered =
      rawOrderStatus === 'delivered' ||
      rawOrderStatus === 'completed' ||
      cStatusLower === 'delivered';
    const isReturned =
      rawOrderStatus === 'returned' ||
      rawOrderStatus === 'refunded' ||
      rawOrderStatus === 'failed delivery' ||
      cStatusLower.includes('return');
    const isCancelled =
      rawOrderStatus === 'cancelled' ||
      rawOrderStatus === 'canceled' ||
      cStatusLower.includes('cancel');

    if (isDelivered) {
      bucket.deliveredCount += 1;
    } else if (isReturned) {
      bucket.returnedCount += 1;
    } else if (isCancelled) {
      bucket.cancelledCount += 1;
    } else {
      bucket.inTransitCount += 1;
    }
  }

  return stats;
}

export function getCourierVerificationState(
  courierId: string,
  settings?: SiteSettings | null,
  hubStatusMap?: CourierHubStatusMap | null,
  orders?: ReadonlyArray<Order> | null
): CourierVerificationRecord {
  const idRaw = String(courierId || '').trim();
  const idLower = idRaw.toLowerCase();
  const hubEntry = hubStatusMap?.[idRaw] || hubStatusMap?.[idLower];

  // 1. Respect explicit user disconnect from Integrations Hub
  if (hubEntry?.disconnected) {
    return {
      status: 'untested',
      checkedAt: hubEntry.lastTestedAt || undefined,
      message: 'সংযোগ বিচ্ছিন্ন',
    };
  }

  // 2. Live Hub connected state
  if (hubEntry?.status === 'connected') {
    return {
      status: 'success',
      checkedAt: hubEntry.lastTestedAt || undefined,
      message: hubEntry.lastTestMessageBn || 'সংযুক্ত আছে',
    };
  }

  // 3. Stored verification record in SiteSettings
  const creds: Record<string, any> = (settings as any)?.courierCredentials || {};
  const verifications: Record<string, CourierVerificationRecord> = creds.verifications || {};
  const rec = verifications[idRaw] || verifications[idLower];
  if (rec && rec.status === 'success') {
    return rec;
  }

  // 4. Configured credentials in SiteSettings (API keys / has*Keys flags)
  if (isCourierConfiguredInSettings(idRaw, settings)) {
    return {
      status: 'success',
      checkedAt: rec?.checkedAt || hubEntry?.lastTestedAt || undefined,
      message: rec?.message || 'সংযুক্ত আছে',
    };
  }

  // 5. Active booked parcels prove the courier connection is live (unless explicitly disconnected above)
  if (Array.isArray(orders) && orders.length > 0) {
    const parcelStats = computeUnifiedCourierParcelStats(orders, settings);
    if ((parcelStats[idLower]?.bookedCount || 0) > 0) {
      return {
        status: 'success',
        checkedAt: rec?.checkedAt || hubEntry?.lastTestedAt || undefined,
        message: 'সংযুক্ত আছে (পার্সেল বুকড)',
      };
    }
  }

  // 6. Explicit error states
  if (hubEntry?.status === 'error') {
    return {
      status: 'failed',
      checkedAt: hubEntry.lastTestedAt || undefined,
      message: hubEntry.lastTestMessageBn || 'সংযোগ ব্যর্থ',
    };
  }
  if (rec && rec.status === 'failed') {
    return rec;
  }

  return {
    status: 'untested',
    checkedAt: hubEntry?.lastTestedAt || undefined,
    message: hubEntry?.lastTestMessageBn || undefined,
  };
}

/**
 * Single source of truth for whether a courier is currently connected across
 * Delivery, Courier Ledger, Fraud Checker, Order Details, and Integrations.
 */
export function isCourierConnectedInHub(
  courierId: string,
  settings?: SiteSettings | null,
  hubStatusMap?: CourierHubStatusMap | null,
  orders?: ReadonlyArray<Order> | null
): boolean {
  return getCourierVerificationState(courierId, settings, hubStatusMap, orders).status === 'success';
}

export function getConnectedCourierIds(
  couriers: ReadonlyArray<{ id: string }>,
  settings?: SiteSettings | null,
  hubStatusMap?: CourierHubStatusMap | null,
  orders?: ReadonlyArray<Order> | null
): Set<string> {
  const connected = new Set<string>();
  for (const courier of couriers) {
    if (isCourierConnectedInHub(courier.id, settings, hubStatusMap, orders)) {
      connected.add(courier.id);
    }
  }
  return connected;
}

/**
 * Parcel Tracking courier filter options: strictly connected couriers only.
 */
export function getConnectedParcelTrackingCourierNames(
  registeredCouriers: ReadonlyArray<CourierRegistryEntry>,
  settings?: SiteSettings | null,
  hubStatusMap?: CourierHubStatusMap | null,
  orders?: ReadonlyArray<Order> | null
): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const courier of registeredCouriers) {
    if (!isCourierConnectedInHub(courier.id, settings, hubStatusMap, orders)) continue;
    const key = courier.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(courier.name);
  }
  return names;
}


export function extractMigratedCourierCredentialsSummary(settings?: SiteSettings | null) {
  const creds: Record<string, any> = (settings as any)?.courierCredentials || {};
  return {
    steadfast: {
      baseUrl: String(creds.steadfastBaseUrl || creds.steadfastUrl || 'https://portal.packzy.com/api/v1'),
      apiKeyMasked: maskCredentialSecret(creds.steadfastApiKey || settings?.steadfastApiKey),
      secretKeyMasked: maskCredentialSecret(creds.steadfastSecretKey || settings?.steadfastSecretKey),
      webhookSecretMasked: maskCredentialSecret(
        creds.steadfastWebhookToken || creds.steadfastWebhookSecret || settings?.steadfastWebhookSecret
      ),
    },
    pathao: {
      baseUrl: String(creds.pathaoBaseUrl || creds.pathaoUrl || 'https://api-hermes.pathao.com'),
      clientIdMasked: maskCredentialSecret(creds.pathaoClientId || settings?.pathaoApiKey),
      clientSecretMasked: maskCredentialSecret(creds.pathaoClientSecret || settings?.pathaoSecretKey),
      usernameMasked: maskCredentialSecret(creds.pathaoUsername),
      passwordMasked: maskCredentialSecret(creds.pathaoPassword),
      storeId: String(creds.pathaoStoreId || settings?.pathaoStoreId || ''),
    },
    redx: {
      baseUrl: String(creds.redxBaseUrl || creds.redxUrl || 'https://openapi.redx.com.bd/v1.0.0-beta'),
      accessTokenMasked: maskCredentialSecret(creds.redxApiToken || creds.redxAccessToken),
      storeId: String(creds.redxStoreId || ''),
    },
    carrybee: {
      baseUrl: String(creds.carrybeeBaseUrl || creds.carrybeeUrl || 'https://api.carrybee.com/v1'),
      apiKeyMasked: maskCredentialSecret(creds.carrybeeApiKey),
      clientIdMasked: maskCredentialSecret(creds.carrybeeClientId),
      clientSecretMasked: maskCredentialSecret(creds.carrybeeClientSecret),
      storeId: String(creds.carrybeeStoreId || ''),
    },
  };
}

/**
 * Canonical Sub-Dhaka / Adjacent Areas keywords (D4 Area -> Zone mapping)
 */
export const SUB_DHAKA_AREA_SYNONYMS: Record<string, string[]> = {
  'সাভার': ['savar', 'সাভার'],
  'কেরানীগঞ্জ': ['keraniganj', 'কেরানীগঞ্জ'],
  'আশুলিয়া': ['ashulia', 'আশুলিয়া', 'আশুলিয়া'],
  'ধামরাই': ['dhamrai', 'ধামরাই'],
  'দোহার': ['dohar', 'দোহার'],
  'নবাবগঞ্জ': ['nawabganj', 'নবাবগঞ্জ'],
  'গাজীপুর': ['gazipur', 'গাজীপুর'],
  'টঙ্গী': ['tongi', 'টঙ্গী'],
  'নারায়ণগঞ্জ': ['narayanganj', 'নারায়ণগঞ্জ', 'নারায়ণগঞ্জ'],
  'সিদ্ধিরগঞ্জ': ['siddhirganj', 'সিদ্ধিরগঞ্জ'],
  'ফতুল্লা': ['fatullah', 'ফতুল্লা'],
  'রূপগঞ্জ': ['rupganj', 'রূপগঞ্জ'],
  'সোনারগাঁও': ['sonargaon', 'সোনারগাঁও'],
};

const ENGLISH_TO_BANGLA_SUB_DHAKA: Record<string, string> = Object.entries(
  SUB_DHAKA_AREA_SYNONYMS
).reduce<Record<string, string>>((acc, [bn, variants]) => {
  for (const v of variants) {
    acc[v.toLowerCase()] = bn;
  }
  return acc;
}, {});

export function deduplicateSubDhakaAreas(rawAreas?: string[] | null): string[] {
  const input =
    Array.isArray(rawAreas) && rawAreas.length > 0 ? rawAreas : DEFAULT_SUB_DHAKA_AREAS;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of input) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) continue;
    const canonical = ENGLISH_TO_BANGLA_SUB_DHAKA[trimmed.toLowerCase()] || trimmed;
    const key = canonical.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(canonical);
  }
  return result;
}

export function expandSubDhakaAreaKeywords(rawAreas?: string[] | null): string[] {
  const deduped = deduplicateSubDhakaAreas(rawAreas);
  const expanded = new Set<string>();
  for (const area of deduped) {
    expanded.add(area.toLowerCase());
    const synonyms = SUB_DHAKA_AREA_SYNONYMS[area];
    if (Array.isArray(synonyms)) {
      for (const s of synonyms) {
        expanded.add(s.toLowerCase());
      }
    }
  }
  return Array.from(expanded);
}

export const DEFAULT_SUB_DHAKA_AREAS: string[] = [
  'সাভার',
  'কেরানীগঞ্জ',
  'আশুলিয়া',
  'ধামরাই',
  'দোহার',
  'নবাবগঞ্জ',
  'গাজীপুর',
  'টঙ্গী',
  'নারায়ণগঞ্জ',
  'সিদ্ধিরগঞ্জ',
  'ফতুল্লা',
  'রূপগঞ্জ',
  'সোনারগাঁও',
];

export const DEFAULT_INSIDE_DHAKA_AREAS: string[] = [
  'Dhaka City',
  'Dhanmondi',
  'Gulshan',
  'Banani',
  'Uttara',
  'Mirpur',
  'Mohammadpur',
  'Motijheel',
  'Badda',
  'Bashundhara',
  'Rampura',
  'Khilgaon',
  'Tejgaon',
  'Farmgate',
  'Lalbagh',
  'Old Dhaka',
  'Jatrabari',
  'Shyamoli',
  'Kallyanpur',
  'Malibagh',
  'Moghbazar',
  'Paltan',
  'Shahbagh',
  'Wari',
  'ঢাকা সিটি',
  'ধানমন্ডি',
  'গুলশান',
  'বনানী',
  'উত্তরা',
  'মিরপুর',
  'মোহাম্মদপুর',
  'মতিঝিল',
  'বাড্ডা',
  'বসুন্ধরা',
];

export interface AreaZoneMappingRule {
  zoneId: string;
  zoneName: string;
  zoneNameBn: string;
  charge: number;
  deliveryTime: string;
  matchedDistrictsOrAreas: string[];
  descriptionBn: string;
}

/**
 * Resolves the authoritative list of configured delivery zones from SiteSettings.
 * Preserves STEP 0 storage contract: reads `settings.deliveryZones`, falling back to
 * `deliveryInsideDhaka` (60), Sub-Dhaka (100), `deliveryOutsideDhaka` (120).
 */
export function getConfiguredDeliveryZones(settings?: SiteSettings | null): DeliveryZoneItem[] {
  const insideFee = Number(
    settings?.deliveryInsideDhaka ??
      settings?.insideDhakaDeliveryFee ??
      settings?.insideDhakaDeliveryCharge ??
      60
  );
  const outsideFee = Number(
    settings?.deliveryOutsideDhaka ??
      settings?.outsideDhakaDeliveryFee ??
      settings?.outsideDhakaDeliveryCharge ??
      120
  );

  const rawZones = settings?.deliveryZones;
  if (Array.isArray(rawZones) && rawZones.length > 0) {
    return rawZones.map((z) => ({
      id: String(z.id),
      name: String(z.name),
      charge: Number.isFinite(Number(z.charge)) ? Number(z.charge) : 0,
      deliveryTime: String(z.deliveryTime || '24-48 Hours'),
      isDefault: Boolean(z.isDefault),
    }));
  }

  return [
    {
      id: 'inside_dhaka',
      name: 'Inside Dhaka',
      charge: Number.isFinite(insideFee) && insideFee >= 0 ? insideFee : 60,
      deliveryTime: '24-48 Hours',
      isDefault: true,
    },
    {
      id: 'sub_dhaka',
      name: 'Sub-Dhaka / Adjacent Areas',
      charge: 100,
      deliveryTime: '48-72 Hours',
      isDefault: true,
    },
    {
      id: 'outside_dhaka',
      name: 'Outside Dhaka',
      charge: Number.isFinite(outsideFee) && outsideFee >= 0 ? outsideFee : 120,
      deliveryTime: '2-3 Days',
      isDefault: true,
    },
  ];
}

export function getZoneBanglaLabel(zone: Pick<DeliveryZoneItem, 'id' | 'name'>): string {
  const id = String(zone.id || '').toLowerCase();
  const name = String(zone.name || '').toLowerCase();
  if (id === 'inside_dhaka' || name.includes('inside dhaka')) return 'ঢাকার ভেতরে';
  if (id === 'sub_dhaka' || name.includes('sub-dhaka') || name.includes('adjacent'))
    return 'সাব-ঢাকা ও পার্শ্ববর্তী এলাকা';
  if (id === 'outside_dhaka' || name.includes('outside dhaka')) return 'ঢাকার বাইরে';
  return zone.name;
}

export function getZoneShortBanglaLabel(zone: Pick<DeliveryZoneItem, 'id' | 'name'>): string {
  const id = String(zone.id || '').toLowerCase();
  const name = String(zone.name || '').toLowerCase();
  if (id === 'inside_dhaka' || name.includes('inside dhaka')) return 'ঢাকার ভেতরে';
  if (id === 'sub_dhaka' || name.includes('sub-dhaka') || name.includes('adjacent')) return 'সাব-ঢাকা';
  if (id === 'outside_dhaka' || name.includes('outside dhaka')) return 'ঢাকার বাইরে';
  return zone.name;
}

/**
 * Returns the explicit Area -> Zone mapping table (D4) used by checkout and order creation.
 */
export function getAreaToZoneMappingTable(settings?: SiteSettings | null): AreaZoneMappingRule[] {
  const zones = getConfiguredDeliveryZones(settings);
  const customSubDhaka: string[] =
    (settings as any)?.courierCredentials?.subDhakaAreas || DEFAULT_SUB_DHAKA_AREAS;

  return zones.map((z) => {
    const id = z.id.toLowerCase();
    const name = z.name.toLowerCase();
    if (id === 'inside_dhaka' || name.includes('inside dhaka')) {
      return {
        zoneId: z.id,
        zoneName: z.name,
        zoneNameBn: getZoneBanglaLabel(z),
        charge: z.charge,
        deliveryTime: z.deliveryTime,
        matchedDistrictsOrAreas: ['Dhaka District (মেট্রোপলিটন থানা ও ঢাকা সিটি এলাকা)'],
        descriptionBn:
          'ঢাকা মেট্রোপলিটন সিটি (ধানমন্ডি, গুলশান, বনানী, উত্তরা, মিরপুর, মোহাম্মদপুর, মতিঝিল, বাড্ডা, বসুন্ধরা ইত্যাদি)',
      };
    }
    if (id === 'sub_dhaka' || name.includes('sub-dhaka') || name.includes('adjacent')) {
      return {
        zoneId: z.id,
        zoneName: z.name,
        zoneNameBn: getZoneBanglaLabel(z),
        charge: z.charge,
        deliveryTime: z.deliveryTime,
        matchedDistrictsOrAreas: customSubDhaka.slice(0, 13),
        descriptionBn:
          'সাভার, কেরানীগঞ্জ, আশুলিয়া, ধামরাই, দোহার, নবাবগঞ্জ, গাজীপুর, টঙ্গী ও নারায়ণগঞ্জ এলাকা',
      };
    }
    if (id === 'outside_dhaka' || name.includes('outside dhaka')) {
      return {
        zoneId: z.id,
        zoneName: z.name,
        zoneNameBn: getZoneBanglaLabel(z),
        charge: z.charge,
        deliveryTime: z.deliveryTime,
        matchedDistrictsOrAreas: ['বাংলাদেশের বাকি সব জেলা ও বিভাগ (৬১+ জেলা)'],
        descriptionBn: 'ঢাকা সিটি এবং সাব-ঢাকা ব্যতীত বাংলাদেশের সকল জেলা ও উপজেলা',
      };
    }
    return {
      zoneId: z.id,
      zoneName: z.name,
      zoneNameBn: z.name,
      charge: z.charge,
      deliveryTime: z.deliveryTime,
      matchedDistrictsOrAreas: [z.name],
      descriptionBn: `কাস্টম জোন: ${z.name}`,
    };
  });
}

/**
 * Single authoritative resolver that maps any order/checkout location to a configured zone and charge (Fix 4 & D4).
 */
export function resolveAreaToDeliveryZone(
  params: {
    division?: string;
    district?: string;
    upazila?: string;
    area?: string;
    address?: string;
    fullAddress?: string;
    deliveryZone?: string;
    deliveryType?: string;
  },
  settings?: SiteSettings | null
): DeliveryZoneItem {
  const zones = getConfiguredDeliveryZones(settings);
  const insideZone =
    zones.find((z) => z.id === 'inside_dhaka' || z.name.toLowerCase().includes('inside dhaka')) ||
    zones[0];
  const subDhakaZone = zones.find(
    (z) =>
      z.id === 'sub_dhaka' ||
      z.name.toLowerCase().includes('sub-dhaka') ||
      z.name.toLowerCase().includes('adjacent')
  );
  const outsideZone =
    zones.find((z) => z.id === 'outside_dhaka' || z.name.toLowerCase().includes('outside dhaka')) ||
    zones[zones.length - 1] ||
    insideZone;

  const explicitZone = String(params.deliveryZone || params.deliveryType || '').trim();
  const explicitLower = explicitZone.toLowerCase();

  // 1. Check direct match against configured custom/default zone id or name
  if (explicitLower) {
    const directMatch = zones.find(
      (z) => z.id.toLowerCase() === explicitLower || z.name.toLowerCase() === explicitLower
    );
    if (directMatch) return directMatch;

    if (
      subDhakaZone &&
      (explicitLower.includes('sub_dhaka') ||
        explicitLower.includes('sub-dhaka') ||
        explicitLower.includes('sub dhaka') ||
        explicitLower.includes('adjacent') ||
        explicitLower.includes('সাব-ঢাকা'))
    ) {
      return subDhakaZone;
    }
    if (
      explicitLower === 'outside' ||
      explicitLower.includes('outside dhaka') ||
      explicitLower.includes('ঢাকার বাইরে')
    ) {
      return outsideZone;
    }
  }

  // 2. Check District / Upazila / Area / Address for Sub-Dhaka keywords (bilingual-safe)
  const customSubDhaka = expandSubDhakaAreaKeywords(
    (settings as any)?.courierCredentials?.subDhakaAreas
  );
  const combinedLocation = [
    params.district,
    params.upazila,
    params.area,
    params.address,
    params.fullAddress,
    params.deliveryZone,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (
    subDhakaZone &&
    customSubDhaka.some((kw) => combinedLocation.includes(kw.toLowerCase()))
  ) {
    return subDhakaZone;
  }

  // 3. Check District / Division for Inside Dhaka vs Outside Dhaka
  const distLower = String(params.district || '').trim().toLowerCase();
  const divLower = String(params.division || '').trim().toLowerCase();

  if (distLower) {
    if (distLower === 'dhaka' || distLower === 'ঢাকা' || distLower === 'dhaka city') {
      return insideZone;
    }
    if (
      subDhakaZone &&
      (distLower === 'gazipur' ||
        distLower === 'narayanganj' ||
        distLower === 'গাজীপুর' ||
        distLower === 'নারায়ণগঞ্জ')
    ) {
      return subDhakaZone;
    }
    return outsideZone;
  }

  if (
    explicitLower === 'inside' ||
    explicitLower.includes('inside dhaka') ||
    explicitLower.includes('ঢাকার ভেতরে') ||
    explicitLower.includes('ঢাকার ভিতরে')
  ) {
    return insideZone;
  }

  if (divLower) {
    if (divLower === 'dhaka' || divLower === 'ঢাকা') {
      return insideZone;
    }
    return outsideZone;
  }

  return insideZone;
}

export interface OrderChargeMismatchInfo {
  isMismatch: boolean;
  storedCharge: number;
  expectedZone: DeliveryZoneItem;
  expectedCharge: number;
  matchedAnyZone: DeliveryZoneItem | null;
  isFreeDeliveryEligible: boolean;
  reasonBn: string;
}

/**
 * Checks whether an order's stored `deliveryCharge` mismatches the current configured zone rates (Fix 4 & D1).
 */
export function checkOrderDeliveryChargeMismatch(
  order: Order,
  settings?: SiteSettings | null
): OrderChargeMismatchInfo {
  const zones = getConfiguredDeliveryZones(settings);
  const storedCharge = Number(order.deliveryCharge ?? 0);
  const expectedZone = resolveAreaToDeliveryZone(
    {
      division: order.division || order.customerDivision,
      district: order.district,
      upazila: order.upazila,
      area: order.area,
      address: order.fullAddress || order.deliveryAddress || order.address,
      deliveryZone: order.deliveryZoneName || (order as any).deliveryZone || (order as any).deliveryType,
    },
    settings
  );

  const freeThreshold = Number(
    settings?.freeDeliveryThreshold ?? (settings as any)?.freeShippingMinimum ?? 0
  );
  const subtotal = Number(order.subtotal ?? order.totalAmount ?? (order as any).total ?? 0);
  const isFreeDeliveryEligible =
    storedCharge === 0 && freeThreshold > 0 && subtotal >= freeThreshold;

  const matchedAnyZone = zones.find((z) => Number(z.charge) === storedCharge) || null;
  const expectedCharge = Number(expectedZone.charge);

  if (isFreeDeliveryEligible) {
    return {
      isMismatch: false,
      storedCharge,
      expectedZone,
      expectedCharge: 0,
      matchedAnyZone,
      isFreeDeliveryEligible: true,
      reasonBn: 'ফ্রি ডেলিভারি প্রযোজ্য',
    };
  }

  // Mismatch if storedCharge doesn't match ANY configured zone rate OR doesn't match its area's expected zone rate
  const matchesExpected = storedCharge === expectedCharge;
  const matchesAnyConfigured = matchedAnyZone !== null;

  if (!matchesAnyConfigured) {
    return {
      isMismatch: true,
      storedCharge,
      expectedZone,
      expectedCharge,
      matchedAnyZone: null,
      isFreeDeliveryEligible: false,
      reasonBn: `সংরক্ষিত চার্জ ৳${storedCharge} কোনো বর্তমান জোন রেটের (৳${zones
        .map((z) => z.charge)
        .join('/৳')}) সাথে মেলে না (প্রত্যাশিত: ${getZoneShortBanglaLabel(expectedZone)} ৳${expectedCharge})`,
    };
  }

  if (!matchesExpected) {
    return {
      isMismatch: true,
      storedCharge,
      expectedZone,
      expectedCharge,
      matchedAnyZone,
      isFreeDeliveryEligible: false,
      reasonBn: `এলাকা অনুযায়ী প্রত্যাশিত ${getZoneShortBanglaLabel(
        expectedZone
      )} (৳${expectedCharge}), কিন্তু সংরক্ষিত ৳${storedCharge}`,
    };
  }

  return {
    isMismatch: false,
    storedCharge,
    expectedZone,
    expectedCharge,
    matchedAnyZone,
    isFreeDeliveryEligible: false,
    reasonBn: 'সঠিক জোন চার্জ',
  };
}

/**
 * Single Assignment Model for Section 2 (Fix 2)
 * Distinguishes:
 * - 'consigned': trackingNumber / courierConsignmentId present (actually handed to courier with tracking ID)
 * - 'courier_selected': courierName present on order, but no trackingNumber/consignment ID created yet
 * - 'unassigned': neither courierName nor trackingNumber present
 */
export type OrderCourierAssignmentState = 'consigned' | 'courier_selected' | 'unassigned';

export function getOrderAssignmentState(order: Order): {
  state: OrderCourierAssignmentState;
  canonicalCourierName: string;
  rawCourierName: string;
  trackingId: string;
  consignmentId: string;
  labelBn: string;
} {
  const rawCourier = String(order.courierName || (order as any).courier || '').trim();
  const canonicalCourierName = normalizeCourierBrandName(rawCourier);
  const trackingId = String(
    order.trackingNumber ||
      order.courierOrderId ||
      (order as any).courierTrackingId ||
      (order as any).courierTrackingCode ||
      (order as any).courierConsignmentId ||
      ''
  ).trim();
  const consignmentId = String(
    order.courierOrderId || (order as any).courierConsignmentId || trackingId || ''
  ).trim();

  if (trackingId) {
    return {
      state: 'consigned',
      canonicalCourierName: canonicalCourierName || 'SteadFast',
      rawCourierName: rawCourier,
      trackingId,
      consignmentId,
      labelBn: 'কুরিয়ারে হস্তান্তরিত',
    };
  }

  if (canonicalCourierName) {
    return {
      state: 'courier_selected',
      canonicalCourierName,
      rawCourierName: rawCourier,
      trackingId: '',
      consignmentId: '',
      labelBn: 'কুরিয়ার নির্বাচিত (কনসাইনমেন্ট বাকি)',
    };
  }

  return {
    state: 'unassigned',
    canonicalCourierName: '',
    rawCourierName: '',
    trackingId: '',
    consignmentId: '',
    labelBn: 'কুরিয়ার নির্ধারিত নয়',
  };
}

/**
 * Parses a zone deliveryTime string (e.g. "24-48 Hours", "48-72 Hours", "2-3 Days") into max expected hours (D7).
 */
export function parseDeliveryTimeMaxHours(deliveryTime?: string): number {
  const raw = String(deliveryTime || '').toLowerCase();
  if (!raw) return 48;
  const nums = raw.match(/\d+/g)?.map(Number) || [];
  const maxNum = nums.length > 0 ? Math.max(...nums) : 48;
  if (raw.includes('day') || raw.includes('দিন')) {
    return maxNum * 24;
  }
  return maxNum;
}

/**
 * Checks whether an active order is overdue based on order date + zone expected delivery window (D7).
 */
export function checkOrderOverdue(
  order: Order,
  settings?: SiteSettings | null,
  nowMs: number = Date.now()
): {
  isOverdue: boolean;
  elapsedHours: number;
  expectedMaxHours: number;
  elapsedDays: number;
} {
  const rawOrderStatus = String(order.orderStatus || (order as any).status || 'Pending');
  const terminalStatuses = ['Delivered', 'Completed', 'Cancelled', 'Returned', 'Refunded', 'Failed', 'Spam'];
  if (terminalStatuses.includes(rawOrderStatus)) {
    return { isOverdue: false, elapsedHours: 0, expectedMaxHours: 48, elapsedDays: 0 };
  }

  const createdRaw = order.createdAt || (order as any).date;
  const createdMs = createdRaw ? new Date(createdRaw).getTime() : NaN;
  if (!Number.isFinite(createdMs)) {
    return { isOverdue: false, elapsedHours: 0, expectedMaxHours: 48, elapsedDays: 0 };
  }

  const zone = resolveAreaToDeliveryZone(
    {
      division: order.division || order.customerDivision,
      district: order.district,
      upazila: order.upazila,
      area: order.area,
      address: order.fullAddress || order.deliveryAddress || order.address,
      deliveryZone: order.deliveryZoneName || (order as any).deliveryZone,
    },
    settings
  );
  const expectedMaxHours = parseDeliveryTimeMaxHours(zone.deliveryTime);
  const elapsedHours = Math.max(0, (nowMs - createdMs) / (1000 * 60 * 60));
  const elapsedDays = Math.floor(elapsedHours / 24);

  return {
    isOverdue: elapsedHours > expectedMaxHours,
    elapsedHours: Math.round(elapsedHours),
    expectedMaxHours,
    elapsedDays,
  };
}

/**
 * T1 6-Stage Parcel Timeline Helper
 * Stages: অর্ডার -> প্যাক করা -> কুরিয়ারে হস্তান্তর -> পথে -> ডেলিভারির জন্য বেরিয়েছে -> ডেলিভারি হয়েছে / ফেরত
 */
export interface ParcelTimelineStage {
  key: string;
  labelBn: string;
  completed: boolean;
  current: boolean;
  isReturnOrFailed?: boolean;
}

export function getParcelTimelineStages(order: Order): ParcelTimelineStage[] {
  const status = String(order.orderStatus || (order as any).status || 'Pending');
  const courierStatus = String(order.courierStatus || '').toLowerCase();
  const { state } = getOrderAssignmentState(order);

  const isReturnedOrCancelled =
    status === 'Returned' ||
    status === 'Refunded' ||
    status === 'Cancelled' ||
    courierStatus.includes('return') ||
    courierStatus.includes('cancel');
  const isDelivered =
    status === 'Delivered' || status === 'Completed' || courierStatus === 'delivered';
  const isOutForDelivery =
    isDelivered ||
    status === 'Out for Delivery' ||
    courierStatus.includes('out_for_delivery') ||
    courierStatus.includes('out for delivery') ||
    courierStatus.includes('delivering');
  const isInTransit =
    isOutForDelivery ||
    status === 'In Transit' ||
    status === 'Shipped' ||
    status === 'Picked' ||
    (status as string) === 'Sent to Courier' ||
    courierStatus.includes('in_transit') ||
    courierStatus.includes('transit') ||
    state === 'consigned';
  const isHandedToCourier =
    isInTransit ||
    status === 'Ready to Ship' ||
    (status as string) === 'Sent to Courier' ||
    status === 'Shipped';
  const isPacked =
    isHandedToCourier ||
    status === 'Confirmed' ||
    status === 'Processing' ||
    status === 'Packed' ||
    (status as string) === 'Packaging';

  const stages: ParcelTimelineStage[] = [
    {
      key: 'ordered',
      labelBn: 'অর্ডার',
      completed: true,
      current: !isPacked && !isReturnedOrCancelled,
    },
    {
      key: 'packed',
      labelBn: 'প্যাক করা',
      completed: isPacked,
      current: isPacked && !isHandedToCourier && !isReturnedOrCancelled,
    },
    {
      key: 'handed',
      labelBn: 'কুরিয়ারে হস্তান্তর',
      completed: isHandedToCourier,
      current: isHandedToCourier && !isInTransit && !isReturnedOrCancelled,
    },
    {
      key: 'in_transit',
      labelBn: 'পথে',
      completed: isInTransit,
      current: isInTransit && !isOutForDelivery && !isDelivered && !isReturnedOrCancelled,
    },
    {
      key: 'out_for_delivery',
      labelBn: 'ডেলিভারির জন্য বেরিয়েছে',
      completed: isOutForDelivery,
      current: isOutForDelivery && !isDelivered && !isReturnedOrCancelled,
    },
    {
      key: 'final',
      labelBn: isReturnedOrCancelled ? 'ফেরত / বাতিল' : 'ডেলিভারি হয়েছে',
      completed: isDelivered || isReturnedOrCancelled,
      current: isDelivered || isReturnedOrCancelled,
      isReturnOrFailed: isReturnedOrCancelled,
    },
  ];

  return stages;
}

/**
 * Real-only parcel timeline helper (§4):
 * - Unassigned orders (no courier booking or assignment): ALWAYS returns [] (NO timeline!).
 * - Before handover (courier_selected, no trackingNumber): NEVER invents courier-journey steps;
 *   returns only real recorded pre-handover state if explicitly recorded.
 * - After handover (consigned with tracking ID): shows ONLY real recorded courier/delivery milestones
 *   from `order.courierTrackingEvents`, `order.timeline`, `order.courierStatus`, and `order.orderStatus`.
 *   Never invents unreached steps.
 */
export interface RealParcelTimelineStep {
  key: string;
  labelBn: string;
  timestamp?: string;
  source: 'courier' | 'app';
  isCurrent: boolean;
  isErrorOrReturn?: boolean;
}

const COURIER_STATUS_BANGLA_LABELS: Record<string, string> = {
  in_review: 'কুরিয়ারে বুকড',
  pending: 'পিকআপ অপেক্ষমাণ',
  picked: 'রাইডার পিকআপ করেছে',
  in_transit: 'পথে আছে',
  transit: 'পথে আছে',
  out_for_delivery: 'ডেলিভারির জন্য বেরিয়েছে',
  delivering: 'ডেলিভারির জন্য বেরিয়েছে',
  delivered: 'ডেলিভারি সম্পন্ন',
  partial_delivered: 'আংশিক ডেলিভারি',
  hold: 'হোল্ডে আছে',
  cancelled: 'বাতিল',
  returned: 'ফেরত',
};

function translateCourierStatusBn(raw: string): string {
  const lower = String(raw || '').trim().toLowerCase();
  if (!lower) return 'কুরিয়ার আপডেট';
  for (const [k, label] of Object.entries(COURIER_STATUS_BANGLA_LABELS)) {
    if (lower === k || lower.includes(k)) return label;
  }
  return raw;
}

export function getRealParcelTimeline(order: Order): RealParcelTimelineStep[] {
  const assignment = getOrderAssignmentState(order);
  if (assignment.state === 'unassigned') {
    return [];
  }

  const steps: RealParcelTimelineStep[] = [];
  const rawStatus = String(order.orderStatus || (order as any).status || '');
  const courierStatus = String(order.courierStatus || '').trim();
  const courierLower = courierStatus.toLowerCase();

  // Before handover (assigned courierName only, no trackingId yet): NO courier-journey steps!
  if (assignment.state === 'courier_selected') {
    const courierEvents = (order.timeline || []).filter((t) => t.eventType === 'courier');
    const latestCourierEvent = courierEvents[courierEvents.length - 1];
    steps.push({
      key: 'courier_selected',
      labelBn: `কুরিয়ার নির্বাচিত (${assignment.canonicalCourierName})`,
      timestamp: latestCourierEvent?.timestamp,
      source: 'app',
      isCurrent: !order.courierBookingError,
    });
    if (order.courierBookingError) {
      steps.push({
        key: 'booking_failed',
        labelBn: `বুকিং ব্যর্থ: ${order.courierBookingError}`,
        timestamp: order.courierBookingFailedAt,
        source: 'app',
        isCurrent: true,
        isErrorOrReturn: true,
      });
    }
    return steps;
  }

  // Handed over / consigned (real tracking ID exists)
  const recordedTrackingEvents = Array.isArray(order.courierTrackingEvents)
    ? order.courierTrackingEvents
    : [];

  if (recordedTrackingEvents.length > 0) {
    recordedTrackingEvents.forEach((ev, idx) => {
      const stLower = String(ev.status || '').toLowerCase();
      steps.push({
        key: `cte_${idx}_${stLower || 'ev'}`,
        labelBn: ev.labelBn || translateCourierStatusBn(ev.status),
        timestamp: ev.timestamp,
        source: ev.source === 'app' ? 'app' : 'courier',
        isCurrent: idx === recordedTrackingEvents.length - 1,
        isErrorOrReturn: stLower.includes('return') || stLower.includes('cancel'),
      });
    });
    return steps;
  }

  // Otherwise derive ONLY from real recorded handover / courier events / status transitions
  const courierTimelineEvents = (order.timeline || []).filter(
    (ev) => ev.eventType === 'courier' || ev.eventType === 'return'
  );
  const firstHandoverTs =
    order.courierBookedAt || courierTimelineEvents[0]?.timestamp || order.updatedAt;

  steps.push({
    key: 'booked',
    labelBn: `কুরিয়ারে বুকড (${assignment.canonicalCourierName})`,
    timestamp: firstHandoverTs,
    source: 'courier',
    isCurrent: false,
  });

  if (courierStatus) {
    const isErr = courierLower.includes('return') || courierLower.includes('cancel');
    steps.push({
      key: `cs_${courierLower}`,
      labelBn: translateCourierStatusBn(courierStatus),
      timestamp: order.courierLastSyncedAt || order.updatedAt,
      source: 'courier',
      isCurrent: true,
      isErrorOrReturn: isErr,
    });
  } else if (
    rawStatus === 'In Transit' ||
    rawStatus === 'Shipped' ||
    (rawStatus as string) === 'Sent to Courier' ||
    rawStatus === 'Out for Delivery' ||
    rawStatus === 'Delivered' ||
    rawStatus === 'Completed' ||
    rawStatus === 'Returned' ||
    rawStatus === 'Refunded' ||
    rawStatus === 'Cancelled'
  ) {
    const isErr = rawStatus === 'Returned' || rawStatus === 'Refunded' || rawStatus === 'Cancelled';
    const labelMap: Record<string, string> = {
      'Sent to Courier': 'কুরিয়ারে হস্তান্তর',
      Shipped: 'কুরিয়ারে হস্তান্তর',
      'In Transit': 'পথে আছে',
      'Out for Delivery': 'ডেলিভারির জন্য বেরিয়েছে',
      Delivered: 'ডেলিভারি সম্পন্ন',
      Completed: 'ডেলিভারি সম্পন্ন',
      Returned: 'ফেরত',
      Refunded: 'রিফান্ডেড',
      Cancelled: 'বাতিল',
    };
    steps.push({
      key: `os_${rawStatus}`,
      labelBn: labelMap[rawStatus] || rawStatus,
      timestamp: order.updatedAt,
      source: 'app',
      isCurrent: true,
      isErrorOrReturn: isErr,
    });
  } else {
    steps[0].isCurrent = true;
  }

  return steps;
}

// ============================================================================
// COURIER KHATA (কুরিয়ার খাতা — Addendum 4 & 5: D16–D27) SHARED DATA ENGINE
// ============================================================================

export interface CourierSettlementRecord {
  id: string;
  courierId: 'steadfast' | 'pathao' | 'redx' | 'carrybee';
  courierName: string;
  amount: number;
  grossAmount?: number;
  courierFeeDeducted?: number;
  codFeeDeducted?: number;
  returnChargeDeducted?: number;
  method: 'ব্যাংক' | 'বিকাশ' | 'নগদ' | 'অন্যান্য';
  referenceTrxId: string;
  date: string;
  createdAt: string;
  orderIds: string[];
  note?: string;
  isUndone?: boolean;
  undoneAt?: string;
  undoneReason?: string;
}

export interface CourierClaimRecord {
  id: string;
  courierId: 'steadfast' | 'pathao' | 'redx' | 'carrybee';
  courierName: string;
  orderId: string;
  trackingId: string;
  customerName: string;
  claimType: 'হারানো পার্সেল' | 'ক্ষতিগ্রস্ত পার্সেল';
  claimAmount: number;
  status: 'দাবি করা হয়েছে' | 'পাওয়া গেছে' | 'বাকি';
  createdAt: string;
  updatedAt?: string;
  note?: string;
}

export interface CourierMetaProfile {
  courierId: string;
  starRating: number; // 1-5 (D26c)
  alertThreshold: number; // e.g., 50000 (D24a)
  defaultCourierFeeInside: number;
  defaultCourierFeeSub: number;
  defaultCourierFeeOutside: number;
  zoneRates?: Record<string, number>;
  codPercentage: number; // e.g. 1%
  returnFeePerOrder: number; // e.g. 0 or 50 (D18h)
  hubName: string; // D27d
  hubAddress: string; // D27d
  hubPhone: string; // D27d
  privateNote: string; // D24f
}

export interface OrderCourierLedgerState {
  orderId: string;
  codSettled?: boolean;
  codSettledAt?: string;
  codSettledAmount?: number;
  codSettlementId?: string;
  codSettlementMethod?: string;
  codSettlementTrxId?: string;
  courierBill?: number; // D5 & D18b
  codFee?: number; // D18b
  returnCharge?: number; // D18h
  rtoReceivedBack?: boolean; // D27b "হাতে পেয়েছি"
  rtoReceivedAt?: string;
}

export interface CourierKhataStoredData {
  settlements: CourierSettlementRecord[];
  claims: CourierClaimRecord[];
  profiles: Record<string, CourierMetaProfile>;
  orderLedgerMap: Record<string, OrderCourierLedgerState>;
}

export const DEFAULT_COURIER_PROFILES: Record<
  'steadfast' | 'pathao' | 'redx' | 'carrybee',
  CourierMetaProfile
> = {
  steadfast: {
    courierId: 'steadfast',
    starRating: 5,
    alertThreshold: 50000,
    defaultCourierFeeInside: 60,
    defaultCourierFeeSub: 100,
    defaultCourierFeeOutside: 120,
    zoneRates: { inside_dhaka: 60, sub_dhaka: 100, outside_dhaka: 120 },
    codPercentage: 1,
    returnFeePerOrder: 0,
    hubName: 'SteadFast মিরপুর / মেইন হাব',
    hubAddress: 'ঢাকা মেট্রো হাব',
    hubPhone: '09678-045045',
    privateNote: 'দ্রুত COD পেমেন্ট ও প্যাকজি এপিআই সংযুক্ত।',
  },
  pathao: {
    courierId: 'pathao',
    starRating: 4,
    alertThreshold: 50000,
    defaultCourierFeeInside: 65,
    defaultCourierFeeSub: 105,
    defaultCourierFeeOutside: 130,
    zoneRates: { inside_dhaka: 65, sub_dhaka: 105, outside_dhaka: 130 },
    codPercentage: 1,
    returnFeePerOrder: 30,
    hubName: 'Pathao গুলশান / তেজগাঁও হাব',
    hubAddress: 'তেজগাঁও শিল্প এলাকা, ঢাকা',
    hubPhone: '09610-003030',
    privateNote: 'ঢাকার ভেতরে দ্রুত ডেলিভারির জন্য উপযোগী।',
  },
  redx: {
    courierId: 'redx',
    starRating: 4,
    alertThreshold: 40000,
    defaultCourierFeeInside: 60,
    defaultCourierFeeSub: 100,
    defaultCourierFeeOutside: 125,
    zoneRates: { inside_dhaka: 60, sub_dhaka: 100, outside_dhaka: 125 },
    codPercentage: 1,
    returnFeePerOrder: 0,
    hubName: 'RedX তেজগাঁও সেন্ট্রাল হাব',
    hubAddress: 'তেজগাঁও, ঢাকা',
    hubPhone: '09610-007339',
    privateNote: 'জেলা পর্যায়ে কভারেজ ভালো।',
  },
  carrybee: {
    courierId: 'carrybee',
    starRating: 3,
    alertThreshold: 30000,
    defaultCourierFeeInside: 60,
    defaultCourierFeeSub: 95,
    defaultCourierFeeOutside: 120,
    zoneRates: { inside_dhaka: 60, sub_dhaka: 95, outside_dhaka: 120 },
    codPercentage: 1,
    returnFeePerOrder: 0,
    hubName: 'Carrybee ঢাকা হাব',
    hubAddress: 'ঢাকা',
    hubPhone: '',
    privateNote: 'বিকল্প কুরিয়ার পার্টনার।',
  },
};

export function createDefaultCourierProfile(courierId: string): CourierMetaProfile {
  return {
    courierId,
    starRating: 3,
    alertThreshold: 30000,
    defaultCourierFeeInside: 60,
    defaultCourierFeeSub: 100,
    defaultCourierFeeOutside: 120,
    zoneRates: { inside_dhaka: 60, sub_dhaka: 100, outside_dhaka: 120 },
    codPercentage: 1,
    returnFeePerOrder: 0,
    hubName: '',
    hubAddress: '',
    hubPhone: '',
    privateNote: '',
  };
}

export function getCourierKhataStoredData(settings?: SiteSettings | null): CourierKhataStoredData {
  const rawKhata = (settings as any)?.courierKhataData || {};
  const nestedKhata = (settings as any)?.courierCredentials?.khataData || {};
  const mergedRawProfiles = {
    ...(rawKhata.profiles || {}),
    ...(nestedKhata.profiles || {}),
  };

  const profiles: Record<string, CourierMetaProfile> = {
    steadfast: { ...DEFAULT_COURIER_PROFILES.steadfast, ...(mergedRawProfiles.steadfast || {}) },
    pathao: { ...DEFAULT_COURIER_PROFILES.pathao, ...(mergedRawProfiles.pathao || {}) },
    redx: { ...DEFAULT_COURIER_PROFILES.redx, ...(mergedRawProfiles.redx || {}) },
    carrybee: { ...DEFAULT_COURIER_PROFILES.carrybee, ...(mergedRawProfiles.carrybee || {}) },
  };

  for (const [key, val] of Object.entries(mergedRawProfiles)) {
    if (!profiles[key] && val && typeof val === 'object') {
      profiles[key] = { ...createDefaultCourierProfile(key), ...(val as any) };
    }
  }

  return {
    settlements: Array.isArray(rawKhata.settlements)
      ? rawKhata.settlements
      : Array.isArray(nestedKhata.settlements)
      ? nestedKhata.settlements
      : [],
    claims: Array.isArray(rawKhata.claims)
      ? rawKhata.claims
      : Array.isArray(nestedKhata.claims)
      ? nestedKhata.claims
      : [],
    profiles,
    orderLedgerMap:
      rawKhata.orderLedgerMap && typeof rawKhata.orderLedgerMap === 'object'
        ? rawKhata.orderLedgerMap
        : nestedKhata.orderLedgerMap && typeof nestedKhata.orderLedgerMap === 'object'
        ? nestedKhata.orderLedgerMap
        : {},
  };
}

export function getCourierRateForZone(
  courierIdOrName: string,
  zoneId: string,
  settings?: SiteSettings | null
): number {
  const entry = getCourierRegistryEntry(courierIdOrName, settings);
  const cid = entry?.id || makeCustomCourierId(courierIdOrName);
  const stored = getCourierKhataStoredData(settings);
  const profile =
    stored.profiles[cid] ||
    stored.profiles[courierIdOrName] ||
    (DEFAULT_COURIER_PROFILES as any)[cid] ||
    createDefaultCourierProfile(cid);

  if (profile.zoneRates && typeof profile.zoneRates[zoneId] === 'number') {
    return profile.zoneRates[zoneId];
  }
  const zLower = String(zoneId || '').toLowerCase();
  if (zLower === 'inside_dhaka') return Number(profile.defaultCourierFeeInside ?? 60);
  if (zLower === 'sub_dhaka') return Number(profile.defaultCourierFeeSub ?? 100);
  if (zLower === 'outside_dhaka') return Number(profile.defaultCourierFeeOutside ?? 120);
  return Number(profile.defaultCourierFeeOutside ?? 120);
}

export function isCourierRateLossForZone(courierRate: number, customerZoneCharge: number): boolean {
  return Number(courierRate) > Number(customerZoneCharge);
}

export function hasCourierLossInAnyZone(
  courierIdOrName: string,
  zones: DeliveryZoneItem[],
  settings?: SiteSettings | null
): {
  hasLoss: boolean;
  lossZones: Array<{ zoneId: string; zoneNameBn: string; courierRate: number; customerCharge: number }>;
} {
  const lossZones: Array<{
    zoneId: string;
    zoneNameBn: string;
    courierRate: number;
    customerCharge: number;
  }> = [];
  for (const z of zones) {
    const cRate = getCourierRateForZone(courierIdOrName, z.id, settings);
    if (isCourierRateLossForZone(cRate, z.charge)) {
      lossZones.push({
        zoneId: z.id,
        zoneNameBn: getZoneShortBanglaLabel(z),
        courierRate: cRate,
        customerCharge: Number(z.charge),
      });
    }
  }
  return { hasLoss: lossZones.length > 0, lossZones };
}

export interface EnrichedCourierOrder {
  order: Order;
  courierId: 'steadfast' | 'pathao' | 'redx' | 'carrybee' | 'unassigned';
  courierName: string;
  trackingId: string;
  zone: DeliveryZoneItem;
  zoneShortBn: string;
  codCollectibleAmount: number; // Gross COD customer pays
  expectedCourierFee: number;
  actualCourierBill: number; // Entered bill or expected
  hasExplicitCourierBill: boolean;
  isOverchargedByCourier: boolean; // D24c
  overchargeDiff: number;
  codFeeAmount: number;
  returnChargeAmount: number;
  netReceivableFromOrder: number; // Gross COD - courier deductions - already settled
  settledAmount: number;
  isCodSettled: boolean;
  codSettledAt?: string;
  codSettlementMethod?: string;
  codSettlementTrxId?: string;
  isDelivered: boolean;
  isRunningParcel: boolean;
  isReturnedOrCancelled: boolean;
  rtoReceivedBack: boolean;
  rtoReceivedAt?: string;
  deliveredDateMs: number;
  createdDateMs: number;
  daysSinceDelivered: number;
  daysRunning: number;
  isRunningDelayed3Days: boolean; // D24a 3+ days running
  agingBucket: '0-3' | '4-7' | '7+';
}

export interface CourierAccountSummary {
  courierId: 'steadfast' | 'pathao' | 'redx' | 'carrybee';
  courierName: 'SteadFast' | 'Pathao' | 'RedX' | 'Carrybee';
  profile: CourierMetaProfile;
  isConfigured: boolean;
  // Money totals (D16, D17, D18b, D19)
  grossDeliveredCodAllTime: number;
  totalCourierFeeDeductedAllTime: number;
  totalCodFeeDeductedAllTime: number;
  totalReturnPenaltyAllTime: number;
  totalDeductionsAllTime: number; // কত টাকা বেরিয়ে গেছে (কুরিয়ার চার্জ + COD ফি + রিটার্ন)
  totalSettledAllTime: number; // মোট কত টাকা পাইছি
  grossHeldUnsettled: number; // কুরিয়ারের কাছে জমা (Gross)
  unsettledDeductions: number; // কুরিয়ার চার্জ ও ফি বাদ যাবে
  netReceivableNow: number; // হাতে পাবো (Net Receivable)
  isThresholdExceeded: boolean; // D24a পাওনা সতর্ক
  // Order counts & performance (D19, D22i, D24b)
  totalAssignedOrders: number;
  deliveredCount: number;
  runningCount: number;
  returnedCount: number;
  cancelledCount: number;
  successRatePercent: number | null;
  avgSettlementDays: number | null; // D22ii
  zonePerformance: Record<
    string,
    { zoneNameBn: string; delivered: number; failed: number; total: number; rate: number | null }
  >;
  // Aging buckets for unsettled delivered orders (D18a)
  aging0to3Amount: number;
  aging0to3Count: number;
  aging4to7Amount: number;
  aging4to7Count: number;
  aging7PlusAmount: number;
  aging7PlusCount: number;
  // Period breakdowns (D19: 3 days, 7 days, all-time)
  period3Days: { deliveredCod: number; settled: number; deductions: number; count: number };
  period7Days: { deliveredCod: number; settled: number; deductions: number; count: number };
  // Lists
  heldOrders: EnrichedCourierOrder[];
  settledOrders: EnrichedCourierOrder[];
  runningParcels: EnrichedCourierOrder[]; // D21
  rtoParcels: EnrichedCourierOrder[]; // D27b
  overchargedOrders: EnrichedCourierOrder[]; // D24c
}

export interface CourierKhataSummaryResult {
  couriers: Record<'steadfast' | 'pathao' | 'redx' | 'carrybee', CourierAccountSummary>;
  courierList: CourierAccountSummary[];
  // Grand headline numbers (D17, D19, D22)
  totalNetReceivableAllCouriers: number; // কুরিয়ারদের কাছে মোট পাওনা ৳X
  totalGrossHeldAllCouriers: number;
  totalSettledAllTimeAllCouriers: number; // মোট কত টাকা পাইছি
  totalDeductionsAllTimeAllCouriers: number; // কত টাকা বেরিয়ে গেছে
  // D25a আজকের হিসাব
  todaySummary: {
    handedOverTodayCount: number;
    deliveredTodayCount: number;
    deliveredTodayCodAmount: number;
    settledTodayAmount: number;
  };
  // D27c এই সপ্তাহ বনাম গত সপ্তাহ
  weeklyComparison: {
    thisWeekDeliveredCount: number;
    thisWeekDeliveredCod: number;
    thisWeekSettled: number;
    lastWeekDeliveredCount: number;
    lastWeekDeliveredCod: number;
    lastWeekSettled: number;
  };
  // Best suggested courier per zone (D24b & D26c)
  recommendedCourierByZone: Record<string, { courierName: string; reasonBn: string }>;
  allEnrichedOrders: EnrichedCourierOrder[];
  activeSettlements: CourierSettlementRecord[];
  allSettlements: CourierSettlementRecord[];
  claims: CourierClaimRecord[];
  repeatFailurePhones: Record<string, { count: number; couriers: string[]; areas: string[] }>;
}

export function isCodOrder(order: Order): boolean {
  const pm = String(order.paymentMethod || '').toLowerCase();
  // In Bangladesh e-commerce, unless full order was prepaid before courier delivery, courier collects due/total
  if (!pm) return true;
  if (pm.includes('cod') || pm.includes('cash') || pm.includes('ক্যাশ')) return true;
  // Also if order has dueAmount > 0
  if (Number(order.dueAmount ?? 0) > 0) return true;
  return false;
}

export function getOrderCodCollectible(order: Order): number {
  const total = Number(order.totalAmount ?? (order as any).total ?? 0);
  const advance = Number(order.paidAmount ?? (order as any).advanceAmount ?? 0);
  if (order.codCollectionState === 'paid') {
    return 0;
  }
  if (order.codCollectionState === 'courier_held') {
    if (typeof order.courierHeldAmount === 'number' && order.courierHeldAmount > 0) {
      return order.courierHeldAmount;
    }
    return Math.max(0, total - advance);
  }
  if (typeof order.dueAmount === 'number' && Number.isFinite(order.dueAmount)) {
    return Math.max(0, order.dueAmount);
  }
  if (!isCodOrder(order) && advance >= total) {
    return 0;
  }
  return Math.max(0, total - advance);
}

/**
 * Computes the complete Courier Khata ledger from `orders` and `settings`.
 * Shared across:
 * 1. `tab=courier-khata` (Full Courier Khata workspace)
 * 2. `tab=payments` (D22 Read-only money summary per courier + grand total)
 * 3. `tab=overview` (D18g Dashboard "কুরিয়ারের কাছে পাওনা ৳X" card)
 * 4. `tab=delivery` (Section 2 COD settlement & D5 courier bill profit/loss)
 * 5. `tab=orders` (D24b/D26c "প্রস্তাবিত" courier badge in booking modal)
 */
export interface CourierKhataSummaryOptions {
  /**
   * When provided, restricts visible courier cards, totals, settlements, claims,
   * and enriched orders to ONLY the couriers whose IDs are in this set.
   * Stored data for unconnected couriers is NEVER deleted or modified.
   */
  connectedCourierIds?: ReadonlySet<string> | null;
}

export function computeCourierKhataSummary(
  orders: Order[],
  settings?: SiteSettings | null,
  nowMs: number = Date.now(),
  options?: CourierKhataSummaryOptions
): CourierKhataSummaryResult {
  const stored = getCourierKhataStoredData(settings);
  const filterByConnected = Boolean(options?.connectedCourierIds);
  const connectedIdSet = options?.connectedCourierIds ?? null;
  const visibleRegistry = filterByConnected
    ? SINGLE_COURIER_REGISTRY.filter((r) => connectedIdSet!.has(r.id))
    : SINGLE_COURIER_REGISTRY;
  const visibleIdSet = new Set<string>(visibleRegistry.map((r) => r.id));

  const visibleAllSettlements = filterByConnected
    ? stored.settlements.filter((s) => visibleIdSet.has(s.courierId))
    : stored.settlements;
  const activeSettlements = visibleAllSettlements.filter((s) => !s.isUndone);
  const visibleClaims = filterByConnected
    ? stored.claims.filter((c) => visibleIdSet.has(c.courierId))
    : stored.claims;

  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const todayStartMs = startOfToday.getTime();

  const dayMs = 24 * 60 * 60 * 1000;
  const threeDaysAgoMs = nowMs - 3 * dayMs;
  const sevenDaysAgoMs = nowMs - 7 * dayMs;
  const fourteenDaysAgoMs = nowMs - 14 * dayMs;

  // Repeat failure phones map (D11 & D26b)
  const repeatFailurePhones: Record<string, { count: number; couriers: string[]; areas: string[] }> = {};
  for (const o of orders) {
    const st = String(o.orderStatus || (o as any).status || '');
    const cst = String(o.courierStatus || '').toLowerCase();
    const isFailed =
      st === 'Returned' ||
      st === 'Refunded' ||
      st === 'Cancelled' ||
      cst.includes('return') ||
      cst.includes('cancel') ||
      cst === 'failed';
    const phone = String(
      o.deliveryMobile || o.customerMobile || o.customerPhone || o.phone || ''
    )
      .replace(/\D/g, '')
      .slice(-11);
    if (isFailed && phone.length >= 10) {
      if (!repeatFailurePhones[phone]) {
        repeatFailurePhones[phone] = { count: 0, couriers: [], areas: [] };
      }
      repeatFailurePhones[phone].count += 1;
      const cName = normalizeCourierBrandName(o.courierName || (o as any).courier);
      if (cName && !repeatFailurePhones[phone].couriers.includes(cName)) {
        repeatFailurePhones[phone].couriers.push(cName);
      }
      const area = String(o.district || o.upazila || o.deliveryZoneName || (o as any).deliveryZone || '').trim();
      if (area && !repeatFailurePhones[phone].areas.includes(area)) {
        repeatFailurePhones[phone].areas.push(area);
      }
    }
  }

  // Enrich orders
  const allEnrichedOrders: EnrichedCourierOrder[] = orders.map((order) => {
    const assignment = getOrderAssignmentState(order);
    const entry = SINGLE_COURIER_REGISTRY.find(
      (r) =>
        r.name.toLowerCase() === assignment.canonicalCourierName.toLowerCase() ||
        r.matchKeys.some((k) => assignment.canonicalCourierName.toLowerCase().includes(k))
    );
    const courierId: 'steadfast' | 'pathao' | 'redx' | 'carrybee' | 'unassigned' = entry
      ? entry.id
      : 'unassigned';
    const courierName = entry ? entry.name : assignment.canonicalCourierName || '';

    const profile =
      courierId !== 'unassigned'
        ? stored.profiles[courierId] || DEFAULT_COURIER_PROFILES[courierId]
        : DEFAULT_COURIER_PROFILES.steadfast;

    const zone = resolveAreaToDeliveryZone(
      {
        division: order.division || order.customerDivision,
        district: order.district,
        upazila: order.upazila,
        area: order.area,
        address: order.fullAddress || order.deliveryAddress || order.address,
        deliveryZone: order.deliveryZoneName || (order as any).deliveryZone || (order as any).deliveryType,
      },
      settings
    );
    const zoneShortBn = getZoneShortBanglaLabel(zone);

    const ledgerEntry: OrderCourierLedgerState = stored.orderLedgerMap[order.id] || {
      orderId: order.id,
    };

    const expectedCourierFee =
      zone.id === 'inside_dhaka'
        ? profile.defaultCourierFeeInside
        : zone.id === 'sub_dhaka'
        ? profile.defaultCourierFeeSub
        : profile.defaultCourierFeeOutside;

    const rawOrderCourierBill =
      typeof ledgerEntry.courierBill === 'number'
        ? ledgerEntry.courierBill
        : typeof (order as any).courierBill === 'number'
        ? Number((order as any).courierBill)
        : typeof (order as any).courierFee === 'number'
        ? Number((order as any).courierFee)
        : undefined;

    const hasExplicitCourierBill =
      typeof rawOrderCourierBill === 'number' && Number.isFinite(rawOrderCourierBill);
    const actualCourierBill = hasExplicitCourierBill
      ? Number(rawOrderCourierBill)
      : expectedCourierFee;

    const isOverchargedByCourier =
      hasExplicitCourierBill && actualCourierBill > expectedCourierFee;
    const overchargeDiff = isOverchargedByCourier ? actualCourierBill - expectedCourierFee : 0;

    const status = String(order.orderStatus || (order as any).status || 'Pending');
    const courierStatus = String(order.courierStatus || '').toLowerCase();
    const isDelivered =
      status === 'Delivered' || status === 'Completed' || courierStatus === 'delivered';
    const isReturnedOrCancelled =
      status === 'Returned' ||
      status === 'Refunded' ||
      status === 'Cancelled' ||
      courierStatus.includes('return') ||
      courierStatus.includes('cancel');

    const isRunningParcel =
      !isDelivered &&
      !isReturnedOrCancelled &&
      (assignment.state === 'consigned' ||
        status === 'In Transit' ||
        status === 'Out for Delivery' ||
        status === 'Picked' ||
        (status as string) === 'Sent to Courier' ||
        status === 'Shipped');

    const codCollectibleAmount = getOrderCodCollectible(order);
    const codFeeAmount =
      typeof ledgerEntry.codFee === 'number'
        ? ledgerEntry.codFee
        : isDelivered && codCollectibleAmount > 0
        ? Math.round((codCollectibleAmount * (profile.codPercentage || 0)) / 100)
        : 0;

    const returnChargeAmount =
      typeof ledgerEntry.returnCharge === 'number'
        ? ledgerEntry.returnCharge
        : status === 'Returned'
        ? profile.returnFeePerOrder || 0
        : 0;

    const isCodSettled = Boolean(
      ledgerEntry.codSettled ||
        (order as any).codSettled ||
        (order as any).courierSettled
    );
    const codSettledAt =
      ledgerEntry.codSettledAt || (order as any).codSettledAt || undefined;

    const grossNetAfterFees = Math.max(
      0,
      codCollectibleAmount - actualCourierBill - codFeeAmount - returnChargeAmount
    );

    const settledAmount = isCodSettled
      ? typeof ledgerEntry.codSettledAmount === 'number'
        ? ledgerEntry.codSettledAmount
        : grossNetAfterFees
      : typeof ledgerEntry.codSettledAmount === 'number' && ledgerEntry.codSettledAmount > 0
      ? ledgerEntry.codSettledAmount
      : 0;

    const netReceivableFromOrder = isDelivered
      ? isCodSettled
        ? 0
        : Math.max(0, grossNetAfterFees - settledAmount)
      : 0;

    const createdRaw = order.createdAt || (order as any).date;
    const createdDateMs = createdRaw ? new Date(createdRaw).getTime() : nowMs;
    const deliveredRaw =
      (order as any).deliveredAt || order.updatedAt || order.createdAt || (order as any).date;
    const deliveredDateMs = deliveredRaw ? new Date(deliveredRaw).getTime() : createdDateMs;

    const daysSinceDelivered = isDelivered
      ? Math.max(0, Math.floor((nowMs - deliveredDateMs) / dayMs))
      : 0;
    const daysRunning = isRunningParcel
      ? Math.max(0, Math.floor((nowMs - createdDateMs) / dayMs))
      : 0;

    const agingBucket: '0-3' | '4-7' | '7+' =
      daysSinceDelivered <= 3 ? '0-3' : daysSinceDelivered <= 7 ? '4-7' : '7+';

    const rtoReceivedBack = Boolean(
      ledgerEntry.rtoReceivedBack || (order as any).rtoReceivedBack
    );

    return {
      order,
      courierId,
      courierName,
      trackingId: assignment.trackingId,
      zone,
      zoneShortBn,
      codCollectibleAmount,
      expectedCourierFee,
      actualCourierBill,
      hasExplicitCourierBill,
      isOverchargedByCourier,
      overchargeDiff,
      codFeeAmount,
      returnChargeAmount,
      netReceivableFromOrder,
      settledAmount,
      isCodSettled,
      codSettledAt,
      codSettlementMethod: ledgerEntry.codSettlementMethod,
      codSettlementTrxId: ledgerEntry.codSettlementTrxId,
      isDelivered,
      isRunningParcel,
      isReturnedOrCancelled,
      rtoReceivedBack,
      rtoReceivedAt: ledgerEntry.rtoReceivedAt,
      deliveredDateMs: Number.isFinite(deliveredDateMs) ? deliveredDateMs : nowMs,
      createdDateMs: Number.isFinite(createdDateMs) ? createdDateMs : nowMs,
      daysSinceDelivered,
      daysRunning,
      isRunningDelayed3Days: isRunningParcel && daysRunning >= 3,
      agingBucket,
    };
  });

  // Build per-courier account summaries
  const couriersMap = {} as Record<
    'steadfast' | 'pathao' | 'redx' | 'carrybee',
    CourierAccountSummary
  >;

  for (const reg of SINGLE_COURIER_REGISTRY) {
    const cid = reg.id;
    const profile = stored.profiles[cid] || DEFAULT_COURIER_PROFILES[cid];
    const cOrders = allEnrichedOrders.filter((eo) => eo.courierId === cid);
    const cSettlements = activeSettlements.filter((s) => s.courierId === cid);

    const deliveredOrders = cOrders.filter((eo) => eo.isDelivered);
    const heldOrders = deliveredOrders.filter(
      (eo) => !eo.isCodSettled && eo.netReceivableFromOrder > 0
    );
    const settledOrders = deliveredOrders.filter(
      (eo) => eo.isCodSettled || eo.settledAmount > 0
    );
    const runningParcels = cOrders.filter((eo) => eo.isRunningParcel);
    const rtoParcels = cOrders.filter((eo) => {
      const st = String(eo.order.orderStatus || (eo.order as any).status || '');
      return (
        st === 'Returned' ||
        st === 'Refunded' ||
        String(eo.order.courierStatus || '').toLowerCase().includes('return')
      );
    });
    const overchargedOrders = cOrders.filter((eo) => eo.isOverchargedByCourier);

    const grossDeliveredCodAllTime = deliveredOrders.reduce(
      (sum, eo) => sum + eo.codCollectibleAmount,
      0
    );
    const totalCourierFeeDeductedAllTime = deliveredOrders.reduce(
      (sum, eo) => sum + eo.actualCourierBill,
      0
    );
    const totalCodFeeDeductedAllTime = deliveredOrders.reduce(
      (sum, eo) => sum + eo.codFeeAmount,
      0
    );
    const totalReturnPenaltyAllTime = rtoParcels.reduce(
      (sum, eo) => sum + eo.returnChargeAmount,
      0
    );
    const totalDeductionsAllTime =
      totalCourierFeeDeductedAllTime +
      totalCodFeeDeductedAllTime +
      totalReturnPenaltyAllTime;

    const settledFromOrders = deliveredOrders.reduce((sum, eo) => sum + eo.settledAmount, 0);
    const settledFromRecords = cSettlements.reduce((sum, s) => sum + Number(s.amount || 0), 0);
    const totalSettledAllTime = Math.max(settledFromOrders, settledFromRecords);

    const grossHeldUnsettled = heldOrders.reduce(
      (sum, eo) => sum + Math.max(0, eo.codCollectibleAmount - eo.settledAmount),
      0
    );
    const unsettledDeductions = heldOrders.reduce(
      (sum, eo) => sum + eo.actualCourierBill + eo.codFeeAmount,
      0
    );
    const netReceivableNow = heldOrders.reduce(
      (sum, eo) => sum + eo.netReceivableFromOrder,
      0
    );

    // Aging buckets
    const b0to3 = heldOrders.filter((eo) => eo.agingBucket === '0-3');
    const b4to7 = heldOrders.filter((eo) => eo.agingBucket === '4-7');
    const b7Plus = heldOrders.filter((eo) => eo.agingBucket === '7+');

    // Performance & per-zone success rate
    const deliveredCount = deliveredOrders.length;
    const returnedCount = rtoParcels.length;
    const cancelledCount = cOrders.filter(
      (eo) => String(eo.order.orderStatus || (eo.order as any).status || '') === 'Cancelled'
    ).length;
    const completedTotal = deliveredCount + returnedCount;
    const successRatePercent =
      completedTotal > 0 ? Math.round((deliveredCount / completedTotal) * 100) : null;

    // Average settlement days (D22ii)
    const settlementDurations: number[] = [];
    for (const eo of settledOrders) {
      if (eo.codSettledAt) {
        const sMs = new Date(eo.codSettledAt).getTime();
        if (Number.isFinite(sMs) && sMs >= eo.deliveredDateMs) {
          settlementDurations.push(Math.max(1, Math.round((sMs - eo.deliveredDateMs) / dayMs)));
        }
      }
    }
    const avgSettlementDays =
      settlementDurations.length > 0
        ? Math.round(
            settlementDurations.reduce((a, b) => a + b, 0) / settlementDurations.length
          )
        : null;

    // Per-zone performance (D24b)
    const zonePerformance: CourierAccountSummary['zonePerformance'] = {
      inside_dhaka: { zoneNameBn: 'ঢাকার ভেতরে', delivered: 0, failed: 0, total: 0, rate: null },
      sub_dhaka: { zoneNameBn: 'সাব-ঢাকা', delivered: 0, failed: 0, total: 0, rate: null },
      outside_dhaka: { zoneNameBn: 'ঢাকার বাইরে', delivered: 0, failed: 0, total: 0, rate: null },
    };
    for (const eo of cOrders) {
      const zKey =
        eo.zone.id === 'inside_dhaka' || eo.zone.id === 'sub_dhaka' || eo.zone.id === 'outside_dhaka'
          ? eo.zone.id
          : 'outside_dhaka';
      if (eo.isDelivered) {
        zonePerformance[zKey].delivered += 1;
        zonePerformance[zKey].total += 1;
      } else if (eo.isReturnedOrCancelled) {
        zonePerformance[zKey].failed += 1;
        zonePerformance[zKey].total += 1;
      }
    }
    for (const zKey of Object.keys(zonePerformance)) {
      const zp = zonePerformance[zKey];
      zp.rate = zp.total > 0 ? Math.round((zp.delivered / zp.total) * 100) : null;
    }

    // Period 3 days & 7 days (D19)
    const p3Orders = deliveredOrders.filter((eo) => eo.deliveredDateMs >= threeDaysAgoMs);
    const p7Orders = deliveredOrders.filter((eo) => eo.deliveredDateMs >= sevenDaysAgoMs);

    couriersMap[cid] = {
      courierId: cid,
      courierName: reg.name,
      profile,
      isConfigured: isCourierConfiguredInSettings(cid, settings),
      grossDeliveredCodAllTime,
      totalCourierFeeDeductedAllTime,
      totalCodFeeDeductedAllTime,
      totalReturnPenaltyAllTime,
      totalDeductionsAllTime,
      totalSettledAllTime,
      grossHeldUnsettled,
      unsettledDeductions,
      netReceivableNow,
      isThresholdExceeded:
        profile.alertThreshold > 0 && netReceivableNow >= profile.alertThreshold,
      totalAssignedOrders: cOrders.length,
      deliveredCount,
      runningCount: runningParcels.length,
      returnedCount,
      cancelledCount,
      successRatePercent,
      avgSettlementDays,
      zonePerformance,
      aging0to3Amount: b0to3.reduce((s, o) => s + o.netReceivableFromOrder, 0),
      aging0to3Count: b0to3.length,
      aging4to7Amount: b4to7.reduce((s, o) => s + o.netReceivableFromOrder, 0),
      aging4to7Count: b4to7.length,
      aging7PlusAmount: b7Plus.reduce((s, o) => s + o.netReceivableFromOrder, 0),
      aging7PlusCount: b7Plus.length,
      period3Days: {
        deliveredCod: p3Orders.reduce((s, o) => s + o.codCollectibleAmount, 0),
        settled: p3Orders.reduce((s, o) => s + o.settledAmount, 0),
        deductions: p3Orders.reduce((s, o) => s + o.actualCourierBill + o.codFeeAmount, 0),
        count: p3Orders.length,
      },
      period7Days: {
        deliveredCod: p7Orders.reduce((s, o) => s + o.codCollectibleAmount, 0),
        settled: p7Orders.reduce((s, o) => s + o.settledAmount, 0),
        deductions: p7Orders.reduce((s, o) => s + o.actualCourierBill + o.codFeeAmount, 0),
        count: p7Orders.length,
      },
      heldOrders,
      settledOrders,
      runningParcels,
      rtoParcels,
      overchargedOrders,
    };
  }

  const courierList = visibleRegistry.map((r) => couriersMap[r.id]);

  const scopedEnrichedOrders = filterByConnected
    ? allEnrichedOrders.filter(
        (eo) => eo.courierId !== 'unassigned' && visibleIdSet.has(eo.courierId)
      )
    : allEnrichedOrders;

  const totalNetReceivableAllCouriers = courierList.reduce(
    (s, c) => s + c.netReceivableNow,
    0
  );
  const totalGrossHeldAllCouriers = courierList.reduce(
    (s, c) => s + c.grossHeldUnsettled,
    0
  );
  const totalSettledAllTimeAllCouriers = courierList.reduce(
    (s, c) => s + c.totalSettledAllTime,
    0
  );
  const totalDeductionsAllTimeAllCouriers = courierList.reduce(
    (s, c) => s + c.totalDeductionsAllTime,
    0
  );

  // D25a Today summary
  const handedOverTodayCount = scopedEnrichedOrders.filter(
    (eo) => eo.courierId !== 'unassigned' && eo.createdDateMs >= todayStartMs
  ).length;
  const deliveredTodayOrders = scopedEnrichedOrders.filter(
    (eo) => eo.isDelivered && eo.deliveredDateMs >= todayStartMs
  );
  const settledTodayFromRecords = activeSettlements
    .filter((s) => new Date(s.createdAt || s.date).getTime() >= todayStartMs)
    .reduce((sum, s) => sum + Number(s.amount || 0), 0);
  const settledTodayFromOrders = scopedEnrichedOrders
    .filter((eo) => eo.codSettledAt && new Date(eo.codSettledAt).getTime() >= todayStartMs)
    .reduce((sum, eo) => sum + eo.settledAmount, 0);

  // D27c Weekly comparison
  const thisWeekDelivered = scopedEnrichedOrders.filter(
    (eo) => eo.isDelivered && eo.deliveredDateMs >= sevenDaysAgoMs
  );
  const lastWeekDelivered = scopedEnrichedOrders.filter(
    (eo) =>
      eo.isDelivered &&
      eo.deliveredDateMs >= fourteenDaysAgoMs &&
      eo.deliveredDateMs < sevenDaysAgoMs
  );

  const thisWeekSettled = Math.max(
    thisWeekDelivered.reduce((s, o) => s + o.settledAmount, 0),
    activeSettlements
      .filter((s) => new Date(s.createdAt || s.date).getTime() >= sevenDaysAgoMs)
      .reduce((sum, s) => sum + Number(s.amount || 0), 0)
  );
  const lastWeekSettled = Math.max(
    lastWeekDelivered.reduce((s, o) => s + o.settledAmount, 0),
    activeSettlements
      .filter((s) => {
        const ms = new Date(s.createdAt || s.date).getTime();
        return ms >= fourteenDaysAgoMs && ms < sevenDaysAgoMs;
      })
      .reduce((sum, s) => sum + Number(s.amount || 0), 0)
  );

  // Recommended courier per zone (D24b & D26c)
  const recommendedCourierByZone: Record<string, { courierName: string; reasonBn: string }> = {};
  if (courierList.length > 0) {
    for (const zKey of ['inside_dhaka', 'sub_dhaka', 'outside_dhaka']) {
      let bestCourier = courierList[0];
      let bestScore = -1;
      for (const c of courierList) {
        const zp = c.zonePerformance[zKey];
        const rateScore = zp && zp.rate !== null ? zp.rate : 70;
        const configBonus = c.isConfigured ? 25 : 0;
        const starBonus = (c.profile.starRating || 3) * 5;
        const score = rateScore + configBonus + starBonus;
        if (score > bestScore) {
          bestScore = score;
          bestCourier = c;
        }
      }
      const zp = bestCourier.zonePerformance[zKey];
      recommendedCourierByZone[zKey] = {
        courierName: bestCourier.courierName,
        reasonBn:
          zp && zp.rate !== null
            ? `সাফল্যের হার ${zp.rate}% · রেটিং ${bestCourier.profile.starRating}★`
            : `রেটিং ${bestCourier.profile.starRating}★ · ${
                bestCourier.isConfigured ? 'এপিআই সংযুক্ত' : 'প্রস্তাবিত'
              }`,
      };
    }
  }

  return {
    couriers: couriersMap,
    courierList,
    totalNetReceivableAllCouriers,
    totalGrossHeldAllCouriers,
    totalSettledAllTimeAllCouriers,
    totalDeductionsAllTimeAllCouriers,
    todaySummary: {
      handedOverTodayCount,
      deliveredTodayCount: deliveredTodayOrders.length,
      deliveredTodayCodAmount: deliveredTodayOrders.reduce(
        (s, o) => s + o.codCollectibleAmount,
        0
      ),
      settledTodayAmount: Math.max(settledTodayFromRecords, settledTodayFromOrders),
    },
    weeklyComparison: {
      thisWeekDeliveredCount: thisWeekDelivered.length,
      thisWeekDeliveredCod: thisWeekDelivered.reduce((s, o) => s + o.codCollectibleAmount, 0),
      thisWeekSettled,
      lastWeekDeliveredCount: lastWeekDelivered.length,
      lastWeekDeliveredCod: lastWeekDelivered.reduce((s, o) => s + o.codCollectibleAmount, 0),
      lastWeekSettled,
    },
    recommendedCourierByZone,
    allEnrichedOrders: scopedEnrichedOrders,
    activeSettlements,
    allSettlements: visibleAllSettlements,
    claims: visibleClaims,
    repeatFailurePhones,
  };
}

/**
 * Builds a prefilled WhatsApp tracking message draft link (wa.me).
 * NEVER auto-sends — opens draft only when the owner/staff taps it.
 */
export function buildOrderWhatsAppTrackingHref(
  order: Order,
  settings?: SiteSettings | null,
  overrideCourierName?: string,
  overrideTrackingId?: string
): string {
  const rawPhone = String(
    order.deliveryMobile || order.customerMobile || order.customerPhone || order.phone || ''
  ).replace(/\D/g, '');
  if (rawPhone.length < 10) return '';
  const local11 = rawPhone.slice(-11);
  const intlPhone = local11.startsWith('88') ? local11 : `88${local11}`;

  const assignment = getOrderAssignmentState(order);
  const courierName = overrideCourierName || assignment.canonicalCourierName || 'কুরিয়ার';
  const trackingId = overrideTrackingId || assignment.trackingId;
  if (!trackingId) return '';

  const trackingUrl =
    buildCourierTrackingUrl(courierName, trackingId, settings) ||
    order.trackingUrl ||
    order.courierTrackingUrl ||
    '';
  const customerName = order.deliveryName || order.customerName || 'গ্রাহক';
  const storeName = settings?.siteName || 'KenaX BD';

  const lines = [
    `প্রিয় ${customerName}, আপনার ${storeName} অর্ডার #${order.id} ${courierName}-এ বুকিং করা হয়েছে।`,
    `ট্র্যাকিং আইডি: ${trackingId}`,
    trackingUrl ? `পার্সেল ট্র্যাক করুন: ${trackingUrl}` : '',
    `প্রয়োজনে আমাদের সাথে যোগাযোগ করুন। ধন্যবাদ!`,
  ].filter(Boolean);

  return `https://wa.me/${intlPhone}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export interface CourierRecommendationForOrder {
  courierId: string;
  courierName: string;
  zone: DeliveryZoneItem;
  zoneShortBn: string;
  reasonBn: string;
}

/**
 * Suggests the best courier for an order combining:
 * 1. Verified connection status in Integration
 * 2. Zone historical success rate (fallback 70)
 * 3. Owner's per-courier rate for that zone (lower cost gets higher score; loss rate gets penalty)
 * 4. Optional zone default courier configured in Setup
 */
export function getRecommendedCourierForOrder(
  order: Order,
  khataSummary: CourierKhataSummaryResult,
  settings?: SiteSettings | null,
  hubStatusMap?: CourierHubStatusMap | null
): CourierRecommendationForOrder {
  const zone = resolveAreaToDeliveryZone(
    {
      division: order.division || order.customerDivision,
      district: order.district,
      upazila: order.upazila,
      area: order.area,
      address: order.fullAddress || order.deliveryAddress || order.address,
      deliveryZone:
        order.deliveryZoneName || (order as any).deliveryZone || (order as any).deliveryType,
    },
    settings
  );
  const zoneShortBn = getZoneShortBanglaLabel(zone);
  const allCouriers = getAllRegisteredCouriers(settings);
  const zoneDefaultMap: Record<string, string> =
    (settings as any)?.courierCredentials?.zoneDefaultCouriers || {};
  const explicitZoneDefault = String(zoneDefaultMap[zone.id] || '').trim().toLowerCase();

  let best = allCouriers[0];
  let bestScore = -9999;
  let bestReason = 'প্রস্তাবিত';

  for (const c of allCouriers) {
    const verification = getCourierVerificationState(c.id, settings, hubStatusMap);
    const isVerified = verification.status === 'success';
    const account = (khataSummary.couriers as Record<string, CourierAccountSummary | undefined>)[c.id];
    const zonePerf =
      account?.zonePerformance?.[zone.id] || account?.zonePerformance?.[zoneShortBn];
    const successRate =
      zonePerf && zonePerf.total > 0 && zonePerf.rate !== null
        ? zonePerf.rate
        : account && account.successRatePercent !== null
        ? account.successRatePercent
        : null;

    const ownerRate = getCourierRateForZone(c.id, zone.id, settings);
    const isLoss = isCourierRateLossForZone(ownerRate, zone.charge);
    const isZoneDefault =
      Boolean(explicitZoneDefault) &&
      (explicitZoneDefault === c.id.toLowerCase() || explicitZoneDefault === c.name.toLowerCase());

    const rateScore = successRate !== null ? successRate : 70;
    const costScore = Math.max(-40, 120 - ownerRate) * 0.25;
    const verifiedBonus = isVerified ? 40 : 0;
    const lossPenalty = isLoss ? -35 : 0;
    const defaultBonus = isZoneDefault ? 15 : 0;
    const score = rateScore + costScore + verifiedBonus + lossPenalty + defaultBonus;

    if (score > bestScore) {
      bestScore = score;
      best = c;
      const parts: string[] = [];
      if (successRate !== null) parts.push(`সফলতা ${successRate}%`);
      parts.push(`খরচ ৳${ownerRate}`);
      if (isVerified) parts.push('সংযুক্ত');
      bestReason = parts.join(' · ');
    }
  }

  return {
    courierId: best.id,
    courierName: best.name,
    zone,
    zoneShortBn,
    reasonBn: bestReason,
  };
}

export interface ExecuteCourierBookingResult {
  success: boolean;
  courierId: string;
  courierName: string;
  trackingNumber?: string;
  consignmentId?: string;
  trackingUrl?: string;
  courierStatus?: string;
  errorReason?: string;
  blockedUnverified?: boolean;
  orderUpdates: Partial<Order>;
}

/**
 * Single authoritative booking execution helper used by:
 * - Single Order Page "কুরিয়ারে বুকিং"
 * - Order Retry button on failure
 * - Bulk Order Booking in Orders list
 */
export async function executeCourierBookingForOrder(params: {
  order: Order;
  courierIdOrName: string;
  settings?: SiteSettings | null;
  actor?: { staffId?: string; staffName?: string; staffRole?: string };
  fetchImpl?: typeof fetch;
  hubStatusMap?: CourierHubStatusMap | null;
  authHeaders?: Record<string, string>;
  isBulk?: boolean;
}): Promise<ExecuteCourierBookingResult> {
  const { order, courierIdOrName, settings, actor, fetchImpl = fetch, hubStatusMap, authHeaders, isBulk } = params;
  const entry = getCourierRegistryEntry(courierIdOrName, settings);
  const courierId = entry?.id || makeCustomCourierId(courierIdOrName);
  const courierName = entry?.name || courierIdOrName;

  const verification = getCourierVerificationState(courierId, settings, hubStatusMap);
  if (verification.status !== 'success') {
    const reason = 'Integration ট্যাবে এই কুরিয়ারের সংযোগ এখনো যাচাই করা হয়নি।';
    return {
      success: false,
      courierId,
      courierName,
      blockedUnverified: true,
      errorReason: reason,
      orderUpdates: {},
    };
  }

  const creds: Record<string, any> = (settings as any)?.courierCredentials || {};
  const codAmount = getOrderCodCollectible(order);
  const cleanPhone = String(
    order.deliveryMobile || order.customerMobile || order.customerPhone || order.phone || ''
  )
    .replace(/\D/g, '')
    .slice(-11);
  const recipientAddress = [
    order.fullAddress || order.deliveryAddress || order.address || '',
    order.area,
    order.upazila,
    order.district,
  ]
    .filter(Boolean)
    .join(', ');

  let payload: Record<string, any> = {
    courier: courierId,
    invoice: order.id,
    recipientName: order.deliveryName || order.customerName || 'Customer',
    recipientPhone: cleanPhone,
    recipientAddress: recipientAddress || 'Dhaka',
    codAmount,
    note: String(order.deliveryNote || order.deliveryInstructions || '').trim(),
    ...(isBulk ? { isBulk: true } : {}),
  };

  if (courierId === 'steadfast') {
    payload = {
      ...payload,
      baseUrl: creds.steadfastBaseUrl || creds.steadfastUrl || 'https://portal.packzy.com/api/v1',
    };
  } else if (courierId === 'pathao') {
    payload = {
      ...payload,
      baseUrl: creds.pathaoBaseUrl || creds.pathaoUrl || 'https://api-hermes.pathao.com',
      storeId: creds.pathaoStoreId || settings?.pathaoStoreId || '',
    };
  } else if (courierId === 'redx') {
    payload = {
      ...payload,
      baseUrl: creds.redxBaseUrl || creds.redxUrl || 'https://openapi.redx.com.bd/v1.0.0-beta',
      storeId: creds.redxStoreId || '',
    };
  } else if (courierId === 'carrybee') {
    payload = {
      ...payload,
      baseUrl: creds.carrybeeBaseUrl || creds.carrybeeUrl || 'https://api.carrybee.com/v1',
      storeId: creds.carrybeeStoreId || '',
    };
  } else if (entry?.isCustom && entry.customConfig) {
    payload = {
      ...payload,
      courier: courierId,
      customCourierName: entry.name,
      baseUrl: entry.customConfig.apiBaseUrl || '',
    };
  }

  const nowIso = new Date().toISOString();

  try {
    const resp = await fetchImpl('/api/courier/create-consignment', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authHeaders || {}),
      },
      body: JSON.stringify(payload),
    });
    const data: any = await resp.json().catch(() => ({}));
    const trackingNumber = String(data?.trackingCode || data?.consignmentId || '').trim();

    if (resp.ok && data?.success && trackingNumber) {
      const consignmentId = String(data?.consignmentId || trackingNumber);
      const trackingUrl =
        buildCourierTrackingUrl(courierName, trackingNumber, settings) ||
        order.trackingUrl ||
        '';
      const courierStatus = String(data?.courierStatus || 'in_review');

      const existingTrackingEvents = Array.isArray(order.courierTrackingEvents)
        ? order.courierTrackingEvents
        : [];

      const bookedEvent = {
        status: courierStatus,
        labelBn: `${courierName}-এ বুকিং সম্পন্ন`,
        timestamp: nowIso,
        note: `ট্র্যাকিং আইডি: ${trackingNumber}`,
        source: 'courier_api' as const,
      };

      const timelineEvent = {
        id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        status: order.orderStatus || 'In Transit',
        eventType: 'courier' as const,
        note: `${courierName}-এ বুকিং সম্পন্ন · ট্র্যাকিং: ${trackingNumber}`,
        updatedBy: actor?.staffName || 'Admin',
        staffId: actor?.staffId,
        staffRole: actor?.staffRole,
        timestamp: nowIso,
      };

      const currentStatus = String(order.orderStatus || 'Pending');
      const shouldAdvance =
        currentStatus === 'Pending' ||
        currentStatus === 'Confirmed' ||
        currentStatus === 'Processing' ||
        currentStatus === 'Ready to Ship' ||
        currentStatus === 'Packed';

      const orderUpdates: Partial<Order> = {
        courierName,
        trackingNumber,
        courierOrderId: consignmentId,
        courierConsignmentId: consignmentId,
        trackingUrl: trackingUrl || undefined,
        courierTrackingUrl: trackingUrl || undefined,
        courierStatus,
        courierBookedAt: nowIso,
        courierBookingError: '',
        courierBookingFailedCourier: '',
        courierBookingFailedAt: '',
        courierTrackingEvents: [...existingTrackingEvents, bookedEvent],
        timeline: [...(order.timeline || []), timelineEvent],
        ...(shouldAdvance ? { orderStatus: 'In Transit', fulfillmentStatus: 'Shipped' } : {}),
        orderVersion: (order.orderVersion || 0) + 1,
      };

      return {
        success: true,
        courierId,
        courierName,
        trackingNumber,
        consignmentId,
        trackingUrl,
        courierStatus,
        orderUpdates,
      };
    }

    const errorReason = String(
      data?.message || `বুকিং ব্যর্থ হয়েছে (HTTP ${resp.status || 400})`
    );
    const failEvent = {
      id: `tl-${Date.now()}-fail`,
      status: order.orderStatus || 'Pending',
      eventType: 'courier' as const,
      note: `${courierName} বুকিং ব্যর্থ: ${errorReason}`,
      updatedBy: actor?.staffName || 'Admin',
      staffId: actor?.staffId,
      staffRole: actor?.staffRole,
      timestamp: nowIso,
    };

    return {
      success: false,
      courierId,
      courierName,
      errorReason,
      orderUpdates: {
        courierBookingError: errorReason,
        courierBookingFailedCourier: courierName,
        courierBookingFailedAt: nowIso,
        timeline: [...(order.timeline || []), failEvent],
        orderVersion: (order.orderVersion || 0) + 1,
      },
    };
  } catch (err: any) {
    const errorReason = String(
      err?.message || 'কুরিয়ার সার্ভারের সাথে সংযোগ করা যায়নি।'
    );
    return {
      success: false,
      courierId,
      courierName,
      errorReason,
      orderUpdates: {
        courierBookingError: errorReason,
        courierBookingFailedCourier: courierName,
        courierBookingFailedAt: nowIso,
        orderVersion: (order.orderVersion || 0) + 1,
      },
    };
  }
}

// ============================================================================
// UNIFIED STOREFRONT DELIVERY & STOCK HELPERS (Single Source of Truth)
// ============================================================================
export interface UnifiedDeliverySettings {
  insideDhakaFee: number;
  subDhakaFee: number | null;
  outsideDhakaFee: number;
  insideDhakaTime: string;
  subDhakaTime: string;
  outsideDhakaTime: string;
  deliveryTimeInside: string;
  deliveryTimeOutside: string;
  freeDeliveryThreshold: number;
  isFreeDeliveryEnabled: boolean;
  zones: DeliveryZoneItem[];
}

export function getUnifiedDeliverySettings(
  settings?: Partial<SiteSettings> | null
): UnifiedDeliverySettings {
  const zones = getConfiguredDeliveryZones(settings as SiteSettings | null | undefined);
  const insideZone =
    zones.find((z) => z.id === 'inside_dhaka' || z.name.toLowerCase().includes('inside dhaka')) ||
    zones[0];
  const subZone = zones.find(
    (z) =>
      z.id === 'sub_dhaka' ||
      z.name.toLowerCase().includes('sub-dhaka') ||
      z.name.toLowerCase().includes('adjacent')
  );
  const outsideZone =
    zones.find((z) => z.id === 'outside_dhaka' || z.name.toLowerCase().includes('outside dhaka')) ||
    zones[zones.length - 1] ||
    insideZone;

  const rawThreshold = Number(
    settings?.freeDeliveryThreshold ?? (settings as any)?.freeShippingMinimum ?? 0
  );
  const freeDeliveryThreshold = Number.isFinite(rawThreshold) && rawThreshold > 0 ? rawThreshold : 0;

  const insideTime = String(insideZone?.deliveryTime || '24-48 Hours');
  const outsideTime = String(outsideZone?.deliveryTime || '3-5 Days');

  return {
    insideDhakaFee: Number(insideZone?.charge ?? 60),
    subDhakaFee: subZone ? Number(subZone.charge) : null,
    outsideDhakaFee: Number(outsideZone?.charge ?? 120),
    insideDhakaTime: insideTime,
    subDhakaTime: String(subZone?.deliveryTime || '48-72 Hours'),
    outsideDhakaTime: outsideTime,
    deliveryTimeInside: insideTime,
    deliveryTimeOutside: outsideTime,
    freeDeliveryThreshold,
    isFreeDeliveryEnabled: freeDeliveryThreshold > 0,
    zones,
  };
}

export function computeUnifiedDeliveryCharge(params: {
  subtotal: number;
  zoneCharge: number;
  allItemsFreeDelivery?: boolean;
  siteSettings?: Partial<SiteSettings> | null;
}): {
  charge: number;
  isFreeByThreshold: boolean;
  isFreeByProduct: boolean;
  threshold: number;
  amountToFreeDelivery: number;
} {
  const unified = getUnifiedDeliverySettings(params.siteSettings);
  const subtotal = Math.max(0, Number(params.subtotal) || 0);
  const baseCharge = Math.max(0, Number(params.zoneCharge) || 0);
  const isFreeByProduct = Boolean(params.allItemsFreeDelivery);
  const isFreeByThreshold = unified.isFreeDeliveryEnabled && subtotal >= unified.freeDeliveryThreshold;
  const charge = isFreeByProduct || isFreeByThreshold ? 0 : baseCharge;
  const amountToFreeDelivery =
    unified.isFreeDeliveryEnabled && !isFreeByProduct
      ? Math.max(0, unified.freeDeliveryThreshold - subtotal)
      : 0;

  return {
    charge,
    isFreeByThreshold,
    isFreeByProduct,
    threshold: unified.freeDeliveryThreshold,
    amountToFreeDelivery,
  };
}

/**
 * Resolves the real available stock cap for a cart/checkout line item from the product & its matched variant.
 * Returns null only if the product record cannot be found; returns 0 if out of stock.
 */
export function resolveCartItemMaxStock(
  item: {
    productId?: string;
    variantId?: string;
    variant?: string;
    selectedColor?: string;
    selectedSize?: string;
    variantAttributes?: Record<string, string>;
    isPreOrder?: boolean;
  },
  products: Array<{
    id: string;
    stock?: number;
    isPreOrder?: boolean;
    hasVariants?: boolean;
    variants?: Array<{
      id?: string;
      stock?: number;
      attributes?: Record<string, string>;
      color?: string;
      size?: string;
    }>;
  }> = []
): number | null {
  if (!item?.productId) return null;
  const prod = products.find((p) => p && p.id === item.productId);
  if (!prod) return null;
  if (prod.isPreOrder) return null;

  const variants = Array.isArray(prod.variants) ? prod.variants : [];
  if (variants.length > 0) {
    // 1. Direct variantId match
    if (item.variantId) {
      const byId = variants.find((v) => v && v.id === item.variantId);
      if (byId && Number.isFinite(Number(byId.stock))) {
        return Math.max(0, Number(byId.stock));
      }
    }
    // 2. Match by variantAttributes
    const itemAttrs = item.variantAttributes || {};
    const attrEntries = Object.entries(itemAttrs).filter(([, val]) => Boolean(String(val || '').trim()));
    if (attrEntries.length > 0) {
      const byAttrs = variants.find((v) => {
        const vAttrs = v?.attributes || {};
        return attrEntries.every(([k, val]) => {
          const vVal = vAttrs[k];
          return vVal && String(vVal).trim().toLowerCase() === String(val).trim().toLowerCase();
        });
      });
      if (byAttrs && Number.isFinite(Number(byAttrs.stock))) {
        return Math.max(0, Number(byAttrs.stock));
      }
    }
    // 3. Match by selectedColor / selectedSize / variant string
    const targetColor = String(item.selectedColor || '').trim().toLowerCase();
    const targetSize = String(item.selectedSize || '').trim().toLowerCase();
    const targetVariantStr = String(item.variant || '').trim().toLowerCase();
    if (targetColor || targetSize || targetVariantStr) {
      const byLegacy = variants.find((v) => {
        const vals = [
          v?.color,
          v?.size,
          ...Object.values(v?.attributes || {}),
        ]
          .filter(Boolean)
          .map((x) => String(x).trim().toLowerCase());
        if (targetColor && targetSize) {
          return vals.includes(targetColor) && vals.includes(targetSize);
        }
        if (targetColor) return vals.includes(targetColor);
        if (targetSize) return vals.includes(targetSize);
        if (targetVariantStr) {
          const joined = vals.join(' / ');
          return vals.some((val) => val === targetVariantStr) || joined === targetVariantStr || targetVariantStr.includes(joined);
        }
        return false;
      });
      if (byLegacy && Number.isFinite(Number(byLegacy.stock))) {
        return Math.max(0, Number(byLegacy.stock));
      }
    }
  }

  if (Number.isFinite(Number(prod.stock))) {
    return Math.max(0, Number(prod.stock));
  }
  return null;
}


