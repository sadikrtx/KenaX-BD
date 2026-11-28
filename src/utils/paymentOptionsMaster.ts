import type { PaymentOptionType, SiteSettings } from '../types/index.ts';
import type { OrderProtectionAction } from './orderProtectionEngine.ts';

export interface MasterPaymentOptions {
  enableCod: boolean;
  enableDeliveryOnlyPayment: boolean;
  enableFullPayment: boolean;
}

export interface SurfacePaymentOptions {
  codAllowed: boolean;
  deliveryOnlyAllowed: boolean;
  fullAllowed: boolean;
  allowedTypes: PaymentOptionType[];
}

export const INITIAL_MASTER_PAYMENT_OPTIONS: MasterPaymentOptions = {
  enableCod: true,
  enableDeliveryOnlyPayment: true,
  enableFullPayment: true,
};

export const RETIRED_LP_PAYMENT_SETTINGS_KEYS = [
  'lpEnableCod',
  'lpEnableDeliveryAdvance',
  'lpEnableFullAdvance',
] as const;

/**
 * Single source of truth for the store's three payment options across BOTH
 * Checkout and Landing Pages. Initial unified state: all three ON.
 * Legacy per-surface overrides (lpEnableCod / lpEnableDeliveryAdvance / lpEnableFullAdvance)
 * are intentionally ignored.
 */
export function resolveMasterPaymentOptions(
  settings?: Partial<
    Pick<
      SiteSettings,
      'enableCod' | 'enableCOD' | 'enableDeliveryOnlyPayment' | 'enableFullPayment'
    >
  > | null
): MasterPaymentOptions {
  const codExplicit =
    typeof settings?.enableCod === 'boolean'
      ? settings.enableCod
      : typeof settings?.enableCOD === 'boolean'
      ? settings.enableCOD
      : undefined;

  return {
    enableCod: codExplicit !== undefined ? codExplicit : true,
    enableDeliveryOnlyPayment:
      typeof settings?.enableDeliveryOnlyPayment === 'boolean'
        ? settings.enableDeliveryOnlyPayment
        : true,
    enableFullPayment:
      typeof settings?.enableFullPayment === 'boolean'
        ? settings.enableFullPayment
        : true,
  };
}

/**
 * Updates the single master payment options in SiteSettings and strips any
 * deprecated per-surface override keys so both admin screens read and write
 * the exact same stored fields.
 */
export function patchMasterPaymentOptions<T extends Record<string, any>>(
  settings: T,
  patch: Partial<MasterPaymentOptions>
): T {
  const current = resolveMasterPaymentOptions(settings);
  const next: MasterPaymentOptions = {
    enableCod: patch.enableCod !== undefined ? Boolean(patch.enableCod) : current.enableCod,
    enableDeliveryOnlyPayment:
      patch.enableDeliveryOnlyPayment !== undefined
        ? Boolean(patch.enableDeliveryOnlyPayment)
        : current.enableDeliveryOnlyPayment,
    enableFullPayment:
      patch.enableFullPayment !== undefined
        ? Boolean(patch.enableFullPayment)
        : current.enableFullPayment,
  };

  const updated: Record<string, any> = {
    ...settings,
    enableCod: next.enableCod,
    enableDeliveryOnlyPayment: next.enableDeliveryOnlyPayment,
    enableFullPayment: next.enableFullPayment,
  };

  for (const key of RETIRED_LP_PAYMENT_SETTINGS_KEYS) {
    if (key in updated) {
      delete updated[key];
    }
  }

  return updated as T;
}

/**
 * Resolves available payment options for Store Checkout or a Landing Page
 * strictly from the single master setting.
 *
 * - OFF in master = offered nowhere (per-page choices can NEVER re-enable an OFF master option).
 * - Optional per-landing-page restriction ('cod_only') may only narrow options to COD if COD is ON in master.
 * - Optional Order Protection enforcement for risky customers still applies in checkout/landing flows.
 */
export function resolveSurfacePaymentOptions(
  settings?: Partial<
    Pick<
      SiteSettings,
      'enableCod' | 'enableCOD' | 'enableDeliveryOnlyPayment' | 'enableFullPayment'
    >
  > | null,
  options?: {
    perPageMode?: 'cod_only' | 'store_gateways' | null;
    protectionRestrictedAction?: OrderProtectionAction | null;
  }
): SurfacePaymentOptions {
  const master = resolveMasterPaymentOptions(settings);
  const perPageMode = options?.perPageMode;
  const protectionAction = options?.protectionRestrictedAction;

  let codAllowed = master.enableCod;
  let deliveryOnlyAllowed =
    perPageMode === 'cod_only' ? false : master.enableDeliveryOnlyPayment;
  let fullAllowed = perPageMode === 'cod_only' ? false : master.enableFullPayment;

  if (protectionAction === 'advance_delivery') {
    codAllowed = false;
    deliveryOnlyAllowed = true;
  } else if (protectionAction === 'advance_full') {
    codAllowed = false;
    deliveryOnlyAllowed = false;
    fullAllowed = true;
  }

  const allowedTypes: PaymentOptionType[] = [];
  if (codAllowed) allowedTypes.push('cod');
  if (deliveryOnlyAllowed) allowedTypes.push('delivery_only');
  if (fullAllowed) allowedTypes.push('full');

  return {
    codAllowed,
    deliveryOnlyAllowed,
    fullAllowed,
    allowedTypes,
  };
}
