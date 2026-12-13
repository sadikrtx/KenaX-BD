import React from 'react';
import type { Order, Product, SiteSettings } from '../../types/index.ts';
import { SharedPrintModal } from './SharedPrintModal.tsx';

interface InvoiceModalProps {
  order: Order | null;
  products?: Product[];
  settings: SiteSettings;
  onClose: () => void;
}

/**
 * Single-order Invoice Modal — delegates 100% to the ONE shared print system (SharedPrintModal).
 * Preserves existing prop signature used by AdminPortal, OrderTable, and AdminOverview.
 */
export const InvoiceModal: React.FC<InvoiceModalProps> = ({
  order,
  products,
  settings,
  onClose,
}) => {
  if (!order) return null;

  return (
    <SharedPrintModal
      isOpen={Boolean(order)}
      initialDocumentType="invoice"
      orders={[order]}
      products={products}
      settings={settings}
      allowTypeSwitch={true}
      onClose={onClose}
    />
  );
};
