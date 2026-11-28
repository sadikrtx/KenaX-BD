import fs from 'fs';
import path from 'path';
import type { StaffUser } from '../types/index.ts';
import { normalizeBDPhoneNumber } from '../utils/phoneUtils.ts';
import {
  getStaffCredential,
  setStaffCredential,
  deleteStaffCredential,
  revokeStaffTokens,
  sanitizeStaffForResponse,
} from '../lib/serverStaffAuth.ts';

const SERVER_STORE_DIR = path.join(process.cwd(), 'data');
const MERGED_STAFF_IDS_FILE = path.join(SERVER_STORE_DIR, 'merged_staff_ids.json');

// Baseline Super Admin metadata ONLY — NEVER contains plaintext passwords or hashes
const DEFAULT_STAFF: StaffUser[] = [
  {
    id: 'staff-super-2',
    name: 'Super Admin',
    email: 'sadikrtx3060@gmail.com',
    phone: '01719143897',
    role: 'super_admin',
    permissions: ['*'],
    status: 'active',
    isActive: true,
    createdAt: '2025-01-01T00:00:00Z',
    createdBy: 'System Root',
  },
];

const ROLE_ORDER: Record<string, number> = {
  super_admin: 0,
  admin: 1,
  manager: 2,
  moderator: 3,
};

function sortStaffStoreDeterministically(list: StaffUser[]): StaffUser[] {
  return [...list].sort((a, b) => {
    const remA = a.isRemoved ? 1 : 0;
    const remB = b.isRemoved ? 1 : 0;
    if (remA !== remB) return remA - remB;

    const actA = a.isActive === false || a.status === 'suspended' ? 1 : 0;
    const actB = b.isActive === false || b.status === 'suspended' ? 1 : 0;
    if (actA !== actB) return actA - actB;

    const rankA = ROLE_ORDER[String(a.role || '').toLowerCase()] ?? 9;
    const rankB = ROLE_ORDER[String(b.role || '').toLowerCase()] ?? 9;
    if (rankA !== rankB) return rankA - rankB;

    const timeA = a.createdAt ? Date.parse(a.createdAt) : Number.MAX_SAFE_INTEGER;
    const timeB = b.createdAt ? Date.parse(b.createdAt) : Number.MAX_SAFE_INTEGER;
    const safeA = Number.isFinite(timeA) ? timeA : Number.MAX_SAFE_INTEGER;
    const safeB = Number.isFinite(timeB) ? timeB : Number.MAX_SAFE_INTEGER;
    if (safeA !== safeB) return safeA - safeB;

    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

function readMergedStaffIds(): Set<string> {
  try {
    if (fs.existsSync(MERGED_STAFF_IDS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MERGED_STAFF_IDS_FILE, 'utf-8'));
      if (Array.isArray(parsed)) {
        return new Set(parsed.map((v) => String(v || '').trim()).filter(Boolean));
      }
    }
  } catch (err) {
    console.warn('[Server Staff] Error reading merged_staff_ids.json:', err);
  }
  return new Set<string>();
}

function writeMergedStaffIds(ids: Set<string>): void {
  try {
    if (!fs.existsSync(SERVER_STORE_DIR)) {
      fs.mkdirSync(SERVER_STORE_DIR, { recursive: true });
    }
    fs.writeFileSync(MERGED_STAFF_IDS_FILE, JSON.stringify(Array.from(ids).sort(), null, 2), 'utf-8');
  } catch (err) {
    console.warn('[Server Staff] Error writing merged_staff_ids.json:', err);
  }
}

function addMergedStaffId(staffId: string): void {
  const cleanId = String(staffId || '').trim();
  if (!cleanId) return;
  const ids = readMergedStaffIds();
  if (!ids.has(cleanId)) {
    ids.add(cleanId);
    writeMergedStaffIds(ids);
  }
}

function removeMergedStaffId(staffId: string): void {
  const cleanId = String(staffId || '').trim();
  if (!cleanId) return;
  const ids = readMergedStaffIds();
  if (ids.delete(cleanId)) {
    writeMergedStaffIds(ids);
  }
}

function normalizeLegacySuperEmail(email?: string): string {
  const lower = String(email || '').trim().toLowerCase();
  if (lower === 'super@kenaxbd.com' || lower === 'superadmin@kenaxbd.com') {
    return 'sadikrtx3060@gmail.com';
  }
  return lower;
}

function migrateAnyInlineSecretToCredentialStore(staff: StaffUser): StaffUser {
  const anyStaff = staff as any;
  const normalizedEmail = normalizeLegacySuperEmail(staff.email);
  const rawSecret =
    (typeof anyStaff.password === 'string' && anyStaff.password.trim()) ||
    (typeof anyStaff.passwordHash === 'string' && anyStaff.passwordHash.trim()) ||
    '';

  if (staff.id && rawSecret && !getStaffCredential(staff.id)) {
    try {
      setStaffCredential(staff.id, normalizedEmail, rawSecret, false);
    } catch (err) {
      console.warn('[Server Staff] Failed migrating inline secret to credential store:', err);
    }
  }
  return sanitizeStaffForResponse({ ...staff, email: normalizedEmail || staff.email }) as StaffUser;
}

function ensureBootstrapSuperAdminCredential(superStaffId: string): void {
  const existingCred = getStaffCredential(superStaffId);
  if (!existingCred) {
    const envBootstrapPassword = String(process.env.INITIAL_SUPER_ADMIN_PASSWORD || '').trim();
    if (envBootstrapPassword) {
      setStaffCredential(superStaffId, DEFAULT_STAFF[0].email, envBootstrapPassword, false);
    }
  } else if (existingCred.email !== DEFAULT_STAFF[0].email) {
    setStaffCredential(superStaffId, DEFAULT_STAFF[0].email, existingCred.passwordHash, false);
  }
}

function readStaffFromFile(filePath: string): StaffUser[] {
  try {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(migrateAnyInlineSecretToCredentialStore);
      }
    }
  } catch (err) {
    console.warn(`[Server Staff] Error reading file ${filePath}:`, err);
  }
  return [];
}

