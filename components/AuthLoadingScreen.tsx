'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';

interface AuthLoadingScreenProps {
  label?: string;
}

/**
 * Neutral warm-cream loading state shown while Firebase resolves initial auth
 * or during a route replace transition. Shows neither public landing copy nor
 * private shop data.
 */
export function AuthLoadingScreen({
  label = 'Loading Before the Cut…',
}: AuthLoadingScreenProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-screen flex-col items-center justify-center bg-[var(--fx-cream)] px-4 text-[var(--fx-ink)]"
    >
      <Loader2
        className="h-6 w-6 animate-spin text-[var(--fx-ink)]"
        strokeWidth={2.2}
        aria-hidden="true"
      />
      <p className="mt-3 text-sm font-semibold text-[var(--fx-ink-muted)]">
        {label}
      </p>
    </div>
  );
}
