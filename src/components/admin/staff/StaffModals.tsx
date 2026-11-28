import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  GitMerge,
  Key,
  Loader2,
  Shield,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { StaffUser, UserRole } from '../../../types';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  getEffectiveRolePermissions,
  getLiveRoleDefinitions,
} from '../../../lib/permissions';
import { compressImage } from '../../../lib/firebase';
import { cleanBDPhoneNumber, validateBangladeshMobile } from '../../../utils/phoneUtils';
import {
  MODULE_LABEL_BN,
  STAFF_ROLE_ORDER,
  formatNum,
  formatStaffDateOnly,
  formatStaffDateTime,
  formatStaffPhoneDisplay,
  getRoleCapabilityPreview,
  getRoleLabel,
  getStaffGuardState,
  getStaffInitials,
  isStaffActiveStatus,
  normalizeRoleKey,
} from './staffUtils';

/* ============================================================================
 * 1. Add / Edit Staff Modal (F13 + F3 + F5 + F7 + F8)
 * ========================================================================== */

interface StaffFormModalProps {
  isOpen: boolean;
  editingStaff: StaffUser | null;
  allStaff: StaffUser[];
  currentStaff?: StaffUser | null;
  isBn: boolean;
  onClose: () => void;
  onSaveAdd: (staff: StaffUser) => Promise<void> | void;
  onSaveEdit: (staff: StaffUser) => Promise<void> | void;
}

