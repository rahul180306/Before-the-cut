'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import beforeTheCutLogo from '@/Before the Cut logo lockup.png';
import { useAuth } from './AuthProvider';

function safeNextPath(raw: string | null): string {
  if (!raw) return '/dashboard';
  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/sign-in')) {
    return raw;
  }
  return '/dashboard';
}

function SignInInner() {
  const { status, firebaseAvailable, authError, signInWithGoogle } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = safeNextPath(searchParams.get('next'));

  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    if (status === 'signed-in') {
      router.replace(nextPath);
    }
  }, [status, nextPath, router]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    const ok = await signInWithGoogle();
    setSigningIn(false);
    if (ok) {
      router.replace(nextPath);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--fx-cream)] text-[var(--fx-ink)]">
      <header className="border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream)]">
        <div className="mx-auto flex h-16 sm:h-[72px] max-w-[1600px] items-center justify-between px-4 sm:px-8 lg:px-12 xl:px-14">
          <Link
            href="/"
            className="fx-focus inline-flex items-center py-1 transition-opacity hover:opacity-85"
          >
            <Image
              src={beforeTheCutLogo}
              alt="Before the Cut"
              priority
              referrerPolicy="no-referrer"
              className="h-9 sm:h-11 w-auto object-contain"
            />
          </Link>

          <Link
            href="/"
            className="fx-focus inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--fx-ink-muted)] hover:text-[var(--fx-ink)] whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to overview</span>
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-8">
        <div className="grid w-full max-w-4xl grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
          <div className="space-y-5 lg:col-span-6">
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-[var(--fx-ink-muted)]">
              Before the Cut · FloorX
            </p>
            <h1 className="text-[clamp(2rem,4vw,3.2rem)] font-extrabold leading-[1.06] tracking-[-0.03em] text-[var(--fx-ink)] text-balance">
              Open your shop{' '}
              <span className="font-serif italic font-normal text-[1.08em]">
                workspace.
              </span>
            </h1>
            <p className="text-[15px] sm:text-base leading-[1.68] text-[var(--fx-ink-muted)]">
              Sign in with your Google account to create or reopen your private shop profile in Before the Cut.
            </p>

            <ul className="space-y-2.5 pt-1 text-sm text-[var(--fx-ink)]/90">
              <li className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fx-ink)]" aria-hidden="true" />
                <span>Your shop profile is scoped strictly to your authenticated Google account.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fx-ink)]" aria-hidden="true" />
                <span>Session persists across page reloads so you stay signed in between visits.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fx-ink)]" aria-hidden="true" />
                <span>Generates a readable Shop ID ready for upcoming voice and ticket workflows.</span>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-6">
            <div className="rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-6 sm:p-8 fx-editorial-shadow">
              <h2 className="text-xl font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]">
                Shop owner sign-in
              </h2>
              <p className="mt-1.5 text-sm text-[var(--fx-ink-muted)]">
                Use your Google account to access your protected dashboard.
              </p>

              <div className="mt-6 space-y-3.5">
                <button
                  type="button"
                  disabled={!firebaseAvailable || signingIn || status === 'loading'}
                  onClick={handleGoogleSignIn}
                  className="fx-focus flex w-full items-center justify-center gap-2.5 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-3.5 text-[15px] font-bold text-[var(--fx-cream)] transition-all hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] disabled:opacity-55"
                >
                  {signingIn || status === 'loading' ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {signingIn
                      ? 'Signing in with Google...'
                      : status === 'loading'
                        ? 'Checking session...'
                        : 'Continue with Google'}
                  </span>
                </button>

                {!firebaseAvailable && (
                  <p
                    role="alert"
                    className="rounded-[8px] border border-[var(--fx-ink)]/25 bg-[var(--fx-gold)]/20 px-3.5 py-2.5 text-xs font-medium text-[var(--fx-ink)]"
                  >
                    Firebase Authentication is not configured in this environment.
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
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export function SignInClient() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--fx-cream)] text-sm font-semibold text-[var(--fx-ink-muted)]">
          Loading sign-in...
        </div>
      }
    >
      <SignInInner />
    </Suspense>
  );
}
