import type {
  Category,
  CategoryDisplayStyle,
  CategoryTreeNode,
  Product,
  SubCategoryItem,
} from '../types';

import { BANGLA_DIGITS, toBanglaDigits } from './formatters.ts';

export const BN_DIGITS: string[] = [...BANGLA_DIGITS];

export function toBnDigits(input: string | number): string {
  return toBanglaDigits(input);
}

export function formatCount(n: number, isBn: boolean): string {
  const formatted = Math.round(Number.isFinite(n) ? n : 0).toLocaleString('en-BD');
  return isBn ? toBnDigits(formatted) : formatted;
}

export function slugifyCategoryName(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\u0980-\u09FF]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || `cat-${Date.now()}`;
}

export function normalizeNameKey(name?: string | null): string {
  return (name || '').trim().toLowerCase();
}

/**
 * Unified Bangla & English tier labels across the entire Categories workspace.
 * Level is 1-based: 1 = ১ম স্তর, 2 = ২য় স্তর, 3 = ৩য় স্তর, 4 = ৪র্থ স্তর, ...
 */
export function getTierLabel(level: number, isBn: boolean): string {
  if (!isBn) {
    if (level === 1) return 'Level 1';
    if (level === 2) return 'Level 2';
    if (level === 3) return 'Level 3';
    return `Level ${level}`;
  }
  if (level === 1) return '১ম স্তর';
  if (level === 2) return '২য় স্তর';
  if (level === 3) return '৩য় স্তর';
  if (level === 4) return '৪র্থ স্তর';
  return `${toBnDigits(level)}ম স্তর`;
}

export interface CategoryFilterTarget {
  category: string;
  subcategory?: string;
  child?: string;
  label?: string;
}

export interface ResolvedTreeNode {
  id: string;
  rootCategoryId: string;
  parentId: string | null;
  level: number; // 1 = Main, 2 = Subcategory, 3 = Child, 4+ = Deeper
  indexInParent: number;
  siblingCount: number;
  name: string;
  banglaName?: string;
  slug: string;
  icon: string;
  featuredImage?: string;
  displayStyle: CategoryDisplayStyle;
  hidden: boolean;
  effectivelyHidden: boolean;
  isFeatured: boolean;
  priority?: number;
  /** Full ancestor path of names from level 1 down to this node */
  pathNames: string[];
  /** Number of products assigned directly at THIS exact node level (not in a more specific child node) */
  directProductCount: number;
  /** Total number of products at this node AND all descendant nodes */
  totalProductCount: number;
  /** Total number of descendant nodes below this node */
  descendantCount: number;
  /** Matching products (total including descendants) */
  matchingProductIds: string[];
  children: ResolvedTreeNode[];
}

export interface TaxonomyOrphanItem {
  product: Product;
  missingLevels: Array<{
    level: number;
    value: string;
  }>;
}

export interface TaxonomySummary {
  mainCount: number;
  subcategoryCount: number;
  deeperTagCount: number;
  totalProductCount: number;
  emptyMainCount: number;
  unusedSubcategoryCount: number;
  orphans: TaxonomyOrphanItem[];
}

export interface UnifiedMainCategoryOption {
  id: string;
  name: string;
  banglaName?: string;
  count: number;
  hidden: boolean;
  isOrphan?: boolean;
}

/**
 * Normalize a SubCategoryItem's Tier-3+ children without mutating stored data.
 * Reconciles legacy string `subSubcategories` and rich recursive `children`.
 */
function resolveSubChildren(
  sub: SubCategoryItem,
  rootId: string,
  subId: string
): CategoryTreeNode[] {
  const richList = Array.isArray(sub.children) ? sub.children : [];
  const legacyList = Array.isArray(sub.subSubcategories) ? sub.subSubcategories : [];

  if (richList.length === 0) {
    return legacyList
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((tagName, idx) => ({
        id: `${subId}-child-${idx}-${slugifyCategoryName(tagName)}`,
        name: tagName,
        slug: slugifyCategoryName(tagName),
        icon: 'Tag',
        displayStyle: 'box' as CategoryDisplayStyle,
        hidden: false,
        children: [],
      }));
  }

  // Merge rich nodes with any legacy string tags not yet present in richList
  const seen = new Set(richList.map((n) => normalizeNameKey(n.name)));
  const merged: CategoryTreeNode[] = richList.map((n, idx) => ({
    ...n,
    id: n.id || `${subId}-child-${idx}-${slugifyCategoryName(n.name || 'node')}`,
    slug: n.slug || slugifyCategoryName(n.name || ''),
    icon: n.icon || 'Tag',
    displayStyle: n.displayStyle || 'box',
    hidden: Boolean(n.hidden),
    children: Array.isArray(n.children) ? n.children : [],
  }));

  legacyList.forEach((tagName, idx) => {
    if (typeof tagName === 'string' && tagName.trim() && !seen.has(normalizeNameKey(tagName))) {
      seen.add(normalizeNameKey(tagName));
      merged.push({
        id: `${rootId}-${subId}-legacy-${idx}-${slugifyCategoryName(tagName)}`,
        name: tagName,
        slug: slugifyCategoryName(tagName),
        icon: 'Tag',
        displayStyle: 'box',
        hidden: false,
        children: [],
      });
    }
  });

  return merged;
}

