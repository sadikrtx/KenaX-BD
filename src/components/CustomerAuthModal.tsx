import React, { useState, useEffect, useRef } from 'react';
import {
  User,
  Mail,
  Lock,
  Phone,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  X,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import { CustomerRecord, StaffUser } from '../types';
import {
  fetchCustomerOrdersFromDB,
  loginCustomerViaServer,
  registerCustomerViaServer,
} from '../lib/firebase';
import { triggerUserRegistrationWorkflow } from '../lib/emailService';
import { triggerTelegramUserRegistration } from '../lib/telegramBotService';
import { triggerWhatsAppEvent } from '../lib/whatsappService';
import {
  cleanBDPhoneNumber,
  isValidBDMobileNumber,
  getBDPhoneValidationError,
} from '../utils/phoneUtils';
import { getEmailValidationError } from '../utils/emailValidator';
import { trackPixelCompleteRegistration } from '../utils/pixelTracker';
import { TurnstileWidget, verifyTurnstileToken } from './TurnstileWidget';

interface CustomerAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCustomerLogin: (customer: CustomerRecord) => void;
  onStaffLogin?: (staff: StaffUser) => void;
  staffList?: StaffUser[];
  initialTab?: 'login' | 'register';
}

type FieldErrors = {
  identifier?: string;
  name?: string;
  mobile?: string;
  email?: string;
  password?: string;
  terms?: string;
};

function mapLoginErrorBn(errorCode?: string, fallbackMessage?: string): string {
  if (errorCode === 'wrong_password') {
    return 'পাসওয়ার্ড ভুল হয়েছে। আবার চেষ্টা করুন।';
  }
  if (errorCode === 'account_not_found') {
    return 'এই মোবাইল নম্বর বা ইমেইলে কোনো অ্যাকাউন্ট পাওয়া যায়নি।';
  }
  if (errorCode === 'network_error') {
    return 'ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।';
  }
  return fallbackMessage || 'লগইন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।';
}

function mapRegisterErrorBn(errorCode?: string, fallbackMessage?: string): string {
  if (errorCode === 'duplicate_account') {
    return 'এই মোবাইল বা ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা আছে। লগইন করুন।';
  }
  if (errorCode === 'network_error') {
    return 'ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।';
  }
  return fallbackMessage || 'অ্যাকাউন্ট তৈরি করা যায়নি। আবার চেষ্টা করুন।';
}

