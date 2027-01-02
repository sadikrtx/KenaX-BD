import type { LucideIcon } from 'lucide-react';
import {
  Award,
  Bell,
  Bot,
  Boxes,
  Building2,
  Calculator,
  CheckCircle2,
  ClipboardList,
  FolderTree,
  Gauge,
  Gift,
  Globe,
  Handshake,
  Heart,
  Landmark,
  Layers,
  LayoutDashboard,
  LayoutTemplate,
  Mail,
  MessageCircle,
  MessageSquare,
  Package,
  Plug,
  QrCode,
  Radio,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Star,
  Target,
  TrendingUp,
  Trophy,
  Truck,
  Users,
  Users2,
  Wallet,
  Wrench,
  Zap,
} from 'lucide-react';
import type { AdminTab } from '../components/admin/AdminSidebar.tsx';
import type { GatedTabsSnapshot } from '../lib/integrationsApiClient.ts';
import type { UserRole } from '../types/index.ts';
import {
  filterPermittedGroups,
  type GatedAutomationKey,
  type SidebarSearchableItem,
  type SidebarSectionKey,
} from './adminSidebarNav.ts';
import { resolveSettingsAreaPermissions } from './settingsRelocation.ts';
import { toBanglaDigits } from './orderStatusMachine.ts';

export interface CanonicalTabDef extends SidebarSearchableItem {
  id: AdminTab;
  labelBn: string;
  labelEn: string;
  searchKeywords: string;
  icon: LucideIcon;
  requiredPermission: string;
  superAdminOnly?: boolean;
  gatedKey?: GatedAutomationKey;
}

export interface CanonicalSectionDef {
  key: SidebarSectionKey;
  titleBn: string;
  titleEn: string;
  icon: LucideIcon;
  items: Omit<CanonicalTabDef, 'label'>[];
}

export interface SearchableAdminTab extends CanonicalTabDef {
  sectionKey: SidebarSectionKey | 'pinned';
  sectionTitleBn: string;
  sectionTitleEn: string;
}

export interface SidebarRuntimeCounts {
  unseenOrdersCount: number;
  confirmedOrdersCount: number;
  incompleteOrdersCount: number;
  chatUnreadCount?: number;
  lowStockCount: number;
  liveCartsCount: number;
  liveWishlistsCount: number;
  unreadSmsCount: number;
}

export interface BuiltSidebarNavItem extends CanonicalTabDef {
  badge?: number | string;
  badgeColor?: string;
}

export interface BuiltSidebarNavGroup {
  key: SidebarSectionKey;
  title: string;
  titleBn: string;
  titleEn: string;
  icon: LucideIcon;
  items: BuiltSidebarNavItem[];
}

