"use client";

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { FirestoreDiagnosticError } from '@/lib/firebase';

interface FirestoreErrorBoundaryProps {
  children: React.ReactNode;
}

interface FirestoreErrorBoundaryState {
  hasError: boolean;
  code: string | null;
}

export class FirestoreErrorBoundary extends React.Component<
  FirestoreErrorBoundaryProps,
  FirestoreErrorBoundaryState
> {
  constructor(props: FirestoreErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, code: null };
  }

  static getDerivedStateFromError(error: unknown): FirestoreErrorBoundaryState {
    if (error instanceof FirestoreDiagnosticError) {
      return { hasError: true, code: error.code };
    }
    return { hasError: true, code: null };
  }

  override componentDidCatch() {
    // Intentionally omit logging user profile, email, or raw UID to console.
  }

  private handleReset = () => {
    this.setState({ hasError: false, code: null });
  };

  override render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-2xl px-4 py-12 sm:px-8">
          <div
            role="alert"
            className="rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-6 sm:p-8 fx-editorial-shadow-sm"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle
                className="mt-0.5 h-5 w-5 shrink-0 text-[var(--fx-ink)]"
                aria-hidden="true"
              />
              <div className="space-y-3">
                <h1 className="text-lg font-extrabold text-[var(--fx-ink)]">
                  Something interrupted your workspace
                </h1>
                <p className="text-sm leading-relaxed text-[var(--fx-ink-muted)]">
                  Your signed-in session is still active and your saved tickets are safe. Try reloading this view.
                </p>
                {this.state.code && (
                  <p className="font-mono text-xs font-semibold text-[var(--fx-ink)]">
                    Diagnostic code: {this.state.code}
                  </p>
                )}
                <button
                  type="button"
                  onClick={this.handleReset}
                  className="fx-focus inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm font-bold text-[var(--fx-cream)] transition-colors duration-150 hover:bg-[#2A2724]"
                >
                  <RotateCcw className="h-4 w-4 text-[var(--fx-gold)]" aria-hidden="true" />
                  <span>Try again</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