export const StaffFormModal: React.FC<StaffFormModalProps> = ({
  isOpen,
  editingStaff,
  allStaff,
  currentStaff,
  isBn,
  onClose,
  onSaveAdd,
  onSaveEdit,
}) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<string>('moderator');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [avatar, setAvatar] = useState<string>('');
  const [permissions, setPermissions] = useState<string[]>(DEFAULT_ROLE_PERMISSIONS.moderator || []);
  const [showCustomPerms, setShowCustomPerms] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingRoleChangeConfirm, setPendingRoleChangeConfirm] = useState(false);
  const [createdSuccessStaff, setCreatedSuccessStaff] = useState<{ name: string; role: string } | null>(null);

  const availableRoleIds = useMemo(() => {
    const liveCustomIds = getLiveRoleDefinitions()
      .filter((r) => !r.isSystem)
      .map((r) => r.id);
    return [...STAFF_ROLE_ORDER, ...liveCustomIds];
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setPendingRoleChangeConfirm(false);
    setCreatedSuccessStaff(null);
    setShowPassword(false);
    setShowCustomPerms(false);

    if (editingStaff) {
      const normalizedRole = normalizeRoleKey(editingStaff.role);
      setName(editingStaff.name || '');
      setEmail(editingStaff.email || '');
      setPhone(cleanBDPhoneNumber(editingStaff.phone || ''));
      setRole(normalizedRole);
      setPassword('');
      setAvatar(editingStaff.avatar || '');
      setPermissions(
        normalizedRole === 'super_admin'
          ? ['*']
          : Array.isArray(editingStaff.permissions) && editingStaff.permissions.length > 0
          ? editingStaff.permissions
          : getEffectiveRolePermissions(normalizedRole)
      );
    } else {
      setName('');
      setEmail('');
      setPhone('');
      setRole('moderator');
      setPassword('');
      setAvatar('');
      setPermissions(getEffectiveRolePermissions('moderator'));
    }
  }, [isOpen, editingStaff]);

  const guard = useMemo(
    () => (editingStaff ? getStaffGuardState(editingStaff, allStaff, currentStaff) : null),
    [editingStaff, allStaff, currentStaff]
  );

  const rolePreview = useMemo(() => getRoleCapabilityPreview(role), [role]);

  const permissionsByModule = useMemo(() => {
    const groups: Record<string, typeof ALL_PERMISSIONS> = {};
    for (const p of ALL_PERMISSIONS) {
      if (!groups[p.module]) groups[p.module] = [];
      groups[p.module].push(p);
    }
    return groups;
  }, []);

  if (!isOpen) return null;

  const handleRoleSelect = (nextRole: string) => {
    if (editingStaff && guard && !guard.canDemote && nextRole !== 'super_admin') {
      setFormError(isBn ? guard.demoteReasonBn || '' : guard.demoteReasonEn || '');
      return;
    }
    setFormError(null);
    setPendingRoleChangeConfirm(false);
    setRole(nextRole);
    setPermissions(
      nextRole === 'super_admin' ? ['*'] : getEffectiveRolePermissions(nextRole)
    );
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    setIsUploadingPhoto(true);
    try {
      const compressed = await compressImage(file, 200, 200, 0.8);
      if (compressed.length > 195000) {
        setFormError(
          isBn ? 'ছবির সাইজ অনেক বড়, অনুগ্রহ করে ছোট ছবি নির্বাচন করুন।' : 'Image is too large, please choose a smaller photo.'
        );
      } else {
        setAvatar(compressed);
      }
    } catch {
      setFormError(isBn ? 'ছবি আপলোড করা যায়নি।' : 'Failed to process photo.');
    } finally {
      setIsUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const togglePermissionKey = (key: string) => {
    if (role === 'super_admin') return;
    setPermissions((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const executeSave = async () => {
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = cleanBDPhoneNumber(phone);

    if (!cleanName || !cleanEmail) {
      setFormError(isBn ? 'নাম এবং ইমেইল আবশ্যক।' : 'Name and email are required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFormError(isBn ? 'সঠিক ইমেইল ঠিকানা দিন।' : 'Enter a valid email address.');
      return;
    }
    if (cleanPhone) {
      const phoneCheck = validateBangladeshMobile(cleanPhone, { lang: isBn ? 'bn' : 'en' });
      if (!phoneCheck.isValid) {
        setFormError(phoneCheck.error || (isBn ? 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন।' : 'Invalid Bangladesh mobile number.'));
        return;
      }
    }
    if (!editingStaff && password.trim().length < 6) {
      setFormError(
        isBn ? 'নতুন স্টাফের জন্য কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।' : 'Password must be at least 6 characters for new staff.'
      );
      return;
    }
    if (editingStaff && password.trim().length > 0 && password.trim().length < 6) {
      setFormError(
        isBn ? 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' : 'New password must be at least 6 characters.'
      );
      return;
    }

    // Duplicate email guard when creating new staff
    if (!editingStaff) {
      const exists = allStaff.some(
        (s) => !s.isRemoved && (s.email || '').trim().toLowerCase() === cleanEmail
      );
      if (exists) {
        setFormError(
          isBn ? 'এই ইমেইল দিয়ে ইতোমধ্যে একটি স্টাফ অ্যাকাউন্ট রয়েছে।' : 'A staff account with this email already exists.'
        );
        return;
      }
    }

    // F5: Role change confirmation when editing an existing staff member
    if (editingStaff && normalizeRoleKey(editingStaff.role) !== role && !pendingRoleChangeConfirm) {
      setPendingRoleChangeConfirm(true);
      return;
    }

    setIsSaving(true);
    setFormError(null);
    try {
      const finalPerms = role === 'super_admin' ? ['*'] : permissions;
      if (editingStaff) {
        const updated: StaffUser = {
          ...editingStaff,
          name: cleanName,
          email: cleanEmail,
          phone: cleanPhone || editingStaff.phone || '',
          role: role as UserRole,
          permissions: finalPerms,
          avatar,
          ...(password.trim().length >= 6 ? { password: password.trim() } : {}),
        };
        await onSaveEdit(updated);
        onClose();
      } else {
        const nowIso = new Date().toISOString();
        const created: StaffUser = {
          id: `staff-${Date.now()}`,
          name: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          role: role as UserRole,
          permissions: finalPerms,
          status: 'active',
          isActive: true,
          isRemoved: false,
          avatar: avatar || undefined,
          password: password.trim(),
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await onSaveAdd(created);
        setCreatedSuccessStaff({ name: cleanName, role });
      }
    } catch (err: any) {
      setFormError(err?.message || (isBn ? 'সংরক্ষণ করা যায়নি।' : 'Failed to save staff account.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeSave();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[1px] sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full sm:max-w-xl bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl h-[94dvh] sm:h-auto sm:max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile sheet drag bar */}
        <div className="bg-white pt-2.5 sm:hidden flex justify-center shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        <div className="bg-white border-b border-slate-200 px-4 sm:px-5 py-3.5 sm:py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <UserPlus className="w-4 h-4" />
            </div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              {editingStaff
                ? isBn
                  ? 'স্টাফ সম্পাদনা করুন'
                  : 'Edit Staff Member'
                : isBn
                ? 'নতুন স্টাফ যোগ করুন'
                : 'Add Staff Member'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* F13: Clean success state after adding a new staff member */}
        {createdSuccessStaff ? (
          <div className="p-6 sm:p-8 bg-white text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 mx-auto flex items-center justify-center">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <h4 className="text-base font-bold text-slate-900">
                {isBn ? 'স্টাফ সফলভাবে যোগ করা হয়েছে' : 'Staff Member Added'}
              </h4>
              <p className="text-sm text-slate-600">
                {createdSuccessStaff.name} · {getRoleLabel(createdSuccessStaff.role, isBn)}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2.5 min-h-[44px] w-full sm:w-auto rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {isBn ? 'সম্পন্ন' : 'Done'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex-1 flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-red-700 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {/* F8: Staff Photo Upload */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 flex items-center gap-4">
                {avatar ? (
                  <img
                    src={avatar}
                    alt={name || 'Staff'}
                    className="w-14 h-14 rounded-2xl object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-2xl bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 font-bold text-lg flex items-center justify-center shrink-0">
                    {getStaffInitials(name || email)}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-slate-700 mb-1.5">
                    {isBn ? 'প্রোফাইল ছবি' : 'Profile Photo'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer transition-colors">
                      {isUploadingPhoto ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F766E]" />
                      ) : (
                        <Camera className="w-3.5 h-3.5 text-[#0F766E]" />
                      )}
                      <span>
                        {avatar
                          ? isBn
                            ? 'ছবি পরিবর্তন'
                            : 'Change Photo'
                          : isBn
                          ? 'ছবি আপলোড'
                          : 'Upload Photo'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoUpload}
                        className="sr-only"
                        disabled={isUploadingPhoto}
                      />
                    </label>
                    {avatar && (
                      <button
                        type="button"
                        onClick={() => setAvatar('')}
                        className="px-3 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        {isBn ? 'ছবি সরান' : 'Remove'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Core Fields */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'পূর্ণ নাম *' : 'Full Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={isBn ? 'যেমন: রাকিব হাসান' : 'e.g. Rakib Hasan'}
                    className="w-full h-11 sm:h-10 px-3.5 rounded-xl border border-slate-200 bg-[#FFF9EC]/40 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'ইমেইল *' : 'Email *'}
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@kenaxbd.com"
                    className="w-full h-11 sm:h-10 px-3.5 rounded-xl border border-slate-200 bg-[#FFF9EC]/40 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'মোবাইল নম্বর' : 'Mobile Number'}
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={11}
                    value={phone}
                    onChange={(e) => setPhone(cleanBDPhoneNumber(e.target.value))}
                    placeholder="017XXXXXXXX"
                    className="w-full h-11 sm:h-10 px-3.5 rounded-xl border border-slate-200 bg-[#FFF9EC]/40 text-sm text-slate-900 tabular-nums focus:outline-none focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'রোল *' : 'Role *'}
                  </label>
                  <select
                    value={role}
                    onChange={(e) => handleRoleSelect(e.target.value)}
                    className="w-full h-11 sm:h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
                  >
                    {availableRoleIds.map((rk) => {
                      const disabledOption = Boolean(
                        editingStaff && guard && !guard.canDemote && rk !== 'super_admin'
                      );
                      return (
                        <option key={rk} value={rk} disabled={disabledOption}>
                          {getRoleLabel(rk, isBn)}
                        </option>
                      );
                    })}
                  </select>
                  {editingStaff && guard && !guard.canDemote && (
                    <p className="text-[11px] font-medium text-amber-800 mt-1">
                      {isBn ? guard.demoteReasonBn : guard.demoteReasonEn}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {editingStaff
                      ? isBn
                        ? 'নতুন পাসওয়ার্ড (ঐচ্ছিক)'
                        : 'New Password (optional)'
                      : isBn
                      ? 'পাসওয়ার্ড *'
                      : 'Password *'}
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required={!editingStaff}
                      minLength={editingStaff ? undefined : 6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password"
                      placeholder={
                        editingStaff
                          ? isBn
                            ? 'অপরিবর্তিত রাখতে খালি রাখুন'
                            : 'Leave blank to keep current'
                          : isBn
                          ? 'কমপক্ষে ৬ অক্ষর'
                          : 'At least 6 characters'
                      }
                      className="w-full h-11 sm:h-10 pl-3.5 pr-11 rounded-xl border border-slate-200 bg-[#FFF9EC]/40 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-0.5 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* F3: Inline Role Capability Preview */}
              <div className="bg-white rounded-2xl border border-[#0F766E]/25 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-[#0F766E]" />
                    <span className="text-xs font-bold text-slate-900">
                      {isBn ? 'রোলের ক্ষমতা প্রিভিউ' : 'Role Capability Preview'}
                    </span>
                  </div>
                  <span className="text-xs font-bold text-[#0F766E] tabular-nums">
                    {rolePreview.isFullAccess
                      ? isBn
                        ? `${formatNum(rolePreview.grantedCount, true)}টি (সব পারমিশন)`
                        : `${rolePreview.grantedCount} (All)`
                      : isBn
                      ? `${formatNum(rolePreview.totalCount, true)}টির মধ্যে ${formatNum(
                          role === 'super_admin' ? rolePreview.totalCount : permissions.length,
                          true
                        )}টি`
                      : `${permissions.length} / ${rolePreview.totalCount}`}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(isBn ? rolePreview.areasBn : rolePreview.areasEn).map((area) => (
                    <span
                      key={area}
                      className="px-2.5 py-1 rounded-lg bg-[#FFF9EC] border border-amber-200/70 text-[11px] font-semibold text-slate-700"
                    >
                      {area}
                    </span>
                  ))}
                  {rolePreview.isFullAccess && (
                    <span className="px-2.5 py-1 rounded-lg bg-[#0F766E]/10 text-[11px] font-semibold text-[#0F766E]">
                      {isBn ? '+ সব মডিউল পূর্ণ নিয়ন্ত্রণ' : '+ Full access to all modules'}
                    </span>
                  )}
                </div>

                {role !== 'super_admin' && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowCustomPerms((prev) => !prev)}
                      className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                    >
                      {showCustomPerms
                        ? isBn
                          ? 'পারমিশন তালিকা লুকান'
                          : 'Hide custom permissions'
                        : isBn
                        ? 'নির্দিষ্ট পারমিশন কাস্টমাইজ করুন'
                        : 'Customize specific permissions'}
                    </button>

                    {showCustomPerms && (
                      <div className="mt-3 max-h-56 overflow-y-auto space-y-3 border-t border-slate-100 pt-3">
                        {Object.entries(permissionsByModule).map(([mod, list]) => (
                          <div key={mod}>
                            <p className="text-[11px] font-bold text-slate-500 uppercase mb-1.5">
                              {isBn ? MODULE_LABEL_BN[mod] || mod : mod}
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {list.map((perm) => {
                                const checked = permissions.includes(perm.id);
                                return (
                                  <label
                                    key={perm.id}
                                    className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer py-1 px-2 rounded-lg hover:bg-slate-50"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => togglePermissionKey(perm.id)}
                                      className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                                    />
                                    <span className="truncate">
                                      {isBn ? perm.nameBn || perm.name : perm.name}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* F5: Role Change Confirmation Banner inside Edit Modal */}
              {pendingRoleChangeConfirm && editingStaff && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-2">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-xs sm:text-sm font-bold text-amber-950">
                        {isBn ? 'রোল পরিবর্তন নিশ্চিত করুন' : 'Confirm Role Change'}
                      </p>
                      <p className="text-xs text-amber-900 leading-relaxed">
                        {isBn
                          ? `${editingStaff.name}-এর রোল "${getRoleLabel(editingStaff.role, true)}" থেকে "${getRoleLabel(role, true)}" করা হবে এবং অ্যাক্টিভিটি লগে সংরক্ষিত হবে। আপনি কি নিশ্চিত?`
                          : `Change ${editingStaff.name}'s role from "${getRoleLabel(editingStaff.role, false)}" to "${getRoleLabel(role, false)}"? This change will be recorded in the Activity Log.`}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="bg-white border-t border-slate-200 px-4 sm:px-5 py-3.5 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (pendingRoleChangeConfirm) {
                    setPendingRoleChangeConfirm(false);
                  } else {
                    onClose();
                  }
                }}
                className="flex-1 sm:flex-initial px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isSaving || isUploadingPhoto}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
              >
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {pendingRoleChangeConfirm
                    ? isBn
                      ? 'হ্যাঁ, রোল পরিবর্তন করুন'
                      : 'Confirm Role Change'
                    : editingStaff
                    ? isBn
                      ? 'পরিবর্তন সংরক্ষণ'
                      : 'Save Changes'
                    : isBn
                    ? 'স্টাফ যোগ করুন'
                    : 'Add Staff'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. Suspend / Reinstate Confirmation Modal (Fix 8)
 * ========================================================================== */

interface StaffSuspendConfirmModalProps {
  target: StaffUser | null;
  isBn: boolean;
  isProcessing?: boolean;
  onClose: () => void;
  onConfirm: (target: StaffUser) => void;
}

export const StaffSuspendConfirmModal: React.FC<StaffSuspendConfirmModalProps> = ({
  target,
  isBn,
  isProcessing,
  onClose,
  onConfirm,
}) => {
  if (!target) return null;
  const willSuspend = isStaffActiveStatus(target);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              willSuspend
                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900">
              {willSuspend
                ? isBn
                  ? 'স্টাফ অ্যাকাউন্ট স্থগিত করুন'
                  : 'Suspend Staff Account'
                : isBn
                ? 'স্টাফ অ্যাকাউন্ট পুনরায় সক্রিয় করুন'
                : 'Reinstate Staff Account'}
            </h3>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              {willSuspend
                ? isBn
                  ? `"${target.name}" (${getRoleLabel(target.role, true)}) অ্যাকাউন্টটি স্থগিত করলে তিনি আর অ্যাডমিন প্যানেলে লগইন করতে পারবেন না। প্রয়োজনে পরে পুনরায় সক্রিয় করা যাবে।`
                  : `Suspending "${target.name}" (${getRoleLabel(target.role, false)}) will immediately block them from signing in to the admin portal until reinstated.`
                : isBn
                ? `"${target.name}" অ্যাকাউন্টটি পুনরায় সক্রিয় করলে তিনি আবার অ্যাডমিন প্যানেলে লগইন করতে পারবেন।`
                : `Reinstating "${target.name}" will restore their ability to sign in to the admin portal.`}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            className="flex-1 sm:flex-initial px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
          >
            {isBn ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onConfirm(target)}
            className={`flex-1 sm:flex-initial px-4 py-2.5 min-h-[44px] rounded-xl text-white text-sm font-semibold cursor-pointer disabled:opacity-60 ${
              willSuspend
                ? 'bg-amber-700 hover:bg-amber-800'
                : 'bg-[#0F766E] hover:bg-[#0D655E]'
            }`}
          >
            {willSuspend
              ? isBn
                ? 'হ্যাঁ, স্থগিত করুন'
                : 'Yes, Suspend'
              : isBn
              ? 'হ্যাঁ, সক্রিয় করুন'
              : 'Yes, Reinstate'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. Permanent Delete Confirmation Modal
 * ========================================================================== */

interface StaffDeleteConfirmModalProps {
  target: StaffUser | null;
  isBn: boolean;
  onClose: () => void;
  onConfirm: (target: StaffUser) => void;
}

export const StaffDeleteConfirmModal: React.FC<StaffDeleteConfirmModalProps> = ({
  target,
  isBn,
  onClose,
  onConfirm,
}) => {
  if (!target) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-50 text-red-700 border border-red-200 flex items-center justify-center shrink-0">
            <Trash2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900">
              {isBn ? 'স্টাফ অ্যাকাউন্ট মুছে ফেলুন' : 'Delete Staff Account'}
            </h3>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              {isBn
                ? `"${target.name}" (${target.email}) স্থায়ীভাবে মুছে ফেলা হবে এবং লগইন অ্যাক্সেস বাতিল হবে। এই কাজটি ফিরিয়ে আনা যাবে না।`
                : `This will permanently delete "${target.name}" (${target.email}) and revoke login access. This action cannot be undone.`}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 sm:flex-initial px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
          >
            {isBn ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => onConfirm(target)}
            className="flex-1 sm:flex-initial px-4 py-2.5 min-h-[44px] rounded-xl bg-red-700 hover:bg-red-800 text-white text-sm font-semibold cursor-pointer"
          >
            {isBn ? 'হ্যাঁ, মুছে ফেলুন' : 'Delete Permanently'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 4. Owner-Operated Duplicate Merge Modal (F11)
 * ========================================================================== */

interface StaffDuplicateMergeModalProps {
  duplicateRecords: StaffUser[] | null;
  isBn: boolean;
  onClose: () => void;
  onConfirmMerge: (mergedSurvivor: StaffUser, removeStaffId: string) => Promise<void> | void;
}

export const StaffDuplicateMergeModal: React.FC<StaffDuplicateMergeModalProps> = ({
  duplicateRecords,
  isBn,
  onClose,
  onConfirmMerge,
}) => {
  const [keepId, setKeepId] = useState<string>('');
  const [isMerging, setIsMerging] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);

  useEffect(() => {
    if (duplicateRecords && duplicateRecords.length >= 2) {
      // Default to the active record with latest lastLogin (or staff-super-2 if owner)
      const preferred =
        duplicateRecords.find((r) => r.id === 'staff-super-2') ||
        duplicateRecords.find((r) => isStaffActiveStatus(r)) ||
        duplicateRecords[0];
      setKeepId(preferred.id);
      setMergeError(null);
    }
  }, [duplicateRecords]);

  if (!duplicateRecords || duplicateRecords.length < 2) return null;

  const pair = duplicateRecords.slice(0, 2);
  const survivor = pair.find((r) => r.id === keepId) || pair[0];
  const duplicateToRemove = pair.find((r) => r.id !== survivor.id) || pair[1];

  const handleConfirm = async () => {
    setIsMerging(true);
    setMergeError(null);
    try {
      // Combine non-empty metadata cleanly onto the chosen surviving record
      const earliestCreated =
        survivor.createdAt && duplicateToRemove.createdAt
          ? new Date(survivor.createdAt).getTime() <= new Date(duplicateToRemove.createdAt).getTime()
            ? survivor.createdAt
            : duplicateToRemove.createdAt
          : survivor.createdAt || duplicateToRemove.createdAt;
      const latestLogin =
        survivor.lastLogin && duplicateToRemove.lastLogin
          ? new Date(survivor.lastLogin).getTime() >= new Date(duplicateToRemove.lastLogin).getTime()
            ? survivor.lastLogin
            : duplicateToRemove.lastLogin
          : survivor.lastLogin || duplicateToRemove.lastLogin;

      const mergedAvatar = survivor.avatar || duplicateToRemove.avatar || '';
      const mergedNote = survivor.ownerNote || duplicateToRemove.ownerNote || '';

      const mergedSurvivor: StaffUser = {
        ...survivor,
        phone: survivor.phone && survivor.phone !== 'N/A' ? survivor.phone : duplicateToRemove.phone || '',
        ...(mergedAvatar ? { avatar: mergedAvatar } : {}),
        ...(mergedNote ? { ownerNote: mergedNote } : {}),
        ...(earliestCreated ? { createdAt: earliestCreated } : {}),
        ...(latestLogin ? { lastLogin: latestLogin } : {}),
      };
      if (!mergedAvatar) delete mergedSurvivor.avatar;
      if (!mergedNote) delete mergedSurvivor.ownerNote;

      await onConfirmMerge(mergedSurvivor, duplicateToRemove.id);
      onClose();
    } catch (err: any) {
      setMergeError(err?.message || (isBn ? 'মার্জ করা যায়নি।' : 'Merge failed.'));
    } finally {
      setIsMerging(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[1px] sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full sm:max-w-2xl bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl h-[92dvh] sm:h-auto sm:max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-white pt-2.5 sm:hidden flex justify-center shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-300" />
        </div>
        <div className="bg-white border-b border-slate-200 px-4 sm:px-5 py-3.5 sm:py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 flex items-center justify-center shrink-0">
              <GitMerge className="w-4 h-4" />
            </div>
            <h3 className="text-base font-bold text-slate-900 truncate">
              {isBn ? 'ডুপ্লিকেট স্টাফ রেকর্ড মার্জ করুন' : 'Merge Duplicate Staff Records'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {mergeError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {mergeError}
            </div>
          )}

          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
            {isBn
              ? `একই ইমেইলের (${survivor.email}) দুটি রেকর্ড পাওয়া গেছে। কোন রেকর্ডটি রাখতে চান তা নির্বাচন করুন:`
              : `Two records share the email ${survivor.email}. Choose which record should survive:`}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {pair.map((rec) => {
              const selected = rec.id === survivor.id;
              return (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => setKeepId(rec.id)}
                  className={`text-left rounded-2xl p-4 border-2 transition-all cursor-pointer ${
                    selected
                      ? 'border-[#0F766E] bg-white shadow-sm'
                      : 'border-slate-200 bg-white/70 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                        selected
                          ? 'bg-[#0F766E] text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {selected
                        ? isBn
                          ? 'রাখা হবে'
                          : 'Keep'
                        : isBn
                        ? 'মুছে ফেলা হবে'
                        : 'Remove'}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400 truncate max-w-[130px]">
                      {rec.id}
                    </span>
                  </div>

                  <p className="text-sm font-bold text-slate-900 break-words">{rec.name}</p>
                  <p className="text-xs text-slate-600 mt-0.5">{getRoleLabel(rec.role, isBn)}</p>

                  <dl className="mt-3 pt-2.5 border-t border-slate-100 space-y-1.5 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">{isBn ? 'ফোন' : 'Phone'}</dt>
                      <dd className="font-semibold text-slate-800 tabular-nums">
                        {formatStaffPhoneDisplay(rec.phone)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">{isBn ? 'যোগদান' : 'Joined'}</dt>
                      <dd className="font-semibold text-slate-800 tabular-nums">
                        {formatStaffDateOnly(rec.createdAt, isBn)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">{isBn ? 'সর্বশেষ লগইন' : 'Last Login'}</dt>
                      <dd className="font-semibold text-slate-800 tabular-nums">
                        {formatStaffDateTime(rec.lastLogin, isBn)}
                      </dd>
                    </div>
                  </dl>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl bg-white border border-amber-200 px-3.5 py-3 text-xs text-slate-700 leading-relaxed flex items-start gap-2.5">
            <Key className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
            <span>
              {isBn
                ? 'লগইন নিরাপত্তা: নির্বাচিত রেকর্ডের লগইন ক্রেডেনশিয়াল অক্ষুণ্ণ থাকবে (এবং প্রয়োজনে ডুপ্লিকেট রেকর্ড থেকে স্থানান্তরিত হবে)। শুধুমাত্র ডুপ্লিকেট আইডি মুছে ফেলা হবে — শেয়ার্ড ইমেইল ব্লক হবে না।'
                : 'Login safety: The surviving record keeps its login credentials (migrated from the duplicate if needed), and only the duplicate document ID is removed without blocking the shared email.'}
            </span>
          </div>
        </div>

        <div className="bg-white border-t border-slate-200 px-4 sm:px-5 py-3.5 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isMerging}
            className="flex-1 sm:flex-initial px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
          >
            {isBn ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isMerging}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
          >
            {isMerging && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isBn ? 'মার্জ নিশ্চিত করুন' : 'Confirm Merge'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 5. Read-Only Role Permissions Matrix Modal (Deep Teal / Slate, Zero Purple)
 * ========================================================================== */

interface StaffPermissionsMatrixModalProps {
  isOpen: boolean;
  isBn: boolean;
  onClose: () => void;
}

export const StaffPermissionsMatrixModal: React.FC<StaffPermissionsMatrixModalProps> = ({
  isOpen,
  isBn,
  onClose,
}) => {
  if (!isOpen) return null;

  const roles: Array<'moderator' | 'manager' | 'admin' | 'super_admin'> = ['moderator', 'manager', 'admin', 'super_admin'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[1px] sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-4xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl h-[90dvh] sm:h-auto sm:max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              {isBn ? 'রোল পারমিশন তালিকা' : 'Role Permissions Matrix'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-4 sm:p-5">
          <table className="w-full text-left border-collapse text-xs sm:text-sm min-w-[560px]">
            <thead className="sticky top-0 bg-slate-50 z-10">
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-3 font-bold">
                  {isBn ? 'মডিউল / পারমিশন' : 'Module / Permission'}
                </th>
                {roles.map((rk) => (
                  <th key={rk} className="py-2.5 px-3 font-bold text-center">
                    {getRoleLabel(rk, isBn)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ALL_PERMISSIONS.map((perm) => (
                <tr key={perm.id} className="hover:bg-[#FFF9EC]/60">
                  <td className="py-2.5 px-3">
                    <span className="font-semibold text-slate-900 block">
                      {isBn ? perm.nameBn || perm.name : perm.name}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {isBn ? MODULE_LABEL_BN[perm.module] || perm.module : perm.module}
                    </span>
                  </td>
                  {roles.map((rk) => {
                    const list = DEFAULT_ROLE_PERMISSIONS[rk] || [];
                    const hasPerm = rk === 'super_admin' || list.includes('*') || list.includes(perm.id);
                    return (
                      <td key={rk} className="py-2.5 px-3 text-center">
                        {hasPerm ? (
                          <span className="inline-flex w-6 h-6 rounded-full bg-[#0F766E]/10 text-[#0F766E] items-center justify-center">
                            <Check className="w-3.5 h-3.5" />
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