export const ADMIN_NAV_SECTION_DEFS: CanonicalSectionDef[] = [
  {
    key: 'core',
    titleBn: 'মূল প্যানেল',
    titleEn: 'CORE',
    icon: LayoutDashboard,
    items: [
      {
        id: 'overview',
        labelBn: 'ড্যাশবোর্ড',
        labelEn: 'Dashboard',
        searchKeywords: 'ড্যাশবোর্ড dashboard overview home হোম মূল ওভারভিউ',
        icon: LayoutDashboard,
        requiredPermission: 'reports.view',
      },
      {
        id: 'chat-bot',
        labelBn: 'ইনবক্স',
        labelEn: 'Inbox',
        searchKeywords: 'ইনবক্স চ্যাট মেসেজ chat inbox messages conversation',
        icon: MessageSquare,
        requiredPermission: 'chatbot.ai',
        gatedKey: 'chatBot',
      },
      {
        id: 'reports',
        labelBn: 'রিপোর্ট ও বিশ্লেষণ',
        labelEn: 'Report & Analytics',
        searchKeywords: 'রিপোর্ট অ্যানালিটিক্স বিশ্লেষণ report analytics sales chart পরিসংখ্যান',
        icon: TrendingUp,
        requiredPermission: 'reports.view',
      },
      {
        id: 'performance',
        labelBn: 'স্টাফ পারফরম্যান্স',
        labelEn: 'Staff Performance',
        searchKeywords: 'স্টাফ পারফরম্যান্স বেতন staff performance salary leaderboard team',
        icon: Trophy,
        requiredPermission: 'performance.view',
      },
      {
        id: 'my-dashboard',
        labelBn: 'আমার ড্যাশবোর্ড',
        labelEn: 'My Dashboard',
        searchKeywords: 'আমার ড্যাশবোর্ড my dashboard personal',
        icon: Gauge,
        requiredPermission: 'my_dashboard.view',
      },
      {
        id: 'accounting',
        labelBn: 'হিসাবখাতা',
        labelEn: 'Accounting',
        searchKeywords: 'অ্যাকাউন্টিং হিসাব খাতা হিসাবখাতা খরচ ব্যয় স্পেন্ড ইনকাম accounting finance ledger costs expenses spend income',
        icon: Landmark,
        requiredPermission: 'costs.view',
      },
    ],
  },
  {
    key: 'sales',
    titleBn: 'বিক্রয় ও অর্ডার',
    titleEn: 'SALES',
    icon: ShoppingCart,
    items: [
      {
        id: 'orders',
        labelBn: 'অর্ডারসমূহ',
        labelEn: 'Orders',
        searchKeywords: 'অর্ডার অর্ডারসমূহ orders pending all orders order management',
        icon: ShoppingCart,
        requiredPermission: 'orders.view',
      },
      {
        id: 'confirmed-orders',
        labelBn: 'কনফার্মড অর্ডার',
        labelEn: 'Confirmed Orders',
        searchKeywords: 'কনফার্মড অর্ডার নিশ্চিত অর্ডার confirmed orders',
        icon: CheckCircle2,
        requiredPermission: 'orders.view',
      },
      {
        id: 'incomplete-orders',
        labelBn: 'অসম্পূর্ণ অর্ডার',
        labelEn: 'Incomplete Orders',
        searchKeywords: 'অসম্পূর্ণ অর্ডার incomplete abandoned orders checkout',
        icon: ClipboardList,
        requiredPermission: 'orders.view',
      },
      {
        id: 'order-settings',
        labelBn: 'অর্ডার সেটিংস ও সুরক্ষা',
        labelEn: 'Order Settings & Protection',
        searchKeywords: 'অর্ডার সেটিংস ও সুরক্ষা সিকিউরিটি ফেক অর্ডার আইপি ব্যবস্থাপনা ব্লক order settings protection fake order guard ip management block security',
        icon: ShieldAlert,
        requiredPermission: 'orders.view',
      },
      {
        id: 'cart-activities',
        labelBn: 'কার্ট অ্যাক্টিভিটি',
        labelEn: 'Cart Activities',
        searchKeywords: 'কার্ট অ্যাক্টিভিটি cart activities live carts',
        icon: ShoppingBag,
        requiredPermission: 'orders.cart_activities',
      },
      {
        id: 'wishlist-activities',
        labelBn: 'উইশলিস্ট',
        labelEn: 'Wishlist Activities',
        searchKeywords: 'উইশলিস্ট অ্যাক্টিভিটি পছন্দ তালিকা wishlist activities',
        icon: Heart,
        requiredPermission: 'orders.wishlist_activities',
      },
      {
        id: 'payments-advance',
        labelBn: 'পেমেন্ট ও অগ্রিম',
        labelEn: 'Payments & Advance',
        searchKeywords:
          'পেমেন্ট ও অগ্রিম পেমেন্টসমূহ অগ্রিম পেমেন্ট টাকা ক্যাশ অন ডেলিভারি আদায় অ্যাডভান্স payments advance cod transactions delivery',
        icon: Wallet,
        requiredPermission: 'payments.view',
      },
    ],
  },
  {
    key: 'catalog',
    titleBn: 'পণ্য ও ক্যাটালগ',
    titleEn: 'CATALOG',
    icon: Package,
    items: [
      {
        id: 'products',
        labelBn: 'পণ্যসমূহ',
        labelEn: 'Products',
        searchKeywords: 'প্রোডাক্ট পণ্য পণ্যসমূহ products catalog items',
        icon: Package,
        requiredPermission: 'products.view',
      },
      {
        id: 'variants',
        labelBn: 'ভ্যারিয়েন্ট',
        labelEn: 'Variants',
        searchKeywords: 'ভ্যারিয়েন্ট কালার সাইজ variants color size',
        icon: Layers,
        requiredPermission: 'products.view',
      },
      {
        id: 'brands',
        labelBn: 'ব্র্যান্ড',
        labelEn: 'Brands',
        searchKeywords: 'ব্র্যান্ড brands',
        icon: Award,
        requiredPermission: 'products.view',
      },
      {
        id: 'price-calculator',
        labelBn: 'দাম ক্যালকুলেটর',
        labelEn: 'Price Calculator',
        searchKeywords: 'প্রাইস ক্যালকুলেটর দাম হিসাব price calculator profit lot cost',
        icon: Calculator,
        requiredPermission: 'products.view',
      },
      {
        id: 'categories',
        labelBn: 'ক্যাটাগরি',
        labelEn: 'Categories',
        searchKeywords: 'ক্যাটাগরি বিভাগ categories',
        icon: FolderTree,
        requiredPermission: 'categories.manage',
      },
      {
        id: 'inventory',
        labelBn: 'ইনভেন্টরি',
        labelEn: 'Inventory',
        searchKeywords: 'ইনভেন্টরি স্টক মজুদ inventory stock low stock',
        icon: Boxes,
        requiredPermission: 'inventory.view',
      },
      {
        id: 'offers-coupons',
        labelBn: 'অফার ও কুপন',
        labelEn: 'Offers & Coupons',
        searchKeywords:
          'অফার ও কুপন পপআপ ডিসকাউন্ট স্লাইড কুপন প্রোমো ক্রয় নোটিফিকেশন সেলস নোটিফিকেশন সেলস পপ offers coupons popup promo discount sales pop purchase notification',
        icon: Gift,
        requiredPermission: 'coupons.view',
      },
    ],
  },
  {
    key: 'marketing',
    titleBn: 'মার্কেটিং ও বিজ্ঞাপন',
    titleEn: 'MARKETING & ADS',
    icon: Target,
    items: [
      {
        id: 'facebook-ads',
        labelBn: 'Facebook অ্যাডস',
        labelEn: 'Facebook Ads',
        searchKeywords: 'ফেসবুক অ্যাডস পিক্সেল facebook ads meta pixel capi',
        icon: Target,
        requiredPermission: 'marketing.view',
      },
      {
        id: 'tiktok-ads',
        labelBn: 'TikTok অ্যাডস',
        labelEn: 'TikTok Ads',
        searchKeywords: 'টিকটক অ্যাডস tiktok ads events api',
        icon: Zap,
        requiredPermission: 'marketing.tiktok',
      },
      {
        id: 'google-ads',
        labelBn: 'Google অ্যাডস',
        labelEn: 'Google Ads',
        searchKeywords: 'গুগল অ্যাডস google ads ga4 analytics',
        icon: Globe,
        requiredPermission: 'marketing.view',
      },
      {
        id: 'landing-pages',
        labelBn: 'ল্যান্ডিং পেজ',
        labelEn: 'Landing Pages',
        searchKeywords: 'ল্যান্ডিং পেজ সেলস ফানেল landing pages funnel',
        icon: LayoutTemplate,
        requiredPermission: 'landing_pages.view',
      },
    ],
  },
  {
    key: 'suppliers',
    titleBn: 'সরবরাহকারী ও ডিলার',
    titleEn: 'SUPPLIERS & DEALERS',
    icon: Handshake,
    items: [
      {
        id: 'dropshipping',
        labelBn: 'সরবরাহকারী',
        labelEn: 'Suppliers',
        searchKeywords: 'সরবরাহকারী সাপ্লায়ার ড্রপশিপিং suppliers dropshipping',
        icon: Building2,
        requiredPermission: 'suppliers.view',
      },
      {
        id: 'dealers',
        labelBn: 'ডিলার ব্যবস্থাপনা',
        labelEn: 'Dealer Management',
        searchKeywords: 'ডিলার ব্যবস্থাপনা dealer management wholesale',
        icon: Handshake,
        requiredPermission: 'dealers.view',
      },
    ],
  },
  {
    key: 'customers',
    titleBn: 'গ্রাহক',
    titleEn: 'CUSTOMERS',
    icon: Users,
    items: [
      {
        id: 'customers',
        labelBn: 'গ্রাহকবৃন্দ',
        labelEn: 'Customers',
        searchKeywords: 'কাস্টমার গ্রাহক গ্রাহকবৃন্দ ক্রেতা customers customer management',
        icon: Users,
        requiredPermission: 'customers.view',
      },
      {
        id: 'reviews',
        labelBn: 'রিভিউ মডারেশন',
        labelEn: 'Reviews Moderation',
        searchKeywords: 'রিভিউ রেটিং মডারেশন reviews moderation ratings',
        icon: Star,
        requiredPermission: 'reviews.view',
      },
    ],
  },
  {
    key: 'logistics',
    titleBn: 'লজিস্টিকস ও কুরিয়ার',
    titleEn: 'LOGISTICS',
    icon: Truck,
    items: [
      {
        id: 'delivery',
        labelBn: 'ডেলিভারি ও কুরিয়ার',
        labelEn: 'Delivery & Couriers',
        searchKeywords: 'ডেলিভারি কুরিয়ার delivery couriers steadfast pathao redx',
        icon: Truck,
        requiredPermission: 'delivery.view',
      },
      {
        id: 'courier-khata',
        labelBn: 'কুরিয়ার খাতা',
        labelEn: 'Courier Khata',
        searchKeywords: 'কুরিয়ার খাতা সেটেলমেন্ট courier khata settlement cod parcel',
        icon: Wallet,
        requiredPermission: 'delivery.view',
      },
      {
        id: 'courier-fraud',
        labelBn: 'ফ্রড চেকার',
        labelEn: 'Courier Fraud Checker',
        searchKeywords: 'কুরিয়ার ফ্রড চেকার courier fraud checker ratio',
        icon: ShieldAlert,
        requiredPermission: 'delivery.view',
      },
    ],
  },
  {
    key: 'automation',
    titleBn: 'অটোমেশন',
    titleEn: 'AUTOMATION',
    icon: Zap,
    items: [
      {
        id: 'chat-bot-management',
        labelBn: 'বট ব্যবস্থাপনা',
        labelEn: 'Bot Management',
        searchKeywords: 'বট ব্যবস্থাপনা চ্যাটবট সেটিংস দরদাম রুল মেমরি জ্ঞান ভান্ডার উত্তর হয়নি বটের অর্ডার bot management chatbot settings',
        icon: Bot,
        requiredPermission: 'chatbot.ai',
        gatedKey: 'chatBot',
      },
      {
        id: 'telegram-bot',
        labelBn: 'Telegram বট',
        labelEn: 'Telegram Bot',
        searchKeywords: 'টেলিগ্রাম বট telegram bot',
        icon: Send,
        requiredPermission: 'telegram.view',
        gatedKey: 'telegram',
      },
      {
        id: 'sms-gateway',
        labelBn: 'এসএমএস ও অ্যালার্ট',
        labelEn: 'SMS Gateway & Alerts',
        searchKeywords: 'এসএমএস গেটওয়ে অ্যালার্ট sms gateway alerts',
        icon: Radio,
        requiredPermission: 'chatbot.sms',
        gatedKey: 'sms',
      },
      {
        id: 'gmail-alerts',
        labelBn: 'Gmail অ্যালার্ট',
        labelEn: 'Gmail Alerts & Templates',
        searchKeywords: 'জিমেইল ইমেইল অ্যালার্ট gmail email alerts templates',
        icon: Mail,
        requiredPermission: 'chatbot.email',
        gatedKey: 'gmail',
      },
    ],
  },
  {
    key: 'staff',
    titleBn: 'স্টাফ ও অ্যাক্সেস',
    titleEn: 'STAFF & RBAC',
    icon: Shield,
    items: [
      {
        id: 'staff',
        labelBn: 'স্টাফ ব্যবস্থাপনা',
        labelEn: 'Staff Management',
        searchKeywords: 'স্টাফ কর্মী ম্যানেজমেন্ট staff management users team',
        icon: Users2,
        requiredPermission: 'staff.view',
      },
      {
        id: 'roles',
        labelBn: 'রোল ও পারমিশন',
        labelEn: 'Roles & Permissions',
        searchKeywords: 'রোল পারমিশন অনুমতি roles permissions rbac',
        icon: Shield,
        requiredPermission: 'roles.view',
      },
    ],
  },
  {
    key: 'system',
    titleBn: 'সিস্টেম',
    titleEn: 'SYSTEM',
    icon: SlidersHorizontal,
    items: [
      {
        id: 'integration-settings',
        labelBn: 'ইন্টিগ্রেশন',
        labelEn: 'Integrations',
        searchKeywords: 'ইন্টিগ্রেশন এপিআই integration api hub keys',
        icon: Plug,
        requiredPermission: 'settings.view',
        superAdminOnly: true,
      },
      {
        id: 'payment-gateways',
        labelBn: 'পেমেন্ট গেটওয়ে',
        labelEn: 'Payment Gateways',
        searchKeywords: 'পেমেন্ট গেটওয়ে বিকাশ নগদ payment gateways bkash nagad',
        icon: QrCode,
        requiredPermission: 'payments.gateways',
      },
      {
        id: 'muse-permissions',
        labelBn: 'Muse পারমিশন',
        labelEn: 'Muse Permission',
        searchKeywords: 'মিউজ পারমিশন muse permission ai',
        icon: ShieldCheck,
        requiredPermission: 'settings.view',
        superAdminOnly: true,
      },
      {
        id: 'alert-center',
        labelBn: 'অ্যালার্ট সেন্টার',
        labelEn: 'Alert Center',
        searchKeywords: 'অ্যালার্ট সেন্টার সতর্কতা alert center notifications',
        icon: Bell,
        requiredPermission: 'settings.view',
        superAdminOnly: true,
      },
      {
        id: 'system-maintenance',
        labelBn: 'মেইনটেনেন্স',
        labelEn: 'System Maintenance',
        searchKeywords: 'সিস্টেম মেইনটেনেন্স রক্ষণাবেক্ষণ system maintenance backup',
        icon: Wrench,
        requiredPermission: 'settings.view',
        superAdminOnly: true,
      },
      {
        id: 'logs',
        labelBn: 'অ্যাক্টিভিটি লগ',
        labelEn: 'Activity Logs',
        searchKeywords: 'অ্যাক্টিভিটি লগস লগ activity logs audit history',
        icon: ClipboardList,
        requiredPermission: 'logs.view',
      },
    ],
  },
];

