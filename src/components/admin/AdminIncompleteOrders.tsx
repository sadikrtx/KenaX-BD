import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  Phone,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { WhatsAppIcon as SiWhatsapp } from '../common/BrandSocialIcons';
import type {
  IncompleteOrderRecord,
  LandingPageRecord,
  Order,
  StaffUser,
  UserRole,
} from '../../types/index.ts';
import {
  getIncompleteStageLabelBn,
  isIncompleteOrderExpired,
  toBanglaDigits,
} from '../../lib/landingPageHelpers';
import { hasPermission } from '../../lib/permissions';
import { formatBanglaOrderDateTime } from '../../utils/orderStatusMachine';
import { formatDhakaDateTimeParts } from '../../utils/adminProductsHelpers';
import { normalizeBDPhoneNumber } from '../../utils/phoneUtils';
import { resolveOrderByAnyId } from '../../utils/orderIntegrityAudit';

export interface AdminIncompleteOrdersProps {
  incompleteOrders: IncompleteOrderRecord[];
  landingPages: LandingPageRecord[];
  orders?: Order[];
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  onConvertToOrder: (lead: IncompleteOrderRecord) => void;
  onRecoverLead?: (lead: IncompleteOrderRecord) => Promise<void> | void;
  onDeleteLead: (leadId: string) => Promise<void> | void;
  onOpenOrder?: (orderId: string) => void;
}

