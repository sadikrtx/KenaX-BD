import type { CustomRolePermissionDef, RoleDefinition, UserRole } from '../types/index.ts';

export interface PermissionDefinition {
  id: string;
  name: string;
  nameBn?: string;
  description: string;
  module: string;
  areaGroupId?: string;
  isCustom?: boolean;
}

export const ALL_PERMISSIONS: PermissionDefinition[] = [
  // --- WHATSAPP AUTOMATION & LIVE INBOX (Granular RBAC) ---
  {
    id: 'whatsapp.inbox',
    name: 'WhatsApp Live Inbox & Chats',
    nameBn: 'হোয়াটসঅ্যাপ লাইভ ইনবক্স ও চ্যাট হিস্ট্রি',
    description: 'Access WhatsApp live inbox, view customer conversation history, and monitor unread messages',
    module: 'WhatsApp',
  },
  {
    id: 'whatsapp.reply',
    name: 'WhatsApp Direct Replies & Media',
    nameBn: 'হোয়াটসঅ্যাপ রিপ্লাই ও মিডিয়া পাঠানো',
    description: 'Send direct text replies, images, videos, audio notes, and instant responses to customers',
    module: 'WhatsApp',
  },
  {
    id: 'whatsapp.templates',
    name: 'WhatsApp Message Templates',
    nameBn: 'হোয়াটসঅ্যাপ মেসেজ টেমপ্লেটস কনফিগারেশন',
    description: 'Configure automated order notifications, status alert templates & event messaging rules',
    module: 'WhatsApp',
  },
  {
    id: 'whatsapp.settings',
    name: 'WhatsApp API & Webhook Settings',
    nameBn: 'হোয়াটসঅ্যাপ ক্লাউড এপিআই ও ওয়েবহুক সেটিংস',
    description: 'Manage Meta Cloud API token, Phone Number ID, Webhook verification secret & API credentials',
    module: 'WhatsApp',
  },

  // --- AI STORE CHATBOT & RULE MATRIX ---
  {
    id: 'chatbot.ai',
    name: 'AI Store Chatbot Access',
    nameBn: 'স্টোর চ্যাটবট অ্যাক্সেস',
    description: 'Configure AI shopping assistant, persona prompt, ordering features & welcome message',
    module: 'Chatbot',
  },
  {
    id: 'chatbot.rules',
    name: 'Chatbot Rule Matrix & Actions',
    nameBn: 'চ্যাটবট রুল ম্যাট্রিক্স ও অ্যাকশন লজিক',
    description: 'Add, edit, prioritize and configure rule-based triggers, keywords, auto-replies & action functions',
    module: 'Chatbot',
  },
  {
    id: 'chatbot.email',
    name: 'Gmail & Email Alerts Access',
    nameBn: 'জিমেইল ও ইমেইল অ্যালার্ট অ্যাক্সেস',
    description: 'Access email notification templates, Gmail SMTP settings, email logs & automated mailers',
    module: 'Automation',
  },

  // --- MARKETING & ADVERTISER (Meta Pixel, TikTok, Google Ads, ROAS) ---
  { id: 'marketing.view', name: 'View Advertiser & Pixel Hub', nameBn: 'অ্যাডভার্টাইজার ও পিক্সেল হাব দেখা', description: 'Access advertising dashboard, UTM generator & campaign ROAS tracker', module: 'Marketing' },
  { id: 'marketing.manage', name: 'Manage Ad Pixels & CAPI', nameBn: 'পিক্সেল ও CAPI কনফিগারেশন নিয়ন্ত্রণ', description: 'Configure Meta Pixel ID, Conversions API Token, TikTok Pixel & Google Ads conversion IDs', module: 'Marketing' },
  { id: 'marketing.tiktok', name: 'TikTok Pixel & Ads', nameBn: 'TikTok পিক্সেল ও অ্যাডস', description: 'Access TikTok Ads dashboard, TikTok Pixel, Events API & product catalog feed', module: 'Marketing' },

  // --- PRODUCTS & CATALOG ---
  { id: 'products.view', name: 'View Products Catalog', nameBn: 'পণ্য ক্যাটালগ দেখা', description: 'View product catalog, pricing & stock status', module: 'Products' },
  { id: 'products.create', name: 'Create Products', nameBn: 'নতুন পণ্য যোগ করা', description: 'Add new products, variants, highlights & images', module: 'Products' },
  { id: 'products.edit', name: 'Edit Products', nameBn: 'পণ্য সম্পাদনা করা', description: 'Modify pricing, stock levels, descriptions & badges', module: 'Products' },
  { id: 'products.delete', name: 'Delete Products', nameBn: 'পণ্য মুছে ফেলা', description: 'Remove or archive products from catalog', module: 'Products' },
  { id: 'products.manage', name: 'Full Product Control', nameBn: 'পূর্ণ পণ্য নিয়ন্ত্রণ', description: 'Bulk updates, duplication, prioritization & feature badges', module: 'Products' },
  { id: 'landing_pages.view', name: 'View Landing Pages', nameBn: 'ল্যান্ডিং পেজ দেখা', description: 'Access dedicated product landing page builder & analytics', module: 'Products' },
  { id: 'landing_pages.manage', name: 'Manage Landing Pages', nameBn: 'ল্যান্ডিং পেজ পরিচালনা', description: 'Create, toggle active/inactive & customize product landing pages for Facebook Ads', module: 'Products' },
  { id: 'categories.manage', name: 'Manage Categories & Subcategories', nameBn: 'ক্যাটাগরি ও সাবক্যাটাগরি পরিচালনা', description: 'Create and organize categories, subcategories & hierarchy', module: 'Products' },

  // --- ORDERS & SALES ---
  { id: 'orders.view', name: 'View Orders List', nameBn: 'অর্ডার তালিকা দেখা', description: 'View customer orders list, order details & purchasing history', module: 'Orders' },
  { id: 'orders.create', name: 'Create Manual Orders', nameBn: 'ম্যানুয়াল অর্ডার তৈরি', description: 'Create phone, walk-in & manual customer orders', module: 'Orders' },
  { id: 'orders.edit', name: 'Edit Orders', nameBn: 'অর্ডার সম্পাদনা করা', description: 'Update order items, delivery address, discount & extra charges', module: 'Orders' },
  { id: 'orders.status', name: 'Update Order Status', nameBn: 'অর্ডার স্ট্যাটাস পরিবর্তন', description: 'Change status from Pending, Confirmed, Shipped to Delivered', module: 'Orders' },
  { id: 'orders.cancel', name: 'Cancel Orders', nameBn: 'অর্ডার বাতিল করা', description: 'Cancel orders and restore product inventory stock', module: 'Orders' },
  { id: 'orders.manage', name: 'Full Order Control', nameBn: 'পূর্ণ অর্ডার ও রিফান্ড নিয়ন্ত্রণ', description: 'Full refund handling, dispute resolution & permanent order deletion', module: 'Orders' },
  { id: 'orders.cart_activities', name: 'View Live Cart Activities', nameBn: 'লাইভ কার্ট কার্যক্রম দেখা', description: 'Monitor live items customers are currently adding to cart', module: 'Orders' },
  { id: 'orders.wishlist_activities', name: 'View Wishlist Trends', nameBn: 'উইশলিস্ট প্রবণতা দেখা', description: 'Track saved customer wishlists and popular product interest', module: 'Orders' },

  // --- INVENTORY & WAREHOUSE ---
  { id: 'inventory.view', name: 'View Stock & Alerts', nameBn: 'স্টক ও লো-স্টক অ্যালার্ট দেখা', description: 'Monitor SKU stock levels and low stock warning alerts', module: 'Inventory' },
  { id: 'inventory.adjust', name: 'Adjust Stock Quantities', nameBn: 'স্টক পরিমাণ সমন্বয় করা', description: 'Manually add/subtract stock with stock log audit reasons', module: 'Inventory' },
  { id: 'inventory.manage', name: 'Manage Warehouses', nameBn: 'ওয়্যারহাউস ও স্টক পরিচালনা', description: 'Warehouse stock allocation, batch numbers & reorder triggers', module: 'Inventory' },

  // --- DROPSHIPPING & SUPPLIERS ---
  { id: 'suppliers.view', name: 'View Suppliers & Wholesalers', nameBn: 'সাপ্লায়ার ও পাইকার তালিকা দেখা', description: 'View supplier address book, vendors & dropshipping sources', module: 'Suppliers' },
  { id: 'suppliers.manage', name: 'Manage Suppliers & Sourcing', nameBn: 'সাপ্লায়ার ও সোর্সিং পরিচালনা', description: 'Add, edit & delete wholesale suppliers, sourcing terms & contacts', module: 'Suppliers' },

  // --- INTERNAL DEALERS & PURCHASE LEDGER ---
  { id: 'dealers.view', name: 'View Dealers & Ledger', nameBn: 'ডিলার ও লেনদেন লেজার দেখা', description: 'View dealer directory, purchase transactions, statements & payment records', module: 'Dealers' },
  { id: 'dealers.manage', name: 'Manage Dealers & Transactions', nameBn: 'ডিলার লেনদেন ও ইনভয়েস পরিচালনা', description: 'Add/edit dealers, record purchases, upload invoices & manage payments', module: 'Dealers' },

  // --- CUSTOMERS & REVIEWS ---
  { id: 'customers.view', name: 'View Customer Accounts', nameBn: 'ক্রেতা অ্যাকাউন্ট দেখা', description: 'View customer accounts, contact numbers & lifetime order totals', module: 'Customers' },
  { id: 'customers.edit', name: 'Edit Customer Info', nameBn: 'ক্রেতার তথ্য সম্পাদনা', description: 'Update customer address, phone number & account info', module: 'Customers' },
  { id: 'customers.block', name: 'Block / Unblock Customers', nameBn: 'ক্রেতা ব্লক / আনব্লক করা', description: 'Restrict fraudulent or spam customer phone numbers', module: 'Customers' },
  { id: 'reviews.view', name: 'View Customer Reviews', nameBn: 'ক্রেতার রিভিউ দেখা', description: 'Read customer ratings, star reviews & photo testimonials', module: 'Reviews' },
  { id: 'reviews.approve', name: 'Approve / Moderation', nameBn: 'রিভিউ অনুমোদন ও মডারেশন', description: 'Approve or hide customer reviews on website product pages', module: 'Reviews' },
  { id: 'reviews.delete', name: 'Delete Customer Reviews', nameBn: 'রিভিউ স্থায়ীভাবে মুছে ফেলা', description: 'Permanently remove fake or spam product reviews', module: 'Reviews' },

  // --- LOGISTICS & SHIPPING ---
  { id: 'delivery.view', name: 'View Deliveries & Couriers', nameBn: 'ডেলিভারি ও কুরিয়ার স্ট্যাটাস দেখা', description: 'Track courier consignments, Steadfast/Pathao status & shipping stats', module: 'Delivery' },
  { id: 'delivery.update', name: 'Update Tracking IDs', nameBn: 'ট্র্যাকিং আইডি ও কুরিয়ার আপডেট', description: 'Assign courier IDs, tracking numbers & delivery notes', module: 'Delivery' },
  { id: 'delivery.manage', name: 'Manage Delivery Zones', nameBn: 'ডেলিভারি জোন ও কুরিয়ার সেটিংস', description: 'Configure delivery zones, delivery charges & courier API keys', module: 'Delivery' },

  // --- PAYMENTS & FINANCIALS ---
  { id: 'payments.view', name: 'View Payment Transactions', nameBn: 'পেমেন্ট লেনদেন দেখা', description: 'Inspect cash-on-delivery, bKash, Nagad & Rocket transaction history', module: 'Payments' },
  { id: 'payments.collect', name: 'Collect & Reverse COD Payments', nameBn: 'COD টাকা আদায় ও বাতিল', description: 'Record single or bulk COD cash collection for Delivered orders and reverse mistaken entries with a reason', module: 'Payments' },
  { id: 'payments.verify', name: 'Verify Advance Payments', nameBn: 'অগ্রিম পেমেন্ট ও TrxID যাচাই', description: 'Approve or reject manual bKash/Nagad/Rocket TrxIDs & advance fees', module: 'Payments' },
  { id: 'payments.gateways', name: 'Manage Payment Gateways', nameBn: 'পেমেন্ট গেটওয়ে ও মার্চেন্ট সেটিংস', description: 'Configure merchant gateway numbers, QR codes & payment modes', module: 'Payments' },
  { id: 'costs.view', name: 'View Accounting Spend & Income', nameBn: 'খরচ ও আয়ের হিসাব দেখা (হিসাবখাতা)', description: 'View Spend and manual Income records, category budgets, and statements inside Accounting (হিসাবখাতা)', module: 'Financials' },
  { id: 'costs.manage', name: 'Manage Accounting Spend & Income', nameBn: 'খরচ ও আয় পরিচালনা (হিসাবখাতা)', description: 'Add, edit & delete Spend and manual Income entries and category budgets inside Accounting (হিসাবখাতা)', module: 'Financials' },

  // --- COUPONS & PROMOTIONS ---
  { id: 'coupons.view', name: 'View Promo Coupons', nameBn: 'প্রোমো কুপন দেখা', description: 'View active promo codes, discount deals & usage count', module: 'Coupons' },
  { id: 'coupons.create', name: 'Create Coupons', nameBn: 'নতুন কুপন তৈরি', description: 'Create discount vouchers, promo codes & minimum spend rules', module: 'Coupons' },
  { id: 'coupons.edit', name: 'Edit Coupons', nameBn: 'কুপন সম্পাদনা করা', description: 'Modify discount amount, percentage, expiry date & usage limit', module: 'Coupons' },
  { id: 'coupons.delete', name: 'Delete Coupons', nameBn: 'কুপন মুছে ফেলা', description: 'Deactivate and remove promo codes from store', module: 'Coupons' },

  // --- REPORTS & PERFORMANCE ---
  { id: 'reports.view', name: 'View Sales Analytics', nameBn: 'বিক্রয় বিশ্লেষণ ও রিপোর্ট দেখা', description: 'View sales performance, order revenue charts & category stats', module: 'Reports' },
  { id: 'reports.export', name: 'Export Reports (CSV)', nameBn: 'রিপোর্ট এক্সপোর্ট (CSV)', description: 'Download CSV sales reports for accounting & audit purposes', module: 'Reports' },
  { id: 'performance.view', name: 'View Staff Performance', nameBn: 'স্টাফ পারফরম্যান্স দেখা', description: 'Track order handling efficiency & leaderboard per staff member', module: 'Reports' },
  { id: 'my_dashboard.view', name: 'View My Dashboard', nameBn: 'আমার ড্যাশবোর্ড দেখা', description: 'View personal staff performance, confirmed orders, delivered revenue & pending pool', module: 'Reports' },

  // --- STAFF & RBAC ---
  { id: 'staff.view', name: 'View Staff Accounts', nameBn: 'স্টাফ অ্যাকাউন্ট তালিকা দেখা', description: 'List employee accounts, login history & status', module: 'Staff' },
  { id: 'staff.create', name: 'Create Staff Accounts', nameBn: 'নতুন স্টাফ অ্যাকাউন্ট তৈরি', description: 'Invite & provision new staff accounts with custom roles', module: 'Staff' },
  { id: 'staff.edit', name: 'Edit Staff & Permissions', nameBn: 'স্টাফ তথ্য ও পারমিশন সম্পাদনা', description: 'Update staff details, role assignments & granular checkboxes', module: 'Staff' },
  { id: 'staff.delete', name: 'Delete / Suspend Staff', nameBn: 'স্টাফ স্থগিত বা স্থায়ীভাবে অপসারণ', description: 'Suspend staff login access or permanently remove staff account', module: 'Staff' },
  { id: 'roles.view', name: 'View Permissions Matrix', nameBn: 'রোল ও পারমিশন ম্যাট্রিক্স দেখা', description: 'Inspect role permission hierarchy and access levels', module: 'Roles' },
  { id: 'roles.manage', name: 'Customize Permission Matrix', nameBn: 'রোল ও পারমিশন ম্যাট্রিক্স সম্পাদনা', description: 'Customize standard role permission templates', module: 'Roles' },

  // --- SETTINGS, SEO & LOGS ---
  { id: 'settings.view', name: 'View Website Settings', nameBn: 'ওয়েবসাইট সেটিংস দেখা', description: 'View store profile, contact numbers & general settings', module: 'Settings' },
  { id: 'settings.edit', name: 'Edit Store Settings', nameBn: 'স্টোর সেটিংস সম্পাদনা করা', description: 'Update store info, delivery rates, banners, branding & policies', module: 'Settings' },
  { id: 'seo.manage', name: 'Manage SEO & Meta Tags', nameBn: 'এসইও ও মেটা ট্যাগ পরিচালনা', description: 'Configure Google Site Verification, meta titles, descriptions & cards', module: 'Settings' },
  { id: 'logs.view', name: 'View Activity Audit Logs', nameBn: 'অ্যাক্টিভিটি অডিট লগ দেখা', description: 'Inspect full audit trail of all staff and admin actions', module: 'Audit Logs' },
];

