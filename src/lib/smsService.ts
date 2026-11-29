import type { SMSSettings, SMSTemplate, SMSEventType, SMSLog, Order } from '../types/index.ts';
import { saveSMSLogToDB, getSMSSettingsFromDB } from './firebase.ts';
import { triggerOrderPlacedWorkflow } from './emailService.ts';

export const DEFAULT_SMS_TEMPLATES: Record<SMSEventType, SMSTemplate> = {
  order_placed: {
    id: 'order_placed',
    title: 'Order Placed (Customer)',
    enabled: true,
    messageText: 'Dear {{customerName}}, your order #{{orderId}} at KenaX BD has been successfully received. Total bill: ৳{{totalAmount}}. Our team will contact you soon for confirmation. Thank you!',
    variables: ['customerName', 'orderId', 'totalAmount', 'itemsCount', 'siteName'],
  },
  order_confirmed: {
    id: 'order_confirmed',
    title: 'Order Confirmed',
    enabled: true,
    messageText: 'Dear {{customerName}}, your order #{{orderId}} at KenaX BD has been confirmed. Packaging is in progress. Helpline: {{supportPhone}}. Thank you!',
    variables: ['customerName', 'orderId', 'totalAmount', 'supportPhone', 'siteName'],
  },
  courier_shipped: {
    id: 'courier_shipped',
    title: 'Courier Handover & Tracking',
    enabled: true,
    messageText: 'Great news {{customerName}}! Your order #{{orderId}} has been shipped via {{courierName}}. Tracking ID: {{trackingNumber}}. Track live: {{trackingUrl}}. KenaX BD',
    variables: ['customerName', 'orderId', 'courierName', 'trackingNumber', 'trackingUrl', 'siteName'],
  },
  out_for_delivery: {
    id: 'out_for_delivery',
    title: 'Out for Delivery',
    enabled: true,
    messageText: 'Dear {{customerName}}, your order #{{orderId}} is out for delivery today. Cash on delivery due: ৳{{dueAmount}}. Please keep your phone active. KenaX BD',
    variables: ['customerName', 'orderId', 'dueAmount', 'courierName', 'siteName'],
  },
  delivered: {
    id: 'delivered',
    title: 'Order Delivered Successfully',
    enabled: true,
    messageText: 'Thank you {{customerName}}! Your order #{{orderId}} has been successfully delivered. Visit kenaxbd.com to share your honest review. KenaX BD',
    variables: ['customerName', 'orderId', 'siteName'],
  },
  payment_received: {
    id: 'payment_received',
    title: 'Payment / Advance Verified',
    enabled: true,
    messageText: 'Dear {{customerName}}, payment of ৳{{paidAmount}} for order #{{orderId}} has been verified. Due balance: ৳{{dueAmount}}. Thank you, KenaX BD',
    variables: ['customerName', 'orderId', 'paidAmount', 'dueAmount', 'paymentMethod', 'siteName'],
  },
  order_cancelled: {
    id: 'order_cancelled',
    title: 'Order Cancelled',
    enabled: true,
    messageText: 'Dear {{customerName}}, your KenaX BD order #{{orderId}} has been cancelled. For support call: {{supportPhone}}.',
    variables: ['customerName', 'orderId', 'supportPhone', 'siteName'],
  },
};

export const DEFAULT_SMS_SETTINGS: SMSSettings = {
  enabled: true,
  provider: 'greenweb',
  senderId: 'KenaX BD',
  apiKey: '',
  apiSecret: '',
  apiUrl: 'https://api.greenweb.com.bd/api.php',
  adminAlertMobile: '01887713212',
  notifyAdminOnNewOrder: true,
  notifyCustomerOnOrderPlaced: true,
  notifyCustomerOnConfirmed: true,
  notifyCustomerOnShipped: true,
  notifyCustomerOnDelivered: true,
  notifyCustomerOnPayment: true,
  notifyCustomerOnOutForDelivery: false,
  notifyCustomerOnCancelled: false,
  notifyCustomerOnReviewRequest: false,
  lowBalanceThresholdBdt: 20,
  customerQuietHours: {
    enabled: false,
    startHour: '22:00',
    endHour: '08:00',
  },
  templates: DEFAULT_SMS_TEMPLATES,
};

