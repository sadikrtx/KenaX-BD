import fs from 'fs';
import path from 'path';
import type { Order } from '../types/index.ts';
import { normalizeBDPhoneNumber } from '../utils/phoneUtils.ts';

const SERVER_STORE_DIR = path.join(process.cwd(), 'data');

function getOrdersFilePath(isEnvPreview?: boolean): string {
  return path.join(SERVER_STORE_DIR, isEnvPreview ? 'preview_server_orders.json' : 'server_orders.json');
}

export function getAllOrdersFromStore(isEnvPreview?: boolean): Order[] {
  try {
    if (!fs.existsSync(SERVER_STORE_DIR)) {
      fs.mkdirSync(SERVER_STORE_DIR, { recursive: true });
    }
    const filePath = getOrdersFilePath(isEnvPreview);
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, JSON.stringify([], null, 2), 'utf-8');
      return [];
    }
    const content = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) {
      return parsed;
    }
  } catch (err) {
    console.warn('[Server Orders] Error reading orders file:', err);
  }
  return [];
}

export function saveOrderToStore(order: Order, isEnvPreview?: boolean): Order {
  try {
    if (!fs.existsSync(SERVER_STORE_DIR)) {
      fs.mkdirSync(SERVER_STORE_DIR, { recursive: true });
    }
    const sanitizedOrder: Order = {
      ...order,
      customerMobile: normalizeBDPhoneNumber(order.customerMobile || (order as any).customerPhone || ''),
      deliveryMobile: normalizeBDPhoneNumber(order.deliveryMobile || order.customerMobile || ''),
      customerIp: order.customerIp || '103.145.118.24',
      ipStatus: order.ipStatus || 'Active',
    };
    const filePath = getOrdersFilePath(isEnvPreview);
    const current = getAllOrdersFromStore(isEnvPreview);
    const idx = current.findIndex((o) => o.id === order.id);
    if (idx >= 0) {
      current[idx] = { ...current[idx], ...sanitizedOrder, updatedAt: new Date().toISOString() };
    } else {
      current.unshift(sanitizedOrder);
    }
    fs.writeFileSync(filePath, JSON.stringify(current, null, 2), 'utf-8');
    return sanitizedOrder;
  } catch (err) {
    console.error('[Server Orders] Error writing orders file:', err);
  }
  return order;
}

export function updateOrderInStore(orderId: string, updates: Partial<Order>, isEnvPreview?: boolean): Order | null {
  try {
    const filePath = getOrdersFilePath(isEnvPreview);
    const current = getAllOrdersFromStore(isEnvPreview);
    const idx = current.findIndex((o) => o.id === orderId);
    if (idx >= 0) {
      const sanitizedUpdates: Partial<Order> = { ...updates };
      if (updates.customerMobile) {
        sanitizedUpdates.customerMobile = normalizeBDPhoneNumber(updates.customerMobile);
      }
      if (updates.deliveryMobile) {
        sanitizedUpdates.deliveryMobile = normalizeBDPhoneNumber(updates.deliveryMobile);
      }
      const updated = {
        ...current[idx],
        ...sanitizedUpdates,
        updatedAt: new Date().toISOString(),
      };
      current[idx] = updated;
      fs.writeFileSync(filePath, JSON.stringify(current, null, 2), 'utf-8');
      return updated;
    }
  } catch (err) {
    console.error('[Server Orders] Error updating orders file:', err);
  }
  return null;
}