/**
 * Removed phantom permission keys (built-in keys removed in cleanup + legacy/alias keys).
 * Automatically pruned from stored role grants and custom permissions without modifying any other grant.
 */
export const REMOVED_PERMISSION_KEYS: ReadonlySet<string> = new Set([
  // Plugins & Extensions (no plugin system in this app)
  'plugins.view',
  'plugins.install',
  'plugins.manage',
  'plugins.settings',
  'plugins.marketplace',
  'plugins.configure',
  'plugins.store_connect',
  // Telegram Bot (no Telegram Bot tab in Automation)
  'telegram.view',
  'telegram.send',
  'telegram.templates',
  'telegram.rules',
  'telegram.settings',
  'telegram.inbox',
  'telegram.auto_reply',
  'telegram.webhook',
  'telegram.metrics',
  'chatbot.telegram',
  // SMS Gateway (no SMS Gateway tab in Automation)
  'chatbot.sms',
  'sms.gateway',
  // Referral & Points Settings (does not exist in this app)
  'referral.manage',
]);

const REMOVED_AREA_GROUP_IDS: ReadonlySet<string> = new Set(['plugins', 'telegram', 'sms']);

/**
 * Strips removed phantom keys from a role's permission list without altering any other grant.
 */
export function sanitizeRolePermissionKeys(
  perms: readonly string[] | undefined | null
): string[] {
  if (!Array.isArray(perms)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of perms) {
    if (typeof raw !== 'string') continue;
    const key = raw.trim();
    if (!key || REMOVED_PERMISSION_KEYS.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

/**
 * Strips any custom permission whose id collides with a removed phantom key,
 * and remaps removed areaGroupId values to 'settings'.
 */
export function sanitizeCustomPermissionsList(
  list: readonly CustomRolePermissionDef[] | undefined | null
): CustomRolePermissionDef[] {
  if (!Array.isArray(list)) return [];
  const out: CustomRolePermissionDef[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item.id !== 'string') continue;
    const id = item.id.trim();
    if (!id || REMOVED_PERMISSION_KEYS.has(id) || seen.has(id)) continue;
    seen.add(id);
    const areaGroupId =
      item.areaGroupId && !REMOVED_AREA_GROUP_IDS.has(item.areaGroupId)
        ? item.areaGroupId
        : 'settings';
    out.push({ ...item, id, areaGroupId });
  }
  return out;
}

export interface SanitizedRolePermissionsResult {
  config: {
    version: number;
    roles: RoleDefinition[];
    customPermissions: CustomRolePermissionDef[];
    updatedAt?: string;
    updatedBy?: string;
  };
  hadRemovedKeys: boolean;
}

/**
 * Cleans a persisted RolePermissionsConfig by removing phantom keys from every role's
 * stored grants and customPermissions, without changing any other grant.
 */
export function sanitizeRolePermissionsConfig(input: {
  version?: number;
  roles?: RoleDefinition[];
  customPermissions?: CustomRolePermissionDef[];
  updatedAt?: string;
  updatedBy?: string;
}): SanitizedRolePermissionsResult {
  let hadRemovedKeys = false;
  const rawCustom = Array.isArray(input.customPermissions) ? input.customPermissions : [];
  const cleanCustom = sanitizeCustomPermissionsList(rawCustom);
  if (
    cleanCustom.length !== rawCustom.length ||
    rawCustom.some((cp) => cp && cp.areaGroupId && REMOVED_AREA_GROUP_IDS.has(cp.areaGroupId))
  ) {
    hadRemovedKeys = true;
  }

  const superAdminPerms = Array.from(
    new Set([...DEFAULT_ROLE_PERMISSIONS.super_admin, ...cleanCustom.map((p) => p.id)])
  );

  const rawRoles = Array.isArray(input.roles) ? input.roles : [];
  const cleanRoles: RoleDefinition[] = rawRoles.map((role) => {
    const rawPerms = Array.isArray(role.permissions) ? role.permissions : [];
    if (rawPerms.some((k) => typeof k === 'string' && REMOVED_PERMISSION_KEYS.has(k.trim()))) {
      hadRemovedKeys = true;
    }
    if (role.id === 'super_admin') {
      return {
        ...role,
        isSystem: true,
        isLocked: true,
        permissions: superAdminPerms,
      };
    }
    return {
      ...role,
      permissions: sanitizeRolePermissionKeys(rawPerms),
    };
  });

  return {
    config: {
      version: Number(input.version || 1),
      roles: cleanRoles,
      customPermissions: cleanCustom,
      ...(input.updatedAt ? { updatedAt: input.updatedAt } : {}),
      ...(input.updatedBy ? { updatedBy: input.updatedBy } : {}),
    },
    hadRemovedKeys,
  };
}

/**
 * Owner-authorized exclusions: Admin receives all 65 built-in keys EXCEPT these 6 Super-Admin-only keys (59/65).
 */
export const ADMIN_EXCLUDED_PERMISSION_KEYS: ReadonlySet<string> = new Set([
  'staff.create',
  'staff.delete',
  'roles.manage',
  'payments.gateways',
  'settings.edit',
  'whatsapp.settings',
]);

export const DEFAULT_ROLE_PERMISSIONS: Record<'super_admin' | 'admin' | 'manager' | 'moderator', string[]> = {
  super_admin: ALL_PERMISSIONS.map((p) => p.id),
  admin: ALL_PERMISSIONS.filter((p) => !ADMIN_EXCLUDED_PERMISSION_KEYS.has(p.id)).map((p) => p.id),
  manager: [
    'my_dashboard.view',
    'whatsapp.inbox',
    'whatsapp.reply',
    'whatsapp.templates',
    'chatbot.ai',
    'chatbot.rules',
    'chatbot.email',
    'marketing.view',
    'marketing.manage',
    'marketing.tiktok',
    'products.view',
    'products.create',
    'products.edit',
    'products.manage',
    'landing_pages.view',
    'landing_pages.manage',
    'categories.manage',
    'orders.view',
    'orders.create',
    'orders.edit',
    'orders.status',
    'orders.cancel',
    'orders.manage',
    'orders.cart_activities',
    'orders.wishlist_activities',
    'inventory.view',
    'inventory.adjust',
    'inventory.manage',
    'suppliers.view',
    'suppliers.manage',
    'dealers.view',
    'dealers.manage',
    'customers.view',
    'customers.edit',
    'delivery.view',
    'delivery.update',
    'delivery.manage',
    'payments.view',
    'payments.collect',
    'payments.verify',
    'costs.view',
    'costs.manage',
    'coupons.view',
    'coupons.create',
    'coupons.edit',
    'coupons.delete',
    'reviews.view',
    'reviews.approve',
    'reports.view',
    'reports.export',
    'logs.view',
  ],
  moderator: [
    'my_dashboard.view',
    'whatsapp.inbox',
    'whatsapp.reply',
    'products.view',
    'products.edit',
    'orders.view',
    'orders.status',
    'orders.cart_activities',
    'inventory.view',
    'inventory.adjust',
    'customers.view',
    'delivery.view',
    'delivery.update',
    'payments.view',
    'reviews.view',
    'reviews.approve',
    'logs.view',
  ],
};

/**
 * Default seeded system role definitions (used when no stored `settings/rolePermissions` document exists yet).
 * Note: System roles intentionally have NO stored description (undefined).
 */
export function buildDefaultRoleDefinitions(): RoleDefinition[] {
  return [
    {
      id: 'super_admin',
      name: 'Super Admin',
      nameBn: 'সুপার অ্যাডমিন',
      colorKey: 'teal',
      isSystem: true,
      isLocked: true,
      permissions: [...DEFAULT_ROLE_PERMISSIONS.super_admin],
    },
    {
      id: 'admin',
      name: 'Admin',
      nameBn: 'অ্যাডমিন',
      colorKey: 'cyan',
      isSystem: true,
      isLocked: false,
      permissions: [...DEFAULT_ROLE_PERMISSIONS.admin],
    },
    {
      id: 'manager',
      name: 'Manager',
      nameBn: 'ম্যানেজার',
      colorKey: 'slate',
      isSystem: true,
      isLocked: false,
      permissions: [...DEFAULT_ROLE_PERMISSIONS.manager],
    },
    {
      id: 'moderator',
      name: 'Moderator',
      nameBn: 'মডারেটর',
      colorKey: 'amber',
      isSystem: true,
      isLocked: false,
      permissions: [...DEFAULT_ROLE_PERMISSIONS.moderator],
    },
  ];
}

// Live synchronized role & custom-permission registry (populated by settings/rolePermissions)
let liveRoleDefinitions: RoleDefinition[] = buildDefaultRoleDefinitions();
let liveCustomPermissions: CustomRolePermissionDef[] = [];
let hasLoadedStoredRoleConfig = false;
const roleListeners = new Set<(roles: RoleDefinition[]) => void>();

export function getLiveCustomPermissions(): CustomRolePermissionDef[] {
  return liveCustomPermissions;
}

export function mapCustomPermissionsToDefinitions(
  list: CustomRolePermissionDef[]
): PermissionDefinition[] {
  return (list || []).map((cp) => ({
    id: cp.id,
    name: cp.name || cp.nameBn || cp.id,
    nameBn: cp.nameBn || cp.name || cp.id,
    description: cp.description || cp.nameBn || cp.name || '',
    module: cp.areaGroupId || 'Custom',
    areaGroupId: cp.areaGroupId || 'settings',
    isCustom: true,
  }));
}

export function getAllActivePermissions(): PermissionDefinition[] {
  return [...ALL_PERMISSIONS, ...mapCustomPermissionsToDefinitions(liveCustomPermissions)];
}

export function setLiveCustomPermissions(list: CustomRolePermissionDef[]): void {
  liveCustomPermissions = sanitizeCustomPermissionsList(list);
}

export function getLiveRoleDefinitions(): RoleDefinition[] {
  return liveRoleDefinitions;
}

export function getLiveRoleById(roleId: string | undefined | null): RoleDefinition | undefined {
  if (!roleId) return undefined;
  const clean = String(roleId).trim().toLowerCase();
  return liveRoleDefinitions.find((r) => r.id.toLowerCase() === clean);
}

export function getEffectiveRolePermissions(roleId: UserRole | string | undefined | null): string[] {
  const clean = String(roleId || '').trim().toLowerCase();
  if (clean === 'super_admin') {
    return Array.from(
      new Set([
        ...DEFAULT_ROLE_PERMISSIONS.super_admin,
        ...liveCustomPermissions.map((p) => p.id),
      ])
    );
  }
  const live = getLiveRoleById(clean);
  if (live) return sanitizeRolePermissionKeys(live.permissions);
  if (clean === 'admin' || clean === 'manager' || clean === 'moderator') {
    return [...DEFAULT_ROLE_PERMISSIONS[clean]];
  }
  return [];
}

export interface CanonicalStaffPermissionSummary {
  roleGrantedCount: number;
  extraOverrideCount: number;
  grantedCount: number;
  totalCount: number;
  isFullAccess: boolean;
  effectiveKeys: string[];
  extraOverrideKeys: string[];
}

/**
 * Single Source of Truth for Staff & Roles permission counts.
 * Both AdminRolesPermissions and AdminStaff compute base grants strictly from the live role
 * definition (`getEffectiveRolePermissions` + `getAllActivePermissions`). Any explicit per-staff
 * override keys (stored in `permissionOverrides` / `extraPermissions`) are reported separately
 * as `extraOverrideCount` so the same person never displays two conflicting counts across tabs.
 */
export function computeCanonicalStaffPermissionSummary(
  roleId: UserRole | string | undefined | null,
  explicitOverrides?: readonly string[] | null,
  permissionsList: readonly PermissionDefinition[] = getAllActivePermissions()
): CanonicalStaffPermissionSummary {
  const validKeySet = new Set(permissionsList.map((p) => p.id));
  const totalCount = permissionsList.length;
  const cleanRole = String(roleId || 'moderator').trim().toLowerCase();

  if (cleanRole === 'super_admin') {
    const allKeys = permissionsList.map((p) => p.id);
    return {
      roleGrantedCount: totalCount,
      extraOverrideCount: 0,
      grantedCount: totalCount,
      totalCount,
      isFullAccess: true,
      effectiveKeys: allKeys,
      extraOverrideKeys: [],
    };
  }

  const rawRolePerms = getEffectiveRolePermissions(cleanRole);
  if (rawRolePerms.includes('*')) {
    const allKeys = permissionsList.map((p) => p.id);
    return {
      roleGrantedCount: totalCount,
      extraOverrideCount: 0,
      grantedCount: totalCount,
      totalCount,
      isFullAccess: true,
      effectiveKeys: allKeys,
      extraOverrideKeys: [],
    };
  }

  const roleValidKeys = Array.from(
    new Set(rawRolePerms.filter((k) => typeof k === 'string' && validKeySet.has(k)))
  );
  const roleKeySet = new Set(roleValidKeys);

  const extraOverrideKeys = Array.isArray(explicitOverrides)
    ? Array.from(
        new Set(
          explicitOverrides.filter(
            (k): k is string =>
              typeof k === 'string' && validKeySet.has(k) && !roleKeySet.has(k)
          )
        )
      )
    : [];

  const effectiveKeys = [...roleValidKeys, ...extraOverrideKeys];
  return {
    roleGrantedCount: roleValidKeys.length,
    extraOverrideCount: extraOverrideKeys.length,
    grantedCount: roleValidKeys.length,
    totalCount,
    isFullAccess: effectiveKeys.length >= totalCount,
    effectiveKeys,
    extraOverrideKeys,
  };
}

export function isDynamicRoleConfigActive(): boolean {
  return hasLoadedStoredRoleConfig;
}

export function setLiveRoleDefinitions(roles: RoleDefinition[], markStoredActive = true): void {
  const defaults = buildDefaultRoleDefinitions();
  const byId = new Map<string, RoleDefinition>();

  for (const def of defaults) {
    byId.set(def.id, def);
  }

  for (const incoming of roles || []) {
    if (!incoming || !incoming.id) continue;
    const cleanId = String(incoming.id).trim();
    if (cleanId === 'super_admin') {
      // Super Admin always stays locked at full access (all active built-in + custom permissions)
      byId.set('super_admin', {
        ...defaults[0],
        permissions: Array.from(
          new Set([
            ...DEFAULT_ROLE_PERMISSIONS.super_admin,
            ...liveCustomPermissions.map((p) => p.id),
          ])
        ),
      });
      continue;
    }
    const systemDefault = byId.get(cleanId);
    if (systemDefault) {
      byId.set(cleanId, {
        ...systemDefault,
        ...incoming,
        id: systemDefault.id,
        name: systemDefault.name,
        nameBn: systemDefault.nameBn,
        isSystem: true,
        isLocked: false,
        permissions: Array.isArray(incoming.permissions)
          ? sanitizeRolePermissionKeys(incoming.permissions)
          : systemDefault.permissions,
      });
    } else {
      byId.set(cleanId, {
        id: cleanId,
        name: String(incoming.name || incoming.nameBn || cleanId).trim(),
        nameBn: String(incoming.nameBn || incoming.name || cleanId).trim(),
        ...(incoming.description ? { description: String(incoming.description).trim() } : {}),
        colorKey:
          incoming.colorKey === 'teal' ||
          incoming.colorKey === 'cyan' ||
          incoming.colorKey === 'slate' ||
          incoming.colorKey === 'amber'
            ? incoming.colorKey
            : 'teal',
        isSystem: false,
        isLocked: false,
        permissions: Array.isArray(incoming.permissions)
          ? sanitizeRolePermissionKeys(incoming.permissions)
          : [],
        createdAt: incoming.createdAt,
        updatedAt: incoming.updatedAt,
      });
    }
  }

  liveRoleDefinitions = Array.from(byId.values());
  if (markStoredActive) {
    hasLoadedStoredRoleConfig = true;
  }
  roleListeners.forEach((cb) => {
    try {
      cb(liveRoleDefinitions);
    } catch {}
  });
}

export function subscribeToRoleDefinitionRegistry(listener: (roles: RoleDefinition[]) => void): () => void {
  roleListeners.add(listener);
  return () => {
    roleListeners.delete(listener);
  };
}

/**
 * Checks if a given role or customized permission array satisfies the required permission.
 * Consults live stored role grants (settings/rolePermissions) whenever available (G1/G2 enforcement).
 */
export function hasPermission(
  role: UserRole,
  customPermissions: string[] | undefined,
  requiredPermission: string
): boolean {
  if (role === 'customer') return false;

  // My Dashboard is accessible by every staff member (Personal Dashboard)
  if (requiredPermission === 'my_dashboard.view') {
    return true;
  }

  if (role === 'super_admin') return true;

  // Resolve live role template when dynamic store is active (so G1 edits & G2 custom roles take effect immediately)
  const liveRole = getLiveRoleById(role);
  const liveRolePerms = hasLoadedStoredRoleConfig && liveRole ? liveRole.permissions : undefined;

  // Helper matcher
  const satisfies = (permList: string[]): boolean => {
    if (permList.includes('*')) return true;
    if (permList.includes(requiredPermission)) return true;

    // Granular WhatsApp permissions mapping
    if (requiredPermission === 'whatsapp.inbox' || requiredPermission === 'chatbot.whatsapp') {
      if (
        permList.includes('whatsapp.inbox') ||
        permList.includes('whatsapp.reply') ||
        permList.includes('chatbot.whatsapp')
      ) {
        return true;
      }
    }
    if (requiredPermission === 'whatsapp.reply') {
      if (permList.includes('whatsapp.reply') || permList.includes('chatbot.whatsapp')) return true;
    }
    if (requiredPermission === 'whatsapp.templates') {
      if (permList.includes('whatsapp.templates') || permList.includes('chatbot.whatsapp')) return true;
    }
    if (requiredPermission === 'whatsapp.settings') {
      if (permList.includes('whatsapp.settings') || permList.includes('chatbot.whatsapp')) return true;
    }

    // Granular Chatbot permissions mapping
    if (requiredPermission === 'chatbot.ai') {
      if (permList.includes('chatbot.ai') || permList.includes('chatbot.rules')) {
        return true;
      }
    }
    if (requiredPermission === 'chatbot.rules') {
      if (permList.includes('chatbot.rules') || permList.includes('chatbot.ai')) {
        return true;
      }
    }

    if (requiredPermission === 'orders.cart_activities' || requiredPermission === 'orders.wishlist_activities') {
      if (permList.includes('orders.view')) return true;
    }

    // Expense & Cost permission keys remapped onto Accounting Spend/Income (never deleted)
    if (
      requiredPermission === 'costs.view' ||
      requiredPermission === 'expenses.view' ||
      requiredPermission === 'expenses.reports'
    ) {
      if (
        permList.includes('costs.view') ||
        permList.includes('costs.manage') ||
        permList.includes('expenses.view') ||
        permList.includes('expenses.reports')
      ) {
        return true;
      }
    }

    return false;
  };

  if (liveRolePerms) {
    return satisfies(liveRolePerms);
  }

  // Evaluate custom permissions array if present (e.g. per-staff permissions or testing)
  if (customPermissions && Array.isArray(customPermissions) && customPermissions.length > 0) {
    return satisfies(customPermissions);
  }

  // Fallback to role default
  if (liveRole) {
    return satisfies(liveRole.permissions);
  }
  const roleDefault = DEFAULT_ROLE_PERMISSIONS[role as 'admin' | 'manager' | 'moderator'] || [];
  return satisfies(roleDefault);
}