let cachedSmsSettings: SMSSettings | null = null;

export async function getActiveSMSSettings(): Promise<SMSSettings> {
  if (cachedSmsSettings) return cachedSmsSettings;
  try {
    const fromDb = await getSMSSettingsFromDB();
    if (fromDb) {
      const fixedAdminMobile =
        !fromDb.adminAlertMobile || fromDb.adminAlertMobile === '01712345678'
          ? '01887713212'
          : fromDb.adminAlertMobile;
      cachedSmsSettings = {
        ...DEFAULT_SMS_SETTINGS,
        ...fromDb,
        adminAlertMobile: fixedAdminMobile,
        templates: {
          ...DEFAULT_SMS_TEMPLATES,
          ...(fromDb.templates || {}),
        },
      };
      return cachedSmsSettings;
    }
  } catch (err) {
    console.warn('Failed to load SMS settings from DB, using fallback:', err);
  }
  return DEFAULT_SMS_SETTINGS;
}

export function invalidateSMSCache() {
  cachedSmsSettings = null;
}

// Render SMS message template with dynamic variables (supports both {{var}} and {var})
export function renderSMSTemplate(
  templateText: string,
  variables: Record<string, string | number | undefined>
): string {
  let text = String(templateText || '');
  Object.entries(variables).forEach(([key, val]) => {
    const pattern = new RegExp(`\\{\\{?\\s*${key}\\s*\\}?\\}`, 'g');
    text = text.replace(pattern, String(val ?? ''));
  });
  return text.trim();
}

// Dispatch SMS exclusively via guarded server-side /api/sms/dispatch pipeline (enforces Permissions, Balance, Cost Cap, Quiet Hours, Dedupe & Retry)
export async function dispatchSMS(params: {
  to: string;
  message: string;
  eventType: SMSEventType | 'test_sms' | 'custom' | 'admin_alert' | 'review_request';
  orderId?: string;
  recipientName?: string;
  templateLabelBn?: string;
  isTest?: boolean;
  isManual?: boolean;
  isAdminAlert?: boolean;
}): Promise<{ success: boolean; message: string; log: SMSLog }> {
  const settings = await getActiveSMSSettings();

  const fallbackLog: SMSLog = {
    id: `sms-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    recipientPhone: params.to,
    recipientName: params.recipientName || (params.isAdminAlert ? 'Super Admin' : 'Customer'),
    orderId: params.orderId,
    eventType: params.eventType,
    templateLabelBn: params.templateLabelBn,
    isTest: params.isTest,
    isManual: params.isManual,
    isAdminAlert: params.isAdminAlert,
    message: params.message,
    status: 'failed',
    provider: settings.provider,
    timestamp: new Date().toISOString(),
  };

  try {
    const response = await fetch('/api/sms/dispatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        to: params.to,
        message: params.message,
        eventType: params.eventType,
        orderId: params.orderId,
        recipientName: params.recipientName,
        templateLabelBn: params.templateLabelBn,
        isTest: Boolean(params.isTest || params.eventType === 'test_sms'),
        isManual: Boolean(params.isManual),
        isAdminAlert: Boolean(params.isAdminAlert || params.eventType === 'admin_alert'),
      }),
    });
    const resData = await response.json().catch(() => ({}));
    const ok = Boolean(response.ok && resData?.success);
    const finalLog: SMSLog = resData?.log || {
      ...fallbackLog,
      status: ok ? 'sent' : (resData?.status || 'failed'),
      responseMessage: resData?.message || resData?.error || (ok ? 'SMS পাঠানো হয়েছে' : `HTTP ${response.status}`),
    };
    await saveSMSLogToDB(finalLog).catch(() => {});
    return {
      success: ok,
      message: resData?.message || finalLog.responseMessage || (ok ? 'SMS পাঠানো হয়েছে' : 'SMS পাঠানো ব্যর্থ হয়েছে'),
      log: finalLog,
    };
  } catch (err: any) {
    fallbackLog.status = 'failed';
    fallbackLog.responseMessage = err?.message || 'SMS সার্ভার সংযোগ ব্যর্থ হয়েছে।';
    await saveSMSLogToDB(fallbackLog).catch(() => {});
    return { success: false, message: fallbackLog.responseMessage, log: fallbackLog };
  }
}

// Helper workflows to trigger automatic SMS on order events
export async function triggerOrderPlacedSMS(order: Order, supportPhone = '01887713212') {
  const settings = await getActiveSMSSettings();
  if (!settings.enabled) return;

  const template = settings.templates?.order_placed || DEFAULT_SMS_TEMPLATES.order_placed;
  if (settings.notifyCustomerOnOrderPlaced && template.enabled) {
    const message = renderSMSTemplate(template.messageText, {
      customerName: order.customerName || order.deliveryName || 'Customer',
      orderId: order.id,
      totalAmount: order.totalAmount,
      itemsCount: order.items?.length || 1,
      supportPhone: supportPhone || '01887713212',
      siteName: 'KenaX BD',
    });

    const recipientPhone = order.customerMobile || order.deliveryMobile;
    if (recipientPhone) {
      await dispatchSMS({
        to: recipientPhone,
        message,
        eventType: 'order_placed',
        orderId: order.id,
        recipientName: order.customerName || order.deliveryName,
      });
    }
  }

  // Admin Alert SMS (uses owner-authorized alert number; ignores customer quiet hours & cost cap)
  if (settings.notifyAdminOnNewOrder && settings.adminAlertMobile) {
    const adminMsg = `[KenaX BD Admin Alert] New Order #${order.id} received! Customer: ${order.deliveryName} (${order.deliveryMobile}). Total: ৳${order.totalAmount}. Pay: ${order.paymentMethod}`;
    await dispatchSMS({
      to: settings.adminAlertMobile,
      message: adminMsg,
      eventType: 'admin_alert',
      orderId: order.id,
      recipientName: 'Super Admin',
      isAdminAlert: true,
      templateLabelBn: 'নতুন অর্ডার অ্যাডমিন অ্যালার্ট',
    });
  }
}

