'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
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

interface AuthContextValue {
  status: 'loading' | 'signed-out' | 'signed-in';
  storageMode: StorageMode;
  firebaseAvailable: boolean;
  firestoreOnline: boolean;
  liveVoiceAvailable: boolean;
  firebaseUser: User | null;
  shop: ShopProfile | null;
  authError: string | null;
  signInWithGoogle: () => Promise<boolean>;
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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const firebaseAvailable = isFirebaseConfigured();

  const [status, setStatus] = useState<'loading' | 'signed-out' | 'signed-in'>(
    firebaseAvailable ? 'loading' : 'signed-out'
  );
  const [firestoreOnline, setFirestoreOnline] = useState<boolean>(firebaseAvailable);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [shop, setShop] = useState<ShopProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const services = getFirebaseServices();

    if (!services) {
      return () => {
        active = false;
      };
    }

    void testFirestoreConnection().then((res) => {
      if (active) setFirestoreOnline(res.ok && !res.offline);
    });

    const unsubscribe = onAuthStateChanged(services.auth, async (user) => {
      if (!active) return;

      if (user) {
        try {
          const profile = await ensureShopProfile('firebase', {
            uid: user.uid,
            displayName: user.displayName,
            email: user.email,
          });
          if (!active) return;
          setFirebaseUser(user);
          setShop(profile);
          setAuthError(null);
          setStatus('signed-in');
        } catch (err) {
          if (!active) return;
          setFirebaseUser(null);
          setShop(null);
          setAuthError(
            err instanceof Error
              ? err.message
              : 'Could not load your shop profile from Firebase.'
          );
          setStatus('signed-out');
        }
      } else {
        setFirebaseUser(null);
        setShop(null);
        setStatus('signed-out');
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setAuthError(null);
    const services = getFirebaseServices();
    if (!services) {
      setAuthError('Firebase Authentication is not configured for this workspace.');
      return false;
    }

    try {
      const credential = await signInWithPopup(services.auth, services.googleProvider);
      const profile = await ensureShopProfile('firebase', {
        uid: credential.user.uid,
        displayName: credential.user.displayName,
        email: credential.user.email,
      });
      setFirebaseUser(credential.user);
      setShop(profile);
      setStatus('signed-in');
      return true;
    } catch (err) {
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
        setAuthError('Unable to complete Google sign-in right now. Please try again.');
      }
      return false;
    }
  }, []);

  const signOut = useCallback(async (): Promise<void> => {
    const services = getFirebaseServices();
    if (services && services.auth.currentUser) {
      await firebaseSignOut(services.auth);
    }
    setFirebaseUser(null);
    setShop(null);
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
      signInWithGoogle,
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
      signInWithGoogle,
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