/**
 * Normalize a Category's Tier-2 subcategories into rich objects without mutating input.
 */
export function normalizeCategorySubcategories(cat: Category): SubCategoryItem[] {
  const rawSubs = Array.isArray(cat.subcategories) ? cat.subcategories : [];
  return rawSubs.map((raw, idx) => {
    if (typeof raw === 'string') {
      return {
        id: `sub-${cat.id}-${idx}-${slugifyCategoryName(raw)}`,
        name: raw,
        slug: slugifyCategoryName(raw),
        icon: 'Layers',
        displayStyle: 'box',
        hidden: false,
        subSubcategories: [],
        children: [],
      };
    }
    const subId = raw.id || `sub-${cat.id}-${idx}-${slugifyCategoryName(raw.name || 'sub')}`;
    const children = resolveSubChildren(raw, cat.id, subId);
    return {
      ...raw,
      id: subId,
      name: raw.name || '',
      slug: raw.slug || slugifyCategoryName(raw.name || ''),
      icon: raw.icon || 'Layers',
      displayStyle: raw.displayStyle || 'box',
      hidden: Boolean(raw.hidden),
      isFeatured: Boolean(raw.isFeatured),
      subSubcategories: children.map((c) => c.name),
      children,
    };
  });
}

/**
 * Extract the ordered taxonomy path from a Product (level 1, level 2, level 3, optional deeper).
 */
export function getProductCategoryPath(product: Product): string[] {
  const path: string[] = [];
  const main = (product.category || '').trim();
  if (!main) return path;
  path.push(main);

  const sub = (product.subcategory || '').trim();
  if (!sub) return path;
  path.push(sub);

  const child = (product.subSubcategory || product.childSubcategory || '').trim();
  if (child) {
    // Support multi-level deeper paths stored with " > " separator if ever used for level 4+
    const deeperParts = child
      .split('>')
      .map((part) => part.trim())
      .filter(Boolean);
    path.push(...deeperParts);
  }
  return path;
}

/**
 * Check if a product matches a tree node (at this node or any of its descendants).
 */
export function doesProductMatchNodePath(product: Product, nodePathNames: string[]): boolean {
  const productPath = getProductCategoryPath(product);
  if (productPath.length < nodePathNames.length) return false;
  for (let i = 0; i < nodePathNames.length; i++) {
    if (normalizeNameKey(productPath[i]) !== normalizeNameKey(nodePathNames[i])) {
      return false;
    }
  }
  return true;
}

/**
 * Check if a product is placed DIRECTLY on this node (not matched by any child node below it).
 */
function isProductDirectOnNode(
  product: Product,
  nodePathNames: string[],
  childNodeNames: string[]
): boolean {
  if (!doesProductMatchNodePath(product, nodePathNames)) return false;
  const productPath = getProductCategoryPath(product);
  if (productPath.length === nodePathNames.length) return true;
  // If product has a deeper value, check whether any child node matches that next segment.
  // If no child matches, it remains directly counted at this parent node (and flagged in orphan check).
  const nextSegment = normalizeNameKey(productPath[nodePathNames.length]);
  return !childNodeNames.some((cn) => normalizeNameKey(cn) === nextSegment);
}

/**
 * Sort categories by their stored order (`priority` ascending, preserving original index on ties).
 */
export function sortCategoriesByOrder(categories: Category[]): Category[] {
  return categories
    .map((cat, idx) => ({ cat, idx }))
    .sort((a, b) => {
      const pa = typeof a.cat.priority === 'number' ? a.cat.priority : a.idx;
      const pb = typeof b.cat.priority === 'number' ? b.cat.priority : b.idx;
      if (pa !== pb) return pa - pb;
      return a.idx - b.idx;
    })
    .map((entry) => entry.cat);
}

/**
 * Build the complete recursive taxonomy tree + single-source-of-truth counts + orphan report.
 */