export const AdminIncompleteOrders: React.FC<AdminIncompleteOrdersProps> = ({
  incompleteOrders = [],
  landingPages = [],
  orders = [],
  currentRole,
  currentStaff,
  onConvertToOrder,
  onRecoverLead,
  onDeleteLead,
  onOpenOrder,
}) => {
  const canView = hasPermission(currentRole, currentStaff?.permissions, 'orders.view');
  const canCreateOrder =
    currentRole === 'super_admin' ||
    currentRole === 'admin' ||
    currentRole === 'manager' ||
    hasPermission(currentRole, currentStaff?.permissions, 'orders.create');

  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'abandoned' | 'recovered' | 'converted'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<IncompleteOrderRecord | null>(null);
  const [recoverTarget, setRecoverTarget] = useState<IncompleteOrderRecord | null>(null);
  const [isRecovering, setIsRecovering] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const activeLeads = useMemo(() => {
    return (incompleteOrders || [])
      .filter((entry) => !isIncompleteOrderExpired(entry))
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
  }, [incompleteOrders]);

  // Build filter chips: সব, স্টোর, plus each Landing Page represented
  const sourceChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; count: number }> = [
      { key: 'all', label: 'সব', count: activeLeads.length },
      {
        key: 'store',
        label: 'স্টোর',
        count: activeLeads.filter((l) => l.sourceType === 'store').length,
      },
    ];

    const pageMap = new Map<string, { label: string; count: number }>();
    for (const lp of landingPages) {
      pageMap.set(lp.id, { label: lp.name, count: 0 });
    }
    for (const lead of activeLeads) {
      if (lead.sourceType === 'landing_page') {
        const key = lead.landingPageId || lead.landingPageSlug || lead.landingPageName || 'lp';
        const prev = pageMap.get(key);
        if (prev) {
          prev.count += 1;
        } else {
          pageMap.set(key, {
            label: lead.landingPageName || lead.landingPageSlug || 'ল্যান্ডিং পেজ',
            count: 1,
          });
        }
      }
    }

    for (const [key, val] of pageMap.entries()) {
      if (val.count > 0 || landingPages.some((p) => p.id === key)) {
        chips.push({ key: `lp:${key}`, label: val.label, count: val.count });
      }
    }
    return chips;
  }, [activeLeads, landingPages]);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeLeads.filter((lead) => {
      if (sourceFilter === 'store' && lead.sourceType !== 'store') return false;
      if (sourceFilter.startsWith('lp:')) {
        const targetKey = sourceFilter.slice(3);
        const matchesId = lead.landingPageId === targetKey;
        const matchesSlug = lead.landingPageSlug === targetKey;
        const matchesName = lead.landingPageName === targetKey;
        if (!matchesId && !matchesSlug && !matchesName) return false;
      }

      if (statusFilter === 'abandoned' && lead.status !== 'abandoned') return false;
      if (statusFilter === 'recovered' && lead.status !== 'recovered') return false;
      if (
        statusFilter === 'converted' &&
        lead.status !== 'converted_later' &&
        lead.status !== 'converted_manual'
      ) {
        return false;
      }

      if (!q) return true;
      return (
        (lead.customerName || '').toLowerCase().includes(q) ||
        (lead.customerMobile || '').toLowerCase().includes(q) ||
        (lead.fullAddress || '').toLowerCase().includes(q) ||
        (lead.productName || '').toLowerCase().includes(q) ||
        (lead.landingPageName || '').toLowerCase().includes(q) ||
        (lead.customerIp || '').toLowerCase().includes(q)
      );
    });
  }, [activeLeads, sourceFilter, statusFilter, searchQuery]);

  const pendingCount = useMemo(
    () => activeLeads.filter((l) => l.status === 'abandoned').length,
    [activeLeads]
  );
  const autoConvertedCount = useMemo(
    () => activeLeads.filter((l) => l.status === 'converted_later').length,
    [activeLeads]
  );

  const handleConfirmRecover = async () => {
    if (!recoverTarget || !onRecoverLead) return;
    setIsRecovering(true);
    try {
      await Promise.resolve(onRecoverLead(recoverTarget));
      setRecoverTarget(null);
    } finally {
      setIsRecovering(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await Promise.resolve(onDeleteLead(deleteTarget.id));
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  if (!canView) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm font-bold text-slate-700">
        এই পেজটি দেখার অনুমতি আপনার নেই।
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Page Title & Quick Stats */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
          Incomplete Orders
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800">
            অপেক্ষমাণ: {toBanglaDigits(pendingCount)}
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-700">
            পরে অর্ডার করেছে: {toBanglaDigits(autoConvertedCount)}
          </span>
        </div>
      </div>

      {/* Filter Bar Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="নাম, মোবাইল, ঠিকানা, IP বা পণ্য দিয়ে খুঁজুন..."
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-xs sm:text-sm focus:border-[#0F766E] outline-none"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"
          >
            <option value="all">সব অবস্থা</option>
            <option value="abandoned">শুধু অপেক্ষমাণ</option>
            <option value="recovered">রিকভার হয়েছে</option>
            <option value="converted">অর্ডারে রূপান্তরিত / পরে অর্ডার করেছে</option>
          </select>
        </div>

        {/* Source Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {sourceChips.map((chip) => {
            const active = sourceFilter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => setSourceFilter(chip.key)}
                className={`h-8 px-3 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {chip.label} ({toBanglaDigits(chip.count)})
              </button>
            );
          })}
        </div>
      </div>

      {/* List / Table */}
      {filteredLeads.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <ClipboardList className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-700">কোনো অসম্পূর্ণ অর্ডার পাওয়া যায়নি</p>
        </div>
      ) : (
        <>
          {/* Mobile Cards (<768px) */}
          <div className="md:hidden space-y-3">
            {filteredLeads.map((lead) => {
              const cleanMob = normalizeBDPhoneNumber(lead.customerMobile || '');
              const waHref = cleanMob
                ? `https://wa.me/${cleanMob.startsWith('0') ? `88${cleanMob}` : cleanMob}?text=${encodeURIComponent(
                    `আসসালামু আলাইকুম${lead.customerName ? ` ${lead.customerName}` : ''}, আমাদের স্টোরে আপনার অসম্পূর্ণ অর্ডারটি সম্পন্ন করতে সহায়তা করতে পারি?`
                  )}`
                : '';

              return (
                <div key={lead.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-slate-900 truncate">
                        {lead.customerName || 'নাম দেওয়া হয়নি'}
                      </p>
                      <p className="text-xs font-mono text-slate-700 mt-0.5">
                        {lead.customerMobile || 'নম্বর নেই'}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10.5px] font-bold shrink-0">
                      {getIncompleteStageLabelBn(lead.progressStage)}
                    </span>
                  </div>

                  <div className="space-y-1 text-xs text-slate-600">
                    <p>
                      <span className="font-semibold text-slate-800">উৎস:</span>{' '}
                      {lead.sourceType === 'landing_page' ? lead.landingPageName : 'স্টোর'}
                      {lead.productName ? ` · ${lead.productName}` : ''}
                    </p>
                    <p>
                      <span className="font-semibold text-slate-800">ঠিকানা:</span>{' '}
                      {lead.fullAddress || 'ঠিকানা নেই'}
                    </p>
                    {(() => {
                      const dtParts = formatDhakaDateTimeParts(lead.updatedAt || lead.createdAt, true);
                      return (
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          <span className="font-semibold text-slate-700">{dtParts.date}</span>
                          {dtParts.time ? ` · ${dtParts.time}` : ''}
                          {lead.customerIp ? ` · IP: ${lead.customerIp}` : ''}
                        </p>
                      );
                    })()}
                  </div>

                  {(lead.status === 'converted_later' || lead.status === 'converted_manual') && (() => {
                    const resolvedOrder = lead.convertedOrderId
                      ? resolveOrderByAnyId(orders, lead.convertedOrderId)
                      : null;
                    const isLater = lead.status === 'converted_later';
                    if (resolvedOrder) {
                      return (
                        <div
                          className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
                            isLater
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-teal-50 border-teal-200 text-[#0F766E]'
                          }`}
                        >
                          <span>{isLater ? 'পরে অর্ডার করেছে' : 'অর্ডারে রূপান্তরিত'}</span>
                          {onOpenOrder ? (
                            <button
                              type="button"
                              onClick={() => onOpenOrder(resolvedOrder.id)}
                              className="inline-flex items-center gap-1 underline font-mono cursor-pointer"
                            >
                              <span>#{resolvedOrder.id}</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          ) : (
                            <span className="font-mono">#{resolvedOrder.id}</span>
                          )}
                        </div>
                      );
                    }
                    return (
                      <div className="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-xs font-bold text-amber-900 flex flex-wrap items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>অর্ডারটি পাওয়া যাচ্ছে না</span>
                        </span>
                        {lead.convertedOrderId && (
                          <span className="font-mono text-[11px] text-amber-800">
                            #{lead.convertedOrderId}
                          </span>
                        )}
                      </div>
                    );
                  })()}

                  {lead.status === 'recovered' && (
                    <div className="px-2.5 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>রিকভার হয়েছে</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                    {cleanMob && (
                      <a
                        href={`tel:${cleanMob}`}
                        className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 inline-flex items-center gap-1"
                      >
                        <Phone className="w-3.5 h-3.5 text-[#0F766E]" />
                        <span>কল করুন</span>
                      </a>
                    )}
                    {waHref && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-9 px-3 rounded-xl border border-emerald-200 bg-emerald-50 text-xs font-bold text-emerald-800 inline-flex items-center gap-1"
                      >
                        <SiWhatsapp className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    )}
                    {lead.status === 'abandoned' && onRecoverLead && (
                      <button
                        type="button"
                        onClick={() => setRecoverTarget(lead)}
                        className="h-9 px-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-amber-700" />
                        <span>রিকভার</span>
                      </button>
                    )}
                    {canCreateOrder && lead.status === 'abandoned' && (
                      <button
                        type="button"
                        onClick={() => onConvertToOrder(lead)}
                        className="flex-1 h-9 px-3 rounded-xl bg-[#0F766E] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <ShoppingCart className="w-3.5 h-3.5" />
                        <span>অর্ডারে রূপান্তর</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(lead)}
                      className="h-9 px-2.5 rounded-xl border border-rose-200 text-rose-600 text-xs font-bold cursor-pointer"
                      aria-label="মুছুন"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table (>=768px) */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-extrabold text-slate-600">
                  <th className="py-3 px-2.5 w-[104px] whitespace-nowrap">সময়</th>
                  <th className="py-3 px-4 whitespace-nowrap">নাম ও মোবাইল</th>
                  <th className="py-3 px-4 whitespace-nowrap">ঠিকানা</th>
                  <th className="py-3 px-4 whitespace-nowrap">পণ্য ও উৎস</th>
                  <th className="py-3 px-4 whitespace-nowrap">IP</th>
                  <th className="py-3 px-4 whitespace-nowrap">ধাপ / অবস্থা</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredLeads.map((lead) => {
                  const cleanMob = normalizeBDPhoneNumber(lead.customerMobile || '');
                  const dtParts = formatDhakaDateTimeParts(lead.updatedAt || lead.createdAt, true, {
                    includeYear: false,
                  });
                  const waHref = cleanMob
                    ? `https://wa.me/${cleanMob.startsWith('0') ? `88${cleanMob}` : cleanMob}?text=${encodeURIComponent(
                        `আসসালামু আলাইকুম${lead.customerName ? ` ${lead.customerName}` : ''}, আমাদের স্টোরে আপনার অসম্পূর্ণ অর্ডারটি সম্পন্ন করতে সহায়তা করতে পারি?`
                      )}`
                    : '';

                  return (
                    <tr key={lead.id} className="group kx-order-row">
                      <td
                        data-testid="incomplete-order-time-cell"
                        className="py-2.5 px-2.5 w-[104px] max-w-[108px] align-top tabular-nums"
                        title={formatBanglaOrderDateTime(lead.updatedAt || lead.createdAt, true)}
                      >
                        <div className="flex flex-col leading-tight">
                          <span className="text-[11px] font-bold text-slate-800 whitespace-nowrap">
                            {dtParts.date}
                          </span>
                          {dtParts.time && (
                            <span className="text-[10.5px] font-medium text-slate-500 mt-0.5 whitespace-nowrap">
                              {dtParts.time}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900">{lead.customerName || 'নাম দেওয়া হয়নি'}</p>
                        <p className="font-mono text-[11px] text-slate-600 mt-0.5">
                          {lead.customerMobile || 'নম্বর নেই'}
                        </p>
                      </td>
                      <td className="py-3 px-4 max-w-[220px]">
                        <p className="text-slate-700 line-clamp-2">{lead.fullAddress || 'ঠিকানা নেই'}</p>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-semibold text-slate-900">
                            {lead.productName || 'পণ্য নির্ধারিত নেই'}
                          </span>
                          <span className="inline-flex w-fit px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10.5px] font-bold">
                            {lead.sourceType === 'landing_page' ? lead.landingPageName : 'স্টোর'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-slate-600">
                        {lead.customerIp || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex flex-col gap-1">
                          <span className="inline-flex w-fit px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10.5px] font-bold">
                            {getIncompleteStageLabelBn(lead.progressStage)}
                          </span>
                          {(lead.status === 'converted_later' || lead.status === 'converted_manual') && (() => {
                            const resolvedOrder = lead.convertedOrderId
                              ? resolveOrderByAnyId(orders, lead.convertedOrderId)
                              : null;
                            const isLater = lead.status === 'converted_later';
                            if (resolvedOrder) {
                              return (
                                <button
                                  type="button"
                                  onClick={() => onOpenOrder?.(resolvedOrder.id)}
                                  className={`inline-flex w-fit items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-bold cursor-pointer hover:underline ${
                                    isLater
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                      : 'bg-teal-50 border-teal-200 text-[#0F766E]'
                                  }`}
                                >
                                  <span>{isLater ? 'পরে অর্ডার করেছে' : 'রূপান্তরিত'}</span>
                                  <span className="font-mono">#{resolvedOrder.id}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              );
                            }
                            return (
                              <div className="flex flex-col gap-0.5">
                                <span
                                  className="inline-flex w-fit items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-300 text-amber-900 text-[10.5px] font-bold"
                                  title="এই রূপান্তরিত অর্ডারটি অর্ডার তালিকায় নেই"
                                >
                                  <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                  <span>অর্ডারটি পাওয়া যাচ্ছে না</span>
                                  {lead.convertedOrderId && (
                                    <span className="font-mono">#{lead.convertedOrderId}</span>
                                  )}
                                </span>
                              </div>
                            );
                          })()}
                          {lead.status === 'recovered' && (
                            <span className="inline-flex w-fit items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 text-[10.5px] font-bold">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>রিকভার হয়েছে</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {cleanMob && (
                            <a
                              href={`tel:${cleanMob}`}
                              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-800 inline-flex items-center gap-1"
                            >
                              <Phone className="w-3.5 h-3.5 text-[#0F766E]" />
                              <span>কল</span>
                            </a>
                          )}
                          {waHref && (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-8 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-bold text-emerald-800 inline-flex items-center gap-1"
                            >
                              <SiWhatsapp className="w-3.5 h-3.5" />
                              <span>WhatsApp</span>
                            </a>
                          )}
                          {lead.status === 'abandoned' && onRecoverLead && (
                            <button
                              type="button"
                              onClick={() => setRecoverTarget(lead)}
                              className="h-8 px-2.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-amber-700" />
                              <span>রিকভার</span>
                            </button>
                          )}
                          {canCreateOrder && lead.status === 'abandoned' && (
                            <button
                              type="button"
                              onClick={() => onConvertToOrder(lead)}
                              className="h-8 px-3 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ShoppingCart className="w-3.5 h-3.5" />
                              <span>অর্ডারে রূপান্তর</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(lead)}
                            className="h-8 px-2 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                            aria-label="মুছুন"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Recover Lead Modal */}
      {recoverTarget && (() => {
        const cleanMob = normalizeBDPhoneNumber(recoverTarget.customerMobile || '');
        const waHref = cleanMob
          ? `https://wa.me/${cleanMob.startsWith('0') ? `88${cleanMob}` : cleanMob}?text=${encodeURIComponent(
              `আসসালামু আলাইকুম${recoverTarget.customerName ? ` ${recoverTarget.customerName}` : ''}, আমাদের স্টোরে আপনার অসম্পূর্ণ অর্ডারটি সম্পন্ন করতে সহায়তা করতে পারি?`
            )}`
          : '';
        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4 border border-slate-200 shadow-2xl">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-slate-900">লিড রিকভার করুন</h2>
                <button
                  type="button"
                  onClick={() => setRecoverTarget(null)}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  বন্ধ করুন
                </button>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1 text-xs">
                <p className="font-bold text-slate-900">{recoverTarget.customerName || 'নাম দেওয়া হয়নি'}</p>
                <p className="font-mono text-slate-700">{recoverTarget.customerMobile || 'নম্বর নেই'}</p>
                {recoverTarget.productName && (
                  <p className="text-slate-600">{recoverTarget.productName}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {cleanMob && (
                  <a
                    href={`tel:${cleanMob}`}
                    className="flex-1 h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 inline-flex items-center justify-center gap-1.5"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>কল করুন</span>
                  </a>
                )}
                {waHref && (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 h-9 px-3 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-emerald-800 inline-flex items-center justify-center gap-1.5"
                  >
                    <SiWhatsapp className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </a>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRecoverTarget(null)}
                  className="h-9 px-4 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={isRecovering}
                  onClick={handleConfirmRecover}
                  className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isRecovering ? 'সংরক্ষণ হচ্ছে...' : 'রিকভার হিসেবে চিহ্নিত করুন'}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4 border border-slate-200 shadow-2xl">
            <h2 className="text-base font-extrabold text-slate-900">লিড মুছে ফেলবেন?</h2>
            <p className="text-xs text-slate-600">
              "{deleteTarget.customerName || deleteTarget.customerMobile || 'অসম্পূর্ণ অর্ডার'}" তালিকা থেকে স্থায়ীভাবে মুছে যাবে।
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-4 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {isDeleting ? 'মুছে যাচ্ছে...' : 'হ্যাঁ, মুছুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminIncompleteOrders;
