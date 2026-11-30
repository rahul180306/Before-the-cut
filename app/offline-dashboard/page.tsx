"use client";

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { FileDown, RefreshCw, WifiOff } from 'lucide-react';
import { useLocale } from '@/components/LocaleProvider';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { useOnlineStatus } from '@/lib/use-online-status';
import {
  getActiveOfflineUid,
  isIndexedDBSupported,
  isTrustedOfflineEnabledForUid,
  loadOfflineQueueSnapshot,
  subscribeOfflineSessionWipe,
  type OfflineQueueSnapshot,
} from '@/lib/offline-queue-db';
import { downloadOfflineQueuePdf } from '@/lib/offline-pdf-export';
import type { TicketStatus } from '@/lib/types';

function statusBadgeClass(status: TicketStatus): string {
  switch (status) {
    case 'Awaiting confirmation':
      return 'bg-[var(--fx-lilac)] text-[var(--fx-lilac-ink)] border-[var(--fx-ink)]/30';
    case 'Ready for work':
      return 'bg-[#E5F2E6] text-[#18381D] border-[#18381D]/20';
    case 'Draft':
      return 'bg-[#F3EFE2] text-[var(--fx-ink)] border-[var(--fx-ink)]/20';
    case 'Completed':
      return 'bg-[#ECE8DD] text-[var(--fx-ink-muted)] border-[var(--fx-ink)]/15';
    case 'Cancelled':
      return 'bg-[#FBE9E7] text-[#6E1E19] border-red-900/30';
  }
}

