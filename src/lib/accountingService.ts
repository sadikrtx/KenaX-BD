import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  getExpensesFromDB,
  getOtherProfitsFromDB,
  logActivityToDB,
} from './firebase.ts';
import { getEnvCollectionName } from '../utils/envHelper.ts';
import {
  isDemoOtherProfit,
  type AccountingActivity,
  type AccountingDistribution,
  type AccountingIncome,
  type AccountingInvestment,
  type AccountingPartner,
  type AccountingProfitRule,
  type AccountingSpend,
  type Order,
} from '../types/index.ts';
import {
  buildOrderLedgerSyncDocs,
  getDefaultBuiltInProfitRules,
} from '../utils/accountingEngine.ts';
import {
  mapLegacyExpenseToAccountingSpend,
  mapLegacyOtherProfitToAccountingIncome,
} from '../utils/accountingMerge.ts';

// ============================================================================
// SUPER-ADMIN ACCOUNTING FIRESTORE SERVICE
// Dedicated collections (100% separate from Costs & Expenses):
//   partners, investments, spends, incomes, profitRules, distributions, accountingActivities
// ============================================================================

export const ACCOUNTING_COLLECTIONS = {
  partners: 'partners',
  investments: 'investments',
  spends: 'spends',
  incomes: 'incomes',
  profitRules: 'profitRules',
  distributions: 'distributions',
  activities: 'accountingActivities',
} as const;

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
  };
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

export interface AccountingActor {
  staffName: string;
  staffEmail?: string;
  staffRole: string;
}

export function createAccountingId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// ============================================================================
// REAL-TIME SUBSCRIPTIONS (Super Admin Only)
// ============================================================================

function subscribeCollection<T>(
  collectionKey: string,
  onData: (items: T[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!auth?.currentUser) {
    onData([]);
    return () => {};
  }
  const colName = getEnvCollectionName(collectionKey);
  return onSnapshot(
    collection(db, colName),
    (snap) => {
      const items: T[] = snap.docs.map((d) => ({
        ...(d.data() as T),
        id: d.id,
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colName);
      } catch (e) {
        if (onError && e instanceof Error) onError(e);
      }
    }
  );
}

export function subscribeAccountingData(
  callbacks: {
    onPartners: (items: AccountingPartner[]) => void;
    onInvestments: (items: AccountingInvestment[]) => void;
    onSpends: (items: AccountingSpend[]) => void;
    onIncomes: (items: AccountingIncome[]) => void;
    onProfitRules: (items: AccountingProfitRule[]) => void;
    onDistributions: (items: AccountingDistribution[]) => void;
    onActivities: (items: AccountingActivity[]) => void;
    onError?: (err: Error) => void;
  },
  options?: { includeSuperAdminCollections?: boolean }
): Unsubscribe {
  const includeSuperAdminCollections = options?.includeSuperAdminCollections !== false;
  const unsubs: Unsubscribe[] = [];

  if (includeSuperAdminCollections) {
    unsubs.push(
      subscribeCollection<AccountingPartner>(
        ACCOUNTING_COLLECTIONS.partners,
        (list) =>
          callbacks.onPartners(
            list.sort((a, b) => (a.joinedDate || '').localeCompare(b.joinedDate || ''))
          ),
        callbacks.onError
      ),
      subscribeCollection<AccountingInvestment>(
        ACCOUNTING_COLLECTIONS.investments,
        (list) =>
          callbacks.onInvestments(
            list.sort(
              (a, b) =>
                (b.date || '').localeCompare(a.date || '') ||
                (b.createdAt || '').localeCompare(a.createdAt || '')
            )
          ),
        callbacks.onError
      ),
      subscribeCollection<AccountingProfitRule>(
        ACCOUNTING_COLLECTIONS.profitRules,
        callbacks.onProfitRules,
        callbacks.onError
      ),
      subscribeCollection<AccountingDistribution>(
        ACCOUNTING_COLLECTIONS.distributions,
        (list) =>
          callbacks.onDistributions(
            list.sort(
              (a, b) =>
                (b.date || '').localeCompare(a.date || '') ||
                (b.createdAt || '').localeCompare(a.createdAt || '')
            )
          ),
        callbacks.onError
      ),
      subscribeCollection<AccountingActivity>(
        ACCOUNTING_COLLECTIONS.activities,
        (list) =>
          callbacks.onActivities(
            list.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || '')).slice(0, 100)
          ),
        callbacks.onError
      )
    );
  }

  unsubs.push(
    subscribeCollection<AccountingSpend>(
      ACCOUNTING_COLLECTIONS.spends,
      (list) =>
        callbacks.onSpends(
          list.sort(
            (a, b) =>
              (b.date || '').localeCompare(a.date || '') ||
              (b.createdAt || '').localeCompare(a.createdAt || '')
          )
        ),
      callbacks.onError
    ),
    subscribeCollection<AccountingIncome>(
      ACCOUNTING_COLLECTIONS.incomes,
      (list) =>
        callbacks.onIncomes(
          list.sort(
            (a, b) =>
              (b.date || '').localeCompare(a.date || '') ||
              (b.createdAt || '').localeCompare(a.createdAt || '')
          )
        ),
      callbacks.onError
    )
  );

  return () => {
    for (const u of unsubs) u();
  };
}

