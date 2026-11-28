'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { resolveRouteAccess } from '@/lib/route-guards';
import { useAuth } from './AuthProvider';
import { AuthLoadingScreen } from './AuthLoadingScreen';

export function PublicRouteGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const { status, isGuest } = useAuth();
  const router = useRouter();
  const decision = resolveRouteAccess('landing', status, '/dashboard', isGuest);
  const redirectTarget = decision.action === 'redirect' ? decision.to : null;

  useEffect(() => {
    if (redirectTarget) {
      router.replace(redirectTarget);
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
