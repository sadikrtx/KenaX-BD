import type { PaymentGatewayConfig } from '../types/index.ts';
import {
  isPlaceholderPaymentNumber,
  OFFICIAL_BKASH_NUMBER,
} from './catalogueSanitizer.ts';

export const PAYVERIFY_METHOD_KEYS = ['bkash', 'nagad', 'rocket', 'upay'] as const;
export type PayVerifyMethodKey = (typeof PAYVERIFY_METHOD_KEYS)[number];
export type PayVerifyCheckoutMode = 'onsite' | 'hosted';

export interface PayVerifyPublicSyncState {
  ok: boolean;
  connected: boolean;
  stale: boolean;
  storeName: string;
  accountUrl: string;
  methods: Partial<Record<PayVerifyMethodKey, string>>;
  emptyMethods: PayVerifyMethodKey[];
  lastSyncedAt: string | null;
  errorMessageBn?: string | null;
  syncDisabledByPermission?: boolean;
  checkoutMode?: PayVerifyCheckoutMode;
  webhookConfigured?: boolean;
  webhookUrl?: string;
  lastWebhookAt?: string | null;
}

export interface EffectivePaymentGatewayConfig extends PaymentGatewayConfig {
  payverifySynced?: boolean;
  payverifyLocked?: boolean;
  payverifyHasNumber?: boolean;
  payverifyMethodKey?: PayVerifyMethodKey;
}

export const PAYVERIFY_METHOD_META: Record<
  PayVerifyMethodKey,
  {
    id: PayVerifyMethodKey;
    name: string;
    labelBn: string;
    accountType: string;
    txType: string;
    instructions: string;
  }
> = {
  bkash: {
    id: 'bkash',
    name: 'bKash',
    labelBn: 'বিকাশ',
    accountType: 'Personal',
    txType: 'Send Money',
    instructions:
      'Send Money from your bKash App or dial *247#. Enter your bKash mobile number and Transaction ID (TrxID) below.',
  },
  nagad: {
    id: 'nagad',
    name: 'Nagad',
    labelBn: 'নগদ',
    accountType: 'Merchant',
    txType: 'Payment',
    instructions:
      'Make Payment or Send Money from your Nagad App or dial *167#. Enter your mobile number and Transaction ID (TrxID) below.',
  },
  rocket: {
    id: 'rocket',
    name: 'Rocket',
    labelBn: 'রকেট',
    accountType: 'Personal',
    txType: 'Send Money',
    instructions:
      'Send Money from your Rocket App or dial *322#. Enter your Rocket account number and Transaction ID (TrxID) below.',
  },
  upay: {
    id: 'upay',
    name: 'Upay',
    labelBn: 'উপায়',
    accountType: 'Merchant',
    txType: 'Payment',
    instructions:
      'Make Payment or Send Money from Upay app or dial *268# and provide TrxID.',
  },
};

export function matchPayVerifyMethodKey(
  gw: Pick<PaymentGatewayConfig, 'id' | 'name'>
): PayVerifyMethodKey | null {
  const idLower = String(gw.id || '').trim().toLowerCase();
  const nameLower = String(gw.name || '').trim().toLowerCase();
  const combined = `${idLower} ${nameLower}`;

  if (idLower === 'bkash' || combined.includes('bkash') || combined.includes('বিকাশ')) {
    return 'bkash';
  }
  if (idLower === 'nagad' || combined.includes('nagad') || combined.includes('নগদ')) {
    return 'nagad';
  }
  if (idLower === 'rocket' || combined.includes('rocket') || combined.includes('রকেট')) {
    return 'rocket';
  }
  if (idLower === 'upay' || combined.includes('upay') || combined.includes('উপায়') || combined.includes('উপায়')) {
    return 'upay';
  }
  return null;
}

/**
 * Resolves effective gateways for Admin Payment Gateways tab & Storefront checkout.
 * - While PayVerify is NOT connected (`connected === false`), returns manual gateways untouched (Part B).
 * - While PayVerify IS connected:
 *   - Synced MFS methods present with a number take the EXACT PayVerify number and are locked in KenaX.
 *   - Synced MFS methods declared in PayVerify (or existing in KenaX) with NO number in PayVerify
 *     are flagged `payverifyHasNumber: false`, `accountNumber: ''`, `isEnabled: false` (never shown at checkout).
 *   - Methods that have a number in PayVerify (even if not yet in manualGateways, e.g., Upay)
 *     are automatically included so they appear immediately without manual dual entry.
 *   - Non-MFS custom gateways (Card / Bank / POS) remain untouched.
 */
