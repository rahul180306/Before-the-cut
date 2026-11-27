'use client';

import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '@/firebase-applet-config.json';
import { extractFirestoreErrorCode, redactFirestorePath } from './types';

export { extractFirestoreErrorCode, redactFirestorePath };

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreDiagnosticInfo {
  code: string;
  operationType: OperationType;
  path: string | null;
  authenticated: boolean;
  emailVerified: boolean;
}

export class FirestoreDiagnosticError extends Error {
  readonly code: string;
  readonly operationType: OperationType;
  readonly safePath: string | null;

  constructor(info: FirestoreDiagnosticInfo) {
    super(
      `Firestore ${info.operationType} failed (${info.code})${
        info.path ? ` on ${info.path}` : ''
      }.`
    );
    this.name = 'FirestoreDiagnosticError';
    this.code = info.code;
    this.operationType = info.operationType;
    this.safePath = info.path;
  }
}

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig?.apiKey &&
      firebaseConfig?.projectId &&
      firebaseConfig.projectId !== 'remixed-project-id' &&
      firebaseConfig?.firestoreDatabaseId
  );
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let persistenceInitialized = false;

export function getFirebaseServices(): {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  googleProvider: GoogleAuthProvider;
} | null {
  if (!isFirebaseConfigured()) {
    return null;
  }

  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
  }
  if (!cachedDb) {
    cachedDb = getFirestore(cachedApp, firebaseConfig.firestoreDatabaseId);
  }

  if (typeof window !== 'undefined' && !persistenceInitialized) {
    persistenceInitialized = true;
    void setPersistence(cachedAuth, browserLocalPersistence).catch(() => {
      // Fallback to default persistence if storage is restricted
    });
  }

  const googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });

  return {
    app: cachedApp,
    auth: cachedAuth,
    db: cachedDb,
    googleProvider,
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (error instanceof FirestoreDiagnosticError) {
    throw error;
  }
  const currentUser = cachedAuth?.currentUser;
  const diagnostic: FirestoreDiagnosticInfo = {
    code: extractFirestoreErrorCode(error),
    operationType,
    path: redactFirestorePath(path),
    authenticated: Boolean(currentUser),
    emailVerified: Boolean(currentUser?.emailVerified),
  };
  console.error('Firestore diagnostic:', JSON.stringify(diagnostic));
  throw new FirestoreDiagnosticError(diagnostic);
}

export async function testFirestoreConnection(): Promise<{
  ok: boolean;
  offline: boolean;
}> {
  const services = getFirebaseServices();
  if (!services) {
    return { ok: false, offline: true };
  }
  try {
    await getDocFromServer(doc(services.db, 'test', 'connection'));
    return { ok: true, offline: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
      return { ok: false, offline: true };
    }
    return { ok: true, offline: false };
  }
}
