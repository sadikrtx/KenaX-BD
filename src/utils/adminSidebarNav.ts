import type { UserRole } from '../types/index.ts';
import { hasPermission } from '../lib/permissions.ts';
import type { AdminTab } from '../components/admin/AdminSidebar.tsx';
import {
  MERGED_ORDER_SECURITY_TAB_ID,
  isMergedOrderSecurityTab,
  resolveOrderSecurityPermissions,
} from './orderSecurityHub.ts';
import {
  SETTINGS_MAIN_TAB_ID,
  isRelocatedSettingsTab,
} from './settingsRelocation.ts';
import {
  ACCOUNTING_MAIN_TAB_ID,
  isLegacyCostsTab,
  resolveAccountingAccess,
} from './accountingMerge.ts';
import {
  MERGED_OFFERS_COUPONS_TAB_ID,
  isMergedOffersCouponsTab,
  resolveOffersCouponsPermissions,
} from './offersCouponsHub.ts';
import {
  MERGED_PAYMENTS_ADVANCE_TAB_ID,
  isMergedPaymentsAdvanceTab,
  resolvePaymentsAdvancePermissions,
} from './paymentsAdvanceHub.ts';

export type SidebarSectionKey =
  | 'core'
  | 'sales'
  | 'catalog'
  | 'marketing'
  | 'suppliers'
  | 'customers'
  | 'logistics'
  | 'automation'
  | 'staff'
  | 'system';

export type GatedAutomationKey = 'chatBot' | 'whatsapp' | 'telegram' | 'sms' | 'gmail';

export interface SidebarSearchableItem {
  id: AdminTab;
  label: string;
  labelBn?: string;
  labelEn?: string;
  searchKeywords?: string;
  requiredPermission: string;
  superAdminOnly?: boolean;
  gatedKey?: GatedAutomationKey;
}

export interface SidebarSearchableGroup<TItem extends SidebarSearchableItem = SidebarSearchableItem> {
  key: SidebarSectionKey;
  title: string;
  searchKeywords?: string;
  items: TItem[];
}

export const SIDEBAR_OPEN_SECTION_STORAGE_KEY = 'kenax_admin_sidebar_open_section';
export const SIDEBAR_OPEN_SECTIONS_STORAGE_KEY = 'kenax_admin_sidebar_open_sections_v2';

/**
 * First-visit default-open groups: মূল প্যানেল ('core') and বিক্রয় ও অর্ডার ('sales').
 * Every other group starts closed until the user opens it or navigates to a tab inside it.
 */
export const DEFAULT_OPEN_SIDEBAR_SECTIONS: ReadonlyArray<SidebarSectionKey> = ['core', 'sales'];

/**
 * Builds a per-user localStorage key so each staff user's sidebar expand/collapse choices are remembered independently.
 */
export function buildSidebarOpenSectionsStorageKey(userScope?: string | null): string {
  const cleanScope = String(userScope || 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9@._-]+/g, '_');
  return `${SIDEBAR_OPEN_SECTIONS_STORAGE_KEY}:${cleanScope || 'default'}`;
}

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

/**
 * Checks whether a tab belongs to a specific nav item (preserving existing sub-tab mappings).
 */
export function isSidebarItemActive(itemId: AdminTab, currentTab: AdminTab): boolean {
  if (currentTab === itemId) return true;
  if (itemId === MERGED_ORDER_SECURITY_TAB_ID && isMergedOrderSecurityTab(currentTab)) {
    return true;
  }
  if (itemId === SETTINGS_MAIN_TAB_ID && isRelocatedSettingsTab(currentTab)) {
    return true;
  }
  if (itemId === ACCOUNTING_MAIN_TAB_ID && isLegacyCostsTab(currentTab)) {
    return true;
  }
  if (itemId === MERGED_OFFERS_COUPONS_TAB_ID && isMergedOffersCouponsTab(currentTab)) {
    return true;
  }
  if (itemId === MERGED_PAYMENTS_ADVANCE_TAB_ID && isMergedPaymentsAdvanceTab(currentTab)) {
    return true;
  }
  if (
    itemId === 'products' &&
    (currentTab === 'product-edit' || currentTab === 'product-performance')
  ) {
    return true;
  }
  if (itemId === 'brands' && currentTab === 'brand-performance') {
    return true;
  }
  if (itemId === 'customers' && currentTab === 'customer-performance') {
    return true;
  }
  return false;
}

/**
 * Finds the section key containing the given active tab.
 * Returns null if the tab is outside the collapsible sections (e.g. pinned 'settings').
 */
