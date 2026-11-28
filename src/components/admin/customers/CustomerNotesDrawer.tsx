import React, { useState } from 'react';
import {
  X,
  StickyNote,
  Plus,
  Pencil,
  Trash2,
  Check,
  MessageSquareText,
  Lock,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import type { CustomerStaffNote, StaffUser, UserRole } from '../../../types';
import {
  CustomerOwnOrderNote,
  ResolvedCustomerIdentity,
} from './customerIdentityEngine';
import {
  formatPerfDateTime,
  formatPerfNumber,
  getStatusLabelAndTone,
} from '../products/productPerformanceEngine';

interface CustomerNotesDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  identity: ResolvedCustomerIdentity;
  staffNotes: CustomerStaffNote[];
  customerOwnNotes: CustomerOwnOrderNote[];
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  currentAuthUid?: string | null;
  isBn: boolean;
  onAddStaffNote: (text: string) => Promise<void>;
  onUpdateStaffNote: (noteId: string, text: string) => Promise<void>;
  onDeleteStaffNote: (noteId: string) => Promise<void>;
  onNavigateToOrder: (orderId: string) => void;
}

export const CustomerNotesDrawer: React.FC<CustomerNotesDrawerProps> = ({
  isOpen,
  onClose,
  identity,
  staffNotes,
  customerOwnNotes,
  currentRole,
  currentStaff,
  currentAuthUid,
  isBn,
  onAddStaffNote,
  onUpdateStaffNote,
  onDeleteStaffNote,
  onNavigateToOrder,
}) => {
  const [newText, setNewText] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyNoteId, setBusyNoteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const canModifyNote = (note: CustomerStaffNote): boolean => {
    if (currentRole === 'super_admin') return true;
    const candidates = [
      currentStaff?.id,
      currentStaff?.email,
      currentAuthUid,
    ]
      .filter(Boolean)
      .map((v) => String(v).trim().toLowerCase());
    return candidates.includes(String(note.authorId || '').trim().toLowerCase());
  };

  const handleSubmitNew = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newText.trim();
    if (!trimmed) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await onAddStaffNote(trimmed);
      setNewText('');
    } catch {
      setErrorMsg(isBn ? 'নোট সংরক্ষণ করা যায়নি' : 'Failed to save note');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveEdit = async (noteId: string) => {
    const trimmed = editText.trim();
    if (!trimmed) return;
    setBusyNoteId(noteId);
    setErrorMsg(null);
    try {
      await onUpdateStaffNote(noteId, trimmed);
      setEditingId(null);
      setEditText('');
    } catch {
      setErrorMsg(isBn ? 'নোট আপডেট করা যায়নি' : 'Failed to update note');
    } finally {
      setBusyNoteId(null);
    }
  };

  const handleDelete = async (noteId: string) => {
    setBusyNoteId(noteId);
    setErrorMsg(null);
    try {
      await onDeleteStaffNote(noteId);
      setConfirmDeleteId(null);
    } catch {
      setErrorMsg(isBn ? 'নোট মুছে ফেলা যায়নি' : 'Failed to delete note');
    } finally {
      setBusyNoteId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px] print:hidden"
      onClick={onClose}
    >
      <aside
        className="relative w-full max-w-md h-full bg-[#FFF9EC] dark:bg-slate-900 border-l border-[#EAE0C8] dark:border-slate-800 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={isBn ? 'নোটস প্যানেল' : 'Notes panel'}
      >
        {/* Drawer Header */}
        <div className="px-5 py-4 bg-white dark:bg-slate-900 border-b border-[#EAE0C8] dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center text-amber-700 dark:text-amber-300 shrink-0">
              <StickyNote className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {isBn ? 'গ্রাহক নোটস' : 'Customer Notes'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {identity.displayName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {errorMsg && (
            <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* GROUP 1: Staff Internal Notes (Staff-Only) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>{isBn ? 'স্টাফ অভ্যন্তরীণ নোট' : 'Staff Internal Notes'}</span>
              </h3>
              <span className="text-xs font-semibold text-[#0F766E] dark:text-teal-300 tabular-nums">
                {formatPerfNumber(staffNotes.length, isBn)}
              </span>
            </div>

            {/* Add Staff Note Form */}
            <form onSubmit={handleSubmitNew} className="bg-white dark:bg-slate-800/80 rounded-2xl border border-[#EAE0C8] dark:border-slate-700 p-3 space-y-2.5">
              <textarea
                rows={3}
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                maxLength={2000}
                placeholder={isBn ? 'নতুন অভ্যন্তরীণ নোট লিখুন...' : 'Write an internal staff note...'}
                className="w-full text-xs sm:text-sm bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden resize-none"
              />
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/70">
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {formatPerfNumber(newText.length, isBn)} / {formatPerfNumber(2000, isBn)}
                </span>
                <button
                  type="submit"
                  disabled={!newText.trim() || isSaving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-45 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{isBn ? 'নোট যুক্ত করুন' : 'Add Note'}</span>
                </button>
              </div>
            </form>

            {/* Staff Notes List (Newest First) */}
            {staffNotes.length === 0 ? (
              <div className="p-5 rounded-2xl bg-white/80 dark:bg-slate-800/50 border border-dashed border-[#DFD3B8] dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
                {isBn ? 'এখনও কোনো স্টাফ নোট যুক্ত করা হয়নি' : 'No staff notes yet'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {staffNotes.map((note) => {
                  const modifiable = canModifyNote(note);
                  const isEditing = editingId === note.id;
                  const isConfirmingDelete = confirmDeleteId === note.id;
                  const isBusy = busyNoteId === note.id;

                  return (
                    <div
                      key={note.id}
                      className="p-3.5 rounded-2xl bg-white dark:bg-slate-800/80 border border-[#EAE0C8] dark:border-slate-700 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-800 dark:text-slate-200">
                            {note.authorName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {formatPerfDateTime(note.createdAt, isBn)}
                          </span>
                        </div>

                        {modifiable && !isEditing && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(note.id);
                                setEditText(note.text);
                                setConfirmDeleteId(null);
                              }}
                              aria-label={isBn ? 'সম্পাদনা' : 'Edit'}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-[#0F766E] hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(isConfirmingDelete ? null : note.id)}
                              aria-label={isBn ? 'মুছুন' : 'Delete'}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            rows={3}
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            maxLength={2000}
                            className="w-full p-2 rounded-xl border border-teal-300 dark:border-teal-700 bg-white dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-hidden resize-none"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setEditText('');
                              }}
                              className="px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              {isBn ? 'বাতিল' : 'Cancel'}
                            </button>
                            <button
                              type="button"
                              disabled={!editText.trim() || isBusy}
                              onClick={() => handleSaveEdit(note.id)}
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D655E] disabled:opacity-50 cursor-pointer"
                            >
                              {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                              <span>{isBn ? 'সংরক্ষণ' : 'Save'}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                          {note.text}
                        </p>
                      )}

                      {isConfirmingDelete && (
                        <div className="pt-2 border-t border-rose-100 dark:border-rose-900/50 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                            {isBn ? 'নোটটি মুছে ফেলবেন?' : 'Delete this note?'}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-lg text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              {isBn ? 'না' : 'No'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDelete(note.id)}
                              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                            >
                              {isBn ? 'মুছুন' : 'Delete'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Divider */}
          <hr className="border-[#EAE0C8] dark:border-slate-800" />

          {/* GROUP 2: Customer's Own Order Notes (Read-Only) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <MessageSquareText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{isBn ? 'গ্রাহকের অর্ডার নোট' : "Customer's Order Notes"}</span>
              </h3>
              <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                {formatPerfNumber(customerOwnNotes.length, isBn)}
              </span>
            </div>

            {customerOwnNotes.length === 0 ? (
              <div className="p-5 rounded-2xl bg-white/80 dark:bg-slate-800/50 border border-dashed border-[#DFD3B8] dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
                {isBn ? 'গ্রাহকের কোনো অর্ডার নোট নেই' : 'No customer order notes'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {customerOwnNotes.map((cn) => {
                  const st = getStatusLabelAndTone(cn.orderStatus, isBn);
                  return (
                    <div
                      key={cn.id}
                      className="p-3.5 rounded-2xl bg-indigo-50/45 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/50 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onNavigateToOrder(cn.orderId);
                          }}
                          className="inline-flex items-center gap-1 font-mono font-bold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
                        >
                          <span>#{cn.orderId}</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                        <span className={`font-semibold ${st.text}`}>{st.label}</span>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {cn.text}
                      </p>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatPerfDateTime(cn.createdAt, isBn)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
};