export const ADMIN_SETTINGS_TAB_DEF: Omit<CanonicalTabDef, 'label'> = {
  id: 'settings',
  labelBn: 'সেটিংস',
  labelEn: 'Settings',
  searchKeywords:
    'সেটিংস settings store profile design config কনফিগারেশন এসইও মেটা ট্যাগ seo meta tags sitemap পলিসি নীতিমালা প্রাইভেসি রিটার্ন privacy store policies terms',
  icon: Settings,
  requiredPermission: 'settings.view',
};

function getBadgeForItem(
  tabId: AdminTab,
  isBn: boolean,
  counts: SidebarRuntimeCounts
): { badge?: number | string; badgeColor?: string } {
  // Solid rose pill badges for live Orders count (and Chat unread count when provided)
  if (tabId === 'orders') {
    return {
      badge:
        counts.unseenOrdersCount > 0
          ? isBn
            ? toBanglaDigits(counts.unseenOrdersCount)
            : counts.unseenOrdersCount
          : undefined,
      badgeColor: 'bg-[#B23A55] text-white',
    };
  }
  if (tabId === 'chat-bot' && (counts.chatUnreadCount ?? 0) > 0) {
    const n = counts.chatUnreadCount!;
    return {
      badge: isBn ? toBanglaDigits(n) : n,
      badgeColor: 'bg-[#B23A55] text-white',
    };
  }
  return {};
}