export function findSectionKeyForTab<TItem extends SidebarSearchableItem>(
  groups: SidebarSearchableGroup<TItem>[],
  currentTab: AdminTab
): SidebarSectionKey | null {
  for (const group of groups) {
    if (group.items.some((item) => isSidebarItemActive(item.id, currentTab))) {
      return group.key;
    }
  }
  if (isMergedOrderSecurityTab(currentTab)) return 'sales';
  if (isMergedPaymentsAdvanceTab(currentTab)) return 'sales';
  if (isLegacyCostsTab(currentTab)) return 'core';
  if (isMergedOffersCouponsTab(currentTab)) return 'catalog';
  if (currentTab === 'advertiser') return 'marketing';
  if (currentTab === 'product-edit' || currentTab === 'product-performance' || currentTab === 'brand-performance') {
    return 'catalog';
  }
  if (currentTab === 'customer-performance') return 'customers';
  return null;
}

/**
 * Resolves the initial open section key:
 * - Active tab's section ALWAYS wins when currentTab belongs to a section.
 * - Otherwise (e.g. currentTab === 'settings'), uses persisted manually opened section from storage,
 *   or falls back to the first visible section ('core').
 */
export function resolveInitialOpenSection<TItem extends SidebarSearchableItem>(
  groups: SidebarSearchableGroup<TItem>[],
  currentTab: AdminTab,
  savedSectionKey?: string | null
): SidebarSectionKey | null {
  const activeKey = findSectionKeyForTab(groups, currentTab);
  if (activeKey) return activeKey;

  if (savedSectionKey === '') {
    return null;
  }
  if (savedSectionKey && groups.some((g) => g.key === savedSectionKey)) {
    return savedSectionKey as SidebarSectionKey;
  }
  return groups[0]?.key ?? null;
}

/**
 * Parses a persisted JSON array of independently open sidebar section keys.
 * Returns null if no valid persisted multi-section array exists yet.
 * An explicit empty array "[]" is valid (means the owner collapsed every group).
 */
export function parseSavedOpenSections(
  rawSaved: string | null | undefined,
  validKeys: ReadonlyArray<SidebarSectionKey>
): SidebarSectionKey[] | null {
  if (typeof rawSaved !== 'string' || !rawSaved.trim()) return null;
  try {
    const parsed = JSON.parse(rawSaved);
    if (!Array.isArray(parsed)) return null;
    const validSet = new Set<string>(validKeys);
    const deduped: SidebarSectionKey[] = [];
    for (const entry of parsed) {
      if (typeof entry === 'string' && validSet.has(entry) && !deduped.includes(entry as SidebarSectionKey)) {
        deduped.push(entry as SidebarSectionKey);
      }
    }
    return deduped;
  } catch {
    return null;
  }
}

/**
 * Ensures the active tab's section is included in the open list so the active tab is visible.
 * Returns both the resulting list and whether a previously closed group had to be opened.
 */
export function ensureActiveSectionOpen<TItem extends SidebarSearchableItem>(
  groups: SidebarSearchableGroup<TItem>[],
  currentTab: AdminTab,
  openSections: ReadonlyArray<SidebarSectionKey>
): { openSections: SidebarSectionKey[]; didAutoOpen: boolean } {
  const activeKey = findSectionKeyForTab(groups, currentTab);
  if (activeKey && groups.some((g) => g.key === activeKey) && !openSections.includes(activeKey)) {
    return {
      openSections: [...openSections, activeKey],
      didAutoOpen: true,
    };
  }
  return {
    openSections: [...openSections],
    didAutoOpen: false,
  };
}

/**
 * Resolves the initial list of independently open sidebar groups:
 * - If the user has persisted state, restores it verbatim (defaults never override saved user choices).
 * - If the user has NO saved state yet (first visit), opens মূল প্যানেল ('core') and বিক্রয় ও অর্ডার ('sales')
 *   by default, with every other group closed.
 * - In both cases, if the currently active tab lives inside a closed group (e.g. direct link), that group
 *   opens automatically so the active tab is visible in the sidebar.
 */
export function resolveInitialOpenSectionsWithMeta<TItem extends SidebarSearchableItem>(
  groups: SidebarSearchableGroup<TItem>[],
  currentTab: AdminTab,
  savedMultiRaw?: string | null
): { openSections: SidebarSectionKey[]; didAutoOpenActive: boolean } {
  const validKeys = groups.map((g) => g.key);
  const validSet = new Set<SidebarSectionKey>(validKeys);
  const parsedMulti = parseSavedOpenSections(savedMultiRaw, validKeys);

  const baseOpen: SidebarSectionKey[] =
    parsedMulti !== null
      ? parsedMulti
      : DEFAULT_OPEN_SIDEBAR_SECTIONS.filter((k) => validSet.has(k));

  const ensured = ensureActiveSectionOpen(groups, currentTab, baseOpen);
  return {
    openSections: ensured.openSections,
    didAutoOpenActive: ensured.didAutoOpen,
  };
}