function writeStaffToBothFiles(staffList: StaffUser[]): void {
  try {
    if (!fs.existsSync(SERVER_STORE_DIR)) {
      fs.mkdirSync(SERVER_STORE_DIR, { recursive: true });
    }
    const sanitized = sortStaffStoreDeterministically(
      staffList.map((s) => sanitizeStaffForResponse(s, true) as StaffUser)
    );
    const file1 = path.join(SERVER_STORE_DIR, 'server_staff.json');
    const file2 = path.join(SERVER_STORE_DIR, 'preview_server_staff.json');
    const content = JSON.stringify(sanitized, null, 2);
    fs.writeFileSync(file1, content, 'utf-8');
    fs.writeFileSync(file2, content, 'utf-8');
  } catch (err) {
    console.error('[Server Staff] Error writing staff files:', err);
  }
}

export function getAllStaffFromStore(_isEnvPreview?: boolean): StaffUser[] {
  try {
    if (!fs.existsSync(SERVER_STORE_DIR)) {
      fs.mkdirSync(SERVER_STORE_DIR, { recursive: true });
    }
    const file1 = path.join(SERVER_STORE_DIR, 'server_staff.json');
    const file2 = path.join(SERVER_STORE_DIR, 'preview_server_staff.json');

    const list1 = readStaffFromFile(file1);
    const list2 = readStaffFromFile(file2);
    const mergedIds = readMergedStaffIds();

    // Merge strictly by document ID (never by email), so a surviving owner record with a
    // non-default ID never resurrects `staff-super-2` and distinct records never cross-contaminate.
    const staffById = new Map<string, StaffUser>();

    const upsertById = (s: StaffUser) => {
      if (!s || !s.id) return;
      const idKey = String(s.id).trim();
      if (!idKey || mergedIds.has(idKey)) return;
      const clean = sanitizeStaffForResponse(
        {
          ...s,
          id: idKey,
          email: normalizeLegacySuperEmail(s.email) || s.email,
        },
        true
      ) as StaffUser;
      const existing = staffById.get(idKey);
      staffById.set(idKey, existing ? { ...existing, ...clean } : clean);
    };

    for (const s of list2) {
      upsertById(s);
    }
    for (const s of list1) {
      upsertById(s);
    }

    const currentList = Array.from(staffById.values());
    const activeOwnerSuper = currentList.find(
      (s) =>
        s.role === 'super_admin' &&
        !s.isRemoved &&
        s.isActive !== false &&
        s.status !== 'suspended' &&
        normalizeLegacySuperEmail(s.email) === 'sadikrtx3060@gmail.com'
    );
    const anyActiveSuper = currentList.some(
      (s) => s.role === 'super_admin' && !s.isRemoved && s.isActive !== false && s.status !== 'suspended'
    );

    // Seed DEFAULT_STAFF (`staff-super-2`) ONLY when no active owner Super Admin exists AND
    // either `staff-super-2` was not merged away OR there is no active Super Admin at all.
    if (!activeOwnerSuper && (!mergedIds.has(DEFAULT_STAFF[0].id) || !anyActiveSuper)) {
      staffById.set(DEFAULT_STAFF[0].id, sanitizeStaffForResponse(DEFAULT_STAFF[0], true) as StaffUser);
    }

    const mergedList = sortStaffStoreDeterministically(
      Array.from(staffById.values()).map((s) => sanitizeStaffForResponse(s, true) as StaffUser)
    );

    const bootstrapTarget = mergedList.find(
      (s) =>
        s.role === 'super_admin' &&
        !s.isRemoved &&
        normalizeLegacySuperEmail(s.email) === 'sadikrtx3060@gmail.com'
    );
    if (bootstrapTarget) {
      ensureBootstrapSuperAdminCredential(bootstrapTarget.id);
    }

    if (mergedList.length > 0) {
      writeStaffToBothFiles(mergedList);
      return mergedList;
    }
  } catch (err) {
    console.warn('[Server Staff] Error getting staff:', err);
  }
  return DEFAULT_STAFF.map((s) => sanitizeStaffForResponse(s, true) as StaffUser);
}

