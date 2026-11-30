"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { MotionConfig, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  FileDown,
  RotateCcw,
  Scissors,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { useLocale } from '@/components/LocaleProvider';
import {
  BenchTape,
  CountUp,
  deadlineThreadClass,
  GoldPin,
  HoldStamp,
  RULED_PAPER,
  TagString,
  VoiceNoteBubble,
} from '@/components/queue/QueueBits';
import { TailorShears } from '@/components/signin/TailorShears';
import { GuestImportModal } from '@/components/GuestImportModal';
import { ProtectedWorkspaceShell } from './ProtectedWorkspaceShell';
import {
  deleteTicket,
  getGuestImportInventory,
  listGuestCreatedTickets,
  migrateGuestTicketsToShop,
  subscribeTickets,
  type GuestImportInventory,
} from '@/lib/ticket-store';
import { FirestoreDiagnosticError } from '@/lib/firebase';
import {
  computeDashboardSummary,
  filterDashboardTickets,
  getTicketActionMeta,
  getTicketDeadlineMeta,
  type DashboardQueueFilter,
} from '@/lib/dashboard-helpers';
import {
  formatDashboardFilterLabel,
  formatLocaleDateTime,
  formatLocaleNumber,
  formatLocalePickupDeadline,
  formatLocaleTime,
  formatTicketStatusLabel,
  getPluralCategory,
} from '@/lib/i18n/locales';
import { useOnlineStatus } from '@/lib/use-online-status';
import {
  buildMinimalOfflineSnapshot,
  getActiveSessionEpoch,
  isIndexedDBSupported,
  isTrustedOfflineEnabledForUid,
  loadOfflineQueueSnapshot,
  saveOfflineQueueSnapshot,
  setActiveOfflineSession,
  subscribeOfflineSessionWipe,
  type OfflineQueueSnapshot,
} from '@/lib/offline-queue-db';
import { downloadOfflineQueuePdf } from '@/lib/offline-pdf-export';
import {
  type ShopProfile,
  type TicketRecord,
  type TicketStatus,
} from '@/lib/types';

const stitchArt = '/assets/steps/stitch.png';

const STATUS_FILTER_VALUES: DashboardQueueFilter[] = [
  'All',
  'Awaiting confirmation',
  'Due today',
  'Ready for work',
  'Draft',
  'Completed',
  'Cancelled',
];

const EASE_SETTLE = [0.16, 1, 0.3, 1] as const;