export function resolveEffectivePaymentGateways(
  manualGateways: PaymentGatewayConfig[],
  payverifyState?: PayVerifyPublicSyncState | null
): EffectivePaymentGatewayConfig[] {
  const baseList = Array.isArray(manualGateways) ? manualGateways : [];

  const pvHasAnyNumber = Boolean(
    payverifyState?.methods && Object.values(payverifyState.methods).some((n) => String(n || '').trim())
  );
  // Connected but PayVerify has not synced any receiving number yet:
  // keep the manual/default gateways visible instead of blanking checkout.
  // Once a number syncs (or a PayVerify session returns one), PayVerify wins.
  if (!payverifyState || !payverifyState.connected || !pvHasAnyNumber) {
    return baseList.map((g) => {
      const idOrName = `${g.id || ''} ${g.name || ''}`.toLowerCase();
      const digits = String(g.accountNumber || '').replace(/\D/g, '');
      const cleanNumber =
        idOrName.includes('bkash') && digits === '01719143897'
          ? OFFICIAL_BKASH_NUMBER
          : isPlaceholderPaymentNumber(g.accountNumber)
          ? ''
          : g.accountNumber;
      return {
        ...g,
        accountNumber: cleanNumber,
        isEnabled: cleanNumber ? g.isEnabled !== false : false,
        payverifySynced: false,
        payverifyLocked: false,
      };
    });
  }

  const pvMethods = payverifyState.methods || {};
  const emptySet = new Set<PayVerifyMethodKey>(payverifyState.emptyMethods || []);
  const seenKeys = new Set<PayVerifyMethodKey>();

  const mapped: EffectivePaymentGatewayConfig[] = baseList.map((gw) => {
    const methodKey = matchPayVerifyMethodKey(gw);
    if (!methodKey) {
      return {
        ...gw,
        payverifySynced: false,
        payverifyLocked: false,
      };
    }

    seenKeys.add(methodKey);
    const pvNum = String(pvMethods[methodKey] || '').trim();
    const hasNumber = Boolean(pvNum);

    if (hasNumber) {
      return {
        ...gw,
        accountNumber: pvNum,
        isEnabled: gw.isEnabled !== false,
        payverifySynced: true,
        payverifyLocked: true,
        payverifyHasNumber: true,
        payverifyMethodKey: methodKey,
      };
    }

    return {
      ...gw,
      accountNumber: '',
      isEnabled: false,
      payverifySynced: true,
      payverifyLocked: true,
      payverifyHasNumber: false,
      payverifyMethodKey: methodKey,
    };
  });

  // Auto-add any method returned by PayVerify (either with a number or explicitly declared empty)
  for (const key of PAYVERIFY_METHOD_KEYS) {
    if (seenKeys.has(key)) continue;
    const pvNum = String(pvMethods[key] || '').trim();
    const isDeclaredEmpty = emptySet.has(key);
    if (!pvNum && !isDeclaredEmpty) continue;

    const meta = PAYVERIFY_METHOD_META[key];
    mapped.push({
      id: meta.id,
      name: meta.name,
      accountNumber: pvNum,
      accountType: meta.accountType,
      txType: meta.txType,
      instructions: meta.instructions,
      isEnabled: Boolean(pvNum),
      assignedTo: 'all',
      payverifySynced: true,
      payverifyLocked: true,
      payverifyHasNumber: Boolean(pvNum),
      payverifyMethodKey: key,
    });
  }

  return mapped;
}

/**
 * Returns only gateways eligible to be offered at customer checkout
 * (enabled AND has a non-empty receiving number).
 */
export function getCheckoutEligibleGateways(
  effectiveGateways: EffectivePaymentGatewayConfig[]
): EffectivePaymentGatewayConfig[] {
  return (Array.isArray(effectiveGateways) ? effectiveGateways : []).filter(
    (g) =>
      g &&
      g.isEnabled !== false &&
      Boolean(String(g.accountNumber || '').trim()) &&
      !isPlaceholderPaymentNumber(g.accountNumber)
  );
}

export function formatPayVerifySyncTimestamp(
  iso: string | null | undefined,
  isBn: boolean
): string {
  if (!iso) return isBn ? 'এখনো সিঙ্ক হয়নি' : 'Not synced yet';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return isBn ? 'অজানা সময়' : 'Unknown';
  try {
    const formatted = new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(dt);
    return formatted;
  } catch {
    return dt.toLocaleString();
  }
}
