"use client";

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Loader2, LogOut, RotateCcw } from 'lucide-react';
const beforeTheCutLogo = '/before-the-cut-logo.png';
import { resolveRouteAccess } from '@/lib/route-guards';
import { AuthLoadingScreen } from '@/components/AuthLoadingScreen';
import { useAuth } from '@/components/AuthProvider';
import { useLocale } from '@/components/LocaleProvider';
import { FirestoreErrorBoundary } from '@/components/FirestoreErrorBoundary';
import { WorkspaceHeader } from '@/components/WorkspaceHeader';

export function ProtectedWorkspaceShell({
  children,
  variant = 'default',
}: {
  children: React.ReactNode;
  variant?: 'default' | 'focused';
}) {
  const {
    status,
    isGuest,
    guestExitRedirect,
    firebaseUser,
    shop,
    shopSetupError,
    retryingShopSetup,
    retryShopSetup,
    signOut,
  } = useAuth();
  const { t } = useLocale();
  const router = useRouter();

  const decision = resolveRouteAccess('protected', status, '/dashboard', isGuest);
  const redirectTarget =
    guestExitRedirect && !isGuest && !firebaseUser
      ? '/sign-in'
      : decision.action === 'redirect'
        ? decision.to
        : null;

  useEffect(() => {
    if (redirectTarget) {
      void router.replace(redirectTarget);
    }
  }, [redirectTarget, router]);

  if (
    decision.action === 'loading' ||
    (!isGuest && status === 'signed-in' && firebaseUser && !shop && !shopSetupError)
  ) {
    return <AuthLoadingScreen label={t('common.loadingWorkspace')} />;
  }

  if (decision.action === 'redirect') {
    return (
      <AuthLoadingScreen
        label={guestExitRedirect ? t('shell.returningSignIn') : t('shell.returningHome')}
      />
    );
  }

  if (!isGuest && status === 'signed-in' && firebaseUser && !shop && shopSetupError) {
    return (
      <div className="min-h-screen flex flex-col bg-[var(--fx-cream)] text-[var(--fx-ink)]">
        <header className="border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream)]">
          <div className="mx-auto flex h-16 sm:h-[72px] max-w-[1440px] items-center justify-between px-4 sm:px-8 lg:px-12">
            <Link
              href="/dashboard"
              aria-label={`Before the Cut — ${t('header.ticketsDashboard')}`}
              className="fx-focus inline-flex items-center py-1 transition-opacity hover:opacity-85"
            >
              <img src={beforeTheCutLogo} alt="Before the Cut" referrerPolicy="no-referrer" className="h-9 sm:h-10 w-auto object-contain" />
            </Link>

            <button
              type="button"
              onClick={() => void signOut()}
              className="fx-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-[7px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-3.5 py-2 text-xs font-semibold text-[var(--fx-ink)] whitespace-nowrap hover:bg-[var(--fx-lilac)]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('common.signOut')}</span>
            </button>
          </div>
        </header>

        <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-8">
          <div
            role="alert"
            className="w-full max-w-lg rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-6 sm:p-8 fx-editorial-shadow"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle
                className="mt-0.5 h-5 w-5 shrink-0 text-[var(--fx-ink)]"
                aria-hidden="true"
              />
              <div className="space-y-3">
                <h1 className="text-xl font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]">
                  {t('shell.setupFailedTitle')}
                </h1>
                <p className="text-sm leading-relaxed text-[var(--fx-ink-muted)]">
                  {shopSetupError.message}
                </p>
                <p className="rounded-[8px] border border-[var(--fx-ink)]/20 bg-white px-3 py-2 font-mono text-xs font-semibold text-[var(--fx-ink)]">
                  {t('shell.diagnosticLabel', {
                    code: shopSetupError.code,
                    operation: shopSetupError.operation,
                    uid: '{uid}',
                  })}
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={retryingShopSetup}
                    onClick={() => void retryShopSetup()}
                    className="fx-focus inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm font-bold text-[var(--fx-cream)] transition-all hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] disabled:opacity-55"
                  >
                    {retryingShopSetup ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <RotateCcw className="h-4 w-4 text-[var(--fx-gold)]" aria-hidden="true" />
                    )}
                    <span>
                      {retryingShopSetup ? t('signIn.retryingSetup') : t('signIn.retrySetup')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="fx-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-transparent px-4 py-2.5 text-sm font-semibold text-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/50"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>{t('common.signOut')}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!shop) {
    return <AuthLoadingScreen label={t('common.loadingWorkspace')} />;
  }

  if (variant === 'focused') {
    return (
      <div className="h-dvh max-h-dvh overflow-hidden flex flex-col bg-[var(--fx-cream)] text-[var(--fx-ink)]">
        <FirestoreErrorBoundary>{children}</FirestoreErrorBoundary>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--fx-cream)] text-[var(--fx-ink)]">
      <WorkspaceHeader />
      <main className="flex-1">
        <FirestoreErrorBoundary>{children}</FirestoreErrorBoundary>
      </main>
    </div>
  );
}
