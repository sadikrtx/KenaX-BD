import type {
  EmailTemplate,
  EmailTemplateType,
  GmailAlertSettings,
  GmailPermissionItem,
  GmailPermissionsConfig,
  GmailPermissionTriggerKey,
} from '../types/index.ts';
import {
  getGmailPermissionsFromDB,
  saveGmailPermissionsToDB,
} from './firebase';

export const GMAIL_PERMISSIONS_UPDATED_EVENT = 'kenax_gmail_permissions_updated';

export interface GmailTriggerDefinition {
  key: GmailPermissionTriggerKey;
  labelBn: string;
  settingField?: keyof Pick<
    GmailAlertSettings,
    | 'notifyOnUserRegister'
    | 'notifyOnNewOrder'
    | 'notifyOnAddToCart'
    | 'notifyOnWishlist'
    | 'notifyOnStaffAudit'
  >;
  builtInPermissionKey: string;
  builtInPermissionLabelBn: string;
  templateIds: string[];
  workflowCallsites: string;
}

export const GMAIL_TRIGGER_DEFINITIONS: GmailTriggerDefinition[] = [
  {
    key: 'notifyOnUserRegister',
    labelBn: 'নতুন কাস্টমার রেজিস্ট্রেশন',
    settingField: 'notifyOnUserRegister',
    builtInPermissionKey: 'notifyOnUserRegister',
    builtInPermissionLabelBn: 'নতুন কাস্টমার',
    templateIds: ['user_welcome', 'staff_new_user_registered'],
    workflowCallsites: 'triggerUserRegistrationWorkflow (CustomerAuthModal, AuthPageView)',
  },
  {
    key: 'notifyOnNewOrder',
    labelBn: 'নতুন অর্ডার ও অর্ডার স্ট্যাটাস',
    settingField: 'notifyOnNewOrder',
    builtInPermissionKey: 'notifyOnNewOrder',
    builtInPermissionLabelBn: 'নতুন অর্ডার',
    templateIds: [
      'user_order_placed',
      'user_order_confirmed',
      'user_order_processing',
      'user_order_picked',
      'user_order_delivered',
      'user_order_cancelled',
      'staff_new_order_alert',
    ],
    workflowCallsites: 'triggerOrderPlacedWorkflow (App, smsService) & triggerOrderStatusChangeWorkflow (AdminPortal)',
  },
  {
    key: 'notifyOnAddToCart',
    labelBn: 'কার্টে প্রোডাক্ট যোগ (Add to Cart)',
    settingField: 'notifyOnAddToCart',
    builtInPermissionKey: 'notifyOnAddToCart',
    builtInPermissionLabelBn: 'কার্টে যোগ (Add to Cart)',
    templateIds: ['user_add_to_cart', 'user_abandoned_cart', 'staff_cart_wishlist_alert'],
    workflowCallsites: 'triggerAddToCartWorkflow (App)',
  },
  {
    key: 'notifyOnWishlist',
    labelBn: 'উইশলিস্টে যোগ (Wishlist)',
    settingField: 'notifyOnWishlist',
    builtInPermissionKey: 'notifyOnWishlist',
    builtInPermissionLabelBn: 'উইশলিস্ট অ্যাক্টিভিটি',
    templateIds: ['staff_cart_wishlist_alert'],
    workflowCallsites: 'triggerWishlistWorkflow',
  },
  {
    key: 'notifyOnStaffAudit',
    labelBn: 'স্টাফ অ্যাকশন ও নিরাপত্তা অডিট',
    settingField: 'notifyOnStaffAudit',
    builtInPermissionKey: 'notifyOnStaffAudit',
    builtInPermissionLabelBn: 'স্টাফ অ্যাকশন',
    templateIds: ['super_admin_audit_alert'],
    workflowCallsites: 'triggerSuperAdminAuditAlert (AdminPortal)',
  },
];

