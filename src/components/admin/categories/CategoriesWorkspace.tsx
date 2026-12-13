import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  Plus,
  Search,
  LayoutGrid,
  Table2,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Pencil,
  Trash2,
  GripVertical,
  ChevronsUpDown,
  ChevronsDownUp,
  AlertTriangle,
  ExternalLink,
  CheckCircle2,
  MoreHorizontal,
  FolderInput,
  Copy,
  Star,
  RotateCcw,
  X,
  FolderTree,
  Layers,
  Tag,
  Package,
  CheckSquare,
} from 'lucide-react';
import type { Category, CategoryDisplayStyle, Product, StaffUser, UserRole } from '../../../types';
import { useLanguage } from '../../../context/LanguageContext';
import {
  CategoryFilterTarget,
  NodeFormPayload,
  ResolvedTreeNode,
  addChildNodeToCategory,
  buildCategoryTaxonomy,
  duplicateNodeSubtreeInCategories,
  filterCategoryTree,
  flattenTreeNodes,
  formatCount,
  getTierLabel,
  moveNodeInCategories,
  removeNodeFromCategory,
  reorderSiblingNodesInCategory,
  setBulkNodesVisibility,
  slugifyCategoryName,
  sortCategoriesByOrder,
  suggestOrphanCategoryNode,
  toggleNodeFeaturedInCategory,
  toggleNodeVisibilityInCategory,
  updateNodeInCategory,
} from '../../../utils/categoryTaxonomy';
import {
  CategoryVisualPreview,
  DisplayStyleMiniPreview,
  getCategoryTint,
} from './CategoryIconBadge';
import { CategoryCharts } from './CategoryCharts';
import { useHistoryModal } from '../../../utils/navigationHistory';
import { CategoryModalContext, CategoryNodeModal } from './CategoryNodeModal';
import { CategoryDeleteDialog } from './CategoryDeleteDialog';
import { useTouchSiblingDrag } from './useTouchSiblingDrag';
import {
  CATEGORY_AUTO_MOVE_PRESETS,
  DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC,
  MAX_CATEGORY_AUTO_MOVE_DURATION_SEC,
  MIN_CATEGORY_AUTO_MOVE_DURATION_SEC,
  normalizeCategoryAutoMoveDuration,
} from '../../../utils/categoryCarouselSettings';

const SESSION_VIEW_KEY = 'kenax_admin_categories_view_mode';
const EXPANDED_NODES_STORAGE_KEY = 'kenax_admin_categories_expanded_ids_v1';

export interface CategoriesWorkspaceProps {
  categories: Category[];
  products: Product[];
  categoryDisplayStyle?: CategoryDisplayStyle;
  onChangeCategoryDisplayStyle?: (style: CategoryDisplayStyle) => void;
  onAddCategory: (category: Category) => void;
  onUpdateCategory: (category: Category) => void;
  onReorderCategories?: (categories: Category[]) => void;
  onDeleteCategory: (categoryId: string) => void;
  onNavigateToProducts?: (filter: CategoryFilterTarget) => void;
  onOpenProductEdit?: (product: Product) => void;
  onReassignProductsCategory?: (
    productIds: string[],
    targetPath: { category: string; subcategory?: string; subSubcategory?: string }
  ) => void;
  hideEmptyCategoriesInStorefront?: boolean;
  onToggleHideEmptyInStorefront?: (next: boolean) => void;
  categoryAutoMoveEnabled?: boolean;
  categoryAutoMoveDurationSec?: number;
  onToggleCategoryAutoMove?: (enabled: boolean) => void;
  onChangeCategoryAutoMoveDuration?: (durationSec: number) => void;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
}

interface ToastState {
  message: string;
  undoSnapshot?: Category[];
  extraIdsToDeleteOnUndo?: string[];
}

const getDisplayStyleLabel = (style: CategoryDisplayStyle, isBn: boolean): string => {
  if (style === 'circle') return isBn ? 'সার্কেল' : 'Circle';
  if (style === 'icon') return isBn ? 'আইকন' : 'Icon';
  return isBn ? 'বক্স' : 'Box';
};

const getDepthSurfaceClass = (level: number): string => {
  if (level <= 1) return 'bg-white dark:bg-[#1C1A17]';
  if (level === 2) return 'bg-[#FFFDF9] dark:bg-[#211E19]';
  if (level === 3) return 'bg-[#FAF5EA]/85 dark:bg-[#1F1C17]';
  return 'bg-[#F4ECDC]/75 dark:bg-[#1A1713]';
};

const renderHighlightedText = (text: string, rawQuery: string): React.ReactNode => {
  const q = rawQuery.trim();
  if (!q) return text;
  const lowerText = text.toLowerCase();
  const lowerQ = q.toLowerCase();
  const idx = lowerText.indexOf(lowerQ);
  if (idx === -1) return text;

  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let matchAt = idx;
  let keyCounter = 0;

  while (matchAt !== -1) {
    if (matchAt > cursor) {
      parts.push(
        <React.Fragment key={`t-${keyCounter++}`}>
          {text.slice(cursor, matchAt)}
        </React.Fragment>
      );
    }
    parts.push(
      <mark
        key={`m-${keyCounter++}`}
        className="bg-[#FEF0C7] dark:bg-[#4A3814] text-[#92400E] dark:text-[#FDE68A] rounded px-0.5 font-semibold"
      >
        {text.slice(matchAt, matchAt + q.length)}
      </mark>
    );
    cursor = matchAt + q.length;
    matchAt = lowerText.indexOf(lowerQ, cursor);
  }
  if (cursor < text.length) {
    parts.push(
      <React.Fragment key={`t-${keyCounter++}`}>{text.slice(cursor)}</React.Fragment>
    );
  }
  return <>{parts}</>;
};

const doesNodeSelfMatch = (node: ResolvedTreeNode, rawQuery: string): boolean => {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return false;
  return (
    node.name.toLowerCase().includes(q) ||
    (node.banglaName || '').toLowerCase().includes(q) ||
    node.slug.toLowerCase().includes(q)
  );
};

const collectSubtreeExpandableIds = (node: ResolvedTreeNode): string[] => {
  const ids: string[] = [];
  const walk = (n: ResolvedTreeNode) => {
    if (n.children.length > 0) {
      ids.push(n.id);
      n.children.forEach(walk);
    }
  };
  walk(node);
  return ids;
};

const formatFullProductCount = (
  directCount: number,
  totalCount: number,
  isBn: boolean
): string => {
  if (isBn) {
    return `নিজের ${formatCount(directCount, true)} · মোট ${formatCount(totalCount, true)}টি`;
  }
  return `${directCount} own · ${totalCount} total`;
};

/**
 * Smooth 180ms compositor-friendly expand/collapse wrapper (respects prefers-reduced-motion).
 */
