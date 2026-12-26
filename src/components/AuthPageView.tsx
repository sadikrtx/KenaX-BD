import React, { useState, useEffect } from 'react';
import {
  User,
  Mail,
  Lock,
  Phone,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { CustomerRecord, StaffUser } from '../types';
import { KenaXLogo } from './KenaXLogo';
import {
  fetchCustomerOrdersFromDB,
  loginCustomerViaServer,
  registerCustomerViaServer,
  claimGuestAccountViaServer,
  resetCustomerPasswordViaServer,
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
import { useHistoryModal } from '../utils/navigationHistory';
import heroEditorialImg from '../assets/images/hero_editorial_fashion_1795335559008.jpg';

export interface AuthPageViewProps {
  initialTab?: 'login' | 'register';
  onCustomerLogin: (customer: CustomerRecord) => void;
  onStaffLogin?: (staff: StaffUser) => void;
  staffList?: StaffUser[];
  onBack?: () => void;
  onNavigate: (view: string) => void;
  customLogoUrl?: string;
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

export const AuthPageView: React.FC<AuthPageViewProps> = ({
  initialTab = 'login',
  onCustomerLogin,
  onBack,
  onNavigate,
  customLogoUrl,
}) => {
  const [activeTab, setActiveTab] = useState<'login' | 'register'>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const [emailOrPhone, setEmailOrPhone] = useState('');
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

  // Forgot Password modal
  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);
  useHistoryModal(isForgotModalOpen, () => setIsForgotModalOpen(false), 'auth-forgot-modal');
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotVerifyMobile, setForgotVerifyMobile] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [forgotStatus, setForgotStatus] = useState<'idle' | 'submitting' | 'sent' | 'error'>('idle');
  const [forgotFeedback, setForgotFeedback] = useState<string | null>(null);

  // Claim Guest Order Account modal
  const [isClaimModalOpen, setIsClaimModalOpen] = useState(false);
  useHistoryModal(isClaimModalOpen, () => setIsClaimModalOpen(false), 'auth-claim-modal');
  const [claimMobile, setClaimMobile] = useState('');
  const [claimOrderId, setClaimOrderId] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [showClaimPassword, setShowClaimPassword] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimLoading, setClaimLoading] = useState(false);
  const [showClaimPrompt, setShowClaimPrompt] = useState(false);

  const clearFieldError = (key: keyof FieldErrors) => {
    if (fieldErrors[key]) {
      setFieldErrors((prev) => ({ ...prev, [key]: undefined }));
    }
  };

  const handleTabSwitch = (tab: 'login' | 'register') => {
    setActiveTab(tab);
    setFieldErrors({});
    setErrorMessage(null);
    setSuccessMessage(null);
    setShowClaimPrompt(false);
    setShowPassword(false);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('view', tab);
      window.history.replaceState(null, '', url.pathname + '?' + url.searchParams.toString());
    } catch {}
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setShowClaimPrompt(false);

    const rawInput = emailOrPhone.trim();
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
    setIsLoading(true);

    try {
      if (turnstileRequired) {
        if (!turnstileToken) {
          setErrorMessage('দয়া করে নিরাপত্তা যাচাইটি সম্পূর্ণ করুন।');
          setIsLoading(false);
          return;
        }
        const tv = await verifyTurnstileToken(turnstileToken);
        if (!tv.ok) {
          setErrorMessage(tv.error || 'নিরাপত্তা যাচাই ব্যর্থ হয়েছে। আবার চেষ্টা করুন।');
          setTurnstileReset((r) => r + 1);
          setIsLoading(false);
          return;
        }
      }

      const res = await loginCustomerViaServer({ identifier: rawInput, password });
      if (!res.ok || !res.customer) {
        if (res.error === 'account_unclaimed' || res.canClaim) {
          setClaimMobile(res.mobile || cleanBDPhoneNumber(rawInput));
          setShowClaimPrompt(true);
        }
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
      setSuccessMessage('আপনার অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে!');
      onCustomerLogin(newCustomer);
    } catch {
      setErrorMessage('অ্যাকাউন্ট তৈরি করা যায়নি। আবার চেষ্টা করুন।');
      setIsLoading(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = forgotIdentifier.trim();
    if (!clean) {
      setForgotFeedback('আপনার নিবন্ধিত মোবাইল নম্বর বা ইমেইল লিখুন।');
      setForgotStatus('error');
      return;
    }
    if (!forgotNewPassword || forgotNewPassword.length < 6) {
      setForgotFeedback('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের দিন।');
      setForgotStatus('error');
      return;
    }
    setForgotStatus('submitting');
    setForgotFeedback(null);
    const res = await resetCustomerPasswordViaServer({
      identifier: clean,
      verifyMobile: forgotVerifyMobile.trim() || undefined,
      newPassword: forgotNewPassword,
    });
    if (res.ok) {
      setForgotStatus('sent');
      setForgotFeedback('পাসওয়ার্ড পরিবর্তন হয়েছে! এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।');
      setEmailOrPhone(clean);
      setPassword('');
    } else {
      setForgotStatus('error');
      setForgotFeedback(res.message || 'পাসওয়ার্ড পরিবর্তন করা যায়নি। আবার চেষ্টা করুন।');
    }
  };

  const handleClaimGuestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaimError(null);
    const digits = cleanBDPhoneNumber(claimMobile);
    if (!digits || !isValidBDMobileNumber(digits)) {
      setClaimError('অর্ডারে ব্যবহৃত সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন।');
      return;
    }
    if (!claimPassword || claimPassword.length < 6) {
      setClaimError('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের দিন।');
      return;
    }
    setClaimLoading(true);
    const res = await claimGuestAccountViaServer({
      mobile: digits,
      orderId: claimOrderId.trim() || undefined,
      newPassword: claimPassword,
    });
    setClaimLoading(false);
    if (!res.ok || !res.customer) {
      setClaimError(res.message || 'অ্যাকাউন্ট চালু করা যায়নি। আবার চেষ্টা করুন।');
      return;
    }
    localStorage.setItem('kenax_current_customer', JSON.stringify(res.customer));
    setIsClaimModalOpen(false);
    onCustomerLogin(res.customer);
    fetchCustomerOrdersFromDB(res.customer).catch(() => {});
  };

  return (
    <div className="min-h-[calc(100vh-80px)] bg-[#FAF8F4] py-4 sm:py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-4 sm:space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack || (() => onNavigate('home'))}
            className="inline-flex min-h-[44px] items-center gap-2 px-4 rounded-xl bg-white border border-[#E6DFD3] hover:border-[#0F766E] text-sm font-semibold text-slate-800 hover:text-[#0F766E] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>শপে ফিরুন</span>
          </button>
        </div>

        {/* Mobile: clean single-card form immediately above the fold. Desktop: balanced split with editorial photo. */}
        <div className="bg-white rounded-3xl border border-[#E6DFD3] shadow-[0_8px_30px_-12px_rgba(15,118,110,0.12)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          {/* Desktop Editorial Side Panel */}
          <div className="hidden lg:block lg:col-span-5 relative overflow-hidden bg-[#FAF8F4]">
            <img
              src={heroEditorialImg}
              alt="কেনাক্স বিডি"
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-900/30 to-slate-900/10" />
            <div className="relative z-10 h-full p-8 flex flex-col justify-between">
              <div className="inline-flex bg-white/95 px-3.5 py-2 rounded-2xl w-fit border border-[#E6DFD3] shadow-sm">
                <KenaXLogo size="sm" theme="auto" customLogoUrl={customLogoUrl} />
              </div>
              <div className="space-y-2.5 text-white">
                <h2 className="text-2xl font-bold leading-snug">
                  স্বাগতম কেনাক্স বিডিতে
                </h2>
                <p className="text-sm text-white/90 leading-relaxed">
                  সহজে অর্ডার ট্র্যাক করুন, ঠিকানা সংরক্ষণ করুন এবং দ্রুত চেকআউট করুন।
                </p>
                <div className="pt-2 flex items-center gap-2 text-xs text-white/85">
                  <ShieldCheck className="w-4 h-4 text-[#F2A007] shrink-0" />
                  <span>আপনার তথ্য সম্পূর্ণ নিরাপদ</span>
                </div>
              </div>
            </div>
          </div>

          {/* Form Side */}
          <div className="lg:col-span-7 p-5 sm:p-8 lg:p-10 space-y-5">
            {/* Compact Mobile Logo + Heading */}
            <div className="space-y-2">
              <div className="lg:hidden mb-2">
                <KenaXLogo size="sm" theme="auto" customLogoUrl={customLogoUrl} />
              </div>
              <h1 className="text-2xl sm:text-[26px] font-bold text-slate-900 leading-tight">
                {activeTab === 'login' ? 'অ্যাকাউন্টে লগইন করুন' : 'নতুন অ্যাকাউন্ট খুলুন'}
              </h1>
              <p className="text-sm text-slate-600">
                {activeTab === 'login'
                  ? 'মোবাইল নম্বর বা ইমেইল দিয়ে প্রবেশ করুন'
                  : 'কয়েক সেকেন্ডে ফ্রি অ্যাকাউন্ট তৈরি করুন'}
              </p>
            </div>

            {/* Clean Segmented Switch */}
            <div
              role="tablist"
              aria-label="লগইন বা রেজিস্টার"
              className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#FAF8F4] border border-[#E6DFD3]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'login'}
                onClick={() => handleTabSwitch('login')}
                className={`min-h-[46px] rounded-xl text-sm font-bold transition-all cursor-pointer whitespace-nowrap ${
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
                onClick={() => handleTabSwitch('register')}
                className={`min-h-[46px] rounded-xl text-sm font-bold transition-all cursor-pointer whitespace-nowrap ${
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
                className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-900 space-y-2.5"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
                  <span>{errorMessage}</span>
                </div>
                {showClaimPrompt && (
                  <button
                    type="button"
                    onClick={() => {
                      setClaimError(null);
                      setClaimPassword('');
                      setIsClaimModalOpen(true);
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 px-4 rounded-xl bg-[#0F766E] text-white font-semibold text-xs hover:bg-[#0D655E] cursor-pointer"
                  >
                    <span>অর্ডারের মোবাইল দিয়ে পাসওয়ার্ড সেট করুন</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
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
                    htmlFor="page-login-identifier"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    মোবাইল নম্বর বা ইমেইল
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                      id="page-login-identifier"
                      type="text"
                      autoComplete="username"
                      value={emailOrPhone}
                      onChange={(e) => {
                        setEmailOrPhone(e.target.value);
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
                  <div className="flex items-center justify-between mb-1.5 gap-2">
                    <label
                      htmlFor="page-login-password"
                      className="block text-sm font-semibold text-slate-800"
                    >
                      পাসওয়ার্ড
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setIsForgotModalOpen(true);
                        setForgotIdentifier(emailOrPhone);
                        setForgotStatus('idle');
                        setForgotFeedback(null);
                        setShowForgotPassword(false);
                      }}
                      className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      পাসওয়ার্ড ভুলে গেছেন?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                      id="page-login-password"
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

                <div className="pt-2 flex flex-col items-center gap-2 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setClaimMobile(cleanBDPhoneNumber(emailOrPhone));
                      setClaimOrderId('');
                      setClaimPassword('');
                      setClaimError(null);
                      setShowClaimPassword(false);
                      setIsClaimModalOpen(true);
                    }}
                    className="text-xs font-semibold text-amber-800 hover:text-amber-950 hover:underline cursor-pointer"
                  >
                    আগে অতিথি হিসেবে অর্ডার করেছেন? এখানে পাসওয়ার্ড সেট করুন
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleRegister} noValidate className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="page-reg-name"
                      className="block text-sm font-semibold text-slate-800 mb-1.5"
                    >
                      পুরো নাম
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                      <input
                        id="page-reg-name"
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
                      htmlFor="page-reg-mobile"
                      className="block text-sm font-semibold text-slate-800 mb-1.5"
                    >
                      মোবাইল নম্বর
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                      <input
                        id="page-reg-mobile"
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
                      <p className="text-xs font-medium text-rose-700 mt-1.5">
                        {fieldErrors.mobile}
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="page-reg-email"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    ইমেইল
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                      id="page-reg-email"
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
                    htmlFor="page-reg-password"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    পাসওয়ার্ড
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                      id="page-reg-password"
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
                    <p className="text-xs font-medium text-rose-700 mt-1.5">
                      {fieldErrors.password}
                    </p>
                  )}
                </div>

                <div>
                  <label className="flex items-start gap-3 py-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => {
                        setAcceptedTerms(e.target.checked);
                        clearFieldError('terms');
                      }}
                      className="mt-0.5 w-5 h-5 rounded accent-[#0F766E] cursor-pointer shrink-0"
                    />
                    <span className="text-xs sm:text-sm text-slate-600 leading-snug">
                      আমি{' '}
                      <button
                        type="button"
                        onClick={() => onNavigate('terms')}
                        className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                      >
                        শর্তাবলী
                      </button>{' '}
                      এবং{' '}
                      <button
                        type="button"
                        onClick={() => onNavigate('privacy')}
                        className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                      >
                        গোপনীয়তা নীতি
                      </button>{' '}
                      মেনে নিচ্ছি
                    </span>
                  </label>
                  {fieldErrors.terms && (
                    <p className="text-xs font-medium text-rose-700 mt-1">{fieldErrors.terms}</p>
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
              </form>
            )}
          </div>
        </div>
      </div>

      {/* Forgot Password Modal */}
      {isForgotModalOpen && (
        <div
          onClick={() => setIsForgotModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="পাসওয়ার্ড রিসেট করুন"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-3xl max-w-sm w-full p-5 sm:p-6 shadow-2xl border border-[#E6DFD3] space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-bold text-slate-900">নতুন পাসওয়ার্ড সেট করুন</h3>
              <button
                type="button"
                onClick={() => setIsForgotModalOpen(false)}
                aria-label="বন্ধ করুন"
                className="w-10 h-10 -mr-2 rounded-full flex items-center justify-center text-slate-500 hover:bg-[#FAF8F4] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {forgotFeedback && (
              <div
                role="alert"
                className={`px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium border ${
                  forgotStatus === 'sent'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                {forgotFeedback}
              </div>
            )}

            {forgotStatus !== 'sent' ? (
              <form onSubmit={handleForgotPasswordSubmit} noValidate className="space-y-3.5">
                <div>
                  <label className="block text-sm font-semibold text-slate-800 mb-1">
                    মোবাইল নম্বর বা ইমেইল
                  </label>
                  <input
                    type="text"
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    placeholder="017XXXXXXXX বা ইমেইল"
                    className="w-full h-12 px-4 rounded-xl border border-[#DDD6C8] text-base text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20"
                  />
                </div>
                {forgotIdentifier.includes('@') && (
                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1">
                      নিবন্ধিত মোবাইল নম্বর (যাচাইয়ের জন্য)
                    </label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={11}
                      value={forgotVerifyMobile}
                      onChange={(e) => setForgotVerifyMobile(cleanBDPhoneNumber(e.target.value))}
                      placeholder="017XXXXXXXX"
                      className="w-full h-12 px-4 rounded-xl border border-[#DDD6C8] text-base text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-sm font-semibold text-slate-800 mb-1">
                    নতুন পাসওয়ার্ড
                  </label>
                  <div className="relative">
                    <input
                      type={showForgotPassword ? 'text' : 'password'}
                      value={forgotNewPassword}
                      onChange={(e) => setForgotNewPassword(e.target.value)}
                      placeholder="কমপক্ষে ৬ অক্ষর"
                      className="w-full h-12 pl-4 pr-12 rounded-xl border border-[#DDD6C8] text-base text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowForgotPassword((p) => !p)}
                      aria-label={showForgotPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                      className="absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 cursor-pointer"
                    >
                      {showForgotPassword ? (
                        <EyeOff className="w-5 h-5" />
                      ) : (
                        <Eye className="w-5 h-5" />
                      )}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={forgotStatus === 'submitting'}
                  className="w-full h-12 rounded-2xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {forgotStatus === 'submitting' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : null}
                  <span>
                    {forgotStatus === 'submitting' ? 'আপডেট হচ্ছে...' : 'পাসওয়ার্ড পরিবর্তন করুন'}
                  </span>
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setIsForgotModalOpen(false);
                  setForgotNewPassword('');
                }}
                className="w-full h-12 rounded-2xl bg-[#0F766E] text-white font-bold text-sm cursor-pointer"
              >
                লগইনে ফিরে যান
              </button>
            )}
          </div>
        </div>
      )}

      {/* Claim Guest Order Account Modal */}
      {isClaimModalOpen && (
        <div
          onClick={() => setIsClaimModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="অতিথি অ্যাকাউন্ট চালু করুন"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-3xl max-w-sm w-full p-5 sm:p-6 shadow-2xl border border-[#E6DFD3] space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-bold text-slate-900">অতিথি অ্যাকাউন্ট চালু করুন</h3>
              <button
                type="button"
                onClick={() => setIsClaimModalOpen(false)}
                aria-label="বন্ধ করুন"
                className="w-10 h-10 -mr-2 rounded-full flex items-center justify-center text-slate-500 hover:bg-[#FAF8F4] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              অর্ডার করার সময় দেওয়া মোবাইল নম্বর দিয়ে পাসওয়ার্ড সেট করুন।
            </p>
            {claimError && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs sm:text-sm font-medium flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{claimError}</span>
              </div>
            )}
            <form onSubmit={handleClaimGuestSubmit} noValidate className="space-y-3.5">
              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1">
                  অর্ডারের মোবাইল নম্বর
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={11}
                  value={claimMobile}
                  onChange={(e) => setClaimMobile(cleanBDPhoneNumber(e.target.value))}
                  placeholder="017XXXXXXXX"
                  className="w-full h-12 px-4 rounded-xl border border-[#DDD6C8] text-base text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1">
                  অর্ডার আইডি (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={claimOrderId}
                  onChange={(e) => setClaimOrderId(e.target.value)}
                  placeholder="KB-XXXXXX"
                  className="w-full h-12 px-4 rounded-xl border border-[#DDD6C8] text-base text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1">
                  নতুন পাসওয়ার্ড
                </label>
                <div className="relative">
                  <input
                    type={showClaimPassword ? 'text' : 'password'}
                    value={claimPassword}
                    onChange={(e) => setClaimPassword(e.target.value)}
                    placeholder="কমপক্ষে ৬ অক্ষর"
                    className="w-full h-12 pl-4 pr-12 rounded-xl border border-[#DDD6C8] text-base text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowClaimPassword((p) => !p)}
                    aria-label={showClaimPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 cursor-pointer"
                  >
                    {showClaimPassword ? (
                      <EyeOff className="w-5 h-5" />
                    ) : (
                      <Eye className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={claimLoading}
                className="w-full h-12 rounded-2xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {claimLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{claimLoading ? 'চালু হচ্ছে...' : 'চালু করে লগইন করুন'}</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AuthPageView;
