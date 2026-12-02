import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Plus,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import { IntegrationLogo } from '../integrations/IntegrationLogo.tsx';

export interface UnifiedPermissionRowItem {
  id: string;
  key: string;
  labelBn: string;
  enabled: boolean;
  isCustom?: boolean;
  busy?: boolean;
}

export interface UnifiedPermissionFolder {
  id: string;
  labelBn: string;
  isCustom?: boolean;
  items: UnifiedPermissionRowItem[];
}

export interface FolderPermissionSectionProps {
  sectionId: string;
  title: string;
  iconKey: string;
  statusLabel?: string;
  statusTone?: 'connected' | 'disconnected' | 'custom' | 'warning' | 'error';
  isCustomSection?: boolean;
  isFocused?: boolean;
  loading?: boolean;
  searchQuery?: string;
  folders: UnifiedPermissionFolder[];
  errorMsg?: string | null;
  onToggleItem: (item: UnifiedPermissionRowItem, folder: UnifiedPermissionFolder) => Promise<void> | void;
  onAddPermissionClick?: (defaultFolderId?: string) => void;
  onAddFolderClick?: () => void;
  onDeleteCustomItem?: (item: UnifiedPermissionRowItem) => Promise<void> | void;
  onDeleteCustomFolder?: (folder: UnifiedPermissionFolder) => Promise<void> | void;
  onDeleteCustomSection?: () => Promise<void> | void;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBn(val: number | string): string {
  return String(val).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export const FolderPermissionSection: React.FC<FolderPermissionSectionProps> = ({
  sectionId,
  title,
  iconKey,
  statusLabel = 'সংযুক্ত',
  statusTone = 'connected',
  isCustomSection = false,
  isFocused = false,
  loading = false,
  searchQuery = '',
  folders,
  errorMsg,
  onToggleItem,
  onAddPermissionClick,
  onAddFolderClick,
  onDeleteCustomItem,
  onDeleteCustomFolder,
  onDeleteCustomSection,
}) => {
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState<
    | { kind: 'item'; item: UnifiedPermissionRowItem }
    | { kind: 'folder'; folder: UnifiedPermissionFolder }
    | { kind: 'section' }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const { visibleFolders, sectionMatched } = useMemo(() => {
    if (!normalizedQuery) {
      return { visibleFolders: folders, sectionMatched: false };
    }
    const secHit = title.toLowerCase().includes(normalizedQuery);
    if (secHit) {
      return { visibleFolders: folders, sectionMatched: true };
    }
    const matched = folders
      .map((folder) => {
        const folderHit = folder.labelBn.toLowerCase().includes(normalizedQuery);
        if (folderHit) return folder;
        const itemHits = folder.items.filter(
          (it) =>
            it.labelBn.toLowerCase().includes(normalizedQuery) ||
            it.key.toLowerCase().includes(normalizedQuery)
        );
        if (itemHits.length > 0) {
          return { ...folder, items: itemHits };
        }
        return null;
      })
      .filter((f): f is UnifiedPermissionFolder => Boolean(f));
    return { visibleFolders: matched, sectionMatched: false };
  }, [folders, normalizedQuery, title]);

  if (normalizedQuery && !sectionMatched && visibleFolders.length === 0) {
    return null;
  }

  const toggleFolder = (folderId: string) => {
    setOpenFolders((prev) => ({ ...prev, [folderId]: !prev[folderId] }));
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete || deleting) return;
    setDeleting(true);
    try {
      if (confirmDelete.kind === 'item' && onDeleteCustomItem) {
        await onDeleteCustomItem(confirmDelete.item);
      } else if (confirmDelete.kind === 'folder' && onDeleteCustomFolder) {
        await onDeleteCustomFolder(confirmDelete.folder);
      } else if (confirmDelete.kind === 'section' && onDeleteCustomSection) {
        await onDeleteCustomSection();
      }
      setConfirmDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const effectiveStatusTone =
    !isCustomSection && errorMsg ? 'error' : statusTone;
  const effectiveStatusLabel =
    !isCustomSection && errorMsg ? 'সমস্যা আছে' : statusLabel;

  const statusBadgeCls =
    effectiveStatusTone === 'disconnected'
      ? 'bg-slate-100 text-slate-700 border-slate-300'
      : effectiveStatusTone === 'error'
        ? 'bg-rose-50 text-rose-700 border-rose-200'
        : effectiveStatusTone === 'warning'
          ? 'bg-amber-50 text-amber-800 border-amber-200'
          : effectiveStatusTone === 'custom'
            ? 'bg-teal-50 text-[#0F766E] border-teal-200'
            : 'bg-emerald-50 text-emerald-700 border-emerald-200';

  return (
    <section
      id={`permission-section-${sectionId}`}
      data-testid={`permission-section-${sectionId}`}
      className={`rounded-2xl sm:rounded-3xl bg-white border shadow-xs overflow-hidden transition-all ${
        isFocused ? 'border-[#0F766E] ring-2 ring-[#0F766E]/20' : 'border-[#EAE0C8]'
      }`}
    >
      {/* Clean Header: Official Logo + Name + status badge (plus Delete for custom section) */}
      <div className="px-4 sm:px-6 py-4 bg-[#FFF9EC] border-b border-[#EAE0C8] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <IntegrationLogo id={iconKey} size="sm" />
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">{title}</h2>
          <span
            className={`px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold shrink-0 ${statusBadgeCls}`}
          >
            {effectiveStatusLabel}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isCustomSection && onDeleteCustomSection && (
            <button
              type="button"
              onClick={() => setConfirmDelete({ kind: 'section' })}
              aria-label={`${title} সেকশন মুছুন`}
              className="w-9 h-9 rounded-xl bg-white border border-[#EAE0C8] text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-4">
        {errorMsg && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-900">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="py-5 text-center text-xs font-semibold text-slate-500 flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-[#0F766E]" />
            <span>পারমিশন লোড হচ্ছে...</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
            {visibleFolders.map((folder) => {
              const autoExpand = Boolean(normalizedQuery && !sectionMatched);
              const isOpen = autoExpand || Boolean(openFolders[folder.id]);
              const enabledCount = folder.items.filter((it) => it.enabled).length;
              const totalCount = folder.items.length;

              return (
                <div
                  key={folder.id}
                  data-testid={`perm-folder-${sectionId}-${folder.id}`}
                  className={`rounded-2xl bg-[#FFF9EC]/60 border border-[#EAE0C8] overflow-hidden transition-all ${
                    isOpen ? 'md:col-span-2' : ''
                  }`}
                >
                  <div className="min-h-[50px] px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-[#FFF9EC]">
                    <button
                      type="button"
                      onClick={() => toggleFolder(folder.id)}
                      aria-expanded={isOpen}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-[#0F766E] shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      {isOpen ? (
                        <FolderOpen className="w-4 h-4 text-[#F2A007] shrink-0" />
                      ) : (
                        <Folder className="w-4 h-4 text-[#F2A007] shrink-0" />
                      )}
                      <span className="text-sm font-extrabold text-slate-900 truncate">
                        {folder.labelBn}
                      </span>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {folder.isCustom && onDeleteCustomFolder && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDelete({ kind: 'folder', folder });
                          }}
                          aria-label={`${folder.labelBn} ফোল্ডার মুছুন`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleFolder(folder.id)}
                        className="px-2.5 py-0.5 rounded-full bg-white border border-[#EAE0C8] text-[11px] font-bold text-slate-700 tabular-nums cursor-pointer whitespace-nowrap"
                      >
                        {toBn(enabledCount)}/{toBn(totalCount)} চালু
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="px-3.5 sm:px-4 pb-3.5 pt-2 border-t border-[#EAE0C8] bg-white space-y-2">
                      {folder.items.length === 0 ? (
                        <div className="py-2 text-xs text-slate-500">
                          এই ফোল্ডারে কোনো পারমিশন নেই।
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {folder.items.map((item) => (
                            <div
                              key={item.id}
                              className="py-2.5 flex items-center justify-between gap-3"
                            >
                              <span className="text-xs sm:text-sm font-semibold text-slate-800 leading-snug min-w-0 flex-1 break-words">
                                {item.labelBn}
                              </span>

                              <div className="flex items-center gap-2 shrink-0">
                                {item.isCustom && onDeleteCustomItem && (
                                  <button
                                    type="button"
                                    disabled={item.busy}
                                    onClick={() => setConfirmDelete({ kind: 'item', item })}
                                    aria-label={`${item.labelBn} মুছুন`}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-40"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={item.enabled}
                                  aria-label={`${title} — ${item.labelBn}`}
                                  disabled={item.busy}
                                  onClick={() => onToggleItem(item, folder)}
                                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                                    item.enabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                                  }`}
                                >
                                  <span
                                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                                      item.enabled ? 'translate-x-6' : 'translate-x-1'
                                    }`}
                                  />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {onAddPermissionClick && (
                        <div className="pt-1.5">
                          <button
                            type="button"
                            onClick={() => onAddPermissionClick(folder.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-[#0F766E]/45 hover:border-[#0F766E] text-xs font-extrabold text-[#0F766E] hover:bg-teal-50/40 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>নতুন পারমিশন</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Clean Section Footer Actions */}
        {(onAddPermissionClick || onAddFolderClick) && !loading && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {onAddPermissionClick && (
              <button
                type="button"
                onClick={() => onAddPermissionClick(visibleFolders[0]?.id)}
                className="min-h-[36px] px-3.5 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] hover:border-[#0F766E] text-xs font-extrabold text-[#0F766E] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>নতুন পারমিশন</span>
              </button>
            )}
            {onAddFolderClick && (
              <button
                type="button"
                onClick={onAddFolderClick}
                className="min-h-[36px] px-3.5 rounded-xl bg-white border border-[#EAE0C8] hover:border-[#0F766E] text-xs font-extrabold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>নতুন ফোল্ডার</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Confirmation Dialog for deleting custom item / custom folder / custom section */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-[140] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={deleting ? undefined : () => setConfirmDelete(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl p-5 space-y-4"
          >
            <div className="sm:hidden flex justify-center">
              <span className="w-10 h-1.5 rounded-full bg-[#D9CCA8]" />
            </div>
            <h3 className="text-base font-extrabold text-slate-900">
              {confirmDelete.kind === 'item'
                ? `"${confirmDelete.item.labelBn}" মুছে ফেলবেন?`
                : confirmDelete.kind === 'folder'
                  ? `"${confirmDelete.folder.labelBn}" ফোল্ডার মুছে ফেলবেন?`
                  : `"${title}" সেকশন মুছে ফেলবেন?`}
            </h3>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(null)}
                className="min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="min-h-[42px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'মুছে ফেলা হচ্ছে...' : 'মুছে ফেলুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