export const BUILT_IN_GMAIL_PERMISSIONS: GmailPermissionItem[] = [
  {
    id: 'gmail_perm_new_customer',
    key: 'notifyOnUserRegister',
    labelBn: 'নতুন কাস্টমার',
    iconName: 'UserPlus',
    order: 0,
    enabled: true,
    isBuiltIn: true,
    triggerKey: 'notifyOnUserRegister',
    enforcedBy: 'dispatchEmail() + triggerUserRegistrationWorkflow()',
  },
  {
    id: 'gmail_perm_new_order',
    key: 'notifyOnNewOrder',
    labelBn: 'নতুন অর্ডার',
    iconName: 'ShoppingBag',
    order: 1,
    enabled: true,
    isBuiltIn: true,
    triggerKey: 'notifyOnNewOrder',
    enforcedBy: 'dispatchEmail() + triggerOrderPlacedWorkflow() / triggerOrderStatusChangeWorkflow()',
  },
  {
    id: 'gmail_perm_add_to_cart',
    key: 'notifyOnAddToCart',
    labelBn: 'কার্টে যোগ (Add to Cart)',
    iconName: 'ShoppingCart',
    order: 2,
    enabled: true,
    isBuiltIn: true,
    triggerKey: 'notifyOnAddToCart',
    enforcedBy: 'dispatchEmail() + triggerAddToCartWorkflow()',
  },
  {
    id: 'gmail_perm_wishlist',
    key: 'notifyOnWishlist',
    labelBn: 'উইশলিস্ট অ্যাক্টিভিটি',
    iconName: 'Heart',
    order: 3,
    enabled: true,
    isBuiltIn: true,
    triggerKey: 'notifyOnWishlist',
    enforcedBy: 'dispatchEmail() + triggerWishlistWorkflow()',
  },
  {
    id: 'gmail_perm_staff_audit',
    key: 'notifyOnStaffAudit',
    labelBn: 'স্টাফ অ্যাকশন',
    iconName: 'ShieldCheck',
    order: 4,
    enabled: true,
    isBuiltIn: true,
    triggerKey: 'notifyOnStaffAudit',
    enforcedBy: 'dispatchEmail() + triggerSuperAdminAuditAlert()',
  },
  {
    id: 'gmail_perm_super_admin_audit',
    key: 'superAdminAuditMirror',
    labelBn: 'সুপার অ্যাডমিন অডিট',
    iconName: 'Crown',
    order: 5,
    enabled: true,
    isBuiltIn: true,
    triggerKey: 'super_admin_audit',
    enforcedBy: 'dispatchEmail() — সুপার অ্যাডমিন মিরর ও অডিট পাঠানোর আগে যাচাই করে',
  },
  {
    id: 'gmail_perm_test_email',
    key: 'sendTestEmail',
    labelBn: 'টেস্ট ইমেইল পাঠানো',
    iconName: 'Send',
    order: 6,
    enabled: true,
    isBuiltIn: true,
    triggerKey: 'test_email',
    enforcedBy: 'dispatchEmail({ isTest: true }) + এডিটর টেস্ট-সেন্ড বাটন',
  },
  {
    id: 'gmail_perm_edit_templates',
    key: 'editTemplates',
    labelBn: 'টেমপ্লেট সম্পাদনা',
    iconName: 'FileEdit',
    order: 7,
    enabled: true,
    isBuiltIn: true,
    triggerKey: 'edit_template',
    enforcedBy: 'AdminGmailAlerts টেমপ্লেট ও ফুটার সেভ/ডুপ্লিকেট কন্ট্রোল',
  },
];

let cachedPermissionsConfig: GmailPermissionsConfig | null = null;

export function invalidateGmailPermissionsCache(): void {
  cachedPermissionsConfig = null;
}

export function notifyGmailPermissionsUpdated(): void {
  invalidateGmailPermissionsCache();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(GMAIL_PERMISSIONS_UPDATED_EVENT));
  }
}

