"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { resolveRouteAccess } from '@/lib/route-guards';
import { useAuth } from '@/components/AuthProvider';
import { AuthLoadingScreen } from '@/components/AuthLoadingScreen';

const emptySubscribe = () => () => {};

/**
 * Signed-in visitors get bounced to their workspace, but only after hydration:
 * server HTML must keep the real landing copy for crawlers and first paint.
 */
function PublicGateInner({ children }: { children: ReactNode }) {
  const { status, isGuest } = useAuth();
  const router = useRouter();
  const decision = resolveRouteAccess('landing', status, '/dashboard', isGuest);
  const redirectTarget = decision.action === 'redirect' ? decision.to : null;

  useEffect(() => {
    if (redirectTarget) {
      void router.replace(redirectTarget);
    }
  }, [redirectTarget, router]);

  if (decision.action === 'loading') {
    return <AuthLoadingScreen label="Loading Before the Cut…" />;
  }

  if (decision.action === 'redirect') {
    return <AuthLoadingScreen label="Opening your workspace…" />;
  }

  return <>{children}</>;
}

export function PublicRouteGate({ children }: { children: ReactNode }) {
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  if (!mounted) {
    return <>{children}</>;
  }

  return <PublicGateInner>{children}</PublicGateInner>;
}
