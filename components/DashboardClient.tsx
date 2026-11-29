"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  RotateCcw,
  Scissors,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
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
import { ProtectedWorkspaceShell } from './ProtectedWorkspaceShell';
import {
  deleteTicket,
  listGuestCreatedTickets,
  migrateGuestTicketsToShop,
  subscribeTickets,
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
  formatPickupDeadlineDisplay,
  formatShopTimestamp,
  type ShopProfile,
  type TicketRecord,
  type TicketStatus,
} from '@/lib/types';

const stitchArt = '/assets/steps/stitch.png';

const STATUS_SELECT_OPTIONS: Array<{ value: DashboardQueueFilter; label: string }> = [
  { value: 'All', label: 'All statuses' },
  { value: 'Awaiting confirmation', label: 'Needs review (Awaiting confirmation)' },
  { value: 'Due today', label: 'Due today' },
  { value: 'Ready for work', label: 'Ready for work' },
  { value: 'Draft', label: 'Draft' },
  { value: 'Completed', label: 'Completed' },
  { value: 'Cancelled', label: 'Cancelled' },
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
}

export function DashboardView({
  shop,
  tickets,
  loading,
  error,
  onRetryLoad,
  now,
  onDeleteTicket,
}: DashboardViewProps) {
  const router = useRouter();

  const [searchQuery, setSearchQuery] = useState('');
  const [queueFilter, setQueueFilter] = useState<DashboardQueueFilter>('All');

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
      label: 'Needs review',
      detail: 'Awaiting confirmation',
      count: summary.needsReview,
      activeClass: 'border-[var(--fx-ink)] bg-[var(--fx-lilac)] text-[var(--fx-lilac-ink)] fx-editorial-shadow-xs',
      idleAccentClass:
        summary.needsReview > 0
          ? 'border-[var(--fx-ink)]/35 bg-[var(--fx-lilac)]/45 hover:border-[var(--fx-ink)]'
          : 'border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] hover:border-[var(--fx-ink)]/50',
    },
    {
      key: 'Due today',
      label: 'Due today',
      detail: 'Unfinished · shop local date',
      count: summary.dueToday,
      activeClass: 'border-[var(--fx-ink)] bg-[var(--fx-gold)]/45 text-[var(--fx-ink)] fx-editorial-shadow-xs',
      idleAccentClass:
        summary.dueToday > 0
          ? 'border-[var(--fx-ink)]/35 bg-[var(--fx-gold)]/20 hover:border-[var(--fx-ink)]'
          : 'border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] hover:border-[var(--fx-ink)]/50',
    },
    {
      key: 'Ready for work',
      label: 'Ready for work',
      detail: 'Confirmed for cutting',
      count: summary.readyForWork,
      activeClass: 'border-[var(--fx-ink)] bg-[var(--fx-ink)] text-[var(--fx-cream)] fx-editorial-shadow-xs',
      idleAccentClass:
        'border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] hover:border-[var(--fx-ink)]/50',
    },
    {
      key: 'Completed',
      label: 'Completed',
      detail: 'Finished orders',
      count: summary.completed,
      activeClass: 'border-[var(--fx-ink)] bg-[#ECE8DD] text-[var(--fx-ink)] fx-editorial-shadow-xs',
      idleAccentClass:
        'border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] hover:border-[var(--fx-ink)]/50',
    },
  ];

  const askDelete = (ticket: TicketRecord) => {
    if (!onDeleteTicket) return;
    if (window.confirm(`Delete ticket ${ticket.ticketNumber}? This can't be undone.`)) {
      onDeleteTicket(ticket);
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
      <div className="mx-auto max-w-[1440px] px-4 py-7 pb-14 sm:px-8 sm:py-10 lg:px-12">
        {/* Page heading row — single New ticket CTA appears here ONLY when tickets exist */}
        <div className="flex flex-col gap-4 border-b border-[var(--fx-ink-line)] pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 space-y-1">
            <h1 className="text-[28px] sm:text-[34px] font-extrabold tracking-[-0.03em] leading-[1.08] text-[var(--fx-ink)] text-balance">
              Alteration queue
            </h1>
            <p className="text-sm sm:text-[15px] leading-relaxed text-[var(--fx-ink-muted)]">
              {loading
                ? 'Loading live counter queue…'
                : error
                  ? 'Queue temporarily unavailable.'
                  : !hasTickets
                    ? 'Ready for your first customer instruction.'
                    : summary.needsReview > 0
                      ? `${summary.needsReview} ${summary.needsReview === 1 ? 'ticket needs' : 'tickets need'} review before cutting · ${summary.total} total`
                      : `${summary.total} ${summary.total === 1 ? 'ticket' : 'tickets'} in your shop queue`}
            </p>
            {!loading && !error && latestChange && (
              <VoiceNoteBubble
                label={latestChange.ticketNumber}
                text={latestChange.latestFields.method || latestChange.latestInstructionSummary}
                time={formatShopTimestamp(latestChange.instructionAt, shop.timezone)}
              />
            )}
          </div>

          {!loading && !error && hasTickets && (
            <Link
              href="/tickets/new"
              className="fx-focus inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm sm:text-[15px] font-bold text-[var(--fx-cream)] whitespace-nowrap shrink-0 transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] active:translate-y-0"
            >
              <TailorShears className="h-4 w-10 text-[var(--fx-gold)]" />
              <span>New ticket</span>
            </Link>
          )}
        </div>

        {/* Loading state */}
        {loading && (
          <div
            role="status"
            aria-live="polite"
            className="mt-7 space-y-4"
          >
            <p className="sr-only">Loading tickets for {shop.shopName}</p>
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

        {/* Load failure state — visibly distinct from an empty shop */}
        {!loading && error && (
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
                    Could not load your tickets
                  </h2>
                  <p className="max-w-xl text-sm leading-relaxed text-[var(--fx-ink-muted)]">
                    {error.message}
                  </p>
                  {error.code && (
                    <p className="font-mono text-xs font-medium text-red-900/80">
                      Diagnostic code: {error.code}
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
                <span>Retry loading tickets</span>
              </button>
            </div>
          </div>
        )}

        {/* Genuinely empty first-use shop state — single New ticket CTA inside empty card */}
        {!loading && !error && !hasTickets && (
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: EASE_SETTLE }}
            aria-label="Empty ticket queue"
            className="mt-8 rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-6 py-12 sm:px-10 sm:py-14 text-center fx-editorial-shadow-sm"
          >
            <img src={stitchArt} alt="" aria-hidden="true" width={220} height={220} className="mx-auto h-44 w-auto object-contain sm:h-52" />
            <h2 className="mt-4 text-xl sm:text-2xl font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]">
              Bench is clear — no orders waiting
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm sm:text-[15px] leading-relaxed text-[var(--fx-ink-muted)]">
              Create your first ticket to save a customer&apos;s alteration instructions.
            </p>
            <div className="mt-6">
              <Link
                href="/tickets/new"
                className="fx-focus inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-6 py-3 text-[15px] font-bold text-[var(--fx-cream)] whitespace-nowrap transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] active:translate-y-0"
              >
                <TailorShears className="h-4 w-10 text-[var(--fx-gold)]" />
                <span>New ticket</span>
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
                        {active ? 'Active filter' : 'Filter'}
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
                  placeholder="Search ticket #, garment, customer, or instruction"
                  aria-label="Search tickets"
                  className="fx-focus min-h-[44px] w-full rounded-[8px] border border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] py-2.5 pl-10 pr-4 text-sm font-medium text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/75 transition-colors duration-150 focus:border-[var(--fx-ink)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <label htmlFor="dashboard-status-filter" className="sr-only">
                  Filter queue by status
                </label>
                <select
                  id="dashboard-status-filter"
                  value={queueFilter}
                  onChange={(e) => setQueueFilter(e.target.value as DashboardQueueFilter)}
                  className="fx-focus min-h-[44px] flex-1 sm:flex-none rounded-[8px] border border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] px-3.5 py-2 text-sm font-semibold text-[var(--fx-ink)] transition-colors duration-150 focus:border-[var(--fx-ink)]"
                >
                  {STATUS_SELECT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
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
                    <span>Clear filters</span>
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
                  Showing {filteredTickets.length} of {tickets.length} tickets
                  {queueFilter !== 'All' ? ` · Filter: ${queueFilter === 'Awaiting confirmation' ? 'Needs review (Awaiting confirmation)' : queueFilter}` : ''}
                  {searchQuery.trim() ? ` · Search: “${searchQuery.trim()}”` : ''}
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
                    No matching tickets
                  </h2>
                  <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--fx-ink-muted)]">
                    No tickets match the current search or status filter. Clear filters to return to the full shop queue.
                  </p>
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="fx-focus mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream)] px-5 py-2.5 text-sm font-bold text-[var(--fx-ink)] whitespace-nowrap transition-colors duration-150 hover:bg-[var(--fx-lilac)]/45"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    <span>Clear filters</span>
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
                          <th className="py-3.5 pl-5 pr-3 w-[11%]">Ticket</th>
                          <th className="py-3.5 px-3 w-[14%]">Garment</th>
                          <th className="py-3.5 px-3 w-[24%]">Latest instruction</th>
                          <th className="py-3.5 px-3 w-[15%]">Schedule</th>
                          <th className="py-3.5 px-3 w-[14%]">Status</th>
                          <th className="py-3.5 pl-3 pr-5 text-right w-[22%]">Next action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--fx-ink-line)] text-sm">
                        {filteredTickets.map((ticket) => {
                          const referenceLabel =
                            ticket.customerReference || ticket.customerName || 'Walk-in';
                          const deadline = getTicketDeadlineMeta(ticket, shop.timezone, effectiveNow);
                          const action = getTicketActionMeta(ticket);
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
                                  {action.revisionLabel}
                                </p>
                              </td>

                              {/* Garment + reference */}
                              <td className="py-4 px-3 align-top">
                                <p className="font-bold text-[var(--fx-ink)] break-words">
                                  {ticket.garment || 'Garment pending'}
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
                                      Updated instruction — review before cutting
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
                                      Instruction received
                                    </span>
                                    <span className="font-semibold text-[var(--fx-ink)]">
                                      {formatShopTimestamp(ticket.instructionAt, shop.timezone)}
                                    </span>
                                  </div>

                                  <div>
                                    <span className="block text-[11px] font-medium text-[var(--fx-ink-muted)]">
                                      Pickup due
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
                                        {deadline.urgencyLabel ? `${deadline.urgencyLabel} · ` : ''}
                                        {formatPickupDeadlineDisplay(ticket.pickupDeadline, shop.timezone)}
                                      </span>
                                    ) : (
                                      <span className="text-[var(--fx-ink-muted)]">Not set</span>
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
                                  {ticket.status}
                                </span>
                              </td>

                              {/* Next Action */}
                              <td className="py-4 pl-3 pr-5 align-top text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  {onDeleteTicket && (
                                    <button
                                      type="button"
                                      aria-label={`Delete ticket ${ticket.ticketNumber}`}
                                      title={`Delete ticket ${ticket.ticketNumber}`}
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
                                  <span>{action.label}</span>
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
                        ticket.customerReference || ticket.customerName || 'Walk-in';
                      const deadline = getTicketDeadlineMeta(ticket, shop.timezone, effectiveNow);
                      const action = getTicketActionMeta(ticket);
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
                                  {action.revisionLabel}
                                </span>
                              </div>

                              <span
                                className={`shrink-0 rounded-[6px] border px-2.5 py-0.5 text-[11px] font-bold ${statusSurfaceClass(
                                  ticket.status
                                )}`}
                              >
                                {ticket.status}
                              </span>
                            </div>

                            {/* Garment & customer reference */}
                            <div className="mt-2.5">
                              <h2 className="text-base font-extrabold leading-snug text-[var(--fx-ink)] break-words">
                                {ticket.garment || 'Garment pending'}
                              </h2>
                              <p className="text-xs font-medium text-[var(--fx-ink-muted)] break-words">
                                {referenceLabel}
                              </p>
                            </div>

                            {/* Current instruction */}
                            <div className="mt-3 border-t border-[var(--fx-ink-line)] pt-3">
                              <p className="text-xs font-semibold text-[var(--fx-ink-muted)]">
                                Latest instruction
                              </p>
                              <p className="mt-1 text-sm font-semibold leading-snug text-[var(--fx-ink)] break-words">
                                {ticket.latestInstructionSummary}
                              </p>
                            </div>

                            {/* Separate Instruction received & Pickup due */}
                            <div className="mt-3 grid grid-cols-1 gap-2 border-t border-[var(--fx-ink-line)] pt-3 text-xs tabular-nums">
                              <div className="flex flex-wrap items-baseline justify-between gap-1">
                                <span className="font-medium text-[var(--fx-ink-muted)]">
                                  Instruction received
                                </span>
                                <span className="font-semibold text-[var(--fx-ink)]">
                                  {formatShopTimestamp(ticket.instructionAt, shop.timezone)}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-baseline justify-between gap-1">
                                <span className="font-medium text-[var(--fx-ink-muted)]">
                                  Pickup due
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
                                    {deadline.urgencyLabel ? `${deadline.urgencyLabel} · ` : ''}
                                    {formatPickupDeadlineDisplay(ticket.pickupDeadline, shop.timezone)}
                                  </span>
                                ) : (
                                  <span className="text-[var(--fx-ink-muted)]">Not set</span>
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
                              <span>{action.label}</span>
                              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                            </Link>
                            {onDeleteTicket && (
                              <button
                                type="button"
                                aria-label={`Delete ticket ${ticket.ticketNumber}`}
                                onClick={() => askDelete(ticket)}
                                className="fx-focus mx-auto mt-2 flex w-fit min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] px-3 py-1.5 text-xs font-semibold text-[var(--fx-ink-muted)] transition-colors duration-150 hover:border-red-800/50 hover:bg-red-50 hover:text-red-800"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                                <span>Delete ticket</span>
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
    </MotionConfig>
  );
}

function DashboardInner() {
  const { shop, storageMode, firebaseUser } = useAuth();

  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const activeShopId = shop?.shopId ?? null;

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

  const [guestMove, setGuestMove] = useState<
    { state: 'moving'; count: number } | { state: 'done'; count: number } | { state: 'failed' } | null
  >(null);
  const migrationStarted = useRef(false);

  const runGuestMigration = useCallback(
    (shopId: string) => {
      const count = listGuestCreatedTickets().length;
      if (count === 0) return;
      setGuestMove({ state: 'moving', count });
      migrateGuestTicketsToShop(shopId)
        .then(({ moved, failed }) =>
          setGuestMove(failed > 0 ? { state: 'failed' } : { state: 'done', count: moved })
        )
        .catch(() => setGuestMove({ state: 'failed' }));
    },
    []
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
              ? `Moving ${guestMove.count} guest ticket${guestMove.count === 1 ? '' : 's'} to your shop…`
              : guestMove.state === 'done'
                ? `${guestMove.count} guest ticket${guestMove.count === 1 ? '' : 's'} added to your shop.`
                : 'Some guest tickets could not be moved yet. They are still saved in this browser.'}
          </span>
          {guestMove.state === 'failed' ? (
            <button
              type="button"
              onClick={() => runGuestMigration(shop.shopId)}
              className="fx-focus rounded-[8px] border border-stone-400 px-3 py-1 font-semibold hover:bg-white"
            >
              Try again
            </button>
          ) : guestMove.state === 'done' ? (
            <button
              type="button"
              onClick={() => setGuestMove(null)}
              className="fx-focus rounded-[8px] px-3 py-1 font-semibold hover:bg-white"
            >
              Dismiss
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
      onDeleteTicket={(ticket) => {
        deleteTicket(storageMode, shop.shopId, ticket.ticketId).catch((err: unknown) => {
          window.alert(err instanceof Error ? err.message : 'Could not delete this ticket.');
        });
      }}
    />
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
