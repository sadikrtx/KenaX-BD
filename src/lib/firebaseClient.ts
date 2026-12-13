/**
 * KenaX BD — Single Central Firebase Client SDK Initializer.
 *
 * ALL client-side (and Node client-SDK sync) Firebase App, Firestore, and Auth
 * instances MUST come from this module.
 * - Uses ACTIVE_FIREBASE_CONFIG from ./appEnv.ts (never raw firebase-applet-config.json).
 * - Always connects to the `(default)` Cloud Firestore database via plain
 *   `initializeFirestore(app, ...)` / `getFirestore(app)` with NO named database ID.
 */

import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  setLogLevel,
  type Firestore,
} from 'firebase/firestore';
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  type Auth,
} from 'firebase/auth';
import { ACTIVE_FIREBASE_CONFIG, APP_ENV } from './appEnv.ts';

// Silence benign Firestore idle-stream / gRPC timeout notices early
try {
  setLogLevel('silent');
} catch {}

export const firebaseApp: FirebaseApp = getApps().length
  ? getApp()
  : initializeApp(ACTIVE_FIREBASE_CONFIG);

export const db: Firestore = (() => {
  if (typeof window !== 'undefined') {
    try {
      return initializeFirestore(firebaseApp, {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      });
    } catch {
      // Fallback if Firestore was already initialized in this module graph
    }
  }
  return getFirestore(firebaseApp);
})();

export const auth: Auth = getAuth(firebaseApp);

if (typeof window !== 'undefined') {
  setPersistence(auth, browserLocalPersistence).catch(() => {});
}

export function getSharedFirestoreClient(): Firestore {
  return db;
}

export function getActiveFirebaseProjectId(): string {
  return ACTIVE_FIREBASE_CONFIG.projectId;
}

export { APP_ENV, ACTIVE_FIREBASE_CONFIG };