// ============================================================================
// ACTIVITY TRAIL WRITER (Immutable append-only)
// ============================================================================

async function recordAccountingActivity(
  actor: AccountingActor,
  payload: Omit<AccountingActivity, 'id' | 'staffName' | 'staffEmail' | 'staffRole' | 'timestamp'>
): Promise<void> {
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.activities);
  const id = createAccountingId('act');
  const docData: AccountingActivity = stripUndefined({
    id,
    ...payload,
    summary: String(payload.summary || '').slice(0, 390),
    staffName: actor.staffName || 'Super Admin',
    staffEmail: actor.staffEmail || undefined,
    staffRole: actor.staffRole || 'super_admin',
    timestamp: new Date().toISOString(),
  });
  try {
    await setDoc(doc(db, colName, id), docData);
  } catch (err) {
    // Do not block primary mutation if activity write hiccups, but log structured error
    console.warn('[Accounting Activity Log Warning]:', err);
  }

  // Mirror money/accounting event into centralized Activity Logs
  try {
    const actionLabel =
      payload.action === 'delete'
        ? `Accounting ${payload.entityType} Deleted`
        : payload.action === 'edit'
        ? `Accounting ${payload.entityType} Updated`
        : payload.action === 'activate_rule'
        ? `Accounting ${payload.entityType} Activated`
        : payload.action === 'distribute'
        ? `Accounting ${payload.entityType} Distributed`
        : `Accounting ${payload.entityType} Created`;
    await logActivityToDB({
      staffName: actor.staffName || 'Super Admin',
      staffEmail: actor.staffEmail || undefined,
      staffRole: actor.staffRole || 'super_admin',
      action: actionLabel,
      module: 'Accounting',
      targetId: payload.entityId || id,
      entityType: 'money',
      entityId: payload.entityId || id,
      entityLabel: `Accounting · ${payload.entityType}`,
      source: 'admin',
      after: payload.amount !== undefined ? { amount: payload.amount, entity: payload.entityType } : undefined,
      details: docData.summary,
    });
  } catch (err) {
    console.warn('[Accounting -> ActivityLog Bridge Warning]:', err);
  }
}

// ============================================================================
// PARTNERS CRUD
// ============================================================================

