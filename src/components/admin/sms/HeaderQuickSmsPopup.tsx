import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  MessageSquareText,
  Search,
  Send,
  ShieldAlert,
  User,
  X,
  XCircle,
} from 'lucide-react';
import type {
  Order,
  SMSBalanceSnapshot,
  SMSEventType,
  SMSSettings,
  SiteSettings,
} from '../../../types/index.ts';
import {
  computeBalanceHealthState,
  normalizeBDPhoneComparable,
  OWNER_AUTHORIZED_ALERT_MOBILE,
  renderSmsForRealOrderOrCustomer,
  SMS_TEMPLATE_LABELS_BN,
} from '../../../lib/smsAutomationHelpers.ts';
import { DEFAULT_SMS_SETTINGS, DEFAULT_SMS_TEMPLATES } from '../../../lib/smsService.ts';
import { INTEGRATIONS_UPDATED_EVENT } from '../../../lib/integrationsApiClient.ts';
import { SmsChipTemplateEditor } from './SmsChipTemplateEditor.tsx';

interface HeaderQuickSmsPopupProps {
  orders?: Order[];
  customers?: Array<{ name?: string; mobile?: string }>;
  siteSettings?: SiteSettings;
  triggerClassName?: string;
}

/**
 * (u) Header Quick-SMS Tool:
 * - Renders beside Fraud Quick Check in AdminHeader ONLY while an SMS gateway is connected!
 * - Search customer by name or number, pick template (auto-resolved against customer/order)
 *   or write custom message in the no-brace chip editor with live parts + cost hint!
 * - Enforces manualQuickSms permission & balance guard via /api/sms/dispatch; logs as "ম্যানুয়াল".
 */
