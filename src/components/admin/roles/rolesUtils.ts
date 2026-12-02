import type { ActivityLog, RoleDefinition, StaffUser } from '../../../types';
import {
  ALL_PERMISSIONS,
  PermissionDefinition,
  hasPermission,
} from '../../../lib/permissions';

export type MatrixViewFilter = 'all' | 'granted' | 'diff';
export type RoleColorKey = 'teal' | 'cyan' | 'slate' | 'amber';

export interface RoleColorTheme {
  key: RoleColorKey;
  chipBg: string;
  chipText: string;
  chipBorder: string;
  dotBg: string;
  cardRing: string;
  chartHex: string;
}

/**
 * Strictly Deep Teal (#0F766E), Marigold (#F2A007), Cyan-Teal (#1E6F7E), Slate (#475569), Warm Amber (#B45309).
 * ZERO purple/indigo anywhere.
 */
export const ROLE_COLOR_THEMES: Record<RoleColorKey, RoleColorTheme> = {
  teal: {
    key: 'teal',
    chipBg: 'bg-[#0F766E]/10',
    chipText: 'text-[#0F766E]',
    chipBorder: 'border-[#0F766E]/25',
    dotBg: 'bg-[#0F766E]',
    cardRing: 'ring-[#0F766E]/35 border-[#0F766E]',
    chartHex: '#0F766E',
  },
  cyan: {
    key: 'cyan',
    chipBg: 'bg-cyan-900/10',
    chipText: 'text-cyan-900',
    chipBorder: 'border-cyan-800/25',
    dotBg: 'bg-[#1E6F7E]',
    cardRing: 'ring-[#1E6F7E]/35 border-[#1E6F7E]',
    chartHex: '#1E6F7E',
  },
  slate: {
    key: 'slate',
    chipBg: 'bg-slate-100',
    chipText: 'text-slate-700',
    chipBorder: 'border-slate-300',
    dotBg: 'bg-[#475569]',
    cardRing: 'ring-slate-500/35 border-slate-500',
    chartHex: '#475569',
  },
  amber: {
    key: 'amber',
    chipBg: 'bg-[#F2A007]/15',
    chipText: 'text-amber-900',
    chipBorder: 'border-[#F2A007]/40',
    dotBg: 'bg-[#B45309]',
    cardRing: 'ring-[#F2A007]/50 border-[#F2A007]',
    chartHex: '#F2A007',
  },
};

