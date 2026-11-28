import React, { useEffect, useRef, useState } from 'react';
import {
  Edit2,
  Eye,
  GitMerge,
  MoreHorizontal,
  Power,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { StaffUser } from '../../../types';
import { StaffGuardState } from './staffUtils';

export interface StaffRowActionsProps {
  staff: StaffUser;
  isBn: boolean;
  isSuperAdmin: boolean;
  isActive: boolean;
  guard: StaffGuardState;
  hasDuplicateMerge: boolean;
  mode: 'table' | 'card';
  onViewProfile: () => void;
  onMerge?: () => void;
  onEdit: () => void;
  onToggleStatus: () => void;
  onDelete: () => void;
  onRestore?: () => void;
}

interface ActionItemDescriptor {
  key: string;
  label: string;
  icon: React.ReactNode;
  disabled?: boolean;
  disabledReason?: string;
  chipClass: string;
  iconBtnClass: string;
  menuItemClass: string;
  onClick: () => void;
}

/**
 * R1 — 3-tier responsive Staff Row Actions:
 * 1. Wide screens (`xl+`, >=1280px, table mode): labelled chips on ONE clean non-wrapping line.
 * 2. Medium screens (`lg` to `<xl`, 1024–1279px, table mode): icon-only buttons on ONE clean line
 *    with the Bangla/English label as `title` tooltip and `aria-label`.
 * 3. Narrow widths (`<1024px` tablet table AND mobile cards): single three-dot (`⋯`) button
 *    (`>=44x44px`) opening a fixed-positioned floating menu (never clipped by table overflow).
 *
 * Every action stays in the exact same order with the same icon, label, and disabled/guard state.
 */
export const StaffRowActions: React.FC<StaffRowActionsProps> = ({
  staff,
  isBn,
  isSuperAdmin,
  isActive,
  guard,
  hasDuplicateMerge,
  mode,
  onViewProfile,
  onMerge,
  onEdit,
  onToggleStatus,
  onDelete,
  onRestore,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; openUp: boolean } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const actions: ActionItemDescriptor[] = [
    {
      key: 'profile',
      label: isBn ? 'প্রোফাইল' : 'Profile',
      icon: <Eye className="w-4 h-4 xl:w-3.5 xl:h-3.5 text-[#0F766E] shrink-0" />,
      chipClass: 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700',
      iconBtnClass: 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700',
      menuItemClass: 'text-slate-800 hover:bg-[#FFF9EC]',
      onClick: onViewProfile,
    },
  ];

  if (isSuperAdmin && !staff.isRemoved) {
    if (hasDuplicateMerge && onMerge) {
      actions.push({
        key: 'merge',
        label: isBn ? 'মার্জ করুন' : 'Merge',
        icon: <GitMerge className="w-4 h-4 xl:w-3.5 xl:h-3.5 text-amber-800 shrink-0" />,
        chipClass: 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900',
        iconBtnClass: 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900',
        menuItemClass: 'text-amber-900 hover:bg-amber-50',
        onClick: onMerge,
      });
    }

    actions.push({
      key: 'edit',
      label: isBn ? 'সম্পাদনা' : 'Edit',
      icon: <Edit2 className="w-4 h-4 xl:w-3.5 xl:h-3.5 text-[#0F766E] shrink-0" />,
      chipClass: 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800',
      iconBtnClass: 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800',
      menuItemClass: 'text-slate-800 hover:bg-[#FFF9EC]',
      onClick: onEdit,
    });

    actions.push({
      key: 'toggle',
      label: isActive
        ? isBn
          ? 'স্থগিত করুন'
          : 'Suspend'
        : isBn
        ? 'সক্রিয় করুন'
        : 'Reinstate',
      icon: (
        <Power
          className={`w-4 h-4 xl:w-3.5 xl:h-3.5 shrink-0 ${
            isActive ? 'text-amber-800' : 'text-emerald-800'
          }`}
        />
      ),
      disabled: !guard.canSuspendOrToggle,
      disabledReason: !guard.canSuspendOrToggle
        ? isBn
          ? guard.suspendReasonBn
          : guard.suspendReasonEn
        : undefined,
      chipClass: isActive
        ? 'border-amber-200 bg-amber-50/70 hover:bg-amber-100 text-amber-900'
        : 'border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-900',
      iconBtnClass: isActive
        ? 'border-amber-200 bg-amber-50/70 hover:bg-amber-100 text-amber-900'
        : 'border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-900',
      menuItemClass: isActive
        ? 'text-amber-900 hover:bg-amber-50'
        : 'text-emerald-900 hover:bg-emerald-50',
      onClick: onToggleStatus,
    });

    actions.push({
      key: 'delete',
      label: isBn ? 'মুছুন' : 'Remove',
      icon: <Trash2 className="w-4 h-4 xl:w-3.5 xl:h-3.5 text-red-700 shrink-0" />,
      disabled: !guard.canDelete,
      disabledReason: !guard.canDelete
        ? isBn
          ? guard.deleteReasonBn
          : guard.deleteReasonEn
        : undefined,
      chipClass: 'border-red-200 bg-red-50/60 hover:bg-red-100 text-red-700',
      iconBtnClass: 'border-red-200 bg-red-50/60 hover:bg-red-100 text-red-700',
      menuItemClass: 'text-red-700 hover:bg-red-50',
      onClick: onDelete,
    });
  }

  if (isSuperAdmin && staff.isRemoved && onRestore) {
    actions.push({
      key: 'restore',
      label: isBn ? 'পুনরুদ্ধার' : 'Restore',
      icon: <RotateCcw className="w-4 h-4 xl:w-3.5 xl:h-3.5 text-emerald-800 shrink-0" />,
      chipClass: 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800',
      iconBtnClass: 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800',
      menuItemClass: 'text-emerald-800 hover:bg-emerald-50',
      onClick: onRestore,
    });
  }

  const computePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 224;
    const estimatedHeight = actions.length * 48 + 16;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    const rawLeft = rect.right - menuWidth;
    const left = Math.max(8, Math.min(rawLeft, window.innerWidth - menuWidth - 8));
    const top = openUp ? Math.max(8, rect.top - 6) : Math.min(window.innerHeight - 16, rect.bottom + 6);
    setMenuPos({ top, left, openUp });
  };

  useEffect(() => {
    if (!menuOpen) return;
    computePosition();

    const handlePointerDown = (ev: MouseEvent | TouchEvent) => {
      const target = ev.target as Node | null;
      if (
        menuRef.current &&
        target &&
        !menuRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setMenuOpen(false);
    };
    const handleScrollOrResize = () => setMenuOpen(false);

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [menuOpen, actions.length]);

  const toggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    setMenuOpen((prev) => !prev);
  };

  const renderOverflowMenu = () => (
    <div className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleMenu}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={isBn ? `${staff.name} অ্যাকশন মেনু` : `Actions for ${staff.name}`}
        title={isBn ? 'অ্যাকশন' : 'Actions'}
        className="inline-flex items-center justify-center w-11 h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 transition-colors cursor-pointer shrink-0"
      >
        <MoreHorizontal className="w-5 h-5" />
      </button>

      {menuOpen && menuPos && (
        <div
          ref={menuRef}
          role="menu"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            top: `${menuPos.top}px`,
            left: `${menuPos.left}px`,
            transform: menuPos.openUp ? 'translateY(-100%)' : undefined,
          }}
          className="z-[70] w-56 rounded-2xl border border-slate-200 bg-white shadow-xl py-1.5 overflow-hidden"
        >
          {actions.map((action) => (
            <button
              key={action.key}
              type="button"
              role="menuitem"
              disabled={action.disabled}
              title={action.disabled && action.disabledReason ? action.disabledReason : action.label}
              onClick={() => {
                if (action.disabled) return;
                setMenuOpen(false);
                action.onClick();
              }}
              className={`w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2.5 text-left text-sm font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${action.menuItemClass}`}
            >
              {action.icon}
              <span className="min-w-0 flex-1">
                <span className="block leading-tight">{action.label}</span>
                {action.disabled && action.disabledReason && (
                  <span className="block text-[10px] font-medium text-slate-500 mt-0.5 leading-snug">
                    {action.disabledReason}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  if (mode === 'card') {
    return renderOverflowMenu();
  }

  return (
    <div className="inline-flex items-center justify-end">
      {/* Tier 1 (xl+ >= 1280px): Labelled chips on ONE clean non-wrapping row */}
      <div className="hidden xl:inline-flex items-center justify-end gap-1.5 flex-nowrap">
        {actions.map((action) => (
          <button
            key={action.key}
            type="button"
            disabled={action.disabled}
            title={action.disabled && action.disabledReason ? action.disabledReason : undefined}
            aria-label={action.label}
            onClick={action.onClick}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${action.chipClass}`}
          >
            {action.icon}
            <span>{action.label}</span>
          </button>
        ))}
      </div>

      {/* Tier 2 (lg to <xl, 1024px–1279px): Icon-only buttons in ONE clean row with Bangla tooltip */}
      <div className="hidden lg:inline-flex xl:hidden items-center justify-end gap-1 flex-nowrap">
        {actions.map((action) => (
          <button
            key={action.key}
            type="button"
            disabled={action.disabled}
            title={
              action.disabled && action.disabledReason
                ? `${action.label} — ${action.disabledReason}`
                : action.label
            }
            aria-label={action.label}
            onClick={action.onClick}
            className={`inline-flex items-center justify-center w-9 h-9 rounded-lg border shrink-0 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${action.iconBtnClass}`}
          >
            {action.icon}
          </button>
        ))}
      </div>

      {/* Tier 3 (<lg, tablet table 768px–1023px): Single three-dot menu button */}
      <div className="inline-flex lg:hidden">{renderOverflowMenu()}</div>
    </div>
  );
};
