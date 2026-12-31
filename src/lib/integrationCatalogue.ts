export type IntegrationKind =
  | 'ai'
  | 'payment'
  | 'courier'
  | 'communication'
  | 'ads'
  | 'files'
  | 'security';

export type IntegrationConnectionStatus =
  | 'connected'
  | 'partial'
  | 'error'
  | 'disconnected'
  | 'not_connected';

export type CustomConnectionType =
  | 'api_key'
  | 'webhook'
  | 'worker_url_key'
  | 'oauth_connect';

export interface IntegrationFieldDef {
  key: string;
  labelBn: string;
  type: 'text' | 'password' | 'email' | 'url' | 'select' | 'checkbox';
  secret?: boolean;
  required?: boolean;
  placeholder?: string;
  hintBn?: string;
  options?: { value: string; labelBn: string }[];
  /** Show field only when modeField equals one of these values */
  whenMode?: { field: string; values: string[] };
}

export interface IntegrationCatalogueItem {
  id: string;
  name: string;
  kind: IntegrationKind;
  kindLabelBn: string;
  /** Short 1-line "এটা কী" ONLY for inside modal/guide if needed, never a card subtitle */
  purposeBn: string;
  /** What credentials/items are needed BEFORE fields display */
  requirementsBn: string[];
  /** Where to obtain each credential */
  whereToFindBn: string[];
  /** Optional mode selector inside the setup modal (e.g. Gmail SMTP vs Apps Script, SMS Provider, Sandbox/Live) */
  modeSelector?: {
    field: string;
    labelBn: string;
    defaultValue: string;
    options: { value: string; labelBn: string; guideStepsBn?: string[] }[];
  };
  /** Optional Sandbox/Live toggle for payment gateways */
  supportsSandboxToggle?: boolean;
  /** Optional auto-generated verify token (e.g. WhatsApp webhook) */
  autoVerifyTokenField?: string;
  /** External permissions section key or title in AdminMusePermissions */
  permissionsSectionKey: string;
  /** Optional sidebar tab id gated while connected */
  gatedSidebarTab?:
    | 'chat-bot'
    | 'whatsapp-automation'
    | 'telegram-bot'
    | 'sms-gateway'
    | 'gmail-alerts';
  /** Optional link to owner tab where settings/pricing live (e.g. Payment Gateways, Google Ads) */
  ownerTabId?: string;
  ownerTabLabelBn?: string;
  /** Honest test description (non-destructive) */
  testMethodBn: string;
  fields: IntegrationFieldDef[];
}

export interface SecretMaskMeta {
  configured: boolean;
  last4: string;
  updatedAt?: string;
}

export interface CustomCourierEntry {
  id: string;
  name: string;
  mode: 'api_key' | 'client_credentials' | 'webhook';
  baseUrl?: string;
  webhookUrl?: string;
  secretMeta: Record<string, SecretMaskMeta>;
  status: IntegrationConnectionStatus;
  disconnected: boolean;
  lastTestedAt?: string | null;
  lastTestOk?: boolean;
  lastTestMessageBn?: string;
  lastSuccessAt?: string | null;
  lastActivityAt?: string | null;
  lastActivitySummary?: string | null;
  createdAt: string;
}

export interface ManualCourierEntry {
  id: string;
  name: string;
  phone: string;
  hubAddress: string;
  createdAt: string;
  updatedAt: string;
}

export type WebhookDirection = 'incoming' | 'outgoing';
export type PermissionEnforcementState = 'active' | 'settings_only';
export type AlertChannelId = 'Email' | 'WhatsApp' | 'Telegram' | 'SMS';

export interface AlertChannelPublicState {
  channel: AlertChannelId;
  nameBn: string;
  providerLabelBn: string;
  connected: boolean;
  enabled: boolean;
  status: 'connected' | 'partial' | 'unverified' | 'not_connected' | 'error';
  publicConfig: Record<string, any>;
  secretMeta: Record<string, SecretMaskMeta>;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessageBn: string | null;
  ownerAction?: string | null;
}

export interface PerIntegrationPermissionDef {
  key: string;
  labelBn: string;
  groupId: string;
  groupLabelBn: string;
}

export const STANDARD_INTEGRATION_PERMISSION_GROUPS: Array<{
  id: string;
  labelBn: string;
  iconName: 'ShoppingBag' | 'Package' | 'Boxes' | 'Activity' | 'BarChart3' | 'Bell';
  items: Array<{ key: string; labelBn: string }>;
}> = [
  {
    id: 'orders',
    labelBn: 'অর্ডার ব্যবস্থাপনা',
    iconName: 'ShoppingBag',
    items: [
      { key: 'viewOrders', labelBn: 'অর্ডার দেখুন' },
      { key: 'changeOrderStatus', labelBn: 'অর্ডারের স্ট্যাটাস পরিবর্তন করুন' },
      { key: 'assignOrders', labelBn: 'স্টাফকে অর্ডার অ্যাসাইন করুন' },
      { key: 'addOrders', labelBn: 'নতুন অর্ডার তৈরি করুন' },
      { key: 'courierCheck', labelBn: 'কুরিয়ার ফ্রড ও ডেলিভারি চেক' },
    ],
  },
  {
    id: 'products',
    labelBn: 'পণ্য ও ক্যাটালগ',
    iconName: 'Package',
    items: [
      { key: 'viewProducts', labelBn: 'পণ্য তালিকা দেখুন' },
      { key: 'manageProducts', labelBn: 'পণ্য যোগ ও সম্পাদনা করুন' },
      { key: 'viewProductPerformance', labelBn: 'পণ্যের বিক্রয় পারফরম্যান্স দেখুন' },
    ],
  },
  {
    id: 'inventory',
    labelBn: 'স্টক ও ইনভেন্টরি',
    iconName: 'Boxes',
    items: [
      { key: 'viewInventory', labelBn: 'স্টক অবস্থা দেখুন' },
      { key: 'updateStock', labelBn: 'স্টক সংখ্যা আপডেট করুন' },
    ],
  },
  {
    id: 'activity',
    labelBn: 'কার্যক্রম ও লগ',
    iconName: 'Activity',
    items: [{ key: 'viewActivity', labelBn: 'স্টাফ ও দোকানের অ্যাক্টিভিটি লগ দেখুন' }],
  },
  {
    id: 'reports',
    labelBn: 'বিক্রয় ও রিপোর্ট',
    iconName: 'BarChart3',
    items: [
      { key: 'viewSalesReports', labelBn: 'বিক্রয় রিপোর্ট দেখুন' },
      { key: 'viewDashboardOverview', labelBn: 'ড্যাশবোর্ড সারাংশ দেখুন' },
      { key: 'buildReports', labelBn: 'কাস্টম রিপোর্ট তৈরি করুন' },
    ],
  },
  {
    id: 'alerts',
    labelBn: 'নোটিফিকেশন ও অ্যালার্ট',
    iconName: 'Bell',
    items: [{ key: 'sendWhatsAppAlerts', labelBn: 'অ্যালার্ট ও নোটিফিকেশন পাঠান' }],
  },
];

export const STANDARD_INTEGRATION_PERMISSION_KEYS: string[] =
  STANDARD_INTEGRATION_PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key));

export function createAllOffPermissionsMap(): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const key of STANDARD_INTEGRATION_PERMISSION_KEYS) {
    out[key] = false;
  }
  return out;
}

export interface CustomIntegrationEntry {
  id: string;
  name: string;
  kind: IntegrationKind;
  connectionType: CustomConnectionType;
  webhookDirection?: WebhookDirection;
  incomingWebhookPath?: string;
  enforcementState?: PermissionEnforcementState;
  publicConfig: Record<string, any>;
  secretMeta: Record<string, SecretMaskMeta>;
  status: IntegrationConnectionStatus;
  disconnected: boolean;
  permissionsSectionKey: string;
  callCount?: number;
  lastTestedAt?: string | null;
  lastTestOk?: boolean;
  lastTestMessageBn?: string;
  lastSuccessAt?: string | null;
  lastActivityAt?: string | null;
  lastActivitySummary?: string | null;
  connectedAt?: string | null;
  createdAt: string;
}

export interface AlertWarningEntry {
  id: string;
  integrationId: string;
  integrationName: string;
  kind: IntegrationKind;
  messageBn: string;
  details?: string;
  createdAt: string;
  resolved: boolean;
  resolvedAt?: string | null;
  actor?: string;
}

export interface IntegrationPublicState {
  id: string;
  name: string;
  kind: IntegrationKind;
  kindLabelBn: string;
  status: IntegrationConnectionStatus;
  disconnected: boolean;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessageBn: string | null;
  lastSuccessAt?: string | null;
  lastActivityAt: string | null;
  lastActivitySummary: string | null;
  callCount?: number;
  connectedAt?: string | null;
  publicConfig: Record<string, any>;
  secretMeta: Record<string, SecretMaskMeta>;
  extraMetrics?: Record<string, any>;
  permissionsSectionKey: string;
  gatedSidebarTab?: string;
  isCustom?: boolean;
  customConnectionType?: CustomConnectionType;
  webhookDirection?: WebhookDirection;
  incomingWebhookPath?: string;
  enforcementState?: PermissionEnforcementState;
  customCourierMode?: 'api_key' | 'client_credentials' | 'webhook';
  ownerAction?: string | null;
}

export const INTEGRATION_KIND_ORDER: IntegrationKind[] = [
  'payment',
  'courier',
  'communication',
  'ads',
  'ai',
  'files',
  'security',
];

export const INTEGRATION_KIND_META: Record<
  IntegrationKind,
  { sectionTitleBn: string; chipLabelBn: string; order: number }
> = {
  payment: { sectionTitleBn: 'পেমেন্ট', chipLabelBn: 'পেমেন্ট', order: 1 },
  courier: { sectionTitleBn: 'কুরিয়ার', chipLabelBn: 'কুরিয়ার', order: 2 },
  communication: { sectionTitleBn: 'যোগাযোগ', chipLabelBn: 'যোগাযোগ', order: 3 },
  ads: { sectionTitleBn: 'বিজ্ঞাপন', chipLabelBn: 'বিজ্ঞাপন', order: 4 },
  ai: { sectionTitleBn: 'AI', chipLabelBn: 'AI', order: 5 },
  files: { sectionTitleBn: 'ফাইল ও নিরাপত্তা', chipLabelBn: 'ফাইল', order: 6 },
  security: { sectionTitleBn: 'ফাইল ও নিরাপত্তা', chipLabelBn: 'নিরাপত্তা', order: 7 },
};

export interface IntegrationPermissionItemDef {
  key: string;
  labelBn: string;
  enforced: boolean;
  enforcedHintBn?: string;
}

export interface IntegrationPermissionFolderDef {
  id: string;
  labelBn: string;
  iconName:
    | 'Package'
    | 'Truck'
    | 'ShieldAlert'
    | 'Wallet'
    | 'Database'
    | 'Bell'
    | 'Send'
    | 'Mail'
    | 'MessageCircle'
    | 'CreditCard'
    | 'Target'
    | 'Bot'
    | 'ShieldCheck'
    | 'ShoppingBag'
    | 'Boxes'
    | 'Activity'
    | 'BarChart3'
    | 'Folder';
  items: IntegrationPermissionItemDef[];
}

export interface CustomPermissionFolderDef {
  id: string;
  labelBn: string;
  iconName?: string;
  createdAt: string;
}

export interface CustomPermissionItemDef {
  id: string;
  key: string;
  labelBn: string;
  folderId: string;
  targetIntegrationId: string;
  targetActionKey: string;
  enabled: boolean;
  createdAt: string;
}

export interface CustomPermissionSectionDef {
  id: string;
  nameBn: string;
  iconKey: string;
  linkedIntegrationId?: string;
  createdAt: string;
}

export interface IntegrationActionOption {
  integrationId: string;
  integrationNameBn: string;
  actionKey: string;
  actionLabelBn: string;
  enforced: boolean;
}

export const STEADFAST_PERMISSION_FOLDERS: IntegrationPermissionFolderDef[] = [
  {
    id: 'booking',
    labelBn: 'বুকিং',
    iconName: 'Package',
    items: [
      { key: 'book_parcel', labelBn: 'পার্সেল বুক করা যাবে', enforced: true },
      { key: 'bulk_booking', labelBn: 'বাল্ক বুকিং করা যাবে', enforced: true },
      { key: 'cancel_booking', labelBn: 'বুকিং বাতিল করা যাবে', enforced: true },
    ],
  },
  {
    id: 'tracking',
    labelBn: 'ট্র্যাকিং',
    iconName: 'Truck',
    items: [
      { key: 'webhook_status_updates', labelBn: 'কুরিয়ার থেকে স্ট্যাটাস আপডেট নেওয়া যাবে', enforced: true },
      { key: 'view_tracking', labelBn: 'ট্র্যাকিং তথ্য দেখা যাবে', enforced: true },
    ],
  },
  {
    id: 'fraud_check',
    labelBn: 'ফ্রড চেক',
    iconName: 'ShieldAlert',
    items: [
      { key: 'fraud_check', labelBn: 'এই কুরিয়ারের ডেটা দিয়ে নম্বর যাচাই করা যাবে', enforced: true },
    ],
  },
  {
    id: 'money',
    labelBn: 'টাকা',
    iconName: 'Wallet',
    items: [
      { key: 'cod_settlement', labelBn: 'COD সেটেলমেন্টের তথ্য নেওয়া যাবে', enforced: true },
      { key: 'courier_khata_sync', labelBn: 'কুরিয়ার খাতায় হিসাব যাবে', enforced: true },
    ],
  },
  {
    id: 'outbound_data',
    labelBn: 'ডেটা যা যাবে',
    iconName: 'Database',
    items: [
      { key: 'send_customer_name', labelBn: 'কাস্টমারের নাম', enforced: true },
      { key: 'send_customer_phone', labelBn: 'ফোন নম্বর', enforced: true },
      { key: 'send_customer_address', labelBn: 'ঠিকানা', enforced: true },
      { key: 'send_order_amount', labelBn: 'অর্ডারের টাকার পরিমাণ', enforced: true },
    ],
  },
];

