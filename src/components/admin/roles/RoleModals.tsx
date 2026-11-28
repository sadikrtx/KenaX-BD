import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  KeyRound,
  Loader2,
  Plus,
  Shield,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { RoleDefinition, StaffUser } from '../../../types';
import type { PermissionDefinition } from '../../../lib/permissions';
import {
  PermissionChangeItem,
  ROLE_COLOR_THEMES,
  RoleColorKey,
  computeReverseLookup,
  formatRoleNum,
  getPermissionDisplayName,
  getRoleColorTheme,
  getRoleDisplayName,
  isRoleGranted,
  isSensitivePermission,
  resolvePermissionDisplayGroupId,
  PERMISSION_AREA_GROUPS,
} from './rolesUtils';

/* ============================================================================
 * 1. Save Grant Changes Confirmation Modal (G1 + G7 Sensitive Highlighting)
 * ========================================================================== */

interface SavePermissionsConfirmModalProps {
  isOpen: boolean;
  changes: PermissionChangeItem[];
  isSaving: boolean;
  isBn: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
}

export const SavePermissionsConfirmModal: React.FC<SavePermissionsConfirmModalProps> = ({
  isOpen,
  changes,
  isSaving,
  isBn,
  onClose,
  onConfirm,
}) => {
  if (!isOpen) return null;

  const sensitiveChanges = changes.filter((c) => c.isSensitive);
  const standardChanges = changes.filter((c) => !c.isSensitive);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-[1px] sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <h3 className="text-base font-bold text-slate-900 truncate">
              {isBn
                ? `পারমিশন পরিবর্তন সংরক্ষণ (${formatRoleNum(changes.length, true)}টি)`
                : `Confirm Permission Changes (${changes.length})`}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {sensitiveChanges.length > 0 && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50/90 p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-amber-900 font-bold text-xs sm:text-sm">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  {isBn
                    ? `সংবেদনশীল পারমিশন পরিবর্তন (${formatRoleNum(sensitiveChanges.length, true)}টি)`
                    : `Sensitive Permission Changes (${sensitiveChanges.length})`}
                </span>
              </div>
              <ul className="space-y-1.5">
                {sensitiveChanges.map((item) => (
                  <li
                    key={`${item.roleId}:${item.permId}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white/90 border border-amber-200/80 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-slate-900">
                        {isBn ? item.roleNameBn : item.roleNameEn}
                      </span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="font-medium text-slate-800">
                        {isBn ? item.permNameBn : item.permNameEn}
                      </span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md font-bold shrink-0 ${
                        item.action === 'granted'
                          ? 'bg-[#0F766E]/10 text-[#0F766E]'
                          : 'bg-red-50 text-red-700'
                      }`}
                    >
                      {item.action === 'granted'
                        ? isBn
                          ? 'অনুমতি দেওয়া হয়েছে'
                          : 'Granted'
                        : isBn
                        ? 'বাতিল করা হয়েছে'
                        : 'Revoked'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {standardChanges.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-700">
                {isBn
                  ? `অন্যান্য পরিবর্তন (${formatRoleNum(standardChanges.length, true)}টি)`
                  : `Other Changes (${standardChanges.length})`}
              </p>
              <ul className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                {standardChanges.map((item) => (
                  <li
                    key={`${item.roleId}:${item.permId}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-slate-900">
                        {isBn ? item.roleNameBn : item.roleNameEn}
                      </span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-slate-700">
                        {isBn ? item.permNameBn : item.permNameEn}
                      </span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md font-bold shrink-0 ${
                        item.action === 'granted'
                          ? 'bg-[#0F766E]/10 text-[#0F766E]'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {item.action === 'granted'
                        ? isBn
                          ? 'অনুমতি দেওয়া'
                          : 'Granted'
                        : isBn
                        ? 'বাতিল'
                        : 'Revoked'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer"
          >
            {isBn ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onConfirm}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {isBn
                ? `হ্যাঁ, ${formatRoleNum(changes.length, true)}টি পরিবর্তন সংরক্ষণ করুন`
                : `Save ${changes.length} Changes`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. Create / Edit Custom Role Modal (G2)
 * ========================================================================== */

interface CustomRoleModalProps {
  isOpen: boolean;
  editingRole: RoleDefinition | null;
  existingRoles: RoleDefinition[];
  isBn: boolean;
  isSaving: boolean;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    nameBn: string;
    nameEn: string;
    description?: string;
    colorKey: RoleColorKey;
    copyFromRoleId: string | null;
  }) => Promise<void> | void;
}

export const CustomRoleModal: React.FC<CustomRoleModalProps> = ({
  isOpen,
  editingRole,
  existingRoles,
  isBn,
  isSaving,
  onClose,
  onSave,
}) => {
  const [nameBn, setNameBn] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [description, setDescription] = useState('');
  const [colorKey, setColorKey] = useState<RoleColorKey>('cyan');
  const [copyFromRoleId, setCopyFromRoleId] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    if (editingRole) {
      setNameBn(editingRole.nameBn || '');
      setNameEn(editingRole.name || '');
      setDescription(editingRole.description || '');
      setColorKey(
        editingRole.colorKey === 'cyan' ||
          editingRole.colorKey === 'slate' ||
          editingRole.colorKey === 'amber'
          ? editingRole.colorKey
          : 'teal'
      );
      setCopyFromRoleId('');
    } else {
      setNameBn('');
      setNameEn('');
      setDescription('');
      setColorKey('cyan');
      setCopyFromRoleId('');
    }
  }, [isOpen, editingRole]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBn = nameBn.trim();
    const cleanEn = (nameEn.trim() || cleanBn).trim();
    if (!cleanBn) {
      setErrorMsg(isBn ? 'রোলের বাংলা নাম লিখুন।' : 'Please enter a role name.');
      return;
    }

    const duplicate = existingRoles.some(
      (r) =>
        r.id !== editingRole?.id &&
        ((r.nameBn || '').trim().toLowerCase() === cleanBn.toLowerCase() ||
          (r.name || '').trim().toLowerCase() === cleanEn.toLowerCase())
    );
    if (duplicate) {
      setErrorMsg(
        isBn ? 'এই নামে ইতোমধ্যে একটি রোল রয়েছে।' : 'A role with this name already exists.'
      );
      return;
    }

    await onSave({
      id: editingRole?.id,
      nameBn: cleanBn,
      nameEn: cleanEn,
      description: description.trim() || undefined,
      colorKey,
      copyFromRoleId: copyFromRoleId || null,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-[1px] sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full sm:max-w-md bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-white border-b border-slate-200 px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <Plus className="w-4 h-4" />
            </div>
            <h3 className="text-base font-bold text-slate-900 truncate">
              {editingRole
                ? isBn
                  ? 'কাস্টম রোল সম্পাদনা'
                  : 'Edit Custom Role'
                : isBn
                ? 'নতুন কাস্টম রোল তৈরি করুন'
                : 'Create Custom Role'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isBn ? 'রোলের বাংলা নাম *' : 'Bangla Display Name *'}
              </label>
              <input
                type="text"
                required
                maxLength={50}
                value={nameBn}
                onChange={(e) => setNameBn(e.target.value)}
                placeholder={isBn ? 'যেমন: অর্ডার কো-অর্ডিনেটর' : 'e.g. অর্ডার কো-অর্ডিনেটর'}
                className="w-full h-10 px-3.5 rounded-xl border border-slate-200 bg-[#FFF9EC]/40 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isBn ? 'ইংরেজি নাম (ঐচ্ছিক)' : 'English Display Name (Optional)'}
              </label>
              <input
                type="text"
                maxLength={50}
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                placeholder="e.g. Order Coordinator"
                className="w-full h-10 px-3.5 rounded-xl border border-slate-200 bg-[#FFF9EC]/40 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isBn ? 'সংক্ষিপ্ত বিবরণ (ঐচ্ছিক)' : 'Short Description (Optional)'}
              </label>
              <input
                type="text"
                maxLength={120}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={isBn ? 'যেমন: কুরিয়ার ও অর্ডার ফলো-আপ টিম' : 'Short role note'}
                className="w-full h-10 px-3.5 rounded-xl border border-slate-200 bg-[#FFF9EC]/40 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {isBn ? 'রোল কার্ডের রঙ' : 'Role Badge Color'}
              </label>
              <div className="grid grid-cols-4 gap-2">
                {(['teal', 'cyan', 'slate', 'amber'] as RoleColorKey[]).map((ck) => {
                  const theme = ROLE_COLOR_THEMES[ck];
                  const selected = colorKey === ck;
                  return (
                    <button
                      key={ck}
                      type="button"
                      onClick={() => setColorKey(ck)}
                      className={`h-9 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer transition-all ${
                        selected
                          ? `${theme.chipBg} ${theme.chipText} ${theme.chipBorder} ring-2 ring-[#0F766E]/25`
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full ${theme.dotBg}`} />
                      <span>
                        {ck === 'teal'
                          ? isBn
                            ? 'টিল'
                            : 'Teal'
                          : ck === 'cyan'
                          ? isBn
                            ? 'সায়ান'
                            : 'Cyan'
                          : ck === 'slate'
                          ? isBn
                            ? 'স্লেট'
                            : 'Slate'
                          : isBn
                          ? 'অ্যাম্বার'
                          : 'Amber'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {!editingRole && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'শুরুর পারমিশন টেমপ্লেট' : 'Starting Grants'}
                </label>
                <select
                  value={copyFromRoleId}
                  onChange={(e) => setCopyFromRoleId(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
                >
                  <option value="">
                    {isBn ? 'খালি থেকে শুরু করুন (০টি পারমিশন)' : 'Start empty (0 permissions)'}
                  </option>
                  {existingRoles
                    .filter((r) => r.id !== 'super_admin')
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {isBn
                          ? `${getRoleDisplayName(r, true)} থেকে কপি করুন (${formatRoleNum(
                              r.permissions.length,
                              true
                            )}টি)`
                          : `Copy from ${getRoleDisplayName(r, false)} (${r.permissions.length})`}
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {editingRole
                  ? isBn
                    ? 'আপডেট সংরক্ষণ'
                    : 'Update Role'
                  : isBn
                  ? 'রোল তৈরি করুন'
                  : 'Create Role'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. Custom Role Delete Modal with Reassignment Guard (G2)
 * ========================================================================== */

interface DeleteCustomRoleModalProps {
  role: RoleDefinition | null;
  affectedStaff: StaffUser[];
  availableTargetRoles: RoleDefinition[];
  isBn: boolean;
  isProcessing: boolean;
  onClose: () => void;
  onConfirmDelete: (role: RoleDefinition, reassignToRoleId?: string) => Promise<void> | void;
}

export const DeleteCustomRoleModal: React.FC<DeleteCustomRoleModalProps> = ({
  role,
  affectedStaff,
  availableTargetRoles,
  isBn,
  isProcessing,
  onClose,
  onConfirmDelete,
}) => {
  const [reassignTargetId, setReassignTargetId] = useState('moderator');

  useEffect(() => {
    if (role && availableTargetRoles.length > 0) {
      const mod = availableTargetRoles.find((r) => r.id === 'moderator');
      setReassignTargetId((mod || availableTargetRoles[0]).id);
    }
  }, [role, availableTargetRoles]);

  if (!role) return null;

  const hasMembers = affectedStaff.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[1px] p-4"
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
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              hasMembers
                ? 'bg-amber-50 text-amber-700 border-amber-200'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            {hasMembers ? <AlertTriangle className="w-5 h-5" /> : <Trash2 className="w-5 h-5" />}
          </div>
          <div className="min-w-0 space-y-1.5">
            <h3 className="text-base font-bold text-slate-900">
              {hasMembers
                ? isBn
                  ? 'স্টাফ থাকায় রোল সরাসরি মুছে ফেলা যাবে না'
                  : 'Reassign Staff Before Deleting Role'
                : isBn
                ? 'কাস্টম রোল মুছে ফেলুন'
                : 'Delete Custom Role'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {hasMembers
                ? isBn
                  ? `"${getRoleDisplayName(role, true)}" রোলে বর্তমানে ${formatRoleNum(
                      affectedStaff.length,
                      true
                    )} জন স্টাফ রয়েছেন। মুছে ফেলার আগে তাদের নতুন রোল নির্ধারণ করতে হবে:`
                  : `"${getRoleDisplayName(role, false)}" currently has ${affectedStaff.length} staff member(s). Reassign them to another role before deleting:`
                : isBn
                ? `"${getRoleDisplayName(role, true)}" কাস্টম রোলটি স্থায়ীভাবে মুছে ফেলা হবে।`
                : `Permanently delete the custom role "${getRoleDisplayName(role, false)}"?`}
            </p>
          </div>
        </div>

        {hasMembers && (
          <div className="space-y-3 rounded-xl bg-amber-50/70 border border-amber-200 p-3.5">
            <div className="flex flex-wrap gap-1.5">
              {affectedStaff.map((s) => (
                <span
                  key={s.id}
                  className="px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-xs font-semibold text-slate-800"
                >
                  {s.name}
                </span>
              ))}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1">
                {isBn ? 'নতুন রোল নির্বাচন করুন' : 'Reassign members to'}
              </label>
              <select
                value={reassignTargetId}
                onChange={(e) => setReassignTargetId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
              >
                {availableTargetRoles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {getRoleDisplayName(r, isBn)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer"
          >
            {isBn ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() =>
              onConfirmDelete(role, hasMembers ? reassignTargetId : undefined)
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            {isProcessing && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {hasMembers
                ? isBn
                  ? 'রোল বদলে মুছে ফেলুন'
                  : 'Reassign & Delete'
                : isBn
                ? 'হ্যাঁ, মুছে ফেলুন'
                : 'Delete Role'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 4. Reverse Lookup Drawer / Panel (G6)
 * ========================================================================== */

interface ReverseLookupDrawerProps {
  permission: PermissionDefinition | null;
  roles: RoleDefinition[];
  staffList: StaffUser[];
  isBn: boolean;
  onClose: () => void;
}

export const ReverseLookupDrawer: React.FC<ReverseLookupDrawerProps> = ({
  permission,
  roles,
  staffList,
  isBn,
  onClose,
}) => {
  if (!permission) return null;

  const groupId = resolvePermissionDisplayGroupId(permission);
  const groupMeta = PERMISSION_AREA_GROUPS.find((g) => g.id === groupId);
  const { grantingRoles, holdingStaff } = computeReverseLookup(permission, roles, staffList);
  const sensitive = isSensitivePermission(permission);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <aside
        className="w-full max-w-md bg-[#FFF9EC] h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-white border-b border-slate-200 px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {getPermissionDisplayName(permission, isBn)}
              </h3>
              <p className="text-[11px] font-mono text-slate-500 truncate">{permission.id}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-[#FFF9EC] border border-amber-200/80 text-xs font-bold text-slate-700">
                {isBn ? groupMeta?.titleBn || permission.module : groupMeta?.titleEn || permission.module}
              </span>
              {sensitive && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-300/80 text-xs font-bold text-amber-800">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>{isBn ? 'সংবেদনশীল' : 'Sensitive'}</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{permission.description}</p>
          </div>

          {/* Roles granting this permission */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#0F766E]" />
                <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                  {isBn ? 'যেসব রোলে এই অনুমতি আছে' : 'Roles Granting This Permission'}
                </h4>
              </div>
              <span className="text-xs font-bold text-[#0F766E] tabular-nums">
                {formatRoleNum(grantingRoles.length, isBn)}/{formatRoleNum(roles.length, isBn)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {roles.map((r) => {
                const granted = isRoleGranted(r, permission.id);
                const theme = getRoleColorTheme(r.colorKey);
                return (
                  <div
                    key={r.id}
                    className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 border ${
                      granted
                        ? 'bg-[#0F766E]/5 border-[#0F766E]/25'
                        : 'bg-slate-50 border-slate-200/70'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${theme.dotBg}`} />
                      <span className="text-xs sm:text-sm font-semibold text-slate-800 truncate">
                        {getRoleDisplayName(r, isBn)}
                      </span>
                    </div>
                    {granted ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] shrink-0">
                        <Check className="w-3.5 h-3.5" />
                        <span>{isBn ? 'আছে' : 'Granted'}</span>
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-slate-400 shrink-0">
                        {isBn ? 'নেই' : 'Denied'}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Staff members holding this permission */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#0F766E]" />
                <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                  {isBn ? 'বর্তমানে যেসব স্টাফের অ্যাক্সেস আছে' : 'Staff Members Holding Access'}
                </h4>
              </div>
              <span className="text-xs font-bold text-[#0F766E] tabular-nums">
                {formatRoleNum(holdingStaff.length, isBn)}
              </span>
            </div>

            {holdingStaff.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">
                {isBn
                  ? 'এই মুহূর্তে কোনো স্টাফ সদস্যের এই অনুমতি নেই।'
                  : 'No staff members currently hold this permission.'}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {holdingStaff.map(({ staff, roleLabelBn, roleLabelEn, isSuspended }) => (
                  <li
                    key={staff.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200/75 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                        {staff.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {isBn ? roleLabelBn : roleLabelEn}
                        {isSuspended ? (isBn ? ' · স্থগিত' : ' · Suspended') : ''}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};

/* ============================================================================
 * 5. Create Custom Role Permission Modal (PART H)
 * ========================================================================== */

interface CustomPermissionModalProps {
  isOpen: boolean;
  existingPermissions: PermissionDefinition[];
  isBn: boolean;
  isSaving: boolean;
  onClose: () => void;
  onSave: (payload: {
    nameBn: string;
    nameEn: string;
    areaGroupId: string;
    description?: string;
  }) => Promise<void> | void;
}

export const CustomPermissionModal: React.FC<CustomPermissionModalProps> = ({
  isOpen,
  existingPermissions,
  isBn,
  isSaving,
  onClose,
  onSave,
}) => {
  const [nameBn, setNameBn] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [areaGroupId, setAreaGroupId] = useState<string>(PERMISSION_AREA_GROUPS[0].id);
  const [description, setDescription] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setNameBn('');
    setNameEn('');
    setAreaGroupId(PERMISSION_AREA_GROUPS[0].id);
    setDescription('');
    setErrorMsg(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBn = nameBn.trim();
    const cleanEn = (nameEn.trim() || cleanBn).trim();
    if (!cleanBn) {
      setErrorMsg(isBn ? 'পারমিশনের বাংলা নাম লিখুন।' : 'Please enter a permission name.');
      return;
    }

    const duplicate = existingPermissions.some(
      (p) =>
        (p.nameBn || '').trim().toLowerCase() === cleanBn.toLowerCase() ||
        p.name.trim().toLowerCase() === cleanEn.toLowerCase()
    );
    if (duplicate) {
      setErrorMsg(
        isBn ? 'এই নামে একটি পারমিশন ইতোমধ্যে রয়েছে।' : 'A permission with this name already exists.'
      );
      return;
    }

    await onSave({
      nameBn: cleanBn,
      nameEn: cleanEn,
      areaGroupId,
      description: description.trim() || undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-[1px] sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full sm:max-w-md bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-white border-b border-slate-200 px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <h3 className="text-base font-bold text-slate-900 truncate">
              {isBn ? 'নতুন কাস্টম পারমিশন' : 'New Custom Permission'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isBn ? 'পারমিশনের বাংলা নাম *' : 'Bangla Name *'}
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={nameBn}
                onChange={(e) => setNameBn(e.target.value)}
                placeholder={isBn ? 'যেমন: বিশেষ ছাড় অনুমোদন' : 'e.g. বিশেষ ছাড় অনুমোদন'}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-[#FFF9EC]/40 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isBn ? 'ইংরেজি নাম (ঐচ্ছিক)' : 'English Name (Optional)'}
              </label>
              <input
                type="text"
                maxLength={80}
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                placeholder="e.g. Approve Special Discount"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-[#FFF9EC]/40 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isBn ? 'মডিউল / বিভাগ *' : 'Area / Module *'}
              </label>
              <select
                value={areaGroupId}
                onChange={(e) => setAreaGroupId(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              >
                {PERMISSION_AREA_GROUPS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {isBn ? g.titleBn : g.titleEn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isBn ? 'বিবরণ (ঐচ্ছিক)' : 'Description (Optional)'}
              </label>
              <input
                type="text"
                maxLength={140}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={isBn ? 'সংক্ষিপ্ত ব্যবহারের বিবরণ' : 'Short usage note'}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-[#FFF9EC]/40 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isBn ? 'পারমিশন যোগ করুন' : 'Add Permission'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ============================================================================
 * 6. Delete Custom Permission Modal (PART H)
 * ========================================================================== */

interface DeleteCustomPermissionModalProps {
  permission: PermissionDefinition | null;
  isBn: boolean;
  isProcessing: boolean;
  onClose: () => void;
  onConfirmDelete: (perm: PermissionDefinition) => Promise<void> | void;
}

export const DeleteCustomPermissionModal: React.FC<DeleteCustomPermissionModalProps> = ({
  permission,
  isBn,
  isProcessing,
  onClose,
  onConfirmDelete,
}) => {
  if (!permission) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[1px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border bg-red-50 text-red-700 border-red-200">
            <Trash2 className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-1.5">
            <h3 className="text-base font-bold text-slate-900">
              {isBn ? 'কাস্টম পারমিশন মুছে ফেলুন' : 'Delete Custom Permission'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {isBn
                ? `"${getPermissionDisplayName(permission, true)}" কাস্টম পারমিশনটি স্থায়ীভাবে মুছে ফেলা হবে এবং সব রোল থেকে সরিয়ে দেওয়া হবে।`
                : `Permanently delete "${getPermissionDisplayName(permission, false)}" and revoke it from all roles?`}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer"
          >
            {isBn ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onConfirmDelete(permission)}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            {isProcessing && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isBn ? 'হ্যাঁ, মুছে ফেলুন' : 'Delete Permission'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
