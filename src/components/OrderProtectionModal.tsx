import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  MessageCircle,
  MessageSquare,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { PaymentGatewayConfig, SiteSettings } from '../types';
import type { OrderProtectionEvaluation } from '../utils/orderProtectionEngine';
import { cleanBDPhoneNumber, isValidBDMobileNumber } from '../utils/phoneUtils';
import { useLanguage } from '../context/LanguageContext';
import {
  createPayVerifyCheckoutSession,
  fetchPayVerifySessionStatus,
  usePayVerifyPublicNumbers,
  type PayVerifyCheckoutSessionResponse,
} from '../lib/integrationsApiClient';
import {
  getCheckoutEligibleGateways,
  matchPayVerifyMethodKey,
  resolveEffectivePaymentGateways,
  type EffectivePaymentGatewayConfig,
} from '../utils/payverifySyncHelper';
import { IntegrationLogo } from './admin/integrations/IntegrationLogo';
import { PayVerifyCheckoutModal } from './PayVerifyCheckoutModal';

export interface AdvanceConfirmationPayload {
  paymentOptionType: 'delivery_only' | 'full';
  gatewayId: string;
  gatewayName: string;
  senderMobile: string;
  transactionId: string;
  receivingNumber?: string;
  payverifyPaymentId?: string;
  payverifySyncedAt?: string;
  advancePaidVerified?: boolean;
}

interface OrderProtectionModalProps {
  isOpen: boolean;
  evaluation: OrderProtectionEvaluation | null;
  siteSettings?: SiteSettings;
  deliveryCharge: number;
  finalTotal: number;
  customerPhone?: string;
  initialSenderMobile?: string;
  initialTransactionId?: string;
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirmWarning?: () => void;
  onConfirmAdvance?: (payload: AdvanceConfirmationPayload) => void;
}

const FALLBACK_GATEWAYS: PaymentGatewayConfig[] = [
  {
    id: 'bkash',
    name: 'bKash',
    accountNumber: '01887713212',
    accountType: 'Personal',
    txType: 'Send Money',
    instructions: '',
    isEnabled: true,
    assignedTo: 'all',
  },
  {
    id: 'nagad',
    name: 'Nagad',
    accountNumber: '01887713212',
    accountType: 'Personal',
    txType: 'Send Money',
    instructions: '',
    isEnabled: true,
    assignedTo: 'all',
  },
];

function formatBdt(amount: number): string {
  const safe = Math.max(0, Math.round(Number(amount) || 0));
  return `৳${safe.toLocaleString('en-IN')}`;
}