const COURIER_COMMON_FOLDERS = (nameBn: string, hasFraud = false): IntegrationPermissionFolderDef[] => [
  {
    id: 'booking',
    labelBn: 'বুকিং',
    iconName: 'Package',
    items: [
      { key: 'book_parcel', labelBn: 'পার্সেল বুক করা যাবে', enforced: true },
      { key: 'bulk_booking', labelBn: 'বাল্ক বুকিং করা যাবে', enforced: true },
      { key: 'cancel_booking', labelBn: 'বুকিং বাতিল করা যাবে', enforced: true },
    ],
  },
  {
    id: 'tracking',
    labelBn: 'ট্র্যাকিং',
    iconName: 'Truck',
    items: [
      { key: 'webhook_status_updates', labelBn: 'কুরিয়ার থেকে স্ট্যাটাস আপডেট নেওয়া যাবে', enforced: true },
      { key: 'view_tracking', labelBn: 'ট্র্যাকিং তথ্য দেখা যাবে', enforced: true },
    ],
  },
  ...(hasFraud
    ? [
        {
          id: 'fraud_check',
          labelBn: 'ফ্রড চেক',
          iconName: 'ShieldAlert' as const,
          items: [
            { key: 'fraud_check', labelBn: `${nameBn}-এর ডেটা দিয়ে নম্বর যাচাই করা যাবে`, enforced: false },
          ],
        },
      ]
    : []),
  {
    id: 'money',
    labelBn: 'টাকা',
    iconName: 'Wallet',
    items: [
      { key: 'cod_settlement', labelBn: 'COD সেটেলমেন্টের তথ্য নেওয়া যাবে', enforced: true },
      { key: 'courier_khata_sync', labelBn: 'কুরিয়ার খাতায় হিসাব যাবে', enforced: true },
    ],
  },
  {
    id: 'outbound_data',
    labelBn: 'ডেটা যা যাবে',
    iconName: 'Database',
    items: [
      { key: 'send_customer_name', labelBn: 'কাস্টমারের নাম', enforced: true },
      { key: 'send_customer_phone', labelBn: 'ফোন নম্বর', enforced: true },
      { key: 'send_customer_address', labelBn: 'ঠিকানা', enforced: true },
      { key: 'send_order_amount', labelBn: 'অর্ডারের টাকার পরিমাণ', enforced: true },
    ],
  },
];

const PAYMENT_GATEWAY_FOLDERS: IntegrationPermissionFolderDef[] = [
  {
    id: 'checkout',
    labelBn: 'পেমেন্ট গ্রহণ',
    iconName: 'CreditCard',
    items: [
      { key: 'accept_checkout_payment', labelBn: 'চেকআউটে অনলাইন পেমেন্ট নেওয়া যাবে', enforced: false },
      { key: 'accept_advance_payment', labelBn: 'ডেলিভারি চার্জ অগ্রিম নেওয়া যাবে', enforced: false },
    ],
  },
  {
    id: 'verification',
    labelBn: 'যাচাই ও রিফান্ড',
    iconName: 'ShieldCheck',
    items: [
      { key: 'verify_transaction', labelBn: 'পেমেন্ট ট্রানজেকশন যাচাই করা যাবে', enforced: false },
      { key: 'callback_webhook', labelBn: 'পেমেন্ট কলব্যাক আপডেট নেওয়া যাবে', enforced: false },
    ],
  },
  {
    id: 'outbound_data',
    labelBn: 'ডেটা যা যাবে',
    iconName: 'Database',
    items: [
      { key: 'send_order_amount', labelBn: 'অর্ডারের টাকার পরিমাণ', enforced: false },
      { key: 'send_customer_phone', labelBn: 'কাস্টমারের ফোন নম্বর', enforced: false },
    ],
  },
];

const WHATSAPP_PERMISSION_FOLDERS: IntegrationPermissionFolderDef[] = [
  {
    id: 'customer_messages',
    labelBn: 'কাস্টমার মেসেজ',
    iconName: 'MessageCircle',
    items: [
      { key: 'send_customer_messages', labelBn: 'কাস্টমারকে WhatsApp মেসেজ পাঠানো যাবে', enforced: true },
      { key: 'send_order_status_updates', labelBn: 'অর্ডার স্ট্যাটাস আপডেট পাঠানো যাবে', enforced: true },
      { key: 'send_tracking_updates', labelBn: 'কুরিয়ার ট্র্যাকিং লিংক পাঠানো যাবে', enforced: true },
    ],
  },
  {
    id: 'inbox_media',
    labelBn: 'ইনবক্স ও মিডিয়া',
    iconName: 'Send',
    items: [
      { key: 'reply_inbox', labelBn: 'ইনবক্স থেকে সরাসরি রিপ্লাই দেওয়া যাবে', enforced: true },
      { key: 'send_media_messages', labelBn: 'ছবি ও ডকুমেন্ট ফাইল পাঠানো যাবে', enforced: true },
      { key: 'send_direct_link', labelBn: 'wa.me ডিরেক্ট লিংক লগ করা যাবে', enforced: true },
    ],
  },
  {
    id: 'admin_alerts',
    labelBn: 'অ্যাডমিন ও স্টাফ অ্যালার্ট',
    iconName: 'Bell',
    items: [
      { key: 'send_admin_alerts', labelBn: 'নতুন অর্ডার ও স্টাফ অ্যালার্ট পাঠানো যাবে', enforced: true },
      { key: 'send_alert_center', labelBn: 'অ্যালার্ট সেন্টার জরুরি সতর্কতা পাঠানো যাবে', enforced: true },
    ],
  },
  {
    id: 'outbound_data',
    labelBn: 'ডেটা যা যাবে',
    iconName: 'Database',
    items: [
      { key: 'send_customer_name', labelBn: 'কাস্টমারের নাম', enforced: true },
      { key: 'send_order_amount', labelBn: 'অর্ডারের টাকার পরিমাণ', enforced: true },
    ],
  },
];

const ADS_PERMISSION_FOLDERS = (platformLabel: string): IntegrationPermissionFolderDef[] => [
  {
    id: 'events',
    labelBn: 'ইভেন্ট ট্র্যাকিং',
    iconName: 'Target',
    items: [
      { key: 'track_page_view', labelBn: `${platformLabel}-এ পেজ ভিজিট ইভেন্ট যাবে`, enforced: false },
      { key: 'track_add_to_cart', labelBn: 'কার্টে যোগ করার ইভেন্ট যাবে', enforced: false },
      { key: 'track_purchase', labelBn: 'সফল অর্ডার (Purchase) ইভেন্ট যাবে', enforced: false },
    ],
  },
  {
    id: 'outbound_data',
    labelBn: 'ডেটা যা যাবে',
    iconName: 'Database',
    items: [
      { key: 'send_hashed_phone', labelBn: 'হ্যাশ করা ফোন নম্বর', enforced: false },
      { key: 'send_hashed_email', labelBn: 'হ্যাশ করা ইমেইল', enforced: false },
      { key: 'send_order_value', labelBn: 'অর্ডারের টাকার পরিমাণ', enforced: false },
    ],
  },
  {
    id: 'alerts',
    labelBn: 'অ্যালার্ট ও রিপোর্ট',
    iconName: 'Bell',
    items: [
      { key: 'sync_test_events', labelBn: 'টেস্ট ইভেন্ট যাচাই করা যাবে', enforced: true },
    ],
  },
];

