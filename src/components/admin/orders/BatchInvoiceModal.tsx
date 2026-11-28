import React from 'react';
import type {
  Order,
  OrderPrintDocumentType,
  SiteSettings,
} from '../../../types/index.ts';
import { SharedPrintModal } from '../SharedPrintModal.tsx';

interface BatchInvoiceModalProps {
  orders: Order[];
  settings?: SiteSettings;
  initialDocumentType?: OrderPrintDocumentType;
  onClose: () => void;
  onPrintSingle?: (order: Order) => void;
}

/**
 * Bulk Print Modal — delegates 100% to SharedPrintModal so Half Invoices (2 per A4),
 * Packing Slips, and Shipping Labels render sequentially from ONE shared print engine.
 */
export const BatchInvoiceModal: React.FC<BatchInvoiceModalProps> = ({
  orders,
  settings,
  initialDocumentType = 'half_invoice',
  onClose,
}) => {
  if (orders.length === 0) return null;

  return (
    <SharedPrintModal
      isOpen={orders.length > 0}
      initialDocumentType={initialDocumentType}
      orders={orders}
      settings={settings}
      allowTypeSwitch={true}
      onClose={onClose}
    />
  );
};
