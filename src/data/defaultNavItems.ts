import type { NavItem } from '../types/index.ts';

export const DEFAULT_NAV_ITEMS: NavItem[] = [
  { id: 'nav-home', label: 'হোম', banglaLabel: 'হোম', targetView: 'home', priority: 1, enabled: true },
  { id: 'nav-shop', label: 'শপ', banglaLabel: 'শপ', targetView: 'shop', priority: 2, enabled: true },
  {
    id: 'nav-flash-sale',
    label: 'ফ্ল্যাশ সেল',
    banglaLabel: 'ফ্ল্যাশ সেল',
    targetView: 'tag:Flash Sale',
    priority: 3,
    isHot: true,
    badgeText: 'HOT',
    badgeColor: 'bg-red-500',
    enabled: true,
  },
  {
    id: 'nav-trending',
    label: 'ট্রেন্ডিং',
    banglaLabel: 'ট্রেন্ডিং',
    targetView: 'tag:Trending',
    priority: 4,
    isHot: false,
    badgeText: 'TRENDING',
    badgeColor: 'bg-amber-500',
    enabled: true,
  },
  { id: 'nav-new-arrivals', label: 'নতুন কালেকশন', banglaLabel: 'নতুন কালেকশন', targetView: 'tag:New Arrivals', priority: 5, enabled: true },
  { id: 'nav-deals', label: 'হট ডিল', banglaLabel: 'হট ডিল', targetView: 'tag:Deals', priority: 6, enabled: true },
  { id: 'nav-bestsellers', label: 'বেস্ট সেলার', banglaLabel: 'বেস্ট সেলার', targetView: 'tag:Best Sellers', priority: 7, enabled: true },
];

export function getEffectiveNavItems(customNavItems?: NavItem[]): NavItem[] {
  if (customNavItems && Array.isArray(customNavItems) && customNavItems.length > 0) {
    return [...customNavItems].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
  }
  return [...DEFAULT_NAV_ITEMS].sort((a, b) => a.priority - b.priority);
}


