import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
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
  Truck,
  RotateCcw,
  KeyRound,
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
import { getEnvStorageKey } from '../lib/appEnv';
import authLifestyleImg from '../assets/images/kenax_auth_lifestyle_1798301661653.jpg';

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

function persistCustomerSession(customer: CustomerRecord): void {
  const serialized = JSON.stringify(customer);
  try {
    localStorage.setItem('kenax_current_customer', serialized);
    localStorage.setItem(getEnvStorageKey('kenax_current_customer'), serialized);
  } catch {}
}

function getPasswordStrengthLabel(pwd: string): { label: string; colorClass: string } | null {
  if (!pwd) return null;
  if (pwd.length < 6) return { label: 'কমপক্ষে ৬ অক্ষর দিন', colorClass: 'text-rose-600' };
  const hasMix = /[A-Za-z]/.test(pwd) && /[0-9]/.test(pwd);
  if (pwd.length >= 8 && hasMix) {
    return { label: 'শক্তিশালী পাসওয়ার্ড', colorClass: 'text-[#0F766E]' };
  }
  return { label: 'ভালো পাসওয়ার্ড', colorClass: 'text-amber-700' };
}

export const AuthPageView: React.FC<AuthPageViewProps> = ({
  initialTab = 'login',
  onCustomerLogin,
  onBack,
  onNavigate,
  customLogoUrl,
}) => {
  const [activeTab, setActiveTab] = useState<'login' | 'register'>(initialTab);
  const [visualLoadFailed, setVisualLoadFailed] = useState(false);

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
    if (tab === activeTab) return;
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

  const handleOpenClaimModal = () => {
    setClaimMobile(cleanBDPhoneNumber(emailOrPhone));
    setClaimOrderId('');
    setClaimPassword('');
    setClaimError(null);
    setShowClaimPassword(false);
    setIsClaimModalOpen(true);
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

      persistCustomerSession(existingCustomer);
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
      persistCustomerSession(newCustomer);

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
    persistCustomerSession(res.customer);
    setIsClaimModalOpen(false);
    onCustomerLogin(res.customer);
    fetchCustomerOrdersFromDB(res.customer).catch(() => {});
  };

  const passwordStrength = activeTab === 'register' ? getPasswordStrengthLabel(password) : null;

  return (
    <div className="min-h-[calc(100vh-76px)] bg-[#FAF8F4] py-5 sm:py-10 lg:py-12 px-4 sm:px-6 lg:px-8 flex flex-col justify-center">
      <div className="w-full max-w-[1040px] mx-auto space-y-4 sm:space-y-5">
        {/* Top back action */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack || (() => onNavigate('home'))}
            className="inline-flex min-h-[44px] items-center gap-2 px-4 rounded-xl bg-white border border-[#E6DFD3] hover:border-[#0F766E] text-sm font-semibold text-slate-800 hover:text-[#0F766E] transition-colors cursor-pointer shadow-[0_2px_10px_-6px_rgba(15,23,42,0.1)]"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">শপে ফিরুন</span>
          </button>
        </div>

        {/* Premium Split Card: Brand Visual Left (Desktop) | Clean Form Right */}
        <div className="bg-white rounded-3xl border border-[#E6DFD3] shadow-[0_20px_50px_-18px_rgba(15,118,110,0.16)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          {/* Desktop Brand Visual Panel */}
          <div className="hidden lg:block lg:col-span-5 relative overflow-hidden bg-[#0E4F4A] min-h-[600px]">
            {!visualLoadFailed ? (
              <img
                src={authLifestyleImg}
                alt="কেনাক্স বিডি লাইফস্টাইল কালেকশন"
                referrerPolicy="no-referrer"
                onError={() => setVisualLoadFailed(true)}
                className="absolute inset-0 w-full h-full object-cover object-center"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-[#0F766E] via-[#0B5A54] to-[#083B37]" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#082B28]/90 via-[#082B28]/25 to-[#082B28]/20" />

            <div className="relative z-10 h-full p-8 xl:p-9 flex flex-col justify-between">
              {/* Brand Logo */}
              <div className="inline-flex items-center bg-white/95 backdrop-blur-sm px-4 py-2.5 rounded-2xl w-fit shadow-md border border-white/60">
                <KenaXLogo size="sm" theme="auto" customLogoUrl={customLogoUrl} />
              </div>

              {/* Editorial Brand Message */}
              <div className="space-y-4 text-white">
                <div className="h-1 w-10 rounded-full bg-[#F2A007]" aria-hidden="true" />
                <h2 className="text-[28px] font-bold leading-snug tracking-tight">
                  বিশ্বস্ত কেনাকাটা, এখন আরও সহজ
                </h2>
                <p className="text-sm text-white/90 leading-relaxed max-w-[30ch]">
                  অর্ডার ট্র্যাক করুন, পছন্দের ঠিকানা সেভ রাখুন এবং এক ক্লিকে দ্রুত অর্ডার করুন।
                </p>
                <div className="pt-3 border-t border-white/20 flex items-center gap-3 text-xs font-medium text-white/90">
                  <span>ক্যাশ অন ডেলিভারি</span>
                  <span aria-hidden="true" className="text-[#F2A007]">·</span>
                  <span>সহজ রিটার্ন</span>
                  <span aria-hidden="true" className="text-[#F2A007]">·</span>
                  <span>নিরাপদ তথ্য</span>
                </div>
              </div>
            </div>
          </div>

          {/* Form Side (Desktop Right | Mobile Full Single Column) */}
          <div className="lg:col-span-7 p-5 sm:p-8 lg:p-10 xl:p-12 flex flex-col justify-between gap-6">
            <div className="space-y-5">
              {/* Mobile Logo + Heading */}
              <div className="space-y-2">
                <div className="lg:hidden mb-3">
                  <KenaXLogo size="sm" theme="auto" customLogoUrl={customLogoUrl} />
                </div>
                <h1 className="text-2xl sm:text-[28px] font-bold text-slate-900 leading-tight">
                  {activeTab === 'login' ? 'অ্যাকাউন্টে লগইন করুন' : 'নতুন অ্যাকাউন্ট খুলুন'}
                </h1>
                <p className="text-sm text-slate-600">
                  {activeTab === 'login'
                    ? 'আপনার মোবাইল নম্বর বা ইমেইল দিয়ে প্রবেশ করুন'
                    : 'কয়েক সেকেন্ডে আপনার ফ্রি অ্যাকাউন্ট তৈরি করুন'}
                </p>
              </div>

              {/* Animated Segmented Tab Switch */}
              <div
                role="tablist"
                aria-label="লগইন বা রেজিস্টার"
                className="relative grid grid-cols-2 p-1.5 rounded-2xl bg-[#FAF8F4] border border-[#E6DFD3]"
              >
                {(['login', 'register'] as const).map((tab) => {
                  const isActive = activeTab === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => handleTabSwitch(tab)}
                      className={`relative z-10 min-h-[46px] rounded-xl text-sm font-bold transition-colors duration-200 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${
                        isActive ? 'text-white' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="auth-page-active-tab"
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-0 -z-10 rounded-xl bg-[#0F766E] shadow-[0_6px_16px_-6px_rgba(15,118,110,0.5)]"
                        />
                      )}
                      {tab === 'login' ? 'লগইন' : 'নতুন অ্যাকাউন্ট'}
                    </button>
                  );
                })}
              </div>

              {/* Accessible Feedback Banners */}
              <AnimatePresence initial={false}>
                {errorMessage && (
                  <motion.div
                    key="auth-error"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18 }}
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
                        onClick={handleOpenClaimModal}
                        className="inline-flex min-h-[40px] items-center gap-1.5 px-4 rounded-xl bg-[#0F766E] text-white font-semibold text-xs hover:bg-[#0D655E] cursor-pointer"
                      >
                        <span>অর্ডারের মোবাইল দিয়ে পাসওয়ার্ড সেট করুন</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    )}
                  </motion.div>
                )}

                {successMessage && (
                  <motion.div
                    key="auth-success"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18 }}
                    role="status"
                    aria-live="polite"
                    className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900"
                  >
                    <CheckCircle2 className="w-5 h-5 shrink-0 text-[#0F766E]" />
                    <span>{successMessage}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Smooth Animated Form Body */}
              <AnimatePresence mode="wait" initial={false}>
                {activeTab === 'login' ? (
                  <motion.form
                    key="login-form"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    onSubmit={handleLogin}
                    noValidate
                    className="space-y-4"
                  >
                    <div>
                      <label
                        htmlFor="page-login-identifier"
                        className="block text-sm font-semibold text-slate-800 mb-1.5"
                      >
                        মোবাইল নম্বর বা ইমেইল
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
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
                          className={`w-full h-12 pl-11 pr-4 rounded-xl border bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 transition-all ${
                            fieldErrors.identifier
                              ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100'
                              : 'border-[#DDD6C8] focus:border-[#0F766E] focus:ring-[#0F766E]/12'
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
                        <Lock className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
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
                          className={`w-full h-12 pl-11 pr-12 rounded-xl border bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 transition-all ${
                            fieldErrors.password
                              ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100'
                              : 'border-[#DDD6C8] focus:border-[#0F766E] focus:ring-[#0F766E]/12'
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
                      className="w-full h-[52px] rounded-2xl bg-[#0F766E] hover:bg-[#0D655E] active:scale-[0.99] text-white font-bold text-base flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 shadow-[0_8px_20px_-8px_rgba(15,118,110,0.55)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#0F766E]/25"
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

                    {/* Guest Order Password Setup Link */}
                    <button
                      type="button"
                      onClick={handleOpenClaimModal}
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-[#FAF8F4] hover:bg-[#F3EDE0] border border-[#E6DFD3] flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <KeyRound className="w-4 h-4 text-[#C68100] shrink-0" />
                        <span className="text-xs sm:text-sm font-semibold text-slate-800 truncate">
                          আগে অতিথি হিসেবে অর্ডার করেছেন? পাসওয়ার্ড সেট করুন
                        </span>
                      </span>
                      <ArrowRight className="w-4 h-4 text-[#0F766E] shrink-0" />
                    </button>
                  </motion.form>
                ) : (
                  <motion.form
                    key="register-form"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    onSubmit={handleRegister}
                    noValidate
                    className="space-y-4"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="page-reg-name"
                          className="block text-sm font-semibold text-slate-800 mb-1.5"
                        >
                          পুরো নাম
                        </label>
                        <div className="relative">
                          <User className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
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
                            className={`w-full h-12 pl-11 pr-4 rounded-xl border bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 transition-all ${
                              fieldErrors.name
                                ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100'
                                : 'border-[#DDD6C8] focus:border-[#0F766E] focus:ring-[#0F766E]/12'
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
                          <Phone className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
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
                            className={`w-full h-12 pl-11 pr-4 rounded-xl border bg-white text-base text-slate-900 placeholder:text-slate-400 tabular-nums focus:outline-none focus:ring-4 transition-all ${
                              fieldErrors.mobile
                                ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100'
                                : 'border-[#DDD6C8] focus:border-[#0F766E] focus:ring-[#0F766E]/12'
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
                        <Mail className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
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
                          className={`w-full h-12 pl-11 pr-4 rounded-xl border bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 transition-all ${
                            fieldErrors.email
                              ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100'
                              : 'border-[#DDD6C8] focus:border-[#0F766E] focus:ring-[#0F766E]/12'
                          }`}
                        />
                      </div>
                      {fieldErrors.email && (
                        <p className="text-xs font-medium text-rose-700 mt-1.5">{fieldErrors.email}</p>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="page-reg-password"
                          className="block text-sm font-semibold text-slate-800"
                        >
                          পাসওয়ার্ড
                        </label>
                        {passwordStrength && (
                          <span className={`text-xs font-semibold ${passwordStrength.colorClass}`}>
                            {passwordStrength.label}
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <Lock className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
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
                          className={`w-full h-12 pl-11 pr-12 rounded-xl border bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 transition-all ${
                            fieldErrors.password
                              ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100'
                              : 'border-[#DDD6C8] focus:border-[#0F766E] focus:ring-[#0F766E]/12'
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
                      className="w-full h-[52px] rounded-2xl bg-[#0F766E] hover:bg-[#0D655E] active:scale-[0.99] text-white font-bold text-base flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 shadow-[0_8px_20px_-8px_rgba(15,118,110,0.55)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#0F766E]/25"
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
                  </motion.form>
                )}
              </AnimatePresence>
            </div>

            {/* Trust Row: COD / Easy Return / Secure */}
            <div className="pt-5 border-t border-[#ECE6DA] grid grid-cols-3 gap-2 sm:gap-4">
              <div className="flex flex-col sm:flex-row items-center justify-center gap-1.5 sm:gap-2 text-center sm:text-left">
                <span className="w-8 h-8 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                  <Truck className="w-4 h-4" />
                </span>
                <span className="text-[11px] sm:text-xs font-semibold text-slate-700 leading-tight">
                  ক্যাশ অন ডেলিভারি
                </span>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-1.5 sm:gap-2 text-center sm:text-left">
                <span className="w-8 h-8 rounded-xl bg-[#F2A007]/15 text-[#9A6300] flex items-center justify-center shrink-0">
                  <RotateCcw className="w-4 h-4" />
                </span>
                <span className="text-[11px] sm:text-xs font-semibold text-slate-700 leading-tight">
                  সহজ রিটার্ন
                </span>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-1.5 sm:gap-2 text-center sm:text-left">
                <span className="w-8 h-8 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </span>
                <span className="text-[11px] sm:text-xs font-semibold text-slate-700 leading-tight">
                  নিরাপদ তথ্য
                </span>
              </div>
            </div>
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
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.18 }}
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
                    className="w-full h-12 px-4 rounded-xl border border-[#DDD6C8] text-base text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-4 focus:ring-[#0F766E]/12"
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
                      className="w-full h-12 px-4 rounded-xl border border-[#DDD6C8] text-base text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E] focus:ring-4 focus:ring-[#0F766E]/12"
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
                      className="w-full h-12 pl-4 pr-12 rounded-xl border border-[#DDD6C8] text-base text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-4 focus:ring-[#0F766E]/12"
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
          </motion.div>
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
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.18 }}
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
                  className="w-full h-12 px-4 rounded-xl border border-[#DDD6C8] text-base text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E] focus:ring-4 focus:ring-[#0F766E]/12"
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
                  className="w-full h-12 px-4 rounded-xl border border-[#DDD6C8] text-base text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-4 focus:ring-[#0F766E]/12"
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
                    className="w-full h-12 pl-4 pr-12 rounded-xl border border-[#DDD6C8] text-base text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-4 focus:ring-[#0F766E]/12"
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
          </motion.div>
        </div>
      )}
    </div>
  );
};

export default AuthPageView;
