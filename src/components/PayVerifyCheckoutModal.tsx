import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { IntegrationLogo } from './admin/integrations/IntegrationLogo.tsx';
import {
  verifyPayVerifyCheckoutPayment,
  type PayVerifyCheckoutSessionResponse,
} from '../lib/integrationsApiClient.ts';
import {
  matchPayVerifyMethodKey,
  type EffectivePaymentGatewayConfig,
  type PayVerifyMethodKey,
} from '../utils/payverifySyncHelper.ts';
import { cleanBDPhoneNumber, isValidBDMobileNumber } from '../utils/phoneUtils.ts';
import { useLanguage } from '../context/LanguageContext.tsx';

export interface PayVerifyCheckoutModalProps {
  isOpen: boolean;
  session: PayVerifyCheckoutSessionResponse | null;
  availableGateways?: EffectivePaymentGatewayConfig[];
  onSwitchGateway?: (gateway: EffectivePaymentGatewayConfig) => Promise<void> | void;
  isSwitchingGateway?: boolean;
  initialSenderMobile?: string;
  initialTransactionId?: string;
  onClose: () => void;
  onPaymentVerified: (result: {
    sessionId: string;
    method: PayVerifyMethodKey;
    receivingNumber: string;
    senderMobile: string;
    transactionId: string;
    verified: boolean;
    messageBn?: string;
  }) => void;
}

