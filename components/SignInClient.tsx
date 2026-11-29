"use client";

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
const beforeTheCutLogo = '/before-the-cut-logo.png';
import { resolveRouteAccess, safeWorkspaceNextPath } from '@/lib/route-guards';
import { AuthLoadingScreen } from '@/components/AuthLoadingScreen';
import { useAuth } from '@/components/AuthProvider';
import { TailorShears } from '@/components/signin/TailorShears';
import { GoogleMark } from '@/components/signin/GoogleMark';
import { CutLineFrame, SignInDecor, TapeStrip, TicketPreview, VoiceBubble } from '@/components/signin/SignInExtras';
import { useLocale } from '@/components/LocaleProvider';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';

function SignInInner() {
  const {
    status,
    isGuest,
    firebaseAvailable,
    firebaseUser,
    shop,
    authError,
    shopSetupError,
    retryingShopSetup,
    signInWithGoogle,
    enterGuestMode,
    retryShopSetup,
    signOut,
  } = useAuth();
  const { t } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = safeWorkspaceNextPath(searchParams.get('next'));

  const [signingIn, setSigningIn] = useState(false);
  const [enteringGuest, setEnteringGuest] = useState(false);

  const decision = resolveRouteAccess('sign-in', status, nextPath, isGuest);
  const redirectTarget = decision.action === 'redirect' ? decision.to : null;

  useEffect(() => {
    if (redirectTarget) {
      void router.replace(redirectTarget);
    }
  }, [redirectTarget, router]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    await signInWithGoogle();
    setSigningIn(false);
  };

  const handleContinueAsGuest = async () => {
    setEnteringGuest(true);
    const entered = await enterGuestMode();
    if (entered) {
      await router.replace(nextPath);
    } else {
      setEnteringGuest(false);
    }
  };

  const handleRetrySetup = async () => {
    await retryShopSetup();
  };

  if (decision.action === 'loading') {
    return <AuthLoadingScreen label={t('common.loadingWorkspace')} />;
  }

  if (decision.action === 'redirect') {
    return <AuthLoadingScreen label={t('signIn.openingWorkspace')} />;
  }

  const isSignedInNeedsSetup = Boolean(status === 'signed-in' && firebaseUser && !shop);

  return (
    <div className="h-dvh overflow-hidden flex flex-col bg-[var(--fx-cream)] text-[var(--fx-ink)]">
      <header className="border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream)]">
        <div className="mx-auto flex min-h-16 sm:min-h-[72px] max-w-[1600px] items-center justify-between gap-3 px-4 py-2 sm:px-8 lg:px-12 xl:px-14">
          <Link
            href="/"
            className="fx-focus inline-flex items-center py-1 transition-opacity hover:opacity-85 shrink-0"
          >
            <img src={beforeTheCutLogo} alt="Before the Cut" referrerPolicy="no-referrer" className="h-9 sm:h-11 w-auto object-contain" />
          </Link>

          <div className="flex items-center gap-2.5 sm:gap-4 shrink-0">
            <LanguageSwitcher compact />
            <Link
              href="/"
              className="fx-focus inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[var(--fx-ink-muted)] hover:text-[var(--fx-ink)] whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden xs:inline sm:inline">{t('common.backToOverview')}</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="relative flex min-h-0 flex-1 flex-col overflow-y-auto">
        <SignInDecor />
        <div className="relative flex flex-1 items-center justify-center px-4 py-6 sm:px-8">
        <div className="grid w-full max-w-4xl grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
          <div className="space-y-5 lg:col-span-6">
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-[var(--fx-ink-muted)]">
              {t('signIn.eyebrow')}
            </p>
            <h1 className="text-[clamp(1.9rem,3.8vw,3.1rem)] font-extrabold leading-[1.1] tracking-[-0.03em] text-[var(--fx-ink)] text-balance">
              {t('signIn.headingLead')}{' '}
              <span className="font-serif italic font-normal text-[1.06em]">
                {t('signIn.headingAccent')}
              </span>
            </h1>
            <p className="text-[15px] sm:text-base leading-[1.68] text-[var(--fx-ink-muted)]">
              {t('signIn.subtitle')}
            </p>

            <ul className="space-y-2.5 pt-1 text-sm text-[var(--fx-ink)]/90">
              <li className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fx-ink)]" aria-hidden="true" />
                <span>{t('signIn.bullet1')}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fx-ink)]" aria-hidden="true" />
                <span>{t('signIn.bullet2')}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fx-ink)]" aria-hidden="true" />
                <span>{t('signIn.bullet3')}</span>
              </li>
            </ul>
            <VoiceBubble />
          </div>

          <div className="relative lg:col-span-6">
            <TicketPreview />
            <CutLineFrame />
            <div className="relative rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-6 sm:p-8 fx-editorial-shadow pt-9 sm:pt-10">
              <TapeStrip />
              {isSignedInNeedsSetup && shopSetupError ? (
                <div role="alert" className="space-y-4">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="mt-0.5 h-5 w-5 shrink-0 text-[var(--fx-ink)]"
                      aria-hidden="true"
                    />
                    <div>
                      <h2 className="text-xl font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]">
                        {t('signIn.finishSetupTitle')}
                      </h2>
                      <p className="mt-1 text-sm text-[var(--fx-ink-muted)]">
                        {shopSetupError.message}
                      </p>
                    </div>
                  </div>

                  <p className="rounded-[8px] border border-[var(--fx-ink)]/20 bg-white px-3.5 py-2.5 font-mono text-xs font-semibold text-[var(--fx-ink)]">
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
                      onClick={() => void handleRetrySetup()}
                      className="fx-focus flex flex-1 items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-3 text-sm font-bold text-[var(--fx-cream)] transition-all hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] disabled:opacity-55"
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
                      className="fx-focus inline-flex items-center justify-center gap-1.5 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-transparent px-4 py-3 text-sm font-semibold text-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/50"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      <span>{t('common.signOut')}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <h2 className="text-xl font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]">
                    {t('signIn.cardTitle')}
                  </h2>
                  <p className="mt-1.5 text-sm text-[var(--fx-ink-muted)]">
                    {t('signIn.cardSubtitle')}
                  </p>

                  <div className="mt-6 space-y-3">
                    <button
                      type="button"
                      disabled={!firebaseAvailable || signingIn || enteringGuest || status === 'loading' || isSignedInNeedsSetup}
                      onClick={handleGoogleSignIn}
                      className="fx-focus relative flex w-full items-center justify-center gap-2.5 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-3.5 text-[15px] font-bold text-[var(--fx-cream)] transition-all hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] disabled:opacity-55"
                    >
                      <GoogleMark className="absolute left-3.5 top-1/2 h-[23px] w-[23px] -translate-y-1/2" />
                      {signingIn || status === 'loading' || isSignedInNeedsSetup ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <TailorShears className="h-6 w-[4.25rem] text-[var(--fx-gold)]" />
                      )}
                      <span>
                        {signingIn || isSignedInNeedsSetup
                          ? t('signIn.settingUpShop')
                          : status === 'loading'
                            ? t('signIn.checkingSession')
                            : t('signIn.continueGoogle')}
                      </span>
                    </button>

                    <div className="space-y-1.5">
                      <button
                        type="button"
                        disabled={enteringGuest || signingIn}
                        onClick={() => void handleContinueAsGuest()}
                        className="fx-focus flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)]/45 bg-white px-5 py-3 text-[15px] font-bold text-[var(--fx-ink)] transition-colors duration-150 hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35 disabled:opacity-55"
                      >
                        {enteringGuest && (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        )}
                        <span>{enteringGuest ? t('signIn.openingGuest') : t('signIn.continueGuest')}</span>
                      </button>
                      <p className="text-center text-xs text-[var(--fx-ink-muted)]">
                        {t('signIn.guestHint')}
                      </p>
                    </div>

                    {!firebaseAvailable && (
                      <p
                        role="alert"
                        className="rounded-[8px] border border-[var(--fx-ink)]/25 bg-[var(--fx-gold)]/20 px-3.5 py-2.5 text-xs font-medium text-[var(--fx-ink)]"
                      >
                        {t('signIn.firebaseNotConfigured')}
                      </p>
                    )}

                    {authError && (
                      <div
                        role="alert"
                        className="rounded-[8px] border border-red-700/40 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-900"
                      >
                        {authError}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        </div>
      </main>
    </div>
  );
}

export function SignInClient() {
  return (
    <Suspense fallback={<AuthLoadingScreen label="Loading Before the Cut…" />}>
      <SignInInner />
    </Suspense>
  );
}