export async function saveAccountingPartner(
  partner: AccountingPartner,
  isEdit: boolean,
  actor: AccountingActor
): Promise<void> {
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.partners);
  const path = `${colName}/${partner.id}`;
  const clean = stripUndefined({
    ...partner,
    name: partner.name.trim().slice(0, 120),
    phone: (partner.phone || '').trim().slice(0, 40),
    photoUrl: partner.photoUrl?.trim() ? partner.photoUrl.trim().slice(0, 990) : undefined,
    note: partner.note?.trim() ? partner.note.trim().slice(0, 990) : undefined,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.staffName,
  });
  try {
    await setDoc(doc(db, colName, partner.id), clean);
    await recordAccountingActivity(actor, {
      action: isEdit ? 'edit' : 'add',
      entityType: 'partner',
      entityId: partner.id,
      summary: isEdit
        ? `পার্টনার তথ্য সম্পাদনা: ${clean.name}`
        : `নতুন পার্টনার যোগ: ${clean.name}`,
    });
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteAccountingPartner(
  partner: AccountingPartner,
  actor: AccountingActor
): Promise<void> {
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.partners);
  const path = `${colName}/${partner.id}`;
  try {
    await deleteDoc(doc(db, colName, partner.id));
    await recordAccountingActivity(actor, {
      action: 'delete',
      entityType: 'partner',
      entityId: partner.id,
      summary: `পার্টনার মুছে ফেলা হয়েছে: ${partner.name}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// INVESTMENTS CRUD
// ============================================================================

export async function saveAccountingInvestment(
  investment: AccountingInvestment,
  isEdit: boolean,
  actor: AccountingActor
): Promise<void> {
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.investments);
  const path = `${colName}/${investment.id}`;
  const clean = stripUndefined({
    ...investment,
    partnerName: investment.partnerName.trim().slice(0, 120),
    note: investment.note?.trim() ? investment.note.trim().slice(0, 990) : undefined,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.staffName,
  });
  try {
    await setDoc(doc(db, colName, investment.id), clean);
    await recordAccountingActivity(actor, {
      action: isEdit ? 'edit' : 'add',
      entityType: 'investment',
      entityId: investment.id,
      amount: clean.amount,
      summary:
        clean.entryType === 'withdrawal'
          ? isEdit
            ? `মূলধন উত্তোলন সম্পাদনা: ${clean.partnerName}`
            : `মূলধন উত্তোলন / ফেরত: ${clean.partnerName}`
          : isEdit
          ? `ইনভেস্টমেন্ট সম্পাদনা: ${clean.partnerName}`
          : `নতুন ইনভেস্টমেন্ট: ${clean.partnerName}`,
    });
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteAccountingInvestment(
  investment: AccountingInvestment,
  actor: AccountingActor
): Promise<void> {
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.investments);
  const path = `${colName}/${investment.id}`;
  try {
    await deleteDoc(doc(db, colName, investment.id));
    await recordAccountingActivity(actor, {
      action: 'delete',
      entityType: 'investment',
      entityId: investment.id,
      amount: investment.amount,
      summary: `ইনভেস্টমেন্ট এন্ট্রি মুছে ফেলা হয়েছে: ${investment.partnerName}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// SPENDS CRUD
// ============================================================================

export async function saveAccountingSpend(
  spend: AccountingSpend,
  isEdit: boolean,
  actor: AccountingActor
): Promise<void> {
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.spends);
  const path = `${colName}/${spend.id}`;
  const clean = stripUndefined({
    ...spend,
    spenderName: spend.spenderName.trim().slice(0, 120),
    category: spend.category.trim().slice(0, 120),
    purpose: spend.purpose.trim().slice(0, 240),
    recipient: spend.recipient?.trim() ? spend.recipient.trim().slice(0, 140) : undefined,
    paymentMethod: spend.paymentMethod?.trim()
      ? spend.paymentMethod.trim().slice(0, 60)
      : undefined,
    reference: spend.reference?.trim() ? spend.reference.trim().slice(0, 140) : undefined,
    isRecurring: spend.isRecurring ? true : undefined,
    recurringPeriod: spend.isRecurring
      ? spend.recurringPeriod === 'weekly'
        ? 'weekly'
        : 'monthly'
      : undefined,
    receiptPhotoUrl: spend.receiptPhotoUrl?.trim() ? spend.receiptPhotoUrl.trim() : undefined,
    note: spend.note?.trim() ? spend.note.trim().slice(0, 990) : undefined,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.staffName,
  });
  try {
    await setDoc(doc(db, colName, spend.id), clean);
    await recordAccountingActivity(actor, {
      action: isEdit ? 'edit' : 'add',
      entityType: 'spend',
      entityId: spend.id,
      amount: clean.amount,
      summary: isEdit
        ? `স্পেন্ড সম্পাদনা (${clean.spenderName}): ${clean.purpose}`
        : `নতুন স্পেন্ড (${clean.spenderName}): ${clean.purpose}`,
    });
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteAccountingSpend(
  spend: AccountingSpend,
  actor: AccountingActor
): Promise<void> {
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.spends);
  const path = `${colName}/${spend.id}`;
  try {
    await deleteDoc(doc(db, colName, spend.id));
    await recordAccountingActivity(actor, {
      action: 'delete',
      entityType: 'spend',
      entityId: spend.id,
      amount: spend.amount,
      summary: `স্পেন্ড মুছে ফেলা হয়েছে (${spend.spenderName}): ${spend.purpose}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// INCOMES & ORDER-INCOME CORRECTION ADJUSTMENTS CRUD
// ============================================================================

export async function saveAccountingIncome(
  income: AccountingIncome,
  isEdit: boolean,
  actor: AccountingActor
): Promise<void> {
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.incomes);
  const path = `${colName}/${income.id}`;
  const clean = stripUndefined({
    ...income,
    sourceName: income.sourceName.trim().slice(0, 160),
    title: income.title?.trim() ? income.title.trim().slice(0, 200) : undefined,
    sourceOrigin: income.sourceOrigin?.trim() ? income.sourceOrigin.trim().slice(0, 160) : undefined,
    paymentMethod: income.paymentMethod?.trim()
      ? income.paymentMethod.trim().slice(0, 60)
      : undefined,
    reference: income.reference?.trim() ? income.reference.trim().slice(0, 140) : undefined,
    note: income.note?.trim() ? income.note.trim().slice(0, 990) : undefined,
    linkedOrderId: income.linkedOrderId?.trim() || undefined,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.staffName,
  });
  try {
    await setDoc(doc(db, colName, income.id), clean);
    const isOrderAdj = clean.entryKind === 'order_adjustment';
    await recordAccountingActivity(actor, {
      action: isEdit ? 'edit' : 'add',
      entityType: isOrderAdj ? 'order_adjustment' : 'income',
      entityId: income.id,
      amount: clean.amount,
      summary: isOrderAdj
        ? `অর্ডার #${clean.linkedOrderId} আয় সংশোধন: ${clean.note || ''}`
        : isEdit
        ? `ম্যানুয়াল ইনকাম সম্পাদনা: ${clean.title || clean.sourceName}`
        : `নতুন ম্যানুয়াল ইনকাম: ${clean.title || clean.sourceName}`,
    });
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteAccountingIncome(
  income: AccountingIncome,
  actor: AccountingActor
): Promise<void> {
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.incomes);
  const path = `${colName}/${income.id}`;
  try {
    await deleteDoc(doc(db, colName, income.id));
    const isOrderAdj = income.entryKind === 'order_adjustment';
    await recordAccountingActivity(actor, {
      action: 'delete',
      entityType: isOrderAdj ? 'order_adjustment' : 'income',
      entityId: income.id,
      amount: income.amount,
      summary: isOrderAdj
        ? `অর্ডার #${income.linkedOrderId} আয় সংশোধন মুছে ফেলা হয়েছে`
        : `ম্যানুয়াল ইনকাম মুছে ফেলা হয়েছে: ${income.sourceName}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// PROFIT RULES CRUD & ATOMIC ACTIVATION
// ============================================================================

export async function saveAccountingProfitRule(
  rule: AccountingProfitRule,
  isEdit: boolean,
  actor: AccountingActor
): Promise<void> {
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.profitRules);
  const path = `${colName}/${rule.id}`;
  const clean = stripUndefined({
    ...rule,
    name: rule.name.trim().slice(0, 120),
    updatedAt: new Date().toISOString(),
    updatedBy: actor.staffName,
  });
  try {
    await setDoc(doc(db, colName, rule.id), clean);
    await recordAccountingActivity(actor, {
      action: isEdit ? 'edit' : 'add',
      entityType: 'profit_rule',
      entityId: rule.id,
      summary: isEdit
        ? `লাভ ভাগের নিয়ম সম্পাদনা: ${clean.name}`
        : `নতুন লাভ ভাগের নিয়ম: ${clean.name}`,
    });
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function activateAccountingProfitRule(
  targetRuleId: string,
  allCurrentRules: AccountingProfitRule[],
  actor: AccountingActor
): Promise<void> {
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.profitRules);
  const nowISO = new Date().toISOString();
  const baseDefaults = getDefaultBuiltInProfitRules();
  const mergedMap = new Map<string, AccountingProfitRule>();
  for (const d of baseDefaults) mergedMap.set(d.id, d);
  for (const r of allCurrentRules) mergedMap.set(r.id, r);

  const batch = writeBatch(db);
  let targetName = targetRuleId;

  for (const rule of mergedMap.values()) {
    const willBeActive = rule.id === targetRuleId;
    if (willBeActive) targetName = rule.name;
    const clean = stripUndefined({
      ...rule,
      isActive: willBeActive,
      updatedAt: nowISO,
      updatedBy: actor.staffName,
    });
    batch.set(doc(db, colName, rule.id), clean);
  }

  try {
    await batch.commit();
    await recordAccountingActivity(actor, {
      action: 'activate_rule',
      entityType: 'profit_rule',
      entityId: targetRuleId,
      summary: `সক্রিয় লাভের নিয়ম পরিবর্তন: ${targetName}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${colName}/${targetRuleId}`);
  }
}

export async function deleteAccountingProfitRule(
  rule: AccountingProfitRule,
  actor: AccountingActor
): Promise<void> {
  if (rule.isBuiltIn) return;
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.profitRules);
  const path = `${colName}/${rule.id}`;
  try {
    await deleteDoc(doc(db, colName, rule.id));
    await recordAccountingActivity(actor, {
      action: 'delete',
      entityType: 'profit_rule',
      entityId: rule.id,
      summary: `কাস্টম লাভের নিয়ম মুছে ফেলা হয়েছে: ${rule.name}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// PROFIT DISTRIBUTIONS CRUD
// ============================================================================

export async function saveAccountingDistribution(
  dist: AccountingDistribution,
  actor: AccountingActor
): Promise<void> {
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.distributions);
  const path = `${colName}/${dist.id}`;
  const clean = stripUndefined({
    ...dist,
    note: dist.note?.trim() ? dist.note.trim().slice(0, 990) : undefined,
  });
  try {
    await setDoc(doc(db, colName, dist.id), clean);
    await recordAccountingActivity(actor, {
      action: 'distribute',
      entityType: 'distribution',
      entityId: dist.id,
      amount: clean.totalProfitPool,
      summary: `লাভ বণ্টন সংরক্ষিত (${clean.periodLabel} · ${clean.ruleName})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteAccountingDistribution(
  dist: AccountingDistribution,
  actor: AccountingActor
): Promise<void> {
  const colName = getEnvCollectionName(ACCOUNTING_COLLECTIONS.distributions);
  const path = `${colName}/${dist.id}`;
  try {
    await deleteDoc(doc(db, colName, dist.id));
    await recordAccountingActivity(actor, {
      action: 'delete',
      entityType: 'distribution',
      entityId: dist.id,
      amount: dist.totalProfitPool,
      summary: `লাভ বণ্টন রেকর্ড মুছে ফেলা হয়েছে (${dist.periodLabel})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// IDEMPOTENT LEGACY COST & EXPENSE -> ACCOUNTING MIGRATION
// Safely migrates any real legacy `expenses` / `other_profits` records once.
// ============================================================================

export async function migrateLegacyCostsToAccounting(
  actor: AccountingActor
): Promise<{ migratedSpends: number; migratedIncomes: number }> {
  if (!auth?.currentUser) {
    return { migratedSpends: 0, migratedIncomes: 0 };
  }

  try {
    const [legacyExpenses, legacyProfits, existingSpendsSnap, existingIncomesSnap] =
      await Promise.all([
        getExpensesFromDB().catch(() => []),
        getOtherProfitsFromDB().catch(() => []),
        getDocs(collection(db, getEnvCollectionName(ACCOUNTING_COLLECTIONS.spends))),
        getDocs(collection(db, getEnvCollectionName(ACCOUNTING_COLLECTIONS.incomes))),
      ]);

    const existingSpendIds = new Set(existingSpendsSnap.docs.map((d) => d.id));
    const existingIncomeIds = new Set(existingIncomesSnap.docs.map((d) => d.id));

    const spendsToWrite: AccountingSpend[] = [];
    for (const exp of legacyExpenses) {
      if (!exp || (exp as unknown as { isDemo?: boolean }).isDemo) continue;
      const mapped = mapLegacyExpenseToAccountingSpend(exp);
      if (mapped && !existingSpendIds.has(mapped.id)) {
        spendsToWrite.push(stripUndefined(mapped));
      }
    }

    const incomesToWrite: AccountingIncome[] = [];
    for (const prf of legacyProfits) {
      if (!prf || isDemoOtherProfit(prf)) continue;
      const mapped = mapLegacyOtherProfitToAccountingIncome(prf);
      if (mapped && !existingIncomeIds.has(mapped.id)) {
        incomesToWrite.push(stripUndefined(mapped));
      }
    }

    if (spendsToWrite.length === 0 && incomesToWrite.length === 0) {
      return { migratedSpends: 0, migratedIncomes: 0 };
    }

    const spendsCol = getEnvCollectionName(ACCOUNTING_COLLECTIONS.spends);
    const incomesCol = getEnvCollectionName(ACCOUNTING_COLLECTIONS.incomes);
    const batch = writeBatch(db);

    for (const sp of spendsToWrite) {
      batch.set(doc(db, spendsCol, sp.id), sp);
    }
    for (const inc of incomesToWrite) {
      batch.set(doc(db, incomesCol, inc.id), inc);
    }

    await batch.commit();

    await recordAccountingActivity(actor, {
      action: 'add',
      entityType: 'spend',
      entityId: 'legacy_costs_migration',
      summary: `খরচ ও ব্যয় থেকে মাইগ্রেশন সম্পন্ন: ${spendsToWrite.length}টি স্পেন্ড, ${incomesToWrite.length}টি আয়`,
    });

    return {
      migratedSpends: spendsToWrite.length,
      migratedIncomes: incomesToWrite.length,
    };
  } catch (err) {
    console.warn('[Accounting Legacy Costs Migration Skipped]:', err);
    return { migratedSpends: 0, migratedIncomes: 0 };
  }
}

// ============================================================================
// ORDER -> ACCOUNTING LEDGER AUTO-POSTING & ONE-TIME IDEMPOTENT BACKFILL
// - Confirming an order posts its total under "COD আদায় বাকি" (or prepaid method).
// - Collecting COD moves the collected amount into collected cash (zero double-counting).
// - Returning / Cancelling posts a matching reversal doc so net = ৳0.
// - Strictly skips test/incomplete orders and never fabricates records.
// ============================================================================

export async function syncSingleOrderToAccountingLedger(
  order: Order,
  actor: AccountingActor
): Promise<{ writtenCount: number }> {
  if (!auth?.currentUser || !order?.id) {
    return { writtenCount: 0 };
  }

  try {
    const incomesCol = getEnvCollectionName(ACCOUNTING_COLLECTIONS.incomes);
    const snap = await getDocs(
      query(collection(db, incomesCol), where('linkedOrderId', '==', order.id))
    );
    const existingForOrder: AccountingIncome[] = snap.docs.map((d) => ({
      ...(d.data() as AccountingIncome),
      id: d.id,
    }));

    const docsToWrite = buildOrderLedgerSyncDocs({
      order,
      existingIncomes: existingForOrder,
      actorName: actor.staffName || 'System',
      actorEmail: actor.staffEmail,
    });

    if (docsToWrite.length === 0) {
      return { writtenCount: 0 };
    }

    const batch = writeBatch(db);
    for (const inc of docsToWrite) {
      const clean = stripUndefined({
        ...inc,
        note: inc.note?.trim() ? inc.note.trim().slice(0, 990) : undefined,
      });
      batch.set(doc(db, incomesCol, inc.id), clean);
    }
    await batch.commit();
    return { writtenCount: docsToWrite.length };
  } catch (err) {
    console.warn(`[Accounting Order Sync Skipped for #${order.id}]:`, err);
    return { writtenCount: 0 };
  }
}

export async function backfillOrdersToAccountingLedger(
  orders: Order[],
  existingIncomes: AccountingIncome[],
  actor: AccountingActor
): Promise<{ writtenDocs: number; syncedOrders: number }> {
  if (!auth?.currentUser || !Array.isArray(orders) || orders.length === 0) {
    return { writtenDocs: 0, syncedOrders: 0 };
  }

  try {
    const incomesCol = getEnvCollectionName(ACCOUNTING_COLLECTIONS.incomes);
    const uniqueOrders = new Map<string, Order>();
    for (const o of orders) {
      if (o?.id) uniqueOrders.set(o.id, o);
    }

    const workingIncomes = [...(existingIncomes || [])];
    const allDocsToWrite: AccountingIncome[] = [];
    let syncedOrders = 0;

    for (const order of uniqueOrders.values()) {
      const generated = buildOrderLedgerSyncDocs({
        order,
        existingIncomes: workingIncomes,
        actorName: actor.staffName || 'System',
        actorEmail: actor.staffEmail,
      });
      if (generated.length > 0) {
        syncedOrders += 1;
        for (const docItem of generated) {
          allDocsToWrite.push(docItem);
          workingIncomes.push(docItem);
        }
      }
    }

    if (allDocsToWrite.length === 0) {
      return { writtenDocs: 0, syncedOrders: 0 };
    }

    // Firestore writeBatch limit is 500 ops; chunk safely at 400
    for (let i = 0; i < allDocsToWrite.length; i += 400) {
      const chunk = allDocsToWrite.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const inc of chunk) {
        const clean = stripUndefined({
          ...inc,
          note: inc.note?.trim() ? inc.note.trim().slice(0, 990) : undefined,
        });
        batch.set(doc(db, incomesCol, inc.id), clean);
      }
      await batch.commit();
    }

    await recordAccountingActivity(actor, {
      action: 'add',
      entityType: 'income',
      entityId: 'orders_ledger_backfill',
      summary: `বিদ্যমান ${syncedOrders}টি অর্ডারের (${allDocsToWrite.length}টি এন্ট্রি) হিসাবখাতা ব্যাকফিল সম্পন্ন হয়েছে`,
    });

    return { writtenDocs: allDocsToWrite.length, syncedOrders };
  } catch (err) {
    console.warn('[Accounting Orders Backfill Skipped]:', err);
    return { writtenDocs: 0, syncedOrders: 0 };
  }
}

