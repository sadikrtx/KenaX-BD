import type { Order, SiteSettings } from '../types/index.ts';
import {
  executeUnifiedPrint,
  getLiveStoreIdentity,
} from './orderPrintSystem.ts';

// ============================================================================
// KenaX BD — Backwards-Compatible Print Wrappers
// All print output delegates to ONE shared system: ./orderPrintSystem.ts
// ============================================================================

export function getStoreBranding(settings?: SiteSettings) {
  const id = getLiveStoreIdentity(settings);
  return {
    storeName: id.primaryName,
    storePhone: id.phone,
    storeEmail: id.email,
    storeAddress: id.address,
  };
}

export function printOrderInvoice(
  order: Order,
  settings?: SiteSettings,
  _mode: 'print' | 'pdf' = 'print'
): void {
  executeUnifiedPrint(
    {
      documentType: 'invoice',
      orders: [order],
      settings,
    },
    `KenaX-Invoice-${order.id}`
  );
}

export function printOrderHalfInvoice(
  order: Order,
  settings?: SiteSettings
): void {
  executeUnifiedPrint(
    {
      documentType: 'half_invoice',
      orders: [order],
      settings,
    },
    `KenaX-Half-Invoice-${order.id}`
  );
}

export function printOrderPackingSlip(
  order: Order,
  settings?: SiteSettings
): void {
  executeUnifiedPrint(
    {
      documentType: 'packing_slip',
      orders: [order],
      settings,
    },
    `KenaX-Packing-Slip-${order.id}`
  );
}

export function printOrderShippingLabel(
  order: Order,
  settings?: SiteSettings
): void {
  executeUnifiedPrint(
    {
      documentType: 'shipping_label',
      orders: [order],
      settings,
    },
    `KenaX-Shipping-Label-${order.id}`
  );
}

export function printOrderThermalReceipt(
  order: Order,
  settings?: SiteSettings
): void {
  executeUnifiedPrint(
    {
      documentType: 'thermal_receipt',
      orders: [order],
      settings,
    },
    `KenaX-Thermal-Receipt-${order.id}`
  );
}
