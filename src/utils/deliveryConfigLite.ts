import type { DeliveryZoneItem, SiteSettings } from '../types/index.ts';
import { resolveVariantStockForProduct } from './stockUtils.ts';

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

export function getConfiguredDeliveryZonesLite(settings?: SiteSettings | null): DeliveryZoneItem[] {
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

export function getUnifiedDeliverySettings(
  settings?: Partial<SiteSettings> | null
): UnifiedDeliverySettings {
  const zones = getConfiguredDeliveryZonesLite(settings as SiteSettings | null | undefined);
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
    stock?: number | null;
    isPreOrder?: boolean;
    manualOutOfStock?: boolean;
    hasVariants?: boolean;
    variants?: Array<{
      id?: string;
      name?: string;
      stock?: number | null;
      manualOutOfStock?: boolean;
      attributes?: Record<string, string>;
      color?: string;
      size?: string;
    }>;
  }> = []
): number | null {
  if (!item?.productId) return null;
  const prod = products.find((p) => p && p.id === item.productId);
  if (!prod) return null;
  return resolveVariantStockForProduct(prod as any, item);
}