function statusSurfaceClass(status: TicketStatus): string {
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

export interface DashboardViewProps {
  shop: Pick<ShopProfile, 'shopId' | 'shopName' | 'shopCode' | 'ownerName' | 'timezone'>;
  tickets: TicketRecord[];
  loading: boolean;
  error: { message: string; code?: string } | null;
  onRetryLoad: () => void;
  now?: Date;
  /** When provided, each ticket shows a Delete button (after a confirm prompt). */
  onDeleteTicket?: (ticket: TicketRecord) => void;
  isOnline?: boolean;
  isCloudMode?: boolean;
  trustedOffline?: boolean;
  indexedDbSupported?: boolean;
  offlineSnapshot?: OfflineQueueSnapshot | null;
  deleteError?: string | null;
  onDismissDeleteError?: () => void;
}

export function DashboardView({
  shop,
  tickets,
  loading,
  error,
  onRetryLoad,
  now,
  onDeleteTicket,
  isOnline = true,
  isCloudMode = false,
  trustedOffline = false,
  indexedDbSupported = true,
  offlineSnapshot = null,
  deleteError = null,
  onDismissDeleteError,
}: DashboardViewProps) {
  const router = useRouter();
  const { locale, t } = useLocale();

  const [searchQuery, setSearchQuery] = useState('');
  const [queueFilter, setQueueFilter] = useState<DashboardQueueFilter>('All');
  const [pendingDeleteTicket, setPendingDeleteTicket] = useState<TicketRecord | null>(null);

  // Track real live ticket status/revision changes to apply subtle 160ms highlight motion
  const previousVersionsRef = useRef<Map<string, string>>(new Map());
  const [recentlyUpdatedIds, setRecentlyUpdatedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const prev = previousVersionsRef.current;
    const changed: string[] = [];

    if (prev.size > 0) {
      for (const ticket of tickets) {
        const signature = `${ticket.status}:${ticket.latestRevisionNumber}:${ticket.confirmedRevisionNumber}`;
        const prior = prev.get(ticket.ticketId);
        if (prior && prior !== signature) {
          changed.push(ticket.ticketId);
        }
      }
    }

    const nextMap = new Map<string, string>();
    for (const ticket of tickets) {
      nextMap.set(
        ticket.ticketId,
        `${ticket.status}:${ticket.latestRevisionNumber}:${ticket.confirmedRevisionNumber}`
      );
    }
    previousVersionsRef.current = nextMap;

    if (changed.length > 0) {
      const timeoutStart = window.setTimeout(() => {
        setRecentlyUpdatedIds(new Set(changed));
      }, 0);
      const timeoutClear = window.setTimeout(() => {
        setRecentlyUpdatedIds(new Set());
      }, 1200);
      return () => {
        window.clearTimeout(timeoutStart);
        window.clearTimeout(timeoutClear);
      };
    }
    return undefined;
  }, [tickets]);

  const effectiveNow = useMemo(() => now ?? new Date(), [now]);

  const summary = useMemo(
    () => computeDashboardSummary(tickets, shop.timezone, effectiveNow),
    [tickets, shop.timezone, effectiveNow]
  );

  const filteredTickets = useMemo(
    () =>
      filterDashboardTickets(
        tickets,
        queueFilter,
        searchQuery,
        shop.timezone,
        effectiveNow
      ),
    [tickets, queueFilter, searchQuery, shop.timezone, effectiveNow]
  );

  const hasTickets = tickets.length > 0;
  const hasActiveFilters = queueFilter !== 'All' || searchQuery.trim().length > 0;

  const toggleSummaryFilter = (target: 'Awaiting confirmation' | 'Due today' | 'Ready for work' | 'Completed') => {
    setQueueFilter((current) => (current === target ? 'All' : target));
  };

  const clearFilters = () => {
    setQueueFilter('All');
    setSearchQuery('');
  };

  const summaryCards: Array<{
    key: 'Awaiting confirmation' | 'Due today' | 'Ready for work' | 'Completed';
    label: string;
    detail: string;
    count: number;
    activeClass: string;
    idleAccentClass: string;
  }> = [
    {
      key: 'Awaiting confirmation',
      label: t('dashboard.cardNeedsReview'),
      detail: t('dashboard.cardNeedsReviewDetail'),
      count: summary.needsReview,
      activeClass: 'border-[var(--fx-ink)] bg-[var(--fx-lilac)] text-[var(--fx-lilac-ink)] fx-editorial-shadow-xs',
      idleAccentClass:
        summary.needsReview > 0
          ? 'border-[var(--fx-ink)]/35 bg-[var(--fx-lilac)]/45 hover:border-[var(--fx-ink)]'
          : 'border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] hover:border-[var(--fx-ink)]/50',
    },
    {
      key: 'Due today',
      label: t('dashboard.cardDueToday'),
      detail: t('dashboard.cardDueTodayDetail'),
      count: summary.dueToday,
      activeClass: 'border-[var(--fx-ink)] bg-[var(--fx-gold)]/45 text-[var(--fx-ink)] fx-editorial-shadow-xs',
      idleAccentClass:
        summary.dueToday > 0
          ? 'border-[var(--fx-ink)]/35 bg-[var(--fx-gold)]/20 hover:border-[var(--fx-ink)]'
          : 'border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] hover:border-[var(--fx-ink)]/50',
    },
    {
      key: 'Ready for work',
      label: t('dashboard.cardReady'),
      detail: t('dashboard.cardReadyDetail'),
      count: summary.readyForWork,
      activeClass: 'border-[var(--fx-ink)] bg-[var(--fx-ink)] text-[var(--fx-cream)] fx-editorial-shadow-xs',
      idleAccentClass:
        'border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] hover:border-[var(--fx-ink)]/50',
    },
    {
      key: 'Completed',
      label: t('dashboard.cardCompleted'),
      detail: t('dashboard.cardCompletedDetail'),
      count: summary.completed,
      activeClass: 'border-[var(--fx-ink)] bg-[#ECE8DD] text-[var(--fx-ink)] fx-editorial-shadow-xs',
      idleAccentClass:
        'border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] hover:border-[var(--fx-ink)]/50',
    },
  ];

  const askDelete = (ticket: TicketRecord) => {
    if (!onDeleteTicket || (!isOnline && isCloudMode)) return;
    setPendingDeleteTicket(ticket);
  };

  const confirmDelete = () => {
    if (!pendingDeleteTicket || !onDeleteTicket) return;
    const target = pendingDeleteTicket;
    setPendingDeleteTicket(null);
    onDeleteTicket(target);
  };

  const formatRevisionText = (ticket: TicketRecord): string => {
    const rev = formatLocaleNumber(ticket.latestRevisionNumber, locale);
    if (ticket.status === 'Cancelled') {
      return t('dashboard.revCancelled', { rev });
    }
    if (ticket.latestRevisionNumber > 1 && ticket.status === 'Awaiting confirmation') {
      return t('dashboard.revChanged', { rev });
    }
    return t('dashboard.revSimple', { rev });
  };

  const formatActionLabel = (ticket: TicketRecord, isChanged: boolean): string => {
    if (isChanged) return t('dashboard.actionReviewChange');
    if (ticket.status === 'Awaiting confirmation') return t('dashboard.actionReviewConfirm');
    return t('dashboard.actionOpenTicket');
  };

  const formatUrgencyBadge = (deadline: ReturnType<typeof getTicketDeadlineMeta>): string | null => {
    if (deadline.isDueToday) return t('dashboard.dueTodayBadge');
    if (deadline.isOverdue) return t('dashboard.pastDueBadge');
    return null;
  };

  const isOfflineReadOnly = isCloudMode && !isOnline;
  const showOfflineSnapshotFallback =
    isOfflineReadOnly && !hasTickets && Boolean(offlineSnapshot);
  const showOfflineUnavailable =
    isOfflineReadOnly && !hasTickets && !offlineSnapshot;

  const [exportingOfflinePdf, setExportingOfflinePdf] = useState(false);
  const [offlinePdfFeedback, setOfflinePdfFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);

  const handleExportOfflinePdf = async () => {
    if (!offlineSnapshot || exportingOfflinePdf) return;
    setExportingOfflinePdf(true);
    setOfflinePdfFeedback(null);
    try {
      const syncedTimeLabel = formatLocaleTime(offlineSnapshot.syncedAt, locale, shop.timezone);
      const result = await downloadOfflineQueuePdf(offlineSnapshot, {
        locale,
        staleDataNotice: t('offline.exportPdfStaleNote', { time: syncedTimeLabel }),
        privacyNotice: t('offline.exportPdfPrivacyNote'),
      });
      setOfflinePdfFeedback({
        kind: 'success',
        message: t('offline.exportPdfSuccess', { fileName: result.fileName }),
      });
    } catch {
      setOfflinePdfFeedback({
        kind: 'error',
        message: t('offline.exportPdfError'),
      });
    } finally {
      setExportingOfflinePdf(false);
    }
  };

  const garmentChips = Array.from(
    new Set(
      tickets
        .map((t) => (t.garment || '').trim().split(/\s+/).pop() || '')
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    )
  ).slice(0, 6);

  const filterKey = `${queueFilter}::${searchQuery.trim().toLowerCase()}`;

  const benchPins = tickets
    .map((t) => ({ t, meta: getTicketDeadlineMeta(t, shop.timezone, effectiveNow) }))
    .filter(({ meta }) => meta.isDueToday || (meta.isOverdue && meta.hasPickup))
    .map(({ t, meta }) => ({ ticketId: t.ticketId, ticketNumber: t.ticketNumber, pickupDeadline: t.pickupDeadline, overdue: meta.isOverdue, garment: t.garment }));

  const latestChange = [...tickets]
    .filter((t) => t.latestRevisionNumber > 1 && t.status !== 'Completed' && t.status !== 'Cancelled')
    .sort((a, b) => b.instructionAt.localeCompare(a.instructionAt))[0];

  const openTicket = (ticketId: string) =>
    void router.push(`/tickets/${ticketId}`);

  return (
    <MotionConfig reducedMotion="user">
      <div className="mx-auto max-w-[1440px] px-4 py-7 pb-20 sm:px-8 sm:py-10 lg:px-12">
        {/* Inline Offline Banner (read-only notice when offline in signed-in cloud mode) */}
        {isOfflineReadOnly && (
          <div
            role="status"
            aria-live="polite"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)]/35 px-4 py-3 text-sm text-[var(--fx-ink)]"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-extrabold">
                  {offlineSnapshot?.syncedAt
                    ? t('offline.bannerSyncedAt', {
                        time: formatLocaleTime(offlineSnapshot.syncedAt, locale, shop.timezone),
                      })
                    : t('offline.bannerTitle')}
                </p>
                <p className="text-xs leading-relaxed text-[var(--fx-ink-muted)]">
                  {t('offline.bannerReadOnly')}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {offlineSnapshot && (
                <button
                  type="button"
                  onClick={handleExportOfflinePdf}
                  disabled={exportingOfflinePdf}
                  aria-busy={exportingOfflinePdf}
                  aria-label={t('offline.exportPdf')}
                  data-testid="offline-export-pdf-btn"
                  className="fx-focus inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-[7px] border border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-3 py-1.5 text-xs font-bold text-[var(--fx-ink)] hover:bg-white disabled:opacity-60"
                >
                  <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {exportingOfflinePdf ? t('offline.exportingPdf') : t('offline.exportPdf')}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={onRetryLoad}
                className="fx-focus inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-[7px] border border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-3 py-1.5 text-xs font-bold text-[var(--fx-ink)] hover:bg-white"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('offline.reconnecting')}</span>
              </button>
            </div>
          </div>
        )}

        {isOfflineReadOnly && offlinePdfFeedback && (
          <div
            role={offlinePdfFeedback.kind === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            className={`mb-5 rounded-[10px] border px-4 py-3 text-xs font-semibold ${
              offlinePdfFeedback.kind === 'error'
                ? 'border-red-900/40 bg-[#FFF5F4] text-[#6E1E19]'
                : 'border-[var(--fx-ink)]/30 bg-[var(--fx-cream-card)] text-[var(--fx-ink)]'
            }`}
          >
            <p>{offlinePdfFeedback.message}</p>
            <p className="mt-1 font-normal text-[var(--fx-ink-muted)]">
              {t('offline.exportPdfPrivacyNote')}
            </p>
          </div>
        )}

        {deleteError && (
          <div
            role="alert"
            className="mb-5 flex items-center justify-between gap-3 rounded-[10px] border-[1.5px] border-red-800 bg-red-50 px-4 py-3 text-sm font-semibold text-red-900"
          >
            <span>{deleteError}</span>
            {onDismissDeleteError && (
              <button
                type="button"
                onClick={onDismissDeleteError}
                className="fx-focus rounded-[6px] px-2.5 py-1 text-xs font-bold hover:bg-red-100"
              >
                {t('common.dismiss')}
              </button>
            )}
          </div>
        )}

        {/* Page heading row — single New ticket CTA appears here ONLY when tickets exist */}
        <div className="flex flex-col gap-4 border-b border-[var(--fx-ink-line)] pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 space-y-1">
            <h1 className="text-[28px] sm:text-[34px] font-extrabold tracking-[-0.03em] leading-[1.08] text-[var(--fx-ink)] text-balance">
              {t('dashboard.title')}
            </h1>
            <p className="text-sm sm:text-[15px] leading-relaxed text-[var(--fx-ink-muted)]">
              {loading
                ? t('dashboard.loadingSubtitle')
                : error && !isOfflineReadOnly
                  ? t('dashboard.errorSubtitle')
                  : !hasTickets
                    ? t('dashboard.emptySubtitle')
                    : summary.needsReview > 0
                      ? t(
                          getPluralCategory(summary.needsReview, locale) === 'one'
                            ? 'dashboard.summaryNeedsReviewOne'
                            : 'dashboard.summaryNeedsReviewOther',
                          {
                            reviewCount: formatLocaleNumber(summary.needsReview, locale),
                            totalCount: formatLocaleNumber(summary.total, locale),
                          }
                        )
                      : t(
                          getPluralCategory(summary.total, locale) === 'one'
                            ? 'dashboard.summaryTotalOne'
                            : 'dashboard.summaryTotalOther',
                          {
                            totalCount: formatLocaleNumber(summary.total, locale),
                          }
                        )}
            </p>
            {!loading && !error && latestChange && (
              <VoiceNoteBubble
                label={latestChange.ticketNumber}
                text={latestChange.latestFields.method || latestChange.latestInstructionSummary}
                time={formatLocaleDateTime(latestChange.instructionAt, locale, shop.timezone)}
              />
            )}
          </div>

          {!loading && !error && hasTickets && (
            isOfflineReadOnly ? (
              <span
                title={t('offline.onlineOnlyAction')}
                aria-disabled="true"
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] px-5 py-2.5 text-sm font-bold text-[var(--fx-ink-muted)] whitespace-nowrap shrink-0 cursor-not-allowed opacity-70"
              >
                <WifiOff className="h-4 w-4" aria-hidden="true" />
                <span>{t('dashboard.newTicket')}</span>
              </span>
            ) : (
              <Link
                href="/tickets/new"
                className="fx-focus inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm sm:text-[15px] font-bold text-[var(--fx-cream)] whitespace-nowrap shrink-0 transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] active:translate-y-0"
              >
                <TailorShears className="h-4 w-10 text-[var(--fx-gold)]" />
                <span>{t('dashboard.newTicket')}</span>
              </Link>
            )
          )}
        </div>

        {/* Loading state */}
        {loading && !showOfflineSnapshotFallback && !showOfflineUnavailable && (
          <div
            role="status"
            aria-live="polite"
            className="mt-7 space-y-4"
          >
            <p className="sr-only">{t('dashboard.loadingTicketsSr', { shopName: shop.shopName })}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-[88px] rounded-[10px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] p-4 animate-pulse"
                >
                  <div className="h-3 w-24 rounded bg-[var(--fx-ink)]/10" />
                  <div className="mt-3 h-7 w-12 rounded bg-[var(--fx-ink)]/15" />
                </div>
              ))}
            </div>
            <div className="rounded-[12px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] divide-y divide-[var(--fx-ink-line)]">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-center justify-between gap-4 p-4 sm:px-5 animate-pulse">
                  <div className="space-y-2 flex-1">
                    <div className="h-4 w-40 rounded bg-[var(--fx-ink)]/12" />
                    <div className="h-3.5 w-3/4 max-w-md rounded bg-[var(--fx-ink)]/8" />
                  </div>
                  <div className="h-8 w-24 rounded bg-[var(--fx-ink)]/10 shrink-0" />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Offline minimal read-only snapshot fallback (trusted-device opt-in only) */}
        {showOfflineSnapshotFallback && offlineSnapshot && (
          <section aria-label={t('offline.shellHeading')} className="mt-7 space-y-3">
            {offlineSnapshot.tickets.length === 0 ? (
              <div className="rounded-[12px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] p-6 text-sm text-[var(--fx-ink-muted)]">
                {t('dashboard.emptyTitle')}
              </div>
            ) : (
            <div className="rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] overflow-hidden fx-editorial-shadow-sm">
              <ul className="divide-y divide-[var(--fx-ink-line)]">
                {offlineSnapshot.tickets.map((item) => (
                  <li
                    key={item.ticketId}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-extrabold tabular-nums text-[var(--fx-ink)]">
                          {item.ticketNumber}
                        </span>
                        <span
                          className={`inline-block rounded-[6px] border px-2 py-0.5 text-[11px] font-bold ${statusSurfaceClass(
                            item.status
                          )}`}
                        >
                          {formatTicketStatusLabel(item.status, locale)}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-bold text-[var(--fx-ink)] break-words">
                        {item.garment || t('common.garmentPending')}
                      </p>
                    </div>
                    <div className="text-right text-xs tabular-nums">
                      <p className="text-[11px] font-medium text-[var(--fx-ink-muted)]">
                        {t('dashboard.pickupDue')}
                      </p>
                      <p className="font-semibold text-[var(--fx-ink)]">
                        {formatLocalePickupDeadline(
                          item.pickupDeadline,
                          locale,
                          offlineSnapshot.timezone,
                          t('common.notSet')
                        )}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            )}
          </section>
        )}

        {/* Offline with no saved snapshot or opt-in disabled */}
        {showOfflineUnavailable && (
          <section
            aria-label={t('offline.emptyTitle')}
            className="mt-8 rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-6 py-10 sm:px-10 text-center fx-editorial-shadow-sm"
          >
            <WifiOff className="mx-auto h-8 w-8 text-[var(--fx-ink-muted)]" aria-hidden="true" />
            <h2 className="mt-3 text-lg sm:text-xl font-extrabold text-[var(--fx-ink)]">
              {!indexedDbSupported ? t('offline.unsupportedTitle') : t('offline.emptyTitle')}
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-[var(--fx-ink-muted)]">
              {!indexedDbSupported
                ? t('offline.unsupportedBody')
                : !trustedOffline
                  ? t('offline.emptyNoOptIn')
                  : t('offline.emptyNoSnapshot')}
            </p>
            <button
              type="button"
              onClick={onRetryLoad}
              className="fx-focus mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm font-bold text-[var(--fx-cream)]"
            >
              <RotateCcw className="h-4 w-4 text-[var(--fx-gold)]" aria-hidden="true" />
              <span>{t('offline.reconnecting')}</span>
            </button>
          </section>
        )}

        {/* Load failure state — visibly distinct from an empty shop */}
        {!loading && error && !isOfflineReadOnly && (
          <div
            role="alert"
            className="mt-8 rounded-[12px] border-[1.5px] border-red-800/60 bg-[#FFF5F4] p-6 sm:p-8"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <AlertTriangle
                  className="mt-0.5 h-5 w-5 shrink-0 text-red-800"
                  aria-hidden="true"
                />
                <div className="space-y-1.5">
                  <h2 className="text-lg font-extrabold text-[var(--fx-ink)]">
                    {t('dashboard.loadErrorTitle')}
                  </h2>
                  <p className="max-w-xl text-sm leading-relaxed text-[var(--fx-ink-muted)]">
                    {error.message}
                  </p>
                  {error.code && (
                    <p className="font-mono text-xs font-medium text-red-900/80">
                      {error.code}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={onRetryLoad}
                className="fx-focus inline-flex min-h-[44px] w-full sm:w-auto shrink-0 items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm font-bold text-[var(--fx-cream)] whitespace-nowrap transition-colors duration-150 hover:bg-[#2A2724]"
              >
                <RotateCcw className="h-4 w-4 text-[var(--fx-gold)]" aria-hidden="true" />
                <span>{t('dashboard.retryLoad')}</span>
              </button>
            </div>
          </div>
        )}

        {/* Genuinely empty first-use shop state — single New ticket CTA inside empty card */}
        {!loading && !error && !hasTickets && !isOfflineReadOnly && (
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: EASE_SETTLE }}
            aria-label={t('dashboard.emptyTitle')}
            className="mt-8 rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-6 py-12 sm:px-10 sm:py-14 text-center fx-editorial-shadow-sm"
          >
            <img src={stitchArt} alt="" aria-hidden="true" width={220} height={220} className="mx-auto h-44 w-auto object-contain sm:h-52" />
            <h2 className="mt-4 text-xl sm:text-2xl font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]">
              {t('dashboard.emptyTitle')}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm sm:text-[15px] leading-relaxed text-[var(--fx-ink-muted)]">
              {t('dashboard.emptyBody')}
            </p>
            <div className="mt-6">
              <Link
                href="/tickets/new"
                className="fx-focus inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-6 py-3 text-[15px] font-bold text-[var(--fx-cream)] whitespace-nowrap transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] active:translate-y-0"
              >
                <TailorShears className="h-4 w-10 text-[var(--fx-gold)]" />
                <span>{t('dashboard.newTicket')}</span>
              </Link>
            </div>
          </motion.section>
        )}

        {/* Populated shop workspace */}
        {!loading && !error && hasTickets && (
          <>
            {/* Three compact, clickable live queue summaries */}
            <section
              aria-label="Queue overview"
              className="mt-10 grid grid-cols-1 gap-x-4 gap-y-9 sm:grid-cols-2 lg:grid-cols-4"
            >
              {summaryCards.map((card) => {
                const active = queueFilter === card.key;
                const isDarkActive = active && card.key === 'Ready for work';
                return (
                  <motion.button
                    key={card.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleSummaryFilter(card.key)}
                    style={{ transformOrigin: '50% -20px' }}
                    animate={active ? { rotate: [0, -4, 3, -1.5, 0] } : { rotate: 0 }}
                    whileHover={{ rotate: 2 }}
                    transition={{ duration: 0.7 }}
                    className={`fx-focus group relative flex min-h-[84px] flex-col justify-between rounded-[10px] rounded-t-[22px] border-[1.5px] px-4 pb-3.5 pt-5 text-left shadow-[2px_3px_0_0_var(--fx-ink)] transition-colors duration-150 ${
                      active ? card.activeClass : card.idleAccentClass
                    }`}
                  >
                    <TagString />
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={`text-sm font-bold ${
                          isDarkActive ? 'text-[var(--fx-cream)]' : 'text-[var(--fx-ink)]'
                        }`}
                      >
                        {card.label}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          active
                            ? isDarkActive
                              ? 'text-[var(--fx-gold)]'
                              : 'text-[var(--fx-ink)] underline underline-offset-2'
                            : 'text-[var(--fx-ink-muted)]'
                        }`}
                      >
                        {active ? t('dashboard.activeFilter') : t('dashboard.filter')}
                      </span>
                    </div>

                    <div className="mt-2 flex items-baseline justify-between gap-2">
                      <span
                        className={`font-mono text-2xl sm:text-[28px] font-extrabold leading-none tabular-nums ${
                          isDarkActive ? 'text-[var(--fx-cream)]' : 'text-[var(--fx-ink)]'
                        }`}
                      >
                        <CountUp value={card.count} />
                      </span>
                      <span
                        className={`text-xs truncate ${
                          isDarkActive ? 'text-[var(--fx-cream)]/80' : 'text-[var(--fx-ink-muted)]'
                        }`}
                      >
                        {card.detail}
                      </span>
                    </div>
                  </motion.button>
                );
              })}
            </section>

            <BenchTape pins={benchPins} now={effectiveNow} timeZone={shop.timezone} onOpen={openTicket} />

            {/* Search + compact status control + active filter clear */}
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative w-full sm:max-w-xl sm:flex-1">
                <Scissors
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 -rotate-90 text-[var(--fx-silk)]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('dashboard.searchPlaceholder')}
                  aria-label={t('dashboard.searchAria')}
                  className="fx-focus min-h-[44px] w-full rounded-[8px] border border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] py-2.5 pl-10 pr-4 text-sm font-medium text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/75 transition-colors duration-150 focus:border-[var(--fx-ink)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <label htmlFor="dashboard-status-filter" className="sr-only">
                  {t('dashboard.filterByStatusSr')}
                </label>
                <select
                  id="dashboard-status-filter"
                  value={queueFilter}
                  onChange={(e) => setQueueFilter(e.target.value as DashboardQueueFilter)}
                  className="fx-focus min-h-[44px] flex-1 sm:flex-none rounded-[8px] border border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] px-3.5 py-2 text-sm font-semibold text-[var(--fx-ink)] transition-colors duration-150 focus:border-[var(--fx-ink)]"
                >
                  {STATUS_FILTER_VALUES.map((val) => (
                    <option key={val} value={val}>
                      {formatDashboardFilterLabel(val, locale)}
                    </option>
                  ))}
                </select>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="fx-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] px-3.5 py-2 text-sm font-semibold text-[var(--fx-ink)] whitespace-nowrap transition-colors duration-150 hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('dashboard.clearFilters')}</span>
                  </button>
                )}
              </div>
            </div>

            {garmentChips.length > 1 && (
              <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="Quick garment search">
                {garmentChips.map((g) => {
                  const on = searchQuery.trim().toLowerCase() === g.toLowerCase();
                  return (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setSearchQuery(on ? '' : g)}
                      className={`fx-focus rounded-full border border-dashed px-3 py-1 text-xs font-bold transition-colors duration-150 ${
                        on
                          ? 'border-[var(--fx-ink)] bg-[var(--fx-silk)] text-[var(--fx-cream)]'
                          : 'border-[var(--fx-ink)]/40 bg-[var(--fx-cream-card)] text-[var(--fx-ink)] hover:border-[var(--fx-ink)]'
                      }`}
                    >
                      {g}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Active filter status line */}
            {hasActiveFilters && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[var(--fx-ink-muted)]">
                <p className="tabular-nums">
                  {t('dashboard.showingCount', {
                    shown: formatLocaleNumber(filteredTickets.length, locale),
                    total: formatLocaleNumber(tickets.length, locale),
                  })}
                  {queueFilter !== 'All'
                    ? ` · ${t('dashboard.filterTag', { label: formatDashboardFilterLabel(queueFilter, locale) })}`
                    : ''}
                  {searchQuery.trim()
                    ? ` · ${t('dashboard.searchTag', { query: searchQuery.trim() })}`
                    : ''}
                </p>
              </div>
            )}

            {/* Animated queue body — subtle 160ms transition on filter changes */}
            <motion.div
              key={filterKey}
              initial={{ opacity: 0.7, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: EASE_SETTLE }}
              className="mt-4"
            >
              {filteredTickets.length === 0 ? (
                <div className="rounded-[12px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] px-6 py-10 text-center">
                  <img src={stitchArt} alt="" aria-hidden="true" width={160} height={160} className="mx-auto mb-3 h-32 w-auto object-contain opacity-90" />
                  <h2 className="text-base font-extrabold text-[var(--fx-ink)]">
                    {t('dashboard.noMatchesTitle')}
                  </h2>
                  <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--fx-ink-muted)]">
                    {t('dashboard.noMatchesBody')}
                  </p>
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="fx-focus mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream)] px-5 py-2.5 text-sm font-bold text-[var(--fx-ink)] whitespace-nowrap transition-colors duration-150 hover:bg-[var(--fx-lilac)]/45"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    <span>{t('dashboard.clearFilters')}</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Desktop Table (1024px+, optimal at 1440px with zero sideways scrolling) */}
                  <div className="hidden lg:block rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] overflow-hidden fx-editorial-shadow-sm">
                    <div aria-hidden="true" className="h-2 border-b border-[var(--fx-ink)] bg-[var(--fx-gold)] [background-image:repeating-linear-gradient(90deg,var(--fx-ink)_0_1px,transparent_1px_10px)] opacity-80" />
                    <table className="w-full table-fixed border-collapse text-left">
                      <thead>
                        <tr className="border-b border-[var(--fx-ink)]/25 bg-[var(--fx-cream)] text-xs font-bold text-[var(--fx-ink-muted)]">
                          <th className="py-3.5 pl-5 pr-3 w-[11%]">{t('dashboard.colTicket')}</th>
                          <th className="py-3.5 px-3 w-[14%]">{t('dashboard.colGarment')}</th>
                          <th className="py-3.5 px-3 w-[24%]">{t('dashboard.colInstruction')}</th>
                          <th className="py-3.5 px-3 w-[15%]">{t('dashboard.colSchedule')}</th>
                          <th className="py-3.5 px-3 w-[14%]">{t('dashboard.colStatus')}</th>
                          <th className="py-3.5 pl-3 pr-5 text-right w-[22%]">{t('dashboard.colNextAction')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--fx-ink-line)] text-sm">
                        {filteredTickets.map((ticket) => {
                          const referenceLabel =
                            ticket.customerReference || ticket.customerName || t('common.walkIn');
                          const deadline = getTicketDeadlineMeta(ticket, shop.timezone, effectiveNow);
                          const action = getTicketActionMeta(ticket);
                          const urgencyText = formatUrgencyBadge(deadline);
                          const justUpdated = recentlyUpdatedIds.has(ticket.ticketId);

                          return (
                            <motion.tr
                              key={ticket.ticketId}
                              initial={justUpdated ? { opacity: 0.72, y: 3 } : false}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ duration: 0.18, ease: EASE_SETTLE }}
                              onClick={() =>
                                void router.push(`/tickets/${ticket.ticketId}`)
                              }
                              className={`group cursor-pointer transition-[background-color,box-shadow] duration-150 focus-within:bg-[var(--fx-lilac)]/35 focus-within:shadow-[inset_0_0_0_1.5px_var(--fx-ink)] hover:bg-[var(--fx-lilac)]/20 ${
                                justUpdated
                                  ? 'bg-[var(--fx-lilac)]/30'
                                  : action.isChangedAwaitingReview
                                    ? 'bg-[var(--fx-lilac)]/15'
                                    : ''
                              }`}
                            >
                              {/* Ticket number + revision metadata */}
                              <td className="relative py-4 pl-5 pr-3 align-top">
                                <span aria-hidden="true" className={`absolute inset-y-2 left-1.5 w-1 rounded-full ${deadlineThreadClass(deadline, ticket.pickupDeadline, effectiveNow)}`} />
                                <span className="inline-flex items-center gap-2 font-mono text-sm font-extrabold tabular-nums text-[var(--fx-ink)] whitespace-nowrap">
                                  <GoldPin className="transition-transform duration-150 group-hover:-translate-y-0.5" />
                                  {ticket.ticketNumber}
                                </span>
                                <p
                                  className={`mt-1 text-xs tabular-nums ${
                                    action.isChangedAwaitingReview
                                      ? 'font-bold text-[var(--fx-lilac-ink)]'
                                      : 'font-medium text-[var(--fx-ink-muted)]'
                                  }`}
                                >
                                  {formatRevisionText(ticket)}
                                </p>
                              </td>

                              {/* Garment + reference */}
                              <td className="py-4 px-3 align-top">
                                <p className="font-bold text-[var(--fx-ink)] break-words">
                                  {ticket.garment || t('common.garmentPending')}
                                </p>
                                <p className="mt-0.5 text-xs text-[var(--fx-ink-muted)] break-words">
                                  {referenceLabel}
                                </p>
                              </td>

                              {/* Latest instruction */}
                              <td className="py-4 px-3 align-top">
                                <p className="font-medium leading-snug text-[var(--fx-ink)] break-words">
                                  {ticket.latestInstructionSummary}
                                </p>
                                {action.isChangedAwaitingReview && (
                                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                    <p className="text-xs font-bold text-[var(--fx-lilac-ink)]">
                                      {t('dashboard.updatedReviewWarning')}
                                    </p>
                                    <HoldStamp />
                                  </div>
                                )}
                              </td>

                              {/* Separate Instruction received vs Pickup due */}
                              <td className="py-4 px-3 align-top text-xs tabular-nums">
                                <div className="space-y-1.5">
                                  <div>
                                    <span className="block text-[11px] font-medium text-[var(--fx-ink-muted)]">
                                      {t('dashboard.instructionReceived')}
                                    </span>
                                    <span className="font-semibold text-[var(--fx-ink)]">
                                      {formatLocaleDateTime(ticket.instructionAt, locale, shop.timezone)}
                                    </span>
                                  </div>

                                  <div>
                                    <span className="block text-[11px] font-medium text-[var(--fx-ink-muted)]">
                                      {t('dashboard.pickupDue')}
                                    </span>
                                    {deadline.hasPickup ? (
                                      <span
                                        className={`inline-block font-semibold ${
                                          deadline.isDueToday
                                            ? 'rounded-[4px] bg-[var(--fx-gold)]/35 px-1.5 py-0.5 font-bold text-[var(--fx-ink)]'
                                            : deadline.isOverdue
                                              ? 'rounded-[4px] bg-red-100 px-1.5 py-0.5 font-bold text-red-900'
                                              : 'text-[var(--fx-ink)]'
                                        }`}
                                      >
                                        {urgencyText ? `${urgencyText} · ` : ''}
                                        {formatLocalePickupDeadline(
                                          ticket.pickupDeadline,
                                          locale,
                                          shop.timezone,
                                          t('common.notSet')
                                        )}
                                      </span>
                                    ) : (
                                      <span className="text-[var(--fx-ink-muted)]">{t('common.notSet')}</span>
                                    )}
                                  </div>
                                </div>
                              </td>

                              {/* Persisted Status */}
                              <td className="py-4 px-3 align-top">
                                <span
                                  className={`inline-block rounded-[6px] border px-2.5 py-1 text-xs font-bold leading-tight ${statusSurfaceClass(
                                    ticket.status
                                  )}`}
                                >
                                  {formatTicketStatusLabel(ticket.status, locale)}
                                </span>
                              </td>

                              {/* Next Action */}
                              <td className="py-4 pl-3 pr-5 align-top text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  {onDeleteTicket && !isOfflineReadOnly && (
                                    <button
                                      type="button"
                                      aria-label={t('dashboard.deleteTicketAria', {
                                        ticketNumber: ticket.ticketNumber,
                                      })}
                                      title={t('dashboard.deleteTicketAria', {
                                        ticketNumber: ticket.ticketNumber,
                                      })}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        askDelete(ticket);
                                      }}
                                      className="fx-focus inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[7px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] text-[var(--fx-ink-muted)] transition-colors duration-150 hover:border-red-800/50 hover:bg-red-50 hover:text-red-800"
                                    >
                                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                  )}
                                  <Link
                                    href={`/tickets/${ticket.ticketId}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className={`fx-focus inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[7px] px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors duration-150 ${
                                      action.isChangedAwaitingReview
                                        ? 'border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)] text-[var(--fx-lilac-ink)] hover:bg-[var(--fx-ink)] hover:text-[var(--fx-cream)]'
                                        : ticket.status === 'Awaiting confirmation'
                                          ? 'border border-[var(--fx-ink)]/40 bg-[var(--fx-cream)] text-[var(--fx-ink)] hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/50'
                                          : 'text-[var(--fx-ink)] underline underline-offset-4 hover:opacity-75'
                                    }`}
                                  >
                                    <span>{formatActionLabel(ticket, action.isChangedAwaitingReview)}</span>
                                    <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  </Link>
                                </div>
                              </td>
                            </motion.tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Phone (375px, 1 col) & Tablet (768px, 2 col) Cards — 44px touch targets, zero sideways scrolling */}
                  <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:hidden">
                    {filteredTickets.map((ticket) => {
                      const referenceLabel =
                        ticket.customerReference || ticket.customerName || t('common.walkIn');
                      const deadline = getTicketDeadlineMeta(ticket, shop.timezone, effectiveNow);
                      const action = getTicketActionMeta(ticket);
                      const urgencyText = formatUrgencyBadge(deadline);
                      const justUpdated = recentlyUpdatedIds.has(ticket.ticketId);

                      return (
                        <motion.article
                          key={ticket.ticketId}
                          initial={justUpdated ? { opacity: 0.72, y: 4 } : false}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.18, ease: EASE_SETTLE }}
                          whileHover={{ rotate: 0, y: -2 }}
                          style={{ rotate: ticket.ticketNumber.length % 2 ? -0.6 : 0.6 }}
                          className={`relative flex flex-col justify-between rounded-[12px] border-[1.5px] border-[var(--fx-ink)] p-4 pt-5 fx-editorial-shadow-xs transition-colors duration-150 ${RULED_PAPER} ${
                            action.isChangedAwaitingReview
                              ? 'bg-[#F8F0FF]'
                              : 'bg-[var(--fx-cream-card)]'
                          }`}
                        >
                          <GoldPin className="absolute left-1/2 -top-1.5 -translate-x-1/2" />
                          <span aria-hidden="true" className={`absolute inset-y-3 left-1 w-1 rounded-full ${deadlineThreadClass(deadline, ticket.pickupDeadline, effectiveNow)}`} />
                          {action.isChangedAwaitingReview && <HoldStamp className="absolute right-3 -top-3 bg-[var(--fx-cream-card)]" />}
                          <div>
                            {/* Top row: Ticket # + Revision label + Status */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <span className="font-mono text-sm font-extrabold tabular-nums text-[var(--fx-ink)]">
                                  {ticket.ticketNumber}
                                </span>
                                <span
                                  className={`ml-2 text-xs tabular-nums ${
                                    action.isChangedAwaitingReview
                                      ? 'font-bold text-[var(--fx-lilac-ink)]'
                                      : 'font-medium text-[var(--fx-ink-muted)]'
                                  }`}
                                >
                                  {formatRevisionText(ticket)}
                                </span>
                              </div>

                              <span
                                className={`shrink-0 rounded-[6px] border px-2.5 py-0.5 text-[11px] font-bold ${statusSurfaceClass(
                                  ticket.status
                                )}`}
                              >
                                {formatTicketStatusLabel(ticket.status, locale)}
                              </span>
                            </div>

                            {/* Garment & customer reference */}
                            <div className="mt-2.5">
                              <h2 className="text-base font-extrabold leading-snug text-[var(--fx-ink)] break-words">
                                {ticket.garment || t('common.garmentPending')}
                              </h2>
                              <p className="text-xs font-medium text-[var(--fx-ink-muted)] break-words">
                                {referenceLabel}
                              </p>
                            </div>

                            {/* Current instruction */}
                            <div className="mt-3 border-t border-[var(--fx-ink-line)] pt-3">
                              <p className="text-xs font-semibold text-[var(--fx-ink-muted)]">
                                {t('dashboard.colInstruction')}
                              </p>
                              <p className="mt-1 text-sm font-semibold leading-snug text-[var(--fx-ink)] break-words">
                                {ticket.latestInstructionSummary}
                              </p>
                            </div>

                            {/* Separate Instruction received & Pickup due */}
                            <div className="mt-3 grid grid-cols-1 gap-2 border-t border-[var(--fx-ink-line)] pt-3 text-xs tabular-nums">
                              <div className="flex flex-wrap items-baseline justify-between gap-1">
                                <span className="font-medium text-[var(--fx-ink-muted)]">
                                  {t('dashboard.instructionReceived')}
                                </span>
                                <span className="font-semibold text-[var(--fx-ink)]">
                                  {formatLocaleDateTime(ticket.instructionAt, locale, shop.timezone)}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-baseline justify-between gap-1">
                                <span className="font-medium text-[var(--fx-ink-muted)]">
                                  {t('dashboard.pickupDue')}
                                </span>
                                {deadline.hasPickup ? (
                                  <span
                                    className={`font-semibold ${
                                      deadline.isDueToday
                                        ? 'rounded-[4px] bg-[var(--fx-gold)]/35 px-1.5 py-0.5 font-bold text-[var(--fx-ink)]'
                                        : deadline.isOverdue
                                          ? 'rounded-[4px] bg-red-100 px-1.5 py-0.5 font-bold text-red-900'
                                          : 'text-[var(--fx-ink)]'
                                    }`}
                                  >
                                    {urgencyText ? `${urgencyText} · ` : ''}
                                    {formatLocalePickupDeadline(
                                      ticket.pickupDeadline,
                                      locale,
                                      shop.timezone,
                                      t('common.notSet')
                                    )}
                                  </span>
                                ) : (
                                  <span className="text-[var(--fx-ink-muted)]">{t('common.notSet')}</span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Primary per-card action (>= 44px touch height) */}
                          <div className="mt-4 pt-1">
                            <Link
                              href={`/tickets/${ticket.ticketId}`}
                              className={`fx-focus flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[8px] border-[1.5px] px-4 py-2.5 text-sm font-bold whitespace-nowrap transition-colors duration-150 ${
                                action.isChangedAwaitingReview
                                  ? 'border-[var(--fx-ink)] bg-[var(--fx-lilac)] text-[var(--fx-lilac-ink)] active:bg-[var(--fx-ink)] active:text-[var(--fx-cream)]'
                                  : ticket.status === 'Awaiting confirmation'
                                    ? 'border-[var(--fx-ink)] bg-[var(--fx-cream)] text-[var(--fx-ink)]'
                                    : 'border-[var(--fx-ink)]/30 bg-[var(--fx-cream)] text-[var(--fx-ink)]'
                              }`}
                            >
                              <span>{formatActionLabel(ticket, action.isChangedAwaitingReview)}</span>
                              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                            </Link>
                            {onDeleteTicket && !isOfflineReadOnly && (
                              <button
                                type="button"
                                aria-label={t('dashboard.deleteTicketAria', {
                                  ticketNumber: ticket.ticketNumber,
                                })}
                                onClick={() => askDelete(ticket)}
                                className="fx-focus mx-auto mt-2 flex w-fit min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] px-3 py-1.5 text-xs font-semibold text-[var(--fx-ink-muted)] transition-colors duration-150 hover:border-red-800/50 hover:bg-red-50 hover:text-red-800"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                                <span>{t('dashboard.deleteTicket')}</span>
                              </button>
                            )}
                          </div>
                        </motion.article>
                      );
                    })}
                  </div>
                </>
              )}
            </motion.div>
          </>
        )}
      </div>

      {/* Accessible delete confirmation dialog (no window.confirm) */}
      {pendingDeleteTicket && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-ticket-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-sm rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-5 sm:p-6 fx-editorial-shadow space-y-4">
            <h2
              id="delete-ticket-dialog-title"
              className="text-base font-extrabold text-[var(--fx-ink)]"
            >
              {t('dashboard.deleteTicket')}
            </h2>
            <p className="text-sm leading-relaxed text-[var(--fx-ink-muted)]">
              {t('dashboard.deleteConfirm', {
                ticketNumber: pendingDeleteTicket.ticketNumber,
              })}
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingDeleteTicket(null)}
                className="fx-focus min-h-[44px] rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-transparent px-4 py-2 text-sm font-semibold text-[var(--fx-ink)]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="fx-focus min-h-[44px] rounded-[8px] border-[1.5px] border-red-800 bg-red-700 px-4 py-2 text-sm font-bold text-white hover:bg-red-800"
              >
                {t('dashboard.deleteTicket')}
              </button>
            </div>
          </div>
        </div>
      )}
    </MotionConfig>
  );
}