export const HeaderQuickSmsPopup: React.FC<HeaderQuickSmsPopupProps> = ({
  orders = [],
  customers = [],
  siteSettings,
  triggerClassName = '',
}) => {
  const [connected, setConnected] = useState(false);
  const [balance, setBalance] = useState<SMSBalanceSnapshot | null>(null);
  const [smsSettings, setSmsSettings] = useState<SMSSettings>(DEFAULT_SMS_SETTINGS);
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPhone, setSelectedPhone] = useState('');
  const [selectedCustomerName, setSelectedCustomerName] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [templateKey, setTemplateKey] = useState<SMSEventType | 'custom'>('custom');
  const [draftBody, setDraftBody] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const loadSmsGateState = useCallback(async () => {
    try {
      const [statusRes, settingsRes] = await Promise.all([
        fetch('/api/sms/status', { credentials: 'include' }),
        fetch('/api/sms/settings', { credentials: 'include' }),
      ]);
      const statusJson = await statusRes.json().catch(() => ({}));
      const settingsJson = await settingsRes.json().catch(() => ({}));
      if (statusRes.ok && statusJson?.success) {
        setConnected(Boolean(statusJson.connected));
        setBalance(statusJson.balance || null);
      } else {
        setConnected(false);
      }
      if (settingsRes.ok && settingsJson?.success && settingsJson.settings) {
        setSmsSettings({
          ...DEFAULT_SMS_SETTINGS,
          ...settingsJson.settings,
          templates: {
            ...DEFAULT_SMS_TEMPLATES,
            ...(settingsJson.settings.templates || {}),
          },
        });
      }
    } catch {
      setConnected(false);
    }
  }, []);

  useEffect(() => {
    loadSmsGateState();
    const onChanged = () => loadSmsGateState();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, onChanged);
    return () => {
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, onChanged);
    };
  }, [loadSmsGateState]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  // Search directory built from real customers + real orders
  const directory = useMemo(() => {
    const map = new Map<string, { name: string; phone: string; latestOrderId?: string }>();
    for (const c of customers) {
      const norm = normalizeBDPhoneComparable(c.mobile);
      if (!norm) continue;
      map.set(norm, { name: c.name || norm, phone: norm });
    }
    for (const o of orders) {
      const norm = normalizeBDPhoneComparable(o.customerMobile || o.deliveryMobile);
      if (!norm) continue;
      const prev = map.get(norm);
      if (!prev) {
        map.set(norm, {
          name: o.customerName || o.deliveryName || norm,
          phone: norm,
          latestOrderId: o.id,
        });
      } else if (!prev.latestOrderId) {
        prev.latestOrderId = o.id;
      }
    }
    return Array.from(map.values());
  }, [customers, orders]);

  const matchedContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const qDigits = normalizeBDPhoneComparable(q);
    return directory
      .filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.phone.includes(q) ||
          (qDigits && d.phone.includes(qDigits))
      )
      .slice(0, 5);
  }, [directory, searchQuery]);

  const matchedOrder = useMemo(() => {
    if (selectedOrderId) {
      const found = orders.find((o) => o.id === selectedOrderId);
      if (found) return found;
    }
    const norm = normalizeBDPhoneComparable(selectedPhone);
    if (!norm) return null;
    return (
      orders.find(
        (o) =>
          normalizeBDPhoneComparable(o.customerMobile) === norm ||
          normalizeBDPhoneComparable(o.deliveryMobile) === norm
      ) || null
    );
  }, [orders, selectedOrderId, selectedPhone]);

  const balanceHealth = useMemo(
    () => computeBalanceHealthState(balance, smsSettings.lowBalanceThresholdBdt),
    [balance, smsSettings.lowBalanceThresholdBdt]
  );

  // Strict Integration-Gated Visibility: hidden completely when unconnected!
  if (!connected) {
    return null;
  }

  const storeName = siteSettings?.siteName || 'KenaX BD';
  const supportPhone = siteSettings?.contactPhone || OWNER_AUTHORIZED_ALERT_MOBILE;

  const handleSelectContact = (c: { name: string; phone: string; latestOrderId?: string }) => {
    setSelectedPhone(c.phone);
    setSelectedCustomerName(c.name);
    setSelectedOrderId(c.latestOrderId || '');
    setSearchQuery('');
  };

  const handlePickTemplate = (key: SMSEventType | 'custom') => {
    setTemplateKey(key);
    if (key !== 'custom') {
      const tpl = smsSettings.templates?.[key] || DEFAULT_SMS_TEMPLATES[key];
      setDraftBody(tpl.messageText);
    }
  };

  const handleSendQuickSms = async () => {
    const phone = selectedPhone.trim();
    const resolvedText = renderSmsForRealOrderOrCustomer({
      templateText: draftBody,
      order: matchedOrder,
      customerName: selectedCustomerName || undefined,
      storeName,
      supportPhone,
    });
    if (!phone || !resolvedText || balanceHealth.isBlocked) return;

    setSending(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/sms/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          to: phone,
          message: resolvedText,
          eventType: templateKey === 'custom' ? 'custom' : templateKey,
          orderId: matchedOrder?.id,
          recipientName: selectedCustomerName || matchedOrder?.customerName || 'Customer',
          templateLabelBn:
            templateKey === 'custom' ? 'কাস্টম' : SMS_TEMPLATE_LABELS_BN[templateKey],
          isManual: true,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      setFeedback({
        ok: Boolean(data?.success),
        text: data?.message || data?.error || (data?.success ? 'SMS পাঠানো হয়েছে।' : 'SMS পাঠানো যায়নি।'),
      });
      if (data?.success) {
        setDraftBody('');
        setTemplateKey('custom');
        loadSmsGateState();
      }
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'SMS পাঠাতে ত্রুটি হয়েছে।' });
    } finally {
      setSending(false);
    }
  };

  const panelBody = (
    <div className="space-y-3">
      {/* Customer Search + Phone */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="কাস্টমারের নাম বা নম্বর খুঁজুন..."
            className="w-full min-h-[38px] pl-8 pr-3 rounded-xl border border-[#EAE0C8] bg-white text-xs font-medium text-slate-900 focus:outline-none focus:border-[#0F766E]"
          />
        </div>

        {matchedContacts.length > 0 && (
          <div className="rounded-xl border border-[#EAE0C8] bg-white divide-y divide-slate-100 shadow-xs">
            {matchedContacts.map((c) => (
              <button
                key={c.phone}
                type="button"
                onClick={() => handleSelectContact(c)}
                className="w-full px-3 py-2 text-left hover:bg-[#FFF9EC] flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="text-xs font-bold text-slate-900 truncate flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                  {c.name}
                </span>
                <span className="text-[11px] font-mono text-slate-600 shrink-0">{c.phone}</span>
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="tel"
            value={selectedPhone}
            onChange={(e) => setSelectedPhone(e.target.value)}
            placeholder="প্রাপকের নম্বর (01...)"
            className="w-full min-h-[38px] rounded-xl border border-[#EAE0C8] bg-white px-3 text-xs font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
          />
          <select
            value={templateKey}
            onChange={(e) => handlePickTemplate(e.target.value as SMSEventType | 'custom')}
            className="w-full min-h-[38px] rounded-xl border border-[#EAE0C8] bg-white px-2.5 text-xs font-semibold text-slate-800"
          >
            <option value="custom">কাস্টম মেসেজ</option>
            {(Object.keys(SMS_TEMPLATE_LABELS_BN) as SMSEventType[]).map((k) => (
              <option key={k} value={k}>
                {SMS_TEMPLATE_LABELS_BN[k]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* No-Brace Chip Editor + Live Parts & Cost Hint */}
      <SmsChipTemplateEditor
        compact
        value={draftBody}
        onChange={setDraftBody}
        perSmsRateBdt={smsSettings.perSmsRateBdt}
        previewOrder={matchedOrder}
        previewCustomerName={selectedCustomerName}
        storeName={storeName}
        supportPhone={supportPhone}
        placeholderBn="কাস্টমারকে মেসেজ লিখুন..."
      />

      {balanceHealth.isBlocked ? (
        <div className="rounded-xl bg-rose-50 border border-rose-300 px-3 py-2 text-xs font-bold text-rose-900 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
          <span>ব্যালেন্স নেই — SMS পাঠানো যাচ্ছে না</span>
        </div>
      ) : (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-semibold text-amber-950 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
          <span>এটা আসল SMS — balance থেকে টাকা কাটবে</span>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl px-3 py-2 text-xs font-semibold flex items-center gap-1.5 border ${
            feedback.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <XCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <button
        type="button"
        disabled={sending || balanceHealth.isBlocked || !selectedPhone.trim() || !draftBody.trim()}
        onClick={handleSendQuickSms}
        className="w-full min-h-[40px] rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
      >
        <Send className="w-3.5 h-3.5" />
        {sending ? 'পাঠানো হচ্ছে...' : 'কুইক SMS পাঠান'}
      </button>
    </div>
  );

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`${
          triggerClassName || 'min-h-[40px] min-w-[40px] p-2 rounded-xl flex items-center justify-center shrink-0 border transition-colors cursor-pointer'
        } ${
          isOpen
            ? 'bg-[#0F766E] text-white border-[#0F766E]'
            : 'bg-slate-100/90 dark:bg-slate-800/90 hover:bg-slate-200 dark:hover:bg-slate-700 text-[#0F766E] dark:text-teal-400 border-slate-200/70 dark:border-slate-700/80'
        }`}
        title="কুইক SMS পাঠান"
        aria-label="কুইক SMS পাঠান"
        aria-expanded={isOpen}
      >
        <MessageSquareText className="w-[18px] h-[18px]" strokeWidth={1.9} />
      </button>

      {/* Desktop Anchored Compact Dropdown */}
      {isOpen && (
        <div className="hidden sm:block absolute right-0 mt-2 w-[400px] max-h-[82vh] overflow-y-auto bg-[#FFF9EC] rounded-2xl border border-[#EAE0C8] shadow-2xl p-4 space-y-3 z-50">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-8 h-8 rounded-lg bg-[#0F766E] text-white flex items-center justify-center shrink-0">
                <MessageSquareText className="w-4 h-4" />
              </span>
              <h2 className="text-sm font-bold text-slate-900 truncate">কুইক SMS</h2>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="min-h-[34px] min-w-[34px] rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-[#EAE0C8] flex items-center justify-center cursor-pointer shrink-0"
              aria-label="বন্ধ করুন"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {panelBody}
        </div>
      )}

      {/* Mobile Full-Width Sheet */}
      {isOpen && (
        <div className="sm:hidden fixed inset-0 z-50 bg-slate-900/50 flex items-end">
          <div className="w-full max-h-[88vh] overflow-y-auto bg-[#FFF9EC] rounded-t-2xl border-t border-[#EAE0C8] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">কুইক SMS</h2>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="min-h-[36px] min-w-[36px] rounded-lg bg-white text-slate-600 border border-[#EAE0C8] flex items-center justify-center"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {panelBody}
          </div>
        </div>
      )}
    </div>
  );
};