/**
 * Builds the exact Sidebar navigation groups from the single canonical catalog.
 */
export function buildSidebarNavGroups(params: {
  isBn: boolean;
  gatedTabs: GatedTabsSnapshot['gatedTabs'];
  counts: SidebarRuntimeCounts;
  currentRole?: UserRole;
}): BuiltSidebarNavGroup[] {
  const { isBn, gatedTabs, counts, currentRole } = params;
  const isSuperAdmin = currentRole === 'super_admin';
  return ADMIN_NAV_SECTION_DEFS.map((section) => {
    const visibleSectionItems = section.items
      .filter((item) => isSuperAdmin || !item.gatedKey || gatedTabs[item.gatedKey] !== false)
      .map((item) => {
        const badgeInfo = getBadgeForItem(item.id, isBn, counts);
        return {
          ...item,
          label: isBn ? item.labelBn : item.labelEn,
          ...badgeInfo,
        };
      });

    return {
      key: section.key,
      title: isBn ? section.titleBn : section.titleEn,
      titleBn: section.titleBn,
      titleEn: section.titleEn,
      icon: section.icon,
      items: visibleSectionItems,
    };
  });
}

/**
 * Returns every admin tab the current role/staff is permitted to see (including pinned Settings & gated Automation tabs).
 * Permission enforcement happens strictly here BEFORE any Global Search matching.
 */