export function resolveInitialOpenSections<TItem extends SidebarSearchableItem>(
  groups: SidebarSearchableGroup<TItem>[],
  currentTab: AdminTab,
  savedMultiRaw?: string | null,
  _legacySavedSingle?: string | null
): SidebarSectionKey[] {
  return resolveInitialOpenSectionsWithMeta(groups, currentTab, savedMultiRaw).openSections;
}

/**
 * Toggles a single sidebar section independently without closing or affecting any other group.
 */
export function toggleOpenSection(
  currentOpen: ReadonlyArray<SidebarSectionKey>,
  sectionKey: SidebarSectionKey
): SidebarSectionKey[] {
  if (currentOpen.includes(sectionKey)) {
    return currentOpen.filter((k) => k !== sectionKey);
  }
  return [...currentOpen, sectionKey];
}

/**
 * Permission + gated integration filter (identical rules to AdminSidebar):
 * Always runs BEFORE search so unauthorized or disabled gated items NEVER leak into search results.
 */
export function filterPermittedGroups<
  TGroup extends { items: SidebarSearchableItem[] },
>(
  groups: TGroup[],
  currentRole: UserRole,
  staffPermissions: string[],
  gatedTabs?: Partial<Record<GatedAutomationKey, boolean>>
): Array<TGroup & { visibleItems: TGroup['items'] }> {
  return groups
    .map((group) => {
      const visibleItems = group.items.filter((item) => {
        if (currentRole !== 'super_admin' && item.gatedKey && gatedTabs && gatedTabs[item.gatedKey] === false) {
          return false;
        }
        if (item.id === MERGED_ORDER_SECURITY_TAB_ID) {
          return resolveOrderSecurityPermissions(currentRole, staffPermissions).canViewMergedTab;
        }
        if (item.id === ACCOUNTING_MAIN_TAB_ID) {
          return resolveAccountingAccess(currentRole, staffPermissions).canViewTab;
        }
        if (item.id === MERGED_OFFERS_COUPONS_TAB_ID) {
          return resolveOffersCouponsPermissions(currentRole, staffPermissions).canViewMergedTab;
        }
        if (item.id === MERGED_PAYMENTS_ADVANCE_TAB_ID) {
          return resolvePaymentsAdvancePermissions(currentRole, staffPermissions).canViewMergedTab;
        }
        if (item.superAdminOnly && currentRole !== 'super_admin') return false;
        return hasPermission(currentRole, staffPermissions, item.requiredPermission);
      }) as TGroup['items'];
      return {
        ...group,
        visibleItems,
      };
    })
    .filter((group) => group.visibleItems.length > 0);
}

/**
 * Normalizes a Bangla/English search string (Unicode NFC, Bangla digits -> ASCII digits, lowercase, trimmed).
 */
export function normalizeSearchText(value: string): string {
  return String(value || '')
    .normalize('NFC')
    .replace(/[০-৯]/g, (ch) => BN_TO_EN_DIGITS[ch] || ch)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Bounded Optimal String Alignment (Damerau-Levenshtein) distance between two normalized strings.
 * Treats adjacent character transpositions (e.g. "coureir" vs "courier") as distance 1.
 */
function boundedDamerauDistance(aRaw: string, bRaw: string, maxDist: number): number {
  const a = Array.from(aRaw);
  const b = Array.from(bRaw);
  const lenA = a.length;
  const lenB = b.length;

  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  const dp: number[][] = Array.from({ length: lenA + 1 }, () =>
    new Array<number>(lenB + 1).fill(0)
  );
  for (let i = 0; i <= lenA; i++) dp[i][0] = i;
  for (let j = 0; j <= lenB; j++) dp[0][j] = j;

  for (let i = 1; i <= lenA; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist && i < lenA - 1) {
      // Early pruning still preserves accuracy outside immediate transposition lookahead
    }
  }
  return dp[lenA][lenB];
}

function scoreSingleTokenAgainstField(
  token: string,
  fieldNormalized: string,
  words: string[]
): number {
  if (!fieldNormalized) return 0;
  if (fieldNormalized === token) return 120;
  if (fieldNormalized.startsWith(token)) return 95;
  for (const w of words) {
    if (w === token) return 90;
    if (w.startsWith(token)) return 75;
  }
  if (fieldNormalized.includes(token)) return 60;

  // Forgiving typo tolerance for tokens >= 4 characters (prevents noisy 2-3 letter false positives)
  const tokLen = Array.from(token).length;
  if (tokLen >= 4) {
    const maxDist = tokLen >= 7 ? 2 : 1;
    let bestFuzzyScore = 0;
    for (const word of words) {
      const wordChars = Array.from(word);
      if (wordChars.length < 3) continue;

      // Full-word fuzzy comparison
      const fullDist = boundedDamerauDistance(token, word, maxDist);
      if (fullDist <= maxDist) {
        const s = fullDist === 1 ? 36 : 24;
        if (s > bestFuzzyScore) bestFuzzyScore = s;
      }

      // Prefix-window fuzzy comparison (e.g. "dashbor" -> "dashboard", "seting" -> "settings")
      if (wordChars.length > tokLen) {
        const prefixSlice = wordChars.slice(0, Math.min(wordChars.length, tokLen + 1)).join('');
        const prefixDist = boundedDamerauDistance(token, prefixSlice, 1);
        if (prefixDist <= 1 && 30 > bestFuzzyScore) {
          bestFuzzyScore = 30;
        }
      }
    }
    if (bestFuzzyScore > 0) return bestFuzzyScore;
  }

  return 0;
}