export const INTEGRATION_DERIVED_PERMISSION_FOLDERS: Record<string, IntegrationPermissionFolderDef[]> = {
  steadfast: STEADFAST_PERMISSION_FOLDERS,
  pathao: COURIER_COMMON_FOLDERS('Pathao'),
  redx: COURIER_COMMON_FOLDERS('RedX'),
  carrybee: COURIER_COMMON_FOLDERS('CarryBee'),
  bkash: PAYMENT_GATEWAY_FOLDERS,
  nagad: PAYMENT_GATEWAY_FOLDERS,
  rocket: PAYMENT_GATEWAY_FOLDERS,
  sslcommerz: PAYMENT_GATEWAY_FOLDERS,
  shurjopay: PAYMENT_GATEWAY_FOLDERS,
  aamarpay: PAYMENT_GATEWAY_FOLDERS,
  payverify: [
    {
      id: 'number_sync',
      labelBn: 'নম্বর সিঙ্ক',
      iconName: 'CreditCard',
      items: [
        { key: 'sync_numbers', labelBn: 'নম্বর সিঙ্ক চালু', enforced: true },
      ],
    },
    {
      id: 'checkout_verify',
      labelBn: 'চেকআউট যাচাই',
      iconName: 'ShieldCheck',
      items: [
        { key: 'verify_checkout_payment', labelBn: 'Checkout-এ PayVerify যাচাই চালু', enforced: true },
      ],
    },
  ],
  whatsapp: WHATSAPP_PERMISSION_FOLDERS,
  resend: [
    {
      id: 'email_dispatch',
      labelBn: 'ইমেইল পাঠানো',
      iconName: 'Mail',
      items: [
        { key: 'send_alert_emails', labelBn: 'অ্যালার্ট সেন্টার ইমেইল পাঠানো যাবে', enforced: true },
        { key: 'send_test_emails', labelBn: 'টেস্ট ইমেইল পাঠানো যাবে', enforced: true },
      ],
    },
    {
      id: 'outbound_data',
      labelBn: 'ডেটা যা যাবে',
      iconName: 'Database',
      items: [
        { key: 'send_alert_details', labelBn: 'সিস্টেম সতর্কতার বিবরণ', enforced: true },
      ],
    },
    {
      id: 'alerts',
      labelBn: 'অ্যালার্ট ও লগ',
      iconName: 'Bell',
      items: [
        { key: 'log_delivery_warnings', labelBn: 'ইমেইল ব্যর্থ হলে সতর্কতা দেখানো যাবে', enforced: true },
      ],
    },
  ],
  mailchimp: [
    {
      id: 'audience_sync',
      labelBn: 'সাবস্ক্রাইবার সিঙ্ক',
      iconName: 'Users' as any,
      items: [
        { key: 'sync_subscribers', labelBn: 'নিউজলেটার সাবস্ক্রাইবার সিঙ্ক করা যাবে', enforced: true },
      ],
    },
    {
      id: 'campaigns',
      labelBn: 'ক্যাম্পেইন ও অফার',
      iconName: 'Send',
      items: [
        { key: 'send_bulk_offer', labelBn: 'বাল্ক অফার ইমেইল পাঠানো যাবে', enforced: true },
      ],
    },
    {
      id: 'outbound_data',
      labelBn: 'ডেটা যা যাবে',
      iconName: 'Database',
      items: [
        { key: 'send_subscriber_email', labelBn: 'সাবস্ক্রাইবারের ইমেইল', enforced: true },
        { key: 'send_subscriber_name', labelBn: 'সাবস্ক্রাইবারের নাম', enforced: true },
      ],
    },
  ],
  messenger: [
    {
      id: 'messaging',
      labelBn: 'ইনবক্স ও মেসেজ',
      iconName: 'MessageCircle',
      items: [
        { key: 'read_page_inbox', labelBn: 'পেজের মেসেজ দেখা যাবে', enforced: false },
        { key: 'reply_page_inbox', labelBn: 'পেজ ইনবক্স থেকে উত্তর দেওয়া যাবে', enforced: false },
      ],
    },
    {
      id: 'outbound_data',
      labelBn: 'ডেটা যা যাবে',
      iconName: 'Database',
      items: [
        { key: 'send_order_reference', labelBn: 'অর্ডার নম্বর ও স্ট্যাটাস তথ্য', enforced: false },
      ],
    },
    {
      id: 'alerts',
      labelBn: 'অ্যালার্ট',
      iconName: 'Bell',
      items: [
        { key: 'new_message_alert', labelBn: 'নতুন ইনবক্স মেসেজের অ্যালার্ট দেখাবে', enforced: false },
      ],
    },
  ],
  fcm_push: [
    {
      id: 'push_send',
      labelBn: 'পুশ নোটিফিকেশন',
      iconName: 'Bell',
      items: [
        { key: 'send_order_push', labelBn: 'অর্ডার আপডেট পুশ নোটিফিকেশন যাবে', enforced: false },
        { key: 'send_promo_push', labelBn: 'অফার ও ক্যাম্পেইন পুশ পাঠানো যাবে', enforced: false },
      ],
    },
    {
      id: 'tokens',
      labelBn: 'ডিভাইস টোকেন',
      iconName: 'Database',
      items: [
        { key: 'store_browser_tokens', labelBn: 'ভিজিটর ডিভাইস টোকেন সংরক্ষণ করা যাবে', enforced: true },
      ],
    },
    {
      id: 'alerts',
      labelBn: 'অ্যালার্ট',
      iconName: 'ShieldCheck',
      items: [
        { key: 'notify_token_errors', labelBn: 'টোকেন ব্যর্থ হলে সতর্কতা লগ হবে', enforced: false },
      ],
    },
  ],
  meta_ads: ADS_PERMISSION_FOLDERS('Facebook Pixel + CAPI'),
  tiktok_ads: ADS_PERMISSION_FOLDERS('TikTok Events API'),
  google_ads: ADS_PERMISSION_FOLDERS('Google Ads & GA4'),
  meta_catalogue: [
    {
      id: 'catalogue_sync',
      labelBn: 'ক্যাটালগ সিঙ্ক',
      iconName: 'ShoppingBag',
      items: [
        { key: 'sync_products', labelBn: 'দোকানের পণ্য Meta ক্যাটালগে সিঙ্ক হবে', enforced: false },
        { key: 'sync_stock_price', labelBn: 'দাম ও স্টক আপডেট সিঙ্ক হবে', enforced: false },
      ],
    },
    {
      id: 'outbound_data',
      labelBn: 'ডেটা যা যাবে',
      iconName: 'Database',
      items: [
        { key: 'send_product_title_price', labelBn: 'পণ্যের নাম, ছবি ও দাম', enforced: false },
      ],
    },
    {
      id: 'alerts',
      labelBn: 'অ্যালার্ট',
      iconName: 'Bell',
      items: [
        { key: 'alert_feed_errors', labelBn: 'ক্যাটালগ ফিড ত্রুটিতে অ্যালার্ট দেখানো যাবে', enforced: false },
      ],
    },
  ],
  gemini: [
    {
      id: 'chatbot_replies',
      labelBn: 'AI উত্তর ও চ্যাটবট',
      iconName: 'Bot',
      items: [
        { key: 'answer_customer_chat', labelBn: 'কাস্টমার চ্যাটবটে AI উত্তর দেবে', enforced: true },
        { key: 'suggest_products', labelBn: 'কাস্টমারকে পণ্য সাজেশন দেবে', enforced: true },
      ],
    },
    {
      id: 'outbound_data',
      labelBn: 'ডেটা যা যাবে',
      iconName: 'Database',
      items: [
        { key: 'send_catalog_context', labelBn: 'পণ্যের নাম ও দামের তথ্য', enforced: true },
        { key: 'send_order_status_context', labelBn: 'অর্ডার স্ট্যাটাসের তথ্য', enforced: false },
      ],
    },
    {
      id: 'alerts',
      labelBn: 'অ্যালার্ট ও সুরক্ষা',
      iconName: 'Bell',
      items: [
        { key: 'notify_ai_failure', labelBn: 'AI সার্ভারে সমস্যা হলে অ্যালার্ট দেখানো যাবে', enforced: true },
      ],
    },
  ],
  openai: [
    {
      id: 'chatbot_replies',
      labelBn: 'AI উত্তর ও চ্যাটবট',
      iconName: 'Bot',
      items: [
        { key: 'answer_customer_chat', labelBn: 'কাস্টমার চ্যাটবটে GPT উত্তর দেবে', enforced: true },
        { key: 'suggest_products', labelBn: 'কাস্টমারকে পণ্য সাজেশন দেবে', enforced: true },
      ],
    },
    {
      id: 'outbound_data',
      labelBn: 'ডেটা যা যাবে',
      iconName: 'Database',
      items: [
        { key: 'send_catalog_context', labelBn: 'পণ্যের নাম ও দামের তথ্য', enforced: true },
      ],
    },
      {
        id: 'alerts',
        labelBn: 'অ্যালার্ট ও সুরক্ষা',
        iconName: 'Bell',
        items: [
          { key: 'notify_ai_failure', labelBn: 'OpenAI ব্যর্থ হলে অ্যালার্ট দেখানো যাবে', enforced: true },
        ],
      },
    ],
  xadik_ai: [
    {
      id: 'store_connect',
      labelBn: 'স্টোর কানেক্ট API',
      iconName: 'Bot',
      items: [
        { key: 'allow_store_connect', labelBn: 'XADIK AI Store Connect API অনুমোদন', enforced: false },
      ],
    },
    {
      id: 'storefront_widget',
      labelBn: 'স্টোরফ্রন্ট উইজেট',
      iconName: 'ShieldCheck',
      items: [
        { key: 'enable_storefront_widget', labelBn: 'স্টোরফ্রন্ট XADIK চ্যাট উইজেট চালু', enforced: true },
      ],
    },
  ],
  cloudinary: [
    {
      id: 'media_upload',
      labelBn: 'ছবি ও মিডিয়া আপলোড',
      iconName: 'Folder',
      items: [
        { key: 'upload_product_images', labelBn: 'পণ্যের ছবি আপলোড করা যাবে', enforced: false },
        { key: 'optimize_cdn_delivery', labelBn: 'CDN অপ্টিমাইজড ছবি দেখানো যাবে', enforced: false },
      ],
    },
    {
      id: 'outbound_data',
      labelBn: 'ডেটা যা যাবে',
      iconName: 'Database',
      items: [
        { key: 'send_image_files', labelBn: 'আপলোড করা ছবি ও ফাইল', enforced: false },
      ],
    },
    {
      id: 'alerts',
      labelBn: 'অ্যালার্ট',
      iconName: 'Bell',
      items: [
        { key: 'alert_upload_errors', labelBn: 'আপলোড ব্যর্থ হলে অ্যালার্ট দেখাবে', enforced: false },
      ],
    },
  ],
  imgbb: [
    {
      id: 'media_upload',
      labelBn: 'ছবি আপলোড',
      iconName: 'Folder',
      items: [
        { key: 'upload_product_images', labelBn: 'পণ্যের ছবি ImgBB-তে আপলোড করা যাবে', enforced: false },
      ],
    },
    {
      id: 'outbound_data',
      labelBn: 'ডেটা যা যাবে',
      iconName: 'Database',
      items: [
        { key: 'send_image_files', labelBn: 'আপলোড করা ছবির ফাইল', enforced: false },
      ],
    },
    {
      id: 'alerts',
      labelBn: 'অ্যালার্ট',
      iconName: 'Bell',
      items: [
        { key: 'alert_upload_errors', labelBn: 'আপলোড ব্যর্থ হলে অ্যালার্ট দেখাবে', enforced: false },
      ],
    },
  ],
  google_drive: [
    {
      id: 'backup',
      labelBn: 'ফাইল ব্যাকআপ',
      iconName: 'Folder',
      items: [
        { key: 'backup_receipts', labelBn: 'অর্ডার রসিদ ড্রাইভে ব্যাকআপ করা যাবে', enforced: false },
        { key: 'backup_review_photos', labelBn: 'রিভিউ ছবি ড্রাইভে সংরক্ষণ করা যাবে', enforced: false },
      ],
    },
    {
      id: 'outbound_data',
      labelBn: 'ডেটা যা যাবে',
      iconName: 'Database',
      items: [
        { key: 'send_invoice_pdf', labelBn: 'অর্ডার ইনভয়েস ফাইল', enforced: false },
      ],
    },
    {
      id: 'alerts',
      labelBn: 'অ্যালার্ট',
      iconName: 'Bell',
      items: [
        { key: 'alert_backup_errors', labelBn: 'ব্যাকআপ ব্যর্থ হলে সতর্কতা দেখানো যাবে', enforced: false },
      ],
    },
  ],
  turnstile: [
    {
      id: 'form_protection',
      labelBn: 'ফর্ম সুরক্ষা',
      iconName: 'ShieldCheck',
      items: [
        { key: 'protect_checkout', labelBn: 'চেকআউট ফর্ম বট থেকে সুরক্ষিত থাকবে', enforced: true },
        { key: 'protect_login', labelBn: 'লগইন ফর্ম বট থেকে সুরক্ষিত থাকবে', enforced: true },
        { key: 'protect_register', labelBn: 'রেজিস্ট্রেশন ফর্ম বট থেকে সুরক্ষিত থাকবে', enforced: true },
      ],
    },
    {
      id: 'outbound_data',
      labelBn: 'ডেটা যা যাবে',
      iconName: 'Database',
      items: [
        { key: 'send_verification_token', labelBn: 'Turnstile ভেরিফিকেশন টোকেন ও IP', enforced: true },
      ],
    },
    {
      id: 'alerts',
      labelBn: 'অ্যালার্ট',
      iconName: 'Bell',
      items: [
        { key: 'log_blocked_bots', labelBn: 'বট ব্লক হলে অ্যাক্টিভিটি লগে দেখাবে', enforced: false },
      ],
    },
  ],
};

export function getDerivedPermissionFoldersForIntegration(
  integrationId: string,
  options?: { isCustom?: boolean; isCustomCourier?: boolean; name?: string }
): IntegrationPermissionFolderDef[] {
  const cleanId = String(integrationId || '').trim().toLowerCase();
  if (INTEGRATION_DERIVED_PERMISSION_FOLDERS[cleanId]) {
    return INTEGRATION_DERIVED_PERMISSION_FOLDERS[cleanId];
  }
  if (options?.isCustomCourier) {
    return COURIER_COMMON_FOLDERS(options?.name || 'Custom Courier');
  }
  return STANDARD_INTEGRATION_PERMISSION_GROUPS.map((grp) => ({
    id: grp.id,
    labelBn: grp.labelBn,
    iconName: grp.iconName,
    items: grp.items.map((it) => ({
      key: it.key,
      labelBn: it.labelBn,
      enforced: true,
    })),
  }));
}

export function createDefaultBuiltInPermissionsMap(
  integrationId: string,
  options?: { isCustom?: boolean; isCustomCourier?: boolean }
): Record<string, boolean> {
  if (options?.isCustom) {
    return createAllOffPermissionsMap();
  }
  const folders = getDerivedPermissionFoldersForIntegration(integrationId, options);
  const out: Record<string, boolean> = {};
  for (const f of folders) {
    for (const item of f.items) {
      out[item.key] = true;
    }
  }
  return out;
}

export const INTEGRATION_ACTION_CATALOGUE: IntegrationActionOption[] = [
  { integrationId: 'steadfast', integrationNameBn: 'SteadFast', actionKey: 'book_parcel', actionLabelBn: 'পার্সেল বুক করা', enforced: true },
  { integrationId: 'steadfast', integrationNameBn: 'SteadFast', actionKey: 'bulk_booking', actionLabelBn: 'বাল্ক বুকিং করা', enforced: true },
  { integrationId: 'steadfast', integrationNameBn: 'SteadFast', actionKey: 'cancel_booking', actionLabelBn: 'বুকিং বাতিল করা', enforced: true },
  { integrationId: 'steadfast', integrationNameBn: 'SteadFast', actionKey: 'fraud_check', actionLabelBn: 'ফ্রড চেক করা', enforced: true },
  { integrationId: 'steadfast', integrationNameBn: 'SteadFast', actionKey: 'view_tracking', actionLabelBn: 'ট্র্যাকিং তথ্য দেখা', enforced: true },
  { integrationId: 'steadfast', integrationNameBn: 'SteadFast', actionKey: 'webhook_status_updates', actionLabelBn: 'ওয়েবহুক স্ট্যাটাস আপডেট নেওয়া', enforced: true },
  { integrationId: 'pathao', integrationNameBn: 'Pathao', actionKey: 'book_parcel', actionLabelBn: 'Pathao পার্সেল বুক করা', enforced: true },
  { integrationId: 'pathao', integrationNameBn: 'Pathao', actionKey: 'view_tracking', actionLabelBn: 'Pathao ট্র্যাকিং দেখা', enforced: true },
  { integrationId: 'redx', integrationNameBn: 'RedX', actionKey: 'book_parcel', actionLabelBn: 'RedX পার্সেল বুক করা', enforced: true },
  { integrationId: 'carrybee', integrationNameBn: 'CarryBee', actionKey: 'book_parcel', actionLabelBn: 'CarryBee পার্সেল বুক করা', enforced: true },
  { integrationId: 'whatsapp', integrationNameBn: 'WhatsApp', actionKey: 'send_customer_messages', actionLabelBn: 'কাস্টমারকে WhatsApp মেসেজ পাঠানো', enforced: true },
  { integrationId: 'whatsapp', integrationNameBn: 'WhatsApp', actionKey: 'send_admin_alerts', actionLabelBn: 'অ্যাডমিন WhatsApp অ্যালার্ট পাঠানো', enforced: true },
  { integrationId: 'telegram', integrationNameBn: 'Telegram', actionKey: 'send_alerts', actionLabelBn: 'Telegram অ্যালার্ট পাঠানো', enforced: true },
  { integrationId: 'sms_gateway', integrationNameBn: 'SMS Gateway', actionKey: 'send_order_sms', actionLabelBn: 'অর্ডার SMS পাঠানো', enforced: true },
  { integrationId: 'gmail', integrationNameBn: 'Gmail', actionKey: 'send_email', actionLabelBn: 'অ্যালার্ট ইমেইল পাঠানো', enforced: true },
  { integrationId: 'resend', integrationNameBn: 'Resend', actionKey: 'send_alert_emails', actionLabelBn: 'Resend জরুরি ইমেইল পাঠানো', enforced: true },
  { integrationId: 'mailchimp', integrationNameBn: 'Mailchimp', actionKey: 'sync_subscribers', actionLabelBn: 'সাবস্ক্রাইবার সিঙ্ক করা', enforced: true },
  { integrationId: 'gemini', integrationNameBn: 'Gemini', actionKey: 'answer_customer_chat', actionLabelBn: 'চ্যাটবট AI উত্তর দেওয়া', enforced: true },
  { integrationId: 'payverify', integrationNameBn: 'PayVerify', actionKey: 'sync_numbers', actionLabelBn: 'পেমেন্ট নম্বর সিঙ্ক চালু', enforced: true },
  { integrationId: 'payverify', integrationNameBn: 'PayVerify', actionKey: 'verify_checkout_payment', actionLabelBn: 'Checkout-এ PayVerify যাচাই চালু', enforced: true },
  { integrationId: 'turnstile', integrationNameBn: 'Cloudflare Turnstile', actionKey: 'protect_checkout', actionLabelBn: 'চেকআউট ফর্ম সুরক্ষা', enforced: true },
  { integrationId: 'custom', integrationNameBn: 'নিজস্ব / Worker গার্ড', actionKey: 'viewOrders', actionLabelBn: 'Worker গার্ড অ্যাকশন অনুমোদন', enforced: true },
];

