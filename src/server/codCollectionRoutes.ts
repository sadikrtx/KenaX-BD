import type { Express, RequestHandler } from 'express';
import crypto from 'crypto';
import type { AccountingIncome, Order, UserRole } from '../types/index.ts';
import { hasPermission } from '../lib/permissions.ts';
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

export interface CodCollectionRouteDeps {
  requireAuthenticatedStaff: RequestHandler;
  resolveStaffPermissions: (verifiedStaff: any) => string[];
  appendActivityLog: (entry: Record<string, any>, isEnvPreview: boolean) => any;
  checkIsEnvPreview: (req: any) => boolean;
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

function genBatchId(todayYmd: string): string {
  const compact = todayYmd.replace(/-/g, '');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `CODB-${compact}-${suffix}`;
}

function buildCodAccountingIncome(params: {
  id: string;
  orderId: string;
  amount: number; // positive for collect, negative for reverse
  dateYmd: string;
  entryId: string;
  isReversal: boolean;
  reason?: string;
  batchId?: string;
  staffName: string;
  nowIso: string;
}): AccountingIncome {
  const {
    id,
    orderId,
    amount,
    dateYmd,
    entryId,
    isReversal,
    reason,
    batchId,
    staffName,
    nowIso,
  } = params;

  const noteParts = isReversal
    ? [
        `COD আদায় বাতিল (অর্ডার #${orderId})`,
        reason ? `কারণ: ${reason}` : 'সংশোধনী বাতিল',
      ]
    : [
        `COD টাকা আদায় (অর্ডার #${orderId})`,
        batchId ? `ব্যাচ: ${batchId}` : '',
        reason ? `কারণ: ${reason}` : '',
      ].filter(Boolean);

  return {
    id,
    entryKind: 'order_adjustment',
    sourceName: isReversal ? 'COD আদায় বাতিল' : 'COD আদায়',
    title: isReversal
      ? `COD আদায় বাতিল — #${orderId}`
      : `COD আদায় — #${orderId}`,
    sourceOrigin: 'COD Collection',
    paymentMethod: 'Cash',
    reference: entryId,
    amount,
    date: dateYmd,
    linkedOrderId: orderId,
    note: noteParts.join(' · ').slice(0, 990),
    createdBy: staffName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function mountCodCollectionRoutes(
  app: Express,
  deps: CodCollectionRouteDeps
): void {
  const {
    requireAuthenticatedStaff,
    resolveStaffPermissions,
    appendActivityLog,
    checkIsEnvPreview,
  } = deps;

  const checkCollectPermission = (req: any): {
    allowed: boolean;
    staff: { id?: string; name: string; email?: string; role: UserRole };
  } => {
    const verified = req.verifiedStaff || {};
    const role = (verified.role || 'moderator') as UserRole;
    const perms = resolveStaffPermissions(verified);
    const allowed = hasPermission(role, perms, 'payments.collect');
    return {
      allowed,
      staff: {
        id: verified.staffId || verified.id || undefined,
        name: verified.name || verified.email || String(role),
        email: verified.email || undefined,
        role,
      },
    };
  };

  // -------------------------------------------------------------------------
  // POST /api/admin/cod/collect — Single Order Full or Partial Collection
  // -------------------------------------------------------------------------
  app.post('/api/admin/cod/collect', requireAuthenticatedStaff, (req: any, res) => {
    try {
      const { allowed, staff } = checkCollectPermission(req);
      if (!allowed) {
        return res.status(403).json({
          ok: false,
          error: 'permission_denied',
          errorBn: 'আপনার COD টাকা আদায়ের অনুমতি নেই।',
        });
      }

      const body = req.body || {};
      const order = body.order as Order | undefined;
      const amount = Number(body.amount);
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

      const validation = validateSingleCodCollect({
        order,
        amount,
        reason,
        canCollect: true,
      });

      if (!validation.ok || !order || !validation.normalizedAmount) {
        return res.status(400).json({
          ok: false,
          error: 'validation_failed',
          errorBn: validation.errorBn || 'COD আদায় অনুমোদিত নয়।',
        });
      }

      const nowIso = new Date().toISOString();
      const todayYmd = toDhakaDateKey(nowIso) || getTodayDhakaKey();
      const entryId = genId('codcol');
      const accountingIncomeId = genId('accinc_cod');

      const {
        entry,
        orderPatch,
        newCollectedAmount,
        newRemainingAmount,
        newPaymentState,
      } = buildCodCollectOrderPatch({
        order,
        amount: validation.normalizedAmount,
        reason: reason || undefined,
        entryId,
        accountingIncomeId,
        collectedAtIso: nowIso,
        staff,
      });

      const accountingIncome = buildCodAccountingIncome({
        id: accountingIncomeId,
        orderId: order.id,
        amount: entry.amount,
        dateYmd: entry.collectedDateYmd || todayYmd,
        entryId: entry.id,
        isReversal: false,
        reason: entry.reason,
        staffName: staff.name,
        nowIso,
      });

      try {
        appendActivityLog(
          {
            id: genId('act_cod'),
            staffId: staff.id,
            staffName: staff.name,
            staffEmail: staff.email,
            staffRole: staff.role,
            action: validation.isPartial ? 'COD Partial Collected' : 'COD Payment Collected',
            module: 'Payments',
            targetId: order.id,
            orderId: order.id,
            entityType: 'money',
            entityId: entry.id,
            details: [
              `অর্ডার #${order.id}`,
              `আদায়: ${formatTakaBn(entry.amount)}`,
              validation.isPartial
                ? `আংশিক (বাকি: ${formatTakaBn(newRemainingAmount)})`
                : 'সম্পূর্ণ আদায়',
              entry.reason ? `কারণ: ${entry.reason}` : '',
            ]
              .filter(Boolean)
              .join(' · '),
            timestamp: nowIso,
          },
          checkIsEnvPreview(req)
        );
      } catch {}

      return res.json({
        ok: true,
        orderId: order.id,
        entry,
        orderPatch,
        accountingIncome,
        newCollectedAmount,
        newRemainingAmount,
        newPaymentState,
        isPartial: Boolean(validation.isPartial),
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: 'cod_collect_failed',
        errorBn: err?.message || 'COD টাকা আদায় সম্পন্ন করা যায়নি।',
      });
    }
  });

  // -------------------------------------------------------------------------
  // POST /api/admin/cod/bulk-collect — Bulk Delivered COD Collection
  // -------------------------------------------------------------------------
  app.post('/api/admin/cod/bulk-collect', requireAuthenticatedStaff, (req: any, res) => {
    try {
      const { allowed, staff } = checkCollectPermission(req);
      if (!allowed) {
        return res.status(403).json({
          ok: false,
          error: 'permission_denied',
          errorBn: 'আপনার COD টাকা আদায়ের অনুমতি নেই।',
        });
      }

      const body = req.body || {};
      const orders = Array.isArray(body.orders) ? (body.orders as Order[]) : [];
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 400) : '';

      const validation = validateBulkCodCollect({
        orders,
        canCollect: true,
      });

      if (!validation.ok) {
        return res.status(400).json({
          ok: false,
          error: 'validation_failed',
          errorBn: validation.errorBn || 'একসাথে আদায় অনুমোদিত নয়।',
        });
      }

      const nowIso = new Date().toISOString();
      const todayYmd = toDhakaDateKey(nowIso) || getTodayDhakaKey();
      const batchId = genBatchId(todayYmd);

      const results = validation.items.map((item) => {
        const entryId = genId('codcol');
        const accountingIncomeId = genId('accinc_cod');
        const built = buildCodCollectOrderPatch({
          order: item.order,
          amount: item.amount,
          reason: note || undefined,
          batchId,
          entryId,
          accountingIncomeId,
          collectedAtIso: nowIso,
          staff,
        });
        const accountingIncome = buildCodAccountingIncome({
          id: accountingIncomeId,
          orderId: item.order.id,
          amount: built.entry.amount,
          dateYmd: built.entry.collectedDateYmd || todayYmd,
          entryId: built.entry.id,
          isReversal: false,
          reason: note || undefined,
          batchId,
          staffName: staff.name,
          nowIso,
        });
        return {
          orderId: item.order.id,
          entry: built.entry,
          orderPatch: built.orderPatch,
          accountingIncome,
        };
      });

      try {
        appendActivityLog(
          {
            id: genId('act_codb'),
            staffId: staff.id,
            staffName: staff.name,
            staffEmail: staff.email,
            staffRole: staff.role,
            action: 'COD Bulk Collection',
            module: 'Payments',
            targetId: batchId,
            entityType: 'money',
            entityId: batchId,
            details: [
              `ব্যাচ: ${batchId}`,
              `অর্ডার: ${results.length}টি`,
              `মোট: ${formatTakaBn(validation.grandTotal)}`,
              `তালিকা: ${results.map((r) => r.orderId).join(', ')}`,
              note ? `নোট: ${note}` : '',
            ]
              .filter(Boolean)
              .join(' · '),
            timestamp: nowIso,
          },
          checkIsEnvPreview(req)
        );
      } catch {}

      return res.json({
        ok: true,
        batchId,
        grandTotal: validation.grandTotal,
        collectedAt: nowIso,
        items: results,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: 'cod_bulk_collect_failed',
        errorBn: err?.message || 'একসাথে COD আদায় সম্পন্ন করা যায়নি।',
      });
    }
  });

  // -------------------------------------------------------------------------
  // POST /api/admin/cod/reverse — Locked Entry Reversal (Mandatory Reason)
  // -------------------------------------------------------------------------
  app.post('/api/admin/cod/reverse', requireAuthenticatedStaff, (req: any, res) => {
    try {
      const { allowed, staff } = checkCollectPermission(req);
      if (!allowed) {
        return res.status(403).json({
          ok: false,
          error: 'permission_denied',
          errorBn: 'আপনার COD আদায় বাতিলের অনুমতি নেই।',
        });
      }

      const body = req.body || {};
      const order = body.order as Order | undefined;
      const entryId = typeof body.entryId === 'string' ? body.entryId.trim() : undefined;
      const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';

      const validation = validateCodReversal({
        order,
        entryId,
        reason,
        canCollect: true,
      });

      if (!validation.ok || !order || !validation.targetEntryId || !validation.reverseAmount) {
        return res.status(400).json({
          ok: false,
          error: 'validation_failed',
          errorBn: validation.errorBn || 'আদায় বাতিল অনুমোদিত নয়।',
        });
      }

      const nowIso = new Date().toISOString();
      const todayYmd = toDhakaDateKey(nowIso) || getTodayDhakaKey();
      const reversalEntryId = genId('codrev');
      const accountingIncomeId = genId('accinc_codrev');

      const {
        entry,
        orderPatch,
        newCollectedAmount,
        newRemainingAmount,
        newPaymentState,
      } = buildCodReversalOrderPatch({
        order,
        targetEntryId: validation.targetEntryId,
        reverseAmount: validation.reverseAmount,
        reason,
        reversalEntryId,
        accountingIncomeId,
        reversedAtIso: nowIso,
        staff,
      });

      const accountingReversal = buildCodAccountingIncome({
        id: accountingIncomeId,
        orderId: order.id,
        amount: -entry.amount,
        dateYmd: entry.collectedDateYmd || todayYmd,
        entryId: entry.id,
        isReversal: true,
        reason,
        staffName: staff.name,
        nowIso,
      });

      try {
        appendActivityLog(
          {
            id: genId('act_codrev'),
            staffId: staff.id,
            staffName: staff.name,
            staffEmail: staff.email,
            staffRole: staff.role,
            action: 'COD Collection Reversed',
            module: 'Payments',
            targetId: order.id,
            orderId: order.id,
            entityType: 'money',
            entityId: entry.id,
            details: [
              `অর্ডার #${order.id}`,
              `বাতিল: -${formatTakaBn(entry.amount)}`,
              `মূল এন্ট্রি: ${validation.targetEntryId}`,
              `কারণ: ${reason}`,
            ].join(' · '),
            timestamp: nowIso,
          },
          checkIsEnvPreview(req)
        );
      } catch {}

      return res.json({
        ok: true,
        orderId: order.id,
        entry,
        orderPatch,
        accountingReversal,
        newCollectedAmount,
        newRemainingAmount,
        newPaymentState,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: 'cod_reverse_failed',
        errorBn: err?.message || 'COD আদায় বাতিল সম্পন্ন করা যায়নি।',
      });
    }
  });
}