/**
 * Shared smart matcher across Bangla labels, English labels, and keywords.
 * Returns a positive relevance score if EVERY query token matches at least one candidate field,
 * or 0 if no match.
 */
export function scoreSearchTextMatch(
  candidateStrings: Array<string | undefined | null>,
  rawQuery: string
): number {
  const q = normalizeSearchText(rawQuery);
  if (!q) return 0;

  const cleanCandidates = candidateStrings
    .map((c) => normalizeSearchText(c || ''))
    .filter(Boolean);
  if (cleanCandidates.length === 0) return 0;

  // Whole-phrase match boost
  let wholePhraseBonus = 0;
  for (let idx = 0; idx < cleanCandidates.length; idx++) {
    const field = cleanCandidates[idx];
    const weight = idx <= 1 ? 1.15 : 1; // Primary labels rank above secondary keywords
    if (field === q) wholePhraseBonus = Math.max(wholePhraseBonus, Math.round(60 * weight));
    else if (field.startsWith(q)) wholePhraseBonus = Math.max(wholePhraseBonus, Math.round(35 * weight));
    else if (field.includes(q)) wholePhraseBonus = Math.max(wholePhraseBonus, Math.round(18 * weight));
  }

  const tokens = q.split(' ').filter(Boolean);
  if (tokens.length === 0) return 0;

  const candidateWords = cleanCandidates.map((field) =>
    field.split(/[\s\-_/,&·]+/).filter(Boolean)
  );

  let tokenSum = 0;
  for (const token of tokens) {
    let bestTokenScore = 0;
    for (let idx = 0; idx < cleanCandidates.length; idx++) {
      const s = scoreSingleTokenAgainstField(
        token,
        cleanCandidates[idx],
        candidateWords[idx]
      );
      if (s > 0) {
        const weighted = idx <= 1 ? Math.round(s * 1.1) : s;
        if (weighted > bestTokenScore) bestTokenScore = weighted;
      }
    }
    if (bestTokenScore === 0) {
      return 0;
    }
    tokenSum += bestTokenScore;
  }

  return Math.round(tokenSum / tokens.length) + wholePhraseBonus;
}

/**
 * Scores a single sidebar / global-search tab item against a query across BOTH Bangla and English names.
 */
export function scoreSidebarItemMatch(
  item: SidebarSearchableItem,
  rawQuery: string
): number {
  const q = normalizeSearchText(rawQuery);
  if (!q) return 1;
  return scoreSearchTextMatch(
    [
      item.labelBn,
      item.labelEn,
      item.label,
      item.searchKeywords,
      item.id.replace(/-/g, ' '),
    ],
    q
  );
}

/**
 * Matches a single menu item (in Bangla or English, partial or forgiving typo) against a query.
 * Used identically by AdminSidebar menu search AND AdminHeader Global Search.
 */
export function doesSidebarItemMatchQuery(
  item: SidebarSearchableItem,
  query: string
): boolean {
  if (!normalizeSearchText(query)) return true;
  return scoreSidebarItemMatch(item, query) > 0;
}

/**
 * Filters already-permission-filtered groups by live menu search query.
 * NEVER bypasses permission filtering.
 */
export function filterSidebarGroupsBySearch<
  TGroup extends { visibleItems: SidebarSearchableItem[] },
>(
  permittedGroups: TGroup[],
  rawQuery: string
): {
  isSearching: boolean;
  filteredGroups: TGroup[];
  matchCount: number;
} {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return {
      isSearching: false,
      filteredGroups: permittedGroups,
      matchCount: permittedGroups.reduce((acc, g) => acc + g.visibleItems.length, 0),
    };
  }

  const filteredGroups: TGroup[] = [];
  let matchCount = 0;

  for (const group of permittedGroups) {
    const matchedItems = group.visibleItems.filter((item) =>
      doesSidebarItemMatchQuery(item, trimmed)
    ) as TGroup['visibleItems'];
    if (matchedItems.length > 0) {
      filteredGroups.push({
        ...group,
        visibleItems: matchedItems,
      });
      matchCount += matchedItems.length;
    }
  }

  return {
    isSearching: true,
    filteredGroups,
    matchCount,
  };
}
