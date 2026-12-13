/**
 * KenaX BD — Single Central Firebase Admin SDK Initializer.
 *
 * Uses ACTIVE_FIREBASE_CONFIG from ./appEnv.ts (fail-safe to TEST project unless
 * explicitly hosted on a PRODUCTION_HOSTS domain) and always connects to the
 * plain `(default)` Firestore database with NO named database ID.
 */

import { initializeApp, getApps, getApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { ACTIVE_FIREBASE_CONFIG } from './appEnv.ts';

function ensureAdminApp(): App {
  if (getApps().length) {
    return getApp();
  }
  return initializeApp({
    projectId: ACTIVE_FIREBASE_CONFIG.projectId,
  });
}

const adminApp = ensureAdminApp();

export const adminAuth: Auth = getAuth(adminApp);

export function getAdminAuthSafe(): Auth | null {
  try {
    return getAuth(ensureAdminApp());
  } catch {
    return null;
  }
}

let cachedAdminDb: Firestore | null = null;

export function getAdminFirestore(): Firestore | null {
  try {
    if (!cachedAdminDb) {
      cachedAdminDb = getFirestore(ensureAdminApp());
    }
    return cachedAdminDb;
  } catch {
    return null;
  }
}
