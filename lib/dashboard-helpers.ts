import type { TicketRecord, TicketStatus } from './types';

export type DashboardQueueFilter = 'All' | 'Due today' | TicketStatus;

export interface DashboardSummaryCounts {
  total: number;
  needsReview: number;
  dueToday: number;
  readyForWork: number;
  draft: number;
  completed: number;
  cancelled: number;
}

export interface TicketDeadlineMeta {
  hasPickup: boolean;
  isDueToday: boolean;
  isOverdue: boolean;
  urgencyLabel: 'Due today' | 'Past due' | null;
}

export interface TicketActionMeta {
  label: 'Review change' | 'Review & confirm' | 'Open ticket';
  isChangedAwaitingReview: boolean;
  revisionLabel: string;
  href: string;
}

/**
 * Formats an instant to YYYY-MM-DD in the given IANA timezone (e.g. Asia/Kolkata).
 * Returns null if the input date is invalid.
 */
export function toShopDateKey(dateInput: string | Date | undefined, timezone?: string): string | null {
  if (!dateInput) return null;
  const date = typeof dateInput === 'string' ? new Date(dateInput.trim()) : dateInput;
  if (Number.isNaN(date.getTime())) return null;

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback to UTC date if timezone string is unrecognized
  }
  return date.toISOString().slice(0, 10);
}

/**
 * True when an unfinished ticket's pickup deadline falls on the shop's current local date.
 */
export function isPickupDueToday(
  pickupDeadline: string | undefined,
  timezone?: string,
  now: Date = new Date()
): boolean {
  if (!pickupDeadline || !pickupDeadline.trim()) return false;
  const deadlineKey = toShopDateKey(pickupDeadline, timezone);
  const todayKey = toShopDateKey(now, timezone);
  if (!deadlineKey || !todayKey) return false;
  return deadlineKey === todayKey;
}

/**
 * True when an unfinished ticket's pickup deadline is on an earlier local date than the shop's today.
 */
export function isPickupOverdue(
  pickupDeadline: string | undefined,
  timezone?: string,
  now: Date = new Date()
): boolean {
  if (!pickupDeadline || !pickupDeadline.trim()) return false;
  const deadlineKey = toShopDateKey(pickupDeadline, timezone);
  const todayKey = toShopDateKey(now, timezone);
  if (!deadlineKey || !todayKey) return false;
  return deadlineKey < todayKey;
}

export function getTicketDeadlineMeta(
  ticket: Pick<TicketRecord, 'pickupDeadline' | 'status'>,
  timezone?: string,
  now: Date = new Date()
): TicketDeadlineMeta {
  const hasPickup = Boolean(ticket.pickupDeadline && ticket.pickupDeadline.trim());
  if (!hasPickup || ticket.status === 'Completed' || ticket.status === 'Cancelled') {
    return {
      hasPickup,
      isDueToday: false,
      isOverdue: false,
      urgencyLabel: null,
    };
  }
  const dueToday = isPickupDueToday(ticket.pickupDeadline, timezone, now);
  const overdue = !dueToday && isPickupOverdue(ticket.pickupDeadline, timezone, now);
  return {
    hasPickup,
    isDueToday: dueToday,
    isOverdue: overdue,
    urgencyLabel: dueToday ? 'Due today' : overdue ? 'Past due' : null,
  };
}

export function computeDashboardSummary(
  tickets: TicketRecord[],
  timezone?: string,
  now: Date = new Date()
): DashboardSummaryCounts {
  let total = 0;
  let needsReview = 0;
  let dueToday = 0;
  let readyForWork = 0;
  let draft = 0;
  let completed = 0;
  let cancelled = 0;

  for (const ticket of tickets) {
    if (ticket.status === 'Cancelled') {
      cancelled += 1;
      continue;
    }

    total += 1;

    if (ticket.status === 'Awaiting confirmation') {
      needsReview += 1;
    } else if (ticket.status === 'Ready for work') {
      readyForWork += 1;
    } else if (ticket.status === 'Draft') {
      draft += 1;
    } else if (ticket.status === 'Completed') {
      completed += 1;
    }

    if (ticket.status !== 'Completed' && isPickupDueToday(ticket.pickupDeadline, timezone, now)) {
      dueToday += 1;
    }
  }

  return {
    total,
    needsReview,
    dueToday,
    readyForWork,
    draft,
    completed,
    cancelled,
  };
}

export function filterDashboardTickets(
  tickets: TicketRecord[],
  queueFilter: DashboardQueueFilter,
  searchQuery: string,
  timezone?: string,
  now: Date = new Date()
): TicketRecord[] {
  const q = searchQuery.trim().toLowerCase();

  return tickets.filter((ticket) => {
    if (queueFilter === 'All') {
      if (ticket.status === 'Cancelled') {
        return false;
      }
    } else if (queueFilter === 'Due today') {
      if (
        ticket.status === 'Completed' ||
        ticket.status === 'Cancelled' ||
        !isPickupDueToday(ticket.pickupDeadline, timezone, now)
      ) {
        return false;
      }
    } else if (ticket.status !== queueFilter) {
      return false;
    }

    if (!q) return true;

    return (
      ticket.ticketNumber.toLowerCase().includes(q) ||
      ticket.customerName.toLowerCase().includes(q) ||
      ticket.customerReference.toLowerCase().includes(q) ||
      ticket.garment.toLowerCase().includes(q) ||
      ticket.latestInstructionSummary.toLowerCase().includes(q) ||
      ticket.latestConfirmedInstruction.toLowerCase().includes(q)
    );
  });
}

export function getTicketActionMeta(
  ticket: Pick<TicketRecord, 'ticketId' | 'status' | 'latestRevisionNumber'>
): TicketActionMeta {
  const href = `/tickets/${ticket.ticketId}`;
  const rev = ticket.latestRevisionNumber || 1;
  const isChangedAwaitingReview = ticket.status === 'Awaiting confirmation' && rev > 1;

  if (ticket.status === 'Cancelled') {
    return {
      label: 'Open ticket',
      isChangedAwaitingReview: false,
      revisionLabel: `Cancelled · Rev ${rev}`,
      href,
    };
  }

  if (isChangedAwaitingReview) {
    return {
      label: 'Review change',
      isChangedAwaitingReview: true,
      revisionLabel: `Changed · Rev ${rev}`,
      href,
    };
  }

  if (ticket.status === 'Awaiting confirmation') {
    return {
      label: 'Review & confirm',
      isChangedAwaitingReview: false,
      revisionLabel: `Rev ${rev}`,
      href,
    };
  }

  return {
    label: 'Open ticket',
    isChangedAwaitingReview: false,
    revisionLabel: `Rev ${rev}`,
    href,
  };
}