export function buildCategoryTaxonomy(
  categories: Category[],
  products: Product[]
): {
  tree: ResolvedTreeNode[];
  summary: TaxonomySummary;
} {
  const sorted = sortCategoriesByOrder(categories);

  const buildRecursiveNode = (
    raw: CategoryTreeNode,
    rootCategoryId: string,
    parentId: string,
    parentPath: string[],
    parentHidden: boolean,
    level: number,
    indexInParent: number,
    siblingCount: number
  ): ResolvedTreeNode => {
    const pathNames = [...parentPath, raw.name];
    const hidden = Boolean(raw.hidden);
    const effectivelyHidden = parentHidden || hidden;
    const rawChildren = Array.isArray(raw.children) ? raw.children : [];

    const resolvedChildren = rawChildren.map((child, idx) =>
      buildRecursiveNode(
        child,
        rootCategoryId,
        raw.id,
        pathNames,
        effectivelyHidden,
        level + 1,
        idx,
        rawChildren.length
      )
    );

    const matching = products.filter((p) => doesProductMatchNodePath(p, pathNames));
    const directCount = products.filter((p) =>
      isProductDirectOnNode(
        p,
        pathNames,
        resolvedChildren.map((c) => c.name)
      )
    ).length;

    const descendantCount = resolvedChildren.reduce(
      (sum, child) => sum + 1 + child.descendantCount,
      0
    );

    return {
      id: raw.id,
      rootCategoryId,
      parentId,
      level,
      indexInParent,
      siblingCount,
      name: raw.name,
      banglaName: raw.banglaName,
      slug: raw.slug || slugifyCategoryName(raw.name),
      icon: raw.icon || (level === 2 ? 'Layers' : 'Tag'),
      featuredImage: raw.featuredImage,
      displayStyle: raw.displayStyle || 'box',
      hidden,
      effectivelyHidden,
      isFeatured: Boolean(raw.isFeatured),
      pathNames,
      directProductCount: directCount,
      totalProductCount: matching.length,
      descendantCount,
      matchingProductIds: matching.map((p) => p.id),
      children: resolvedChildren,
    };
  };

  const tree: ResolvedTreeNode[] = sorted.map((cat, idx) => {
    const hidden = Boolean(cat.hidden);
    const subs = normalizeCategorySubcategories(cat);
    const rootPath = [cat.name];

    const resolvedSubs = subs.map((sub, sIdx) =>
      buildRecursiveNode(
        {
          id: sub.id,
          name: sub.name,
          banglaName: sub.banglaName,
          slug: sub.slug,
          icon: sub.icon,
          featuredImage: sub.featuredImage,
          displayStyle: sub.displayStyle,
          hidden: sub.hidden,
          isFeatured: sub.isFeatured,
          children: sub.children || [],
        },
        cat.id,
        cat.id,
        rootPath,
        hidden,
        2,
        sIdx,
        subs.length
      )
    );

    const matching = products.filter((p) => doesProductMatchNodePath(p, rootPath));
    const directCount = products.filter((p) =>
      isProductDirectOnNode(
        p,
        rootPath,
        resolvedSubs.map((s) => s.name)
      )
    ).length;

    const descendantCount = resolvedSubs.reduce(
      (sum, sub) => sum + 1 + sub.descendantCount,
      0
    );

    return {
      id: cat.id,
      rootCategoryId: cat.id,
      parentId: null,
      level: 1,
      indexInParent: idx,
      siblingCount: sorted.length,
      name: cat.name,
      banglaName: cat.banglaName,
      slug: cat.slug || slugifyCategoryName(cat.name),
      icon: cat.icon || 'FolderTree',
      featuredImage: cat.featuredImage,
      displayStyle: cat.displayStyle || 'box',
      hidden,
      effectivelyHidden: hidden,
      isFeatured: Boolean(cat.isFeatured),
      priority: typeof cat.priority === 'number' ? cat.priority : idx,
      pathNames: rootPath,
      directProductCount: directCount,
      totalProductCount: matching.length,
      descendantCount,
      matchingProductIds: matching.map((p) => p.id),
      children: resolvedSubs,
    };
  });

  // Compute exact counts from the SAME tree so header stats, charts, and rows ALWAYS agree
  let subcategoryCount = 0;
  let deeperTagCount = 0;
  let unusedSubcategoryCount = 0;

  const countDescendants = (nodes: ResolvedTreeNode[]) => {
    nodes.forEach((node) => {
      if (node.level === 2) {
        subcategoryCount += 1;
        if (node.totalProductCount === 0) unusedSubcategoryCount += 1;
      } else if (node.level >= 3) {
        deeperTagCount += 1;
      }
      if (node.children.length > 0) countDescendants(node.children);
    });
  };
  tree.forEach((root) => countDescendants(root.children));

  const emptyMainCount = tree.filter((root) => root.totalProductCount === 0).length;

  // Orphan detection across all levels
  const orphans: TaxonomyOrphanItem[] = [];
  products.forEach((product) => {
    const path = getProductCategoryPath(product);
    if (path.length === 0) {
      orphans.push({
        product,
        missingLevels: [{ level: 1, value: '—' }],
      });
      return;
    }

    const missingLevels: Array<{ level: number; value: string }> = [];
    let currentNodes: ResolvedTreeNode[] = tree;

    for (let i = 0; i < path.length; i++) {
      const seg = path[i];
      const match = currentNodes.find((n) => normalizeNameKey(n.name) === normalizeNameKey(seg));
      if (!match) {
        missingLevels.push({ level: i + 1, value: seg });
        break;
      }
      currentNodes = match.children;
    }

    if (missingLevels.length > 0) {
      orphans.push({ product, missingLevels });
    }
  });

  return {
    tree,
    summary: {
      mainCount: tree.length,
      subcategoryCount,
      deeperTagCount,
      totalProductCount: products.length,
      emptyMainCount,
      unusedSubcategoryCount,
      orphans,
    },
  };
}

/**
 * Single taxonomy source for BOTH AdminProducts category filter AND Categories tab.
 * Includes every main category from the store taxonomy in display order (with exact counts),
 * plus any orphan main category values referenced by products.
 */
