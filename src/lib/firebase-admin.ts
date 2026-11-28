import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

if (!getApps().length) {
  initializeApp({
    projectId: firebaseConfig.projectId,
  });
}

export const adminAuth = getAuth();

let cachedAdminDb: Firestore | null = null;

export function getAdminFirestore(): Firestore | null {
  try {
    if (!cachedAdminDb) {
      cachedAdminDb = firebaseConfig.firestoreDatabaseId
        ? getFirestore(firebaseConfig.firestoreDatabaseId)
        : getFirestore();
    }
    return cachedAdminDb;
  } catch {
    return null;
  }
}
