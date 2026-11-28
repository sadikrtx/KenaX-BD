import React from 'react';
import {
  InventoryWorkspace,
  type InventoryWorkspaceProps,
} from './inventory/InventoryWorkspace';

export type { StockAdjustmentPayload } from './inventory/AdjustStockDrawer';

export const AdminInventory: React.FC<InventoryWorkspaceProps> = (props) => {
  return <InventoryWorkspace {...props} />;
};