export function deleteOrderFromStore(orderId: string, isEnvPreview?: boolean): boolean {
  try {
    const filePath = getOrdersFilePath(isEnvPreview);
    const current = getAllOrdersFromStore(isEnvPreview);
    const filtered = current.filter((o) => o.id !== orderId);
    fs.writeFileSync(filePath, JSON.stringify(filtered, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('[Server Orders] Error deleting order from store:', err);
    return false;
  }
}

export function getCustomerOrdersFromStore(identifier: string, isEnvPreview?: boolean): Order[] {
  if (!identifier) return [];
  const cleanId = identifier.trim().toLowerCase();
  const cleanPhone = identifier.replace(/\D/g, '');
  const allOrders = getAllOrdersFromStore(isEnvPreview);

  return allOrders.filter((o) => {
    if (!o) return false;
    if (o.id && o.id.toLowerCase() === cleanId) return true;
    if (o.customerId && o.customerId.toLowerCase() === cleanId) return true;
    if (o.customerEmail && o.customerEmail.toLowerCase() === cleanId) return true;
    if (cleanPhone.length >= 7) {
      const oPhone = (o.customerMobile || (o as any).customerPhone || '').replace(/\D/g, '');
      const dPhone = (o.deliveryMobile || '').replace(/\D/g, '');
      if (oPhone.includes(cleanPhone) || dPhone.includes(cleanPhone) || cleanPhone.includes(oPhone)) return true;
    }
    return false;
  });
}

export interface StaffOrderSeenState {
  markAllBefore: string | null;
  seenOrderIds: string[];
  updatedAt: string;
}

type StaffSeenMap = Record<string, StaffOrderSeenState>;

function getStaffSeenFilePath(isEnvPreview?: boolean): string {
  return path.join(
    SERVER_STORE_DIR,
    isEnvPreview ? 'preview_server_staff_order_seen.json' : 'server_staff_order_seen.json'
  );
}

function readAllStaffSeenMap(isEnvPreview?: boolean): StaffSeenMap {
  try {
    if (!fs.existsSync(SERVER_STORE_DIR)) {
      fs.mkdirSync(SERVER_STORE_DIR, { recursive: true });
    }
    const filePath = getStaffSeenFilePath(isEnvPreview);
    if (!fs.existsSync(filePath)) {
      return {};
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as StaffSeenMap;
    }
  } catch (err) {
    console.warn('[Server OrderSeen] Error reading seen file:', err);
  }
  return {};
}

function writeAllStaffSeenMap(map: StaffSeenMap, isEnvPreview?: boolean): void {
  try {
    if (!fs.existsSync(SERVER_STORE_DIR)) {
      fs.mkdirSync(SERVER_STORE_DIR, { recursive: true });
    }
    fs.writeFileSync(getStaffSeenFilePath(isEnvPreview), JSON.stringify(map, null, 2), 'utf-8');
  } catch (err) {
    console.error('[Server OrderSeen] Error writing seen file:', err);
  }
}

export function getStaffOrderSeenStateFromStore(
  staffId: string,
  isEnvPreview?: boolean
): StaffOrderSeenState {
  const cleanId = String(staffId || '').trim();
  const map = readAllStaffSeenMap(isEnvPreview);
  const entry = cleanId ? map[cleanId] : undefined;
  return {
    markAllBefore: typeof entry?.markAllBefore === 'string' ? entry.markAllBefore : null,
    seenOrderIds: Array.isArray(entry?.seenOrderIds)
      ? entry.seenOrderIds.filter((id) => typeof id === 'string' && id.trim().length > 0).slice(-600)
      : [],
    updatedAt: typeof entry?.updatedAt === 'string' ? entry.updatedAt : '',
  };
}

export function markOrderSeenInStore(
  staffId: string,
  orderId: string,
  isEnvPreview?: boolean
): StaffOrderSeenState {
  const cleanStaffId = String(staffId || '').trim();
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanStaffId || !cleanOrderId) {
    return getStaffOrderSeenStateFromStore(cleanStaffId, isEnvPreview);
  }
  const map = readAllStaffSeenMap(isEnvPreview);
  const current = getStaffOrderSeenStateFromStore(cleanStaffId, isEnvPreview);
  const nextIds = current.seenOrderIds.includes(cleanOrderId)
    ? current.seenOrderIds
    : [...current.seenOrderIds, cleanOrderId].slice(-600);
  const next: StaffOrderSeenState = {
    markAllBefore: current.markAllBefore,
    seenOrderIds: nextIds,
    updatedAt: new Date().toISOString(),
  };
  map[cleanStaffId] = next;
  writeAllStaffSeenMap(map, isEnvPreview);
  return next;
}

export function markAllOrdersSeenInStore(
  staffId: string,
  upToIso?: string,
  isEnvPreview?: boolean
): StaffOrderSeenState {
  const cleanStaffId = String(staffId || '').trim();
  if (!cleanStaffId) {
    return { markAllBefore: null, seenOrderIds: [], updatedAt: '' };
  }
  const map = readAllStaffSeenMap(isEnvPreview);
  const current = getStaffOrderSeenStateFromStore(cleanStaffId, isEnvPreview);
  const parsedUpTo = upToIso ? new Date(upToIso).getTime() : NaN;
  const parsedCurrent = current.markAllBefore ? new Date(current.markAllBefore).getTime() : 0;
  const targetMs = Math.max(
    Date.now(),
    Number.isFinite(parsedUpTo) ? parsedUpTo : 0,
    Number.isFinite(parsedCurrent) ? parsedCurrent : 0
  );
  const next: StaffOrderSeenState = {
    markAllBefore: new Date(targetMs).toISOString(),
    seenOrderIds: [],
    updatedAt: new Date().toISOString(),
  };
  map[cleanStaffId] = next;
  writeAllStaffSeenMap(map, isEnvPreview);
  return next;
}

