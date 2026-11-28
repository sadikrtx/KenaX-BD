import React, { useState, useMemo, useEffect } from 'react';
import { AlertTriangle, Trash2, X, ArrowRightLeft } from 'lucide-react';
import {
  ResolvedTreeNode,
  flattenTreeNodes,
  formatCount,
  getTierLabel,
} from '../../../utils/categoryTaxonomy';

interface CategoryDeleteDialogProps {
  node: ResolvedTreeNode;
  tree: ResolvedTreeNode[];
  isBn: boolean;
  onCancel: () => void;
  onConfirmDelete: (moveTarget: ResolvedTreeNode | null) => void;
}

export const CategoryDeleteDialog: React.FC<CategoryDeleteDialogProps> = ({
  node,
  tree,
  isBn,
  onCancel,
  onConfirmDelete,
}) => {
  const destinations = useMemo(
    () => flattenTreeNodes(tree, node.id),
    [tree, node.id]
  );

  const [moveProducts, setMoveProducts] = useState(
    node.totalProductCount > 0 && destinations.length > 0
  );
  const [selectedDestId, setSelectedDestId] = useState(destinations[0]?.id || '');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const selectedDestination = useMemo(
    () => destinations.find((d) => d.id === selectedDestId) || null,
    [destinations, selectedDestId]
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? 'ক্যাটাগরি মুছুন' : 'Delete Category'}
    >
      <div
        className="w-full sm:max-w-md bg-white dark:bg-[#1C1A17] rounded-t-2xl sm:rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#EFE9DC] dark:border-[#2A2620] bg-[#FDF4F5] dark:bg-[#2B1518]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#BE123C]/12 text-[#BE123C] dark:text-[#FDA4AF] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {isBn ? 'ক্যাটাগরি মুছুন' : 'Delete Category'}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                {node.name} · {getTierLabel(node.level, isBn)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-9 h-9 rounded-xl text-slate-500 hover:bg-white/80 dark:hover:bg-[#1C1A17] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Exact Children + Products Impact Counters */}
          <div className="grid grid-cols-2 gap-3 tabular-nums">
            <div className="rounded-xl border border-[#E6DFD1] dark:border-[#2E2A24] bg-[#FAF6EC] dark:bg-[#23201B] p-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {isBn ? 'ভিতরের চাইল্ড' : 'Nested Children'}
              </div>
              <div className="text-xl font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">
                {isBn ? `${formatCount(node.descendantCount, true)}টি` : node.descendantCount}
              </div>
            </div>
            <div className="rounded-xl border border-[#E6DFD1] dark:border-[#2E2A24] bg-[#FAF6EC] dark:bg-[#23201B] p-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {isBn ? 'প্রভাবিত পণ্য' : 'Affected Products'}
              </div>
              <div className="text-xl font-extrabold text-[#BE123C] dark:text-[#FDA4AF] mt-0.5">
                {isBn ? `${formatCount(node.totalProductCount, true)}টি` : node.totalProductCount}
              </div>
            </div>
          </div>

          {/* Optional Move Products Reassignment */}
          {node.totalProductCount > 0 && destinations.length > 0 && (
            <div className="rounded-xl border border-[#B9E2DA] dark:border-[#1E4B44] bg-[#F1FAF8] dark:bg-[#122421] p-3.5 space-y-2.5">
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={moveProducts}
                  onChange={(e) => setMoveProducts(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#0F766E] cursor-pointer shrink-0"
                />
                <span className="text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] inline-flex items-center gap-1.5">
                  <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
                  {isBn
                    ? 'মোছার আগে পণ্য অন্য ক্যাটাগরিতে সরান'
                    : 'Move products to another category first'}
                </span>
              </label>

              {moveProducts && (
                <select
                  value={selectedDestId}
                  onChange={(e) => setSelectedDestId(e.target.value)}
                  className="w-full min-h-[48px] sm:min-h-[40px] px-3 py-2 rounded-xl border border-[#B9E2DA] dark:border-[#1E4B44] bg-white dark:bg-[#1C1A17] text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/35"
                >
                  {destinations.map((dest) => (
                    <option key={dest.id} value={dest.id}>
                      {dest.pathNames.join(' › ')} ({getTierLabel(dest.level, isBn)})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-[#EFE9DC] dark:border-[#2A2620] bg-[#FAF6EC] dark:bg-[#23201B] flex items-center justify-end gap-2.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[40px] px-4 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-white dark:bg-[#1C1A17] text-sm sm:text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#FFF9EC] dark:hover:bg-[#2A2620] cursor-pointer"
          >
            {isBn ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => onConfirmDelete(moveProducts ? selectedDestination : null)}
            className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-[#BE123C] hover:bg-[#9F1239] text-white text-sm sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>
              {moveProducts && selectedDestination
                ? isBn
                  ? 'সরিয়ে মুছুন'
                  : 'Move & Delete'
                : isBn
                ? 'মুছে ফেলুন'
                : 'Delete'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