export function buildDefaultGmailPermissions(
  settings?: Partial<GmailAlertSettings> | null
): GmailPermissionsConfig {
  const items = BUILT_IN_GMAIL_PERMISSIONS.map((item) => {
    let enabled = item.enabled;
    if (settings) {
      if (item.key === 'notifyOnUserRegister' && typeof settings.notifyOnUserRegister === 'boolean') {
        enabled = settings.notifyOnUserRegister;
      } else if (item.key === 'notifyOnNewOrder' && typeof settings.notifyOnNewOrder === 'boolean') {
        enabled = settings.notifyOnNewOrder;
      } else if (item.key === 'notifyOnAddToCart' && typeof settings.notifyOnAddToCart === 'boolean') {
        enabled = settings.notifyOnAddToCart;
      } else if (item.key === 'notifyOnWishlist' && typeof settings.notifyOnWishlist === 'boolean') {
        enabled = settings.notifyOnWishlist;
      } else if (item.key === 'notifyOnStaffAudit' && typeof settings.notifyOnStaffAudit === 'boolean') {
        enabled = settings.notifyOnStaffAudit;
      }
    }
    return { ...item, enabled };
  });
  return { items };
}

export function mergeGmailPermissionsWithDefaults(
  raw: Record<string, any> | null | undefined,
  settings?: Partial<GmailAlertSettings> | null
): GmailPermissionsConfig {
  const defaults = buildDefaultGmailPermissions(settings);
  if (!raw || !Array.isArray(raw.items)) {
    return defaults;
  }

  const byKey = new Map<string, GmailPermissionItem>();
  for (const rawItem of raw.items) {
    if (rawItem && typeof rawItem === 'object' && typeof rawItem.key === 'string') {
      byKey.set(rawItem.key, rawItem as GmailPermissionItem);
    }
  }

  const mergedBuiltIns = defaults.items.map((defItem) => {
    const stored = byKey.get(defItem.key);
    if (!stored) return defItem;
    return {
      ...defItem,
      enabled: typeof stored.enabled === 'boolean' ? stored.enabled : defItem.enabled,
      order: typeof stored.order === 'number' ? stored.order : defItem.order,
    };
  });

  const builtInKeys = new Set(defaults.items.map((i) => i.key));
  const customItems = (raw.items as GmailPermissionItem[])
    .filter((it) => it && !it.isBuiltIn && !builtInKeys.has(it.key))
    .map((it, idx) => ({
      ...it,
      order: typeof it.order === 'number' ? it.order : mergedBuiltIns.length + idx,
      enabled: typeof it.enabled === 'boolean' ? it.enabled : true,
    }));

  const combined = [...mergedBuiltIns, ...customItems].sort((a, b) => a.order - b.order);
  return {
    items: combined.map((it, idx) => ({ ...it, order: idx })),
    updatedAt: raw.updatedAt,
    updatedBy: raw.updatedBy,
  };
}

export async function getActiveGmailPermissions(
  settings?: Partial<GmailAlertSettings> | null
): Promise<GmailPermissionsConfig> {
  if (cachedPermissionsConfig) return cachedPermissionsConfig;
  const fromDB = await getGmailPermissionsFromDB().catch(() => null);
  const merged = mergeGmailPermissionsWithDefaults(fromDB, settings);
  cachedPermissionsConfig = merged;
  return merged;
}

export async function saveGmailPermissionsConfig(
  config: GmailPermissionsConfig,
  actorLabel?: string
): Promise<GmailPermissionsConfig> {
  const normalized: GmailPermissionsConfig = {
    items: config.items.map((it, idx) => ({ ...it, order: idx })),
    updatedAt: new Date().toISOString(),
    updatedBy: actorLabel || 'Super Admin',
  };
  await saveGmailPermissionsToDB(normalized);
  cachedPermissionsConfig = normalized;
  notifyGmailPermissionsUpdated();
  return normalized;
}

/**
 * Determine canonical trigger definition(s) for any template ID (including custom duplicates)
 */
export function getTriggersForTemplate(
  templateId: string,
  template?: EmailTemplate | null
): GmailTriggerDefinition[] {
  const effectiveId = template?.sourceTemplateId || templateId;
  return GMAIL_TRIGGER_DEFINITIONS.filter((t) => t.templateIds.includes(effectiveId));
}

