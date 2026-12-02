import React, { useEffect, useState } from 'react';
import { MoreHorizontal, X, Check } from 'lucide-react';

export interface MobileOverflowActionItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  badge?: string | number;
  tone?: 'default' | 'primary' | 'danger' | 'amber';
}

interface MobileActionOverflowMenuProps {
  items: MobileOverflowActionItem[];
  ariaLabel?: string;
  sheetTitle?: string;
  breakpointClass?: string;
  testId?: string;
}

export const MobileActionOverflowMenu: React.FC<MobileActionOverflowMenuProps> = ({
  items,
  ariaLabel = 'More actions',
  sheetTitle = 'আরও অ্যাকশন',
  breakpointClass = 'md:hidden',
  testId = 'mobile-overflow-menu',
}) => {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  if (items.length === 0) return null;

  return (
    <div className={`${breakpointClass} shrink-0`}>
      <button
        type="button"
        data-testid={`${testId}-trigger`}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
      >
        <MoreHorizontal className="w-5 h-5" />
      </button>

      {isOpen && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setIsOpen(false)}
            className="fixed inset-0 z-[65] bg-slate-900/40 backdrop-blur-[1px]"
          />
          <div
            role="menu"
            data-testid={`${testId}-sheet`}
            className="fixed inset-x-0 bottom-0 z-[70] bg-white dark:bg-slate-900 rounded-t-2xl border-t border-slate-200 dark:border-slate-800 shadow-2xl pb-[calc(env(safe-area-inset-bottom)+12px)] max-h-[80vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                {sheetTitle}
              </span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close menu"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
              {items.map((item) => {
                const toneClass =
                  item.tone === 'danger'
                    ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                    : item.tone === 'primary'
                    ? 'text-[#0F766E] dark:text-teal-300 font-semibold hover:bg-teal-50/70 dark:hover:bg-teal-950/30'
                    : item.tone === 'amber'
                    ? 'text-amber-800 dark:text-amber-300 font-semibold hover:bg-amber-50 dark:hover:bg-amber-950/30'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800';

                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={() => {
                      if (item.disabled) return;
                      setIsOpen(false);
                      item.onClick();
                    }}
                    className={`w-full min-h-[46px] px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left text-sm font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      item.active
                        ? 'bg-[#E6F4F1] dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 font-semibold'
                        : toneClass
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      {item.icon && <span className="shrink-0">{item.icon}</span>}
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      {item.badge !== undefined && item.badge !== '' && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 tabular-nums">
                          {item.badge}
                        </span>
                      )}
                      {item.active && <Check className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