export async function triggerOrderStatusSMS(
  order: Order,
  newStatus: string,
  courierName?: string,
  trackingNumber?: string,
  supportPhone = '01887713212'
) {
  const settings = await getActiveSMSSettings();
  if (!settings.enabled) return;

  const recipientPhone = order.customerMobile || order.deliveryMobile;
  if (!recipientPhone) return;

  const realSupportPhone = String(supportPhone || '').trim() || '01887713212';
  const courier = courierName || order.courierName || 'Steadfast Courier';
  const tracking = trackingNumber || order.trackingNumber || 'ST-' + order.id.replace(/[^0-9]/g, '');
  const trackingUrl = `https://steadfast.com.bd/t/${tracking}`;

  if (newStatus === 'Confirmed' && settings.notifyCustomerOnConfirmed) {
    const tpl = settings.templates?.order_confirmed || DEFAULT_SMS_TEMPLATES.order_confirmed;
    if (tpl.enabled) {
      const msg = renderSMSTemplate(tpl.messageText, {
        customerName: order.deliveryName || order.customerName,
        orderId: order.id,
        totalAmount: order.totalAmount,
        supportPhone: realSupportPhone,
        siteName: 'KenaX BD',
      });
      await dispatchSMS({ to: recipientPhone, message: msg, eventType: 'order_confirmed', orderId: order.id, recipientName: order.deliveryName });
    }
  } else if ((newStatus === 'Shipped' || newStatus === 'Processing') && settings.notifyCustomerOnShipped) {
    const tpl = settings.templates?.courier_shipped || DEFAULT_SMS_TEMPLATES.courier_shipped;
    if (tpl.enabled) {
      const msg = renderSMSTemplate(tpl.messageText, {
        customerName: order.deliveryName || order.customerName,
        orderId: order.id,
        courierName: courier,
        trackingNumber: tracking,
        trackingUrl: trackingUrl,
        supportPhone: realSupportPhone,
        siteName: 'KenaX BD',
      });
      await dispatchSMS({ to: recipientPhone, message: msg, eventType: 'courier_shipped', orderId: order.id, recipientName: order.deliveryName });
    }
  } else if (newStatus === 'Out for Delivery' && settings.notifyCustomerOnOutForDelivery) {
    const tpl = settings.templates?.out_for_delivery || DEFAULT_SMS_TEMPLATES.out_for_delivery;
    if (tpl.enabled) {
      const due = order.dueAmount !== undefined ? order.dueAmount : order.totalAmount;
      const msg = renderSMSTemplate(tpl.messageText, {
        customerName: order.deliveryName || order.customerName,
        orderId: order.id,
        dueAmount: due,
        courierName: courier,
        supportPhone: realSupportPhone,
        siteName: 'KenaX BD',
      });
      await dispatchSMS({ to: recipientPhone, message: msg, eventType: 'out_for_delivery', orderId: order.id, recipientName: order.deliveryName });
    }
  } else if (newStatus === 'Delivered' && settings.notifyCustomerOnDelivered) {
    const tpl = settings.templates?.delivered || DEFAULT_SMS_TEMPLATES.delivered;
    if (tpl.enabled) {
      const msg = renderSMSTemplate(tpl.messageText, {
        customerName: order.deliveryName || order.customerName,
        orderId: order.id,
        supportPhone: realSupportPhone,
        siteName: 'KenaX BD',
      });
      await dispatchSMS({ to: recipientPhone, message: msg, eventType: 'delivered', orderId: order.id, recipientName: order.deliveryName });
    }
  } else if (newStatus === 'Cancelled' && settings.notifyCustomerOnCancelled) {
    const tpl = settings.templates?.order_cancelled || DEFAULT_SMS_TEMPLATES.order_cancelled;
    if (tpl.enabled) {
      const msg = renderSMSTemplate(tpl.messageText, {
        customerName: order.deliveryName || order.customerName,
        orderId: order.id,
        supportPhone: realSupportPhone,
        siteName: 'KenaX BD',
      });
      await dispatchSMS({ to: recipientPhone, message: msg, eventType: 'order_cancelled', orderId: order.id, recipientName: order.deliveryName });
    }
  }
}