/**
 * Validate whether a new custom permission binding (triggerKey + templateId) can ACTUALLY be enforced
 * by dispatchEmail() / workflow guards. Never saves an unenforceable permission.
 */
export function validateGmailPermissionBinding(
  name: string,
  triggerKey: GmailPermissionTriggerKey,
  templateId: string,
  templates: Record<string, EmailTemplate>
): { valid: boolean; reason?: string } {
  if (!name.trim()) {
    return { valid: false, reason: 'পারমিশনের নাম লিখুন।' };
  }

  const triggerDef = GMAIL_TRIGGER_DEFINITIONS.find((t) => t.key === triggerKey);
  if (!triggerDef) {
    return {
      valid: false,
      reason: 'এই ট্রিগারটি কোনো স্বয়ংক্রিয় ইভেন্টের সাথে যুক্ত নয় — তাই এটি যাচাই করা সম্ভব নয়।',
    };
  }

  const targetTemplate = templates[templateId];
  if (!targetTemplate) {
    return { valid: false, reason: 'নির্বাচিত টেমপ্লেটটি খুঁজে পাওয়া যায়নি।' };
  }

  const rootTemplateId = targetTemplate.sourceTemplateId || targetTemplate.id;
  if (rootTemplateId === 'user_abandoned_cart') {
    return {
      valid: false,
      reason:
        'অসম্পূর্ণ কার্ট (Abandoned Cart) টেমপ্লেটটি এখনো কোনো লাইভ ট্রিগারের সাথে যুক্ত নয় (ফ্রি Spark প্ল্যানে শিডিউলড ক্রন নেই) — তাই এই পারমিশন কার্যকর হবে না এবং সেভ করা যাবে না।',
    };
  }

  if (!triggerDef.templateIds.includes(rootTemplateId)) {
    return {
      valid: false,
      reason: `"${triggerDef.labelBn}" ট্রিগারটি "${targetTemplate.title}" টেমপ্লেট ফায়ার করে না। শুধুমাত্র সম্পর্কিত টেমপ্লেট নির্বাচন করুন যাতে ডিসপ্যাচ পাথ এটি বাস্তবে ব্লক করতে পারে।`,
    };
  }

  return { valid: true };
}

/**
 * Derive built-in trigger key from template/type for enforcement when triggerKey isn't explicitly passed.
 */
export function inferTriggerKeyForEmailType(
  type: EmailTemplateType,
  actionTypeHint?: string
): GmailPermissionTriggerKey | null {
  if (type === 'user_welcome' || type === 'staff_new_user_registered') {
    return 'notifyOnUserRegister';
  }
  if (
    type === 'user_order_placed' ||
    type === 'user_order_confirmed' ||
    type === 'user_order_processing' ||
    type === 'user_order_picked' ||
    type === 'user_order_delivered' ||
    type === 'user_order_cancelled' ||
    type === 'staff_new_order_alert'
  ) {
    return 'notifyOnNewOrder';
  }
  if (type === 'user_add_to_cart' || type === 'user_abandoned_cart') {
    return 'notifyOnAddToCart';
  }
  if (type === 'staff_cart_wishlist_alert') {
    if (actionTypeHint && actionTypeHint.toLowerCase().includes('wishlist')) {
      return 'notifyOnWishlist';
    }
    return 'notifyOnAddToCart';
  }
  if (type === 'super_admin_audit_alert') {
    return 'notifyOnStaffAudit';
  }
  return null;
}

export interface PermissionEnforcementResult {
  allowed: boolean;
  blockedByKey?: string;
  blockedByLabel?: string;
  reason?: string;
}

/**
 * Pure synchronous evaluator so both live dispatch and automated tests can verify exact blocking behavior.
 */
