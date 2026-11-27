'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  extractFirestoreErrorCode,
  FirestoreDiagnosticError,
  getFirebaseServices,
  isFirebaseConfigured,
  testFirestoreConnection,
} from '@/lib/firebase';
import {
  ensureShopProfile,
  updateShopProfile,
  type StorageMode,
} from '@/lib/ticket-store';
import type { ShopProfile, SupportedLanguage } from '@/lib/types';

export interface ShopSetupError {
  code: string;
  operation: string;
  message: string;
}

interface AuthContextValue {
  status: 'loading' | 'signed-out' | 'signed-in';
  storageMode: StorageMode;
  firebaseAvailable: boolean;
  firestoreOnline: boolean;
  liveVoiceAvailable: boolean;
  firebaseUser: User | null;
  shop: ShopProfile | null;
  authError: string | null;
  shopSetupError: ShopSetupError | null;
  retryingShopSetup: boolean;
  signInWithGoogle: () => Promise<boolean>;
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
  if (err instanceof FirestoreDiagnosticError) {
    const code = err.code;
    const operation = err.operationType;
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
  const firebaseAvailable = isFirebaseConfigured();

  const [status, setStatus] = useState<'loading' | 'signed-out' | 'signed-in'>(
    firebaseAvailable ? 'loading' : 'signed-out'
  );
  const [firestoreOnline, setFirestoreOnline] = useState<boolean>(firebaseAvailable);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [shop, setShop] = useState<ShopProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [shopSetupError, setShopSetupError] = useState<ShopSetupError | null>(null);
  const [retryingShopSetup, setRetryingShopSetup] = useState(false);

  const mountedRef = useRef(true);
  const activeUidRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const initializeShopForUser = useCallback(async (user: User): Promise<boolean> => {
    activeUidRef.current = user.uid;
    setFirebaseUser(user);
    setAuthError(null);

    try {
      // Ensure the Firebase Auth ID token (including verified-email claim) is minted before Firestore calls
      await user.getIdToken();
      const profile = await ensureShopProfile('firebase', {
        uid: user.uid,
        displayName: user.displayName,
      });

      if (!mountedRef.current || activeUidRef.current !== user.uid) {
        return false;
      }

      setFirebaseUser(user);
      setShop(profile);
      setShopSetupError(null);
      setStatus('signed-in');
      return true;
    } catch (err) {
      if (!mountedRef.current || activeUidRef.current !== user.uid) {
        return false;
      }

      // Keep the user signed in so they can retry shop setup without re-authenticating
      setFirebaseUser(user);
      setShop(null);
      setShopSetupError(toSafeShopSetupError(err));
      setStatus('signed-in');
      return false;
    }
  }, []);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!services) {
      return;
    }

    void testFirestoreConnection().then((res) => {
      if (mountedRef.current) {
        setFirestoreOnline(res.ok && !res.offline);
      }
    });

    const unsubscribe = onAuthStateChanged(services.auth, async (user) => {
      if (!mountedRef.current) return;

      if (user) {
        await initializeShopForUser(user);
      } else {
        activeUidRef.current = null;
        setFirebaseUser(null);
        setShop(null);
        setShopSetupError(null);
        setStatus('signed-out');
      }
    });

    return () => {
      unsubscribe();
    };
  }, [initializeShopForUser]);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setAuthError(null);
    setShopSetupError(null);
    const services = getFirebaseServices();
    if (!services) {
      setAuthError('Firebase Authentication is not configured for this workspace.');
      return false;
    }

    try {
      const credential = await signInWithPopup(services.auth, services.googleProvider);
      // Shares the exact same deduplicated shop setup call as onAuthStateChanged
      return await initializeShopForUser(credential.user);
    } catch (err) {
      const code = extractFirestoreErrorCode(err);
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('Sign-in popup was closed before completing. Please try again.');
      } else if (msg.includes('popup-blocked')) {
        setAuthError(
          'Your browser blocked the sign-in popup. Allow popups for this site and try again.'
        );
      } else if (msg.includes('unauthorized-domain')) {
        setAuthError(
          'This domain is not yet authorized in Firebase Authentication. Add this host under Authorized Domains in the Firebase console.'
        );
      } else {
        setAuthError(
          `Unable to complete Google sign-in right now (${code}). Please try again.`
        );
      }
      return false;
    }
  }, [initializeShopForUser]);

  const retryShopSetup = useCallback(async (): Promise<boolean> => {
    const services = getFirebaseServices();
    const currentUser = services?.auth.currentUser ?? firebaseUser;
    if (!currentUser) {
      setStatus('signed-out');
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
    const services = getFirebaseServices();
    if (services && services.auth.currentUser) {
      await firebaseSignOut(services.auth);
    }
    activeUidRef.current = null;
    setFirebaseUser(null);
    setShop(null);
    setShopSetupError(null);
    setAuthError(null);
    setStatus('signed-out');
  }, []);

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
      const updated = await updateShopProfile('firebase', shop.shopId, updates);
      setShop(updated);
      return updated;
    },
    [shop]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      storageMode: 'firebase',
      firebaseAvailable,
      firestoreOnline,
      liveVoiceAvailable: false,
      firebaseUser,
      shop,
      authError,
      shopSetupError,
      retryingShopSetup,
      signInWithGoogle,
      retryShopSetup,
      signOut,
      saveShopDetails,
    }),
    [
      status,
      firebaseAvailable,
      firestoreOnline,
      firebaseUser,
      shop,
      authError,
      shopSetupError,
      retryingShopSetup,
      signInWithGoogle,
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