export function getUnifiedMainCategoryOptions(
  categories: Category[],
  products: Product[]
): UnifiedMainCategoryOption[] {
  const sorted = sortCategoriesByOrder(categories);
  const countMap = new Map<string, number>();

  products.forEach((p) => {
    const key = normalizeNameKey(p.category);
    if (!key) return;
    countMap.set(key, (countMap.get(key) || 0) + 1);
  });

  const options: UnifiedMainCategoryOption[] = [];
  const seenKeys = new Set<string>();

  sorted.forEach((cat) => {
    const key = normalizeNameKey(cat.name);
    if (!key) return;
    seenKeys.add(key);
    options.push({
      id: cat.id,
      name: cat.name,
      banglaName: cat.banglaName,
      count: countMap.get(key) || 0,
      hidden: Boolean(cat.hidden),
    });
  });

  // Also surface orphan product categories so products in deleted/mismatched categories remain filterable
  products.forEach((p) => {
    const name = (p.category || '').trim();
    const key = normalizeNameKey(name);
    if (name && !seenKeys.has(key)) {
      seenKeys.add(key);
      options.push({
        id: `orphan-cat-${key}`,
        name,
        count: countMap.get(key) || 1,
        hidden: false,
        isOrphan: true,
      });
    }
  });

  return options;
}

/* ============================================================================
 * Tree Mutation Helpers (converting back to backward-compatible Category docs)
 * ========================================================================== */

function syncSubCategoryItem(node: CategoryTreeNode): SubCategoryItem {
  const children = Array.isArray(node.children) ? node.children : [];
  return {
    id: node.id,
    name: node.name,
    banglaName: node.banglaName || undefined,
    slug: node.slug || slugifyCategoryName(node.name),
    icon: node.icon || 'Layers',
    featuredImage: node.featuredImage || undefined,
    displayStyle: node.displayStyle || 'box',
    hidden: Boolean(node.hidden),
    isFeatured: Boolean(node.isFeatured),
    subSubcategories: children.map((c) => c.name),
    children,
  };
}

function toCategoryTreeNodes(cat: Category): CategoryTreeNode[] {
  return normalizeCategorySubcategories(cat).map((sub) => ({
    id: sub.id,
    name: sub.name,
    banglaName: sub.banglaName,
    slug: sub.slug || slugifyCategoryName(sub.name),
    icon: sub.icon || 'Layers',
    featuredImage: sub.featuredImage,
    displayStyle: sub.displayStyle || 'box',
    hidden: Boolean(sub.hidden),
    isFeatured: Boolean(sub.isFeatured),
    children: Array.isArray(sub.children) ? sub.children : [],
  }));
}

function applyNodesBackToCategory(cat: Category, tier2Nodes: CategoryTreeNode[]): Category {
  return {
    ...cat,
    subcategories: tier2Nodes.map(syncSubCategoryItem),
  };
}

export interface NodeFormPayload {
  name: string;
  banglaName?: string;
  slug: string;
  icon: string;
  featuredImage?: string;
  displayStyle: CategoryDisplayStyle;
  hidden: boolean;
  isFeatured?: boolean;
  priority?: number;
  parentId?: string | null;
}

/**
 * Add a child node under ANY parent node inside a root Category (Level 1 -> adds Level 2, Level 2 -> adds Level 3, Level 3 -> adds Level 4, etc.).
 */