export const PayVerifyCheckoutModal: React.FC<PayVerifyCheckoutModalProps> = ({
  isOpen,
  session,
  availableGateways = [],
  onSwitchGateway,
  isSwitchingGateway = false,
  initialSenderMobile = '',
  initialTransactionId = '',
  onClose,
  onPaymentVerified,
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';

  const [senderMobile, setSenderMobile] = useState(initialSenderMobile);
  const [transactionId, setTransactionId] = useState(initialTransactionId);
  const [copied, setCopied] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setSenderMobile(initialSenderMobile || '');
      setTransactionId(initialTransactionId || '');
      setErrorMsg('');
      setCopied(false);
    }
  }, [isOpen, session?.sessionId, initialSenderMobile, initialTransactionId]);

  if (!isOpen || !session) return null;

  const handleCopy = () => {
    try {
      navigator.clipboard?.writeText(session.receivingNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedSender = cleanBDPhoneNumber(senderMobile);
    if (!cleanedSender || !isValidBDMobileNumber(cleanedSender)) {
      setErrorMsg(
        t(
          'সঠিক ১১ ডিজিটের প্রেরকের মোবাইল নম্বর দিন (০১৩-০১৯)।',
          'Please enter a valid 11-digit sender mobile number.'
        )
      );
      return;
    }
    const cleanTrx = transactionId.trim().toUpperCase();
    if (!cleanTrx || cleanTrx.length < 4) {
      setErrorMsg(
        t(
          'সঠিক ট্রানজেকশন আইডি (TrxID) লিখুন।',
          'Please enter a valid Transaction ID (TrxID).'
        )
      );
      return;
    }

    setErrorMsg('');
    setIsVerifying(true);
    try {
      const resp = await verifyPayVerifyCheckoutPayment({
        sessionId: session.sessionId,
        method: session.method,
        receivingNumber: session.receivingNumber,
        senderMobile: cleanedSender,
        transactionId: cleanTrx,
        amount: session.amount,
      });

      if (!resp.ok && resp.rejected) {
        setErrorMsg(
          resp.messageBn ||
            t(
              'PayVerify পেমেন্টটি যাচাই করতে পারেনি — TrxID ও নম্বর পরীক্ষা করুন।',
              'PayVerify could not verify this payment. Please check TrxID and number.'
            )
        );
        return;
      }

      onPaymentVerified({
        sessionId: session.sessionId,
        method: session.method,
        receivingNumber: resp.receivingNumber || session.receivingNumber,
        senderMobile: cleanedSender,
        transactionId: cleanTrx,
        verified: Boolean(resp.verified),
        messageBn: resp.messageBn,
      });
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          t(
            'PayVerify যাচাইয়ে সমস্যা হয়েছে — আবার চেষ্টা করুন।',
            'PayVerify verification error. Please try again.'
          )
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const syncedGateways = availableGateways.filter(
    (g) => Boolean(g.payverifyMethodKey || matchPayVerifyMethodKey(g)) && Boolean(g.accountNumber)
  );

  return (
    <div
      className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="PayVerify Payment"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isVerifying && !isSwitchingGateway) onClose();
      }}
    >
      <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-[#EAE0C8] overflow-hidden text-slate-900 animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200">
        {/* Top PayVerify Brand Bar */}
        <div className="px-5 py-4 bg-[#0F766E] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white p-1 flex items-center justify-center shrink-0">
              <img
                src="/assets/aistudio/pay-verify-icon-transparent__1__152f91a2.png"
                alt="PayVerify"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold tracking-tight">PayVerify</span>
                <ShieldCheck className="w-4 h-4 text-emerald-200 shrink-0" />
              </div>
              {session.storeName && (
                <p className="text-xs text-teal-100 truncate">{session.storeName}</p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isVerifying || isSwitchingGateway}
            aria-label={t('বন্ধ করুন', 'Close')}
            className="p-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleVerifySubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {syncedGateways.length > 1 && onSwitchGateway && (
            <div className="flex flex-wrap gap-1.5">
              {syncedGateways.map((gw) => {
                const pvKey = gw.payverifyMethodKey || matchPayVerifyMethodKey(gw);
                if (!pvKey) return null;
                const isSelected = pvKey === session.method;
                return (
                  <button
                    key={gw.id}
                    type="button"
                    disabled={isVerifying || isSwitchingGateway || isSelected}
                    onClick={() => onSwitchGateway(gw)}
                    className={`py-1.5 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[#0F766E] bg-[#0F766E] text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:border-[#0F766E]'
                    }`}
                  >
                    <IntegrationLogo id={pvKey} size="sm" className="!w-4 !h-4 !rounded bg-white shrink-0" />
                    <span>{gw.name}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Method + Amount Card */}
          <div className="p-3.5 rounded-xl bg-[#FAF6F0] border border-[#EDE7DD] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <IntegrationLogo id={session.method} size="sm" />
              <div className="min-w-0">
                <span className="text-sm font-bold text-slate-900 block truncate">
                  {session.methodName}
                </span>
                <span className="text-[11px] font-medium text-slate-600">
                  {session.accountType} · {session.txType}
                </span>
              </div>
            </div>
            <div className="text-right shrink-0">
              <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 block">
                {t('প্রদেয় পরিমাণ', 'Payable Amount')}
              </span>
              <span className="text-base font-extrabold text-[#0F766E] tabular-nums">
                ৳{Math.round(session.amount).toLocaleString(isBn ? 'bn-BD' : 'en-BD')}
              </span>
            </div>
          </div>

          {/* Exact Receiving Number Locked for Session */}
          <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-1.5">
            <span className="text-[11px] font-bold text-slate-600 block">
              {t('এই নম্বরে টাকা পাঠান (PayVerify নির্ধারিত)', 'Send money to this PayVerify number')}
            </span>
            <div className="flex items-center justify-between gap-2">
              <span
                data-testid="payverify-modal-receiving-number"
                className="font-mono text-base sm:text-lg font-extrabold text-slate-900 tracking-wide select-all"
              >
                {session.receivingNumber}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#ECF5F3] hover:bg-teal-100 text-[#0F766E] text-xs font-bold transition-colors cursor-pointer shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? t('কপি হয়েছে', 'Copied') : t('কপি', 'Copy')}</span>
              </button>
            </div>
          </div>

          {/* Sender Mobile & TrxID */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1">
                {t('প্রেরকের মোবাইল নম্বর', 'Sender Mobile Number')}{' '}
                <span className="text-rose-600">*</span>
              </label>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={11}
                value={senderMobile}
                onChange={(e) => {
                  setSenderMobile(cleanBDPhoneNumber(e.target.value));
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="017XXXXXXXX"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-[#FAF6F0] text-sm font-mono text-slate-900 focus:outline-hidden focus:border-[#0F766E]"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1">
                {t('ট্রানজেকশন আইডি (TrxID)', 'Transaction ID (TrxID)')}{' '}
                <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                value={transactionId}
                onChange={(e) => {
                  setTransactionId(e.target.value.toUpperCase());
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="e.g. 9J2B81X4A"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-[#FAF6F0] text-sm font-mono uppercase text-slate-900 focus:outline-hidden focus:border-[#0F766E]"
                required
              />
            </div>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
              {errorMsg}
            </div>
          )}

          {/* Submit */}
          <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isVerifying}
              className="sm:w-28 py-2.5 px-4 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
            >
              {t('বাতিল', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={isVerifying}
              className="flex-1 py-2.5 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              {isVerifying ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>
                {isVerifying
                  ? t('PayVerify যাচাই করছে...', 'Verifying with PayVerify...')
                  : t('PayVerify দিয়ে যাচাই ও সম্পন্ন করুন', 'Verify & Complete via PayVerify')}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
