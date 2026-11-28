import type {
  Product,
  SourcingLocation,
  Supplier,
  UserRole,
} from '../types/index.ts';
import { hasPermission } from '../lib/permissions.ts';

export interface UnifiedSupplierDropdownOption {
  id: string;
  name: string;
  sourceType: 'dropshipping' | 'wholesaler';
  typeLabelBn: string;
  phone?: string;
  websiteUrl?: string;
  isInactive?: boolean;
}

/**
 * Validates and normalizes an optional external HTTP/HTTPS URL.
 * Rejects dangerous protocols such as javascript:, data:, vbscript:, file:.
 */
export function parseSafeHttpUrl(raw?: string | null): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (/\s/.test(trimmed)) return null;

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  if (hasScheme && !/^https?:\/\//i.test(trimmed)) {
    return null;
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname || '';
    if (!host || (!host.includes('.') && host !== 'localhost')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isValidOptionalHttpUrl(raw?: string | null): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return true;
  return parseSafeHttpUrl(trimmed) !== null;
}

export function getSafeExternalHref(raw?: string | null): string {
  return parseSafeHttpUrl(raw) || '';
}

/**
 * Generates an official https://wa.me/... chat URL from a local BD or international phone/WhatsApp number.
 */
export function buildWhatsAppChatUrl(rawNumber?: string | null): string {
  const digits = String(rawNumber || '').replace(/[^0-9]/g, '');
  if (!digits || digits.length < 7) return '';
  if (digits.startsWith('0') && digits.length === 11) {
    return `https://wa.me/88${digits}`;
  }
  if (digits.startsWith('00')) {
    return `https://wa.me/${digits.slice(2)}`;
  }
  return `https://wa.me/${digits}`;
}

/**
 * Checks whether the current staff/admin user is allowed to view/manage
 * supplier names and source product links on products.
 * Strictly requires BOTH products.view AND suppliers.view permissions.
 */
export function canViewProductSupplierInfo(
  role: UserRole | undefined | null,
  staffPermissions: ReadonlyArray<string> | undefined | null,
  musePermissions?: Record<string, boolean> | null
): boolean {
  if (musePermissions) {
    return Boolean(musePermissions.viewProducts && musePermissions.viewSuppliers);
  }
  if (!role) return false;
  const perms = Array.isArray(staffPermissions) ? staffPermissions : [];
  return (
    hasPermission(role, perms, 'products.view') &&
    hasPermission(role, perms, 'suppliers.view')
  );
}

/**
 * List of strictly admin/staff-only product fields that MUST NEVER be exposed
 * on the public storefront, customer views, or unauthenticated public API responses.
 */
export const PRIVATE_PRODUCT_SUPPLIER_FIELDS = [
  'supplierId',
  'supplierName',
  'supplierProductUrl',
  'supplierUrl',
  'supplierSku',
  'sourcingLocationId',
  'sourcingAddress',
  'sourcingPhone',
  'sourcingVendorName',
  'sourcingMemo',
  'lastSupplierId',
  'lastSupplierName',
  'costPrice',
] as const;

export function stripPrivateProductSupplierFields(product: Product): Product {
  if (!product || typeof product !== 'object') return product;
  const sanitized = { ...product } as Record<string, unknown>;
  for (const key of PRIVATE_PRODUCT_SUPPLIER_FIELDS) {
    if (key in sanitized) {
      delete sanitized[key];
    }
  }
  return sanitized as Product;
}

export function stripPrivateProductSupplierFieldsList(
  products: ReadonlyArray<Product>
): Product[] {
  if (!Array.isArray(products)) return [];
  return products.map(stripPrivateProductSupplierFields);
}

/**
 * Combines Suppliers (ড্রপশিপিং) and SourcingLocations (পাইকার) into a single deduplicated dropdown list.
 */
export function buildUnifiedSupplierDropdownOptions(
  suppliers: ReadonlyArray<Supplier> = [],
  sourcingLocations: ReadonlyArray<SourcingLocation> = [],
  includeInactive = false
): UnifiedSupplierDropdownOption[] {
  const options: UnifiedSupplierDropdownOption[] = [];
  const seenIds = new Set<string>();

  for (const s of suppliers || []) {
    if (!s || !s.id) continue;
    const isInactive = s.status === 'inactive';
    if (isInactive && !includeInactive) continue;
    if (seenIds.has(s.id)) continue;
    seenIds.add(s.id);
    options.push({
      id: s.id,
      name: s.name || 'সাপ্লায়ার',
      sourceType: 'dropshipping',
      typeLabelBn: 'ড্রপশিপিং',
      phone: s.whatsapp || s.personalPhone || s.managerPhone || s.ceoPhone,
      websiteUrl: s.websiteUrl,
      isInactive,
    });
  }

  for (const loc of sourcingLocations || []) {
    if (!loc || !loc.id || loc.id === 'own-stock') continue;
    const isInactive = loc.status === 'inactive';
    if (isInactive && !includeInactive) continue;
    if (seenIds.has(loc.id)) continue;
    seenIds.add(loc.id);
    options.push({
      id: loc.id,
      name: loc.vendorName || loc.marketName || 'পাইকার',
      sourceType: 'wholesaler',
      typeLabelBn: 'পাইকার',
      phone: loc.phone || loc.secondaryPhone,
      websiteUrl: loc.websiteUrl,
      isInactive,
    });
  }

  return options.sort((a, b) => a.name.localeCompare(b.name, 'bn'));
}

export interface ResolvedProductSupplier {
  supplierId: string;
  supplierName: string;
  supplierProductUrl: string;
  canNavigateToSupplier: boolean;
}

/**
 * Resolves a product's assigned supplier and source product URL cleanly across
 * modern (supplierId / supplierProductUrl) and legacy (supplierName / supplierUrl / sourcingLocationId / sourcingVendorName) fields.
 */
export function resolveProductAssignedSupplier(
  product: Partial<Product> | null | undefined,
  suppliers: ReadonlyArray<Supplier> = [],
  sourcingLocations: ReadonlyArray<SourcingLocation> = []
): ResolvedProductSupplier {
  if (!product) {
    return {
      supplierId: '',
      supplierName: '',
      supplierProductUrl: '',
      canNavigateToSupplier: false,
    };
  }

  const options = buildUnifiedSupplierDropdownOptions(suppliers, sourcingLocations, true);
  const rawId = String(product.supplierId || product.sourcingLocationId || '').trim();
  const rawName = String(product.supplierName || product.sourcingVendorName || '').trim();
  const rawUrl = String(product.supplierProductUrl || product.supplierUrl || '').trim();
  const safeUrl = getSafeExternalHref(rawUrl) || rawUrl;

  let matchedOption = rawId ? options.find((o) => o.id === rawId) : undefined;
  if (!matchedOption && rawName) {
    const lowerName = rawName.toLowerCase();
    matchedOption = options.find((o) => o.name.trim().toLowerCase() === lowerName);
  }

  return {
    supplierId: matchedOption?.id || rawId,
    supplierName: matchedOption?.name || rawName,
    supplierProductUrl: safeUrl,
    canNavigateToSupplier: Boolean(matchedOption?.id),
  };
}

export function doesProductMatchSupplierFilter(
  product: Product,
  filterValue: string,
  suppliers: ReadonlyArray<Supplier> = [],
  sourcingLocations: ReadonlyArray<SourcingLocation> = []
): boolean {
  if (!filterValue || filterValue === 'all') return true;

  const resolved = resolveProductAssignedSupplier(product, suppliers, sourcingLocations);

  if (filterValue === '__unsourced__') {
    return !resolved.supplierId && !resolved.supplierName;
  }

  if (resolved.supplierId && resolved.supplierId === filterValue) {
    return true;
  }

  const options = buildUnifiedSupplierDropdownOptions(suppliers, sourcingLocations, true);
  const target = options.find((o) => o.id === filterValue);
  if (target && resolved.supplierName) {
    return resolved.supplierName.trim().toLowerCase() === target.name.trim().toLowerCase();
  }

  return false;
}
