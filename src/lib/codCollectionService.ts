import type {
  AccountingIncome,
  CodCollectionEntry,
  Order,
  StaffUser,
  UserRole,
} from '../types/index.ts';
import {
  buildStaffAuthHeaders,
  logActivityToDB,
  updateOrderInDB,
} from './firebase.ts';
import { assertOrderLockOwnershipInDB } from './orderPresenceService.ts';
import { hasPermission } from './permissions.ts';
import {
  createAccountingId,
  saveAccountingIncome,
  syncSingleOrderToAccountingLedger,
  type AccountingActor,
} from './accountingService.ts';
import {
  buildCodCollectOrderPatch,
  buildCodReversalOrderPatch,
  getTodayDhakaKey,
  toDhakaDateKey,
  validateBulkCodCollect,
  validateCodReversal,
  validateSingleCodCollect,
} from '../utils/codCollectionEngine.ts';
import { formatTakaBn } from '../utils/formatters.ts';

// ============================================================================
// COD COLLECTION DATA LAYER & SERVER-VERIFIED EXECUTION SERVICE
// Enforces:
// 1. Permission gate (`payments.collect`, super_admin always allowed)
// 2. Delivered-only COD rule + no over-collect + mandatory partial/reversal reason
// 3. Server-side API verification (`/api/admin/cod/*`)
// 4. Append-only locked ledger on `orders/{orderId}` (never edits/deletes history)
// 5. Accounting link (`incomes/{id}` on collection date; negative reversal entry on reverse)
// 6. Mandatory Activity Log entry on every collect, partial, bulk, and reversal
// ============================================================================

export interface CodStaffContext {
  role: UserRole;
  staff?: StaffUser | null;
  effectivePermissions?: string[];
}

function resolveActor(ctx: CodStaffContext): {
  id?: string;
  name: string;
  email?: string;
  role: string;
  canCollect: boolean;
} {
  const perms = ctx.effectivePermissions ?? ctx.staff?.permissions;
  const canCollect = hasPermission(ctx.role, perms, 'payments.collect');
  return {
    id: ctx.staff?.id,
    name: ctx.staff?.name || ctx.staff?.email || String(ctx.role || 'Admin'),
    email: ctx.staff?.email,
    role: String(ctx.role || 'admin'),
    canCollect,
  };
}

function buildAccountingActor(actor: { name: string; email?: string; role: string }): AccountingActor {
  return {
    staffName: actor.name,
    staffEmail: actor.email,
    staffRole: actor.role,
  };
}

function createCodEntryId(prefix: 'codcol' | 'codrev'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function createCodBatchId(): string {
  const ymd = getTodayDhakaKey().replace(/-/g, '');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `CODB-${ymd}-${rand}`;
}

async function callServerCodEndpoint<T>(
  endpoint: string,
  payload: Record<string, any>
): Promise<{ ok: true; data: T } | { ok: false; status: number; errorBn: string }> {
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        status: res.status,
        errorBn: 'সার্ভার যাচাইকরণ ব্যর্থ হয়েছে। পুনরায় চেষ্টা করুন।',
      };
    }
    const body = await res.json();
    if (!res.ok || body?.ok === false) {
      return {
        ok: false,
        status: res.status,
        errorBn:
          body?.errorBn ||
          body?.error ||
          (res.status === 403
            ? 'আপনার COD টাকা আদায়ের অনুমতি নেই।'
            : 'সার্ভার এই অনুরোধটি গ্রহণ করেনি।'),
      };
    }
    return { ok: true, data: body as T };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      errorBn: err?.message || 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
    };
  }
}

export interface SingleCodCollectResult {
  orderId: string;
  entry: CodCollectionEntry;
  orderPatch: Partial<Order>;
  newCollectedAmount: number;
  newRemainingAmount: number;
  isPartial: boolean;
}

/**
 * Single COD Collection (Full or Partial).
 * Strictly refused if order is not Delivered, amount exceeds remaining,
 * partial lacks reason, or staff lacks `payments.collect`.
 */