export function getRoleColorTheme(colorKey?: string): RoleColorTheme {
  if (colorKey === 'cyan' || colorKey === 'slate' || colorKey === 'amber' || colorKey === 'teal') {
    return ROLE_COLOR_THEMES[colorKey];
  }
  return ROLE_COLOR_THEMES.teal;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatRoleNum(value: number | string, isBn: boolean): string {
  return isBn ? toBnDigits(value) : String(value);
}

export function getRoleDisplayName(role: Pick<RoleDefinition, 'name' | 'nameBn'>, isBn: boolean): string {
  return isBn ? role.nameBn || role.name : role.name || role.nameBn;
}

export function getPermissionDisplayName(perm: PermissionDefinition, isBn: boolean): string {
  return isBn ? perm.nameBn || perm.name : perm.name;
}

/**
 * Display grouping by area label names.
 * Note: `chatbot.email` displays under ইমেইল ও জিমেইল অ্যালার্ট (Email & Gmail Alerts),
 * keeping underlying permission keys unchanged.
 */
export interface PermissionAreaGroupMeta {
  id: string;
  titleBn: string;
  titleEn: string;
  order: number;
}

export const PERMISSION_AREA_GROUPS: PermissionAreaGroupMeta[] = [
  { id: 'orders', titleBn: 'অর্ডার ও বিক্রয়', titleEn: 'Orders & Sales', order: 1 },
  { id: 'products', titleBn: 'পণ্য, ক্যাটাগরি ও ল্যান্ডিং পেজ', titleEn: 'Products, Categories & Landing Pages', order: 2 },
  { id: 'inventory', titleBn: 'ইনভেন্টরি ও স্টক', titleEn: 'Inventory & Stock', order: 3 },
  { id: 'delivery', titleBn: 'ডেলিভারি ও কুরিয়ার', titleEn: 'Delivery & Couriers', order: 4 },
  { id: 'payments', titleBn: 'পেমেন্ট ও গেটওয়ে', titleEn: 'Payments & Gateways', order: 5 },
  { id: 'financials', titleBn: 'খরচ ও ব্যয় ব্যবস্থাপনা', titleEn: 'Costs & Financials', order: 6 },
  { id: 'coupons', titleBn: 'কুপন ও প্রোমোশন', titleEn: 'Coupons & Promotions', order: 7 },
  { id: 'reports', titleBn: 'রিপোর্ট ও ড্যাশবোর্ড', titleEn: 'Reports & Dashboards', order: 8 },
  { id: 'customers', titleBn: 'ক্রেতা ও রিভিউ', titleEn: 'Customers & Reviews', order: 9 },
  { id: 'whatsapp', titleBn: 'হোয়াটসঅ্যাপ অটোমেশন', titleEn: 'WhatsApp Automation', order: 10 },
  { id: 'chatbot', titleBn: 'স্টোর চ্যাটবট (AI ও রুল)', titleEn: 'Store Chatbot (AI & Rules)', order: 11 },
  { id: 'email', titleBn: 'ইমেইল ও জিমেইল অ্যালার্ট', titleEn: 'Email & Gmail Alerts', order: 12 },
  { id: 'marketing', titleBn: 'মার্কেটিং ও অ্যাড পিক্সেল', titleEn: 'Marketing & Ad Pixels', order: 13 },
  { id: 'sourcing', titleBn: 'সাপ্লায়ার ও ডিলার', titleEn: 'Suppliers & Dealers', order: 14 },
  { id: 'staff_roles', titleBn: 'স্টাফ, রোল ও অডিট লগ', titleEn: 'Staff, Roles & Audit Logs', order: 15 },
  { id: 'settings', titleBn: 'স্টোর সেটিংস ও এসইও', titleEn: 'Store Settings & SEO', order: 16 },
];

export function resolvePermissionDisplayGroupId(perm: PermissionDefinition): string {
  if (perm.areaGroupId && PERMISSION_AREA_GROUPS.some((g) => g.id === perm.areaGroupId)) {
    return perm.areaGroupId;
  }
  if (perm.id === 'chatbot.email') return 'email';

  const prefix = perm.id.split('.')[0];
  switch (prefix) {
    case 'orders':
      return 'orders';
    case 'products':
    case 'landing_pages':
    case 'categories':
      return 'products';
    case 'inventory':
      return 'inventory';
    case 'delivery':
      return 'delivery';
    case 'payments':
      return 'payments';
    case 'costs':
    case 'expenses':
      return 'financials';
    case 'coupons':
      return 'coupons';
    case 'reports':
    case 'performance':
    case 'my_dashboard':
      return 'reports';
    case 'customers':
    case 'reviews':
      return 'customers';
    case 'whatsapp':
      return 'whatsapp';
    case 'chatbot':
      return 'chatbot';
    case 'marketing':
      return 'marketing';
    case 'suppliers':
    case 'dealers':
      return 'sourcing';
    case 'staff':
    case 'roles':
    case 'logs':
      return 'staff_roles';
    case 'settings':
    case 'seo':
      return 'settings';
    default:
      return 'settings';
  }
}

export interface PermissionDisplayGroup {
  id: string;
  titleBn: string;
  titleEn: string;
  order: number;
  permissions: PermissionDefinition[];
}

export function buildGroupedPermissions(
  permissions: PermissionDefinition[] = ALL_PERMISSIONS
): PermissionDisplayGroup[] {
  const byGroupId = new Map<string, PermissionDefinition[]>();
  for (const p of permissions) {
    const gid = resolvePermissionDisplayGroupId(p);
    const list = byGroupId.get(gid) || [];
    list.push(p);
    byGroupId.set(gid, list);
  }

  return PERMISSION_AREA_GROUPS.map((meta) => ({
    ...meta,
    permissions: byGroupId.get(meta.id) || [],
  })).filter((g) => g.permissions.length > 0);
}

/**
 * G7: Sensitive-permission marking:
 * Keys concerning deletion, payments/gateway credentials, store settings,
 * staff/role management, or WhatsApp API credentials.
 */
const SENSITIVE_PERMISSION_IDS: ReadonlySet<string> = new Set([
  'products.delete',
  'orders.cancel',
  'orders.manage',
  'reviews.delete',
  'coupons.delete',
  'payments.collect',
  'payments.verify',
  'payments.gateways',
  'staff.create',
  'staff.edit',
  'staff.delete',
  'roles.manage',
  'settings.edit',
  'seo.manage',
  'marketing.manage',
  'whatsapp.settings',
]);

export function isSensitivePermission(permOrId: PermissionDefinition | string): boolean {
  const id = typeof permOrId === 'string' ? permOrId : permOrId.id;
  if (SENSITIVE_PERMISSION_IDS.has(id)) return true;
  if (id.endsWith('.delete')) return true;
  return false;
}

export function isCustomPermission(permOrId: PermissionDefinition | string): boolean {
  if (typeof permOrId !== 'string' && permOrId.isCustom) return true;
  const id = typeof permOrId === 'string' ? permOrId : permOrId.id;
  return id.startsWith('custom_perm_');
}

export function isRoleGranted(role: RoleDefinition, permId: string): boolean {
  if (role.id === 'super_admin' || role.isLocked) return true;
  if (role.permissions.includes('*')) return true;
  return role.permissions.includes(permId);
}

export interface RoleCoverageStat {
  role: RoleDefinition;
  grantedCount: number;
  totalCount: number;
  percent: number;
  memberCount: number;
}

export function computeRoleCoverageStats(
  roles: RoleDefinition[],
  staffList: StaffUser[],
  permissionsList: PermissionDefinition[] = ALL_PERMISSIONS
): RoleCoverageStat[] {
  const validKeySet = new Set(permissionsList.map((p) => p.id));
  const totalCount = permissionsList.length;
  const activeStaff = (staffList || []).filter((s) => !s.isRemoved);

  return roles.map((role) => {
    const grantedCount =
      role.id === 'super_admin' || role.permissions.includes('*')
        ? totalCount
        : Array.from(new Set(role.permissions.filter((k) => validKeySet.has(k)))).length;
    const percent = totalCount > 0 ? Math.round((grantedCount / totalCount) * 100) : 0;
    const memberCount = activeStaff.filter(
      (s) => String(s.role || 'moderator').trim().toLowerCase() === role.id.toLowerCase()
    ).length;

    return {
      role,
      grantedCount,
      totalCount,
      percent,
      memberCount,
    };
  });
}

export interface PermissionChangeItem {
  roleId: string;
  roleNameBn: string;
  roleNameEn: string;
  permId: string;
  permNameBn: string;
  permNameEn: string;
  action: 'granted' | 'revoked';
  isSensitive: boolean;
}

export function computePermissionChanges(
  baselineRoles: RoleDefinition[],
  draftRoles: RoleDefinition[],
  permissionsList: PermissionDefinition[] = ALL_PERMISSIONS
): PermissionChangeItem[] {
  const changes: PermissionChangeItem[] = [];
  const baseMap = new Map(baselineRoles.map((r) => [r.id, r]));

  for (const draft of draftRoles) {
    if (draft.id === 'super_admin' || draft.isLocked) continue;
    const base = baseMap.get(draft.id);
    if (!base) continue;

    for (const perm of permissionsList) {
      const wasGranted = isRoleGranted(base, perm.id);
      const isNowGranted = isRoleGranted(draft, perm.id);
      if (wasGranted !== isNowGranted) {
        changes.push({
          roleId: draft.id,
          roleNameBn: draft.nameBn || draft.name,
          roleNameEn: draft.name || draft.nameBn,
          permId: perm.id,
          permNameBn: perm.nameBn || perm.name,
          permNameEn: perm.name,
          action: isNowGranted ? 'granted' : 'revoked',
          isSensitive: isSensitivePermission(perm),
        });
      }
    }
  }

  return changes;
}

export interface ReverseLookupResult {
  grantingRoles: RoleDefinition[];
  holdingStaff: Array<{
    staff: StaffUser;
    roleLabelBn: string;
    roleLabelEn: string;
    isSuspended: boolean;
  }>;
}

export function computeReverseLookup(
  perm: PermissionDefinition,
  roles: RoleDefinition[],
  staffList: StaffUser[]
): ReverseLookupResult {
  const grantingRoles = roles.filter((r) => isRoleGranted(r, perm.id));
  const roleMap = new Map(roles.map((r) => [r.id.toLowerCase(), r]));

  const holdingStaff: ReverseLookupResult['holdingStaff'] = [];
  for (const s of staffList || []) {
    if (s.isRemoved) continue;
    const cleanRole = String(s.role || 'moderator').trim().toLowerCase();
    const matchedRole = roleMap.get(cleanRole);
    const hasViaRole = matchedRole ? isRoleGranted(matchedRole, perm.id) : false;
    const hasViaEffective =
      hasViaRole || hasPermission(s.role, s.permissions, perm.id);

    if (hasViaEffective) {
      holdingStaff.push({
        staff: s,
        roleLabelBn: matchedRole?.nameBn || matchedRole?.name || String(s.role || ''),
        roleLabelEn: matchedRole?.name || matchedRole?.nameBn || String(s.role || ''),
        isSuspended: s.isActive === false || s.status === 'suspended',
      });
    }
  }

  return { grantingRoles, holdingStaff };
}

export function extractRecentRoleAuditLogs(logs: ActivityLog[]): ActivityLog[] {
  const matching = (logs || []).filter((log) => {
    const mod = String(log.module || '').trim().toLowerCase();
    const action = String(log.action || '').trim().toLowerCase();
    return (
      mod === 'roles' ||
      action.includes('role permission') ||
      action.includes('custom role') ||
      action.includes('permission matrix')
    );
  });

  return [...matching]
    .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())
    .slice(0, 10);
}