export const INTEGRATION_CATALOGUE: IntegrationCatalogueItem[] = [
  // =========================================================================
  // §A পেমেন্ট (Payment)
  // =========================================================================
  {
    id: 'bkash',
    name: 'bKash',
    kind: 'payment',
    kindLabelBn: 'পেমেন্ট',
    purposeBn: 'টোকেনাইজড বিকাশ পেমেন্ট গেটওয়ে (কোনো টেস্ট টাকা কাটা হয় না)',
    requirementsBn: [
      'Merchant Username',
      'Merchant Password',
      'App Key',
      'App Secret',
    ],
    whereToFindBn: [
      '১. bKash Merchant / PGW পোর্টালে লগইন করুন (merchant.bka.sh অথবা PGW ড্যাশবোর্ড)।',
      '২. Developer / API Credentials অংশে যান এবং Tokenized Checkout ক্রেডেনশিয়াল খুলুন।',
      '৩. Username, Password, App Key ও App Secret কপি করে নিচে দিন।',
    ],
    supportsSandboxToggle: true,
    permissionsSectionKey: 'PaymentGateways',
    ownerTabId: 'payment-gateways',
    ownerTabLabelBn: 'Payment Gateways ট্যাব',
    testMethodBn: 'bKash Tokenized Grant Token যাচাই (০ টাকা চার্জ)',
    fields: [
      { key: 'environment', labelBn: 'মোড', type: 'select', required: true, options: [{ value: 'sandbox', labelBn: 'টেস্ট মোড' }, { value: 'live', labelBn: 'লাইভ মোড' }] },
      { key: 'username', labelBn: 'Merchant Username', type: 'text', required: true, placeholder: 'bKash merchant username' },
      { key: 'password', labelBn: 'Merchant Password', type: 'password', secret: true, required: true, placeholder: 'Merchant password' },
      { key: 'appKey', labelBn: 'App Key', type: 'password', secret: true, required: true, placeholder: 'bKash App Key' },
      { key: 'appSecret', labelBn: 'App Secret', type: 'password', secret: true, required: true, placeholder: 'bKash App Secret' },
    ],
  },
  {
    id: 'nagad',
    name: 'Nagad',
    kind: 'payment',
    kindLabelBn: 'পেমেন্ট',
    purposeBn: 'নগদ অনলাইন মার্চেন্ট পেমেন্ট গেটওয়ে',
    requirementsBn: [
      'Merchant ID',
      'Merchant Number (মার্চেন্ট মোবাইল)',
      'Merchant Private Key ও Nagad Public Key (Key Pair)',
    ],
    whereToFindBn: [
      '১. Nagad Merchant Portal-এ লগইন করুন।',
      '২. Merchant Onboarding / API Integration মেনুতে আপনার Merchant ID ও নম্বর দেখুন।',
      '৩. পোর্টাল থেকে ডাউনলোড করা Private Key ও Nagad Public Key পেস্ট করুন।',
    ],
    supportsSandboxToggle: true,
    permissionsSectionKey: 'PaymentGateways',
    ownerTabId: 'payment-gateways',
    ownerTabLabelBn: 'Payment Gateways ট্যাব',
    testMethodBn: 'Nagad Key Pair ফরম্যাট ও গেটওয়ে রিচ যাচাই (০ টাকা চার্জ)',
    fields: [
      { key: 'environment', labelBn: 'মোড', type: 'select', required: true, options: [{ value: 'sandbox', labelBn: 'টেস্ট মোড' }, { value: 'live', labelBn: 'লাইভ মোড' }] },
      { key: 'merchantId', labelBn: 'Merchant ID', type: 'text', required: true, placeholder: 'Nagad Merchant ID' },
      { key: 'merchantNumber', labelBn: 'Merchant Number', type: 'text', required: true, placeholder: '01XXXXXXXXX' },
      { key: 'privateKey', labelBn: 'Merchant Private Key', type: 'password', secret: true, required: true, placeholder: 'RSA Private Key / PEM' },
      { key: 'publicKey', labelBn: 'Nagad Public Key', type: 'password', secret: true, required: true, placeholder: 'Nagad Public Key / PEM' },
    ],
  },
  {
    id: 'rocket',
    name: 'Rocket',
    kind: 'payment',
    kindLabelBn: 'পেমেন্ট',
    purposeBn: 'ডাচ-বাংলা রকেট মার্চেন্ট পেমেন্ট গেটওয়ে',
    requirementsBn: [
      'Rocket Merchant ID (Biller / Merchant Code)',
      'DBBL ইস্যুকৃত API Password / Secret Key',
    ],
    whereToFindBn: [
      '১. DBBL NexusPay / Rocket Merchant ইন্টিগ্রেশন চিঠি বা পোর্টাল খুলুন।',
      '২. ইস্যুকৃত Merchant ID ও DBBL API Key / Password কপি করুন।',
    ],
    permissionsSectionKey: 'PaymentGateways',
    ownerTabId: 'payment-gateways',
    ownerTabLabelBn: 'Payment Gateways ট্যাব',
    testMethodBn: 'DBBL Rocket ক্রেডেনশিয়াল ও এন্ডপয়েন্ট যাচাই (০ টাকা চার্জ)',
    fields: [
      { key: 'merchantId', labelBn: 'Merchant ID', type: 'text', required: true, placeholder: 'DBBL Rocket Merchant ID' },
      { key: 'dbblKey', labelBn: 'DBBL API Key / Password', type: 'password', secret: true, required: true, placeholder: 'DBBL ইস্যুকৃত কী' },
      { key: 'endpointUrl', labelBn: 'API Endpoint (ঐচ্ছিক)', type: 'url', placeholder: 'https://ecom.dutchbanglabank.com/...' },
    ],
  },
  {
    id: 'sslcommerz',
    name: 'SSLCommerz',
    kind: 'payment',
    kindLabelBn: 'পেমেন্ট',
    purposeBn: 'কার্ড, মোবাইল ব্যাংকিং ও নেট ব্যাংকিং পেমেন্ট গেটওয়ে',
    requirementsBn: ['Store ID', 'Store Password', 'Sandbox / Live মোড'],
    whereToFindBn: [
      '১. SSLCommerz Merchant Panel (merchant.sslcommerz.com) অথবা Sandbox (sandbox.sslcommerz.com) খুলুন।',
      '২. My Stores → API Credentials থেকে Store ID ও Store Password কপি করুন।',
    ],
    supportsSandboxToggle: true,
    permissionsSectionKey: 'PaymentGateways',
    ownerTabId: 'payment-gateways',
    ownerTabLabelBn: 'Payment Gateways ট্যাব',
    testMethodBn: 'SSLCommerz Validator API অথেনটিকেশন যাচাই (০ টাকা চার্জ)',
    fields: [
      { key: 'environment', labelBn: 'মোড', type: 'select', required: true, options: [{ value: 'sandbox', labelBn: 'টেস্ট মোড' }, { value: 'live', labelBn: 'লাইভ মোড' }] },
      { key: 'storeId', labelBn: 'Store ID', type: 'text', required: true, placeholder: 'আপনার SSLCommerz Store ID' },
      { key: 'storePassword', labelBn: 'Store Password', type: 'password', secret: true, required: true, placeholder: 'Store Password' },
    ],
  },
  {
    id: 'shurjopay',
    name: 'ShurjoPay',
    kind: 'payment',
    kindLabelBn: 'পেমেন্ট',
    purposeBn: 'সূর্যপে পেমেন্ট গেটওয়ে (Sandbox ও Live সমর্থিত)',
    requirementsBn: ['Merchant Username', 'Merchant Password', 'Sandbox / Live মোড'],
    whereToFindBn: [
      '১. ShurjoPay মার্চেন্ট প্যানেল অথবা ইমেইলে পাঠানো অনবোর্ডিং ডকুমেন্ট খুলুন।',
      '২. প্রদত্ত Merchant Username ও Password কপি করুন।',
    ],
    supportsSandboxToggle: true,
    permissionsSectionKey: 'PaymentGateways',
    ownerTabId: 'payment-gateways',
    ownerTabLabelBn: 'Payment Gateways ট্যাব',
    testMethodBn: 'ShurjoPay Token Auth API যাচাই (০ টাকা চার্জ)',
    fields: [
      { key: 'environment', labelBn: 'মোড', type: 'select', required: true, options: [{ value: 'sandbox', labelBn: 'টেস্ট মোড' }, { value: 'live', labelBn: 'লাইভ মোড' }] },
      { key: 'username', labelBn: 'Merchant Username', type: 'text', required: true, placeholder: 'ShurjoPay Username' },
      { key: 'password', labelBn: 'Merchant Password', type: 'password', secret: true, required: true, placeholder: 'ShurjoPay Password' },
    ],
  },
  {
    id: 'aamarpay',
    name: 'AamarPay',
    kind: 'payment',
    kindLabelBn: 'পেমেন্ট',
    purposeBn: 'আমারপে পেমেন্ট গেটওয়ে (বিকাশ, নগদ, কার্ড)',
    requirementsBn: ['Store ID', 'Signature Key'],
    whereToFindBn: [
      '১. AamarPay Merchant Dashboard (merchant.aamarpay.com)-এ লগইন করুন।',
      '২. Integration / API Key সেকশন থেকে Store ID ও Signature Key কপি করুন।',
    ],
    supportsSandboxToggle: true,
    permissionsSectionKey: 'PaymentGateways',
    ownerTabId: 'payment-gateways',
    ownerTabLabelBn: 'Payment Gateways ট্যাব',
    testMethodBn: 'AamarPay Transaction Verify এন্ডপয়েন্ট যাচাই (০ টাকা চার্জ)',
    fields: [
      { key: 'environment', labelBn: 'মোড', type: 'select', required: true, options: [{ value: 'sandbox', labelBn: 'টেস্ট মোড' }, { value: 'live', labelBn: 'লাইভ মোড' }] },
      { key: 'storeId', labelBn: 'Store ID', type: 'text', required: true, placeholder: 'AamarPay Store ID' },
      { key: 'signatureKey', labelBn: 'Signature Key', type: 'password', secret: true, required: true, placeholder: 'AamarPay Signature Key' },
    ],
  },
  {
    id: 'payverify',
    name: 'PayVerify',
    kind: 'payment',
    kindLabelBn: 'পেমেন্ট',
    purposeBn: 'দোকানের পেমেন্ট নম্বর সিঙ্ক ও স্বয়ংক্রিয় পেমেন্ট যাচাই Worker',
    requirementsBn: ['PayVerify Worker URL', 'Store Key'],
    whereToFindBn: [
      '১. আপনার PayVerify Cloudflare Worker URL (যেমন: https://payverify.yourname.workers.dev) দিন।',
      '২. PayVerify ড্যাশবোর্ডের Store Key নিচে দিন।',
    ],
    permissionsSectionKey: 'PayVerify',
    ownerTabId: 'payment-gateways',
    ownerTabLabelBn: 'Payment Gateways ট্যাব',
    testMethodBn: 'PayVerify /health যাচাই ও সংযুক্ত পেমেন্ট নম্বর সংগ্রহ',
    fields: [
      { key: 'workerUrl', labelBn: 'PayVerify Worker URL', type: 'url', required: true, placeholder: 'https://payverify.yourname.workers.dev' },
      { key: 'storeKey', labelBn: 'Store Key', type: 'password', secret: true, required: true, placeholder: 'আপনার Store Key' },
    ],
  },

  // =========================================================================
  // §B কুরিয়ার (Delivery)
  // =========================================================================
  {
    id: 'steadfast',
    name: 'SteadFast',
    kind: 'courier',
    kindLabelBn: 'কুরিয়ার',
    purposeBn: 'অটো পার্সেল বুকিং, ফ্রড চেক ও লাইভ ট্র্যাকিং ওয়েবহুক',
    requirementsBn: [
      'API Key',
      'Secret Key',
      'Webhook Secret / Bearer Token (স্ট্যাটাস কলব্যাকের জন্য ঐচ্ছিক)',
    ],
    whereToFindBn: [
      '১. SteadFast মার্চেন্ট পোর্টাল (portal.packzy.com অথবা steadfast.com.bd)-এ লগইন করুন।',
      '২. ডানপাশের প্রোফাইল → API সেকশনে যান।',
      '৩. API Key ও Secret Key কপি করুন; অটো স্ট্যাটাস আপডেটের জন্য Webhook Secret দিন।',
    ],
    permissionsSectionKey: 'DeliveryAndCouriers',
    ownerTabId: 'delivery',
    ownerTabLabelBn: 'Delivery & Couriers ট্যাব',
    testMethodBn: 'SteadFast get_balance API কল (কোনো পার্সেল বুক হয় না)',
    fields: [
      { key: 'baseUrl', labelBn: 'API Base URL', type: 'url', placeholder: 'https://portal.packzy.com/api/v1' },
      { key: 'apiKey', labelBn: 'API Key', type: 'password', secret: true, required: true, placeholder: 'SteadFast API Key' },
      { key: 'secretKey', labelBn: 'Secret Key', type: 'password', secret: true, required: true, placeholder: 'SteadFast Secret Key' },
      { key: 'webhookSecret', labelBn: 'Webhook Secret (ঐচ্ছিক)', type: 'password', secret: true, placeholder: 'স্ট্যাটাস ওয়েবহুক যাচাই টোকেন' },
    ],
  },
  {
    id: 'pathao',
    name: 'Pathao',
    kind: 'courier',
    kindLabelBn: 'কুরিয়ার',
    purposeBn: 'পাঠাও কুরিয়ার বুকিং ও জোন ভিত্তিক ডেলিভারি',
    requirementsBn: [
      'Client ID',
      'Client Secret',
      'Merchant Username ও Password',
      'Store ID',
    ],
    whereToFindBn: [
      '১. Pathao Merchant Panel (merchant.pathao.com)-এ লগইন করুন।',
      '২. Developers / Open API সেকশন থেকে Client ID ও Client Secret নিন।',
      '৩. আপনার প্যানেলের Store List থেকে Store ID কপি করুন।',
    ],
    permissionsSectionKey: 'DeliveryAndCouriers',
    ownerTabId: 'delivery',
    ownerTabLabelBn: 'Delivery & Couriers ট্যাব',
    testMethodBn: 'Pathao OAuth Issue Token API যাচাই (কোনো পার্সেল বুক হয় না)',
    fields: [
      { key: 'baseUrl', labelBn: 'API Base URL', type: 'url', placeholder: 'https://api-hermes.pathao.com' },
      { key: 'clientId', labelBn: 'Client ID', type: 'text', required: true, placeholder: 'Pathao Client ID' },
      { key: 'clientSecret', labelBn: 'Client Secret', type: 'password', secret: true, required: true, placeholder: 'Pathao Client Secret' },
      { key: 'username', labelBn: 'Merchant Username / Email', type: 'text', required: true, placeholder: 'Pathao মার্চেন্ট ইমেইল/ইউজারনেম' },
      { key: 'password', labelBn: 'Merchant Password', type: 'password', secret: true, required: true, placeholder: 'Pathao মার্চেন্ট পাসওয়ার্ড' },
      { key: 'storeId', labelBn: 'Store ID', type: 'text', required: true, placeholder: 'যেমন: 123456' },
    ],
  },
  {
    id: 'redx',
    name: 'RedX',
    kind: 'courier',
    kindLabelBn: 'কুরিয়ার',
    purposeBn: 'রেডএক্স পার্সেল বুকিং ও এরিয়া লিস্ট সিঙ্ক',
    requirementsBn: ['RedX API Access Token', 'Pickup Store ID (ঐচ্ছিক)'],
    whereToFindBn: [
      '১. RedX Merchant Panel (redx.com.bd)-এ লগইন করুন।',
      '২. Open API / Developer Settings থেকে Access Token জেনারেট করে কপি করুন।',
    ],
    permissionsSectionKey: 'DeliveryAndCouriers',
    ownerTabId: 'delivery',
    ownerTabLabelBn: 'Delivery & Couriers ট্যাব',
    testMethodBn: 'RedX /areas API কল যাচাই (কোনো পার্সেল বুক হয় না)',
    fields: [
      { key: 'baseUrl', labelBn: 'API Base URL', type: 'url', placeholder: 'https://openapi.redx.com.bd/v1.0.0-beta' },
      { key: 'accessToken', labelBn: 'API Access Token', type: 'password', secret: true, required: true, placeholder: 'RedX Bearer Access Token' },
      { key: 'storeId', labelBn: 'Pickup Store ID (ঐচ্ছিক)', type: 'text', placeholder: 'RedX Pickup Store ID' },
    ],
  },
  {
    id: 'carrybee',
    name: 'CarryBee',
    kind: 'courier',
    kindLabelBn: 'কুরিয়ার',
    purposeBn: 'ক্যারিবী পার্সেল ডেলিভারি ও স্ট্যাটাস সিঙ্ক',
    requirementsBn: ['CarryBee API Key / Client ID ও Client Secret', 'Store ID (ঐচ্ছিক)'],
    whereToFindBn: [
      '১. CarryBee Merchant প্যানেলে লগইন করুন।',
      '২. API Integration সেকশন থেকে API Key, Client ID ও Client Secret কপি করুন।',
    ],
    permissionsSectionKey: 'DeliveryAndCouriers',
    ownerTabId: 'delivery',
    ownerTabLabelBn: 'Delivery & Couriers ট্যাব',
    testMethodBn: 'CarryBee এরিয়া/অ্যাকাউন্ট API যাচাই (কোনো পার্সেল বুক হয় না)',
    fields: [
      { key: 'baseUrl', labelBn: 'API Base URL', type: 'url', placeholder: 'https://sandbox.carrybee.com' },
      { key: 'clientId', labelBn: 'Client ID', type: 'text', required: true, placeholder: 'CarryBee Client ID' },
      { key: 'apiKey', labelBn: 'API Key / Client Secret', type: 'password', secret: true, required: true, placeholder: 'CarryBee API Key বা Secret' },
      { key: 'clientContext', labelBn: 'Client Context', type: 'password', secret: true, required: true, placeholder: 'CarryBee Client Context' },
        { key: 'storeId', labelBn: 'Store ID (ঐচ্ছিক)', type: 'text', placeholder: 'CarryBee Store ID' },
    ],
  },

  // =========================================================================
  // §C যোগাযোগ (Messaging & Alerts)
  // =========================================================================
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    kind: 'communication',
    kindLabelBn: 'যোগাযোগ',
    purposeBn: 'অফিশিয়াল Meta Cloud API অটোমেটেড অর্ডার মেসেজ ও ইনবক্স',
    requirementsBn: [
      'Phone Number ID',
      'WhatsApp Business Account (WABA) ID',
      'Permanent Access Token',
      'Webhook Verify Token (আমরা স্বয়ংক্রিয়ভাবে তৈরি করে দেব)',
    ],
    whereToFindBn: [
      '১. developers.facebook.com → আপনার App → WhatsApp → API Setup খুলুন।',
      '২. সেখান থেকে Phone Number ID এবং WhatsApp Business Account ID কপি করুন।',
      '৩. Business Settings → System Users থেকে Permanent Access Token তৈরি করুন।',
      '৪. নিচে দেওয়া Verify Token-টি Meta App-এর WhatsApp Configuration → Webhook-এ পেস্ট করুন।',
    ],
    autoVerifyTokenField: 'verifyToken',
    permissionsSectionKey: 'WhatsAppAutomation',
    gatedSidebarTab: 'whatsapp-automation',
    testMethodBn: 'Meta Graph API দিয়ে Phone Number ID যাচাই (কাস্টমারকে কোনো মেসেজ যায় না)',
    fields: [
      { key: 'phoneNumberId', labelBn: 'Phone Number ID', type: 'text', required: true, placeholder: 'যেমন: 1282711991587859' },
      { key: 'wabaId', labelBn: 'WhatsApp Business Account (WABA) ID', type: 'text', required: true, placeholder: 'WABA ID' },
      { key: 'accessToken', labelBn: 'Permanent Access Token', type: 'password', secret: true, required: true, placeholder: 'EAAG...' },
      { key: 'verifyToken', labelBn: 'Webhook Verify Token (অটো-জেনারেটেড)', type: 'text', required: true, placeholder: 'স্বয়ংক্রিয় Verify Token' },
    ],
  },
  {
    id: 'telegram',
    name: 'Telegram',
    kind: 'communication',
    kindLabelBn: 'যোগাযোগ',
    purposeBn: 'টেলিগ্রাম অর্ডার অ্যালার্ট, টিম টু-ওয়ে কমান্ড ও চ্যানেল ব্রডকাস্ট বট',
    requirementsBn: [
      '১. BotFather থেকে Bot Token (আবশ্যিক)',
      '২. Bot Username — সংযোগ পরীক্ষার পর নিজে থেকেই আপডেট হবে এবং পুরো অ্যাপে একক উৎস হিসেবে ব্যবহৃত হবে',
      '৩. Team Chat IDs (মালিক, অ্যাডমিন ও স্টাফ চ্যাট আইডি)',
      '৪. Channel ID (পাবলিক চ্যানেল ব্রডকাস্টের জন্য, ঐচ্ছিক)',
    ],
    whereToFindBn: [
      'ধাপ ১ — Bot Token: টেলিগ্রামে @BotFather খুলে /newbot পাঠান, বটের নাম ও ইউজারনেম দিন; দেওয়া HTTP API Token কপি করে নিচে বসান।',
      'ধাপ ২ — Bot Username: বটের @username (যেমন kenaxbd_bot) দিন বা ফাঁকা রাখুন — "সংযোগ পরীক্ষা" করলে BotFather থেকে আসল @username স্বয়ংক্রিয়ভাবে বসে যাবে।',
      'ধাপ ৩ — Team Chat ID: নিজের বা স্টাফের টেলিগ্রাম থেকে @userinfobot-এ /start পাঠান; যে সংখ্যার Id দেখাবে সেটিই Chat ID। একাধিক আইডি কমা (,) দিয়ে আলাদা করুন।',
      'ধাপ ৪ — Channel ID: আপনার চ্যানেলে বটটিকে Admin করুন, তারপর চ্যানেলের @username (যেমন @kenaxbd_channel) বা -100 দিয়ে শুরু হওয়া সংখ্যার আইডি বসান।',
    ],
    permissionsSectionKey: 'TelegramBot',
    gatedSidebarTab: 'telegram-bot',
    testMethodBn: 'আসল Telegram getMe API কল করে টোকেন ও বটের @username যাচাই (সফল না হলে সংযুক্ত হিসেবে সেভ হয় না)',
    fields: [
      {
        key: 'botToken',
        labelBn: '১. Bot Token',
        type: 'password',
        secret: true,
        required: true,
        placeholder: '7123456789:AAFk...',
        hintBn: 'এটা কোথায় পাবেন: @BotFather → /mybots → API Token',
      },
      {
        key: 'botUsername',
        labelBn: '২. Bot Username (@ ছাড়া)',
        type: 'text',
        required: false,
        placeholder: 'kenaxbd_bot (পরীক্ষার পর নিজেই বসবে)',
        hintBn: 'এটা কোথায় পাবেন: সংযোগ পরীক্ষা করলে স্বয়ংক্রিয়ভাবে আসে; পুরো অ্যাপে বটের লিংকের একমাত্র উৎস',
      },
      {
        key: 'superAdminChatId',
        labelBn: '৩ক. মালিক / Super Admin Chat ID',
        type: 'text',
        required: false,
        placeholder: 'যেমন: 123456789',
        hintBn: 'এটা কোথায় পাবেন: নিজের টেলিগ্রাম থেকে @userinfobot-এ /start পাঠালে যে Id দেখায়',
      },
      {
        key: 'adminChatIds',
        labelBn: '৩খ. Admin Chat IDs (একাধিক হলে কমা দিয়ে)',
        type: 'text',
        required: false,
        placeholder: 'যেমন: 123456789, 987654321',
        hintBn: 'এটা কোথায় পাবেন: প্রতিটি অ্যাডমিনের @userinfobot থেকে পাওয়া Id কমা (,) দিয়ে লিখুন',
      },
      {
        key: 'moderatorChatIds',
        labelBn: '৩গ. Moderator / Staff Chat IDs (একাধিক হলে কমা দিয়ে)',
        type: 'text',
        required: false,
        placeholder: 'যেমন: 555666777',
        hintBn: 'এটা কোথায় পাবেন: স্টাফদের @userinfobot থেকে পাওয়া Id কমা (,) দিয়ে লিখুন',
      },
      {
        key: 'channelId',
        labelBn: '৪. Public Channel ID / @username',
        type: 'text',
        required: false,
        placeholder: 'যেমন: @kenaxbd_channel অথবা -1001234567890',
        hintBn: 'এটা কোথায় পাবেন: বটকে চ্যানেলে Admin করে চ্যানেলের @username বা -100... আইডি দিন',
      },
      {
        key: 'webhookSecret',
        labelBn: 'Webhook Secret Token (টু-ওয়ে কমান্ড সুরক্ষা, ঐচ্ছিক)',
        type: 'password',
        secret: true,
        required: false,
        placeholder: 'যেকোনো শক্তিশালী গোপন টেক্সট',
        hintBn: 'এটা কোথায় পাবেন: setWebhook-এ secret_token হিসেবে যা দেবেন তা এখানে দিন',
      },
    ],
  },
  {
    id: 'sendx_bd',
    name: 'SendX BD',
    kind: 'communication',
    kindLabelBn: 'যোগাযোগ',
    purposeBn: 'SendX BD SMS API — অর্ডার অ্যালার্ট, কাস্টমার SMS ও ব্যালেন্স যাচাই (TEST-এ স্যান্ডবক্স মোড)',
    requirementsBn: [
      '১. SendX BD API Key (গোপন — সার্ভারে মাস্ক করে সংরক্ষিত থাকে)',
      '২. Sender ID বা নম্বর (ঐচ্ছিক — SendX API চাইলে দিন)',
      '৩. TEST পরিবেশে স্যান্ডবক্স কী ব্যবহার করুন (সিমুলেটেড ডেলিভারি, ব্যালেন্স কাটে না)',
    ],
    whereToFindBn: [
      '১. sendxbd.web.app প্যানেলে লগইন করুন।',
      '২. API Keys সেকশন থেকে TEST-এর জন্য স্যান্ডবক্স কী অথবা লাইভ কী কপি করুন।',
      '৩. API Base: https://sendxbd.sadikulislam45974.workers.dev (Authorization: Bearer API_KEY)।',
    ],
    testMethodBn: 'GET https://sendxbd.sadikulislam45974.workers.dev/api/v1/balance (Authorization: Bearer API_KEY)',
    permissionsSectionKey: 'SMSGateway',
    ownerTabId: 'sms-gateway',
    ownerTabLabelBn: 'SMS গেটওয়ে ও অ্যালার্ট',
    fields: [
      {
        key: 'apiKey',
        labelBn: 'SendX API Key',
        type: 'password',
        secret: true,
        required: true,
        placeholder: 'SendX API Key লিখুন',
        hintBn: 'সেভ করার পর মাস্ক হয়ে থাকবে এবং শুধু সার্ভারে সংরক্ষিত থাকবে',
      },
      {
        key: 'senderId',
        labelBn: 'Sender ID / নম্বর (ঐচ্ছিক)',
        type: 'text',
        secret: false,
        required: false,
        placeholder: 'প্রয়োজন হলে লিখুন',
        hintBn: 'SendX API-তে আলাদা Sender ID লাগলে দিন, নইলে খালি রাখুন',
      },
    ],
  },
  {
    id: 'sms_gateway',
    name: 'SMS Gateway',
    kind: 'communication',
    kindLabelBn: 'যোগাযোগ',
    purposeBn: 'বাংলাদেশের SMS গেটওয়ে (Greenweb BD / Bulk SMS BD / MiMSMS / REVE SMS / নিজের gateway)',
    requirementsBn: [
      '১. আপনার SMS প্রোভাইডার বাছাই করুন (Greenweb BD, Bulk SMS BD, MiMSMS, REVE SMS বা নিজের gateway)',
      '২. API Key / Token (গোপন — শুধু সার্ভারে সংরক্ষিত থাকে)',
      '৩. অনুমোদিত Sender ID (যেমন KenaX BD বা মাস্কিং/নন-মাস্কিং নম্বর)',
      '৪. নিজের gateway বা REVE হলে Endpoint URL / Secret Key',
    ],
    whereToFindBn: [
      '১. Greenweb BD: bdbulksms.net প্যানেলে লগইন → API Token কপি করুন (রিচার্জ: bdbulksms.net → Recharge / bKash)।',
      '২. Bulk SMS BD: bulksmsbd.net প্যানেলে লগইন → Developer API থেকে API Key ও Sender ID নিন (রিচার্জ: Dashboard → Add Balance)।',
      '৩. MiMSMS BD: portal.mimsms.com → API Settings থেকে API Key ও Sender Name নিন (রিচার্জ: Billing → Top Up)।',
      '৪. REVE SMS / নিজের gateway: আপনার প্যানেলের API Key, Secret Key ও Endpoint URL বসান।',
    ],
    modeSelector: {
      field: 'provider',
      labelBn: 'প্রোভাইডার বাছাই করুন',
      defaultValue: 'greenweb',
      options: [
        {
          value: 'greenweb',
          labelBn: 'Greenweb BD',
          guideStepsBn: [
            '১. bdbulksms.net প্যানেলে লগইন করুন।',
            '২. API Token পেজ থেকে আপনার Token কপি করে নিচে বসান।',
            '৩. রিচার্জ করতে প্যানেলের Recharge মেনু থেকে bKash/Nagad ব্যবহার করুন।',
          ],
        },
        {
          value: 'bulksmsbd',
          labelBn: 'Bulk SMS BD',
          guideStepsBn: [
            '১. bulksmsbd.net প্যানেলে লগইন করুন।',
            '২. Developer API পেজ থেকে API Key ও অনুমোদিত Sender ID কপি করুন।',
            '৩. রিচার্জ করতে প্যানেলের Add Balance মেনু ব্যবহার করুন।',
          ],
        },
        {
          value: 'mimsms',
          labelBn: 'MiMSMS BD',
          guideStepsBn: [
            '১. portal.mimsms.com প্যানেলে লগইন করুন।',
            '২. API Settings থেকে API Key ও Sender ID কপি করুন।',
            '৩. রিচার্জ করতে Billing → Top Up ব্যবহার করুন।',
          ],
        },
        {
          value: 'reve',
          labelBn: 'REVE SMS',
          guideStepsBn: [
            '১. আপনার REVE SMS প্যানেলে লগইন করে API Key, Secret Key ও Caller ID নিন।',
            '২. প্রয়োজনে Endpoint URL দিন (ডিফল্ট: https://smpp.revesms.com:7790/sendtext)।',
          ],
        },
        {
          value: 'custom',
          labelBn: 'নিজের gateway (Custom Endpoint)',
          guideStepsBn: [
            '১. আপনার নিজস্ব SMS সার্ভার বা Cloudflare Worker Endpoint URL দিন।',
            '২. Authorization-এর জন্য API Key ও Sender ID দিন।',
          ],
        },
      ],
    },
    permissionsSectionKey: 'SmsGatewayAndAlerts',
    gatedSidebarTab: 'sms-gateway',
    testMethodBn: 'প্রোভাইডারের আসল ব্যালেন্স/অ্যাকাউন্ট API যাচাই (কোনো SMS পাঠানো হয় না; ব্যর্থ হলে সংযুক্ত হিসেবে সেভ হয় না)',
    fields: [
      {
        key: 'apiKey',
        labelBn: 'API Key / Token',
        type: 'password',
        secret: true,
        required: true,
        placeholder: 'আপনার SMS API Key পেস্ট করুন',
        hintBn: 'কোথায় পাবেন: প্রোভাইডার ড্যাশবোর্ড → Developer / API Token সেকশন',
      },
      {
        key: 'apiSecret',
        labelBn: 'API Secret Key (REVE SMS-এর জন্য)',
        type: 'password',
        secret: true,
        required: false,
        whenMode: { field: 'provider', values: ['reve', 'custom'] },
        placeholder: 'Secret Key (প্রয়োজন হলে)',
        hintBn: 'কোথায় পাবেন: REVE SMS প্যানেল → API Credentials → Secret Key',
      },
      {
        key: 'senderId',
        labelBn: 'Sender ID',
        type: 'text',
        required: true,
        placeholder: 'যেমন: KenaX BD অথবা 88096176...',
        hintBn: 'কোথায় পাবেন: প্রোভাইডার থেকে অনুমোদিত Masking নাম বা Non-Masking Sender ID',
      },
      {
        key: 'apiUrl',
        labelBn: 'Gateway Endpoint URL',
        type: 'url',
        required: false,
        whenMode: { field: 'provider', values: ['reve', 'custom'] },
        placeholder: 'https://your-gateway.example/api/send',
        hintBn: 'কোথায় পাবেন: আপনার নিজস্ব সার্ভার বা প্রোভাইডার API ডকুমেন্টেশন',
      },
      {
        key: 'perSmsRateBdt',
        labelBn: 'প্রতি SMS পার্টের রেট (৳, ঐচ্ছিক)',
        type: 'text',
        required: false,
        placeholder: 'যেমন: 0.35 (না দিলে খরচ অনুমান দেখানো হবে না)',
        hintBn: 'কোথায় পাবেন: আপনার প্রোভাইডারের প্রাইসিং প্ল্যান (যেমন ০.৩৫ টাকা/পার্ট)',
      },
    ],
  },
  {
    id: 'gmail',
    name: 'Gmail',
    kind: 'communication',
    kindLabelBn: 'যোগাযোগ',
    purposeBn: 'অর্ডার ও স্টাফ অ্যালার্ট ইমেইল পাঠানো',
    requirementsBn: [
      'পদ্ধতি বেছে নিন: SMTP (সবচেয়ে নির্ভরযোগ্য) অথবা Apps Script Web App URL',
      'SMTP: প্রেরকের Gmail, 16-অক্ষরের Google App Password, প্রেরকের নাম',
      'Apps Script: script.google.com থেকে Deploy করা Web App URL',
    ],
    whereToFindBn: [
      '১. SMTP পদ্ধতিতে: Google Account → Security → 2-Step Verification অন করুন → App passwords → "Mail / KenaX BD" নামে ১৬ অক্ষরের পাসওয়ার্ড তৈরি করুন।',
      '২. Apps Script পদ্ধতিতে: script.google.com খুলুন → আপনার স্ক্রিপ্ট প্রজেক্টে Deploy → Manage deployments থেকে Web App URL কপি করুন।',
    ],
    modeSelector: {
      field: 'method',
      labelBn: 'পদ্ধতি বেছে নিন',
      defaultValue: 'smtp',
      options: [
        {
          value: 'smtp',
          labelBn: 'ক) SMTP (প্রস্তাবিত — অ্যাপ পাসওয়ার্ড)',
          guideStepsBn: [
            'ধাপ ১: Google Account → Security খুলুন এবং 2-Step Verification চালু নিশ্চিত করুন।',
            'ধাপ ২: Security পেজে "App passwords" খুঁজে নিয়ে ক্লিক করুন।',
            'ধাপ ৩: অ্যাপের নাম দিন "KenaX BD" এবং Create চাপুন।',
            'ধাপ ৪: পাওয়া ১৬ অক্ষরের App Password নিচে পেস্ট করুন।',
          ],
        },
        {
          value: 'apps_script',
          labelBn: 'খ) Apps Script (Web App URL — আংশিক সেটআপ)',
          guideStepsBn: [
            'ধাপ ১: script.google.com এ আপনার ইমেইল স্ক্রিপ্ট খুলুন।',
            'ধাপ ২: ডান উপরে Deploy → Manage deployments ক্লিক করুন।',
            'ধাপ ৩: Web app URL (/exec দিয়ে শেষ) কপি করে নিচে দিন।',
          ],
        },
      ],
    },
    permissionsSectionKey: 'GmailAlertsAndTemplates',
    gatedSidebarTab: 'gmail-alerts',
    testMethodBn: 'SMTP auth যাচাই (কোনো ইমেইল পাঠানো হয় না) অথবা Apps Script এন্ডপয়েন্ট চেক',
    fields: [
      { key: 'senderName', labelBn: 'প্রেরকের নাম', type: 'text', whenMode: { field: 'method', values: ['smtp'] }, placeholder: 'KenaX BD Official' },
      { key: 'senderEmail', labelBn: 'প্রেরকের Gmail ঠিকানা', type: 'email', whenMode: { field: 'method', values: ['smtp'] }, placeholder: 'yourshop@gmail.com' },
      { key: 'smtpPass', labelBn: 'Google App Password (১৬ অক্ষর)', type: 'password', secret: true, whenMode: { field: 'method', values: ['smtp'] }, placeholder: 'xxxx xxxx xxxx xxxx' },
      { key: 'webhookUrl', labelBn: 'Google Apps Script Web App URL', type: 'password', secret: true, whenMode: { field: 'method', values: ['apps_script'] }, placeholder: 'https://script.google.com/macros/s/.../exec' },
    ],
  },
  {
    id: 'resend',
    name: 'Resend',
    kind: 'communication',
    kindLabelBn: 'যোগাযোগ',
    purposeBn: 'Alert Center ইমেইল ডেলিভারি সিস্টেম (সিঙ্গেল সোর্স অব ট্রুথ)',
    requirementsBn: ['Resend API Key', 'Alert Email ঠিকানা (যে ইমেইলে অ্যালার্ট যাবে)'],
    whereToFindBn: [
      '১. resend.com ড্যাশবোর্ডে লগইন করুন।',
      '২. API Keys → Create API Key থেকে কী তৈরি করে কপি করুন।',
      '৩. যেখানে Alert Center-এর জরুরি সতর্কতা ইমেইল যাবে সেই ঠিকানা দিন।',
    ],
    permissionsSectionKey: 'AlertCenter',
    ownerTabId: 'settings',
    ownerTabLabelBn: 'Alert Center',
    testMethodBn: 'Resend /domains API কল যাচাই (কোনো ইমেইল পাঠানো হয় না)',
    fields: [
      { key: 'apiKey', labelBn: 'Resend API Key', type: 'password', secret: true, required: true, placeholder: 're_...' },
      { key: 'alertEmail', labelBn: 'Alert Email ঠিকানা', type: 'email', required: true, placeholder: 'owner@kenaxbd.com' },
      { key: 'fromEmail', labelBn: 'প্রেরক ইমেইল (ঐচ্ছিক)', type: 'email', placeholder: 'alerts@yourdomain.com' },
    ],
  },
  {
    id: 'mailchimp',
    name: 'Mailchimp',
    kind: 'communication',
    kindLabelBn: 'যোগাযোগ',
    purposeBn: 'স্টোরফ্রন্ট Newsletter সাবস্ক্রাইবার সিঙ্ক ও বাল্ক অফার ইমেইল পাঠানো',
    requirementsBn: ['Mailchimp API Key (শেষে -us21 এর মতো DC থাকে)', 'Audience (List) ID'],
    whereToFindBn: [
      '১. Mailchimp → প্রোফাইল → Account & billing → Extras → API keys থেকে Key কপি করুন।',
      '২. Audience → All contacts → Settings → Audience name and defaults থেকে Audience ID কপি করুন।',
    ],
    permissionsSectionKey: 'MailchimpNewsletter',
    testMethodBn: 'Mailchimp Audience তালিকা তথ্য ও সদস্য সংখ্যা যাচাই (কোনো ইমেইল পাঠানো হয় না)',
    fields: [
      { key: 'apiKey', labelBn: 'Mailchimp API Key', type: 'password', secret: true, required: true, placeholder: 'xxxxxxxxxxxxxxxx-us21' },
      { key: 'audienceId', labelBn: 'Audience (List) ID', type: 'text', required: true, placeholder: 'যেমন: 9a1b2c3d4e' },
    ],
  },
  {
    id: 'messenger',
    name: 'Facebook Messenger',
    kind: 'communication',
    kindLabelBn: 'যোগাযোগ',
    purposeBn: 'ফেসবুক পেজ ইনবক্স ও কাস্টমার মেসেজিং সংযোগ',
    requirementsBn: [
      'Meta Connect লগইন অথবা ম্যানুয়াল Page ID + Page Access Token',
      'দ্রষ্টব্য: পূর্ণ ইনবক্স ব্যবহার করতে Meta অ্যাপের pages_messaging পারমিশন অনুমোদিত হতে হবে',
    ],
    whereToFindBn: [
      '১. "Meta Connect দিয়ে পেজ বাছাই" অথবা Meta Graph API Explorer (developers.facebook.com/tools/explorer) ব্যবহার করুন।',
      '২. আপনার KenaX / GarmeX পেজ সিলেক্ট করে Page Access Token জেনারেট করুন।',
      '৩. Page About / Settings থেকে Page ID কপি করুন।',
    ],
    modeSelector: {
      field: 'connectMode',
      labelBn: 'সংযোগ পদ্ধতি',
      defaultValue: 'manual_token',
      options: [
        { value: 'oauth_connect', labelBn: 'Meta Connect (পেজ বাছাই করুন)' },
        { value: 'manual_token', labelBn: 'ম্যানুয়াল Page Access Token + Page ID' },
      ],
    },
    permissionsSectionKey: 'MessengerInbox',
    testMethodBn: 'Meta Graph API দিয়ে Page নাম ও আসল অনুমোদিত পারমিশন তালিকা যাচাই',
    fields: [
      { key: 'pageId', labelBn: 'Facebook Page ID', type: 'text', required: true, placeholder: 'যেমন: 102938475610' },
      { key: 'pageAccessToken', labelBn: 'Page Access Token', type: 'password', secret: true, required: true, placeholder: 'EAAG... (Page Token)' },
      { key: 'verifyToken', labelBn: 'Webhook Verify Token (নিজে বানান, Meta-তে একইটা বসবে)', type: 'password', secret: true, required: true, placeholder: 'নিজে বানানো গোপন শব্দ লিখুন (Meta-তেও একইটা)' },
      { key: 'appId', labelBn: 'Meta App ID (Connect বাটনের জন্য ঐচ্ছিক)', type: 'text', whenMode: { field: 'connectMode', values: ['oauth_connect'] }, placeholder: 'Meta App ID' },
    ],
  },
  {
    id: 'fcm_push',
    name: 'Push Notification (FCM)',
    kind: 'communication',
    kindLabelBn: 'যোগাযোগ',
    purposeBn: 'দোকানের নিজস্ব Firebase প্রজেক্ট থেকে ফ্রি ওয়েব পুশ নোটিফিকেশন',
    requirementsBn: [
      'Web Push Certificate (VAPID Public Key)',
      'VAPID Private Key / Worker-Side Sender Secret',
      'কোনো বাড়তি বাইরের অ্যাকাউন্ট লাগবে না — এটি সম্পূর্ণ ফ্রি Firebase ফিচার',
    ],
    whereToFindBn: [
      '১. Firebase Console → আপনার প্রজেক্ট → Project Settings → Cloud Messaging খুলুন।',
      '২. Web Push certificates সেকশনে Generate key pair ক্লিক করে Public Key নিন।',
      '৩. Service Accounts / Worker Sender Secret থেকে সার্ভার-সাইড সেন্ডার কনফিগার করুন।',
    ],
    permissionsSectionKey: 'PushNotificationFcm',
    testMethodBn: 'VAPID কী পেয়ার ফরম্যাট ও সাবস্ক্রাইবড ডিভাইস টোকেন সংখ্যা যাচাই',
    fields: [
      { key: 'vapidPublicKey', labelBn: 'Web Push VAPID Public Key', type: 'text', required: true, placeholder: 'BEl62iUYg...' },
      { key: 'vapidPrivateKey', labelBn: 'VAPID Private Key / Worker Sender Secret', type: 'password', secret: true, required: true, placeholder: 'সার্ভার-সাইড গোপন কী' },
      { key: 'workerSenderUrl', labelBn: 'Worker / Server Sender URL (ঐচ্ছিক)', type: 'url', placeholder: 'https://push-worker.yourname.workers.dev/send' },
    ],
  },

  // =========================================================================
  // §D বিজ্ঞাপন (Ads & Tracking)
  // =========================================================================
  {
    id: 'meta_ads',
    name: 'Facebook Pixel + CAPI',
    kind: 'ads',
    kindLabelBn: 'বিজ্ঞাপন',
    purposeBn: 'ফেসবুক অ্যাডস ব্রাউজার পিক্সেল ও সার্ভার-সাইড Conversions API (একক স্টোর)',
    requirementsBn: [
      'Meta Pixel / Dataset ID (১৪–১৬ সংখ্যার নম্বর)',
      'Conversions API (CAPI) Access Token',
      'Test Event Code (ঐচ্ছিক — শুধু টেস্টের জন্য)',
    ],
    whereToFindBn: [
      '১. Meta Events Manager (business.facebook.com/events_manager2) খুলুন।',
      '২. আপনার Pixel / Dataset নির্বাচন করে Settings-এ যান।',
      '৩. Dataset ID কপি করুন এবং নিচে "Generate access token" থেকে CAPI Token নিন।',
    ],
    permissionsSectionKey: 'FacebookAds',
    ownerTabId: 'facebook-ads',
    ownerTabLabelBn: 'ফেসবুক অ্যাডস ট্যাব',
    testMethodBn: 'Meta Graph API দিয়ে Pixel আইডি ও CAPI টোকেন ফরম্যাট/অথেনটিকেশন যাচাই',
    fields: [
      { key: 'pixelId', labelBn: 'Pixel ID (এটা কী: আপনার সাইটের ভিজিটর মাপার কোড)', type: 'text', required: true, placeholder: 'যেমন: 123456789012345' },
      { key: 'capiToken', labelBn: 'CAPI Access Token (সার্ভার-সাইড)', type: 'password', secret: true, required: true, placeholder: 'CAPI Access Token' },
      { key: 'testEventCode', labelBn: 'Test Event Code (ঐচ্ছিক)', type: 'text', placeholder: 'যেমন: TEST12345' },
    ],
  },
  {
    id: 'tiktok_ads',
    name: 'TikTok Pixel + Events API',
    kind: 'ads',
    kindLabelBn: 'বিজ্ঞাপন',
    purposeBn: 'টিকটক অ্যাডস পিক্সেল ও সার্ভার-সাইড Events API',
    requirementsBn: ['TikTok Pixel ID', 'Events API Access Token', 'Test Event Code (ঐচ্ছিক)'],
    whereToFindBn: [
      '১. TikTok Ads Manager → Tools → Events খুলুন।',
      '২. Web Events → আপনার Pixel → Settings-এ গিয়ে Pixel ID ও Generate Access Token কপি করুন।',
    ],
    permissionsSectionKey: 'TikTokAds',
    ownerTabId: 'tiktok-ads',
    ownerTabLabelBn: 'টিকটক অ্যাডস ট্যাব',
    testMethodBn: 'TikTok Events API টেস্ট পেলোড ফরম্যাট ও টোকেন যাচাই',
    fields: [
      { key: 'pixelId', labelBn: 'TikTok Pixel ID', type: 'text', required: true, placeholder: 'যেমন: C123456789ABCDEF' },
      { key: 'eventsApiToken', labelBn: 'Events API Access Token', type: 'password', secret: true, required: true, placeholder: 'TikTok Server Access Token' },
      { key: 'testEventCode', labelBn: 'Test Event Code (ঐচ্ছিক)', type: 'text', placeholder: 'TEST67890' },
    ],
  },
  {
    id: 'google_ads',
    name: 'Google Ads',
    kind: 'ads',
    kindLabelBn: 'বিজ্ঞাপন',
    purposeBn: 'Google Analytics 4 (GA4), Google Ads কনভার্সন ও Tag Manager (একক স্টোর)',
    requirementsBn: [
      'GA4 Measurement ID (G-…): দোকানের ভিজিটর ও পেজ ভিউ মাপে',
      'Google Ads Conversion ID (AW-…) + কনভার্সন লেবেল: বিজ্ঞাপনের বিক্রি মাপে',
      'GTM Container ID (GTM-…) — ঐচ্ছিক: একসাথে সব ট্যাগ চালাতে সাহায্য করে',
    ],
    whereToFindBn: [
      '১. GA4 (G-…): analytics.google.com → Admin → Data Streams থেকে পাবেন।',
      '২. Google Ads (AW-… ও লেবেল): ads.google.com → Goals → Conversions → Tag setup থেকে পাবেন।',
      '৩. GTM (GTM-…): tagmanager.google.com-এ আপনার কন্টেইনারের উপরে লেখা থাকে।',
    ],
    permissionsSectionKey: 'GoogleAds',
    ownerTabId: 'google-ads',
    ownerTabLabelBn: 'গুগল অ্যাডস ট্যাব',
    testMethodBn: 'G-/AW-/GTM- ফরম্যাট যাচাই (শুধু GA4 থাকলে "আংশিক সেটআপ" দেখায়)',
    fields: [
      { key: 'ga4MeasurementId', labelBn: 'GA4 Measurement ID (ভিজিটর ও ইভেন্ট মাপে)', type: 'text', placeholder: 'G-XXXXXXXXXX' },
      { key: 'googleAdsConversionId', labelBn: 'Google Ads Conversion ID (অ্যাডের সেলস মাপে)', type: 'text', placeholder: 'AW-1234567890' },
      { key: 'googleAdsPurchaseLabel', labelBn: 'Purchase Conversion Label', type: 'text', placeholder: 'যেমন: AbCdEfGhIjK1234' },
      { key: 'googleAdsBeginCheckoutLabel', labelBn: 'Begin Checkout Label (ঐচ্ছিক)', type: 'text', placeholder: 'Checkout label' },
      { key: 'googleAdsAddToCartLabel', labelBn: 'Add to Cart Label (ঐচ্ছিক)', type: 'text', placeholder: 'Cart label' },
      { key: 'googleAdsViewItemLabel', labelBn: 'View Item Label (ঐচ্ছিক)', type: 'text', placeholder: 'View item label' },
      { key: 'gtmContainerId', labelBn: 'GTM Container ID (ঐচ্ছিক — সব ট্যাগ ম্যানেজার)', type: 'text', placeholder: 'GTM-XXXXXXX' },
    ],
  },
  {
    id: 'meta_catalogue',
    name: 'Facebook / Instagram Shop (Meta Catalogue)',
    kind: 'ads',
    kindLabelBn: 'বিজ্ঞাপন',
    purposeBn: 'স্টোরের প্রোডাক্ট ফিড থেকে সরাসরি Facebook ও Instagram Shop ক্যাটালগ সিঙ্ক',
    requirementsBn: [
      'Meta Catalogue ID',
      'System User Access Token (catalog_management পারমিশনসহ)',
    ],
    whereToFindBn: [
      '১. Meta Commerce Manager (business.facebook.com/commerce) খুলুন।',
      '২. Catalogue → Settings-এ গিয়ে Catalogue ID কপি করুন।',
      '৩. Business Settings → System Users → Generate Token থেকে catalog_management পারমিশনসহ টোকেন নিন।',
    ],
    permissionsSectionKey: 'FacebookAds',
    ownerTabId: 'facebook-ads',
    ownerTabLabelBn: 'ফেসবুক অ্যাডস (ফিড)',
    testMethodBn: 'Meta Graph API দিয়ে Catalogue ও গৃহীত প্রোডাক্ট সংখ্যা যাচাই',
    fields: [
      { key: 'catalogueId', labelBn: 'Meta Catalogue ID', type: 'text', required: true, placeholder: 'যেমন: 987654321098765' },
      { key: 'systemUserToken', labelBn: 'System User Access Token', type: 'password', secret: true, required: true, placeholder: 'EAAG... (catalog_management)' },
    ],
  },

  // =========================================================================
  // §E AI
  // =========================================================================
  {
    id: 'muse',
    name: 'Muse',
    kind: 'ai',
    kindLabelBn: 'AI',
    purposeBn: 'Muse AI স্টোর অটোমেশন ও Cloudflare Worker সংযোগ',
    requirementsBn: ['Cloudflare Worker URL', 'Muse Integration API Key'],
    whereToFindBn: [
      '১. আপনার Cloudflare Workers ড্যাশবোর্ড থেকে Muse Worker URL কপি করুন।',
      '২. এখান থেকে তৈরি/বদলানো Muse Integration API Key ব্যবহার করুন।',
    ],
    permissionsSectionKey: 'MuseAiIntegration',
    testMethodBn: 'সার্ভার Integration Key ও Worker/Health সংযোগ যাচাই',
    fields: [
      { key: 'workerUrl', labelBn: 'Cloudflare Worker URL (ঐচ্ছিক)', type: 'url', placeholder: 'https://muse-worker.yourname.workers.dev' },
      { key: 'apiKey', labelBn: 'Muse Integration API Key', type: 'password', secret: true, placeholder: 'knx_muse_...' },
    ],
  },
  {
    id: 'gemini',
    name: 'Gemini',
    kind: 'ai',
    kindLabelBn: 'AI',
    purposeBn: 'কাস্টমার চ্যাট বট ও স্মার্ট উত্তর দেওয়ার মূল AI ব্রেইন',
    requirementsBn: ['Google Gemini API Key'],
    whereToFindBn: [
      '১. aistudio.google.com/apikey খুলুন এবং Google অ্যাকাউন্টে সাইন-ইন করুন।',
      '২. "Create API key" বাটনে ক্লিক করে পাওয়া AIza... কী-টি কপি করে নিচে দিন।',
    ],
    permissionsSectionKey: 'ChatBot',
    gatedSidebarTab: 'chat-bot',
    testMethodBn: 'Gemini Models API দিয়ে Key বৈধতা যাচাই (কোনো ক্রেডিট খরচ হয় না)',
    fields: [
      { key: 'apiKey', labelBn: 'Gemini API Key', type: 'password', secret: true, required: true, placeholder: 'AIza...' },
      { key: 'model', labelBn: 'মডেল (ঐচ্ছিক)', type: 'text', placeholder: 'gemini-4-hydrogen' },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI (ChatGPT)',
    kind: 'ai',
    kindLabelBn: 'AI',
    purposeBn: 'ChatGPT / GPT মডেল সংযোগ ও চ্যাট বট ব্যাকআপ ব্রেইন',
    requirementsBn: ['OpenAI API Key (sk-...)'],
    whereToFindBn: [
      '১. platform.openai.com/api-keys এ লগইন করুন।',
      '২. "+ Create new secret key" থেকে sk-... কী কপি করুন।',
    ],
    permissionsSectionKey: 'ChatBot',
    gatedSidebarTab: 'chat-bot',
    testMethodBn: 'OpenAI /v1/models কল করে API Key যাচাই (কোনো চার্জ নেই)',
    fields: [
      { key: 'apiKey', labelBn: 'OpenAI API Key', type: 'password', secret: true, required: true, placeholder: 'sk-...' },
      { key: 'model', labelBn: 'মডেল (ঐচ্ছিক)', type: 'text', placeholder: 'gpt-4o-mini' },
    ],
  },
  {
    id: 'xadik_ai',
    name: 'XADIK AI',
    kind: 'ai',
    kindLabelBn: 'AI',
    purposeBn: 'XADIK AI Store Connect ও স্টোরফ্রন্ট উইজেট সংযোগ',
    requirementsBn: ['Store Base URL', 'Integration API Key', 'XADIK Widget / Store ID'],
    whereToFindBn: [
      '১. XADIK AI (xadik-ai.web.app)-এ গিয়ে Store Connect-এ Store Base URL ও Integration API Key দিন।',
      '২. XADIK AI থেকে পাওয়া Widget / Store ID নিচে সেভ করে Widget চালু করুন।',
    ],
    permissionsSectionKey: 'XadikAi',
    testMethodBn: 'দোকানের নিজস্ব /api/health এন্ডপয়েন্ট পরীক্ষা',
    fields: [
      { key: 'widgetId', labelBn: 'XADIK Widget / Store ID', type: 'text', placeholder: 'আপনার XADIK Widget / Store ID' },
    ],
  },

  // =========================================================================
  // §F ফাইল (Files & Images)
  // =========================================================================
  {
    id: 'cloudinary',
    name: 'Cloudinary',
    kind: 'files',
    kindLabelBn: 'ফাইল',
    purposeBn: 'পণ্যের ছবি ও মিডিয়া দ্রুত CDN হোস্টিং',
    requirementsBn: ['Cloud Name', 'API Key', 'API Secret'],
    whereToFindBn: [
      '১. cloudinary.com/console-এ লগইন করুন।',
      '২. Dashboard-এর উপরের বক্স থেকে Cloud Name, API Key ও API Secret কপি করুন।',
    ],
    permissionsSectionKey: 'StorageAndCloud',
    testMethodBn: 'Cloudinary Admin Ping/Resources API যাচাই',
    fields: [
      { key: 'cloudName', labelBn: 'Cloud Name', type: 'text', required: true, placeholder: 'যেমন: kenax-cloud' },
      { key: 'apiKey', labelBn: 'API Key', type: 'text', required: true, placeholder: 'Cloudinary API Key' },
      { key: 'apiSecret', labelBn: 'API Secret', type: 'password', secret: true, required: true, placeholder: 'Cloudinary API Secret' },
    ],
  },
  {
    id: 'imgbb',
    name: 'ImgBB',
    kind: 'files',
    kindLabelBn: 'ফাইল',
    purposeBn: 'হালকা ও ফ্রি ইমেজ আপলোড হোস্টিং',
    requirementsBn: ['ImgBB API Key'],
    whereToFindBn: [
      '১. api.imgbb.com পেজে গিয়ে সাইন-ইন করুন।',
      '২. "Get API key" বাটনে ক্লিক করে কী-টি কপি করুন।',
    ],
    permissionsSectionKey: 'StorageAndCloud',
    testMethodBn: 'ImgBB API Key সার্ভার যাচাই',
    fields: [
      { key: 'apiKey', labelBn: 'ImgBB API Key', type: 'password', secret: true, required: true, placeholder: '৩২-অক্ষরের ImgBB কী' },
    ],
  },
  {
    id: 'google_drive',
    name: 'Google Drive',
    kind: 'files',
    kindLabelBn: 'ফাইল',
    purposeBn: 'অর্ডার রসিদ ও কাস্টমার রিভিউ ছবির নিরাপদ ব্যাকআপ',
    requirementsBn: ['Google অ্যাকাউন্ট দিয়ে Connect বোতামে অনুমোদন (বা OAuth Access Token)'],
    whereToFindBn: [
      '১. নিচের "Google Drive সংযোগ করুন" বোতামে ক্লিক করে Google লগইন সম্পন্ন করুন।',
      '২. টোকেন ব্রাউজারে নয় — সরাসরি নিরাপদ সার্ভারে সংরক্ষিত থাকবে।',
    ],
    permissionsSectionKey: 'StorageAndCloud',
    testMethodBn: 'Google Drive API user/about যাচাই (রসিদ ও রিভিউ ব্যাকআপের জন্য)',
    fields: [
      { key: 'userEmail', labelBn: 'সংযুক্ত Google ইমেইল', type: 'email', placeholder: 'owner@gmail.com' },
      { key: 'token', labelBn: 'Google Drive OAuth Token', type: 'password', secret: true, required: true, placeholder: 'Connect বোতাম ব্যবহার করলে অটো পূর্ণ হবে' },
    ],
  },

  // =========================================================================
  // §G নিরাপত্তা (Security)
  // =========================================================================
  {
    id: 'turnstile',
    name: 'Cloudflare Turnstile',
    kind: 'security',
    kindLabelBn: 'নিরাপত্তা',
    purposeBn: 'ছবি বাছাইয়ের ঝামেলা ছাড়াই চেকআউট, লগইন ও রেজিস্ট্রেশন ফর্ম বট থেকে সুরক্ষা (ফ্রি)',
    requirementsBn: ['Site Key (পাবলিক — ব্রাউজার ফর্মে বসে)', 'Secret Key (শুধু সার্ভারে থাকে)'],
    whereToFindBn: [
      '১. dash.cloudflare.com-এ লগইন করে বাম মেনু থেকে Turnstile খুলুন।',
      '২. "Add widget / Add site" ক্লিক করে আপনার ডোমেইন দিন (Managed বা Invisible বেছে নিন)।',
      '৩. প্রাপ্ত Site Key ও Secret Key নিচে দিন — এটি সম্পূর্ণ ফ্রি।',
    ],
    permissionsSectionKey: 'StoreSettings',
    testMethodBn: 'Cloudflare Turnstile siteverify API দিয়ে Secret Key বৈধতা যাচাই',
    fields: [
      { key: 'siteKey', labelBn: 'Site Key (পাবলিক)', type: 'text', required: true, placeholder: '0x4AAAAAA...' },
      { key: 'secretKey', labelBn: 'Secret Key (শুধু সার্ভারে)', type: 'password', secret: true, required: true, placeholder: '0x4AAAAAA...' },
      { key: 'protectCheckout', labelBn: 'চেকআউট ফর্ম সুরক্ষা', type: 'checkbox' },
      { key: 'protectLogin', labelBn: 'লগইন ফর্ম সুরক্ষা', type: 'checkbox' },
      { key: 'protectRegister', labelBn: 'রেজিস্ট্রেশন ফর্ম সুরক্ষা', type: 'checkbox' },
    ],
  },
];

