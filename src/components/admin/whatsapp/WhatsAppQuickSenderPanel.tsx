import React, { useMemo, useState } from 'react';
import {
  Send,
  AlertCircle,
  CheckCircle2,
  User,
  Phone,
  Smartphone,
  Search,
} from 'lucide-react';
import type {
  Order,
  StaffUser,
  WhatsAppEventType,
  WhatsAppSettings,
} from '../../../types';
import {
  DEFAULT_WHATSAPP_TEMPLATES,
  sendWhatsAppReply,
} from '../../../lib/whatsappService';
import {
  renderTemplateForOrderStrict,
  type ResolvedWhatsAppConnectionState,
} from '../../../lib/whatsappAutomationHelpers';
import { normalizeCanonicalStage } from '../../../utils/orderStatusMachine';
import { getTemplateTitleBn } from './WhatsAppTemplatesPanel';

interface WhatsAppQuickSenderPanelProps {
  orders: Order[];
  settings: WhatsAppSettings;
  connectionState: ResolvedWhatsAppConnectionState;
  currentStaff: StaffUser | null;
  canEdit: boolean;
  onRefresh: () => void;
}

export const WhatsAppQuickSenderPanel: React.FC<WhatsAppQuickSenderPanelProps> = ({
  orders,
  settings,
  connectionState,
  currentStaff,
  canEdit,
  onRefresh,
}) => {
  const [orderSearch, setOrderSearch] = useState('');

  const eligibleOrders = useMemo(
    () =>
      (orders || []).filter((o) => {
        const stage = normalizeCanonicalStage(o.orderStatus);
        return stage !== 'Returned' && stage !== 'Cancelled';
      }),
    [orders]
  );

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    if (!q) return eligibleOrders;
    return eligibleOrders.filter((o) => {
      const hay = [
        o.id,
        o.customerName,
        o.deliveryName,
        o.customerMobile,
        o.customerPhone,
        o.deliveryMobile,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [eligibleOrders, orderSearch]);

  const [selectedOrderId, setSelectedOrderId] = useState<string>(() => eligibleOrders[0]?.id || '');
  const [selectedTemplateId, setSelectedTemplateId] = useState<WhatsAppEventType>('order_placed');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  React.useEffect(() => {
    const pool = filteredOrders.length > 0 ? filteredOrders : eligibleOrders;
    if (pool.length > 0 && (!selectedOrderId || !pool.some((o) => o.id === selectedOrderId))) {
      setSelectedOrderId(pool[0].id);
    }
  }, [filteredOrders, eligibleOrders, selectedOrderId]);

  const selectedOrder = useMemo(() => {
    const pool = filteredOrders.length > 0 ? filteredOrders : eligibleOrders;
    if (pool.length === 0) return null;
    return pool.find((o) => o.id === selectedOrderId) || pool[0];
  }, [filteredOrders, eligibleOrders, selectedOrderId]);

  const allTemplates = useMemo(() => {
    return (Object.keys(DEFAULT_WHATSAPP_TEMPLATES) as WhatsAppEventType[]).map((k) => ({
      ...DEFAULT_WHATSAPP_TEMPLATES[k],
      ...(settings.templates?.[k] || {}),
      id: k,
    }));
  }, [settings.templates]);

  const activeTemplate = useMemo(
    () => allTemplates.find((t) => t.id === selectedTemplateId) || allTemplates[0],
    [allTemplates, selectedTemplateId]
  );

  const strictRender = useMemo(
    () =>
      renderTemplateForOrderStrict(activeTemplate?.message || '', selectedOrder, {
        siteName: settings.senderName || 'KenaX BD',
        helpline: '+8801719143897',
      }),
    [activeTemplate?.message, selectedOrder, settings.senderName]
  );

  const itemsSummary = useMemo(() => {
    if (!selectedOrder?.items?.length) return '';
    return selectedOrder.items
      .map((it) => `${it.name || 'পণ্য'} × ${it.quantity || 1}`)
      .join(', ');
  }, [selectedOrder]);

  const handleDispatch = async () => {
    if (!canEdit || !selectedOrder || !strictRender.canSend || sending) return;
    if (!connectionState.isMetaCloudActive) {
      setError('WhatsApp টোকেন যাচাই করা হয়নি — মেসেজ পাঠানো যাবে না');
      return;
    }

    setSending(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await sendWhatsAppReply({
        to: strictRender.customerPhone,
        text: strictRender.renderedText,
        orderId: selectedOrder.id,
        templateId: activeTemplate.id,
        deliveryMode: 'cloud_api',
        staffMember: currentStaff?.name || 'Admin',
        staffId: currentStaff?.id,
        staffRole: currentStaff?.role,
      });

      if (!res.success) {
        setError(res.error || 'মেসেজ পাঠানো যায়নি');
        return;
      }

      setSuccessMsg(`অর্ডার #${selectedOrder.id} এর মেসেজ WhatsApp-এ পাঠানো হয়েছে`);
      onRefresh();
    } catch {
      setError('নেটওয়ার্ক সমস্যার কারণে মেসেজ পাঠানো যায়নি');
    } finally {
      setSending(false);
    }
  };

  if (eligibleOrders.length === 0) {
    return (
      <div className="bg-slate-50/60 dark:bg-slate-900/40 rounded-xl border border-slate-200/80 dark:border-slate-800 p-6 text-center text-xs text-slate-500">
        পাঠানোর উপযোগী কোনো অর্ডার নেই
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
      {/* Left: Order search & selector + details */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 p-4 space-y-3.5">
        {!connectionState.isMetaCloudActive && (
          <div
            data-testid="quick-sender-unverified-notice"
            className="px-3 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>WhatsApp টোকেন যাচাই করা হয়নি — মেসেজ পাঠানো যাবে না</span>
          </div>
        )}

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            অর্ডার খুঁজুন
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={orderSearch}
              onChange={(e) => setOrderSearch(e.target.value)}
              placeholder="নাম, ফোন বা অর্ডার আইডি..."
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F766E]"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            অর্ডার
          </label>
          <select
            value={selectedOrder?.id || ''}
            onChange={(e) => {
              setSelectedOrderId(e.target.value);
              setError(null);
              setSuccessMsg(null);
            }}
            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F766E]"
          >
            {(filteredOrders.length > 0 ? filteredOrders : eligibleOrders).map((o) => (
              <option key={o.id} value={o.id}>
                #{o.id} — {o.customerName || o.deliveryName || 'নাম নেই'} (৳{o.totalAmount})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            টেমপ্লেট
          </label>
          <select
            value={selectedTemplateId}
            onChange={(e) => {
              setSelectedTemplateId(e.target.value as WhatsAppEventType);
              setError(null);
              setSuccessMsg(null);
            }}
            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F766E]"
          >
            {allTemplates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {getTemplateTitleBn(tpl)}
              </option>
            ))}
          </select>
        </div>

        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
              <User className="w-3.5 h-3.5 text-[#0F766E]" />
              কাস্টমার
            </span>
            <span className="font-bold text-slate-900 dark:text-white truncate">
              {strictRender.customerName || 'নাম নেই'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
              <Phone className="w-3.5 h-3.5 text-[#0F766E]" />
              ফোন নম্বর
            </span>
            <span
              className={`font-mono font-bold ${
                strictRender.hasCustomerPhone ? 'text-[#0F766E]' : 'text-rose-600'
              }`}
            >
              {strictRender.hasCustomerPhone ? strictRender.customerPhone : 'নম্বর নেই'}
            </span>
          </div>
          {itemsSummary && (
            <div className="flex items-start justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400 shrink-0">পণ্য</span>
              <span className="font-medium text-slate-800 dark:text-slate-200 text-right truncate">
                {itemsSummary}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800">
            <span className="text-slate-600 dark:text-slate-400">মোট</span>
            <span className="font-bold text-slate-900 dark:text-white tabular-nums">
              ৳{strictRender.totalAmount.toLocaleString('en-US')}
            </span>
          </div>
        </div>

        {(!strictRender.hasCustomerPhone || strictRender.missingVariables.length > 0) && (
          <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 space-y-1">
            <div className="flex items-center gap-1.5 font-bold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>অর্ডারে প্রয়োজনীয় তথ্য নেই</span>
            </div>
          </div>
        )}

        {error && (
          <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <button
          type="button"
          data-testid="whatsapp-quick-send-btn"
          onClick={() => void handleDispatch()}
          disabled={
            !canEdit ||
            !strictRender.canSend ||
            sending ||
            !connectionState.isMetaCloudActive
          }
          className="w-full h-10 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          <Send className="w-4 h-4" />
          <span>{sending ? 'পাঠানো হচ্ছে...' : 'WhatsApp-এ পাঠান'}</span>
        </button>
      </div>

      {/* Right: Filled Preview */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
            <Smartphone className="w-4 h-4 text-[#0F766E]" />
            অর্ডার #{selectedOrder?.id} প্রিভিউ
          </span>
          <span className="text-[11px] font-semibold text-slate-500">প্রিভিউ</span>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-[#ECE5DD] dark:bg-slate-950">
          <div className="px-3.5 py-2 bg-[#0F766E] text-white flex items-center justify-between text-xs font-bold">
            <span className="truncate">{strictRender.customerName || 'কাস্টমার'}</span>
            <span className="font-mono text-[11px] text-teal-100 shrink-0">
              {strictRender.customerPhone || '—'}
            </span>
          </div>
          <div className="p-3 min-h-[200px] max-h-[340px] overflow-y-auto">
            <div className="bg-white dark:bg-slate-900 rounded-xl rounded-tl-xs p-3 shadow-2xs text-xs text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
              {strictRender.renderedText}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
