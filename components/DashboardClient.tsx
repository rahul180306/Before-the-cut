'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Hash, LogOut, ShieldCheck, Store, User as UserIcon } from 'lucide-react';
import { useAuth } from './AuthProvider';
import { ProtectedWorkspaceShell } from './ProtectedWorkspaceShell';

function DashboardShellInner() {
  const { shop, signOut } = useAuth();
  const router = useRouter();

  if (!shop) return null;

  const handleSignOut = async () => {
    await signOut();
    router.replace('/sign-in');
  };

  return (
    <div className="mx-auto max-w-[1600px] px-4 py-10 sm:px-8 sm:py-14 lg:px-12 xl:px-14">
      <div className="flex flex-col gap-5 border-b border-[var(--fx-ink-line)] pb-7 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-[0.08em] text-[var(--fx-ink-muted)]">
            Before the Cut · FloorX Workspace
          </p>
          <h1 className="text-[28px] sm:text-[36px] font-extrabold tracking-[-0.03em] leading-[1.08] text-[var(--fx-ink)]">
            {shop.shopName}
          </h1>
          <p className="text-sm sm:text-[15px] text-[var(--fx-ink-muted)]">
            Your owner-scoped shop workspace is signed in and synced with Firebase.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          className="fx-focus inline-flex items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-5 py-3 text-sm font-bold text-[var(--fx-ink)] whitespace-nowrap transition-all hover:-translate-y-0.5 hover:bg-[var(--fx-lilac)] fx-editorial-shadow-xs active:translate-y-0 shrink-0"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </div>

      <section
        aria-label="Shop profile summary"
        className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3"
      >
        <div className="rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-5 sm:p-6 fx-editorial-shadow-xs">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.06em] text-[var(--fx-ink-muted)]">
            <UserIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Signed-in owner</span>
          </div>
          <p className="mt-3 text-xl font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]">
            {shop.ownerName}
          </p>
          {shop.ownerEmail && (
            <p className="mt-1 truncate text-xs font-medium text-[var(--fx-ink-muted)]">
              {shop.ownerEmail}
            </p>
          )}
        </div>

        <div className="rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-5 sm:p-6 fx-editorial-shadow-xs">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.06em] text-[var(--fx-ink-muted)]">
            <Store className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Shop name</span>
          </div>
          <p className="mt-3 text-xl font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]">
            {shop.shopName}
          </p>
          <p className="mt-1 text-xs font-medium text-[var(--fx-ink-muted)]">
            Timezone · {shop.timezone}
          </p>
        </div>

        <div className="rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)]/55 p-5 sm:p-6 fx-editorial-shadow-xs">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.06em] text-[var(--fx-ink)]">
            <Hash className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Readable shop ID</span>
          </div>
          <p className="mt-3 font-mono text-xl font-extrabold tracking-tight text-[var(--fx-ink)]">
            {shop.shopCode}
          </p>
          <p className="mt-1 text-xs font-medium text-[var(--fx-ink)]/80">
            Scoped exclusively to your signed-in account
          </p>
        </div>
      </section>

      <section
        aria-label="Workspace readiness"
        className="mt-8 rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] overflow-hidden fx-editorial-shadow-sm"
      >
        <div className="h-1.5 w-full border-b border-[var(--fx-ink)] bg-[var(--fx-gold)]" aria-hidden="true" />
        <div className="flex flex-col gap-3 p-6 sm:p-8 sm:flex-row sm:items-start sm:gap-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)]">
            <ShieldCheck className="h-5 w-5 text-[var(--fx-ink)]" aria-hidden="true" />
          </span>
          <div className="space-y-1.5">
            <h2 className="text-lg font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]">
              Protected dashboard shell ready
            </h2>
            <p className="max-w-[62ch] text-sm leading-[1.68] text-[var(--fx-ink-muted)]">
              Authentication and your owner-scoped Firestore shop profile are active. Alteration tickets and bilingual voice capture will connect into this workspace in the next milestone.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

export function DashboardClient() {
  return (
    <ProtectedWorkspaceShell>
      <DashboardShellInner />
    </ProtectedWorkspaceShell>
  );
}