// Generate instant WhatsApp direct message link for order receipt/confirmation
export function getWhatsAppOrderUrl(order: Order, type: 'customer' | 'admin' = 'customer', adminPhoneFallback: string = ''): string {
  const rawPhone = type === 'customer' ? (order.customerMobile || order.deliveryMobile) : adminPhoneFallback;
  const phone = (rawPhone || '')?.replace(/[^0-9]/g, '');
  const formattedPhone = phone ? (phone.startsWith('88') ? phone : `88${phone}`) : '';

  const message = `🛍️ *KenaX BD - Order #${order.id}*
👤 *Customer:* ${order.deliveryName || order.customerName || 'Valued Customer'}
📞 *Phone:* ${order.deliveryMobile || order.customerMobile || 'N/A'}
📍 *Address:* ${order.fullAddress || 'N/A'}, ${order.district || ''}
💰 *Total Bill:* ৳${order.totalAmount} (COD: ${order.paymentMethod || 'Cash on Delivery'})
📦 *Items:*
${(order.items || []).map((item) => `- ${item.productName} (x${item.quantity}) - ৳${item.price * item.quantity}`).join('\n')}

${type === 'customer' ? 'ধন্যবাদ! আপনার অর্ডারটি প্রক্রিয়াধীন আছে। যেকোনো প্রয়োজনে হেল্পলাইনে যোগাযোগ করুন।' : 'অর্ডারের বিবরণ চেক করুন।'}`;

  return `https://wa.me/${formattedPhone}?text=${encodeURIComponent(message)}`;
}

// Trigger automatic Email Confirmation for Customer and Super Admin alerts
export async function triggerOrderEmailNotification(order: Order) {
  try {
    await triggerOrderPlacedWorkflow(order);
  } catch (err) {
    console.warn('Order email workflow trigger note:', err);
  }
}