export const OrderProtectionModal: React.FC<OrderProtectionModalProps> = ({
  isOpen,
  evaluation,
  siteSettings,
  deliveryCharge,
  finalTotal,
  customerPhone,
  initialSenderMobile = '',
  initialTransactionId = '',
  isSubmitting = false,
  onClose,
  onConfirmWarning,
  onConfirmAdvance,
}) => {
  const { t } = useLanguage();
  const { payverifyState } = usePayVerifyPublicNumbers();

  const lockedNumbersRef = useRef<Record<string, string>>({});
  const lockedSyncedAtRef = useRef<string | undefined>(undefined);
  const lockedSettingsUpdatedAtRef = useRef<string | undefined>(undefined);
  const prevOpenRef = useRef(false);

  if (isOpen && !prevOpenRef.current) {
    lockedNumbersRef.current = {};
    lockedSyncedAtRef.current = undefined;
  }

  const gateways = useMemo<EffectivePaymentGatewayConfig[]>(() => {
    const currentSettingsUpdatedAt = siteSettings?.paymentGatewaysUpdatedAt;
    if (lockedSettingsUpdatedAtRef.current !== currentSettingsUpdatedAt) {
      lockedNumbersRef.current = {};
      lockedSettingsUpdatedAtRef.current = currentSettingsUpdatedAt;
    }

    const raw =
      siteSettings?.paymentGateways && siteSettings.paymentGateways.length > 0
        ? siteSettings.paymentGateways
        : payverifyState?.connected
        ? []
        : FALLBACK_GATEWAYS;

    const manualMapped: PaymentGatewayConfig[] = raw.map((g) => {
      let accNum = g.accountNumber;
      let accType = g.accountType;
      if (!payverifyState?.connected) {
        if (g.id === 'bkash' || g.name.toLowerCase().includes('bkash')) {
          accNum = g.accountNumber || siteSettings?.bkashNumber || accNum;
          accType = g.accountType || (siteSettings?.bkashType as any) || accType;
        } else if (g.id === 'nagad' || g.name.toLowerCase().includes('nagad')) {
          accNum = g.accountNumber || siteSettings?.nagadNumber || accNum;
          accType = g.accountType || (siteSettings?.nagadType as any) || accType;
        } else if (g.id === 'rocket' || g.name.toLowerCase().includes('rocket')) {
          accNum = g.accountNumber || siteSettings?.rocketNumber || accNum;
        }
      }
      return {
        ...g,
        accountNumber: accNum,
        accountType: accType,
        isEnabled: g.isEnabled !== false,
      };
    });

    const effective = resolveEffectivePaymentGateways(manualMapped, payverifyState);
    const snapshotted = effective.map((gw) => {
      if (isOpen) {
        if (lockedNumbersRef.current[gw.id]) {
          return {
            ...gw,
            accountNumber: lockedNumbersRef.current[gw.id],
            isEnabled: true,
            payverifyHasNumber: true,
          };
        }
        if (gw.accountNumber && gw.isEnabled !== false) {
          lockedNumbersRef.current[gw.id] = gw.accountNumber;
        }
      }
      return gw;
    });

    if (isOpen && !lockedSyncedAtRef.current && payverifyState?.lastSyncedAt) {
      lockedSyncedAtRef.current = payverifyState.lastSyncedAt;
    }

    const eligible = getCheckoutEligibleGateways(snapshotted);
    if (eligible.length > 0) return eligible;
    return payverifyState?.connected ? [] : FALLBACK_GATEWAYS;
  }, [siteSettings, payverifyState, isOpen]);

  const [selectedGatewayId, setSelectedGatewayId] = useState<string>(gateways[0]?.id || 'bkash');
  const [senderMobile, setSenderMobile] = useState(initialSenderMobile);
  const [transactionId, setTransactionId] = useState(initialTransactionId);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [localError, setLocalError] = useState('');
  const [pvModalOpen, setPvModalOpen] = useState(false);
  const [pvSession, setPvSession] = useState<PayVerifyCheckoutSessionResponse | null>(null);
  const [pvSessionLoading, setPvSessionLoading] = useState(false);

  useEffect(() => {
    prevOpenRef.current = isOpen;
    if (isOpen) {
      setSelectedGatewayId((prev) =>
        gateways.some((g) => g.id === prev) ? prev : gateways[0]?.id || ''
      );
      setSenderMobile(initialSenderMobile || '');
      setTransactionId(initialTransactionId || '');
      setLocalError('');
      setPvModalOpen(false);
      setPvSession(null);
    }
  }, [isOpen, gateways, initialSenderMobile, initialTransactionId]);

  if (!isOpen || !evaluation || !evaluation.action) return null;

  const action = evaluation.action;
  const activeGateway =
    gateways.find((g) => g.id === selectedGatewayId) || gateways[0];

  const payableAmount =
    action === 'advance_delivery' ? Math.max(0, deliveryCharge) : Math.max(0, finalTotal);
  const dueOnDelivery =
    action === 'advance_delivery' ? Math.max(0, finalTotal - deliveryCharge) : 0;

  // Store Profile contact channels
  const rawWaNum =
    siteSettings?.officialWhatsAppAgentNumber ||
    siteSettings?.whatsappNumber ||
    siteSettings?.whatsappSuperAdminNumber ||
    siteSettings?.phone ||
    '';
  let cleanWaDigits = rawWaNum.replace(/\D/g, '');
  if (cleanWaDigits.startsWith('0')) {
    cleanWaDigits = '88' + cleanWaDigits;
  } else if (cleanWaDigits && !cleanWaDigits.startsWith('880') && cleanWaDigits.length === 10) {
    cleanWaDigits = '880' + cleanWaDigits;
  }
  const waMsg = `আসসালামু আলাইকুম, আমি একটি অর্ডার নিশ্চিত করতে চাই। আমার মোবাইল নম্বর: ${customerPhone || ''}`;
  const waUrl = cleanWaDigits
    ? `https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(waMsg)}`
    : '';

  const rawMessenger = (siteSettings?.messengerLink || '').trim();
  const messengerUrl = rawMessenger
    ? rawMessenger.startsWith('http')
      ? rawMessenger
      : `https://${rawMessenger}`
    : '';

  const hotlinePhone = (siteSettings?.phone || rawWaNum || '').trim();
  const cleanCallNumber = hotlinePhone.replace(/[^0-9+]/g, '');

  const handleCopy = (num: string, id: string) => {
    try {
      navigator.clipboard.writeText(num);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {}
  };

  const handleAdvanceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = cleanBDPhoneNumber(senderMobile);
    if (!cleaned || !isValidBDMobileNumber(cleaned)) {
      setLocalError(
        t(
          'যে নম্বর থেকে টাকা পাঠিয়েছেন সেই সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন।',
          'Please enter a valid 11-digit mobile number used for sending the payment.'
        )
      );
      return;
    }
    if (!transactionId.trim() || transactionId.trim().length < 4) {
      setLocalError(
        t(
          'পেমেন্টের সঠিক ট্রানজেকশন আইডি (TrxID) লিখুন।',
          'Please enter a valid payment Transaction ID (TrxID).'
        )
      );
      return;
    }
    if (!activeGateway) {
      setLocalError(
        t(
          'কোনো সক্রিয় পেমেন্ট নম্বর পাওয়া যায়নি।',
          'No active payment receiving number found.'
        )
      );
      return;
    }
    setLocalError('');
    onConfirmAdvance?.({
      paymentOptionType: action === 'advance_delivery' ? 'delivery_only' : 'full',
      gatewayId: activeGateway.id,
      gatewayName: activeGateway.name,
      senderMobile: cleaned,
      transactionId: transactionId.trim(),
      receivingNumber: activeGateway.accountNumber,
      payverifySyncedAt: lockedSyncedAtRef.current || payverifyState?.lastSyncedAt || undefined,
    });
  };

  const handleOpenPayVerifyModal = async () => {
    if (!activeGateway || !activeGateway.payverifyMethodKey) return;
    setLocalError('');
    setPvSessionLoading(true);
    try {
      const session = await createPayVerifyCheckoutSession({
        method: activeGateway.payverifyMethodKey,
        methodName: activeGateway.name,
        amount: payableAmount,
        accountType: activeGateway.accountType,
        txType: activeGateway.txType,
        snapshotReceivingNumber: activeGateway.accountNumber,
      });
      if (session.checkoutMode === 'hosted' && session.paymentUrl) {
        window.open(session.paymentUrl, '_blank', 'noopener');
        setLocalError(t('PayVerify পেজে পেমেন্ট সম্পূর্ণ করুন — এখানে যাচাই চলছে...', 'Complete payment on the PayVerify page — verifying here...'));
        const started = Date.now();
        const poll = async () => {
          const st = await fetchPayVerifySessionStatus(session.sessionId);
          if (st?.status === 'paid' || st?.verified) {
            setLocalError('');
            onConfirmAdvance?.({ paymentOptionType: action === 'advance_delivery' ? 'delivery_only' : 'full', gatewayId: activeGateway.id, gatewayName: activeGateway.name, senderMobile: String(st.sender || customerPhone || ''), transactionId: String(st.trxId || session.sessionId), receivingNumber: st.receivingNumber || session.receivingNumber, payverifyPaymentId: session.sessionId, advancePaidVerified: true });
            return;
          }
          if (st?.status === 'failed' || st?.status === 'expired' || st?.status === 'cancelled' || Date.now() - started > 15 * 60 * 1000) {
            setLocalError(t('PayVerify পেমেন্ট সম্পূর্ণ হয়নি — আবার চেষ্টা করুন।', 'PayVerify payment was not completed — try again.'));
            return;
          }
          setTimeout(poll, 3000);
        };
        setTimeout(poll, 3000);
        return;
      }
      setPvSession(session);
      setPvModalOpen(true);
    } catch (err: any) {
      setLocalError(
        err?.message ||
          t(
            'PayVerify পেমেন্ট সেশন শুরু করা যায়নি।',
            'Could not open PayVerify payment session.'
          )
      );
    } finally {
      setPvSessionLoading(false);
    }
  };

  const headerToneClass =
    action === 'block_order'
      ? 'bg-[#8B0000] text-white'
      : action === 'warning_popup'
      ? 'bg-amber-600 text-white'
      : 'bg-[#0E6B5C] text-white';

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-slate-900 my-auto">
        {/* Header */}
        <div className={`relative px-5 py-4 ${headerToneClass}`}>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('বন্ধ করুন', 'Close')}
            className="absolute top-3.5 right-3.5 p-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-start gap-3 pr-8">
            <div className="p-2 rounded-xl bg-white/15 shrink-0 mt-0.5">
              {action === 'warning_popup' ? (
                <AlertTriangle className="w-5 h-5" />
              ) : action === 'block_order' ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <CreditCard className="w-5 h-5" />
              )}
            </div>
            <h3 className="text-base sm:text-lg font-bold leading-snug text-white">
              {evaluation.popupTitle}
            </h3>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700 leading-relaxed">
            {evaluation.popupMessage}
          </div>

          {/* ACTION 1: WARNING POPUP */}
          {action === 'warning_popup' && (
            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="flex-1 py-2.5 px-4 rounded-xl border border-slate-300 text-slate-700 font-semibold text-sm hover:bg-slate-50 transition-colors cursor-pointer"
              >
                {t('ফিরে যান', 'Go Back')}
              </button>
              <button
                type="button"
                onClick={onConfirmWarning}
                disabled={isSubmitting}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#8B0000] hover:bg-[#700000] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {isSubmitting
                    ? t('অপেক্ষা করুন...', 'Please wait...')
                    : t('অর্ডার নিশ্চিত করুন', 'Confirm Order')}
                </span>
              </button>
            </div>
          )}

          {/* ACTION 2 & 3: ADVANCE DELIVERY OR FULL ADVANCE */}
          {(action === 'advance_delivery' || action === 'advance_full') && (
            <form onSubmit={handleAdvanceSubmit} className="space-y-3.5">
              {/* Payable Summary Box */}
              <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-700">
                    {action === 'advance_delivery'
                      ? t('এখন পরিশোধযোগ্য — ডেলিভারি চার্জ', 'Payable Now — Delivery Charge')
                      : t('এখন পরিশোধযোগ্য — সম্পূর্ণ মূল্য', 'Payable Now — Full Amount')}
                  </span>
                  <span className="text-base font-bold text-[#0E6B5C]">
                    {formatBdt(payableAmount)}
                  </span>
                </div>
                {action === 'advance_delivery' && (
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>{t('ডেলিভারির সময় বাকি', 'Due on Delivery')}</span>
                    <span className="font-semibold text-slate-800">{formatBdt(dueOnDelivery)}</span>
                  </div>
                )}
              </div>

              {/* Gateway Selector */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  {t('পেমেন্ট মাধ্যম নির্বাচন করুন', 'Select Payment Method')}
                </label>
                {gateways.length === 0 ? (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                    {t(
                      'PayVerify-তে এখনো কোনো পেমেন্ট নম্বর সেট করা হয়নি।',
                      'No receiving payment number is configured in PayVerify yet.'
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {gateways.map((gw) => {
                      const selected = activeGateway?.id === gw.id;
                      const pvKey = gw.payverifyMethodKey || matchPayVerifyMethodKey(gw);
                      return (
                        <button
                          key={gw.id}
                          type="button"
                          onClick={() => setSelectedGatewayId(gw.id)}
                          className={`px-3 py-2.5 rounded-xl border text-sm font-semibold transition-colors cursor-pointer text-left ${
                            selected
                              ? 'border-[#0E6B5C] bg-[#0E6B5C]/5 text-[#0E6B5C]'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              {pvKey && (
                                <IntegrationLogo id={pvKey} size="sm" className="!w-6 !h-6 !rounded-md shrink-0" />
                              )}
                              <span className="truncate">{gw.name}</span>
                            </div>
                            {selected && <Check className="w-4 h-4 shrink-0" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Account Number Box */}
              {activeGateway && (
                <div className="space-y-2">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500">
                        {activeGateway.name} ({activeGateway.accountType || 'Personal'} —{' '}
                        {activeGateway.txType || 'Send Money'})
                      </div>
                      <div className="text-base font-bold text-slate-900 tracking-wide truncate">
                        {activeGateway.accountNumber}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(activeGateway.accountNumber, activeGateway.id)}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      {copiedId === activeGateway.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>{t('কপি হয়েছে', 'Copied')}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>{t('কপি', 'Copy')}</span>
                        </>
                      )}
                    </button>
                  </div>

                  {activeGateway.payverifySynced && activeGateway.payverifyMethodKey && (
                    <button
                      type="button"
                      disabled={pvSessionLoading}
                      onClick={handleOpenPayVerifyModal}
                      className="w-full py-2 px-3 rounded-xl bg-[#ECF5F3] hover:bg-teal-100 border border-[#0E6B5C]/30 text-[#0E6B5C] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {pvSessionLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {t(
                          'PayVerify পেমেন্ট পেজ দিয়ে যাচাই করুন',
                          'Pay & Verify on PayVerify Page'
                        )}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Sender Mobile & TrxID */}
              <div className="space-y-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('যে নম্বর থেকে পাঠিয়েছেন *', 'Sender Mobile Number *')}
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={senderMobile}
                    onChange={(e) => {
                      setSenderMobile(e.target.value);
                      if (localError) setLocalError('');
                    }}
                    placeholder="01XXXXXXXXX"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0E6B5C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('ট্রানজেকশন আইডি (TrxID) *', 'Transaction ID (TrxID) *')}
                  </label>
                  <input
                    type="text"
                    value={transactionId}
                    onChange={(e) => {
                      setTransactionId(e.target.value);
                      if (localError) setLocalError('');
                    }}
                    placeholder={t('যেমন: 9G7H2K4M1P', 'e.g. 9G7H2K4M1P')}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm uppercase focus:outline-none focus:border-[#0E6B5C]"
                  />
                </div>
              </div>

              {localError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                  {localError}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="sm:w-28 py-2.5 px-4 rounded-xl border border-slate-300 text-slate-700 font-semibold text-sm hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  {t('বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {isSubmitting
                      ? t('অর্ডার জমা হচ্ছে...', 'Submitting order...')
                      : t('অগ্রিম পেমেন্টসহ অর্ডার নিশ্চিত করুন', 'Confirm Order with Advance')}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* ACTION 4: BLOCK ORDER — OFFICIAL STORE CONTACT CHANNELS */}
          {action === 'block_order' && (
            <div className="space-y-2.5">
              {waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between p-3.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                      <MessageCircle className="w-5 h-5" />
                    </div>
                    <span className="font-semibold text-sm truncate">
                      {t('হোয়াটসঅ্যাপে মেসেজ করুন', 'Message on WhatsApp')}
                    </span>
                  </div>
                  <ExternalLink className="w-4 h-4 shrink-0 opacity-80" />
                </a>
              )}

              {messengerUrl && (
                <a
                  href={messengerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between p-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                      <MessageSquare className="w-5 h-5" />
                    </div>
                    <span className="font-semibold text-sm truncate">
                      {t('মেসেঞ্জারে মেসেজ করুন', 'Message on Messenger')}
                    </span>
                  </div>
                  <ExternalLink className="w-4 h-4 shrink-0 opacity-80" />
                </a>
              )}

              {cleanCallNumber && (
                <a
                  href={`tel:${cleanCallNumber}`}
                  className="flex items-center justify-between p-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                      <PhoneCall className="w-5 h-5" />
                    </div>
                    <span className="font-semibold text-sm truncate">
                      {t('সরাসরি কল করুন:', 'Call Directly:')} {hotlinePhone}
                    </span>
                  </div>
                  <PhoneCall className="w-4 h-4 shrink-0 opacity-80" />
                </a>
              )}

              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-300 text-slate-700 font-semibold text-sm hover:bg-slate-50 transition-colors cursor-pointer mt-1"
              >
                {t('বন্ধ করুন', 'Close')}
              </button>
            </div>
          )}
        </div>
      </div>

      <PayVerifyCheckoutModal
        isOpen={pvModalOpen}
        session={pvSession}
        initialSenderMobile={senderMobile}
        initialTransactionId={transactionId}
        onClose={() => setPvModalOpen(false)}
        onPaymentVerified={(res) => {
          setPvModalOpen(false);
          setSenderMobile(res.senderMobile);
          setTransactionId(res.transactionId);
          if (activeGateway) {
            onConfirmAdvance?.({
              paymentOptionType: action === 'advance_delivery' ? 'delivery_only' : 'full',
              gatewayId: activeGateway.id,
              gatewayName: activeGateway.name,
              senderMobile: res.senderMobile,
              transactionId: res.transactionId,
              receivingNumber: res.receivingNumber || activeGateway.accountNumber,
              payverifyPaymentId: res.sessionId,
              payverifySyncedAt: lockedSyncedAtRef.current || payverifyState?.lastSyncedAt || undefined,
              advancePaidVerified: res.verified,
            });
          }
        }}
      />
    </div>
  );
};
