export interface SavedCalculationEntry {
  id: string;
  name: string;
  createdAt: string;
  sellingPrice: number;
  totalCost: number;
  marginPercent: number;
  inputsSnapshot: {
    basePurchasePrice: string;
    transportImportCost: string;
    packagingCost: string;
    deliverySubsidy: string;
    codFee: string;
    otherOpsCost: string;
    adCostMode: 'direct' | 'helper';
    directAdCost: string;
    adsManagerCpo: string;
    deliverySuccessRate: string;
    returnReserve: string;
    targetMarginPercent: number;
    competitorPrice: string;
    discountPercent: string;
    isFinalPriceManual: boolean;
    manualFinalPrice: string;
  };
}

const STORAGE_KEY = 'kenax_saved_price_calculations_v1';
let memoryFallback: SavedCalculationEntry[] = [];

export function loadSavedCalculations(): SavedCalculationEntry[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          memoryFallback = parsed;
          return parsed;
        }
      }
    }
  } catch {
    // ignore storage read errors
  }
  return memoryFallback;
}

export function persistSavedCalculations(entries: SavedCalculationEntry[]): SavedCalculationEntry[] {
  const clean = entries.slice(0, 50);
  memoryFallback = clean;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // ignore storage write errors
  }
  return clean;
}

export function addSavedCalculationEntry(
  entry: Omit<SavedCalculationEntry, 'id' | 'createdAt'>
): SavedCalculationEntry[] {
  const existing = loadSavedCalculations();
  const next: SavedCalculationEntry = {
    ...entry,
    id: `calc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
  };
  return persistSavedCalculations([next, ...existing]);
}

export function removeSavedCalculationEntry(id: string): SavedCalculationEntry[] {
  const existing = loadSavedCalculations();
  return persistSavedCalculations(existing.filter((e) => e.id !== id));
}