export default function OfflineDashboardPage() {
  const { locale, t, formatTime, formatPickupDeadline, formatStatus } = useLocale();
  const isOnline = useOnlineStatus();

  const [snapshot, setSnapshot] = useState<OfflineQueueSnapshot | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'no-opt-in' | 'no-snapshot' | 'unsupported'>('loading');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfFeedback, setPdfFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    let active = true;

    async function hydrate() {
      if (!isIndexedDBSupported()) {
        if (active) setState('unsupported');
        return;
      }
      const uid = getActiveOfflineUid();
      if (!uid || !isTrustedOfflineEnabledForUid(uid)) {
        if (active) {
          setSnapshot(null);
          setState('no-opt-in');
        }
        return;
      }
      const loaded = await loadOfflineQueueSnapshot(uid);
      if (!active) return;
      if (!loaded) {
        setSnapshot(null);
        setState('no-snapshot');
      } else {
        setSnapshot(loaded);
        setState('ready');
      }
    }

    void hydrate();

    const unsubscribe = subscribeOfflineSessionWipe(() => {
      if (!active) return;
      setSnapshot(null);
      setPdfFeedback(null);
      setState('no-opt-in');
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Automatically offer or navigate back when online
  const handleReconnect = () => {
    window.location.href = '/dashboard';
  };

  const handleExportPdf = async () => {
    if (!snapshot || exportingPdf) return;
    setExportingPdf(true);
    setPdfFeedback(null);
    try {
      const syncedTimeLabel = formatTime(snapshot.syncedAt, snapshot.timezone);
      const result = await downloadOfflineQueuePdf(snapshot, {
        locale,
        staleDataNotice: t('offline.exportPdfStaleNote', { time: syncedTimeLabel }),
        privacyNotice: t('offline.exportPdfPrivacyNote'),
      });
      setPdfFeedback({
        kind: 'success',
        message: t('offline.exportPdfSuccess', { fileName: result.fileName }),
      });
    } catch {
      setPdfFeedback({
        kind: 'error',
        message: t('offline.exportPdfError'),
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const activeTickets = snapshot
    ? snapshot.tickets.filter((row) => row.status !== 'Cancelled')
    : [];

  return (
    <div className="min-h-screen flex flex-col bg-[var(--fx-cream)] text-[var(--fx-ink)]">
      <header className="border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream)]">
        <div className="mx-auto flex min-h-16 max-w-[1440px] items-center justify-between gap-3 px-4 py-2.5 sm:px-8 lg:px-12">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/before-the-cut-logo.png"
              alt="Before the Cut"
              referrerPolicy="no-referrer"
              className="h-8 sm:h-9 w-auto object-contain shrink-0"
            />
            {snapshot && (
              <div className="min-w-0 border-l border-[var(--fx-ink-line)] pl-3">
                <p className="text-sm font-bold text-[var(--fx-ink)] truncate">
                  {snapshot.shopName}
                </p>
                <p className="font-mono text-[11px] font-medium tabular-nums text-[var(--fx-ink-muted)] truncate">
                  {snapshot.shopCode}
                </p>
              </div>
            )}
          </div>

          <LanguageSwitcher compact />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-7 sm:px-8 sm:py-10">
        {/* Offline status bar */}
        <div
          role="status"
          className="flex flex-col gap-3 rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)]/25 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fx-ink)]" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="text-sm font-extrabold text-[var(--fx-ink)]">
                {snapshot
                  ? t('offline.bannerSyncedAt', {
                      time: formatTime(snapshot.syncedAt, snapshot.timezone),
                    })
                  : t('offline.bannerTitle')}
              </p>
              <p className="text-xs leading-relaxed text-[var(--fx-ink-muted)]">
                {t('offline.bannerReadOnly')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {state === 'ready' && snapshot && (
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={exportingPdf}
                aria-busy={exportingPdf}
                aria-label={t('offline.exportPdf')}
                data-testid="offline-export-pdf-btn"
                className="fx-focus inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-4 py-2 text-xs font-bold text-[var(--fx-ink)] whitespace-nowrap hover:bg-[var(--fx-cream)] disabled:opacity-60"
              >
                <FileDown className="h-3.5 w-3.5 text-[var(--fx-ink)]" aria-hidden="true" />
                <span>{exportingPdf ? t('offline.exportingPdf') : t('offline.exportPdf')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleReconnect}
              className="fx-focus inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-4 py-2 text-xs font-bold text-[var(--fx-cream)] whitespace-nowrap hover:bg-[#2A2724]"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[var(--fx-gold)]" aria-hidden="true" />
              <span>
                {isOnline ? t('offline.shellReturnDashboard') : t('offline.reconnecting')}
              </span>
            </button>
          </div>
        </div>

        {pdfFeedback && (
          <div
            role={pdfFeedback.kind === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            className={`mt-4 rounded-[10px] border px-4 py-3 text-xs font-semibold ${
              pdfFeedback.kind === 'error'
                ? 'border-red-900/40 bg-[#FFF5F4] text-[#6E1E19]'
                : 'border-[var(--fx-ink)]/30 bg-[var(--fx-cream-card)] text-[var(--fx-ink)]'
            }`}
          >
            <p>{pdfFeedback.message}</p>
            <p className="mt-1 font-normal text-[var(--fx-ink-muted)]">
              {t('offline.exportPdfPrivacyNote')}
            </p>
          </div>
        )}

        <div className="mt-7 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <h1 className="text-[26px] sm:text-[32px] font-extrabold tracking-[-0.03em] text-[var(--fx-ink)]">
            {t('offline.shellHeading')}
          </h1>
          {state === 'ready' && snapshot && (
            <p className="text-xs text-[var(--fx-ink-muted)] max-w-md">
              {t('offline.exportPdfPrivacyNote')}
            </p>
          )}
        </div>

        {state === 'unsupported' && (
          <section className="mt-6 rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-6 fx-editorial-shadow-xs">
            <h2 className="text-lg font-extrabold text-[var(--fx-ink)]">
              {t('offline.unsupportedTitle')}
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[var(--fx-ink-muted)]">
              {t('offline.unsupportedBody')}
            </p>
          </section>
        )}

        {(state === 'no-opt-in' || state === 'no-snapshot') && (
          <section className="mt-6 rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-6 sm:p-8 fx-editorial-shadow-xs">
            <h2 className="text-lg font-extrabold text-[var(--fx-ink)]">
              {t('offline.emptyTitle')}
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[var(--fx-ink-muted)]">
              {state === 'no-opt-in'
                ? t('offline.emptyNoOptIn')
                : t('offline.emptyNoSnapshot')}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleReconnect}
                className="fx-focus inline-flex min-h-[44px] items-center justify-center rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2 text-sm font-bold text-[var(--fx-cream)]"
              >
                {t('offline.shellReturnDashboard')}
              </button>
              <Link
                href="/"
                className="fx-focus inline-flex min-h-[44px] items-center justify-center rounded-[8px] border border-[var(--fx-ink)]/35 bg-[var(--fx-cream)] px-4 py-2 text-sm font-semibold text-[var(--fx-ink)]"
              >
                {t('offline.shellBackHome')}
              </Link>
            </div>
          </section>
        )}

        {state === 'ready' && snapshot && (
          <section className="mt-6">
            {activeTickets.length === 0 ? (
              <div className="rounded-[12px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] p-6 text-sm text-[var(--fx-ink-muted)]">
                {t('dashboard.emptyTitle')}
              </div>
            ) : (
              <div className="rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] divide-y divide-[var(--fx-ink-line)] fx-editorial-shadow-xs overflow-hidden">
                {activeTickets.map((row) => (
                  <div
                    key={row.ticketId}
                    className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-extrabold tabular-nums text-[var(--fx-ink)]">
                          {row.ticketNumber}
                        </span>
                        <span className="text-sm font-bold text-[var(--fx-ink)] break-words">
                          {row.garment || t('common.garmentPending')}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--fx-ink-muted)] tabular-nums">
                        {t('dashboard.pickupDue')}:{' '}
                        <span className="font-semibold text-[var(--fx-ink)]">
                          {formatPickupDeadline(row.pickupDeadline, snapshot.timezone)}
                        </span>
                      </p>
                    </div>

                    <span
                      className={`inline-block w-fit shrink-0 rounded-[6px] border px-2.5 py-1 text-xs font-bold ${statusBadgeClass(
                        row.status
                      )}`}
                    >
                      {formatStatus(row.status)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
