import React, { useMemo, useState } from 'react';
import {
  Send,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  User,
  Phone,
  Smartphone,
} from 'lucide-react';
import type {
  Order,
  StaffUser,
  WhatsAppEventType,
  WhatsAppSettings,
} from '../../../types';
import {
  DEFAULT_WHATSAPP_TEMPLATES,
  generateWhatsAppDirectLink,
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
  const eligibleOrders = useMemo(
    () =>
      (orders || []).filter((o) => {
        const stage = normalizeCanonicalStage(o.orderStatus);
        return stage !== 'Returned' && stage !== 'Cancelled';
      }),
    [orders]
  );

  const [selectedOrderId, setSelectedOrderId] = useState<string>(() => eligibleOrders[0]?.id || '');
  const [selectedTemplateId, setSelectedTemplateId] = useState<WhatsAppEventType>('order_placed');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  React.useEffect(() => {
    if (eligibleOrders.length > 0 && (!selectedOrderId || !eligibleOrders.some((o) => o.id === selectedOrderId))) {
      setSelectedOrderId(eligibleOrders[0].id);
    }
  }, [eligibleOrders, selectedOrderId]);

  const selectedOrder = useMemo(() => {
    if (eligibleOrders.length === 0) return null;
    return eligibleOrders.find((o) => o.id === selectedOrderId) || eligibleOrders[0];
  }, [eligibleOrders, selectedOrderId]);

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

  // Strict variable rendering strictly from the chosen Order — NEVER uses store number as customer
  const strictRender = useMemo(
    () =>
      renderTemplateForOrderStrict(activeTemplate?.message || '', selectedOrder, {
        siteName: settings.senderName || 'KenaX BD',
        helpline: '+8801719143897',
      }),
    [activeTemplate?.message, selectedOrder, settings.senderName]
  );

  const handleDispatch = async () => {
    if (!canEdit || !selectedOrder || !strictRender.canSend) return;
    setSending(true);
    setError(null);
    setSuccessMsg(null);

    const mode = connectionState.isMetaCloudActive ? 'cloud_api' : 'direct_link';

    try {
      const res = await sendWhatsAppReply({
        to: strictRender.customerPhone,
        text: strictRender.renderedText,
        orderId: selectedOrder.id,
        templateId: activeTemplate.id,
        deliveryMode: mode,
        staffMember: currentStaff?.name || 'Admin',
        staffId: currentStaff?.id,
        staffRole: currentStaff?.role,
      });

      if (!res.success) {
        setError(res.error || 'মেসেজ পাঠানো যায়নি।');
        return;
      }

      if (mode === 'direct_link') {
        const waUrl = generateWhatsAppDirectLink(
          strictRender.customerPhone,
          strictRender.renderedText
        );
        const anchor = document.createElement('a');
        anchor.href = waUrl;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.click();
        setSuccessMsg('ডিরেক্ট লিংক (wa.me) খোলা হয়েছে এবং মেসেজ লগে সংরক্ষণ হয়েছে।');
      } else {
        setSuccessMsg('Official Meta Cloud API দিয়ে মেসেজ পাঠানো হয়েছে এবং লগে সংরক্ষণ হয়েছে।');
      }
      onRefresh();
    } finally {
      setSending(false);
    }
  };

  if (eligibleOrders.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-10 text-center text-xs text-slate-500">
        পাঠানোর উপযোগী কোনো সক্রিয় বা সম্পন্ন অর্ডার নেই (রিটার্নড ও বাতিল অর্ডার তালিকা থেকে বাদ রাখা হয়েছে)।
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Order & Template Selector */}
      <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">১-ক্লিক অর্ডার মেসেজ</h2>
          <span className="px-2.5 py-1 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/60 text-[11px] font-semibold text-amber-900">
            {connectionState.deliveryModeLabelBn}
          </span>
        </div>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">অর্ডার নির্বাচন করুন</label>
            <select
              value={selectedOrder?.id || ''}
              onChange={(e) => {
                setSelectedOrderId(e.target.value);
                setError(null);
                setSuccessMsg(null);
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-800 focus:outline-hidden focus:border-[#0F766E]"
            >
              {eligibleOrders.map((o) => (
                <option key={o.id} value={o.id}>
                  #{o.id} — {o.customerName || o.deliveryName || 'নাম নেই'} (৳{o.totalAmount})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">টেমপ্লেট নির্বাচন করুন</label>
            <select
              value={selectedTemplateId}
              onChange={(e) => {
                setSelectedTemplateId(e.target.value as WhatsAppEventType);
                setError(null);
                setSuccessMsg(null);
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-800 focus:outline-hidden focus:border-[#0F766E]"
            >
              {allTemplates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {getTemplateTitleBn(tpl)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Real Customer Info from Selected Order (NEVER store number) */}
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <User className="w-3.5 h-3.5 text-[#0F766E]" />
              কাস্টমার
            </span>
            <span className="font-bold text-slate-900">
              {strictRender.customerName || 'নাম পাওয়া যায়নি'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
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
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80 text-slate-600">
            <span>হিসাব</span>
            <span className="font-semibold text-slate-900">
              সাবটোটাল ৳{strictRender.subtotalAmount.toLocaleString('en-US')} + ডেলিভারি ৳
              {strictRender.deliveryCharge.toLocaleString('en-US')} = মোট ৳
              {strictRender.totalAmount.toLocaleString('en-US')}
            </span>
          </div>
        </div>

        {/* Strict Variable Guard Warning */}
        {(!strictRender.hasCustomerPhone || strictRender.missingVariables.length > 0) && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1">
            <div className="flex items-center gap-1.5 font-bold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>পাঠানো যাবে না — এই অর্ডারে প্রয়োজনীয় তথ্য নেই</span>
            </div>
            <ul className="list-disc pl-5 space-y-0.5 text-rose-700">
              {!strictRender.hasCustomerPhone && <li>কাস্টমারের সঠিক ফোন নম্বর অনুপস্থিত</li>}
              {strictRender.missingVariables.map((m) => (
                <li key={m.token}>{m.labelBn}</li>
              ))}
            </ul>
          </div>
        )}

        {error && (
          <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleDispatch}
          disabled={!canEdit || !strictRender.canSend || sending}
          className="w-full py-2.5 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] disabled:bg-slate-300 disabled:text-slate-500 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          {connectionState.isMetaCloudActive ? (
            <Send className="w-4 h-4" />
          ) : (
            <ExternalLink className="w-4 h-4" />
          )}
          <span>
            {sending
              ? 'পাঠানো হচ্ছে...'
              : connectionState.isMetaCloudActive
              ? 'Meta Cloud API দিয়ে পাঠান'
              : 'ডিরেক্ট লিংক (wa.me) দিয়ে পাঠান'}
          </span>
        </button>
      </div>

      {/* Right: Exact Filled Preview for Selected Order */}
      <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
            <Smartphone className="w-4 h-4 text-[#0F766E]" />
            অর্ডার #{selectedOrder?.id} প্রিভিউ
          </span>
          <span className="text-[11px] font-semibold text-slate-500">আসল অর্ডার তথ্য</span>
        </div>

        <div className="rounded-2xl border border-slate-200 overflow-hidden bg-[#ECE5DD]">
          <div className="px-3.5 py-2.5 bg-[#0F766E] text-white flex items-center justify-between text-xs font-bold">
            <span>{strictRender.customerName || 'কাস্টমার'}</span>
            <span className="font-mono text-[11px] text-teal-100">
              {strictRender.customerPhone || '—'}
            </span>
          </div>
          <div className="p-3.5 min-h-[240px] max-h-[420px] overflow-y-auto">
            <div className="bg-white rounded-xl rounded-tl-xs p-3.5 shadow-2xs text-xs text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
              {strictRender.renderedText}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