export async function executeSingleCodCollect(params: {
  order: Order;
  amount: number;
  reason?: string;
  ctx: CodStaffContext;
  onOptimisticOrderUpdate?: (orderId: string, patch: Partial<Order>) => void;
}): Promise<SingleCodCollectResult> {
  const { order, amount, reason, ctx, onOptimisticOrderUpdate } = params;
  const actor = resolveActor(ctx);

  // 1. Client-side fast validation
  const check = validateSingleCodCollect({
    order,
    amount,
    reason,
    canCollect: actor.canCollect,
  });
  if (!check.ok || !check.normalizedAmount) {
    throw new Error(check.errorBn || 'COD আদায় অনুমোদিত নয়।');
  }

  // 1b. Enforce active order lock ownership at data layer before COD collection
  await assertOrderLockOwnershipInDB(order.id, actor.id);

  // 2. Server-side authoritative validation & canonical stamp
  const serverRes = await callServerCodEndpoint<{
    ok: true;
    entry: CodCollectionEntry;
    orderPatch: Partial<Order>;
    accountingIncome: AccountingIncome;
    newCollectedAmount: number;
    newRemainingAmount: number;
    isPartial: boolean;
  }>('/api/admin/cod/collect', {
    order,
    amount: check.normalizedAmount,
    reason: reason?.trim() || undefined,
  });

  if (serverRes.ok === false) {
    throw new Error(serverRes.errorBn);
  }

  const { entry, orderPatch, accountingIncome, newCollectedAmount, newRemainingAmount, isPartial } =
    serverRes.data;

  // 3. Persist append-only order update to Firestore
  await updateOrderInDB(order.id, orderPatch);
  onOptimisticOrderUpdate?.(order.id, orderPatch);

  // 4. Write Accounting Income entry dated on the collection date + settle COD pending offset
  const accActor = buildAccountingActor(actor);
  try {
    await saveAccountingIncome(accountingIncome, false, accActor);
  } catch (err) {
    console.warn('[COD Collection] Accounting income sync warning:', err);
  }
  await syncSingleOrderToAccountingLedger({ ...order, ...orderPatch }, accActor);

  // 5. Write Activity Audit Log
  await logActivityToDB({
    id: `act_cod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    staffId: actor.id || 'staff',
    staffName: actor.name,
    staffRole: actor.role,
    action: isPartial ? 'COD Partial Collected' : 'COD Payment Collected',
    module: 'Payments',
    entityType: 'money',
    targetId: order.id,
    orderId: order.id,
    details: [
      `অর্ডার #${order.id}`,
      `আদায়: ${formatTakaBn(entry.amount)}`,
      isPartial ? `আংশিক (বাকি: ${formatTakaBn(newRemainingAmount)})` : 'সম্পূর্ণ আদায়',
      entry.reason ? `কারণ: ${entry.reason}` : '',
      `এন্ট্রি: ${entry.id}`,
    ]
      .filter(Boolean)
      .join(' · '),
    timestamp: entry.collectedAt,
  });

  return {
    orderId: order.id,
    entry,
    orderPatch,
    newCollectedAmount,
    newRemainingAmount,
    isPartial,
  };
}

export interface BulkCodCollectResult {
  batchId: string;
  count: number;
  grandTotal: number;
  results: Array<{
    orderId: string;
    entry: CodCollectionEntry;
    orderPatch: Partial<Order>;
  }>;
}

/**
 * Bulk COD Collection for multiple Delivered COD orders in one batch.
 * Stamps every order with the same `batchId` + staff + collection timestamp.
 */
