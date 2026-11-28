import React, { useState } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { StaffUser } from '../../types';
import { KenaXLogo } from '../KenaXLogo';
import { authenticateStaffFromDB, authenticateSuperAdminWithGoogle } from '../../lib/firebase';
import { saveStaffSession } from '../../lib/passwordHash';

interface AdminLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (staff: StaffUser) => void;
  staffList: StaffUser[];
}

export const AdminLoginModal: React.FC<AdminLoginModalProps> = ({
  isOpen,
  onLoginSuccess,
}) => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanIdentifier = identifier.trim();
    if (!cleanIdentifier || !password) {
      setError('ইমেইল/মোবাইল এবং পাসওয়ার্ড দিন।');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await authenticateStaffFromDB(cleanIdentifier, password);
      if (!result.success || !result.staff) {
        setError(result.error || 'ইমেইল/মোবাইল বা পাসওয়ার্ড সঠিক নয়।');
        setIsSubmitting(false);
        return;
      }

      saveStaffSession(result.staff);
      setIsSubmitting(false);
      onLoginSuccess(result.staff);
    } catch {
      setError('সাইন-ইন করা যায়নি। আবার চেষ্টা করুন।');
      setIsSubmitting(false);
    }
  };

  const handleGoogleSuperAdminLogin = async () => {
    setError(null);
    setIsGoogleSubmitting(true);
    try {
      const result = await authenticateSuperAdminWithGoogle();
      if (!result.success || !result.staff) {
        const errMsg = result.error || 'Google সুপার অ্যাডমিন সাইন-ইন ব্যর্থ হয়েছে।';
        setError(errMsg);
        fetch('/api/activity-logs/failed-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            identifier: 'Google Super Admin',
            reason: errMsg,
          }),
        }).catch(() => {});
        setIsGoogleSubmitting(false);
        return;
      }
      saveStaffSession(result.staff);
      setIsGoogleSubmitting(false);
      onLoginSuccess(result.staff);
    } catch {
      const errMsg = 'Google সুপার অ্যাডমিন সাইন-ইন ব্যর্থ হয়েছে।';
      setError(errMsg);
      fetch('/api/activity-logs/failed-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'Google Super Admin',
          reason: errMsg,
        }),
      }).catch(() => {});
      setIsGoogleSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#FAF6F0] dark:bg-[#0B1120] p-4 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-[380px] bg-white dark:bg-[#111827] rounded-3xl border border-amber-950/[0.08] dark:border-[#24324A] shadow-[0_20px_50px_-15px_rgba(120,76,24,0.12)] dark:shadow-[0_20px_50px_-15px_rgba(0,0,0,0.6)] px-7 py-8 sm:px-8 sm:py-9">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="mb-3.5">
            <KenaXLogo className="h-9" theme="auto" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-stone-900 dark:text-slate-100">
            Staff Portal
          </h1>
        </div>

        <form onSubmit={handleStaffSubmit} className="space-y-3.5" noValidate>
          <div>
            <input
              type="text"
              value={identifier}
              onChange={(e) => {
                setIdentifier(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Email or Mobile"
              autoComplete="username"
              aria-label="Email or Mobile"
              disabled={isSubmitting || isGoogleSubmitting}
              required
              className="w-full h-11 px-4 rounded-xl bg-[#FAF6F0]/70 dark:bg-[#1A253A] border border-stone-200/90 dark:border-[#334461] text-stone-900 dark:text-slate-100 text-sm placeholder:text-stone-400 dark:placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#1A253A] focus:border-amber-700 dark:focus:border-teal-400 focus:ring-2 focus:ring-amber-700/15 dark:focus:ring-teal-400/20 transition-all"
            />
          </div>

          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Password"
              autoComplete="current-password"
              aria-label="Password"
              disabled={isSubmitting || isGoogleSubmitting}
              required
              className="w-full h-11 pl-4 pr-11 rounded-xl bg-[#FAF6F0]/70 dark:bg-[#1A253A] border border-stone-200/90 dark:border-[#334461] text-stone-900 dark:text-slate-100 text-sm placeholder:text-stone-400 dark:placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#1A253A] focus:border-amber-700 dark:focus:border-teal-400 focus:ring-2 focus:ring-amber-700/15 dark:focus:ring-teal-400/20 transition-all"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              tabIndex={-1}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 dark:text-slate-400 dark:hover:text-slate-200 transition-colors cursor-pointer"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {error && (
            <p
              role="alert"
              className="text-xs font-medium text-red-700 dark:text-rose-300 bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-500/30 rounded-xl px-3 py-2 text-center leading-relaxed"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting || isGoogleSubmitting}
            className="w-full h-11 rounded-xl bg-amber-800 hover:bg-amber-900 dark:bg-[#0F766E] dark:hover:bg-[#0D9488] active:scale-[0.99] disabled:opacity-60 text-white font-semibold text-sm shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Login'}
          </button>
        </form>

        <div className="relative my-6">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-stone-200/80 dark:border-[#24324A]" />
          </div>
          <div className="relative flex justify-center">
            <span className="bg-white dark:bg-[#111827] px-3 text-[11px] font-medium text-stone-400 dark:text-slate-400">
              or
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleGoogleSuperAdminLogin}
          disabled={isSubmitting || isGoogleSubmitting}
          className="w-full h-11 px-4 rounded-xl bg-white dark:bg-[#1A253A] hover:bg-[#FAF6F0] dark:hover:bg-[#22304A] active:scale-[0.99] disabled:opacity-60 text-stone-800 dark:text-slate-100 font-semibold text-sm border border-stone-200/90 dark:border-[#334461] shadow-2xs transition-all flex items-center justify-center gap-2.5 cursor-pointer"
        >
          {isGoogleSubmitting ? (
            <Loader2 className="w-4 h-4 animate-spin text-amber-800" />
          ) : (
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
          )}
          <span>Google Super Admin</span>
        </button>
      </div>
    </div>
  );
};

export default AdminLoginModal;

