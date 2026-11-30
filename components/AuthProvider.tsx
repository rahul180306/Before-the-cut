"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { User } from 'firebase/auth';
import firebaseConfig from '@/firebase-applet-config.json';
import { extractFirestoreErrorCode, type ShopProfile, type SupportedLanguage } from '@/lib/types';
import type { StorageMode } from '@/lib/ticket-store';
import {
  clearGuestSessionFlag,
  GUEST_DEMO_SHOP_ID,
  isGuestSessionFlagSet,
  setGuestSessionFlag,
} from '@/lib/guest-session';
import {
  getActiveOfflineUid,
  setActiveOfflineSession,
  wipeOfflineQueueAndBroadcast,
} from '@/lib/offline-queue-db';

function checkFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig?.apiKey &&
      firebaseConfig?.projectId &&
      firebaseConfig.projectId !== 'remixed-project-id' &&
      firebaseConfig?.firestoreDatabaseId
  );
}

export interface ShopSetupError {
  code: string;
  operation: string;
  message: string;
}

interface AuthContextValue {
  status: 'loading' | 'signed-out' | 'signed-in';
  isGuest: boolean;
  guestExitRedirect: boolean;
  storageMode: StorageMode;
  firebaseAvailable: boolean;
  firestoreOnline: boolean;
  liveVoiceAvailable: boolean;
  firebaseUser: User | null;
  shop: ShopProfile | null;
  authError: string | null;
  shopSetupError: ShopSetupError | null;
  retryingShopSetup: boolean;
  signingInWithGoogle: boolean;
  guestImportRequested: boolean;
  signInWithGoogle: () => Promise<boolean>;
  signInFromGuestToKeepTickets: () => Promise<boolean>;
  clearGuestImportRequest: () => void;
  clearAuthError: () => void;
  enterGuestMode: () => Promise<boolean>;
  exitGuestMode: () => void;
  retryShopSetup: () => Promise<boolean>;
  signOut: () => Promise<void>;
  saveShopDetails: (updates: {
    shopName: string;
    ownerName: string;
    timezone?: string;
    defaultOwnerLanguage?: SupportedLanguage;
    defaultCustomerLanguage?: SupportedLanguage;
  }) => Promise<ShopProfile>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function toSafeShopSetupError(err: unknown): ShopSetupError {
  if (err && typeof err === 'object' && (err as { name?: unknown }).name === 'FirestoreDiagnosticError') {
    const diag = err as { code?: string; operationType?: string };
    const code = diag.code || 'unknown';
    const operation = diag.operationType || 'setup';
    if (code === 'permission-denied') {
      return {
        code,
        operation,
        message:
          'Google sign-in succeeded, but Firestore rejected shop profile access. Your session is still active — click Retry shop setup to try again.',
      };
    }
    if (code === 'unavailable') {
      return {
        code,
        operation,
        message:
          'Google sign-in succeeded, but Firestore is temporarily unreachable. Check your connection and click Retry shop setup.',
      };
    }
    return {
      code,
      operation,
      message:
        'Google sign-in succeeded, but your shop profile could not be loaded right now. Click Retry shop setup to try again.',
    };
  }

  const code = extractFirestoreErrorCode(err);
  return {
    code,
    operation: 'setup',
    message:
      'Google sign-in succeeded, but your shop profile could not be initialized. Click Retry shop setup to try again.',
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const firebaseAvailable = checkFirebaseConfigured();

  const [firebaseStatus, setFirebaseStatus] = useState<'loading' | 'signed-out' | 'signed-in'>(
    firebaseAvailable ? 'loading' : 'signed-out'
  );
  const [guestChecked, setGuestChecked] = useState<boolean>(false);
  const [guestSession, setGuestSession] = useState<boolean>(false);
  const [guestExitRedirect, setGuestExitRedirect] = useState<boolean>(false);
  const [firestoreOnline, setFirestoreOnline] = useState<boolean>(firebaseAvailable);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseShop, setFirebaseShop] = useState<ShopProfile | null>(null);
  const [guestShop, setGuestShop] = useState<ShopProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [shopSetupError, setShopSetupError] = useState<ShopSetupError | null>(null);
  const [retryingShopSetup, setRetryingShopSetup] = useState(false);
  const [signingInWithGoogle, setSigningInWithGoogle] = useState(false);
  const [guestImportRequested, setGuestImportRequested] = useState(false);

  const mountedRef = useRef(true);
  const activeUidRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Hydrate isolated local guest demo flag immediately on mount without waiting for Firebase network
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        const hasGuestFlag = isGuestSessionFlagSet();
        if (hasGuestFlag && !activeUidRef.current) {
          try {
            const { ensureShopProfile } = await import('@/lib/ticket-store');
            const previewShop = await ensureShopProfile('preview', {
              uid: GUEST_DEMO_SHOP_ID,
            });
            if (!cancelled && mountedRef.current && !activeUidRef.current) {
              setGuestShop(previewShop);
              setGuestSession(true);
            }
          } catch {
            clearGuestSessionFlag();
          }
        }
        if (!cancelled && mountedRef.current) {
          setGuestChecked(true);
        }
      })();
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const initializeShopForUser = useCallback(async (user: User): Promise<boolean> => {
    const previousStoredUid = getActiveOfflineUid();
    if (previousStoredUid && previousStoredUid !== user.uid) {
      void wipeOfflineQueueAndBroadcast('ACCOUNT_SWITCH', previousStoredUid);
    }
    setActiveOfflineSession(user.uid);

    activeUidRef.current = user.uid;
    // Real Firebase account always takes precedence over any local guest demo flag
    clearGuestSessionFlag();
    setGuestSession(false);
    setGuestShop(null);
    setGuestExitRedirect(false);
    setFirebaseUser(user);
    setAuthError(null);

    try {
      // Ensure the Firebase Auth ID token (including verified-email claim) is minted before Firestore calls
      await user.getIdToken();
      const { ensureShopProfile } = await import('@/lib/ticket-store');
      const profile = await ensureShopProfile('firebase', {
        uid: user.uid,
        displayName: user.displayName,
      });

      if (!mountedRef.current || activeUidRef.current !== user.uid) {
        return false;
      }

      setFirebaseUser(user);
      setFirebaseShop(profile);
      setShopSetupError(null);
      setFirebaseStatus('signed-in');
      return true;
    } catch (err) {
      if (!mountedRef.current || activeUidRef.current !== user.uid) {
        return false;
      }

      // Keep the user signed in so they can retry shop setup without re-authenticating
      setFirebaseUser(user);
      setFirebaseShop(null);
      setShopSetupError(toSafeShopSetupError(err));
      setFirebaseStatus('signed-in');
      return false;
    }
  }, []);

  useEffect(() => {
    if (!firebaseAvailable) {
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    void (async () => {
      try {
        const [{ onAuthStateChanged }, { getFirebaseServices, testFirestoreConnection }] =
          await Promise.all([import('firebase/auth'), import('@/lib/firebase')]);
        if (cancelled || !mountedRef.current) return;

        const services = getFirebaseServices();
        if (!services) return;

        void testFirestoreConnection().then((res) => {
          if (!cancelled && mountedRef.current) {
            setFirestoreOnline(res.ok && !res.offline);
          }
        });

        unsubscribe = onAuthStateChanged(services.auth, async (user) => {
          if (cancelled || !mountedRef.current) return;

          if (user) {
            await initializeShopForUser(user);
          } else {
            activeUidRef.current = null;
            setFirebaseUser(null);
            setFirebaseShop(null);
            setShopSetupError(null);
            setFirebaseStatus('signed-out');
          }
        });
      } catch {
        if (!cancelled && mountedRef.current) {
          setFirebaseStatus('signed-out');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, [firebaseAvailable, initializeShopForUser]);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setAuthError(null);
    setShopSetupError(null);
    setGuestExitRedirect(false);
    const [{ signInWithPopup }, { getFirebaseServices }] = await Promise.all([
      import('firebase/auth'),
      import('@/lib/firebase'),
    ]);
    const services = getFirebaseServices();
    if (!services) {
      setAuthError('Firebase Authentication is not configured for this workspace.');
      return false;
    }

    setSigningInWithGoogle(true);
    try {
      const credential = await signInWithPopup(services.auth, services.googleProvider);
      // Shares the exact same deduplicated shop setup call as onAuthStateChanged
      return await initializeShopForUser(credential.user);
    } catch (err) {
      const code = extractFirestoreErrorCode(err);
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('Sign-in popup was closed before completing. Your local guest tickets are still saved here.');
      } else if (msg.includes('popup-blocked')) {
        setAuthError(
          'Your browser blocked the sign-in popup. Allow popups for this site and try again — your local guest tickets are safe.'
        );
      } else if (msg.includes('unauthorized-domain')) {
        setAuthError(
          'This domain is not yet authorized in Firebase Authentication. Add this host under Authorized Domains in the Firebase console.'
        );
      } else {
        setAuthError(
          `Unable to complete Google sign-in right now (${code}). Your local guest tickets remain saved in this browser.`
        );
      }
      return false;
    } finally {
      if (mountedRef.current) {
        setSigningInWithGoogle(false);
      }
    }
  }, [initializeShopForUser]);

  const signInFromGuestToKeepTickets = useCallback(async (): Promise<boolean> => {
    setGuestImportRequested(true);
    const ok = await signInWithGoogle();
    // If Firebase sign-in itself never completed (popup closed/failed), stay in Guest mode and clear request flag.
    // If Google auth succeeded but shop setup errored, keep guestImportRequested true so retryShopSetup still leads to Import Review.
    if (!ok && !activeUidRef.current && mountedRef.current) {
      setGuestImportRequested(false);
    }
    return ok;
  }, [signInWithGoogle]);

  const clearGuestImportRequest = useCallback((): void => {
    setGuestImportRequested(false);
  }, []);

  const clearAuthError = useCallback((): void => {
    setAuthError(null);
  }, []);

  const enterGuestMode = useCallback(async (): Promise<boolean> => {
    // Real signed-in Firebase account always takes precedence over guest mode
    if (activeUidRef.current || firebaseUser) {
      return false;
    }

    setGuestSessionFlag();
    setGuestExitRedirect(false);
    setAuthError(null);
    const { ensureShopProfile } = await import('@/lib/ticket-store');
    const previewShop = await ensureShopProfile('preview', {
      uid: GUEST_DEMO_SHOP_ID,
    });
    if (!mountedRef.current || activeUidRef.current) {
      return false;
    }
    setGuestShop(previewShop);
    setGuestSession(true);
    setGuestChecked(true);
    return true;
  }, [firebaseUser]);

  const exitGuestMode = useCallback((): void => {
    // Clears ONLY the local guest-session flag and demo shop state; never signs out a Firebase user
    clearGuestSessionFlag();
    setGuestSession(false);
    setGuestShop(null);
    if (!activeUidRef.current && !firebaseUser) {
      setGuestExitRedirect(true);
    }
  }, [firebaseUser]);

  const retryShopSetup = useCallback(async (): Promise<boolean> => {
    const { getFirebaseServices } = await import('@/lib/firebase');
    const services = getFirebaseServices();
    const currentUser = services?.auth.currentUser ?? firebaseUser;
    if (!currentUser) {
      setFirebaseStatus('signed-out');
      return false;
    }

    setRetryingShopSetup(true);
    setShopSetupError(null);
    try {
      // Force-refresh token on retry in case claims or session just updated
      await currentUser.getIdToken(true);
      return await initializeShopForUser(currentUser);
    } catch (err) {
      if (mountedRef.current) {
        setShopSetupError(toSafeShopSetupError(err));
      }
      return false;
    } finally {
      if (mountedRef.current) {
        setRetryingShopSetup(false);
      }
    }
  }, [firebaseUser, initializeShopForUser]);

  const signOut = useCallback(async (): Promise<void> => {
    const previousUid = activeUidRef.current ?? firebaseUser?.uid ?? null;
    const [{ signOut: firebaseSignOut }, { getFirebaseServices }] = await Promise.all([
      import('firebase/auth'),
      import('@/lib/firebase'),
    ]);
    const services = getFirebaseServices();
    if (services && services.auth.currentUser) {
      await firebaseSignOut(services.auth);
    }
    await wipeOfflineQueueAndBroadcast('SIGN_OUT', previousUid);
    clearGuestSessionFlag();
    activeUidRef.current = null;
    setFirebaseUser(null);
    setGuestSession(false);
    setGuestShop(null);
    setGuestExitRedirect(false);
    setFirebaseShop(null);
    setShopSetupError(null);
    setAuthError(null);
    setGuestImportRequested(false);
    setFirebaseStatus('signed-out');
  }, [firebaseUser?.uid]);

  const isGuest = !firebaseUser && firebaseStatus !== 'signed-in' && guestSession;
  const storageMode: StorageMode = isGuest ? 'preview' : 'firebase';
  const shop: ShopProfile | null = isGuest ? guestShop : firebaseShop;
  const status: 'loading' | 'signed-out' | 'signed-in' =
    !guestChecked && firebaseStatus !== 'signed-in' ? 'loading' : firebaseStatus;

  const saveShopDetails = useCallback(
    async (updates: {
      shopName: string;
      ownerName: string;
      timezone?: string;
      defaultOwnerLanguage?: SupportedLanguage;
      defaultCustomerLanguage?: SupportedLanguage;
    }): Promise<ShopProfile> => {
      if (!shop) {
        throw new Error('No active shop session.');
      }
      const { updateShopProfile } = await import('@/lib/ticket-store');
      const updated = await updateShopProfile(storageMode, shop.shopId, updates);
      if (storageMode === 'preview') {
        setGuestShop(updated);
      } else {
        setFirebaseShop(updated);
      }
      return updated;
    },
    [shop, storageMode]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      isGuest,
      guestExitRedirect,
      storageMode,
      firebaseAvailable,
      firestoreOnline,
      liveVoiceAvailable: Boolean(!isGuest && status === 'signed-in' && firestoreOnline),
      firebaseUser,
      shop,
      authError,
      shopSetupError,
      retryingShopSetup,
      signingInWithGoogle,
      guestImportRequested,
      signInWithGoogle,
      signInFromGuestToKeepTickets,
      clearGuestImportRequest,
      clearAuthError,
      enterGuestMode,
      exitGuestMode,
      retryShopSetup,
      signOut,
      saveShopDetails,
    }),
    [
      status,
      isGuest,
      guestExitRedirect,
      storageMode,
      firebaseAvailable,
      firestoreOnline,
      firebaseUser,
      shop,
      authError,
      shopSetupError,
      retryingShopSetup,
      signingInWithGoogle,
      guestImportRequested,
      signInWithGoogle,
      signInFromGuestToKeepTickets,
      clearGuestImportRequest,
      clearAuthError,
      enterGuestMode,
      exitGuestMode,
      retryShopSetup,
      signOut,
      saveShopDetails,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}