function DashboardInner() {
  const { shop, storageMode, firebaseUser } = useAuth();
  const { locale, t } = useLocale();
  const isOnline = useOnlineStatus();

  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const activeShopId = shop?.shopId ?? null;
  const signedInUid = storageMode === 'firebase' && firebaseUser ? firebaseUser.uid : null;

  const emptySubscribe = useCallback(() => () => {}, []);
  const idbSupported = useSyncExternalStore(
    emptySubscribe,
    () => isIndexedDBSupported(),
    () => true
  );

  const subscribeTrustedOffline = useCallback((onChange: () => void) => {
    if (typeof window === 'undefined') return () => {};
    const onChanged = () => onChange();
    window.addEventListener('btc:trusted-offline-changed', onChanged);
    window.addEventListener('storage', onChanged);
    const unsubWipe = subscribeOfflineSessionWipe((evt) => {
      if (evt.type === 'SIGN_OUT' || evt.type === 'ACCOUNT_SWITCH' || evt.type === 'TRUST_REVOKED') {
        onChange();
      }
    });
    return () => {
      window.removeEventListener('btc:trusted-offline-changed', onChanged);
      window.removeEventListener('storage', onChanged);
      unsubWipe();
    };
  }, []);

  const trustedOffline = useSyncExternalStore(
    subscribeTrustedOffline,
    () => (signedInUid ? isTrustedOfflineEnabledForUid(signedInUid) : false),
    () => false
  );

  const [offlineSnapshot, setOfflineSnapshot] = useState<OfflineQueueSnapshot | null>(null);

  useEffect(() => {
    return subscribeOfflineSessionWipe((evt) => {
      if (evt.type === 'SIGN_OUT' || evt.type === 'ACCOUNT_SWITCH' || evt.type === 'TRUST_REVOKED') {
        setOfflineSnapshot(null);
      }
    });
  }, []);

  // Load any saved trusted-device snapshot when offline or on initial mount
  useEffect(() => {
    if (!signedInUid || !trustedOffline) {
      return;
    }
    let active = true;
    void loadOfflineQueueSnapshot(signedInUid).then((snap) => {
      if (active) {
        setOfflineSnapshot(snap);
      }
    });
    return () => {
      active = false;
    };
  }, [signedInUid, trustedOffline, isOnline]);

  // Persist minimized non-PII queue snapshot strictly when online, signed-in, and opted-in
  useEffect(() => {
    if (
      !signedInUid ||
      !shop ||
      storageMode !== 'firebase' ||
      !trustedOffline ||
      !isOnline ||
      loading ||
      error
    ) {
      return;
    }

    let active = true;
    const epoch = getActiveSessionEpoch() || setActiveOfflineSession(signedInUid);
    const snapshot = buildMinimalOfflineSnapshot({
      uid: signedInUid,
      sessionEpoch: epoch,
      shop,
      tickets,
    });
    void saveOfflineQueueSnapshot(snapshot).then(() => {
      if (active) {
        setOfflineSnapshot(snapshot);
      }
    });
    return () => {
      active = false;
    };
  }, [signedInUid, shop, storageMode, trustedOffline, isOnline, loading, error, tickets]);

  const effectiveOfflineSnapshot =
    signedInUid && trustedOffline && offlineSnapshot?.uid === signedInUid
      ? offlineSnapshot
      : null;

  useEffect(() => {
    if (!activeShopId) return;
    let active = true;

    const unsubscribe = subscribeTickets(
      storageMode,
      activeShopId,
      (rows) => {
        if (!active) return;
        setTickets(rows);
        setLoading(false);
        setError(null);
      },
      (err) => {
        if (!active) return;
        const code = err instanceof FirestoreDiagnosticError ? err.code : undefined;
        setError({
          ...(code ? { code } : {}),
          message:
            storageMode === 'preview'
              ? 'We could not read the local guest demo queue in this browser.'
              : 'We could not reach your alteration queue in Firestore. Your existing tickets are safe — retry loading to reconnect.',
        });
        setLoading(false);
      }
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [activeShopId, reloadNonce, storageMode]);

  const [guestImportOpen, setGuestImportOpen] = useState(false);
  const [guestInventory, setGuestInventory] = useState<GuestImportInventory>({
    eligible: [],
    excludedSamples: [],
    alreadyImported: [],
  });

  const refreshGuestInventory = useCallback(() => {
    if (!signedInUid) {
      setGuestInventory({ eligible: [], excludedSamples: [], alreadyImported: [] });
      return;
    }
    setGuestInventory(getGuestImportInventory(signedInUid));
  }, [signedInUid]);

  useEffect(() => {
    if (typeof window === 'undefined' || storageMode !== 'firebase' || !signedInUid) {
      return;
    }
    const openImport = () => {
      refreshGuestInventory();
      setGuestImportOpen(true);
    };
    const onOpenEvent = () => openImport();
    const onInventoryChanged = () => refreshGuestInventory();
    window.addEventListener('btc:open-guest-import', onOpenEvent);
    window.addEventListener('btc:guest-inventory-changed', onInventoryChanged);

    const params = new URLSearchParams(window.location.search);
    if (params.get('importGuest') === '1') {
      openImport();
      params.delete('importGuest');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }

    return () => {
      window.removeEventListener('btc:open-guest-import', onOpenEvent);
      window.removeEventListener('btc:guest-inventory-changed', onInventoryChanged);
    };
  }, [storageMode, signedInUid, refreshGuestInventory]);

  const [guestMove, setGuestMove] = useState<
    { state: 'moving'; count: number } | { state: 'done'; count: number } | { state: 'failed' } | null
  >(null);
  const migrationStarted = useRef(false);

  const runGuestMigration = useCallback(
    (shopId: string) => {
      const count = listGuestCreatedTickets(shopId).length;
      if (count === 0) return;
      setGuestMove({ state: 'moving', count });
      migrateGuestTicketsToShop(shopId)
        .then(({ moved, failed }) => {
          refreshGuestInventory();
          setGuestMove(failed > 0 ? { state: 'failed' } : { state: 'done', count: moved });
        })
        .catch(() => {
          refreshGuestInventory();
          setGuestMove({ state: 'failed' });
        });
    },
    [refreshGuestInventory]
  );

  useEffect(() => {
    if (
      storageMode !== 'firebase' ||
      !activeShopId ||
      firebaseUser?.uid !== activeShopId ||
      migrationStarted.current
    ) {
      return;
    }
    migrationStarted.current = true;
    runGuestMigration(activeShopId);
  }, [activeShopId, firebaseUser?.uid, storageMode, runGuestMigration]);

  const handleRetryLoad = () => {
    setError(null);
    setLoading(true);
    setReloadNonce((n) => n + 1);
  };

  if (!shop) return null;

  return (
    <>
      {guestMove && (
        <div
          role="status"
          className="mx-auto mt-4 flex max-w-6xl flex-wrap items-center justify-between gap-3 rounded-[10px] border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-stone-800"
        >
          <span>
            {guestMove.state === 'moving'
              ? t(
                  getPluralCategory(guestMove.count, locale) === 'one'
                    ? 'dashboard.guestMovingOne'
                    : 'dashboard.guestMovingOther',
                  { count: formatLocaleNumber(guestMove.count, locale) }
                )
              : guestMove.state === 'done'
                ? t(
                    getPluralCategory(guestMove.count, locale) === 'one'
                      ? 'dashboard.guestDoneOne'
                      : 'dashboard.guestDoneOther',
                    { count: formatLocaleNumber(guestMove.count, locale) }
                  )
                : t('dashboard.guestFailed')}
          </span>
          {guestMove.state === 'failed' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => runGuestMigration(shop.shopId)}
                className="fx-focus rounded-[8px] border border-stone-400 px-3 py-1 font-semibold hover:bg-white"
              >
                {t('common.tryAgain')}
              </button>
              <button
                type="button"
                onClick={() => {
                  refreshGuestInventory();
                  setGuestImportOpen(true);
                }}
                className="fx-focus rounded-[8px] border border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-3 py-1 font-semibold text-[var(--fx-ink)] hover:bg-white"
              >
                Review
              </button>
            </div>
          ) : guestMove.state === 'done' ? (
            <button
              type="button"
              onClick={() => setGuestMove(null)}
              className="fx-focus rounded-[8px] px-3 py-1 font-semibold hover:bg-white"
            >
              {t('common.dismiss')}
            </button>
          ) : null}
        </div>
      )}
      <DashboardView
        shop={shop}
        tickets={tickets}
        loading={loading}
        error={error}
        onRetryLoad={handleRetryLoad}
        isOnline={isOnline}
        isCloudMode={storageMode === 'firebase'}
        trustedOffline={trustedOffline}
        indexedDbSupported={idbSupported}
        offlineSnapshot={effectiveOfflineSnapshot}
        deleteError={deleteError}
        onDismissDeleteError={() => setDeleteError(null)}
        onDeleteTicket={(ticket) => {
          setDeleteError(null);
          deleteTicket(storageMode, shop.shopId, ticket.ticketId).catch((err: unknown) => {
            setDeleteError(
              err instanceof Error ? err.message : 'Could not delete this ticket.'
            );
          });
        }}
      />
      {storageMode === 'firebase' && signedInUid && (
        <GuestImportModal
          open={guestImportOpen}
          destinationUid={signedInUid}
          destinationEmail={firebaseUser?.email ?? null}
          shop={shop}
          inventory={guestInventory}
          getCurrentUid={() => firebaseUser?.uid ?? null}
          onInventoryChanged={refreshGuestInventory}
          onClose={() => setGuestImportOpen(false)}
        />
      )}
    </>
  );
}

export function DashboardClient() {
  return (
    <ProtectedWorkspaceShell>
      <DashboardInner />
    </ProtectedWorkspaceShell>
  );
}