export async function executeBulkCodCollect(params: {
  orders: Order[];
  note?: string;
  ctx: CodStaffContext;
  onOptimisticOrderUpdate?: (orderId: string, patch: Partial<Order>) => void;
}): Promise<BulkCodCollectResult> {
  const { orders, note, ctx, onOptimisticOrderUpdate } = params;
  const actor = resolveActor(ctx);

  // 1. Client-side validation of entire batch
  const check = validateBulkCodCollect({
    orders,
    canCollect: actor.canCollect,
  });
  if (!check.ok) {
    throw new Error(check.errorBn || 'একসাথে আদায় অনুমোদিত নয়।');
  }

  // 1b. Enforce active order lock ownership on every order in batch
  for (const item of check.items) {
    await assertOrderLockOwnershipInDB(item.order.id, actor.id);
  }

  // 2. Server-side validation & batch stamp
  const serverRes = await callServerCodEndpoint<{
    ok: true;
    batchId: string;
    grandTotal: number;
    collectedAt: string;
    items: Array<{
      orderId: string;
      entry: CodCollectionEntry;
      orderPatch: Partial<Order>;
      accountingIncome: AccountingIncome;
    }>;
  }>('/api/admin/cod/bulk-collect', {
    orders: check.items.map((i) => i.order),
    note: note?.trim() || undefined,
  });

  if (serverRes.ok === false) {
    throw new Error(serverRes.errorBn);
  }

  const { batchId, grandTotal, collectedAt, items } = serverRes.data;
  const accActor = buildAccountingActor(actor);

  // 3. Commit every order patch + Accounting income entry + COD pending offset sync
  const ordersById = new Map(orders.map((o) => [o.id, o]));
  for (const item of items) {
    await updateOrderInDB(item.orderId, item.orderPatch);
    onOptimisticOrderUpdate?.(item.orderId, item.orderPatch);
    try {
      await saveAccountingIncome(item.accountingIncome, false, accActor);
    } catch (err) {
      console.warn(`[COD Bulk ${batchId}] Accounting sync warning for #${item.orderId}:`, err);
    }
    const baseOrder = ordersById.get(item.orderId);
    if (baseOrder) {
      await syncSingleOrderToAccountingLedger({ ...baseOrder, ...item.orderPatch }, accActor);
    }
  }

  // 4. Write single comprehensive batch Activity Log entry
  const orderIds = items.map((i) => i.orderId);
  await logActivityToDB({
    id: `act_codb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    staffId: actor.id || 'staff',
    staffName: actor.name,
    staffRole: actor.role,
    action: 'COD Bulk Collection',
    module: 'Payments',
    entityType: 'money',
    targetId: batchId,
    details: [
      `ব্যাচ: ${batchId}`,
      `অর্ডার সংখ্যা: ${items.length}`,
      `মোট আদায়: ${formatTakaBn(grandTotal)}`,
      `অর্ডারসমূহ: ${orderIds.join(', ')}`,
      note?.trim() ? `নোট: ${note.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    timestamp: collectedAt,
  });

  return {
    batchId,
    count: items.length,
    grandTotal,
    results: items.map((i) => ({
      orderId: i.orderId,
      entry: i.entry,
      orderPatch: i.orderPatch,
    })),
  };
}

export interface CodReversalResult {
  orderId: string;
  entry: CodCollectionEntry;
  orderPatch: Partial<Order>;
  newCollectedAmount: number;
  newRemainingAmount: number;
}

/**
 * Reverses a locked COD collection entry with a mandatory written reason.
 * Never edits or deletes the original entry — appends a `type: 'reverse'` entry
 * and writes a matching negative Accounting reversal entry.
 */
export async function executeCodReversal(params: {
  order: Order;
  entryId?: string;
  reason: string;
  ctx: CodStaffContext;
  onOptimisticOrderUpdate?: (orderId: string, patch: Partial<Order>) => void;
}): Promise<CodReversalResult> {
  const { order, entryId, reason, ctx, onOptimisticOrderUpdate } = params;
  const actor = resolveActor(ctx);

  // 1. Client-side validation
  const check = validateCodReversal({
    order,
    entryId,
    reason,
    canCollect: actor.canCollect,
  });
  if (!check.ok || !check.targetEntryId || !check.reverseAmount) {
    throw new Error(check.errorBn || 'আদায় বাতিল অনুমোদিত নয়।');
  }

  // 1b. Enforce active order lock ownership before reversing COD collection
  await assertOrderLockOwnershipInDB(order.id, actor.id);

  // 2. Server-side validation & canonical reversal stamp
  const serverRes = await callServerCodEndpoint<{
    ok: true;
    entry: CodCollectionEntry;
    orderPatch: Partial<Order>;
    accountingReversal: AccountingIncome;
    newCollectedAmount: number;
    newRemainingAmount: number;
  }>('/api/admin/cod/reverse', {
    order,
    entryId: check.targetEntryId,
    reason: reason.trim(),
  });

  if (serverRes.ok === false) {
    throw new Error(serverRes.errorBn);
  }

  const { entry, orderPatch, accountingReversal, newCollectedAmount, newRemainingAmount } =
    serverRes.data;

  // 3. Persist append-only reversal to Firestore order
  await updateOrderInDB(order.id, orderPatch);
  onOptimisticOrderUpdate?.(order.id, orderPatch);

  // 4. Write negative Accounting adjustment entry + restore COD pending offset
  const accActor = buildAccountingActor(actor);
  try {
    await saveAccountingIncome(accountingReversal, false, accActor);
  } catch (err) {
    console.warn('[COD Reversal] Accounting reversal sync warning:', err);
  }
  await syncSingleOrderToAccountingLedger({ ...order, ...orderPatch }, accActor);

  // 5. Write Activity Audit Log
  await logActivityToDB({
    id: `act_codrev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    staffId: actor.id || 'staff',
    staffName: actor.name,
    staffRole: actor.role,
    action: 'COD Collection Reversed',
    module: 'Payments',
    entityType: 'money',
    targetId: order.id,
    orderId: order.id,
    details: [
      `অর্ডার #${order.id}`,
      `বাতিলকৃত পরিমাণ: ${formatTakaBn(entry.amount)}`,
      `মূল এন্ট্রি: ${entry.reversedEntryId || '—'}`,
      `কারণ: ${entry.reason || reason.trim()}`,
      `বাকি: ${formatTakaBn(newRemainingAmount)}`,
    ].join(' · '),
    timestamp: entry.collectedAt,
  });

  return {
    orderId: order.id,
    entry,
    orderPatch,
    newCollectedAmount,
    newRemainingAmount,
  };
}

// Re-export helpers for server/test parity
export {
  buildCodCollectOrderPatch,
  buildCodReversalOrderPatch,
  createAccountingId,
  createCodBatchId,
  createCodEntryId,
  toDhakaDateKey,
};
