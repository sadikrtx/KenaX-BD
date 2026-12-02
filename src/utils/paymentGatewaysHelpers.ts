import type {
  Order,
  PaymentAssignedCategory,
  PaymentGatewayConfig,
} from '../types/index.ts';

export interface GatewayCompletenessResult {
  isComplete: boolean;
  missingFields: Array<'accountNumber' | 'txType' | 'instructions'>;
}

export interface GatewayCollectionRow {
  gatewayId: string;
  name: string;
  isEnabled: boolean;
  ordersCount: number;
  amountCollected: number;
}

export interface GatewayCollectionsSummary {
  rows: GatewayCollectionRow[];
  codRow: {
    isEnabled: boolean;
    ordersCount: number;
    amountCollected: number;
  };
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function formatPgDigits(value: string | number, isBn: boolean): string {
  const str = String(value);
  if (!isBn) return str;
  return str.replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatPgCurrency(amount: number, isBn: boolean): string {
  const safe = Math.round(Number.isFinite(amount) ? Math.max(0, amount) : 0);
  const formatted = safe.toLocaleString('en-BD');
  return `৳${formatPgDigits(formatted, isBn)}`;
}

/**
 * Masks an account number by default for admin cards, keeping ONLY the last 3 characters/digits
 * visible while leaving the underlying stored value untouched.
 */
export function maskGatewayAccountNumber(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '—';

  const compactDigits = trimmed.replace(/[\s-]/g, '');
  const hasDigits = /\d/.test(compactDigits);

  // Descriptive non-account strings like "POS Machine with Delivery Rider" (no digits)
  if (!hasDigits) {
    if (trimmed.length <= 6) return '••••';
    return `${trimmed.slice(0, 3)}••••${trimmed.slice(-3)}`;
  }

  // Standard or quasi-mobile numbers starting with 01 (e.g. 01887713212 -> 018•••••212)
  if (compactDigits.startsWith('01') && /^\d+$/.test(compactDigits) && compactDigits.length >= 6) {
    return `${compactDigits.slice(0, 3)}•••••${compactDigits.slice(-3)}`;
  }

  // Cards / IBAN / general alphanumeric account numbers
  if (compactDigits.length <= 3) return compactDigits;
  return `•••• •••${compactDigits.slice(-3)}`;
}

/**
 * Synchronizes top-level `bkashNumber`, `bkashType`, `nagadNumber`, `nagadType`, `rocketNumber`
 * and `paymentGateways` array so neither can hold a stale conflicting number.
 * - If `paymentGateways` is explicitly provided in the patch/settings, its bKash/Nagad/Rocket entries
 *   are authoritative and update the top-level fields.
 * - If `paymentGateways` is empty/missing, falls back to top-level fields or DEFAULT_PAYMENT_GATEWAYS.
 */
export function syncGatewayArrayAndTopLevelNumbers<
  T extends {
    paymentGateways?: PaymentGatewayConfig[];
    bkashNumber?: string;
    bkashType?: any;
    nagadNumber?: string;
    nagadType?: any;
    rocketNumber?: string;
  }
>(
  settings: T,
  defaultGateways: PaymentGatewayConfig[],
  preferTopLevelOverArray = false
): T {
  const rawList =
    Array.isArray(settings.paymentGateways) && settings.paymentGateways.length > 0
      ? settings.paymentGateways.filter((g) => g && typeof g === 'object')
      : defaultGateways.map((g) => ({ ...g }));

  let syncedBkashNum = settings.bkashNumber;
  let syncedBkashType = settings.bkashType;
  let syncedNagadNum = settings.nagadNumber;
  let syncedNagadType = settings.nagadType;
  let syncedRocketNum = settings.rocketNumber;

  const syncedGateways: PaymentGatewayConfig[] = rawList.map((g) => {
    const idLower = String(g.id || '').trim().toLowerCase();
    const nameLower = String(g.name || '').trim().toLowerCase();
    const isBkash = idLower === 'bkash' || nameLower.includes('bkash') || nameLower.includes('বিকাশ');
    const isNagad = idLower === 'nagad' || nameLower.includes('nagad') || nameLower.includes('নগদ');
    const isRocket = idLower === 'rocket' || nameLower.includes('rocket') || nameLower.includes('রকেট');

    if (isBkash) {
      const num =
        preferTopLevelOverArray && settings.bkashNumber
          ? String(settings.bkashNumber).trim()
          : String(g.accountNumber || settings.bkashNumber || '').trim();
      const accType =
        preferTopLevelOverArray && settings.bkashType
          ? settings.bkashType
          : g.accountType || settings.bkashType || 'Personal';
      if (num) syncedBkashNum = num;
      if (accType) syncedBkashType = accType;
      return {
        ...g,
        accountNumber: num,
        accountType: accType,
      };
    }

    if (isNagad) {
      const num =
        preferTopLevelOverArray && settings.nagadNumber
          ? String(settings.nagadNumber).trim()
          : String(g.accountNumber || settings.nagadNumber || '').trim();
      const accType =
        preferTopLevelOverArray && settings.nagadType
          ? settings.nagadType
          : g.accountType || settings.nagadType || 'Merchant';
      if (num) syncedNagadNum = num;
      if (accType) syncedNagadType = accType;
      return {
        ...g,
        accountNumber: num,
        accountType: accType,
      };
    }

    if (isRocket) {
      const num =
        preferTopLevelOverArray && settings.rocketNumber
          ? String(settings.rocketNumber).trim()
          : String(g.accountNumber || settings.rocketNumber || '').trim();
      if (num) syncedRocketNum = num;
      return {
        ...g,
        accountNumber: num,
      };
    }

    return { ...g };
  });

  return {
    ...settings,
    paymentGateways: syncedGateways,
    ...(syncedBkashNum ? { bkashNumber: syncedBkashNum } : {}),
    ...(syncedBkashType ? { bkashType: syncedBkashType } : {}),
    ...(syncedNagadNum ? { nagadNumber: syncedNagadNum } : {}),
    ...(syncedNagadType ? { nagadType: syncedNagadType } : {}),
    ...(syncedRocketNum ? { rocketNumber: syncedRocketNum } : {}),
  };
}

/**
 * Non-blocking BD 11-digit mobile check for mobile-money gateways.
 * Returns true if the gateway uses a mobile-money account type and its stored number
 * (after stripping spaces/hyphens) does NOT match /^01[3-9]\d{8}$/.
 */
export function isMobileMoneyGateway(gw: Pick<PaymentGatewayConfig, 'id' | 'name' | 'accountType'>): boolean {
  const typeLower = String(gw.accountType || '').trim().toLowerCase();
  if (typeLower === 'card' || typeLower === 'bank') return false;
  if (typeLower === 'personal' || typeLower === 'merchant' || typeLower === 'agent') return true;
  const ident = `${gw.id || ''} ${gw.name || ''}`.toLowerCase();
  return /bkash|nagad|rocket|upay|surecash|mcash|tap|ok\s*wallet/.test(ident);
}

export function hasNonStandardBDMobileWarning(
  gw: Pick<PaymentGatewayConfig, 'id' | 'name' | 'accountType' | 'accountNumber'>
): boolean {
  if (!isMobileMoneyGateway(gw)) return false;
  const raw = String(gw.accountNumber || '').trim();
  if (!raw) return false;
  const normalized = raw.replace(/[\s-]/g, '');
  return !/^01[3-9]\d{8}$/.test(normalized);
}

/**
 * Evaluates per-gateway configuration completeness strictly from existing fields:
 * accountNumber + txType + instructions.
 */
export function evaluateGatewayCompleteness(
  gw: Pick<PaymentGatewayConfig, 'accountNumber' | 'txType' | 'instructions'>
): GatewayCompletenessResult {
  const missingFields: Array<'accountNumber' | 'txType' | 'instructions'> = [];
  if (!String(gw.accountNumber || '').trim()) missingFields.push('accountNumber');
  if (!String(gw.txType || '').trim()) missingFields.push('txType');
  if (!String(gw.instructions || '').trim()) missingFields.push('instructions');
  return {
    isComplete: missingFields.length === 0,
    missingFields,
  };
}

/**
 * Computes account-type distribution slices using ONLY palette colors (Deep Teal + neutral slates).
 */
export function buildAccountTypeSplitSlices(gateways: PaymentGatewayConfig[]): Array<{
  id: string;
  label: string;
  value: number;
  pct: number;
  color: string;
}> {
  const palette = ['#0F766E', '#64748B', '#0D9488', '#334155', '#94A3B8'];
  const counts = new Map<string, number>();
  for (const gw of gateways) {
    const key = String(gw.accountType || 'Other').trim() || 'Other';
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const total = gateways.length;
  return Array.from(counts.entries()).map(([label, value], idx) => ({
    id: label,
    label,
    value,
    pct: total > 0 ? Math.round((value / total) * 1000) / 10 : 0,
    color: palette[idx % palette.length],
  }));
}

/**
 * Summarizes checkout visibility scope across configured gateways.
 */
export function summarizeGatewayScopes(gateways: PaymentGatewayConfig[]): {
  allVisibleEverywhere: boolean;
  counts: Record<PaymentAssignedCategory, number>;
} {
  const counts: Record<PaymentAssignedCategory, number> = {
    all: 0,
    full: 0,
    delivery_only: 0,
    cod: 0,
  };
  for (const gw of gateways) {
    const scope: PaymentAssignedCategory = gw.assignedTo || 'all';
    counts[scope] = (counts[scope] || 0) + 1;
  }
  const allVisibleEverywhere =
    gateways.length > 0 &&
    counts.full === 0 &&
    counts.delivery_only === 0 &&
    counts.cod === 0;
  return { allVisibleEverywhere, counts };
}

function isCancelledOrRejectedOrder(order: Order): boolean {
  const st = String(order.orderStatus || '').trim().toLowerCase();
  const pst = String(order.paymentStatus || '').trim().toLowerCase();
  return (
    st === 'cancelled' ||
    st === 'canceled' ||
    st === 'rejected' ||
    st === 'returned' ||
    st === 'failed delivery' ||
    st === 'fake order' ||
    pst === 'rejected'
  );
}

function isOrderDeliveredOrSettled(order: Order): boolean {
  const st = String(order.orderStatus || '').trim().toLowerCase();
  const pst = String(order.paymentStatus || '').trim().toLowerCase();
  return (
    st === 'delivered' ||
    st === 'completed' ||
    pst === 'paid' ||
    pst === 'paid on delivery' ||
    pst === 'verified'
  );
}

function matchesGatewayMethod(rawMethod: string | undefined, gw: PaymentGatewayConfig): boolean {
  const m = String(rawMethod || '').trim().toLowerCase();
  if (!m) return false;
  if (m.includes('cash on delivery') || m === 'cod' || m === 'cash') return false;

  const gwId = String(gw.id || '').trim().toLowerCase();
  const gwName = String(gw.name || '').trim().toLowerCase();

  if (gwId && (m === gwId || m.includes(gwId))) return true;
  if (gwName && (m === gwName || m.includes(gwName))) return true;

  if ((gwId.includes('bkash') || gwName.includes('bkash')) && (m.includes('bkash') || m.includes('বিকাশ'))) {
    return true;
  }
  if ((gwId.includes('nagad') || gwName.includes('nagad')) && (m.includes('nagad') || m.includes('নগদ'))) {
    return true;
  }
  if ((gwId.includes('rocket') || gwName.includes('rocket')) && (m.includes('rocket') || m.includes('রকেট'))) {
    return true;
  }
  if ((gwId.includes('upay') || gwName.includes('upay')) && (m.includes('upay') || m.includes('উপায়'))) {
    return true;
  }
  return false;
}

function isCodOrderRecord(order: Order): boolean {
  if (order.paymentOptionType === 'cod') return true;
  const m = String(order.paymentMethod || '').trim().toLowerCase();
  if (!m) return true;
  return m === 'cod' || m.includes('cash on delivery') || m === 'cash';
}

function getOrderCollectedForGateway(order: Order, gw: PaymentGatewayConfig): number {
  const records = Array.isArray(order.paymentRecords) ? order.paymentRecords : [];
  if (records.length > 0) {
    const netFromRecords = records.reduce((sum, rec) => {
      if (!matchesGatewayMethod(rec.method, gw)) return sum;
      const amt = Math.max(0, Number(rec.amount || 0));
      return rec.type === 'refund' ? sum - amt : sum + amt;
    }, 0);
    if (netFromRecords > 0) return Math.round(netFromRecords);
  }

  const paid = Math.max(0, Number(order.paidAmount || 0));
  if (paid > 0) return Math.round(paid);

  const pst = String(order.paymentStatus || '').trim().toLowerCase();
  const st = String(order.orderStatus || '').trim().toLowerCase();
  const isCollected =
    pst === 'verified' ||
    pst === 'paid' ||
    Boolean(order.advancePaidVerified) ||
    st === 'delivered' ||
    st === 'completed';
  if (!isCollected) return 0;

  if (order.paymentOptionType === 'delivery_only') {
    return Math.round(Math.max(0, Number(order.deliveryCharge || 0)));
  }
  return Math.round(Math.max(0, Number(order.totalAmount || 0)));
}

/**
 * Computes real collections by configured gateway and separately for Cash on Delivery (COD)
 * strictly from non-cancelled/non-rejected order records. Never fabricates figures.
 */
export function computeCollectionsByGateway(
  gateways: PaymentGatewayConfig[],
  orders: Order[] = [],
  enableCod = true
): GatewayCollectionsSummary {
  const validOrders = (Array.isArray(orders) ? orders : []).filter(
    (o) => o && !o.isTest && !o.isTestOrder && !isCancelledOrRejectedOrder(o)
  );

  const rows: GatewayCollectionRow[] = gateways.map((gw) => {
    let ordersCount = 0;
    let amountCollected = 0;

    for (const order of validOrders) {
      if (isCodOrderRecord(order) && !(Array.isArray(order.paymentRecords) && order.paymentRecords.some((r) => matchesGatewayMethod(r.method, gw)))) {
        continue;
      }
      const matchedPrimary = matchesGatewayMethod(order.paymentMethod, gw);
      const matchedRecord =
        Array.isArray(order.paymentRecords) &&
        order.paymentRecords.some((r) => matchesGatewayMethod(r.method, gw));

      if (matchedPrimary || matchedRecord) {
        ordersCount += 1;
        amountCollected += getOrderCollectedForGateway(order, gw);
      }
    }

    return {
      gatewayId: gw.id,
      name: gw.name,
      isEnabled: gw.isEnabled !== false,
      ordersCount,
      amountCollected: Math.max(0, Math.round(amountCollected)),
    };
  });

  let codOrdersCount = 0;
  let codCollected = 0;
  for (const order of validOrders) {
    if (!isCodOrderRecord(order)) continue;
    codOrdersCount += 1;
    const paid = Math.max(0, Number(order.paidAmount || 0));
    if (paid > 0) {
      codCollected += paid;
    } else if (isOrderDeliveredOrSettled(order)) {
      codCollected += Math.max(0, Number(order.totalAmount || 0));
    }
  }

  return {
    rows,
    codRow: {
      isEnabled: enableCod,
      ordersCount: codOrdersCount,
      amountCollected: Math.max(0, Math.round(codCollected)),
    },
  };
}

export interface GatewayAdvanceCollectionSummary {
  ordersCount: number;
  advanceAmount: number;
}

/**
 * Computes advance payments collected per configured payment gateway from non-cancelled/non-test orders.
 */
export function computeAdvanceCollectionsByGateway(
  gateways: PaymentGatewayConfig[],
  orders: Order[] = []
): Record<string, GatewayAdvanceCollectionSummary> {
  const validOrders = (Array.isArray(orders) ? orders : []).filter(
    (o) => o && !o.isTest && !o.isTestOrder && !isCancelledOrRejectedOrder(o)
  );

  const out: Record<string, GatewayAdvanceCollectionSummary> = {};
  for (const gw of gateways) {
    let ordersCount = 0;
    let advanceAmount = 0;

    for (const order of validOrders) {
      const records = Array.isArray(order.paymentRecords) ? order.paymentRecords : [];
      const matchedRecord = records.some((r) => matchesGatewayMethod(r.method, gw));
      const matchedPrimary = !isCodOrderRecord(order) && matchesGatewayMethod(order.paymentMethod, gw);
      if (!matchedPrimary && !matchedRecord) continue;

      let orderAdvance = 0;
      const explicitAdv = Math.max(0, Number((order as any).advanceAmount || 0));
      const isAdvanceOption =
        order.paymentOptionType === 'delivery_only' ||
        order.paymentOptionType === 'full' ||
        Boolean(order.advancePaidVerified);

      if (records.length > 0) {
        const advFromRecords = records.reduce((sum, rec) => {
          if (!matchesGatewayMethod(rec.method, gw)) return sum;
          const isAdvRec = (rec as any).type === 'advance' || isAdvanceOption;
          if (!isAdvRec) return sum;
          const amt = Math.max(0, Number(rec.amount || 0));
          return rec.type === 'refund' ? sum - amt : sum + amt;
        }, 0);
        if (advFromRecords > 0) {
          orderAdvance = Math.round(advFromRecords);
        }
      }

      if (orderAdvance <= 0 && explicitAdv > 0) {
        orderAdvance = Math.round(explicitAdv);
      }

      if (orderAdvance <= 0 && isAdvanceOption) {
        orderAdvance = getOrderCollectedForGateway(order, gw);
      }

      if (orderAdvance <= 0 && !isCodOrderRecord(order)) {
        const paid = Math.max(0, Number(order.paidAmount || 0));
        const total = Math.max(0, Number(order.totalAmount || 0));
        if (paid > 0 && (total === 0 || paid <= total)) {
          orderAdvance = Math.round(paid);
        }
      }

      if (orderAdvance > 0) {
        ordersCount += 1;
        advanceAmount += orderAdvance;
      }
    }

    out[gw.id] = {
      ordersCount,
      advanceAmount: Math.max(0, Math.round(advanceAmount)),
    };
  }

  return out;
}