export function evaluateGmailSendPermission(params: {
  permissions: GmailPermissionsConfig;
  settings?: Partial<GmailAlertSettings> | null;
  type: EmailTemplateType;
  template?: EmailTemplate | null;
  triggerKey?: GmailPermissionTriggerKey;
  actionTypeHint?: string;
  isTest?: boolean;
  isSuperAdminMirror?: boolean;
}): PermissionEnforcementResult {
  const {
    permissions,
    settings,
    type,
    template,
    triggerKey,
    actionTypeHint,
    isTest,
    isSuperAdminMirror,
  } = params;

  const findPerm = (key: string) => permissions.items.find((i) => i.key === key);

  // 1. Test email permission gate
  if (isTest) {
    const testPerm = findPerm('sendTestEmail');
    if (testPerm && !testPerm.enabled) {
      return {
        allowed: false,
        blockedByKey: testPerm.key,
        blockedByLabel: testPerm.labelBn,
        reason: `"${testPerm.labelBn}" পারমিশন বন্ধ থাকায় টেস্ট ইমেইল পাঠানো ব্লক করা হয়েছে।`,
      };
    }
    return { allowed: true };
  }

  // 2. Super Admin mirror / audit gate
  if (isSuperAdminMirror || type === 'super_admin_audit_alert') {
    const saPerm = findPerm('superAdminAuditMirror');
    if (saPerm && !saPerm.enabled) {
      return {
        allowed: false,
        blockedByKey: saPerm.key,
        blockedByLabel: saPerm.labelBn,
        reason: `"${saPerm.labelBn}" পারমিশন বন্ধ থাকায় সুপার অ্যাডমিন ইমেইল ব্লক করা হয়েছে।`,
      };
    }
  }

  // 3. Primary trigger built-in toggle check (checks both GmailPermissions doc and Settings flag)
  const resolvedTrigger =
    triggerKey ||
    inferTriggerKeyForEmailType(
      (template?.sourceTemplateId || type) as EmailTemplateType,
      actionTypeHint
    );

  if (resolvedTrigger) {
    const triggerDef = GMAIL_TRIGGER_DEFINITIONS.find((t) => t.key === resolvedTrigger);
    if (triggerDef) {
      const builtInPerm = findPerm(triggerDef.builtInPermissionKey);
      const settingFlag =
        settings && triggerDef.settingField ? settings[triggerDef.settingField] : undefined;

      if ((builtInPerm && !builtInPerm.enabled) || settingFlag === false) {
        return {
          allowed: false,
          blockedByKey: triggerDef.builtInPermissionKey,
          blockedByLabel: builtInPerm?.labelBn || triggerDef.builtInPermissionLabelBn,
          reason: `"${builtInPerm?.labelBn || triggerDef.builtInPermissionLabelBn}" পারমিশন বন্ধ থাকায় এই ইমেইল পাঠানো হয়নি।`,
        };
      }
    }
  }

  // 4. Custom PLUS-added permissions bound to matching (triggerKey, templateId)
  const effectiveTemplateIds = new Set<string>([type]);
  if (template?.sourceTemplateId) effectiveTemplateIds.add(template.sourceTemplateId);

  const disabledCustomMatch = permissions.items.find(
    (item) =>
      !item.isBuiltIn &&
      !item.enabled &&
      (!resolvedTrigger || item.triggerKey === resolvedTrigger) &&
      item.templateId &&
      effectiveTemplateIds.has(item.templateId)
  );

  if (disabledCustomMatch) {
    return {
      allowed: false,
      blockedByKey: disabledCustomMatch.key,
      blockedByLabel: disabledCustomMatch.labelBn,
      reason: `কাস্টম পারমিশন "${disabledCustomMatch.labelBn}" বন্ধ থাকায় এই ইমেইল পাঠানো ব্লক করা হয়েছে।`,
    };
  }

  return { allowed: true };
}

export function canEditGmailTemplates(permissions: GmailPermissionsConfig): boolean {
  const editPerm = permissions.items.find((i) => i.key === 'editTemplates');
  return editPerm ? editPerm.enabled : true;
}

export function canSendGmailTestEmail(permissions: GmailPermissionsConfig): boolean {
  const testPerm = permissions.items.find((i) => i.key === 'sendTestEmail');
  return testPerm ? testPerm.enabled : true;
}