export function addChildNodeToCategory(
  rootCategory: Category,
  parentNodeId: string,
  payload: NodeFormPayload
): Category {
  const newNode: CategoryTreeNode = {
    id: `catnode-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: payload.name.trim(),
    banglaName: payload.banglaName?.trim() || undefined,
    slug: payload.slug.trim() || slugifyCategoryName(payload.name),
    icon: payload.icon || 'Tag',
    featuredImage: payload.featuredImage?.trim() || undefined,
    displayStyle: payload.displayStyle || 'box',
    hidden: Boolean(payload.hidden),
    isFeatured: Boolean(payload.isFeatured),
    children: [],
  };

  const tier2 = toCategoryTreeNodes(rootCategory);

  if (parentNodeId === rootCategory.id) {
    return applyNodesBackToCategory(rootCategory, [...tier2, newNode]);
  }

  const insertRecursive = (nodes: CategoryTreeNode[]): CategoryTreeNode[] =>
    nodes.map((n) => {
      if (n.id === parentNodeId) {
        return {
          ...n,
          children: [...(n.children || []), newNode],
        };
      }
      if (n.children && n.children.length > 0) {
        return { ...n, children: insertRecursive(n.children) };
      }
      return n;
    });

  return applyNodesBackToCategory(rootCategory, insertRecursive(tier2));
}

/**
 * Update ANY node (main category, subcategory, child, or deeper level) inside a root Category.
 */
export function updateNodeInCategory(
  rootCategory: Category,
  targetNodeId: string,
  payload: NodeFormPayload
): Category {
  if (targetNodeId === rootCategory.id) {
    return {
      ...rootCategory,
      name: payload.name.trim(),
      banglaName: payload.banglaName?.trim() || undefined,
      slug: payload.slug.trim() || slugifyCategoryName(payload.name),
      icon: payload.icon || rootCategory.icon || 'FolderTree',
      featuredImage: payload.featuredImage?.trim() || undefined,
      displayStyle: payload.displayStyle || 'box',
      hidden: Boolean(payload.hidden),
      isFeatured:
        typeof payload.isFeatured === 'boolean' ? payload.isFeatured : Boolean(rootCategory.isFeatured),
      priority:
        typeof payload.priority === 'number' && Number.isFinite(payload.priority)
          ? payload.priority
          : rootCategory.priority,
    };
  }

  const tier2 = toCategoryTreeNodes(rootCategory);

  const updateRecursive = (nodes: CategoryTreeNode[]): CategoryTreeNode[] =>
    nodes.map((n) => {
      if (n.id === targetNodeId) {
        return {
          ...n,
          name: payload.name.trim(),
          banglaName: payload.banglaName?.trim() || undefined,
          slug: payload.slug.trim() || slugifyCategoryName(payload.name),
          icon: payload.icon || n.icon || 'Tag',
          featuredImage: payload.featuredImage?.trim() || undefined,
          displayStyle: payload.displayStyle || n.displayStyle || 'box',
          hidden: Boolean(payload.hidden),
          isFeatured:
            typeof payload.isFeatured === 'boolean' ? payload.isFeatured : Boolean(n.isFeatured),
        };
      }
      if (n.children && n.children.length > 0) {
        return { ...n, children: updateRecursive(n.children) };
      }
      return n;
    });

  return applyNodesBackToCategory(rootCategory, updateRecursive(tier2));
}

/**
 * Toggle visibility (`hidden`) on ANY node inside a root Category.
 */
export function toggleNodeVisibilityInCategory(
  rootCategory: Category,
  targetNodeId: string
): Category {
  if (targetNodeId === rootCategory.id) {
    return { ...rootCategory, hidden: !rootCategory.hidden };
  }

  const tier2 = toCategoryTreeNodes(rootCategory);

  const toggleRecursive = (nodes: CategoryTreeNode[]): CategoryTreeNode[] =>
    nodes.map((n) => {
      if (n.id === targetNodeId) {
        return { ...n, hidden: !n.hidden };
      }
      if (n.children && n.children.length > 0) {
        return { ...n, children: toggleRecursive(n.children) };
      }
      return n;
    });

  return applyNodesBackToCategory(rootCategory, toggleRecursive(tier2));
}

/**
 * Delete a non-root node (Level 2+) and its subtree inside a root Category.
 */
export function removeNodeFromCategory(
  rootCategory: Category,
  targetNodeId: string
): Category {
  const tier2 = toCategoryTreeNodes(rootCategory);

  const removeRecursive = (nodes: CategoryTreeNode[]): CategoryTreeNode[] =>
    nodes
      .filter((n) => n.id !== targetNodeId)
      .map((n) =>
        n.children && n.children.length > 0
          ? { ...n, children: removeRecursive(n.children) }
          : n
      );

  return applyNodesBackToCategory(rootCategory, removeRecursive(tier2));
}

/**
 * Reorder siblings inside a root Category (for Level 2+ nodes).
 */
export function reorderSiblingNodesInCategory(
  rootCategory: Category,
  parentNodeId: string,
  fromIndex: number,
  toIndex: number
): Category {
  const reorderArr = <T,>(arr: T[]): T[] => {
    if (fromIndex < 0 || toIndex < 0 || fromIndex >= arr.length || toIndex >= arr.length || fromIndex === toIndex) {
      return arr;
    }
    const next = [...arr];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    return next;
  };

  const tier2 = toCategoryTreeNodes(rootCategory);

  if (parentNodeId === rootCategory.id) {
    return applyNodesBackToCategory(rootCategory, reorderArr(tier2));
  }

  const reorderRecursive = (nodes: CategoryTreeNode[]): CategoryTreeNode[] =>
    nodes.map((n) => {
      if (n.id === parentNodeId) {
        return { ...n, children: reorderArr(n.children || []) };
      }
      if (n.children && n.children.length > 0) {
        return { ...n, children: reorderRecursive(n.children) };
      }
      return n;
    });

  return applyNodesBackToCategory(rootCategory, reorderRecursive(tier2));
}

/**
 * Check if a sibling under the same parent already has this name (case-insensitive).
 */
export function hasDuplicateSiblingName(
  tree: ResolvedTreeNode[],
  parentNodeId: string | null,
  candidateName: string,
  excludeNodeId?: string
): boolean {
  const needle = normalizeNameKey(candidateName);
  if (!needle) return false;

  const findSiblings = (nodes: ResolvedTreeNode[]): ResolvedTreeNode[] | null => {
    if (parentNodeId === null) return nodes;
    for (const node of nodes) {
      if (node.id === parentNodeId) return node.children;
      const found = findSiblings(node.children);
      if (found) return found;
    }
    return null;
  };

  const siblings = findSiblings(tree) || [];
  return siblings.some(
    (s) => s.id !== excludeNodeId && normalizeNameKey(s.name) === needle
  );
}

/**
 * Flatten the tree into a list of assignable destinations (for Move Products during Delete).
 */
export function flattenTreeNodes(
  tree: ResolvedTreeNode[],
  excludeSubtreeId?: string
): ResolvedTreeNode[] {
  const result: ResolvedTreeNode[] = [];
  const walk = (nodes: ResolvedTreeNode[]) => {
    nodes.forEach((node) => {
      if (excludeSubtreeId && node.id === excludeSubtreeId) return;
      result.push(node);
      if (node.children.length > 0) walk(node.children);
    });
  };
  walk(tree);
  return result;
}

/**
 * Filter a recursive tree by search query at ANY level.
 * Returns matched nodes along with ancestor branches kept open.
 */
export function filterCategoryTree(
  tree: ResolvedTreeNode[],
  query: string
): {
  filtered: ResolvedTreeNode[];
  autoExpandIds: Set<string>;
} {
  const q = query.trim().toLowerCase();
  if (!q) {
    return { filtered: tree, autoExpandIds: new Set<string>() };
  }

  const autoExpandIds = new Set<string>();

  const filterNodes = (nodes: ResolvedTreeNode[]): ResolvedTreeNode[] => {
    const kept: ResolvedTreeNode[] = [];
    nodes.forEach((node) => {
      const selfMatches =
        node.name.toLowerCase().includes(q) ||
        (node.banglaName || '').toLowerCase().includes(q) ||
        node.slug.toLowerCase().includes(q);
      const matchedChildren = filterNodes(node.children);

      if (selfMatches || matchedChildren.length > 0) {
        if (matchedChildren.length > 0) {
          autoExpandIds.add(node.id);
        }
        kept.push({
          ...node,
          children: selfMatches && matchedChildren.length === 0 ? node.children : matchedChildren,
        });
      }
    });
    return kept;
  };

  return { filtered: filterNodes(tree), autoExpandIds };
}

/**
 * Storefront visibility helpers: filter out hidden main categories & hidden nested nodes.
 * Empty categories are hidden ONLY when `hideEmpty` is true (setting default OFF).
 */
export function getVisibleStorefrontCategories(
  categories: Category[],
  products?: Product[],
  hideEmpty = false
): Category[] {
  const hasProductsFilter = Boolean(hideEmpty) && Array.isArray(products);
  const publishedPool = hasProductsFilter
    ? products!.filter((p) => p && p.status !== 'draft' && p.status !== 'archived')
    : [];

  const filterChildren = (
    nodes: CategoryTreeNode[] | undefined,
    parentPath: string[]
  ): CategoryTreeNode[] =>
    (nodes || [])
      .filter((n) => !n.hidden)
      .map((n) => {
        const nextPath = [...parentPath, n.name];
        const visibleChildren = filterChildren(n.children, nextPath);
        return {
          ...n,
          children: visibleChildren,
        };
      })
      .filter((n) => {
        if (!hasProductsFilter) return true;
        if (publishedPool.length === 0) return false;
        const nodePath = [...parentPath, n.name];
        return publishedPool.some((p) => doesProductMatchNodePath(p, nodePath));
      });

  return sortCategoriesByOrder(categories)
    .filter((cat) => !cat.hidden)
    .filter((cat) => {
      if (!hasProductsFilter) return true;
      if (publishedPool.length === 0) return false;
      const key = normalizeNameKey(cat.name);
      return publishedPool.some(
        (p) =>
          normalizeNameKey(p.category) === key ||
          (Array.isArray(p.categories) && p.categories.some((c) => normalizeNameKey(c) === key))
      );
    })
    .map((cat) => {
      const visibleSubs = normalizeCategorySubcategories(cat)
        .filter((sub) => !sub.hidden)
        .map((sub) => {
          const visibleChildren = filterChildren(sub.children, [cat.name, sub.name]);
          return {
            ...sub,
            children: visibleChildren,
            subSubcategories: visibleChildren.map((c) => c.name),
          };
        })
        .filter((sub) => {
          if (!hasProductsFilter) return true;
          if (publishedPool.length === 0) return false;
          return publishedPool.some((p) => doesProductMatchNodePath(p, [cat.name, sub.name]));
        });
      return {
        ...cat,
        subcategories: visibleSubs,
      };
    });
}

/**
 * Suggest the best matching tree node for an orphan/mismatched product taxonomy item.
 */
export function suggestOrphanCategoryNode(
  orphan: TaxonomyOrphanItem,
  tree: ResolvedTreeNode[]
): ResolvedTreeNode | null {
  const flat = flattenTreeNodes(tree);
  if (flat.length === 0) return null;

  const lastMissing = orphan.missingLevels[orphan.missingLevels.length - 1]?.value || '';
  const needle = normalizeNameKey(lastMissing);
  const catNeedle = normalizeNameKey(orphan.product.category);

  if (needle && needle !== '—') {
    const partial = flat.find(
      (n) =>
        normalizeNameKey(n.name).includes(needle) ||
        needle.includes(normalizeNameKey(n.name)) ||
        normalizeNameKey(n.banglaName).includes(needle)
    );
    if (partial) return partial;
  }

  if (catNeedle) {
    const parentMatch = tree.find(
      (n) =>
        normalizeNameKey(n.name) === catNeedle ||
        normalizeNameKey(n.name).includes(catNeedle) ||
        catNeedle.includes(normalizeNameKey(n.name))
    );
    if (parentMatch) return parentMatch;
  }

  return flat[0] || null;
}

/**
 * Check if a slug already exists anywhere in the category tree (case-insensitive).
 */
export function hasDuplicateSlugInTree(
  tree: ResolvedTreeNode[],
  candidateSlug: string,
  excludeNodeId?: string
): boolean {
  const needle = normalizeNameKey(candidateSlug);
  if (!needle) return false;
  let found = false;
  const walk = (nodes: ResolvedTreeNode[]) => {
    for (const n of nodes) {
      if (n.id !== excludeNodeId && normalizeNameKey(n.slug) === needle) {
        found = true;
        return;
      }
      if (n.children.length > 0) {
        walk(n.children);
        if (found) return;
      }
    }
  };
  walk(tree);
  return found;
}

/**
 * Generate a unique slug across the tree by appending -2, -3, ... if needed.
 */
export function makeUniqueSlug(existingSlugs: Set<string>, baseSlug: string): string {
  const clean = normalizeNameKey(baseSlug) || 'category';
  if (!existingSlugs.has(clean)) {
    existingSlugs.add(clean);
    return clean;
  }
  let counter = 2;
  while (existingSlugs.has(`${clean}-${counter}`)) {
    counter += 1;
  }
  const unique = `${clean}-${counter}`;
  existingSlugs.add(unique);
  return unique;
}

function collectAllCategorySlugs(categories: Category[]): Set<string> {
  const slugs = new Set<string>();
  const walkNodes = (nodes?: CategoryTreeNode[]) => {
    (nodes || []).forEach((n) => {
      if (n.slug) slugs.add(normalizeNameKey(n.slug));
      if (n.children && n.children.length > 0) walkNodes(n.children);
    });
  };
  categories.forEach((cat) => {
    if (cat.slug) slugs.add(normalizeNameKey(cat.slug));
    walkNodes(toCategoryTreeNodes(cat));
  });
  return slugs;
}

/**
 * Toggle homepage-feature (`isFeatured`) on ANY node inside a root Category.
 */
export function toggleNodeFeaturedInCategory(
  rootCategory: Category,
  targetNodeId: string
): Category {
  if (targetNodeId === rootCategory.id) {
    return { ...rootCategory, isFeatured: !rootCategory.isFeatured };
  }

  const tier2 = toCategoryTreeNodes(rootCategory);

  const toggleRecursive = (nodes: CategoryTreeNode[]): CategoryTreeNode[] =>
    nodes.map((n) => {
      if (n.id === targetNodeId) {
        return { ...n, isFeatured: !n.isFeatured };
      }
      if (n.children && n.children.length > 0) {
        return { ...n, children: toggleRecursive(n.children) };
      }
      return n;
    });

  return applyNodesBackToCategory(rootCategory, toggleRecursive(tier2));
}

/**
 * Duplicate a node and its entire recursive subtree with fresh IDs and guaranteed-unique slugs.
 * Inserts the duplicate right after the source sibling.
 */
export function duplicateNodeSubtreeInCategories(
  categories: Category[],
  targetNodeId: string,
  copySuffix = 'Copy'
): { categories: Category[]; clonedId: string | null } {
  const existingSlugs = collectAllCategorySlugs(categories);
  const stamp = Date.now();
  let seq = 0;

  const cloneTreeNode = (node: CategoryTreeNode, isTopCopy: boolean): CategoryTreeNode => {
    seq += 1;
    const nextName = isTopCopy ? `${node.name} (${copySuffix})` : node.name;
    const baseSlug = isTopCopy
      ? `${node.slug || slugifyCategoryName(node.name)}-copy`
      : node.slug || slugifyCategoryName(node.name);
    return {
      ...node,
      id: `catnode-${stamp}-${seq}-${Math.random().toString(36).slice(2, 5)}`,
      name: nextName,
      slug: makeUniqueSlug(existingSlugs, baseSlug),
      children: (node.children || []).map((c) => cloneTreeNode(c, false)),
    };
  };

  // Case 1: Level 1 Main Category
  const sorted = sortCategoriesByOrder(categories);
  const rootIdx = sorted.findIndex((c) => c.id === targetNodeId);
  if (rootIdx !== -1) {
    const src = sorted[rootIdx];
    const clonedId = `cat-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
    const clonedTier2 = toCategoryTreeNodes(src).map((child) => cloneTreeNode(child, false));
    const clonedCat: Category = {
      ...src,
      id: clonedId,
      name: `${src.name} (${copySuffix})`,
      slug: makeUniqueSlug(existingSlugs, `${src.slug || slugifyCategoryName(src.name)}-copy`),
      itemCount: 0,
      subcategories: clonedTier2.map(syncSubCategoryItem),
    };
    const nextList = [...sorted];
    nextList.splice(rootIdx + 1, 0, clonedCat);
    return {
      categories: nextList.map((c, idx) => ({ ...c, priority: idx })),
      clonedId,
    };
  }

  // Case 2: Nested node (Level 2+)
  let clonedId: string | null = null;
  const insertCloneAfter = (nodes: CategoryTreeNode[]): CategoryTreeNode[] => {
    const next: CategoryTreeNode[] = [];
    for (const n of nodes) {
      if (n.id === targetNodeId) {
        next.push(n);
        const clone = cloneTreeNode(n, true);
        clonedId = clone.id;
        next.push(clone);
      } else if (n.children && n.children.length > 0) {
        next.push({ ...n, children: insertCloneAfter(n.children) });
      } else {
        next.push(n);
      }
    }
    return next;
  };

  const nextCategories = categories.map((cat) => {
    const tier2 = toCategoryTreeNodes(cat);
    const updated = insertCloneAfter(tier2);
    return clonedId ? applyNodesBackToCategory(cat, updated) : cat;
  });

  return { categories: nextCategories, clonedId };
}

