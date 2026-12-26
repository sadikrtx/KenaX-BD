import type { OrderItem } from '../types/index.ts';

function normalizeAttributesKey(attrs?: Record<string, string>): string {
  if (!attrs || typeof attrs !== 'object') return '';
  return Object.entries(attrs)
    .filter(([, v]) => Boolean(v && String(v).trim()))
    .map(([k, v]) => `${k.trim().toLowerCase()}=${String(v).trim().toLowerCase()}`)
    .sort()
    .join('|');
}

function buildCartItemIdentity(item: Partial<OrderItem>): string {
  if (item.variantId && String(item.variantId).trim()) {
    return `id:${String(item.variantId).trim()}`;
  }
  const attrKey = normalizeAttributesKey(item.variantAttributes);
  if (attrKey) {
    return `attrs:${attrKey}`;
  }
  const normalizedVariant = (item.variant || '').replace(/\s+/g, '').toLowerCase();
  const normalizedColor = (item.selectedColor || '').replace(/\s+/g, '').toLowerCase();
  const normalizedSize = (item.selectedSize || '').replace(/\s+/g, '').toLowerCase();
  return `v:${normalizedVariant}__c:${normalizedColor}__s:${normalizedSize}`;
}

/**
 * Deduplicates and consolidates cart items by productId and normalized variant/attributes/color/size.
 * Ensures that adding the same product+variant increments quantity while distinct variants stay separate.
 */
export function sanitizeCart(items: OrderItem[]): OrderItem[] {
  if (!items || !Array.isArray(items)) return [];
  const map = new Map<string, OrderItem>();

  for (const item of items) {
    if (!item || !item.productId) continue;
    const key = `${item.productId}__${buildCartItemIdentity(item)}`;

    if (map.has(key)) {
      const existing = map.get(key)!;
      const newQty = existing.quantity + (item.quantity || 1);
      map.set(key, {
        ...existing,
        ...(item.sku || existing.sku ? { sku: String(item.sku || existing.sku).trim() } : {}),
        quantity: newQty,
        total: newQty * existing.price,
        productImage: item.productImage && !item.productImage.startsWith('media://') ? item.productImage : existing.productImage,
        selectedColor: item.selectedColor || existing.selectedColor,
        selectedColorImage: item.selectedColorImage || existing.selectedColorImage,
        selectedSize: item.selectedSize || existing.selectedSize,
        variant: item.variant || existing.variant,
        variantId: item.variantId || existing.variantId,
        variantAttributes: item.variantAttributes || existing.variantAttributes,
      });
    } else {
      map.set(key, {
        ...item,
        quantity: item.quantity || 1,
        total: (item.quantity || 1) * item.price,
      });
    }
  }

  return Array.from(map.values());
}

/**
 * Determines whether two order items represent the same product/variant choice.
 */
export function isSameCartItem(itemA: OrderItem, itemB: OrderItem): boolean {
  if (!itemA || !itemB) return false;
  if (itemA.productId !== itemB.productId) return false;

  if (itemA.variantId && itemB.variantId) {
    return itemA.variantId === itemB.variantId;
  }

  const attrsA = normalizeAttributesKey(itemA.variantAttributes);
  const attrsB = normalizeAttributesKey(itemB.variantAttributes);
  if (attrsA && attrsB) {
    return attrsA === attrsB;
  }

  const normToken = (s?: string) =>
    String(s || '')
      .trim()
      .toLowerCase()
      .replace(/\s*[·\/|]\s*/g, '·')
      .replace(/\s+/g, '');

  const vA = normToken(itemA.variant || [itemA.selectedColor, itemA.selectedSize].filter(Boolean).join('·'));
  const vB = normToken(itemB.variant || [itemB.selectedColor, itemB.selectedSize].filter(Boolean).join('·'));

  return vA === vB;
}