const BN_MONTHS_SHORT = [
  'জানু',
  'ফেব্রু',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টে',
  'অক্টো',
  'নভে',
  'ডিসে',
];

const EN_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatRoleAuditDateTime(iso: string | undefined | null, isBn: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = d.getDate();
  const month = isBn ? BN_MONTHS_SHORT[d.getMonth()] : EN_MONTHS_SHORT[d.getMonth()];
  const year = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const raw = `${day} ${month} ${year} · ${hh}:${mm}`;
  return isBn ? toBnDigits(raw) : raw;
}

/**
 * G9: Formula-injection safe CSV export of the current filtered matrix scope.
 */
function csvCell(raw: string | number | null | undefined): string {
  let str = String(raw ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function exportRolesMatrixCsv(
  groups: PermissionDisplayGroup[],
  roles: RoleDefinition[],
  isBn: boolean
): void {
  const baseHeaders = isBn
    ? ['মডিউল', 'পারমিশন', 'পারমিশন কী', 'সংবেদনশীল']
    : ['Area', 'Permission', 'Permission Key', 'Sensitive'];
  const roleHeaders = roles.map((r) => getRoleDisplayName(r, isBn));
  const headers = [...baseHeaders, ...roleHeaders];

  const lines = [headers.map(csvCell).join(',')];

  for (const group of groups) {
    const groupTitle = isBn ? group.titleBn : group.titleEn;
    for (const perm of group.permissions) {
      const sensitiveLabel = isSensitivePermission(perm)
        ? isBn
          ? 'হ্যাঁ'
          : 'Yes'
        : isBn
        ? 'না'
        : 'No';
      const rowValues = [
        groupTitle,
        getPermissionDisplayName(perm, isBn),
        perm.id,
        sensitiveLabel,
        ...roles.map((r) =>
          isRoleGranted(r, perm.id)
            ? isBn
              ? 'হ্যাঁ'
              : 'Yes'
            : isBn
            ? 'না'
            : 'No'
        ),
      ];
      lines.push(rowValues.map(csvCell).join(','));
    }
  }

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `kenax-roles-permissions-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeHtml(text: string | number | null | undefined): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * G9: Clean hidden-iframe XSS-escaped print sheet for the current filtered matrix scope.
 */
export function printRolesMatrix(
  groups: PermissionDisplayGroup[],
  roles: RoleDefinition[],
  coverageStats: RoleCoverageStat[],
  filterSummary: string,
  isBn: boolean
): void {
  const title = isBn ? 'রোল ও পারমিশন ম্যাট্রিক্স — KenaX BD' : 'Roles & Permissions Matrix — KenaX BD';
  const generated = formatRoleAuditDateTime(new Date().toISOString(), isBn);

  const roleHeaderHtml = roles
    .map((r) => `<th>${escapeHtml(getRoleDisplayName(r, isBn))}</th>`)
    .join('');

  const bodyRowsHtml = groups
    .map((group) => {
      const gTitle = isBn ? group.titleBn : group.titleEn;
      const gRow = `<tr class="group-row"><td colspan="${roles.length + 1}">${escapeHtml(gTitle)}</td></tr>`;
      const permRows = group.permissions
        .map((perm) => {
          const sensTag = isSensitivePermission(perm)
            ? ` <span class="sens">[${escapeHtml(isBn ? 'সংবেদনশীল' : 'Sensitive')}]</span>`
            : '';
          const cells = roles
            .map((r) => {
              const ok = isRoleGranted(r, perm.id);
              return `<td class="${ok ? 'yes' : 'no'}">${escapeHtml(
                ok ? (isBn ? 'হ্যাঁ' : 'Yes') : isBn ? 'না' : 'No'
              )}</td>`;
            })
            .join('');
          return `<tr>
            <td><div class="pname">${escapeHtml(getPermissionDisplayName(perm, isBn))}${sensTag}</div><div class="pkey">${escapeHtml(perm.id)}</div></td>
            ${cells}
          </tr>`;
        })
        .join('');
      return gRow + permRows;
    })
    .join('');

  const totalsCellsHtml = coverageStats
    .map(
      (s) =>
        `<td class="tot">${escapeHtml(
          `${formatRoleNum(s.grantedCount, isBn)}/${formatRoleNum(s.totalCount, isBn)} (${formatRoleNum(s.percent, isBn)}%)`
        )}</td>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="${isBn ? 'bn' : 'en'}">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; padding: 20px; margin: 0; }
  h1 { font-size: 18px; margin: 0 0 4px; color: #0F766E; }
  .meta { font-size: 11px; color: #475569; margin-bottom: 14px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: center; }
  th:first-child, td:first-child { text-align: left; }
  th { background: #0F766E; color: #ffffff; font-weight: 700; }
  tr.group-row td { background: #FFF9EC; color: #0F766E; font-weight: 700; text-align: left; }
  .pname { font-weight: 600; color: #0f172a; }
  .pkey { font-size: 10px; color: #64748b; font-family: monospace; }
  .sens { font-size: 10px; color: #b45309; font-weight: 700; }
  td.yes { color: #0F766E; font-weight: 700; background: #f0fdfa; }
  td.no { color: #94a3b8; }
  tfoot td { background: #f8fafc; font-weight: 700; color: #0f172a; border-top: 2px solid #0F766E; }
</style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">${escapeHtml(filterSummary)} · ${escapeHtml(generated)}</div>
  <table>
    <thead>
      <tr>
        <th>${escapeHtml(isBn ? 'পারমিশন' : 'Permission')}</th>
        ${roleHeaderHtml}
      </tr>
    </thead>
    <tbody>${bodyRowsHtml}</tbody>
    <tfoot>
      <tr>
        <td>${escapeHtml(isBn ? 'মোট অনুমোদন (পূর্ণ ম্যাট্রিক্স)' : 'Total Granted (Full Matrix)')}</td>
        ${totalsCellsHtml}
      </tr>
    </tfoot>
  </table>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  document.body.appendChild(iframe);

  const docObj = iframe.contentWindow?.document;
  if (docObj) {
    docObj.open();
    docObj.write(html);
    docObj.close();
    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        window.setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1200);
      }
    }, 200);
  } else if (iframe.parentNode) {
    iframe.parentNode.removeChild(iframe);
  }
}