export function getPermittedSearchableTabs(
  currentRole: UserRole,
  staffPermissions: string[],
  gatedTabs?: Partial<Record<GatedAutomationKey, boolean>>,
  isBn = true
): SearchableAdminTab[] {
  const catalogWithLabels = ADMIN_NAV_SECTION_DEFS.map((sec) => ({
    key: sec.key,
    titleBn: sec.titleBn,
    titleEn: sec.titleEn,
    items: sec.items.map((it) => ({
      ...it,
      label: isBn ? it.labelBn : it.labelEn,
    })),
  }));

  const permittedGroups = filterPermittedGroups(
    catalogWithLabels,
    currentRole,
    staffPermissions,
    gatedTabs
  );

  const tabs: SearchableAdminTab[] = [];
  for (const group of permittedGroups) {
    for (const item of group.visibleItems) {
      tabs.push({
        ...(item as CanonicalTabDef),
        sectionKey: group.key,
        sectionTitleBn: group.titleBn,
        sectionTitleEn: group.titleEn,
      });
    }
  }

  const canViewSettings =
    (!ADMIN_SETTINGS_TAB_DEF.superAdminOnly || currentRole === 'super_admin') &&
    resolveSettingsAreaPermissions(currentRole, staffPermissions).canViewSettingsTab;

  if (canViewSettings) {
    tabs.push({
      ...ADMIN_SETTINGS_TAB_DEF,
      label: isBn ? ADMIN_SETTINGS_TAB_DEF.labelBn : ADMIN_SETTINGS_TAB_DEF.labelEn,
      sectionKey: 'pinned',
      sectionTitleBn: 'মূল সেটিংস',
      sectionTitleEn: 'Settings',
    });
  }

  return tabs;
}
