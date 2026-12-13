import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';
import type { CustomRolePermissionDef, RoleDefinition, RolePermissionsConfig } from '../types';
import {
  DEFAULT_ROLE_PERMISSIONS,
  buildDefaultRoleDefinitions,
  getLiveCustomPermissions,
  sanitizeCustomPermissionsList,
  sanitizeRolePermissionKeys,
  sanitizeRolePermissionsConfig,
  setLiveCustomPermissions,
  setLiveRoleDefinitions,
} from './permissions';
import { auth, buildStaffAuthHeaders, db, subscribeWhenFirebaseAuthenticated } from './firebase';

const ROLE_PERMISSIONS_DOC_PATH = ['settings', 'rolePermissions'] as const;

export function createSeededRolePermissionsConfig(): RolePermissionsConfig {
  return {
    version: 1,
    roles: buildDefaultRoleDefinitions(),
    customPermissions: [],
  };
}

/**
 * Best-effort cloud persistence when phantom keys were stripped from an existing Firestore doc.
 * Silently ignored if the current user is not permitted to write `settings/rolePermissions`.
 */
function persistCleanedFirestoreConfigIfAllowed(cleaned: RolePermissionsConfig): void {
  try {
    if (auth?.currentUser) {
      setDoc(doc(db, ...ROLE_PERMISSIONS_DOC_PATH), cleaned, { merge: false }).catch(() => {});
    }
  } catch {}
}

/**
 * Reads persisted role grants & custom permissions from Firestore `settings/rolePermissions`,
 * falling back to `/api/staff-auth/role-permissions` or the seeded default (`65/59/50/17`).
 */
export async function loadRolePermissionsFromDB(): Promise<RolePermissionsConfig> {
  try {
    const snap = await getDoc(doc(db, ...ROLE_PERMISSIONS_DOC_PATH));
    if (snap.exists()) {
      const data = snap.data() as Partial<RolePermissionsConfig> | undefined;
      if (data && Array.isArray(data.roles) && data.roles.length > 0) {
        const { config: cleaned, hadRemovedKeys } = sanitizeRolePermissionsConfig(data);
        setLiveCustomPermissions(cleaned.customPermissions || []);
        setLiveRoleDefinitions(cleaned.roles, true);
        if (hadRemovedKeys) {
          persistCleanedFirestoreConfigIfAllowed(cleaned);
        }
        return cleaned;
      }
    }
  } catch {}

  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch('/api/staff-auth/role-permissions', {
      method: 'GET',
      headers,
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data?.ok && Array.isArray(data.config?.roles) && data.config.roles.length > 0) {
        const { config: cleaned } = sanitizeRolePermissionsConfig(data.config);
        setLiveCustomPermissions(cleaned.customPermissions || []);
        setLiveRoleDefinitions(cleaned.roles, Boolean(data.stored));
        return cleaned;
      }
    }
  } catch {}

  const fallback = createSeededRolePermissionsConfig();
  setLiveCustomPermissions([]);
  setLiveRoleDefinitions(fallback.roles, false);
  return fallback;
}

/**
 * Persists edited role grants, custom roles, and custom permissions to Firestore `settings/rolePermissions`
 * and Express `/api/staff-auth/role-permissions`, then updates live enforcement immediately.
 */
export async function saveRolePermissionsToDB(
  roles: RoleDefinition[],
  updatedBy?: string,
  customPermissions?: CustomRolePermissionDef[]
): Promise<RolePermissionsConfig> {
  const nowIso = new Date().toISOString();
  const cleanCustomPerms = sanitizeCustomPermissionsList(
    Array.isArray(customPermissions) ? customPermissions : getLiveCustomPermissions()
  );
  const superAdminPerms = Array.from(
    new Set([
      ...DEFAULT_ROLE_PERMISSIONS.super_admin,
      ...cleanCustomPerms.map((p) => p.id),
    ])
  );

  const payload: RolePermissionsConfig = {
    version: 1,
    roles: roles.map((r) => ({
      id: r.id,
      name: r.name,
      nameBn: r.nameBn,
      ...(r.description ? { description: r.description } : {}),
      colorKey: r.colorKey || 'teal',
      isSystem: Boolean(r.isSystem),
      isLocked: r.id === 'super_admin',
      permissions:
        r.id === 'super_admin'
          ? superAdminPerms
          : sanitizeRolePermissionKeys(r.permissions || []),
      ...(r.createdAt ? { createdAt: r.createdAt } : {}),
      updatedAt: nowIso,
    })),
    customPermissions: cleanCustomPerms,
    updatedAt: nowIso,
    ...(updatedBy ? { updatedBy } : {}),
  };

  // Update live enforcement immediately
  setLiveCustomPermissions(cleanCustomPerms);
  setLiveRoleDefinitions(payload.roles, true);

  let savedToFirestore = false;
  let savedToServer = false;

  // 1. Firestore `settings/rolePermissions` (primary cloud store)
  try {
    if (auth?.currentUser) {
      await setDoc(doc(db, ...ROLE_PERMISSIONS_DOC_PATH), payload, { merge: false });
      savedToFirestore = true;
    }
  } catch (err) {
    console.warn('[RolePermissions] Firestore save notice:', err);
  }

  // 2. Server endpoint `/api/staff-auth/role-permissions` (local/preview server + Firestore sync fallback)
  try {
    const headers = await buildStaffAuthHeaders();
    if (headers['Authorization']) {
      const res = await fetch('/api/staff-auth/role-permissions', {
        method: 'PUT',
        headers,
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        savedToServer = true;
      }
    }
  } catch (err) {
    console.warn('[RolePermissions] Server save notice:', err);
  }

  if (!savedToFirestore && !savedToServer) {
    // Retry Firestore directly if server wasn't reachable and Firebase Auth exists
    await setDoc(doc(db, ...ROLE_PERMISSIONS_DOC_PATH), payload, { merge: false });
  }

  return payload;
}

/**
 * Real-time subscription to `settings/rolePermissions` once authenticated.
 */
export function subscribeToRolePermissions(
  onUpdate: (config: RolePermissionsConfig, isStored: boolean) => void
): () => void {
  // Trigger non-blocking server read too in case client is in local server-token mode without Firebase Auth
  loadRolePermissionsFromDB()
    .then((cfg) => onUpdate(cfg, true))
    .catch(() => {});

  return subscribeWhenFirebaseAuthenticated(() => {
    try {
      const ref = doc(db, ...ROLE_PERMISSIONS_DOC_PATH);
      return onSnapshot(
        ref,
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as Partial<RolePermissionsConfig> | undefined;
            if (data && Array.isArray(data.roles) && data.roles.length > 0) {
              const { config: cleaned, hadRemovedKeys } = sanitizeRolePermissionsConfig(data);
              setLiveCustomPermissions(cleaned.customPermissions || []);
              setLiveRoleDefinitions(cleaned.roles, true);
              if (hadRemovedKeys) {
                persistCleanedFirestoreConfigIfAllowed(cleaned);
              }
              onUpdate(cleaned, true);
              return;
            }
          }
          const defaults = createSeededRolePermissionsConfig();
          setLiveCustomPermissions([]);
          setLiveRoleDefinitions(defaults.roles, false);
          onUpdate(defaults, false);
        },
        () => {}
      );
    } catch {
      return () => {};
    }
  }, { minStaffLevel: 'moderator' });
}