const AnimatedTreeBranch: React.FC<{
  open: boolean;
  children: React.ReactNode;
}> = ({ open, children }) => (
  <div
    className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
      open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
    }`}
    aria-hidden={!open}
  >
    <div className="overflow-hidden min-w-0">{open ? children : null}</div>
  </div>
);

/**
 * Crisp horizontal drop indicator line shown above or below the hovered target sibling during drag.
 */
const DropIndicatorLine: React.FC<{ position: 'before' | 'after' }> = ({ position }) => (
  <div
    aria-hidden="true"
    className={`pointer-events-none absolute inset-x-1 z-20 flex items-center ${
      position === 'before' ? '-top-[3px]' : '-bottom-[3px]'
    }`}
  >
    <span className="w-2 h-2 rounded-full bg-[#0F766E] ring-2 ring-white dark:ring-[#1C1A17] shrink-0" />
    <span className="h-[2px] flex-1 bg-[#0F766E] rounded-full" />
  </div>
);

/**
 * Compact Move Node Dialog triggered from the node ⋯ overflow menu.
 */
const MoveNodeDialog: React.FC<{
  node: ResolvedTreeNode;
  tree: ResolvedTreeNode[];
  isBn: boolean;
  onCancel: () => void;
  onConfirmMove: (newParentId: string | null) => void;
}> = ({ node, tree, isBn, onCancel, onConfirmMove }) => {
  const destinations = useMemo(() => flattenTreeNodes(tree, node.id), [tree, node.id]);
  const [targetParentId, setTargetParentId] = useState<string>(node.parentId ?? '__ROOT__');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const normalizedSelected = targetParentId === '__ROOT__' ? null : targetParentId;
  const isUnchanged = normalizedSelected === (node.parentId ?? null);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? 'ক্যাটাগরি স্থানান্তর' : 'Move Category'}
    >
      <div
        className="w-full sm:max-w-md bg-white dark:bg-[#1C1A17] rounded-t-2xl sm:rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#EFE9DC] dark:border-[#2A2620] bg-[#FAF6EC] dark:bg-[#23201B]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] flex items-center justify-center shrink-0">
              <FolderInput className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {isBn ? 'ক্যাটাগরি স্থানান্তর' : 'Move Category'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {node.pathNames.join(' › ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-9 h-9 rounded-xl text-slate-500 hover:bg-white dark:hover:bg-[#1C1A17] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            {isBn ? 'নতুন প্যারেন্ট নির্বাচন করুন' : 'Select New Parent'}
          </label>
          <select
            value={targetParentId}
            onChange={(e) => setTargetParentId(e.target.value)}
            className="w-full min-h-[48px] sm:min-h-[42px] px-3 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#3A352D] bg-[#FFFDF8] dark:bg-[#23201B] text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/35"
          >
            <option value="__ROOT__">
              {isBn ? 'প্রধান ক্যাটাগরি (১ম স্তর)' : 'Main Category (Level 1)'}
            </option>
            {destinations.map((dest) => (
              <option key={dest.id} value={dest.id}>
                {`${'— '.repeat(Math.max(0, dest.level - 1))}${dest.pathNames.join(' › ')}`}
              </option>
            ))}
          </select>
        </div>

        <div className="px-5 py-3.5 border-t border-[#EFE9DC] dark:border-[#2A2620] bg-[#FAF6EC] dark:bg-[#23201B] flex items-center justify-end gap-2.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[40px] px-4 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-white dark:bg-[#1C1A17] text-sm sm:text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            {isBn ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={isUnchanged}
            onClick={() => onConfirmMove(normalizedSelected)}
            className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-sm sm:text-xs font-bold cursor-pointer disabled:opacity-45"
          >
            {isBn ? 'স্থানান্তর করুন' : 'Move Here'}
          </button>
        </div>
      </div>
    </div>
  );
};

export const CategoriesWorkspace: React.FC<CategoriesWorkspaceProps> = ({
  categories,
  products,
  categoryDisplayStyle = 'box',
  onChangeCategoryDisplayStyle,
  onAddCategory,
  onUpdateCategory,
  onReorderCategories,
  onDeleteCategory,
  onNavigateToProducts,
  onOpenProductEdit,
  onReassignProductsCategory,
  hideEmptyCategoriesInStorefront = false,
  onToggleHideEmptyInStorefront,
  categoryAutoMoveEnabled = false,
  categoryAutoMoveDurationSec = DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC,
  onToggleCategoryAutoMove,
  onChangeCategoryAutoMoveDuration,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const [matchingOrphanId, setMatchingOrphanId] = useState<string | null>(null);
  const [orphanTargetNodeId, setOrphanTargetNodeId] = useState<string>('');

  const [viewMode, setViewMode] = useState<'table' | 'card'>(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_VIEW_KEY);
      if (saved === 'table' || saved === 'card') return saved;
    } catch {
      // sessionStorage unavailable
    }
    return 'card';
  });

  const [globalDisplayStyle, setGlobalDisplayStyle] =
    useState<CategoryDisplayStyle>(categoryDisplayStyle);

  useEffect(() => {
    setGlobalDisplayStyle(categoryDisplayStyle);
  }, [categoryDisplayStyle]);

  const normalizedAutoMoveDuration = normalizeCategoryAutoMoveDuration(categoryAutoMoveDurationSec);
  const [draftAutoMoveDuration, setDraftAutoMoveDuration] = useState<number>(
    normalizedAutoMoveDuration
  );

  useEffect(() => {
    setDraftAutoMoveDuration(normalizedAutoMoveDuration);
  }, [normalizedAutoMoveDuration]);

  const [searchQuery, setSearchQuery] = useState('');

  // Remember expanded tree nodes across sessions
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(EXPANDED_NODES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set(parsed.filter((id): id is string => typeof id === 'string'));
        }
      }
    } catch {
      // localStorage unavailable
    }
    return new Set();
  });

  const [modalContext, setModalContext] = useState<CategoryModalContext | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ResolvedTreeNode | null>(null);
  const [moveTarget, setMoveTarget] = useState<ResolvedTreeNode | null>(null);

  useHistoryModal(Boolean(modalContext), () => setModalContext(null), 'categories-form-modal');
  useHistoryModal(Boolean(deleteTarget), () => setDeleteTarget(null), 'categories-delete-modal');
  useHistoryModal(Boolean(moveTarget), () => setMoveTarget(null), 'categories-move-modal');
  const [openMenuNodeId, setOpenMenuNodeId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<ToastState | null>(null);

  const [dragState, setDragState] = useState<{
    nodeId: string;
    parentId: string | null;
    rootCategoryId: string;
    level: number;
    indexInParent: number;
  } | null>(null);
  const [dragOverState, setDragOverState] = useState<{
    nodeId: string;
    position: 'before' | 'after';
  } | null>(null);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(SESSION_VIEW_KEY, viewMode);
    } catch {
      // ignore
    }
  }, [viewMode]);

  useEffect(() => {
    try {
      localStorage.setItem(EXPANDED_NODES_STORAGE_KEY, JSON.stringify(Array.from(expandedIds)));
    } catch {
      // ignore
    }
  }, [expandedIds]);

  // Close ⋯ overflow menu on outside click or Escape
  useEffect(() => {
    if (!openMenuNodeId) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuNodeId(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuNodeId(null);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [openMenuNodeId]);

  const showToast = useCallback(
    (message: string, undoSnapshot?: Category[], extraIdsToDeleteOnUndo?: string[]) => {
      setToast({ message, undoSnapshot, extraIdsToDeleteOnUndo });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const persistFullCategoriesSnapshot = useCallback(
    (nextCategories: Category[], removedRootIds: string[] = []) => {
      removedRootIds.forEach((id) => onDeleteCategory(id));
      if (onReorderCategories) {
        onReorderCategories(nextCategories);
      } else {
        nextCategories.forEach((c) => onUpdateCategory(c));
      }
    },
    [onDeleteCategory, onReorderCategories, onUpdateCategory]
  );

  const handleUndo = useCallback(() => {
    if (!toast?.undoSnapshot) return;
    const prevSnapshot = toast.undoSnapshot;
    const extraToRemove = toast.extraIdsToDeleteOnUndo || [];
    const currentRootIds = new Set(categories.map((c) => c.id));
    const snapshotRootIds = new Set(prevSnapshot.map((c) => c.id));

    // Delete any root categories created after snapshot
    const toDelete = new Set<string>(extraToRemove);
    currentRootIds.forEach((id) => {
      if (!snapshotRootIds.has(id)) toDelete.add(id);
    });

    persistFullCategoriesSnapshot(prevSnapshot, Array.from(toDelete));
    setToast({
      message: isBn ? 'পূর্বের অবস্থায় ফিরিয়ে নেওয়া হয়েছে' : 'Action undone',
    });
  }, [toast, categories, persistFullCategoriesSnapshot, isBn]);

  const handleGlobalDisplayStyleChange = useCallback(
    (style: CategoryDisplayStyle) => {
      setGlobalDisplayStyle(style);
      if (onChangeCategoryDisplayStyle) {
        onChangeCategoryDisplayStyle(style);
      }
      showToast(
        isBn
          ? `সব ক্যাটাগরির স্টাইল "${getDisplayStyleLabel(style, true)}" সেট হয়েছে`
          : `Display style set to "${getDisplayStyleLabel(style, false)}"`
      );
    },
    [onChangeCategoryDisplayStyle, isBn, showToast]
  );

  const handleToggleAutoMove = useCallback(
    (nextEnabled: boolean) => {
      if (!onToggleCategoryAutoMove) return;
      onToggleCategoryAutoMove(nextEnabled);
      showToast(
        nextEnabled
          ? isBn
            ? 'স্টোরফ্রন্ট ক্যাটাগরি অটো মুভিং চালু হয়েছে'
            : 'Category auto-move enabled'
          : isBn
          ? 'স্টোরফ্রন্ট ক্যাটাগরি অটো মুভিং বন্ধ করা হয়েছে'
          : 'Category auto-move disabled'
      );
    },
    [onToggleCategoryAutoMove, isBn, showToast]
  );

  const commitAutoMoveDuration = useCallback(
    (nextDuration: number) => {
      const safe = normalizeCategoryAutoMoveDuration(nextDuration);
      setDraftAutoMoveDuration(safe);
      if (!onChangeCategoryAutoMoveDuration || safe === normalizedAutoMoveDuration) return;
      onChangeCategoryAutoMoveDuration(safe);
      showToast(
        isBn
          ? `অটো মুভিং ডিউরেশন ${formatCount(safe, true)} সেকেন্ড সেট হয়েছে`
          : `Auto-move duration set to ${safe}s`
      );
    },
    [onChangeCategoryAutoMoveDuration, normalizedAutoMoveDuration, isBn, showToast]
  );

  // Single-source-of-truth recursive taxonomy tree + counts + orphan check
  const { tree, summary } = useMemo(
    () => buildCategoryTaxonomy(categories, products),
    [categories, products]
  );

  // Map each rootCategoryId -> index for consistent tint sync across Tree, Card View, AND Donut chart
  const rootTintIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    tree.forEach((root, idx) => map.set(root.id, idx));
    return map;
  }, [tree]);

  const { filtered: visibleTree, autoExpandIds } = useMemo(
    () => filterCategoryTree(tree, searchQuery),
    [tree, searchQuery]
  );

  const allExpandableIds = useMemo(() => {
    const ids: string[] = [];
    const collect = (nodes: ResolvedTreeNode[]) => {
      nodes.forEach((n) => {
        if (n.children.length > 0) {
          ids.push(n.id);
          collect(n.children);
        }
      });
    };
    collect(tree);
    return ids;
  }, [tree]);

  const allExpanded =
    allExpandableIds.length > 0 && allExpandableIds.every((id) => expandedIds.has(id));

  const isNodeExpanded = useCallback(
    (nodeId: string): boolean => expandedIds.has(nodeId) || autoExpandIds.has(nodeId),
    [expandedIds, autoExpandIds]
  );

  const toggleExpand = useCallback((nodeId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }, []);

  const handleToggleExpandAll = () => {
    if (allExpanded) {
      setExpandedIds(new Set());
    } else {
      setExpandedIds(new Set(allExpandableIds));
    }
  };

  const handleExpandSubtree = useCallback((rootNode: ResolvedTreeNode) => {
    const ids = collectSubtreeExpandableIds(rootNode);
    setExpandedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
  }, []);

  const handleCollapseSubtree = useCallback((rootNode: ResolvedTreeNode) => {
    const ids = collectSubtreeExpandableIds(rootNode);
    setExpandedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => {
        if (id !== rootNode.id) next.delete(id);
      });
      return next;
    });
  }, []);

  const findRootCategory = useCallback(
    (rootId: string): Category | undefined => categories.find((c) => c.id === rootId),
    [categories]
  );

  const toggleNodeSelected = useCallback((nodeId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }, []);

  const handleBulkVisibility = useCallback(
    (hidden: boolean) => {
      if (selectedIds.size === 0) return;
      const snapshot = categories;
      const nextCategories = setBulkNodesVisibility(categories, selectedIds, hidden);
      persistFullCategoriesSnapshot(nextCategories);
      const count = selectedIds.size;
      setSelectedIds(new Set());
      showToast(
        hidden
          ? isBn
            ? `${formatCount(count, true)}টি ক্যাটাগরি লুকানো হয়েছে`
            : `${count} categories hidden`
          : isBn
          ? `${formatCount(count, true)}টি ক্যাটাগরি দৃশ্যমান করা হয়েছে`
          : `${count} categories shown`,
        snapshot
      );
    },
    [selectedIds, categories, persistFullCategoriesSnapshot, isBn, showToast]
  );

  const handleJumpToProducts = useCallback(
    (nodeOrFilter: ResolvedTreeNode | CategoryFilterTarget) => {
      if (!onNavigateToProducts) return;
      if ('pathNames' in nodeOrFilter) {
        const [main, sub, ...rest] = nodeOrFilter.pathNames;
        onNavigateToProducts({
          category: main,
          subcategory: sub,
          child: rest.length > 0 ? rest.join(' > ') : undefined,
          label: nodeOrFilter.pathNames.join(' › '),
        });
      } else {
        onNavigateToProducts(nodeOrFilter);
      }
    },
    [onNavigateToProducts]
  );

  // Save handler for unified Add / Edit side panel & mobile sheet
  const handleModalSave = (payload: NodeFormPayload) => {
    if (!modalContext) return;
    const snapshot = categories;

    // Create Main or Child (supports changing parent directly inside the Add form!)
    if (modalContext.mode === 'create-main' || modalContext.mode === 'create-child') {
      const chosenParentId =
        payload.parentId !== undefined
          ? payload.parentId
          : modalContext.parentNode?.id ?? null;

      if (!chosenParentId) {
        const sorted = sortCategoriesByOrder(categories);
        const newCategory: Category = {
          id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: payload.name,
          banglaName: payload.banglaName,
          slug: payload.slug || slugifyCategoryName(payload.name),
          icon: payload.icon || 'FolderTree',
          itemCount: 0,
          featuredImage: payload.featuredImage,
          displayStyle: globalDisplayStyle,
          hidden: payload.hidden,
          isFeatured: Boolean(payload.isFeatured),
          subcategories: [],
          priority:
            typeof payload.priority === 'number' ? payload.priority : sorted.length,
        };
        onAddCategory(newCategory);
        showToast(
          isBn
            ? `নতুন ক্যাটাগরি "${newCategory.name}" যোগ হয়েছে`
            : `Added "${newCategory.name}"`,
          snapshot,
          [newCategory.id]
        );
        setModalContext(null);
        return;
      }

      // Find which root category contains chosenParentId
      const flat = flattenTreeNodes(tree);
      const parentResolved = flat.find((n) => n.id === chosenParentId);
      const rootCat = parentResolved
        ? findRootCategory(parentResolved.rootCategoryId)
        : undefined;
      if (!rootCat) return;
      const updated = addChildNodeToCategory(rootCat, chosenParentId, payload);
      onUpdateCategory(updated);
      setExpandedIds((prev) => new Set(prev).add(chosenParentId));
      showToast(
        isBn
          ? `"${parentResolved?.name}"-এর অধীনে "${payload.name}" যোগ হয়েছে`
          : `Added "${payload.name}" under "${parentResolved?.name}"`,
        snapshot
      );
      setModalContext(null);
      return;
    }

    // Edit existing node (supports editing fields AND moving parent if changed!)
    if (modalContext.mode === 'edit' && modalContext.targetNode) {
      const target = modalContext.targetNode;
      const rootCat = findRootCategory(target.rootCategoryId);
      if (!rootCat) return;

      const updatedRoot = updateNodeInCategory(rootCat, target.id, payload);
      const nextParentId =
        payload.parentId !== undefined ? payload.parentId : target.parentId ?? null;
      const parentChanged = nextParentId !== (target.parentId ?? null);

      if (!parentChanged) {
        onUpdateCategory(updatedRoot);
        showToast(
          isBn ? `"${payload.name}" আপডেট হয়েছে` : `Updated "${payload.name}"`,
          snapshot
        );
      } else {
        const withUpdatedFields = categories.map((c) =>
          c.id === updatedRoot.id ? updatedRoot : c
        );
        const moved = moveNodeInCategories(withUpdatedFields, target.id, nextParentId);
        const removedRoots =
          target.level === 1 && nextParentId !== null ? [target.id] : [];
        persistFullCategoriesSnapshot(moved, removedRoots);
        if (nextParentId) {
          setExpandedIds((prev) => new Set(prev).add(nextParentId));
        }
        showToast(
          isBn ? `"${payload.name}" আপডেট ও স্থানান্তর হয়েছে` : `Updated & moved "${payload.name}"`,
          snapshot
        );
      }
      setModalContext(null);
    }
  };

  // Visibility toggle on any node (with Undo)
  const handleToggleVisibility = useCallback(
    (node: ResolvedTreeNode) => {
      const rootCat = findRootCategory(node.rootCategoryId);
      if (!rootCat) return;
      const snapshot = categories;
      const updated = toggleNodeVisibilityInCategory(rootCat, node.id);
      onUpdateCategory(updated);
      showToast(
        node.hidden
          ? isBn
            ? `"${node.name}" দৃশ্যমান করা হয়েছে`
            : `"${node.name}" is now visible`
          : isBn
          ? `"${node.name}" লুকানো হয়েছে`
          : `"${node.name}" hidden`,
        snapshot
      );
    },
    [categories, findRootCategory, onUpdateCategory, isBn, showToast]
  );

  // Homepage-feature toggle on any node (with Undo)
  const handleToggleFeatured = useCallback(
    (node: ResolvedTreeNode) => {
      const rootCat = findRootCategory(node.rootCategoryId);
      if (!rootCat) return;
      const snapshot = categories;
      const updated = toggleNodeFeaturedInCategory(rootCat, node.id);
      onUpdateCategory(updated);
      setOpenMenuNodeId(null);
      showToast(
        node.isFeatured
          ? isBn
            ? `"${node.name}" হোমপেজ ফিচার থেকে সরানো হয়েছে`
            : `Removed "${node.name}" from homepage`
          : isBn
          ? `"${node.name}" হোমপেজে ফিচার করা হয়েছে`
          : `Featured "${node.name}" on homepage`,
        snapshot
      );
    },
    [categories, findRootCategory, onUpdateCategory, isBn, showToast]
  );

  // Duplicate subtree (with Undo)
  const handleDuplicateSubtree = useCallback(
    (node: ResolvedTreeNode) => {
      const snapshot = categories;
      const { categories: nextCategories, clonedId } = duplicateNodeSubtreeInCategories(
        categories,
        node.id,
        isBn ? 'কপি' : 'Copy'
      );
      setOpenMenuNodeId(null);
      if (!clonedId) return;
      persistFullCategoriesSnapshot(nextCategories);
      showToast(
        isBn ? `"${node.name}" ডুপ্লিকেট হয়েছে` : `Duplicated "${node.name}"`,
        snapshot,
        node.level === 1 ? [clonedId] : undefined
      );
    },
    [categories, isBn, persistFullCategoriesSnapshot, showToast]
  );

  // Move node to another parent or promote to root (with Undo)
  const handleConfirmMove = useCallback(
    (newParentId: string | null) => {
      if (!moveTarget) return;
      const snapshot = categories;
      const nextCategories = moveNodeInCategories(categories, moveTarget.id, newParentId);
      const removedRoots =
        moveTarget.level === 1 && newParentId !== null ? [moveTarget.id] : [];
      persistFullCategoriesSnapshot(nextCategories, removedRoots);
      if (newParentId) {
        setExpandedIds((prev) => new Set(prev).add(newParentId));
      }
      showToast(
        isBn ? `"${moveTarget.name}" স্থানান্তর হয়েছে` : `Moved "${moveTarget.name}"`,
        snapshot
      );
      setMoveTarget(null);
    },
    [moveTarget, categories, persistFullCategoriesSnapshot, isBn, showToast]
  );

  // Reorder siblings at ANY level (with Undo)
  const handleReorderSiblings = useCallback(
    (node: ResolvedTreeNode, targetIndex: number) => {
      if (
        targetIndex < 0 ||
        targetIndex >= node.siblingCount ||
        targetIndex === node.indexInParent
      ) {
        return;
      }

      const snapshot = categories;

      if (node.level === 1) {
        const sorted = sortCategoriesByOrder(categories);
        const reordered = [...sorted];
        const [moved] = reordered.splice(node.indexInParent, 1);
        reordered.splice(targetIndex, 0, moved);
        const withPriority = reordered.map((cat, idx) => ({ ...cat, priority: idx }));
        persistFullCategoriesSnapshot(withPriority);
        showToast(
          isBn ? `"${node.name}"-এর ক্রম আপডেট হয়েছে` : `Reordered "${node.name}"`,
          snapshot
        );
        return;
      }

      const rootCat = findRootCategory(node.rootCategoryId);
      if (!rootCat || !node.parentId) return;
      const updated = reorderSiblingNodesInCategory(
        rootCat,
        node.parentId,
        node.indexInParent,
        targetIndex
      );
      onUpdateCategory(updated);
      showToast(
        isBn ? `"${node.name}"-এর ক্রম আপডেট হয়েছে` : `Reordered "${node.name}"`,
        snapshot
      );
    },
    [categories, findRootCategory, onUpdateCategory, persistFullCategoriesSnapshot, isBn, showToast]
  );

  // Unified pointer/touch drag-to-reorder (works on touch screens AND desktop drag handles!)
  const { activeTouchDrag, getHandlePointerProps } = useTouchSiblingDrag(handleReorderSiblings);

  // Safe Delete Confirmation (with optional product move + Undo)
  const handleConfirmDelete = (moveDest: ResolvedTreeNode | null) => {
    if (!deleteTarget) return;
    const snapshot = categories;

    if (moveDest && deleteTarget.matchingProductIds.length > 0 && onReassignProductsCategory) {
      const [main, sub, ...rest] = moveDest.pathNames;
      onReassignProductsCategory(deleteTarget.matchingProductIds, {
        category: main,
        subcategory: sub,
        subSubcategory: rest.length > 0 ? rest.join(' > ') : undefined,
      });
    }

    if (deleteTarget.level === 1) {
      onDeleteCategory(deleteTarget.id);
    } else {
      const rootCat = findRootCategory(deleteTarget.rootCategoryId);
      if (rootCat) {
        const updated = removeNodeFromCategory(rootCat, deleteTarget.id);
        onUpdateCategory(updated);
      }
    }

    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(deleteTarget.id);
      return next;
    });

    showToast(
      moveDest
        ? isBn
          ? `"${deleteTarget.name}" মুছে ফেলা হয়েছে এবং পণ্য "${moveDest.name}"-এ সরানো হয়েছে`
          : `Deleted "${deleteTarget.name}" and moved products to "${moveDest.name}"`
        : isBn
        ? `"${deleteTarget.name}" মুছে ফেলা হয়েছে`
        : `Deleted "${deleteTarget.name}"`,
      snapshot
    );
    setDeleteTarget(null);
  };

  // HTML5 desktop drag fallback + data-* tags for unified touch/pointer drag
  const getDragHandlers = (node: ResolvedTreeNode) => ({
    'data-cat-drag-id': node.id,
    'data-cat-parent-id': node.parentId ?? '__ROOT__',
    'data-cat-root-id': node.rootCategoryId,
    'data-cat-index': node.indexInParent,
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.stopPropagation();
      setDragState({
        nodeId: node.id,
        parentId: node.parentId,
        rootCategoryId: node.rootCategoryId,
        level: node.level,
        indexInParent: node.indexInParent,
      });
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', node.id);
    },
    onDragOver: (e: React.DragEvent) => {
      if (
        !dragState ||
        dragState.nodeId === node.id ||
        dragState.parentId !== node.parentId ||
        dragState.rootCategoryId !== node.rootCategoryId
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      const rect = e.currentTarget.getBoundingClientRect();
      const position: 'before' | 'after' =
        e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      if (
        dragOverState?.nodeId !== node.id ||
        dragOverState?.position !== position
      ) {
        setDragOverState({ nodeId: node.id, position });
      }
    },
    onDragLeave: (e: React.DragEvent) => {
      e.stopPropagation();
      if (dragOverState?.nodeId === node.id) setDragOverState(null);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (
        dragState &&
        dragState.nodeId !== node.id &&
        dragState.parentId === node.parentId &&
        dragState.rootCategoryId === node.rootCategoryId
      ) {
        const position = dragOverState?.position || 'after';
        let targetIdx = node.indexInParent;
        if (dragState.indexInParent < node.indexInParent) {
          targetIdx = position === 'before' ? Math.max(0, node.indexInParent - 1) : node.indexInParent;
        } else {
          targetIdx = position === 'after' ? node.indexInParent + 1 : node.indexInParent;
        }
        handleReorderSiblings(
          {
            ...node,
            id: dragState.nodeId,
            indexInParent: dragState.indexInParent,
          },
          targetIdx
        );
      }
      setDragState(null);
      setDragOverState(null);
    },
    onDragEnd: () => {
      setDragState(null);
      setDragOverState(null);
    },
  });

  const getActiveDropIndicator = (nodeId: string): 'before' | 'after' | null => {
    if (activeTouchDrag?.overNodeId === nodeId && activeTouchDrag.dropPosition) {
      return activeTouchDrag.dropPosition;
    }
    if (dragOverState?.nodeId === nodeId) {
      return dragOverState.position;
    }
    return null;
  };

  // Shared ⋯ Overflow Menu (Move, Duplicate Subtree, Toggle Homepage Feature, Delete)
  const renderOverflowMenu = (node: ResolvedTreeNode, alignUp = false) => {
    const isOpen = openMenuNodeId === node.id;
    return (
      <div className="relative shrink-0" ref={isOpen ? menuContainerRef : undefined}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpenMenuNodeId(isOpen ? null : node.id);
          }}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-label={isBn ? 'আরও অ্যাকশন' : 'More actions'}
          title={isBn ? 'আরও অ্যাকশন' : 'More actions'}
          className={`w-9 h-9 md:w-8 md:h-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
            isOpen
              ? 'bg-[#0F766E] text-white border-[#0F766E]'
              : 'bg-[#FAF6EC] dark:bg-[#26221C] border-[#E6DFD1] dark:border-[#342F28] text-slate-600 dark:text-slate-300 hover:border-[#0F766E] hover:text-[#0F766E]'
          }`}
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>

        {isOpen && (
          <div
            role="menu"
            className={`absolute right-0 ${
              alignUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
            } z-40 w-48 rounded-xl bg-white dark:bg-[#1C1A17] border border-[#E6DFD1] dark:border-[#2E2A24] shadow-xl py-1.5`}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenuNodeId(null);
                setMoveTarget(node);
              }}
              className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#FAF6EC] dark:hover:bg-[#26221C] flex items-center gap-2.5 cursor-pointer"
            >
              <FolderInput className="w-3.5 h-3.5 text-[#0F766E]" />
              <span>{isBn ? 'স্থানান্তর করুন' : 'Move node'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleDuplicateSubtree(node)}
              className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#FAF6EC] dark:hover:bg-[#26221C] flex items-center gap-2.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-[#0369A1]" />
              <span>{isBn ? 'ডুপ্লিকেট সাব-ট্রি' : 'Duplicate subtree'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleToggleFeatured(node)}
              className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#FAF6EC] dark:hover:bg-[#26221C] flex items-center gap-2.5 cursor-pointer"
            >
              <Star
                className={`w-3.5 h-3.5 ${
                  node.isFeatured ? 'fill-[#F2A007] text-[#F2A007]' : 'text-slate-400'
                }`}
              />
              <span>
                {node.isFeatured
                  ? isBn
                    ? 'হোমপেজ ফিচার সরান'
                    : 'Unfeature homepage'
                  : isBn
                  ? 'হোমপেজে ফিচার করুন'
                  : 'Feature on homepage'}
              </span>
            </button>
            <div className="my-1 border-t border-[#EFE9DC] dark:border-[#2A2620]" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenuNodeId(null);
                setDeleteTarget(node);
              }}
              className="w-full px-3 py-2 text-left text-xs font-semibold text-[#BE123C] dark:text-[#FDA4AF] hover:bg-[#FDF2F2] dark:hover:bg-[#311620] flex items-center gap-2.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isBn ? 'মুছে ফেলুন' : 'Delete'}</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  // ============================================================================
  // §3 DESKTOP TABLE VIEW ROWS (md+):
  // Sticky header, soft zebra rows, tree guide lines in Name column,
  // 5 columns: ক্যাটাগরি | স্তর | পণ্য (নিজের + মোট) | অবস্থা | অ্যাকশন
  // ============================================================================
  const renderDesktopTableRows = (
    nodes: ResolvedTreeNode[],
    rowCounter = { current: 0 }
  ): React.ReactNode => {
    return nodes.map((node) => {
      const idx = rowCounter.current++;
      const hasKids = node.children.length > 0;
      const expanded = isNodeExpanded(node.id);
      const isEmpty = node.totalProductCount === 0;
      const dropIndicator = getActiveDropIndicator(node.id);
      const isBeingDragged =
        activeTouchDrag?.node.id === node.id || dragState?.nodeId === node.id;
      const isSearchHit = doesNodeSelfMatch(node, searchQuery);
      const isSelected = selectedIds.has(node.id);
      const tintIdx = rootTintIndexMap.get(node.rootCategoryId) ?? 0;
      const visualDepth = Math.min(node.level - 1, 4);

      return (
        <React.Fragment key={node.id}>
          <tr
            {...getDragHandlers(node)}
            className={`relative border-b border-[#EFE9DC] dark:border-[#2A2620] transition-colors ${
              isBeingDragged
                ? 'opacity-40 bg-[#E6F4F1]/40 dark:bg-[#132B27]/50'
                : isSearchHit
                ? 'bg-[#FFFBEF] dark:bg-[#262013]'
                : isSelected
                ? 'bg-[#E6F4F1]/55 dark:bg-[#132B27]/45'
                : node.level > 1
                ? getDepthSurfaceClass(node.level)
                : idx % 2 === 1
                ? 'bg-[#FFFDF8] dark:bg-[#201D18]'
                : 'bg-white dark:bg-[#1C1A17]'
            } hover:bg-[#FAF5E9]/70 dark:hover:bg-[#26221B]`}
          >
            {/* Column 1: ক্যাটাগরি (Drag + Checkbox + Tree Lines + Expand + Global Visual + Name + Flags) */}
            <td className="py-2.5 pl-3 pr-2 relative">
              {dropIndicator && <DropIndicatorLine position={dropIndicator} />}
              <div
                className="flex items-center gap-2 min-w-0"
                style={{ paddingLeft: `${visualDepth * 22}px` }}
              >
                {/* Connected guide lines for nested levels */}
                {node.level > 1 && (
                  <span
                    aria-hidden="true"
                    className="w-3.5 h-5 border-l-2 border-b-2 border-[#D8CEBA] dark:border-[#3D372D] rounded-bl-md -ml-3 -mt-2.5 shrink-0"
                  />
                )}

                <span
                  {...getHandlePointerProps(node)}
                  title={isBn ? 'টেনে ক্রম বদলান' : 'Drag to reorder'}
                  className="text-slate-400 hover:text-[#0F766E] cursor-grab active:cursor-grabbing touch-none select-none shrink-0"
                >
                  <GripVertical className="w-4 h-4" />
                </span>

                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => toggleNodeSelected(node.id)}
                  aria-label={isBn ? `${node.name} নির্বাচন` : `Select ${node.name}`}
                  className="w-3.5 h-3.5 rounded accent-[#0F766E] cursor-pointer shrink-0"
                />

                {hasKids ? (
                  <button
                    type="button"
                    onClick={() => toggleExpand(node.id)}
                    aria-label={expanded ? (isBn ? 'বন্ধ করুন' : 'Collapse') : isBn ? 'খুলুন' : 'Expand'}
                    className="w-6 h-6 rounded-md hover:bg-[#EFE9DC] dark:hover:bg-[#2F2B24] text-[#0F766E] dark:text-[#5EEAD4] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                  >
                    {expanded ? (
                      <ChevronDown className="w-4 h-4" />
                    ) : (
                      <ChevronRight className="w-4 h-4" />
                    )}
                  </button>
                ) : (
                  <span className="w-6 h-6 flex items-center justify-center text-slate-300 dark:text-slate-600 shrink-0">
                    ·
                  </span>
                )}

                <CategoryVisualPreview
                  image={node.featuredImage}
                  icon={node.icon}
                  name={node.name}
                  displayStyle={globalDisplayStyle}
                  size={node.level === 1 ? 'sm' : 'xs'}
                  tintIndex={tintIdx}
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`text-sm font-bold break-words ${
                        node.effectivelyHidden
                          ? 'text-slate-400 dark:text-slate-500 line-through'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {renderHighlightedText(node.name, searchQuery)}
                    </span>
                    {hasKids && (
                      <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] tabular-nums whitespace-nowrap">
                        {isBn
                          ? `ভিতরে ${formatCount(node.children.length, true)}টি`
                          : `${node.children.length} inside`}
                      </span>
                    )}
                    {isEmpty && (
                      <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-[#FEF5DF] dark:bg-[#2F2411] text-[#A16207] dark:text-[#FBBF24] border border-[#F4D996] dark:border-[#5D451B] whitespace-nowrap">
                        {isBn ? 'খালি' : 'Empty'}
                      </span>
                    )}
                    {node.isFeatured && (
                      <span
                        title={isBn ? 'হোমপেজে ফিচার্ড' : 'Featured on homepage'}
                        className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#FEF5DF] dark:bg-[#2F2411] text-[#A16207] dark:text-[#FBBF24]"
                      >
                        <Star className="w-2.5 h-2.5 fill-[#F2A007] text-[#F2A007]" />
                      </span>
                    )}
                  </div>
                  {node.banglaName && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {renderHighlightedText(node.banglaName, searchQuery)}
                    </div>
                  )}
                </div>
              </div>
            </td>

            {/* Column 2: স্তর */}
            <td className="py-2.5 px-2 whitespace-nowrap">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {getTierLabel(node.level, isBn)}
              </span>
            </td>

            {/* Column 3: পণ্য (নিজের + মোট) — Full counts always */}
            <td className="py-2.5 px-2 whitespace-nowrap">
              <button
                type="button"
                onClick={() => handleJumpToProducts(node)}
                className="px-2.5 py-1 rounded-lg bg-[#F1FAF8] dark:bg-[#122421] hover:bg-[#E6F4F1] dark:hover:bg-[#18332E] text-[#0F766E] dark:text-[#5EEAD4] text-xs font-bold tabular-nums transition-colors cursor-pointer whitespace-nowrap"
              >
                {formatFullProductCount(node.directProductCount, node.totalProductCount, isBn)}
              </button>
            </td>

            {/* Column 4: অবস্থা (Visibility toggle) */}
            <td className="py-2.5 px-2 whitespace-nowrap">
              <button
                type="button"
                onClick={() => handleToggleVisibility(node)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                  node.hidden
                    ? 'bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                    : 'bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] border-[#B9E2DA] dark:border-[#1E4B44]'
                }`}
              >
                {node.hidden ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>{isBn ? 'লুকানো' : 'Hidden'}</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    <span>{isBn ? 'দৃশ্যমান' : 'Visible'}</span>
                  </>
                )}
              </button>
            </td>

            {/* Column 5: অ্যাকশন (Tinted icon chips + Up/Down + ⋯ Menu) */}
            <td className="py-2.5 pl-2 pr-3 whitespace-nowrap">
              <div className="flex items-center justify-end gap-1">
                <div className="inline-flex items-center rounded-lg border border-[#E6DFD1] dark:border-[#342F28] bg-[#FAF6EC] dark:bg-[#26221C] overflow-hidden mr-0.5">
                  <button
                    type="button"
                    disabled={node.indexInParent === 0}
                    onClick={() => handleReorderSiblings(node, node.indexInParent - 1)}
                    aria-label={isBn ? 'উপরে নিন' : 'Move up'}
                    className="w-7 h-8 text-slate-500 hover:text-[#0F766E] disabled:opacity-25 flex items-center justify-center cursor-pointer"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={node.indexInParent >= node.siblingCount - 1}
                    onClick={() => handleReorderSiblings(node, node.indexInParent + 1)}
                    aria-label={isBn ? 'নিচে নিন' : 'Move down'}
                    className="w-7 h-8 text-slate-500 hover:text-[#0F766E] disabled:opacity-25 border-l border-[#E6DFD1] dark:border-[#342F28] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setModalContext({
                      mode: 'create-child',
                      parentNode: node,
                      targetNode: null,
                      level: node.level + 1,
                    })
                  }
                  title={isBn ? 'যোগ' : 'Add child'}
                  aria-label={isBn ? `${node.name}-এ চাইল্ড যোগ` : `Add child to ${node.name}`}
                  className="w-8 h-8 rounded-lg bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] hover:bg-[#0F766E] hover:text-white border border-[#B9E2DA] dark:border-[#1E4B44] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setModalContext({
                      mode: 'edit',
                      parentNode: null,
                      targetNode: node,
                      level: node.level,
                    })
                  }
                  title={isBn ? 'এডিট' : 'Edit'}
                  aria-label={isBn ? `${node.name} এডিট` : `Edit ${node.name}`}
                  className="w-8 h-8 rounded-lg bg-[#FAF6EC] dark:bg-[#26221C] text-slate-600 dark:text-slate-300 hover:bg-[#0F766E]/10 hover:text-[#0F766E] border border-[#E6DFD1] dark:border-[#342F28] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>

                {renderOverflowMenu(node)}
              </div>
            </td>
          </tr>

          {hasKids && expanded && renderDesktopTableRows(node.children, rowCounter)}
        </React.Fragment>
      );
    });
  };

  // ============================================================================
  // §2 & §3 RECURSIVE NODE CARDS
  // Used for:
  //  - Mobile Table View (<md) — stacked node cards (zero squeezed mini-table!)
  //  - Card View accordion expanded tree (both mobile & desktop)
  // Gracefully caps deep-tree indentation at depth 3 so 4th+ level nodes remain
  // crisp and readable even at 360px phone widths!
  // ============================================================================
  const renderSmartTreeNodes = (
    nodes: ResolvedTreeNode[],
    depth = 0
  ): React.ReactNode => {
    const cappedIndentClass =
      depth === 0
        ? ''
        : depth <= 3
        ? 'pl-3 md:pl-4 before:content-[""] before:absolute before:left-1 before:top-0 before:bottom-4 before:w-0.5 before:rounded-full before:bg-[#DDD3BF] dark:before:bg-[#3A342A]'
        : 'pl-2 md:pl-3.5 before:content-[""] before:absolute before:left-0.5 before:top-0 before:bottom-4 before:w-0.5 before:rounded-full before:bg-[#DDD3BF] dark:before:bg-[#3A342A]';

    return (
      <ul className={`space-y-2 min-w-0 relative ${cappedIndentClass}`}>
        {nodes.map((node) => {
          const hasKids = node.children.length > 0;
          const expanded = isNodeExpanded(node.id);
          const isEmpty = node.totalProductCount === 0;
          const dropIndicator = getActiveDropIndicator(node.id);
          const isBeingDragged =
            activeTouchDrag?.node.id === node.id || dragState?.nodeId === node.id;
          const isSearchHit = doesNodeSelfMatch(node, searchQuery);
          const isSelected = selectedIds.has(node.id);
          const tintIdx = rootTintIndexMap.get(node.rootCategoryId) ?? 0;

          return (
            <li
              key={node.id}
              className={`min-w-0 relative ${
                depth > 0
                  ? 'before:content-[""] before:absolute before:-left-2 md:before:-left-3 before:top-5 before:w-2 md:before:w-3 before:h-0.5 before:bg-[#DDD3BF] dark:before:bg-[#3A342A]'
                  : ''
              }`}
            >
              <div
                {...getDragHandlers(node)}
                className={`relative rounded-xl border p-2.5 sm:p-3 transition-all min-w-0 ${getDepthSurfaceClass(
                  node.level
                )} ${
                  isBeingDragged
                    ? 'opacity-45 scale-[0.98] border-[#0F766E]'
                    : isSearchHit
                    ? 'border-[#F2A007] ring-1 ring-[#F2A007]/45 bg-[#FFFDF2] dark:bg-[#242014]'
                    : isSelected
                    ? 'border-[#0F766E] bg-[#F1FAF8] dark:bg-[#132B27]/50'
                    : node.effectivelyHidden
                    ? 'border-[#E6DFD1] dark:border-[#2C2720] opacity-80'
                    : 'border-[#E6DFD1] dark:border-[#2E2A24]'
                }`}
              >
                {dropIndicator && <DropIndicatorLine position={dropIndicator} />}

                {/* Top Line: Drag Handle + Select + Expand + Visual + Name (Full width readable!) */}
                <div className="flex items-start gap-2 min-w-0">
                  <div className="flex items-center gap-1 shrink-0 pt-0.5">
                    <button
                      type="button"
                      {...getHandlePointerProps(node)}
                      aria-label={isBn ? 'টেনে ক্রম বদলান' : 'Drag to reorder'}
                      className="w-7 h-8 -ml-1 rounded-lg text-slate-400 hover:text-[#0F766E] active:bg-[#0F766E]/10 flex items-center justify-center touch-none select-none cursor-grab active:cursor-grabbing"
                    >
                      <GripVertical className="w-4 h-4" />
                    </button>

                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleNodeSelected(node.id)}
                      aria-label={isBn ? `${node.name} নির্বাচন` : `Select ${node.name}`}
                      className="w-4 h-4 rounded accent-[#0F766E] cursor-pointer shrink-0"
                    />

                    {hasKids ? (
                      <button
                        type="button"
                        onClick={() => toggleExpand(node.id)}
                        aria-label={
                          expanded
                            ? isBn
                              ? 'বন্ধ করুন'
                              : 'Collapse'
                            : isBn
                            ? 'খুলুন'
                            : 'Expand'
                        }
                        className="w-8 h-8 rounded-lg bg-[#FAF6EC] dark:bg-[#26221C] hover:bg-[#EFE9DC] dark:hover:bg-[#312C24] text-[#0F766E] dark:text-[#5EEAD4] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                      >
                        {expanded ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>
                    ) : null}
                  </div>

                  <CategoryVisualPreview
                    image={node.featuredImage}
                    icon={node.icon}
                    name={node.name}
                    displayStyle={globalDisplayStyle}
                    size={depth === 0 ? 'sm' : 'xs'}
                    tintIndex={tintIdx}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0">
                        <div
                          className={`text-sm font-bold leading-snug break-words ${
                            node.effectivelyHidden
                              ? 'text-slate-400 dark:text-slate-500 line-through'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {renderHighlightedText(node.name, searchQuery)}
                        </div>
                        {node.banglaName && (
                          <div className="text-xs text-slate-500 dark:text-slate-400 break-words">
                            {renderHighlightedText(node.banglaName, searchQuery)}
                          </div>
                        )}
                      </div>

                      {/* Visibility Eye Toggle */}
                      <button
                        type="button"
                        onClick={() => handleToggleVisibility(node)}
                        aria-label={
                          node.hidden
                            ? isBn
                              ? 'দৃশ্যমান করুন'
                              : 'Show'
                            : isBn
                            ? 'লুকান'
                            : 'Hide'
                        }
                        title={
                          node.hidden
                            ? isBn
                              ? 'লুকানো'
                              : 'Hidden'
                            : isBn
                            ? 'দৃশ্যমান'
                            : 'Visible'
                        }
                        className={`w-9 h-9 md:w-8 md:h-8 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                          node.hidden
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700'
                            : 'bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] border-[#B9E2DA] dark:border-[#1E4B44]'
                        }`}
                      >
                        {node.hidden ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                    {/* Wrapped Counts & Flags under name — never squeezes deep node titles! */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 tabular-nums">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {getTierLabel(node.level, isBn)}
                      </span>
                      {hasKids && (
                        <span className="px-2 py-0.5 rounded-md bg-[#FAF6EC] dark:bg-[#26221C] text-slate-700 dark:text-slate-300 text-[11px] font-semibold border border-[#E6DFD1] dark:border-[#342F28]">
                          {isBn
                            ? `ভিতরে ${formatCount(node.children.length, true)}টি`
                            : `${node.children.length} inside`}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleJumpToProducts(node)}
                        className="px-2 py-0.5 rounded-md bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] text-[11px] font-bold hover:underline cursor-pointer"
                      >
                        {formatFullProductCount(
                          node.directProductCount,
                          node.totalProductCount,
                          isBn
                        )}
                      </button>
                      {isEmpty && (
                        <span className="px-2 py-0.5 rounded-md bg-[#FEF5DF] dark:bg-[#2F2411] text-[#A16207] dark:text-[#FBBF24] border border-[#F4D996] dark:border-[#5D451B] text-[11px] font-semibold">
                          {isBn ? 'খালি' : 'Empty'}
                        </span>
                      )}
                      {node.isFeatured && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[#FEF5DF] dark:bg-[#2F2411] text-[#A16207] dark:text-[#FBBF24] text-[11px] font-semibold">
                          <Star className="w-3 h-3 fill-[#F2A007] text-[#F2A007]" />
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Bottom Action Row: Up/Down + Tinted Icon Chips (+ / Edit / ⋯) */}
                <div className="mt-2.5 pt-2 border-t border-[#EFE9DC]/80 dark:border-[#2A2620] flex items-center justify-between gap-2">
                  <div className="inline-flex items-center rounded-lg border border-[#E6DFD1] dark:border-[#342F28] bg-[#FAF6EC] dark:bg-[#26221C] overflow-hidden">
                    <button
                      type="button"
                      disabled={node.indexInParent === 0}
                      onClick={() => handleReorderSiblings(node, node.indexInParent - 1)}
                      aria-label={isBn ? 'উপরে নিন' : 'Move up'}
                      className="w-9 h-9 md:w-8 md:h-8 text-slate-600 dark:text-slate-300 hover:text-[#0F766E] disabled:opacity-25 flex items-center justify-center cursor-pointer"
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={node.indexInParent >= node.siblingCount - 1}
                      onClick={() => handleReorderSiblings(node, node.indexInParent + 1)}
                      aria-label={isBn ? 'নিচে নিন' : 'Move down'}
                      className="w-9 h-9 md:w-8 md:h-8 text-slate-600 dark:text-slate-300 hover:text-[#0F766E] disabled:opacity-25 border-l border-[#E6DFD1] dark:border-[#342F28] flex items-center justify-center cursor-pointer"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setModalContext({
                          mode: 'create-child',
                          parentNode: node,
                          targetNode: null,
                          level: node.level + 1,
                        })
                      }
                      aria-label={isBn ? 'চাইল্ড যোগ' : 'Add child'}
                      title={isBn ? 'যোগ' : 'Add child'}
                      className="w-9 h-9 md:w-8 md:h-8 rounded-lg bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] border border-[#B9E2DA] dark:border-[#1E4B44] hover:bg-[#0F766E] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setModalContext({
                          mode: 'edit',
                          parentNode: null,
                          targetNode: node,
                          level: node.level,
                        })
                      }
                      aria-label={isBn ? 'এডিট' : 'Edit'}
                      title={isBn ? 'এডিট' : 'Edit'}
                      className="w-9 h-9 md:w-8 md:h-8 rounded-lg bg-[#FAF6EC] dark:bg-[#26221C] text-slate-700 dark:text-slate-200 border border-[#E6DFD1] dark:border-[#342F28] hover:border-[#0F766E] hover:text-[#0F766E] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {renderOverflowMenu(node)}
                  </div>
                </div>
              </div>

              {hasKids && (
                <AnimatedTreeBranch open={expanded}>
                  <div className="mt-2">{renderSmartTreeNodes(node.children, depth + 1)}</div>
                </AnimatedTreeBranch>
              )}
            </li>
          );
        })}
      </ul>
    );
  };

  const displayStyleOptions: ReadonlyArray<{
    id: CategoryDisplayStyle;
    labelBn: string;
    labelEn: string;
  }> = [
    { id: 'circle', labelBn: 'সার্কেল', labelEn: 'Circle' },
    { id: 'box', labelBn: 'বক্স', labelEn: 'Box' },
    { id: 'icon', labelBn: 'আইকন', labelEn: 'Icon' },
  ];

  const statCards = [
    {
      label: isBn ? 'প্রধান ক্যাটাগরি' : 'Main Categories',
      value: summary.mainCount,
      Icon: FolderTree,
      tint: getCategoryTint(0),
    },
    {
      label: isBn ? 'সাব-ক্যাটাগরি' : 'Subcategories',
      value: summary.subcategoryCount,
      Icon: Layers,
      tint: getCategoryTint(2),
    },
    {
      label: isBn ? 'চাইল্ড ট্যাগ' : 'Child Tags',
      value: summary.deeperTagCount,
      Icon: Tag,
      tint: getCategoryTint(4),
    },
    {
      label: isBn ? 'পণ্য' : 'Products',
      value: summary.totalProductCount,
      Icon: Package,
      tint: getCategoryTint(1),
    },
  ];

  const openCreateMainModal = () =>
    setModalContext({
      mode: 'create-main',
      parentNode: null,
      targetNode: null,
      level: 1,
    });

  return (
    <div className="space-y-4 md:space-y-5 w-full overflow-x-clip bg-[#FFF9EC] dark:bg-[#14120F] p-3 sm:p-4 lg:p-6 rounded-2xl border border-[#EDE4D0] dark:border-[#2A251E] pb-24 md:pb-6">
      {/* §1 FOUR LIVE STAT CARDS (Soft-tinted, desktop 4-col row, mobile 2×2 tidy grid) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {statCards.map(({ label, value, Icon, tint }) => (
          <div
            key={label}
            className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] px-3.5 py-3 sm:px-4 sm:py-3.5 flex items-center gap-3 min-w-0"
          >
            <span
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${tint.chipClass}`}
              aria-hidden="true"
            >
              <Icon className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
                {label}
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums leading-tight mt-0.5">
                {formatCount(value, isBn)}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* §5 FULL-WIDTH 2-ZONE DESKTOP LAYOUT: Main Workspace (≈2fr) + Sticky Right Rail (≈1fr) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-5 items-start">
        {/* LEFT / MAIN ZONE (≈2fr): Toolbar + Bulk Bar + Table View or Card View */}
        <div className="space-y-4 min-w-0">
          {/* §1 TOOLBAR — Exact order: Search → টেবিল|কার্ড → সার্কেল|বক্স|আইকন → সব খোলো/বন্ধ → Marigold + নতুন ক্যাটাগরি */}
          <div className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] p-3 sm:p-3.5 space-y-2.5">
            <div className="flex flex-col xl:flex-row xl:items-center gap-2.5 min-w-0">
              {/* 1. Search Input (full-width on mobile, flex-1 on desktop) */}
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isBn ? 'ক্যাটাগরি খুঁজুন...' : 'Search categories...'}
                  className="w-full min-h-[44px] md:min-h-[40px] pl-9 pr-9 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-[#FFFDF8] dark:bg-[#23201B] text-base md:text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/35 focus:border-[#0F766E]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={isBn ? 'খোঁজা মুছুন' : 'Clear search'}
                    className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* 2–5. Controls group */}
              <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-2 min-w-0">
                {/* 2. View Toggle: টেবিল | কার্ড */}
                <div
                  role="group"
                  aria-label={isBn ? 'ভিউ পরিবর্তন' : 'View mode'}
                  className="grid grid-cols-2 md:inline-flex items-center p-1 rounded-xl bg-[#F5F0E4] dark:bg-[#26221C] border border-[#E5DEC9] dark:border-[#342F28] w-full md:w-auto shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    aria-pressed={viewMode === 'table'}
                    className={`min-h-[40px] md:min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      viewMode === 'table'
                        ? 'bg-[#0F766E] text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Table2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{isBn ? 'টেবিল' : 'Table'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('card')}
                    aria-pressed={viewMode === 'card'}
                    className={`min-h-[40px] md:min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      viewMode === 'card'
                        ? 'bg-[#0F766E] text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                    <span>{isBn ? 'কার্ড' : 'Card'}</span>
                  </button>
                </div>

                {/* 3. ONE Global Display Style: সার্কেল | বক্স | আইকন (with tiny visual previews) */}
                <div
                  role="group"
                  aria-label={isBn ? 'ডিসপ্লে স্টাইল' : 'Display style'}
                  className="grid grid-cols-3 md:inline-flex items-center p-1 rounded-xl bg-[#F5F0E4] dark:bg-[#26221C] border border-[#E5DEC9] dark:border-[#342F28] w-full md:w-auto shrink-0"
                >
                  {displayStyleOptions.map((opt) => {
                    const active = globalDisplayStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleGlobalDisplayStyleChange(opt.id)}
                        aria-pressed={active}
                        className={`min-h-[40px] md:min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#0F766E] text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <DisplayStyleMiniPreview style={opt.id} active={active} />
                        <span>{isBn ? opt.labelBn : opt.labelEn}</span>
                      </button>
                    );
                  })}
                </div>

                {/* 4. সব খোলো / সব বন্ধ করো + 5. Marigold + নতুন ক্যাটাগরি */}
                <div className="grid grid-cols-2 md:inline-flex items-center gap-2 w-full md:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleExpandAll}
                    disabled={allExpandableIds.length === 0}
                    className="min-h-[42px] md:min-h-[40px] px-3 py-1.5 rounded-xl border border-[#DFD7C5] dark:border-[#342F28] bg-[#FFFDF8] dark:bg-[#23201B] hover:bg-[#FAF6EC] dark:hover:bg-[#2B2721] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-40 transition-colors"
                  >
                    {allExpanded ? (
                      <>
                        <ChevronsDownUp className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                        <span>{isBn ? 'সব বন্ধ করো' : 'Collapse all'}</span>
                      </>
                    ) : (
                      <>
                        <ChevronsUpDown className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                        <span>{isBn ? 'সব খোলো' : 'Expand all'}</span>
                      </>
                    )}
                  </button>

                  {/* 5. Marigold #F2A007 Primary Add Button */}
                  <button
                    type="button"
                    onClick={openCreateMainModal}
                    className="min-h-[42px] md:min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#F2A007] hover:bg-[#DF9206] active:scale-[0.98] text-[#1C1917] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap transition-all"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5] shrink-0" />
                    <span>{isBn ? 'নতুন ক্যাটাগরি' : 'New Category'}</span>
                  </button>
                </div>
              </div>
            </div>

            {(onToggleHideEmptyInStorefront || onToggleCategoryAutoMove) && (
              <div className="pt-2.5 border-t border-[#EFE9DC] dark:border-[#2A2620] space-y-2.5">
                <div
                  className={`grid grid-cols-1 ${
                    onToggleHideEmptyInStorefront && onToggleCategoryAutoMove
                      ? 'md:grid-cols-2 md:divide-x md:divide-[#EFE9DC] dark:md:divide-[#2A2620]'
                      : ''
                  } gap-2.5 md:gap-0`}
                >
                  {onToggleHideEmptyInStorefront && (
                    <div
                      className={`flex items-center justify-between gap-3 ${
                        onToggleCategoryAutoMove ? 'md:pr-4' : ''
                      }`}
                    >
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {isBn
                          ? 'খালি ক্যাটাগরি স্টোরফ্রন্টে লুকান'
                          : 'Hide empty categories on storefront'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(hideEmptyCategoriesInStorefront)}
                        data-testid="toggle-hide-empty-categories"
                        onClick={() =>
                          onToggleHideEmptyInStorefront(!hideEmptyCategoriesInStorefront)
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                          hideEmptyCategoriesInStorefront
                            ? 'bg-[#0F766E] border-[#0F766E]'
                            : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                            hideEmptyCategoriesInStorefront ? 'translate-x-5.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  )}

                  {onToggleCategoryAutoMove && (
                    <div
                      className={`flex items-center justify-between gap-3 ${
                        onToggleHideEmptyInStorefront ? 'md:pl-4' : ''
                      }`}
                    >
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {isBn ? 'ক্যাটাগরি অটো মুভিং' : 'Category auto-moving'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(categoryAutoMoveEnabled)}
                        data-testid="toggle-category-auto-move"
                        onClick={() => handleToggleAutoMove(!categoryAutoMoveEnabled)}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                          categoryAutoMoveEnabled
                            ? 'bg-[#0F766E] border-[#0F766E]'
                            : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                            categoryAutoMoveEnabled ? 'translate-x-5.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  )}
                </div>

                {categoryAutoMoveEnabled && onChangeCategoryAutoMoveDuration && (
                  <div
                    data-testid="category-auto-move-duration-controls"
                    className="pt-2.5 border-t border-[#EFE9DC] dark:border-[#2A2620] flex flex-col lg:flex-row lg:items-center gap-2.5 lg:gap-4"
                  >
                    <div className="flex items-center justify-between lg:justify-start gap-2.5 shrink-0">
                      <label
                        htmlFor="category-auto-move-duration-range"
                        className="text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                      >
                        {isBn ? 'মুভিং ডিউরেশন' : 'Move duration'}
                      </label>
                      <span
                        data-testid="category-auto-move-duration-value"
                        className="text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] tabular-nums whitespace-nowrap"
                      >
                        {isBn
                          ? `${formatCount(draftAutoMoveDuration, true)} সেকেন্ড`
                          : `${draftAutoMoveDuration}s`}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {isBn ? 'দ্রুত' : 'Fast'}
                      </span>
                      <input
                        id="category-auto-move-duration-range"
                        type="range"
                        min={MIN_CATEGORY_AUTO_MOVE_DURATION_SEC}
                        max={MAX_CATEGORY_AUTO_MOVE_DURATION_SEC}
                        step={2}
                        value={draftAutoMoveDuration}
                        onChange={(e) => setDraftAutoMoveDuration(Number(e.target.value))}
                        onPointerUp={(e) => commitAutoMoveDuration(Number(e.currentTarget.value))}
                        onKeyUp={(e) => commitAutoMoveDuration(Number(e.currentTarget.value))}
                        onBlur={(e) => commitAutoMoveDuration(Number(e.currentTarget.value))}
                        aria-label={isBn ? 'অটো মুভিং ডিউরেশন সেকেন্ড' : 'Auto-move duration seconds'}
                        className="flex-1 h-1.5 rounded-lg bg-[#E6DFD1] dark:bg-[#342F28] accent-[#0F766E] cursor-pointer"
                      />
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {isBn ? 'ধীর' : 'Slow'}
                      </span>
                    </div>

                    <div
                      role="group"
                      aria-label={isBn ? 'গতি প্রিসেট' : 'Speed presets'}
                      className="grid grid-cols-4 sm:inline-flex items-center p-1 rounded-xl bg-[#F5F0E4] dark:bg-[#26221C] border border-[#E5DEC9] dark:border-[#342F28] w-full lg:w-auto shrink-0"
                    >
                      {CATEGORY_AUTO_MOVE_PRESETS.map((preset) => {
                        const active = draftAutoMoveDuration === preset.durationSec;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => commitAutoMoveDuration(preset.durationSec)}
                            aria-pressed={active}
                            className={`min-h-[34px] md:min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-[#0F766E] text-white shadow-xs'
                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            {isBn ? preset.labelBn : preset.labelEn}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Bulk Show / Hide Selection Bar (appears cleanly when ≥1 node is checked) */}
            {selectedIds.size > 0 && (
              <div className="pt-2.5 border-t border-[#EFE9DC] dark:border-[#2A2620] flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] tabular-nums">
                  <CheckSquare className="w-4 h-4" />
                  <span>
                    {isBn
                      ? `${formatCount(selectedIds.size, true)}টি নির্বাচিত`
                      : `${selectedIds.size} selected`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleBulkVisibility(false)}
                    className="min-h-[36px] px-3 rounded-lg bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] border border-[#B9E2DA] dark:border-[#1E4B44] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{isBn ? 'সব দৃশ্যমান' : 'Show selected'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkVisibility(true)}
                    className="min-h-[36px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>{isBn ? 'সব লুকান' : 'Hide selected'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {isBn ? 'বাতিল' : 'Clear'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* MAIN TREE CONTENT: TABLE VIEW OR CARD VIEW */}
          {visibleTree.length === 0 ? (
            <div className="bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] p-8 text-center space-y-3">
              <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                {searchQuery.trim()
                  ? isBn
                    ? `"${searchQuery.trim()}"-এর সাথে কোনো ক্যাটাগরি মেলেনি।`
                    : `No categories match "${searchQuery.trim()}".`
                  : isBn
                  ? 'কোনো ক্যাটাগরি নেই।'
                  : 'No categories yet.'}
              </p>
              {!searchQuery.trim() && (
                <button
                  type="button"
                  onClick={openCreateMainModal}
                  className="min-h-[42px] px-4 rounded-xl bg-[#F2A007] hover:bg-[#DF9206] text-[#1C1917] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>{isBn ? 'নতুন ক্যাটাগরি' : 'New Category'}</span>
                </button>
              )}
            </div>
          ) : viewMode === 'table' ? (
            <>
              {/* §3 MOBILE TABLE VIEW (<md): Stacked node cards (zero squeezed mini-table) */}
              <div className="md:hidden min-w-0">{renderSmartTreeNodes(visibleTree, 0)}</div>

              {/* §3 DESKTOP TABLE VIEW (md+): Sticky header, soft zebra rows, 5 clean columns */}
              <div className="hidden md:block bg-white dark:bg-[#1C1A17] rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] overflow-hidden">
                <div className="overflow-x-auto max-h-[76vh] overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 z-10 bg-[#FAF6EC] dark:bg-[#23201A] border-b border-[#E6DFD1] dark:border-[#2E2A24]">
                      <tr className="text-xs font-bold text-slate-600 dark:text-slate-300">
                        <th className="py-3 pl-3 pr-2 whitespace-nowrap">
                          {isBn ? 'ক্যাটাগরি' : 'Category'}
                        </th>
                        <th className="py-3 px-2 whitespace-nowrap">
                          {isBn ? 'স্তর' : 'Level'}
                        </th>
                        <th className="py-3 px-2 whitespace-nowrap">
                          {isBn ? 'পণ্য (নিজের + মোট)' : 'Products (Own + Total)'}
                        </th>
                        <th className="py-3 px-2 whitespace-nowrap">
                          {isBn ? 'অবস্থা' : 'Status'}
                        </th>
                        <th className="py-3 pl-2 pr-3 text-right whitespace-nowrap">
                          {isBn ? 'অ্যাকশন' : 'Actions'}
                        </th>
                      </tr>
                    </thead>
                    <tbody>{renderDesktopTableRows(visibleTree, { current: 0 })}</tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            /* §4 CARD VIEW: Mobile 2-col (1-col <360px), Desktop 2–3 cols inside 2fr main area, even card heights */
            <div className="grid grid-cols-2 max-[359px]:grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 md:gap-4 items-stretch">
              {visibleTree.map((rootNode) => {
                const hasKids = rootNode.children.length > 0;
                const expanded = isNodeExpanded(rootNode.id);
                const isEmpty = rootNode.totalProductCount === 0;
                const dropIndicator = getActiveDropIndicator(rootNode.id);
                const isBeingDragged =
                  activeTouchDrag?.node.id === rootNode.id || dragState?.nodeId === rootNode.id;
                const isSearchHit = doesNodeSelfMatch(rootNode, searchQuery);
                const isSelected = selectedIds.has(rootNode.id);
                const tintIdx = rootTintIndexMap.get(rootNode.id) ?? 0;
                const tint = getCategoryTint(tintIdx);

                return (
                  <article
                    key={rootNode.id}
                    {...getDragHandlers(rootNode)}
                    className={`relative bg-white dark:bg-[#1C1A17] rounded-2xl border transition-all flex flex-col h-full min-w-0 overflow-visible ${
                      hasKids && expanded ? 'col-span-full' : ''
                    } ${
                      isBeingDragged
                        ? 'opacity-45 scale-[0.98] border-[#0F766E]'
                        : isSearchHit
                        ? 'border-[#F2A007] ring-1 ring-[#F2A007]/45 bg-[#FFFDF2] dark:bg-[#242014]'
                        : isSelected
                        ? 'border-[#0F766E] ring-2 ring-[#0F766E]/25'
                        : rootNode.hidden
                        ? 'border-[#E6DFD1] dark:border-[#2E2A24] opacity-80'
                        : 'border-[#E6DFD1] dark:border-[#2E2A24] hover:border-[#CFC4AE] dark:hover:border-[#423B31]'
                    }`}
                  >
                    {dropIndicator && <DropIndicatorLine position={dropIndicator} />}

                    {/* Soft Tinted Top Strip: Drag Handle + Checkbox + Order + Up/Down + Visibility */}
                    <div
                      className={`px-2.5 sm:px-3.5 py-2 rounded-t-2xl border-b border-[#EFE9DC]/80 dark:border-[#2A2620] flex items-center justify-between gap-1 ${tint.softSurfaceClass}`}
                    >
                      <div className="flex items-center gap-1 min-w-0">
                        <button
                          type="button"
                          {...getHandlePointerProps(rootNode)}
                          aria-label={isBn ? 'টেনে ক্রম বদলান' : 'Drag to reorder'}
                          className="w-7 h-7 -ml-1 rounded-lg text-slate-400 hover:text-[#0F766E] active:bg-[#0F766E]/10 flex items-center justify-center touch-none select-none cursor-grab active:cursor-grabbing shrink-0"
                        >
                          <GripVertical className="w-4 h-4" />
                        </button>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleNodeSelected(rootNode.id)}
                          aria-label={isBn ? `${rootNode.name} নির্বাচন` : `Select ${rootNode.name}`}
                          className="w-3.5 h-3.5 rounded accent-[#0F766E] cursor-pointer shrink-0"
                        />
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums ml-0.5">
                          #{formatCount(rootNode.indexInParent + 1, isBn)}
                        </span>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={rootNode.indexInParent === 0}
                          onClick={() => handleReorderSiblings(rootNode, rootNode.indexInParent - 1)}
                          aria-label={isBn ? 'উপরে নিন' : 'Move up'}
                          className="w-6 h-7 rounded-md text-slate-400 hover:text-[#0F766E] disabled:opacity-25 flex items-center justify-center cursor-pointer"
                        >
                          <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={rootNode.indexInParent >= rootNode.siblingCount - 1}
                          onClick={() => handleReorderSiblings(rootNode, rootNode.indexInParent + 1)}
                          aria-label={isBn ? 'নিচে নিন' : 'Move down'}
                          className="w-6 h-7 rounded-md text-slate-400 hover:text-[#0F766E] disabled:opacity-25 flex items-center justify-center cursor-pointer"
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleVisibility(rootNode)}
                          aria-label={
                            rootNode.hidden
                              ? isBn
                                ? 'দৃশ্যমান করুন'
                                : 'Show'
                              : isBn
                              ? 'লুকান'
                              : 'Hide'
                          }
                          title={
                            rootNode.hidden
                              ? isBn
                                ? 'লুকানো'
                                : 'Hidden'
                              : isBn
                              ? 'দৃশ্যমান'
                              : 'Visible'
                          }
                          className={`w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                            rootNode.hidden
                              ? 'bg-white/80 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700'
                              : 'bg-white dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] border-[#B9E2DA] dark:border-[#1E4B44]'
                          }`}
                        >
                          {rootNode.hidden ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Card Main Body */}
                    <div className="p-3 sm:p-3.5 flex-1 flex flex-col min-w-0">
                      {/* Visual Chip + Name */}
                      <div
                        className={`flex gap-2.5 sm:gap-3 min-w-0 ${
                          hasKids && expanded
                            ? 'flex-row items-center'
                            : 'flex-col sm:flex-row items-start sm:items-center'
                        }`}
                      >
                        <CategoryVisualPreview
                          image={rootNode.featuredImage}
                          icon={rootNode.icon}
                          name={rootNode.name}
                          displayStyle={globalDisplayStyle}
                          size="md"
                          tintIndex={tintIdx}
                        />

                        <div className="min-w-0 flex-1 w-full">
                          <div className="flex items-start gap-1.5 flex-wrap">
                            <h3
                              className={`text-[13px] sm:text-sm font-bold leading-snug break-words ${
                                rootNode.hidden
                                  ? 'text-slate-400 dark:text-slate-500 line-through'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {renderHighlightedText(rootNode.name, searchQuery)}
                            </h3>
                            {rootNode.isFeatured && (
                              <Star className="w-3.5 h-3.5 fill-[#F2A007] text-[#F2A007] shrink-0 mt-0.5" />
                            )}
                          </div>
                          {rootNode.banglaName && (
                            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {renderHighlightedText(rootNode.banglaName, searchQuery)}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Counts & Status Pills (Full counts always visible without opening anything) */}
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 tabular-nums">
                        <button
                          type="button"
                          onClick={() => handleJumpToProducts(rootNode)}
                          className="px-2 py-0.5 rounded-md bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] text-[11px] font-bold hover:underline cursor-pointer text-left"
                        >
                          {formatFullProductCount(
                            rootNode.directProductCount,
                            rootNode.totalProductCount,
                            isBn
                          )}
                        </button>
                        {hasKids && (
                          <span className="px-2 py-0.5 rounded-md bg-[#FAF6EC] dark:bg-[#26221C] text-slate-700 dark:text-slate-300 border border-[#E6DFD1] dark:border-[#342F28] text-[11px] font-semibold">
                            {isBn
                              ? `ভিতরে ${formatCount(rootNode.children.length, true)}টি`
                              : `${rootNode.children.length} inside`}
                          </span>
                        )}
                        {isEmpty && (
                          <span className="px-2 py-0.5 rounded-md bg-[#FEF5DF] dark:bg-[#2F2411] text-[#A16207] dark:text-[#FBBF24] border border-[#F4D996] dark:border-[#5D451B] text-[11px] font-semibold">
                            {isBn ? 'খালি' : 'Empty'}
                          </span>
                        )}
                      </div>

                      {/* Footer Actions pinned to bottom for even card heights per row */}
                      <div className="mt-auto pt-3">
                        <div className="pt-2.5 border-t border-[#EFE9DC] dark:border-[#2A2620] flex flex-wrap items-center justify-between gap-2">
                          {/* Expand Accordion Control */}
                          <div className="flex items-center gap-1 min-w-0 flex-1">
                            <button
                              type="button"
                              disabled={!hasKids}
                              onClick={() => toggleExpand(rootNode.id)}
                              className="min-h-[38px] md:min-h-[34px] px-2.5 rounded-lg bg-[#FAF6EC] dark:bg-[#26221C] hover:bg-[#EFE9DC] dark:hover:bg-[#312C24] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-45 inline-flex items-center gap-1 cursor-pointer transition-colors min-w-0"
                            >
                              {expanded ? (
                                <ChevronDown className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                              )}
                              <span className="truncate">
                                {hasKids
                                  ? expanded
                                    ? isBn
                                      ? 'লুকান'
                                      : 'Hide'
                                    : isBn
                                    ? `ট্রি (${formatCount(rootNode.descendantCount, true)})`
                                    : `Tree (${rootNode.descendantCount})`
                                  : isBn
                                  ? '০ সাব'
                                  : '0 sub'}
                              </span>
                            </button>

                            {hasKids && expanded && (
                              <div className="inline-flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleExpandSubtree(rootNode)}
                                  className="min-h-[34px] px-2 rounded-lg text-[11px] font-semibold text-[#0F766E] dark:text-[#5EEAD4] hover:bg-[#E6F4F1] dark:hover:bg-[#132B27] cursor-pointer"
                                >
                                  {isBn ? 'সব খোলো' : 'Expand'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCollapseSubtree(rootNode)}
                                  className="min-h-[34px] px-2 rounded-lg text-[11px] font-semibold text-slate-500 hover:bg-[#FAF6EC] dark:hover:bg-[#26221C] cursor-pointer"
                                >
                                  {isBn ? 'বন্ধ' : 'Fold'}
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Tinted Action Chips: + / Edit / ⋯ */}
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setModalContext({
                                  mode: 'create-child',
                                  parentNode: rootNode,
                                  targetNode: null,
                                  level: 2,
                                })
                              }
                              aria-label={isBn ? 'চাইল্ড যোগ' : 'Add child'}
                              title={isBn ? 'যোগ' : 'Add child'}
                              className="w-9 h-9 md:w-8 md:h-8 rounded-lg bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] border border-[#B9E2DA] dark:border-[#1E4B44] hover:bg-[#0F766E] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setModalContext({
                                  mode: 'edit',
                                  parentNode: null,
                                  targetNode: rootNode,
                                  level: 1,
                                })
                              }
                              aria-label={isBn ? 'এডিট' : 'Edit'}
                              title={isBn ? 'এডিট' : 'Edit'}
                              className="w-9 h-9 md:w-8 md:h-8 rounded-lg bg-[#FAF6EC] dark:bg-[#26221C] text-slate-700 dark:text-slate-200 border border-[#E6DFD1] dark:border-[#342F28] hover:border-[#0F766E] hover:text-[#0F766E] flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {renderOverflowMenu(rootNode)}
                          </div>
                        </div>
                      </div>

                      {/* Expanded Recursive Tree inside Card (Accordion using §2 smart tree rows) */}
                      {hasKids && (
                        <AnimatedTreeBranch open={expanded}>
                          <div className="mt-3 pt-3 border-t border-[#EFE9DC] dark:border-[#2A2620]">
                            {renderSmartTreeNodes(rootNode.children, 1)}
                          </div>
                        </AnimatedTreeBranch>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* §5 STICKY RIGHT RAIL (Desktop ≈1fr, Stacked after tree/cards on Mobile): 3 Charts + Health Card */}
        <aside className="space-y-4 min-w-0 lg:sticky lg:top-4">
          <CategoryCharts
            tree={tree}
            summary={summary}
            isBn={isBn}
            onSelectFilter={handleJumpToProducts}
          />

          {/* Orphan Products Health Card */}
          <section
            className={`bg-white dark:bg-[#1C1A17] rounded-2xl border p-4 min-w-0 ${
              summary.orphans.length > 0
                ? 'border-[#F1D59E] dark:border-[#5F451C]'
                : 'border-[#B9E2DA] dark:border-[#1E4B44]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    summary.orphans.length > 0
                      ? 'bg-[#FEF5DF] dark:bg-[#2F2411] text-[#B45309] dark:text-[#FBBF24]'
                      : 'bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4]'
                  }`}
                >
                  {summary.orphans.length > 0 ? (
                    <AlertTriangle className="w-4 h-4" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                </span>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {isBn ? 'ট্যাক্সোনমি হেলথ' : 'Taxonomy Health'}
                </h3>
              </div>

              <span
                className={`text-xs font-bold tabular-nums px-2 py-0.5 rounded-md shrink-0 ${
                  summary.orphans.length > 0
                    ? 'bg-[#FEF5DF] dark:bg-[#2F2411] text-[#92400E] dark:text-[#FBBF24]'
                    : 'bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4]'
                }`}
              >
                {summary.orphans.length > 0
                  ? isBn
                    ? `${formatCount(summary.orphans.length, true)}টি অমিল`
                    : `${summary.orphans.length} issues`
                  : isBn
                  ? 'সব ঠিক আছে'
                  : 'Healthy'}
              </span>
            </div>

            {summary.orphans.length > 0 && (
              <div className="mt-3 divide-y divide-[#F4EFE4] dark:divide-[#2B261F] max-h-80 overflow-y-auto">
                {summary.orphans.map((orphan) => {
                  const { product, missingLevels } = orphan;
                  const allDestinations = flattenTreeNodes(tree);
                  const suggested = suggestOrphanCategoryNode(orphan, tree);
                  const isConfirming = matchingOrphanId === product.id;
                  const chosenNode =
                    allDestinations.find((n) => n.id === orphanTargetNodeId) ||
                    suggested ||
                    allDestinations[0] ||
                    null;

                  return (
                    <div key={product.id} className="py-2.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {product.name}
                          </div>
                          <div className="text-[11px] text-[#B45309] dark:text-[#FBBF24] truncate">
                            {missingLevels
                              .map((m) => `${getTierLabel(m.level, isBn)}: "${m.value}"`)
                              .join(' · ')}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {onReassignProductsCategory && allDestinations.length > 0 && (
                            <button
                              type="button"
                              data-testid={`orphan-match-btn-${product.id}`}
                              onClick={() => {
                                if (isConfirming) {
                                  setMatchingOrphanId(null);
                                  return;
                                }
                                setMatchingOrphanId(product.id);
                                setOrphanTargetNodeId(suggested?.id || allDestinations[0]?.id || '');
                              }}
                              className="min-h-[34px] px-2.5 rounded-lg bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] border border-[#B9E2DA] dark:border-[#1E4B44] hover:bg-[#0F766E] hover:text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                            >
                              <span>{isBn ? 'মিলিয়ে দিন' : 'Match'}</span>
                            </button>
                          )}
                          {onOpenProductEdit && (
                            <button
                              type="button"
                              onClick={() => onOpenProductEdit(product)}
                              aria-label={isBn ? 'পণ্য এডিট' : 'Edit product'}
                              className="min-h-[34px] px-2.5 rounded-lg border border-[#0F766E]/35 text-[#0F766E] dark:text-[#5EEAD4] hover:bg-[#E6F4F1] dark:hover:bg-[#132B27] text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
                            >
                              <span>{isBn ? 'এডিট' : 'Edit'}</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {isConfirming && chosenNode && onReassignProductsCategory && (
                        <div className="p-2.5 rounded-xl bg-[#FFF9EC] dark:bg-[#23201B] border border-[#E6DFD1] dark:border-[#342F28] space-y-2">
                          <select
                            value={chosenNode.id}
                            onChange={(e) => setOrphanTargetNodeId(e.target.value)}
                            aria-label={isBn ? 'সঠিক ক্যাটাগরি নির্বাচন' : 'Select matching category'}
                            className="w-full min-h-[36px] px-2.5 rounded-lg border border-[#DDD5C4] dark:border-[#38322A] bg-white dark:bg-[#1C1A17] text-xs font-semibold text-slate-900 dark:text-slate-100"
                          >
                            {allDestinations.map((dest) => (
                              <option key={dest.id} value={dest.id}>
                                {dest.pathNames.join(' › ')}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setMatchingOrphanId(null)}
                              className="min-h-[32px] px-2.5 rounded-lg border border-[#DDD5C4] dark:border-[#38322A] text-slate-600 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                            >
                              {isBn ? 'বাতিল' : 'Cancel'}
                            </button>
                            <button
                              type="button"
                              data-testid={`orphan-match-confirm-${product.id}`}
                              onClick={() => {
                                onReassignProductsCategory([product.id], {
                                  category: chosenNode.pathNames[0] || '',
                                  subcategory: chosenNode.pathNames[1] || '',
                                  subSubcategory: chosenNode.pathNames.slice(2).join(' > '),
                                });
                                setMatchingOrphanId(null);
                                showToast(
                                  isBn
                                    ? `"${product.name}" → ${chosenNode.pathNames.join(' › ')}-এ মেলানো হয়েছে`
                                    : `Matched "${product.name}" to ${chosenNode.pathNames.join(' › ')}`
                                );
                              }}
                              className="min-h-[32px] px-3 rounded-lg bg-[#0F766E] hover:bg-[#0B5D57] text-white text-xs font-bold cursor-pointer"
                            >
                              {isBn ? 'নিশ্চিত করুন' : 'Confirm'}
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
        </aside>
      </div>

      {/* §1 MOBILE STICKY BOTTOM "+ নতুন ক্যাটাগরি" BAR (compact, ≤15% viewport height) */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#FFF9EC]/95 dark:bg-[#14120F]/95 backdrop-blur-sm border-t border-[#E6DFD1] dark:border-[#2E2A24] px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={openCreateMainModal}
          className="w-full min-h-[44px] px-4 rounded-xl bg-[#F2A007] hover:bg-[#DF9206] active:scale-[0.99] text-[#1C1917] text-sm font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-transform"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>{isBn ? 'নতুন ক্যাটাগরি' : 'New Category'}</span>
        </button>
      </div>

      {/* FLOATING UNDO TOAST */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-16 md:bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold shadow-2xl border border-white/15"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#5EEAD4]" />
          <span className="truncate">{toast.message}</span>
          {toast.undoSnapshot && (
            <button
              type="button"
              onClick={handleUndo}
              className="px-2.5 py-1 rounded-lg bg-[#F2A007] text-[#1C1917] text-xs font-extrabold inline-flex items-center gap-1 shrink-0 cursor-pointer hover:bg-[#DF9206] transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{isBn ? 'আনডু' : 'Undo'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label={isBn ? 'বন্ধ করুন' : 'Dismiss'}
            className="p-0.5 text-white/75 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* FLOATING LIFTED GHOST PILL DURING TOUCH / POINTER DRAG-TO-REORDER */}
      {activeTouchDrag && (
        <div
          aria-hidden="true"
          style={{
            left: `${Math.max(
              12,
              Math.min(
                (typeof window !== 'undefined' ? window.innerWidth : 360) - 220,
                activeTouchDrag.pointerX - 95
              )
            )}px`,
            top: `${Math.max(12, activeTouchDrag.pointerY - 28)}px`,
          }}
          className="fixed z-[60] pointer-events-none flex items-center gap-2.5 max-w-[220px] px-3 py-2 rounded-xl bg-white dark:bg-[#1C1A17] border-2 border-[#0F766E] shadow-2xl scale-[1.03]"
        >
          <GripVertical className="w-4 h-4 text-[#0F766E] shrink-0" />
          <CategoryVisualPreview
            image={activeTouchDrag.node.featuredImage}
            icon={activeTouchDrag.node.icon}
            name={activeTouchDrag.node.name}
            displayStyle={globalDisplayStyle}
            size="xs"
            tintIndex={rootTintIndexMap.get(activeTouchDrag.node.rootCategoryId) ?? 0}
          />
          <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
            {activeTouchDrag.node.name}
          </span>
        </div>
      )}

      {/* §6 UNIFIED ADD / EDIT PANEL (Desktop Right Side Panel / Mobile Full-Screen Sheet) */}
      {modalContext && (
        <CategoryNodeModal
          context={modalContext}
          tree={tree}
          globalDisplayStyle={globalDisplayStyle}
          isBn={isBn}
          onClose={() => setModalContext(null)}
          onSave={handleModalSave}
        />
      )}

      {/* MOVE NODE DIALOG (from ⋯ menu) */}
      {moveTarget && (
        <MoveNodeDialog
          node={moveTarget}
          tree={tree}
          isBn={isBn}
          onCancel={() => setMoveTarget(null)}
          onConfirmMove={handleConfirmMove}
        />
      )}

      {/* §6 SAFE GUARDED DELETE CONFIRMATION DIALOG */}
      {deleteTarget && (
        <CategoryDeleteDialog
          node={deleteTarget}
          tree={tree}
          isBn={isBn}
          onCancel={() => setDeleteTarget(null)}
          onConfirmDelete={handleConfirmDelete}
        />
      )}
    </div>
  );
};
