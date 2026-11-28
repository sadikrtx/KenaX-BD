import React, { useState, useEffect } from 'react';
import {
  User,
  Mail,
  Lock,
  Phone,
  ArrowRight,
  AlertCircle,
  CheckCircle,
  X,
  ShieldCheck,
  Eye,
  EyeOff,
  Truck,
  RotateCcw,
} from 'lucide-react';
import { CustomerRecord, StaffUser } from '../types';
import {
  saveCustomerToDB,
  getCustomersFromDB,
  fetchCustomerRecordFromDB,
  fetchCustomerOrdersFromDB,
  normalizePhoneNumber,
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
import { useLanguage } from '../context/LanguageContext';
import { TurnstileWidget, verifyTurnstileToken } from './TurnstileWidget';

interface CustomerAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCustomerLogin: (customer: CustomerRecord) => void;
  onStaffLogin?: (staff: StaffUser) => void;
  staffList?: StaffUser[];
  initialTab?: 'login' | 'register';
}

export const CustomerAuthModal: React.FC<CustomerAuthModalProps> = ({
  isOpen,
  onClose,
  onCustomerLogin,
  initialTab = 'login',
}) => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'login' | 'register'>(initialTab);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setErrorMessage(null);
      setSuccessMessage(null);
    }
  }, [isOpen, initialTab]);

  const [name, setName] = useState('');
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

  if (!isOpen) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (turnstileRequired) {
      if (!turnstileToken) {
        setErrorMessage(t('দয়া করে নিরাপত্তা যাচাই (Turnstile) সম্পূর্ণ করুন।', 'Please complete the security check.'));
        return;
      }
      setIsLoading(true);
      const tv = await verifyTurnstileToken(turnstileToken);
      if (!tv.ok) {
        setErrorMessage(tv.error || t('নিরাপত্তা যাচাই ব্যর্থ হয়েছে।', 'Security verification failed.'));
        setTurnstileReset((r) => r + 1);
        setIsLoading(false);
        return;
      }
    } else {
      setIsLoading(true);
    }

    try {
      const rawInput = email.trim();
      const cleanInput = rawInput.toLowerCase();
      const cleanDigits = normalizePhoneNumber(rawInput);

      let allCustomers: CustomerRecord[] = [];
      try {
        allCustomers = await getCustomersFromDB();
      } catch (err) {
        console.warn('[CustomerAuthModal] Customer lookup from Firestore failed:', err);
      }

      const existingCustomer = allCustomers.find((c) => {
        const emailMatch = Boolean(c.email && c.email.trim().toLowerCase() === cleanInput);
        const custDigits = normalizePhoneNumber(c.mobile);
        const phoneMatch = Boolean(
          cleanDigits.length >= 7 &&
            (custDigits === cleanDigits ||
              (cleanDigits.length >= 10 && custDigits.endsWith(cleanDigits.slice(-10))) ||
              (custDigits.length >= 10 && cleanDigits.endsWith(custDigits.slice(-10))))
        );
        return emailMatch || phoneMatch;
      });

      if (!existingCustomer) {
        if (cleanInput.includes('@')) {
          setEmail(cleanInput);
        } else if (cleanDigits.length >= 7) {
          setMobile(rawInput);
        }
        setErrorMessage(
          t(
            'আপনার তথ্যে কোনো সক্রিয় অ্যাকাউন্ট পাওয়া যায়নি। নতুন অ্যাকাউন্ট তৈরি করুন।',
            'No active account found. Please create a new account.'
          )
        );
        setActiveTab('register');
        setIsLoading(false);
        return;
      }

      if (existingCustomer.isBlocked) {
        setErrorMessage(
          t(
            `অ্যাকাউন্ট সাময়িকভাবে বন্ধ আছে। কারণ: ${existingCustomer.blockReason || 'নিয়ম লঙ্ঘন'}`,
            `This account has been restricted. Reason: ${existingCustomer.blockReason || 'Manual restriction'}`
          )
        );
        setIsLoading(false);
        return;
      }

      if (existingCustomer.password && existingCustomer.password !== password) {
        setErrorMessage(t('পাসওয়ার্ড সঠিক নয়। আবার চেষ্টা করুন।', 'Incorrect password. Please try again.'));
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
      onClose();

      fetchCustomerRecordFromDB(existingCustomer.id).catch(() => {});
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
          t('অনুগ্রহ করে সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন।', 'Please enter a valid 11-digit mobile number starting with 013 to 019.')
      );
      return;
    }
    if (!password || password.length < 8) {
      setErrorMessage(t('পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।', 'Password must be at least 8 characters.'));
      return;
    }
    if (!acceptedTerms) {
      setErrorMessage(t('শর্তাবলী ও গোপনীয়তা নীতি মেনে নিন।', 'Please agree to the Terms and Privacy Policy.'));
      return;
    }

    if (turnstileRequired) {
      if (!turnstileToken) {
        setErrorMessage(t('দয়া করে নিরাপত্তা যাচাই (Turnstile) সম্পূর্ণ করুন।', 'Please complete the security check.'));
        return;
      }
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

      let allCustomers: CustomerRecord[] = [];
      try {
        allCustomers = await getCustomersFromDB();
      } catch (err) {
        console.warn('[CustomerAuthModal] Customer DB fetch during registration failed:', err);
      }

      const duplicateEmail = allCustomers.find(
        (c) => c.email && c.email.trim().toLowerCase() === cleanEmail
      );
      if (duplicateEmail) {
        setErrorMessage(t('এই ইমেইল দিয়ে ইতোমধ্যে অ্যাকাউন্ট তৈরি আছে।', 'An account with this email already exists.'));
        setIsLoading(false);
        return;
      }

      const duplicatePhone = allCustomers.find((c) => {
        const custDigits = (c.mobile || '').replace(/[^0-9]/g, '');
        if (!custDigits || !cleanMobileDigits) return false;
        return (
          custDigits === cleanMobileDigits ||
          (cleanMobileDigits.length >= 10 && custDigits.endsWith(cleanMobileDigits.slice(-10))) ||
          (custDigits.length >= 10 && cleanMobileDigits.endsWith(custDigits.slice(-10)))
        );
      });
      if (duplicatePhone) {
        setErrorMessage(t('এই মোবাইল নম্বর দিয়ে ইতোমধ্যে অ্যাকাউন্ট তৈরি আছে।', 'An account with this mobile number already exists.'));
        setIsLoading(false);
        return;
      }

      const localCart = (() => {
        try {
          const s = localStorage.getItem('kenax_cart');
          return s ? JSON.parse(s) : [];
        } catch {
          return [];
        }
      })();
      const localWishlist = (() => {
        try {
          const s = localStorage.getItem('kenax_wishlist');
          return s ? JSON.parse(s) : [];
        } catch {
          return [];
        }
      })();
      const localAddrs = (() => {
        try {
          const s = localStorage.getItem('kenax_saved_addresses');
          return s ? JSON.parse(s) : [];
        } catch {
          return [];
        }
      })();

      const newCustomer: CustomerRecord = {
        id: `cust-${Date.now()}`,
        name: name.trim(),
        email: cleanEmail,
        mobile: cleanMobileDigits,
        phone: cleanMobileDigits,
        password,
        cart: localCart,
        wishlist: localWishlist,
        addresses: localAddrs,
        savedAddresses: localAddrs,
        orderIds: [],
        totalOrders: 0,
        totalSpent: 0,
        isBlocked: false,
        registeredAt: new Date().toISOString(),
        isV2Account: true,
      };

      await saveCustomerToDB(newCustomer, { isNewRegistration: true });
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
      setSuccessMessage(t('অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে!', 'Account created successfully!'));
      onCustomerLogin(newCustomer);
      onClose();
    } catch (err) {
      console.error('Customer registration error:', err);
      setErrorMessage(t('অ্যাকাউন্ট তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'Failed to create account. Please try again.'));
      setIsLoading(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[#1B1B1B]/45 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white rounded-xl border border-[#EDE7DD] shadow-2xl overflow-hidden my-auto"
      >
        {/* Warm Ivory Header */}
        <div className="px-6 py-4 bg-[#FAF6F0] border-b border-[#EDE7DD] flex items-center justify-between">
          <h2 className="sf-serif text-lg font-bold text-[#1B1B1B]">
            {activeTab === 'login' ? t('লগইন করুন', 'Sign In') : t('নতুন অ্যাকাউন্ট', 'Create Account')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#5C5A57] hover:text-[#1B1B1B] hover:bg-white cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Deep Teal Underline Toggle */}
          <div className="flex border-b border-[#EDE7DD]">
            <button
              type="button"
              onClick={() => {
                setActiveTab('login');
                setErrorMessage(null);
              }}
              className={`flex-1 pb-2.5 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
                activeTab === 'login'
                  ? 'border-[#0E6B5C] text-[#0E6B5C]'
                  : 'border-transparent text-[#9A968F] hover:text-[#1B1B1B]'
              }`}
            >
              {t('লগইন', 'Sign In')}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('register');
                setErrorMessage(null);
              }}
              className={`flex-1 pb-2.5 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
                activeTab === 'register'
                  ? 'border-[#0E6B5C] text-[#0E6B5C]'
                  : 'border-transparent text-[#9A968F] hover:text-[#1B1B1B]'
              }`}
            >
              {t('রেজিস্টার', 'Register')}
            </button>
          </div>

          {errorMessage && (
            <div className="p-3 rounded-xl bg-[#FDF5E4] border border-[#E9A426]/50 text-[#1B1B1B] text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#9A6708]" />
              <span>{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="p-3 rounded-xl bg-[#ECF5F3] border border-[#0E6B5C]/30 text-[#1E7A46] text-xs flex items-center gap-2">
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>{successMessage}</span>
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
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="017XXXXXXXX / yourname@gmail.com"
                    className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-sm text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1B1B1B] mb-1.5">
                  {t('পাসওয়ার্ড', 'Password')}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9A968F]" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-sm text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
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

              <TurnstileWidget
                purpose="login"
                onTokenChange={setTurnstileToken}
                onRequiredChange={setTurnstileRequired}
                resetSignal={turnstileReset}
              />

              <TurnstileWidget
                purpose="register"
                onTokenChange={setTurnstileToken}
                onRequiredChange={setTurnstileRequired}
                resetSignal={turnstileReset}
              />

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <span>{isLoading ? t('যাচাই হচ্ছে...', 'Signing in...') : t('লগইন করুন', 'Sign In')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#1B1B1B] mb-1">
                  {t('আপনার নাম', 'Full Name')}
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9A968F]" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t('আপনার পুরো নাম লিখুন', 'Enter your full name')}
                    className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-sm text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1B1B1B] mb-1">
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
                    className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-sm text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1B1B1B] mb-1">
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
                    className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-sm text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1B1B1B] mb-1">
                  {t('পাসওয়ার্ড', 'Password')}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9A968F]" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('কমপক্ষে ৮ অক্ষর', 'Minimum 8 characters')}
                    className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-sm text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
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

              <label className="flex items-start gap-2 text-xs text-[#5C5A57] cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#0E6B5C] cursor-pointer"
                />
                <span>{t('আমি শর্তাবলী ও গোপনীয়তা নীতি মেনে নিচ্ছি।', 'I agree to the Terms of Service and Privacy Policy.')}</span>
              </label>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <span>{isLoading ? t('তৈরি হচ্ছে...', 'Creating...') : t('অ্যাকাউন্ট তৈরি করুন', 'Create Account')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {/* 3 Trust Points Row */}
          <div className="pt-4 border-t border-[#EDE7DD] grid grid-cols-3 gap-2 text-center text-[11px] text-[#5C5A57]">
            <span className="inline-flex flex-col items-center gap-1">
              <Truck className="w-3.5 h-3.5 text-[#0E6B5C]" />
              <span>{t('ক্যাশ অন ডেলিভারি', 'COD')}</span>
            </span>
            <span className="inline-flex flex-col items-center gap-1">
              <RotateCcw className="w-3.5 h-3.5 text-[#0E6B5C]" />
              <span>{t('৭ দিনে রিটার্ন', '7-Day Return')}</span>
            </span>
            <span className="inline-flex flex-col items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0E6B5C]" />
              <span>{t('নিরাপদ তথ্য', 'Secure')}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