export function saveStaffToStore(staff: StaffUser, _isEnvPreview?: boolean): StaffUser {
  try {
    const rawPassword = typeof staff.password === 'string' && staff.password.trim() ? staff.password.trim() : '';
    const sanitizedStaff: StaffUser = sanitizeStaffForResponse(
      {
        ...staff,
        email: normalizeLegacySuperEmail(staff.email) || String(staff.email || '').trim().toLowerCase(),
        phone: staff.phone && staff.phone !== 'N/A' ? normalizeBDPhoneNumber(staff.phone) : staff.phone,
        isActive: staff.isActive !== false && staff.status !== 'suspended',
        status: staff.isActive === false || staff.status === 'suspended' ? 'suspended' : 'active',
      },
      true
    ) as StaffUser;

    // Ensure a saved/surviving ID is never blocked by the merged tombstone list
    removeMergedStaffId(sanitizedStaff.id);

    const current = getAllStaffFromStore();
    const idx = current.findIndex((s) => s.id === sanitizedStaff.id);
    const prev = idx >= 0 ? current[idx] : null;

    if (rawPassword) {
      setStaffCredential(sanitizedStaff.id, sanitizedStaff.email, rawPassword, true);
    } else if (prev && (prev.role !== sanitizedStaff.role || prev.isActive !== sanitizedStaff.isActive || prev.status !== sanitizedStaff.status)) {
      revokeStaffTokens(sanitizedStaff.id);
    }

    if (idx >= 0) {
      current[idx] = { ...current[idx], ...sanitizedStaff };
    } else {
      current.unshift(sanitizedStaff);
    }
    writeStaffToBothFiles(current);
    return sanitizeStaffForResponse(idx >= 0 ? current[idx] : sanitizedStaff, true) as StaffUser;
  } catch (err) {
    console.error('[Server Staff] Error saving staff:', err);
  }
  return sanitizeStaffForResponse(staff, true) as StaffUser;
}

export function deleteStaffFromStore(staffId: string, _isEnvPreview?: boolean): boolean {
  try {
    const current = getAllStaffFromStore();
    const target = current.find(
      (s) => s.id === staffId || s.email.toLowerCase() === staffId.toLowerCase()
    );
    const filtered = current.filter(
      (s) => s.id !== staffId && s.email.toLowerCase() !== staffId.toLowerCase()
    );
    // Ensure at least one active Super Admin remains
    if (!filtered.some((s) => s.role === 'super_admin' && s.isActive !== false && !s.isRemoved)) {
      return false;
    }
    if (target) {
      deleteStaffCredential(target.id);
      addMergedStaffId(target.id);
    }
    writeStaffToBothFiles(filtered);
    return true;
  } catch (err) {
    console.error('[Server Staff] Error deleting staff:', err);
    return false;
  }
}

/**
 * Remove a single duplicate staff record strictly by its document ID,
 * leaving any surviving record that shares the same email untouched,
 * and tombstoning the removed ID so DEFAULT_STAFF can never resurrect it.
 */
export function removeStaffByIdOnly(staffId: string): boolean {
  try {
    const cleanId = String(staffId || '').trim();
    if (!cleanId) return false;
    const current = getAllStaffFromStore();
    const filtered = current.filter((s) => s.id !== cleanId);
    if (!filtered.some((s) => s.role === 'super_admin' && s.isActive !== false && !s.isRemoved)) {
      return false;
    }
    addMergedStaffId(cleanId);
    writeStaffToBothFiles(filtered);
    return true;
  } catch (err) {
    console.error('[Server Staff] Error removing duplicate staff by ID:', err);
    return false;
  }
}
