import { StaffUser, UserRole } from '../types';
import { hasPermission } from '../lib/permissions';

export type DeliverySection = 'setup' | 'parcel-tracking';

const ALLOWED_DELIVERY_SECTIONS = new Set<string>(['setup', 'parcel-tracking']);

/**
 * Safely parses the intended Delivery section (`setup` | `parcel-tracking`)
 * from URL search params or hash fragment. Strictly whitelisted — never accepts
 * arbitrary external URLs or untrusted values.
 */
export function parseDeliverySectionFromLocation(
  search: string = '',
  hash: string = ''
): DeliverySection | null {
  try {
    const params = new URLSearchParams(search || '');
    const rawSection = (params.get('section') || '').trim().toLowerCase();
    if (rawSection === 'parcel-tracking' || rawSection === 'tracking') {
      return 'parcel-tracking';
    }
    if (rawSection === 'setup' || rawSection === 'delivery-setup') {
      return 'setup';
    }
    const cleanHash = (hash || '').trim().toLowerCase().replace(/^#/, '');
    if (cleanHash === 'parcel-tracking' || cleanHash === 'tracking') {
      return 'parcel-tracking';
    }
    if (cleanHash === 'delivery-setup' || cleanHash === 'setup') {
      return 'setup';
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Builds a clean internal admin URL path (`/admin`, `/admin/orders`,
 * `/admin/products`, `/admin/facebook-ads`, etc.), stripping legacy `view` and
 * `tab` query parameters while keeping optional whitelisted sub-params.
 */
export function buildAdminUrlWithDestination(
  currentHref: string,
  options: {
    tab?: string | null;
    section?: DeliverySection | null;
    extraParams?: Record<string, string | null | undefined>;
  }
): string {
  const url = new URL(currentHref, 'https://kenax.local');
  const existingTab = parseAdminTabFromLocation(url.pathname, url.search);
  const rawActiveTab = options.tab !== undefined ? options.tab : existingTab;
  const activeTab = resolveAdminTabAlias(rawActiveTab || '');

  // Remove legacy query parameters so URLs stay clean
  url.searchParams.delete('view');
  url.searchParams.delete('tab');

  const cleanPath =
    !activeTab || activeTab === 'overview' || activeTab === 'dashboard'
      ? '/admin'
      : `/admin/${encodeURIComponent(activeTab)}`;

  if (activeTab === 'delivery') {
    if (options.section && ALLOWED_DELIVERY_SECTIONS.has(options.section)) {
      url.searchParams.set('section', options.section);
    } else if (options.section === null) {
      url.searchParams.delete('section');
    } else {
      const existing = parseDeliverySectionFromLocation(url.search, url.hash);
      if (existing) {
        url.searchParams.set('section', existing);
      } else {
        url.searchParams.delete('section');
      }
    }
  } else {
    url.searchParams.delete('section');
  }

  if (options.extraParams) {
    for (const [k, v] of Object.entries(options.extraParams)) {
      if (k === 'view' || k === 'tab') continue;
      if (v) url.searchParams.set(k, v);
      else url.searchParams.delete(k);
    }
  }

  const searchStr = url.searchParams.toString();
  return `${cleanPath}${searchStr ? `?${searchStr}` : ''}`;
}

/**
 * Resolves authentication state when browser `popstate` fires on an admin route.
 * CRITICAL FIX: Never revokes authentication on `popstate` (fragment clicks or browser
 * Back/Forward) if a valid non-expired staff session exists.
 */
export function resolveAdminPopStateAuth(
  currentStaff: StaffUser | null,
  restoredSession: StaffUser | null
): { authenticated: boolean; staff: StaffUser | null } {
  const validStaff = restoredSession || currentStaff;
  const isValidRole =
    Boolean(validStaff) &&
    ['super_admin', 'admin', 'manager', 'moderator'].includes(String(validStaff?.role || '')) &&
    validStaff?.isActive !== false &&
    validStaff?.status !== 'suspended' &&
    !validStaff?.isRemoved;

  if (isValidRole && validStaff) {
    return { authenticated: true, staff: validStaff };
  }
  return { authenticated: false, staff: null };
}

export type AdminGateState = 'storefront' | 'loading' | 'login' | 'portal';

/**
 * Determines what the top-level admin route should render:
 * - Never redirects to login while auth/session is still hydrating (`loading`).
 * - Opens `portal` directly when an active staff session is present.
 * - Shows `login` only when hydration has completed and no valid session exists.
 */
export function resolveAdminGateState(params: {
  isAdminView: boolean;
  isAuthHydrating: boolean;
  isStaff: boolean;
  isAdminPortalAuthenticated: boolean;
}): AdminGateState {
  if (!params.isAdminView) return 'storefront';
  if (params.isStaff && params.isAdminPortalAuthenticated) return 'portal';
  if (params.isAuthHydrating) return 'loading';
  return 'login';
}

/**
 * Checks whether a logged-in staff member has permission to view Delivery & Parcel Tracking.
 * Missing permission must render an in-place Bangla "অনুমতি নেই" state — NEVER a login prompt.
 */
export function hasDeliveryPermission(role: UserRole, permissions: string[]): boolean {
  if (role === 'super_admin') return true;
  return hasPermission(role, permissions, 'delivery.view');
}

export const ADMIN_TAB_ROUTE_ALIASES: Record<string, string> = {
  sms: 'sms-gateway',
  'sms-alert': 'sms-gateway',
  'sms-alerts': 'sms-gateway',
  'sms-gateway': 'sms-gateway',
  'sms-settings': 'sms-gateway',
  telegram: 'telegram-bot',
  'telegram-bot': 'telegram-bot',
  'telegram-alerts': 'telegram-bot',
  whatsapp: 'chat-bot',
  'whatsapp-bot': 'chat-bot',
  'whatsapp-automation': 'chat-bot',
  gmail: 'gmail-alerts',
  'gmail-alerts': 'gmail-alerts',
  'email-alerts': 'gmail-alerts',
  chatbot: 'chat-bot',
  'chat-bot': 'chat-bot',
  'ai-chatbot': 'chat-bot',
  'chat-bot-management': 'chat-bot-management',
  'bot-management': 'chat-bot-management',
};

export function resolveAdminTabAlias(rawTab?: string | null): string {
  const normalized = String(rawTab || '').trim().toLowerCase();
  if (!normalized) return '';
  return ADMIN_TAB_ROUTE_ALIASES[normalized] || normalized;
}

export function isLegacyWhatsAppAdminRoute(
  pathname: string = '',
  search: string = ''
): boolean {
  try {
    const params = new URLSearchParams(search || '');
    const queryTab = String(params.get('tab') || '').trim().toLowerCase();
    if (queryTab === 'whatsapp' || queryTab === 'whatsapp-bot' || queryTab === 'whatsapp-automation') {
      return true;
    }
  } catch {}
  const clean = String(pathname || '').trim().toLowerCase().replace(/\/+$/, '');
  if (clean.startsWith('/admin/')) {
    const slug = clean.slice('/admin/'.length).split('/')[0] || '';
    return slug === 'whatsapp' || slug === 'whatsapp-bot' || slug === 'whatsapp-automation';
  }
  return false;
}

export function parseChatBotChannelFromLocation(
  pathname: string = '',
  search: string = ''
): string | null {
  if (isLegacyWhatsAppAdminRoute(pathname, search)) {
    return 'whatsapp';
  }
  try {
    const params = new URLSearchParams(search || '');
    const rawChannel = String(params.get('channel') || '').trim().toLowerCase();
    if (rawChannel) return rawChannel;
  } catch {}
  return null;
}

export function isAdminRoutePath(pathname?: string | null): boolean {
  const clean = String(pathname || '').trim().toLowerCase().replace(/\/+$/, '');
  if (!clean) return false;
  return (
    clean === '/admin' ||
    clean === '/admin-dashboard' ||
    clean === '/admin-portal' ||
    clean.startsWith('/admin/')
  );
}

export function parseAdminTabFromLocation(
  pathname: string = '',
  search: string = ''
): string | null {
  try {
    const params = new URLSearchParams(search || '');
    const queryTab = resolveAdminTabAlias(params.get('tab'));
    if (queryTab) return queryTab;
  } catch {}

  const clean = String(pathname || '').trim().toLowerCase().replace(/\/+$/, '');
  if (clean.startsWith('/admin/')) {
    const slug = clean.slice('/admin/'.length).split('/')[0] || '';
    if (!slug || slug === 'dashboard') return null;
    return resolveAdminTabAlias(slug);
  }
  return null;
}

