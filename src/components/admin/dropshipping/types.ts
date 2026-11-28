import { Product, Supplier, SourcingLocation } from '../../../types';

export type { SourcingLocation };
export const OWN_STOCK_SOURCE_ID = 'own-stock';

export type UnifiedSourceType = 'wholesaler' | 'dropshipping' | 'in_house';

export type SourceKhataEntryType = 'purchase' | 'payment';

export interface SourceKhataEntry {
  id: string;
  sourceId: string;
  type: SourceKhataEntryType; // 'purchase' = কেনা, 'payment' = পরিশোধ
  date: string; // YYYY-MM-DD
  amount: number; // ৳
  memoNumber?: string; // for 'purchase' (কেনা)
  memoPhotoUrl?: string; // optional paper memo photo (media://productImageMedia/... or data URL)
  note?: string; // for 'payment' (পরিশোধ)
  createdAt: string;
}

export interface SourceKhataSummary {
  entries: SourceKhataEntry[];
  totalPurchased: number; // মোট কেনা
  totalPaid: number; // মোট পরিশোধ
  currentDue: number; // বর্তমান বাকি (কেনা − পরিশোধ)
  dueStandingDays: number | null; // T3: oldest uncovered কেনা entry age in days
  newestPurchaseDate: string | null; // T1: newest কেনা entry date
}

export interface ProductSourcePriceEntry {
  sourceId: string;
  sourceName: string;
  sourceType: UnifiedSourceType;
  typeLabelBn: string;
  costPrice: number;
  sellingPrice: number;
  profitPerUnit: number;
  marginPercent: number;
  isCheapest: boolean;
}

export interface ProductSourcingRow {
  product: Product;
  primarySourceId: string;
  primarySourceName: string;
  primarySourceType: UnifiedSourceType;
  primarySourceTypeLabelBn: string;
  unitCost: number;
  unitSelling: number;
  unitProfit: number;
  unitMarginPercent: number;
  unitsSold: number;
  ordersCount: number;
  totalCost: number;
  totalRevenue: number;
  totalProfit: number;
  profitMarginPercent: number;
  sourceOptions: ProductSourcePriceEntry[]; // T2: 2+ sources comparison when linked to multiple sources
  cheapestSourceId: string | null;
}

export interface UnifiedSourceItem {
  id: string;
  name: string;
  sourceType: UnifiedSourceType;
  typeLabelBn: 'পাইকার' | 'ড্রপশিপিং' | 'নিজস্ব স্টক';
  marketName?: string;
  address: string;
  phone: string;
  maskedPhone: string;
  secondaryPhone?: string;
  contactPerson?: string;
  email?: string;
  websiteUrl?: string;
  facebookUrl?: string;
  whatsapp?: string;
  whatsappUrl?: string;
  messengerUrl?: string;
  memo?: string;
  products: Product[];
  productRows: ProductSourcingRow[];
  productCount: number;
  ordersCount: number;
  unitsSold: number;
  totalCost: number;
  totalRevenue: number;
  totalProfit: number;
  profitMarginPercent: number;
  catalogTotalUnitCost: number;
  catalogTotalUnitSelling: number;
  catalogUnitMarginPercent: number;
  khata: SourceKhataSummary;
  lastPurchaseDate: string | null; // T1: শেষ কেনা date if stored/memo date or খাতা কেনা entry exists
  isCheapestForAnyProduct: boolean;
  cheapestProductNames: string[];
  rawSupplier?: Supplier;
  rawSourcingLocation?: SourcingLocation;
  isVirtualOwnStock?: boolean;
  updatedAt?: string;
}

export interface RestockProductRow {
  product: Product;
  currentStock: number;
  threshold: number;
  isOutOfStock: boolean;
  sourceId: string | null;
  sourceName: string; // or "সোর্স ঠিক নেই"
  hasValidSource: boolean;
}

export interface SourceChartBarItem {
  sourceId: string;
  sourceName: string;
  cost: number;
  revenue: number;
  profit: number;
}

export interface MonthlySourcingTrendItem {
  monthKey: string; // YYYY-MM
  monthLabelBn: string; // যেমন: নভেম্বর ২০২৬
  cost: number;
  revenue: number;
  profit: number;
}

export interface SourceShareSliceItem {
  sourceId: string;
  sourceName: string;
  revenue: number;
  sharePercent: number;
  color: string;
}

export interface UnifiedSuppliersComputation {
  // Runtime counts (Section 2)
  externalSuppliersCount: number;
  wholesalersCount: number;
  inHouseSourcesCount: number;
  sourcedProductsCount: number;
  unsourcedProductsCount: number;
  marketsCount: number;
  marketsList: string[];

  // Financial aggregates from real orders linked to sourced products
  totalOrdersCount: number;
  totalUnitsSold: number;
  totalCost: number;
  totalRevenue: number;
  totalProfit: number;
  overallMarginPercent: number;

  // Catalog unit aggregates for sourced products
  catalogTotalCost: number;
  catalogTotalSelling: number;
  catalogTotalProfit: number;
  catalogMarginPercent: number;

  // Total due across all source khatas
  totalKhataPurchased: number;
  totalKhataPaid: number;
  totalKhataDue: number;

  // Unified lists
  sources: UnifiedSourceItem[];
  productRows: ProductSourcingRow[];
  unsourcedProducts: Product[]; // Section 5: সোর্সিং তথ্য নেই
  restockProducts: RestockProductRow[]; // Section 6: আবার কিনতে হবে

  // Charts (Section 8: C1, C2, C3)
  chartBarsBySource: SourceChartBarItem[]; // C1
  monthlyTrend: MonthlySourcingTrendItem[]; // C2
  sourceShareSlices: SourceShareSliceItem[]; // C3 (non-empty ONLY when >= 2 sources have revenue > 0)

  // Latest real timestamp if available
  lastUpdatedAt: string | null;
}