/**
 * Move any node (Level 1 or nested) under a new parent node ID (or `null` to make it a Level 1 main category).
 * Automatically guards against moving a node into itself or into any of its own descendants.
 */
export function moveNodeInCategories(
  categories: Category[],
  nodeId: string,
  newParentId: string | null
): Category[] {
  if (nodeId === newParentId) return categories;

  const sorted = sortCategoriesByOrder(categories);

  const containsId = (nodes: CategoryTreeNode[], targetId: string): boolean => {
    for (const n of nodes) {
      if (n.id === targetId) return true;
      if (n.children && n.children.length > 0 && containsId(n.children, targetId)) return true;
    }
    return false;
  };

  // Extract the moving subtree as a CategoryTreeNode
  let extracted: CategoryTreeNode | null = null;
  let remainingCategories: Category[] = [];

  const rootMatch = sorted.find((c) => c.id === nodeId);
  if (rootMatch) {
    if (newParentId === null) return categories; // Already root
    const rootChildren = toCategoryTreeNodes(rootMatch);
    if (containsId(rootChildren, newParentId)) {
      // Prevent cycle: cannot move root into its own descendant
      return categories;
    }
    extracted = {
      id: rootMatch.id,
      name: rootMatch.name,
      banglaName: rootMatch.banglaName,
      slug: rootMatch.slug,
      icon: rootMatch.icon,
      featuredImage: rootMatch.featuredImage,
      displayStyle: rootMatch.displayStyle || 'box',
      hidden: Boolean(rootMatch.hidden),
      isFeatured: Boolean(rootMatch.isFeatured),
      children: rootChildren,
    };
    remainingCategories = sorted.filter((c) => c.id !== nodeId);
  } else {
    const extractRecursive = (nodes: CategoryTreeNode[]): CategoryTreeNode[] => {
      const next: CategoryTreeNode[] = [];
      for (const n of nodes) {
        if (n.id === nodeId) {
          extracted = n;
          continue;
        }
        if (n.children && n.children.length > 0) {
          next.push({ ...n, children: extractRecursive(n.children) });
        } else {
          next.push(n);
        }
      }
      return next;
    };

    remainingCategories = sorted.map((cat) => {
      const tier2 = toCategoryTreeNodes(cat);
      const beforeExtracted = extracted;
      const pruned = extractRecursive(tier2);
      return extracted && !beforeExtracted ? applyNodesBackToCategory(cat, pruned) : cat;
    });

    if (!extracted) return categories;
    if (newParentId && containsId((extracted as CategoryTreeNode).children || [], newParentId)) {
      // Prevent cycle
      return categories;
    }
  }

  if (!extracted) return categories;

  // Promote to Level 1 main category
  if (newParentId === null) {
    const promoted: Category = {
      id: extracted.id,
      name: extracted.name,
      banglaName: extracted.banglaName,
      slug: extracted.slug || slugifyCategoryName(extracted.name),
      icon: extracted.icon || 'FolderTree',
      itemCount: 0,
      featuredImage: extracted.featuredImage,
      displayStyle: extracted.displayStyle || 'box',
      hidden: Boolean(extracted.hidden),
      isFeatured: Boolean(extracted.isFeatured),
      subcategories: (extracted.children || []).map(syncSubCategoryItem),
      priority: remainingCategories.length,
    };
    return [...remainingCategories, promoted].map((c, idx) => ({ ...c, priority: idx }));
  }

  // Insert under newParentId
  let inserted = false;
  const insertUnderParent = (nodes: CategoryTreeNode[]): CategoryTreeNode[] =>
    nodes.map((n) => {
      if (n.id === newParentId) {
        inserted = true;
        return {
          ...n,
          children: [...(n.children || []), extracted!],
        };
      }
      if (n.children && n.children.length > 0) {
        return { ...n, children: insertUnderParent(n.children) };
      }
      return n;
    });

  const finalCategories = remainingCategories.map((cat) => {
    if (cat.id === newParentId) {
      inserted = true;
      const tier2 = toCategoryTreeNodes(cat);
      return applyNodesBackToCategory(cat, [...tier2, extracted!]);
    }
    const tier2 = toCategoryTreeNodes(cat);
    const updatedTier2 = insertUnderParent(tier2);
    return inserted ? applyNodesBackToCategory(cat, updatedTier2) : cat;
  });

  if (!inserted) return categories;
  return finalCategories.map((c, idx) => ({ ...c, priority: idx }));
}

/**
 * Bulk show or hide a set of node IDs across all categories and nested levels.
 */
export function setBulkNodesVisibility(
  categories: Category[],
  nodeIds: Set<string>,
  hidden: boolean
): Category[] {
  if (nodeIds.size === 0) return categories;

  const updateNodes = (nodes: CategoryTreeNode[]): CategoryTreeNode[] =>
    nodes.map((n) => ({
      ...n,
      hidden: nodeIds.has(n.id) ? hidden : Boolean(n.hidden),
      children: n.children && n.children.length > 0 ? updateNodes(n.children) : [],
    }));

  return categories.map((cat) => {
    const tier2 = toCategoryTreeNodes(cat);
    const nextTier2 = updateNodes(tier2);
    return {
      ...applyNodesBackToCategory(cat, nextTier2),
      hidden: nodeIds.has(cat.id) ? hidden : Boolean(cat.hidden),
    };
  });
}