export const CustomerAuthModal: React.FC<CustomerAuthModalProps> = ({
  isOpen,
  onClose,
  onCustomerLogin,
  initialTab = 'login',
}) => {
  const [activeTab, setActiveTab] = useState<'login' | 'register'>(initialTab);
  const [identifier, setIdentifier] = useState('');
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileRequired, setTurnstileRequired] = useState(false);
  const [turnstileReset, setTurnstileReset] = useState(0);

  const firstInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setFieldErrors({});
      setErrorMessage(null);
      setSuccessMessage(null);
      setShowPassword(false);
      const timer = window.setTimeout(() => firstInputRef.current?.focus(), 60);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isLoading, onClose]);

  if (!isOpen) return null;

  const switchTab = (next: 'login' | 'register') => {
    setActiveTab(next);
    setFieldErrors({});
    setErrorMessage(null);
    setSuccessMessage(null);
    setShowPassword(false);
  };

  const clearFieldError = (key: keyof FieldErrors) => {
    if (fieldErrors[key]) {
      setFieldErrors((prev) => ({ ...prev, [key]: undefined }));
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const rawInput = identifier.trim();
    const errs: FieldErrors = {};
    if (!rawInput) {
      errs.identifier = 'মোবাইল নম্বর বা ইমেইল লিখুন।';
    }
    if (!password) {
      errs.password = 'পাসওয়ার্ড লিখুন।';
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setErrorMessage('দয়া করে লাল চিহ্নিত ঘরগুলো পূরণ করুন।');
      return;
    }
    setFieldErrors({});

    if (turnstileRequired) {
      if (!turnstileToken) {
        setErrorMessage('দয়া করে নিরাপত্তা যাচাইটি সম্পূর্ণ করুন।');
        return;
      }
      setIsLoading(true);
      const tv = await verifyTurnstileToken(turnstileToken);
      if (!tv.ok) {
        setErrorMessage(tv.error || 'নিরাপত্তা যাচাই ব্যর্থ হয়েছে। আবার চেষ্টা করুন।');
        setTurnstileReset((r) => r + 1);
        setIsLoading(false);
        return;
      }
    } else {
      setIsLoading(true);
    }

    try {
      const res = await loginCustomerViaServer({ identifier: rawInput, password });
      if (!res.ok || !res.customer) {
        setErrorMessage(mapLoginErrorBn(res.error, res.message));
        setIsLoading(false);
        return;
      }

      const existingCustomer = res.customer;
      if (existingCustomer.isBlocked) {
        setErrorMessage(
          `আপনার অ্যাকাউন্টটি সাময়িকভাবে বন্ধ আছে। কারণ: ${existingCustomer.blockReason || 'নিয়ম লঙ্ঘন'}`
        );
        setIsLoading(false);
        return;
      }

      const custAddresses = existingCustomer.addresses || existingCustomer.savedAddresses;
      if (custAddresses && Array.isArray(custAddresses) && custAddresses.length > 0) {
        localStorage.setItem('kenax_saved_addresses', JSON.stringify(custAddresses));
      }

      localStorage.setItem('kenax_current_customer', JSON.stringify(existingCustomer));
      setIsLoading(false);
      setSuccessMessage('স্বাগতম! সফলভাবে লগইন হয়েছে।');
      onCustomerLogin(existingCustomer);
      onClose();
      fetchCustomerOrdersFromDB(existingCustomer).catch(() => {});
    } catch {
      setErrorMessage('লগইন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
      setIsLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const errs: FieldErrors = {};
    if (!name.trim()) {
      errs.name = 'আপনার পুরো নাম লিখুন।';
    }
    const cleanMobileDigits = cleanBDPhoneNumber(mobile);
    if (!cleanMobileDigits || !isValidBDMobileNumber(cleanMobileDigits)) {
      errs.mobile =
        getBDPhoneValidationError(cleanMobileDigits) ||
        'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।';
    }
    const emailErr = getEmailValidationError(email);
    if (emailErr) {
      errs.email = emailErr;
    }
    if (!password || password.length < 6) {
      errs.password = 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের দিন।';
    }
    if (!acceptedTerms) {
      errs.terms = 'শর্তাবলী ও গোপনীয়তা নীতি মেনে নিন।';
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setErrorMessage('দয়া করে তথ্যগুলো ঠিকমতো পূরণ করুন।');
      return;
    }
    setFieldErrors({});

    if (turnstileRequired && !turnstileToken) {
      setErrorMessage('দয়া করে নিরাপত্তা যাচাইটি সম্পূর্ণ করুন।');
      return;
    }

    setIsLoading(true);
    if (turnstileRequired) {
      const tv = await verifyTurnstileToken(turnstileToken);
      if (!tv.ok) {
        setErrorMessage(tv.error || 'নিরাপত্তা যাচাই ব্যর্থ হয়েছে। আবার চেষ্টা করুন।');
        setTurnstileReset((r) => r + 1);
        setIsLoading(false);
        return;
      }
    }

    try {
      const cleanEmail = email.trim().toLowerCase();
      const res = await registerCustomerViaServer({
        name: name.trim(),
        email: cleanEmail,
        mobile: cleanMobileDigits,
        password,
      });

      if (!res.ok || !res.customer) {
        setErrorMessage(mapRegisterErrorBn(res.error, res.message));
        setIsLoading(false);
        return;
      }

      const newCustomer = res.customer;
      localStorage.setItem('kenax_current_customer', JSON.stringify(newCustomer));

      trackPixelCompleteRegistration({
        id: newCustomer.id,
        name: newCustomer.name,
        phone: newCustomer.mobile,
        email: newCustomer.email,
      });
      triggerUserRegistrationWorkflow(newCustomer).catch(() => {});
      triggerTelegramUserRegistration(newCustomer).catch(() => {});
      triggerWhatsAppEvent({
        event: 'user_registered',
        user: {
          name: newCustomer.name,
          email: newCustomer.email || '',
          phone: newCustomer.mobile || '',
          id: newCustomer.id,
        },
        customerPhone: newCustomer.mobile,
      }).catch(() => {});

      setIsLoading(false);
      setSuccessMessage('অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে!');
      onCustomerLogin(newCustomer);
      onClose();
    } catch {
      setErrorMessage('অ্যাকাউন্ট তৈরি করা যায়নি। আবার চেষ্টা করুন।');
      setIsLoading(false);
    }
  };

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={activeTab === 'login' ? 'কাস্টমার লগইন' : 'নতুন অ্যাকাউন্ট তৈরি'}
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[440px] bg-white rounded-t-3xl sm:rounded-3xl border border-[#E6DFD3] shadow-2xl overflow-hidden sm:my-auto"
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-[#FAF8F4]">
          <span className="h-1 w-10 rounded-full bg-slate-300" />
        </div>

        {/* Clean Ivory Header */}
        <div className="px-5 sm:px-6 pt-3 pb-4 sm:py-5 bg-[#FAF8F4] border-b border-[#E6DFD3] flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900 leading-snug">
              {activeTab === 'login' ? 'লগইন করুন' : 'নতুন অ্যাকাউন্ট খুলুন'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              {activeTab === 'login'
                ? 'সহজে অর্ডার দেখুন ও দ্রুত কেনাকাটা করুন'
                : 'মাত্র ১ মিনিটে আপনার ফ্রি অ্যাকাউন্ট তৈরি করুন'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-11 h-11 -mr-2 -mt-1 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-white transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Clean Segmented Tab Switch */}
          <div
            role="tablist"
            aria-label="লগইন বা রেজিস্টার"
            className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#FAF8F4] border border-[#E6DFD3]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'login'}
              onClick={() => switchTab('login')}
              className={`min-h-[44px] rounded-xl text-sm font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'login'
                  ? 'bg-[#0F766E] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              লগইন
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'register'}
              onClick={() => switchTab('register')}
              className={`min-h-[44px] rounded-xl text-sm font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'register'
                  ? 'bg-[#0F766E] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              নতুন অ্যাকাউন্ট
            </button>
          </div>

          {errorMessage && (
            <div
              role="alert"
              aria-live="polite"
              className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-900"
            >
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900"
            >
              <CheckCircle2 className="w-5 h-5 shrink-0 text-[#0F766E]" />
              <span>{successMessage}</span>
            </div>
          )}

          {activeTab === 'login' ? (
            <form onSubmit={handleLogin} noValidate className="space-y-4">
              <div>
                <label
                  htmlFor="modal-login-identifier"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  মোবাইল নম্বর বা ইমেইল
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    ref={firstInputRef}
                    id="modal-login-identifier"
                    type="text"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => {
                      setIdentifier(e.target.value);
                      clearFieldError('identifier');
                    }}
                    placeholder="017XXXXXXXX বা yourname@gmail.com"
                    aria-invalid={Boolean(fieldErrors.identifier)}
                    className={`w-full h-12 pl-10 pr-4 rounded-xl border bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-colors ${
                      fieldErrors.identifier
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                        : 'border-[#DDD6C8] focus:border-[#0F766E] focus:ring-[#0F766E]/20'
                    }`}
                  />
                </div>
                {fieldErrors.identifier && (
                  <p className="text-xs font-medium text-rose-700 mt-1.5">
                    {fieldErrors.identifier}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="modal-login-password"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  পাসওয়ার্ড
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    id="modal-login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearFieldError('password');
                    }}
                    placeholder="আপনার পাসওয়ার্ড লিখুন"
                    aria-invalid={Boolean(fieldErrors.password)}
                    className={`w-full h-12 pl-10 pr-12 rounded-xl border bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-colors ${
                      fieldErrors.password
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                        : 'border-[#DDD6C8] focus:border-[#0F766E] focus:ring-[#0F766E]/20'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/30"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p className="text-xs font-medium text-rose-700 mt-1.5">
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              <TurnstileWidget
                purpose="login"
                onTokenChange={setTurnstileToken}
                onRequiredChange={setTurnstileRequired}
                resetSignal={turnstileReset}
              />

              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-[52px] rounded-2xl bg-[#0F766E] hover:bg-[#0D655E] active:scale-[0.99] text-white font-bold text-base flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>যাচাই হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <span>লগইন করুন</span>
                    <ArrowRight className="w-5 h-5" />
                  </>
                )}
              </button>

              <p className="text-center text-sm text-slate-600 pt-1">
                নতুন কাস্টমার?{' '}
                <button
                  type="button"
                  onClick={() => switchTab('register')}
                  className="font-bold text-[#0F766E] hover:underline cursor-pointer"
                >
                  অ্যাকাউন্ট খুলুন
                </button>
              </p>
            </form>
          ) : (
            <form onSubmit={handleRegister} noValidate className="space-y-4">
              <div>
                <label
                  htmlFor="modal-reg-name"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  পুরো নাম
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    ref={firstInputRef}
                    id="modal-reg-name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      clearFieldError('name');
                    }}
                    placeholder="যেমন: তানভির হোসেন"
                    aria-invalid={Boolean(fieldErrors.name)}
                    className={`w-full h-12 pl-10 pr-4 rounded-xl border bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-colors ${
                      fieldErrors.name
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                        : 'border-[#DDD6C8] focus:border-[#0F766E] focus:ring-[#0F766E]/20'
                    }`}
                  />
                </div>
                {fieldErrors.name && (
                  <p className="text-xs font-medium text-rose-700 mt-1.5">{fieldErrors.name}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="modal-reg-mobile"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  মোবাইল নম্বর
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    id="modal-reg-mobile"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel"
                    maxLength={11}
                    value={mobile}
                    onChange={(e) => {
                      setMobile(cleanBDPhoneNumber(e.target.value));
                      clearFieldError('mobile');
                    }}
                    placeholder="017XXXXXXXX"
                    aria-invalid={Boolean(fieldErrors.mobile)}
                    className={`w-full h-12 pl-10 pr-4 rounded-xl border bg-white text-base text-slate-900 placeholder:text-slate-400 tabular-nums focus:outline-none focus:ring-2 transition-colors ${
                      fieldErrors.mobile
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                        : 'border-[#DDD6C8] focus:border-[#0F766E] focus:ring-[#0F766E]/20'
                    }`}
                  />
                </div>
                {fieldErrors.mobile && (
                  <p className="text-xs font-medium text-rose-700 mt-1.5">{fieldErrors.mobile}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="modal-reg-email"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  ইমেইল
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    id="modal-reg-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearFieldError('email');
                    }}
                    placeholder="yourname@gmail.com"
                    aria-invalid={Boolean(fieldErrors.email)}
                    className={`w-full h-12 pl-10 pr-4 rounded-xl border bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-colors ${
                      fieldErrors.email
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                        : 'border-[#DDD6C8] focus:border-[#0F766E] focus:ring-[#0F766E]/20'
                    }`}
                  />
                </div>
                {fieldErrors.email && (
                  <p className="text-xs font-medium text-rose-700 mt-1.5">{fieldErrors.email}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="modal-reg-password"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  পাসওয়ার্ড
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    id="modal-reg-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearFieldError('password');
                    }}
                    placeholder="কমপক্ষে ৬ অক্ষর"
                    aria-invalid={Boolean(fieldErrors.password)}
                    className={`w-full h-12 pl-10 pr-12 rounded-xl border bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-colors ${
                      fieldErrors.password
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                        : 'border-[#DDD6C8] focus:border-[#0F766E] focus:ring-[#0F766E]/20'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/30"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p className="text-xs font-medium text-rose-700 mt-1.5">{fieldErrors.password}</p>
                )}
              </div>

              <div>
                <label className="flex items-center gap-3 min-h-[44px] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => {
                      setAcceptedTerms(e.target.checked);
                      clearFieldError('terms');
                    }}
                    className="w-5 h-5 rounded accent-[#0F766E] cursor-pointer shrink-0"
                  />
                  <span className="text-xs sm:text-sm text-slate-600 leading-snug">
                    আমি শর্তাবলী ও গোপনীয়তা নীতি মেনে নিচ্ছি
                  </span>
                </label>
                {fieldErrors.terms && (
                  <p className="text-xs font-medium text-rose-700 mt-0.5">{fieldErrors.terms}</p>
                )}
              </div>

              <TurnstileWidget
                purpose="login"
                onTokenChange={setTurnstileToken}
                onRequiredChange={setTurnstileRequired}
                resetSignal={turnstileReset}
              />

              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-[52px] rounded-2xl bg-[#0F766E] hover:bg-[#0D655E] active:scale-[0.99] text-white font-bold text-base flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>তৈরি হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <span>অ্যাকাউন্ট তৈরি করুন</span>
                    <ArrowRight className="w-5 h-5" />
                  </>
                )}
              </button>

              <p className="text-center text-sm text-slate-600 pt-1">
                আগেই অ্যাকাউন্ট আছে?{' '}
                <button
                  type="button"
                  onClick={() => switchTab('login')}
                  className="font-bold text-[#0F766E] hover:underline cursor-pointer"
                >
                  লগইন করুন
                </button>
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
