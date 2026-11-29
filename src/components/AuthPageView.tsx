import React, { useState, useEffect } from 'react';
import {
  User,
  Mail,
  Lock,
  Phone,
  ArrowRight,
  AlertCircle,
  CheckCircle,
  ShieldCheck,
  Eye,
  EyeOff,
  ArrowLeft,
  Truck,
  HelpCircle,
  Send,
  X,
  RotateCcw,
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
import { useLanguage } from '../context/LanguageContext';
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

export const AuthPageView: React.FC<AuthPageViewProps> = ({
  initialTab = 'login',
  onCustomerLogin,
  onBack,
  onNavigate,
  customLogoUrl,
}) => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'login' | 'register'>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const [name, setName] = useState('');
  const [emailOrPhone, setEmailOrPhone] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileRequired, setTurnstileRequired] = useState(false);
  const [turnstileReset, setTurnstileReset] = useState(0);

  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);
  useHistoryModal(isForgotModalOpen, () => setIsForgotModalOpen(false), 'auth-forgot-modal');
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotVerifyMobile, setForgotVerifyMobile] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotStatus, setForgotStatus] = useState<'idle' | 'submitting' | 'sent' | 'error'>('idle');
  const [forgotFeedback, setForgotFeedback] = useState<string | null>(null);

  const [isClaimModalOpen, setIsClaimModalOpen] = useState(false);
  useHistoryModal(isClaimModalOpen, () => setIsClaimModalOpen(false), 'auth-claim-modal');
  const [claimMobile, setClaimMobile] = useState('');
  const [claimOrderId, setClaimOrderId] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimLoading, setClaimLoading] = useState(false);
  const [showClaimPrompt, setShowClaimPrompt] = useState(false);

  const handleTabSwitch = (tab: 'login' | 'register') => {
    setActiveTab(tab);
    setErrorMessage(null);
    setSuccessMessage(null);
    setShowClaimPrompt(false);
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
    setIsLoading(true);

    try {
      const rawInput = emailOrPhone.trim();
      if (!rawInput) {
        setErrorMessage(t('অনুগ্রহ করে ইমেইল বা ফোন নম্বর দিন।', 'Please enter your email or phone number.'));
        setIsLoading(false);
        return;
      }
      if (!password) {
        setErrorMessage(t('অনুগ্রহ করে পাসওয়ার্ড লিখুন।', 'Please enter your password.'));
        setIsLoading(false);
        return;
      }

      if (turnstileRequired) {
        if (!turnstileToken) {
          setErrorMessage(t('দয়া করে নিরাপত্তা যাচাই (Turnstile) সম্পূর্ণ করুন।', 'Please complete the security check.'));
          setIsLoading(false);
          return;
        }
        const tv = await verifyTurnstileToken(turnstileToken);
        if (!tv.ok) {
          setErrorMessage(tv.error || t('নিরাপত্তা যাচাই ব্যর্থ হয়েছে।', 'Security verification failed.'));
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
        if (res.error === 'wrong_password') {
          setErrorMessage(t('পাসওয়ার্ড ভুল হয়েছে', 'Incorrect password'));
        } else if (res.error === 'account_not_found') {
          setErrorMessage(t('এই ইমেইল/মোবাইল দিয়ে কোনো অ্যাকাউন্ট নেই', 'No account exists with this email or mobile number'));
        } else {
          setErrorMessage(res.message || t('লগইন করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'Failed to sign in. Please try again.'));
        }
        setIsLoading(false);
        return;
      }

      const existingCustomer = res.customer;
      if (existingCustomer.isBlocked) {
        setErrorMessage(
          t(
            `আপনার অ্যাকাউন্ট সাময়িকভাবে বন্ধ আছে। কারণ: ${existingCustomer.blockReason || 'নিয়ম লঙ্ঘন'}`,
            `This account has been restricted. Reason: ${existingCustomer.blockReason || 'Manual restriction'}`
          )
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
      setSuccessMessage(t('স্বাগতম! সফলভাবে লগইন হয়েছে।', 'Welcome back! Signed in successfully.'));
      onCustomerLogin(existingCustomer);
      fetchCustomerOrdersFromDB(existingCustomer).catch(() => {});
    } catch (err) {
      console.error('Sign in error:', err);
      setErrorMessage(t('লগইন করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'Failed to sign in. Please try again.'));
      setIsLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!name.trim()) {
      setErrorMessage(t('অনুগ্রহ করে আপনার পুরো নাম লিখুন।', 'Please enter your full name.'));
      return;
    }

    const emailValidationErr = getEmailValidationError(email);
    if (emailValidationErr) {
      setErrorMessage(emailValidationErr);
      return;
    }

    const cleanMobileDigits = cleanBDPhoneNumber(mobile);
    if (!cleanMobileDigits || !isValidBDMobileNumber(cleanMobileDigits)) {
      setErrorMessage(
        getBDPhoneValidationError(cleanMobileDigits) ||
          t('অনুগ্রহ করে সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (০১৩-০১৯)।', 'Please enter a valid 11-digit mobile number starting with 013 to 019.')
      );
      return;
    }

    if (!password || password.length < 6) {
      setErrorMessage(t('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'Password must be at least 6 characters.'));
      return;
    }

    if (!acceptedTerms) {
      setErrorMessage(
        t('রেজিস্ট্রেশন করতে শর্তাবলী ও গোপনীয়তা নীতি মেনে নিন।', 'Please agree to the Terms of Service and Privacy Policy to register.')
      );
      return;
    }

    if (turnstileRequired && !turnstileToken) {
      setErrorMessage(t('দয়া করে নিরাপত্তা যাচাই (Turnstile) সম্পূর্ণ করুন।', 'Please complete the security check.'));
      return;
    }

    setIsLoading(true);
    if (turnstileRequired) {
      const tv = await verifyTurnstileToken(turnstileToken);
      if (!tv.ok) {
        setErrorMessage(tv.error || t('নিরাপত্তা যাচাই ব্যর্থ হয়েছে।', 'Security verification failed.'));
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
        if (res.error === 'duplicate_account') {
          setErrorMessage(
            t('এই ইমেইল/মোবাইল দিয়ে ইতিমধ্যে অ্যাকাউন্ট আছে', 'An account already exists with this email or mobile number')
          );
        } else {
          setErrorMessage(res.message || t('অ্যাকাউন্ট তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'Failed to create account. Please try again.'));
        }
        setIsLoading(false);
        return;
      }

      const newCustomer = res.customer;
      localStorage.setItem('kenax_current_customer', JSON.stringify(newCustomer));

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
      setSuccessMessage(t('আপনার অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে!', 'Account created successfully!'));
      onCustomerLogin(newCustomer);
    } catch (err) {
      console.error('Customer registration error:', err);
      setErrorMessage(t('অ্যাকাউন্ট তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'Failed to create account. Please try again.'));
      setIsLoading(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = forgotIdentifier.trim();
    if (!clean) {
      setForgotFeedback(t('দয়া করে আপনার নিবন্ধিত ইমেইল বা ফোন নম্বর দিন।', 'Please enter your registered email or phone number.'));
      setForgotStatus('error');
      return;
    }
    if (!forgotNewPassword || forgotNewPassword.length < 6) {
      setForgotFeedback(t('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'New password must be at least 6 characters.'));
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
      setForgotFeedback(
        t(
          'পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে! এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।',
          'Password updated successfully! You can now sign in with your new password.'
        )
      );
      setEmailOrPhone(clean);
      setPassword('');
    } else {
      setForgotStatus('error');
      setForgotFeedback(res.message);
    }
  };

  const handleClaimGuestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaimError(null);
    const digits = cleanBDPhoneNumber(claimMobile);
    if (!digits || !isValidBDMobileNumber(digits)) {
      setClaimError(t('অনুগ্রহ করে অর্ডারে ব্যবহৃত সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন।', 'Please enter the valid 11-digit mobile number used in your order.'));
      return;
    }
    if (!claimPassword || claimPassword.length < 6) {
      setClaimError(t('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'Password must be at least 6 characters.'));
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
      setClaimError(res.message || t('অ্যাকাউন্ট চালু করতে সমস্যা হয়েছে।', 'Could not claim guest account.'));
      return;
    }
    localStorage.setItem('kenax_current_customer', JSON.stringify(res.customer));
    setIsClaimModalOpen(false);
    onCustomerLogin(res.customer);
    fetchCustomerOrdersFromDB(res.customer).catch(() => {});
  };

  return (
    <div className="bg-[#FAF6F0] py-6 sm:py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-5">
        <div>
          <button
            type="button"
            onClick={onBack || (() => onNavigate('home'))}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#EDE7DD] hover:border-[#0E6B5C] text-xs font-semibold text-[#1B1B1B] hover:text-[#0E6B5C] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t('শপিংয়ে ফিরে যান', 'Back to Store')}</span>
          </button>
        </div>

        {/* Desktop Split Layout (items-stretch) / Mobile Photo Banner Above Form */}
        <div className="bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          {/* Left Half: Editorial Fashion Photo + Warm Scrim */}
          <div className="lg:col-span-5 relative min-h-[190px] sm:min-h-[240px] lg:min-h-[540px] overflow-hidden bg-[#FAF6F0]">
            <img
              src={heroEditorialImg}
              alt={t('কেনাক্স বিডি', 'KenaX BD')}
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#1B1B1B]/75 via-[#1B1B1B]/25 to-transparent" />
            <div className="relative z-10 h-full p-6 sm:p-8 flex flex-col justify-between">
              <div className="inline-flex bg-white/95 px-3 py-1.5 rounded-xl w-fit border border-[#EDE7DD]">
                <KenaXLogo size="sm" theme="auto" customLogoUrl={customLogoUrl} />
              </div>
              <div className="space-y-2 text-white">
                <h2 className="sf-serif text-2xl sm:text-3xl font-bold leading-snug">
                  {t('স্বাগতম কেনাক্স বিডিতে', 'Welcome to KenaX BD')}
                </h2>
                <p className="text-xs sm:text-sm text-white/90">
                  {t('এক ক্লিকে অর্ডার ট্র্যাক করুন, ঠিকানা সংরক্ষণ করুন এবং দ্রুত চেকআউট করুন।', 'Track orders, save addresses, and check out faster across Bangladesh.')}
                </p>
              </div>
            </div>
          </div>

          {/* Right Half: White Form */}
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between space-y-6">
            <div className="space-y-6">
              <h1 className="sf-serif text-2xl sm:text-3xl font-bold text-[#1B1B1B]">
                {activeTab === 'login'
                  ? t('অ্যাকাউন্টে লগইন করুন', 'Sign In')
                  : t('নতুন অ্যাকাউন্ট তৈরি করুন', 'Create Account')}
              </h1>

              {/* Clean Deep Teal Underline Toggle (NO dark box) */}
              <div className="flex border-b border-[#EDE7DD]">
                <button
                  type="button"
                  onClick={() => handleTabSwitch('login')}
                  className={`flex-1 pb-3 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
                    activeTab === 'login'
                      ? 'border-[#0E6B5C] text-[#0E6B5C]'
                      : 'border-transparent text-[#9A968F] hover:text-[#1B1B1B]'
                  }`}
                >
                  {t('লগইন', 'Sign In')}
                </button>
                <button
                  type="button"
                  onClick={() => handleTabSwitch('register')}
                  className={`flex-1 pb-3 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
                    activeTab === 'register'
                      ? 'border-[#0E6B5C] text-[#0E6B5C]'
                      : 'border-transparent text-[#9A968F] hover:text-[#1B1B1B]'
                  }`}
                >
                  {t('রেজিস্টার', 'Register')}
                </button>
              </div>

              {errorMessage && (
                <div className="p-3.5 rounded-xl bg-[#FDF5E4] border border-[#E9A426]/50 text-[#1B1B1B] text-xs space-y-2">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#9A6708]" />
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
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E6B5C] text-white font-semibold text-xs hover:bg-[#0B564A] cursor-pointer"
                    >
                      <span>{t('অর্ডার করা মোবাইল দিয়ে পাসওয়ার্ড সেট করুন', 'Set Password Using Order Mobile')}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {successMessage && (
                <div className="p-3.5 rounded-xl bg-[#ECF5F3] border border-[#0E6B5C]/30 text-[#1E7A46] text-xs flex items-center gap-2.5">
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  <span className="font-semibold">{successMessage}</span>
                </div>
              )}

              {activeTab === 'login' ? (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#1B1B1B] mb-1.5">
                      {t('ইমেইল বা মোবাইল নম্বর', 'Email or Mobile Number')}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9A968F]" />
                      <input
                        type="text"
                        required
                        value={emailOrPhone}
                        onChange={(e) => setEmailOrPhone(e.target.value)}
                        placeholder={t('017XXXXXXXX বা yourname@gmail.com', '017XXXXXXXX or yourname@gmail.com')}
                        className="w-full pl-10 pr-3 py-3 rounded-xl border border-[#EDE7DD] bg-white text-sm text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold text-[#1B1B1B]">
                        {t('পাসওয়ার্ড', 'Password')}
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setIsForgotModalOpen(true);
                          setForgotIdentifier(emailOrPhone);
                          setForgotStatus('idle');
                          setForgotFeedback(null);
                        }}
                        className="text-xs font-semibold text-[#0E6B5C] hover:underline cursor-pointer"
                      >
                        {t('পাসওয়ার্ড ভুলে গেছেন?', 'Forgot password?')}
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9A968F]" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-10 pr-10 py-3 rounded-xl border border-[#EDE7DD] bg-white text-sm text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9A968F] hover:text-[#1B1B1B] p-1 cursor-pointer"
                        aria-label="Toggle password visibility"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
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
                    className="w-full py-3.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {isLoading ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>{t('লগইন করুন', 'Sign In')}</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>

                  <div className="pt-1 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setClaimMobile(cleanBDPhoneNumber(emailOrPhone));
                        setClaimOrderId('');
                        setClaimPassword('');
                        setClaimError(null);
                        setIsClaimModalOpen(true);
                      }}
                      className="text-xs font-semibold text-[#0E6B5C] hover:underline cursor-pointer"
                    >
                      {t('অতিথি হিসেবে অর্ডার করেছেন? মোবাইল দিয়ে পাসওয়ার্ড সেট করুন', 'Ordered as a guest? Set a password using your order mobile')}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleRegister} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#1B1B1B] mb-1.5">
                        {t('আপনার নাম', 'Full Name')}
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9A968F]" />
                        <input
                          type="text"
                          required
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder={t('যেমন: তানভির হোসেন', 'e.g. Tanvir Hossain')}
                          className="w-full pl-10 pr-3 py-3 rounded-xl border border-[#EDE7DD] bg-white text-sm text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#1B1B1B] mb-1.5">
                        {t('মোবাইল নম্বর', 'Mobile Number')}
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9A968F]" />
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={11}
                          required
                          value={mobile}
                          onChange={(e) => setMobile(cleanBDPhoneNumber(e.target.value))}
                          placeholder="017XXXXXXXX"
                          className="w-full pl-10 pr-3 py-3 rounded-xl border border-[#EDE7DD] bg-white text-sm text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#1B1B1B] mb-1.5">
                      {t('ইমেইল ঠিকানা', 'Email Address')}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9A968F]" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="yourname@gmail.com"
                        className="w-full pl-10 pr-3 py-3 rounded-xl border border-[#EDE7DD] bg-white text-sm text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#1B1B1B] mb-1.5">
                      {t('নতুন পাসওয়ার্ড', 'Password')}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9A968F]" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t('কমপক্ষে ৬ অক্ষর', 'Minimum 6 characters')}
                        className="w-full pl-10 pr-10 py-3 rounded-xl border border-[#EDE7DD] bg-white text-sm text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9A968F] hover:text-[#1B1B1B] p-1 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-[#5C5A57] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      required
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-[#EDE7DD] accent-[#0E6B5C] cursor-pointer"
                    />
                    <span>
                      {t('আমি ', 'I agree to the ')}
                      <button
                        type="button"
                        onClick={() => onNavigate('terms')}
                        className="font-semibold text-[#0E6B5C] hover:underline cursor-pointer"
                      >
                        {t('শর্তাবলী', 'Terms')}
                      </button>
                      {t(' এবং ', ' and ')}
                      <button
                        type="button"
                        onClick={() => onNavigate('privacy')}
                        className="font-semibold text-[#0E6B5C] hover:underline cursor-pointer"
                      >
                        {t('গোপনীয়তা নীতি', 'Privacy Policy')}
                      </button>
                      {t(' মেনে নিচ্ছি।', '.')}
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {isLoading ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>{t('অ্যাকাউন্ট তৈরি করুন', 'Create Account')}</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>

            {/* 3 Trust Points in One Horizontal Row */}
            <div className="pt-5 border-t border-[#EDE7DD] grid grid-cols-3 gap-2 text-center">
              <div className="flex flex-col sm:flex-row items-center justify-center gap-1.5 text-[11px] font-medium text-[#5C5A57]">
                <Truck className="w-4 h-4 text-[#0E6B5C] shrink-0" />
                <span>{t('ক্যাশ অন ডেলিভারি', 'Cash on Delivery')}</span>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-1.5 text-[11px] font-medium text-[#5C5A57]">
                <RotateCcw className="w-4 h-4 text-[#0E6B5C] shrink-0" />
                <span>{t('৭ দিনে রিটার্ন', '7-Day Return')}</span>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-1.5 text-[11px] font-medium text-[#5C5A57]">
                <ShieldCheck className="w-4 h-4 text-[#0E6B5C] shrink-0" />
                <span>{t('নিরাপদ তথ্য', 'Private & Secure')}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Inline Forgot Password Modal (Real Account Store Reset) */}
      {isForgotModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#1B1B1B]/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-6 shadow-2xl border border-[#EDE7DD] space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HelpCircle className="w-5 h-5 text-[#0E6B5C]" />
                <h3 className="sf-serif text-base font-bold text-[#1B1B1B]">
                  {t('পাসওয়ার্ড রিসেট করুন', 'Reset Password')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsForgotModalOpen(false)}
                className="p-1 text-[#9A968F] hover:text-[#1B1B1B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#5C5A57] leading-relaxed">
              {t('আপনার নিবন্ধিত ইমেইল বা মোবাইল নম্বর এবং নতুন পাসওয়ার্ড লিখুন।', 'Enter your registered email or mobile number and choose a new password.')}
            </p>

            {forgotFeedback && (
              <div
                className={`p-3 rounded-xl text-xs leading-relaxed border ${
                  forgotStatus === 'sent'
                    ? 'bg-[#ECF5F3] border-[#0E6B5C]/30 text-[#0E6B5C]'
                    : 'bg-[#FDF5E4] border-[#E9A426]/50 text-[#1B1B1B]'
                }`}
              >
                {forgotFeedback}
              </div>
            )}

            {forgotStatus !== 'sent' ? (
              <form onSubmit={handleForgotPasswordSubmit} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#1B1B1B] mb-1">
                    {t('ইমেইল বা মোবাইল নম্বর', 'Email or Mobile')}
                  </label>
                  <input
                    type="text"
                    required
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    placeholder={t('017XXXXXXXX বা ইমেইল', '017XXXXXXXX or Email')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] text-xs text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                  />
                </div>
                {forgotIdentifier.includes('@') && (
                  <div>
                    <label className="block text-[11px] font-semibold text-[#1B1B1B] mb-1">
                      {t('নিবন্ধিত মোবাইল নম্বর (যাচাইয়ের জন্য)', 'Registered Mobile (for verification)')}
                    </label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={11}
                      value={forgotVerifyMobile}
                      onChange={(e) => setForgotVerifyMobile(cleanBDPhoneNumber(e.target.value))}
                      placeholder="017XXXXXXXX"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] text-xs text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-semibold text-[#1B1B1B] mb-1">
                    {t('নতুন পাসওয়ার্ড', 'New Password')}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={forgotNewPassword}
                    onChange={(e) => setForgotNewPassword(e.target.value)}
                    placeholder={t('কমপক্ষে ৬ অক্ষর', 'Minimum 6 characters')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] text-xs text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={forgotStatus === 'submitting'}
                  className="w-full py-2.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{forgotStatus === 'submitting' ? t('আপডেট হচ্ছে...', 'Updating...') : t('পাসওয়ার্ড পরিবর্তন করুন', 'Update Password')}</span>
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setIsForgotModalOpen(false);
                  setForgotNewPassword('');
                }}
                className="w-full py-2.5 rounded-xl bg-[#0E6B5C] text-white font-semibold text-xs cursor-pointer"
              >
                {t('লগইনে ফিরে যান', 'Back to Sign In')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Claim Guest Order Account Modal */}
      {isClaimModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#1B1B1B]/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-6 shadow-2xl border border-[#EDE7DD] space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="sf-serif text-base font-bold text-[#1B1B1B]">
                {t('অতিথি অ্যাকাউন্ট চালু করুন', 'Claim Guest Order Account')}
              </h3>
              <button
                type="button"
                onClick={() => setIsClaimModalOpen(false)}
                className="p-1 text-[#9A968F] hover:text-[#1B1B1B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#5C5A57] leading-relaxed">
              {t(
                'অর্ডার করার সময় ব্যবহৃত মোবাইল নম্বর দিয়ে একটি পাসওয়ার্ড সেট করুন — আপনার সব অর্ডার ড্যাশবোর্ডে দেখাবে।',
                'Set a password using the mobile number from your order to access all your orders in your dashboard.'
              )}
            </p>
            {claimError && (
              <div className="p-3 rounded-xl bg-[#FDF5E4] border border-[#E9A426]/50 text-[#1B1B1B] text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#9A6708]" />
                <span>{claimError}</span>
              </div>
            )}
            <form onSubmit={handleClaimGuestSubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#1B1B1B] mb-1">
                  {t('অর্ডারের মোবাইল নম্বর', 'Order Mobile Number')}
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={11}
                  required
                  value={claimMobile}
                  onChange={(e) => setClaimMobile(cleanBDPhoneNumber(e.target.value))}
                  placeholder="017XXXXXXXX"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] text-xs text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#1B1B1B] mb-1">
                  {t('অর্ডার আইডি (ঐচ্ছিক)', 'Order ID (Optional)')}
                </label>
                <input
                  type="text"
                  value={claimOrderId}
                  onChange={(e) => setClaimOrderId(e.target.value)}
                  placeholder="KB-XXXXXX"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] text-xs text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#1B1B1B] mb-1">
                  {t('নতুন পাসওয়ার্ড সেট করুন', 'Set New Password')}
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={claimPassword}
                  onChange={(e) => setClaimPassword(e.target.value)}
                  placeholder={t('কমপক্ষে ৬ অক্ষর', 'Minimum 6 characters')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] text-xs text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                />
              </div>
              <button
                type="submit"
                disabled={claimLoading}
                className="w-full py-2.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <span>{claimLoading ? t('চালু হচ্ছে...', 'Activating...') : t('অ্যাকাউন্ট চালু করে লগইন করুন', 'Activate & Sign In')}</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AuthPageView;