export const CATALOGUE_BY_ID: Record<string, IntegrationCatalogueItem> = Object.fromEntries(
  INTEGRATION_CATALOGUE.map((item) => [item.id, item])
);

/**
 * Generates a ready-to-paste/download Cloudflare Worker script for a custom Worker-type integration
 * that ALREADY enforces the store's disconnect flag + per-integration permissions store (integrationPermissions/{id}).
 */
export function generateCustomWorkerTemplate(params: {
  name: string;
  integrationId: string;
  permissionsSectionKey: string;
}): string {
  const safeName = params.name.replace(/['"`]/g, '').trim() || 'CustomIntegration';
  const safeId = params.integrationId.replace(/[^a-zA-Z0-9_-]/g, '_');

  return `// ============================================================================
// KenaX BD — Cloudflare Worker Template for "${safeName}"
// Integration ID: ${safeId}
// Reads live disconnect flag + per-integration permissions (integrationPermissions/${safeId})
// Secrets required in Cloudflare Worker Settings -> Variables and Secrets:
//   - WORKER_INTEGRATION_KEY  (shared Integration API Key entered in KenaX BD)
//   - KENAX_API_ORIGIN        (e.g. https://your-kenax-domain.com)
// ============================================================================

async function checkKenaxGuard(env, requiredPermission) {
  const statusRes = await fetch(\`\${env.KENAX_API_ORIGIN}/api/integration/worker-guard/${safeId}\`, {
    headers: { "X-API-Key": env.WORKER_INTEGRATION_KEY },
  });
  if (!statusRes.ok) {
    return { allowed: false, status: 503, error: "guard_unreachable" };
  }
  const guard = await statusRes.json();
  if (guard.disconnected === true) {
    return { allowed: false, status: 503, error: "integration_disconnected" };
  }
  // Every permission starts OFF until owner enables it in SYSTEM -> Permissions -> "${safeName} Permission"
  if (requiredPermission && guard.permissions?.[requiredPermission] !== true) {
    return { allowed: false, status: 403, error: \`permission_disabled:\${requiredPermission}\` };
  }
  return { allowed: true, permissions: guard.permissions || {} };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 1. Verify incoming Integration Key
    const authHeader =
      request.headers.get("X-API-Key") ||
      request.headers.get("Authorization")?.replace(/^Bearer\\s+/i, "") ||
      "";
    if (!env.WORKER_INTEGRATION_KEY || authHeader !== env.WORKER_INTEGRATION_KEY) {
      return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    // 2. Lightweight non-destructive health probe (/health)
    if (url.pathname === "/health" || request.method === "GET") {
      const guard = await checkKenaxGuard(env, null);
      if (!guard.allowed) {
        return new Response(JSON.stringify({ ok: false, error: guard.error }), {
          status: guard.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          service: "${safeName}",
          integrationId: "${safeId}",
          enforcedPermissionsStore: "integrationPermissions/${safeId}",
          checkedAt: new Date().toISOString(),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    // 3. Action request — enforce exact per-integration permission toggle before reading/writing store data
    const payload = await request.json().catch(() => ({}));
    const requiredPermission = typeof payload?.permission === "string" ? payload.permission : "viewOrders";
    const guard = await checkKenaxGuard(env, requiredPermission);
    if (!guard.allowed) {
      return new Response(JSON.stringify({ ok: false, error: guard.error }), {
        status: guard.status,
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response(
      JSON.stringify({
        ok: true,
        service: "${safeName}",
        permissionGranted: requiredPermission,
        receivedKeys: Object.keys(payload || {}),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  },
};
`;
}

/**
 * Generates an exact OWNER ACTION code snippet for non-Worker custom integrations
 * (API Key / Webhook / Connect button) so their external server can honour Part 2 permissions.
 */
export function generateExternalServerPermissionSnippet(integrationId: string, name: string): string {
  const safeId = integrationId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeName = name.replace(/['"`]/g, '').trim() || safeId;
  return `// ${safeName} — পারমিশন যাচাই স্নিপেট (আপনার এক্সটার্নাল সার্ভারে বসান)
// দোকানের যেকোনো ডেটা পড়ার বা পরিবর্তনের আগে এই গার্ড চেক করুন:
const guardRes = await fetch(\`\${process.env.KENAX_API_ORIGIN}/api/integration/worker-guard/${safeId}\`, {
  headers: { "X-API-Key": process.env.KENAX_INTEGRATION_KEY },
});
const guard = await guardRes.json();
if (guard.disconnected === true || guard.permissions?.viewOrders !== true) {
  throw new Error("KenaX BD: ইন্টিগ্রেশন বিচ্ছিন্ন বা পারমিশন বন্ধ আছে");
}`;
}

export const MUSE_OWNER_ACTION_WORKER_SNIPPET = `// Muse Cloudflare Worker — Disconnect + Permissions Guard Snippet
// Paste at the top of your Muse Worker's fetch() handler before calling AI/store routes:
const guardRes = await fetch(\`\${env.KENAX_API_ORIGIN}/api/integration/worker-guard/muse\`, {
  headers: { "X-API-Key": env.MUSE_INTEGRATION_API_KEY },
});
if (guardRes.ok) {
  const guard = await guardRes.json();
  if (guard.disconnected === true) {
    return new Response(JSON.stringify({ ok: false, error: "integration_disconnected" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
}`;

export const WHATSAPP_ALERT_WORKER_OWNER_ACTION = `// KenaX BD — Meta WhatsApp Cloud API Alert Sender (Cloudflare Worker / Server Snippet)
// Cloudflare Worker Secrets set করুন:
//   - WA_PHONE_NUMBER_ID  (Meta App -> WhatsApp -> API Setup থেকে)
//   - WA_ACCESS_TOKEN     (Permanent System User Token)
//   - WA_TEMPLATE_NAME    (Meta Approved Template, যেমন: kenax_alert_notice)
//   - OWNER_WHATSAPP_TO   (যেমন: 88017XXXXXXXX)
async function sendWhatsAppAlert(env, bodyText) {
  const res = await fetch(\`https://graph.facebook.com/v21.0/\${env.WA_PHONE_NUMBER_ID}/messages\`, {
    method: "POST",
    headers: {
      "Authorization": \`Bearer \${env.WA_ACCESS_TOKEN}\`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: env.OWNER_WHATSAPP_TO,
      type: "template",
      template: {
        name: env.WA_TEMPLATE_NAME || "hello_world",
        language: { code: "en_US" },
      },
    }),
  });
  return res.json();
}`;

