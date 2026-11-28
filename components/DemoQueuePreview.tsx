"use client";

// Demo-only queue view: shows the real Alteration queue screen with sample orders,
// so the after-sign-in page can be seen without connecting to the live shop data.
import React, { useState } from 'react';
import Link from 'next/link';

import { ArrowLeft, Sparkles } from 'lucide-react';
const beforeTheCutLogo = '/before-the-cut-logo.png';
import { DashboardView } from '@/components/DashboardClient';
import {
  FIXED_NOW,
  FIXTURE_FUTURE_READY,
  FIXTURE_READY_DUE_TODAY,
  FIXTURE_REVISED_AWAITING_REVIEW,
  SHOP_FIXTURE,
} from '@/test/dashboard-fixtures';
import type { TicketRecord } from '@/lib/types';

// A slightly richer shop than the test fixtures: two extra garments so the queue
// reads like a real counter with work in every state.
const SAMPLE_FUTURE: TicketRecord = {
  ...FIXTURE_FUTURE_READY,
  ticketId: 'demo-ticket-future',
  ticketNumber: 'BTC-0004',
  customerReference: 'Counter #7 · Kavitha',
  garment: 'Bridal lehenga skirt',
  latestInstructionSummary:
    'Bridal lehenga skirt · Adjust waist fit · 2 inch · Take in from left seam only',
  latestConfirmedInstruction:
    'Bridal lehenga skirt · Adjust waist fit · 2 inch · Take in from left seam only',
  latestFields: {
    ...FIXTURE_FUTURE_READY.latestFields,
    garment: 'Bridal lehenga skirt',
    alteration: 'Adjust waist fit',
    measurement: '2',
    unit: 'inch',
    method: 'Take in from left seam only',
  },
};

const SAMPLE_DRAFT: TicketRecord = {
  ...FIXTURE_READY_DUE_TODAY,
  ticketId: 'demo-ticket-draft',
  ticketNumber: 'BTC-0005',
  customerReference: 'Phone · Ramesh',
  garment: 'Groom sherwani lining',
  status: 'Draft',
  latestInstructionSummary:
    'Groom sherwani lining · Replace inner lining · New fabric · Hand finish edges',
  latestConfirmedInstruction: '',
  latestFields: {
    ...FIXTURE_READY_DUE_TODAY.latestFields,
    garment: 'Groom sherwani lining',
    alteration: 'Replace inner lining',
    measurement: '38',
    unit: 'inch',
    method: 'Hand finish edges',
  },
  latestRevisionNumber: 1,
  confirmedRevisionNumber: 0,
  pickupDeadline: '2026-11-30T09:00:00.000Z',
};

const DEMO_TICKETS: TicketRecord[] = [
  FIXTURE_REVISED_AWAITING_REVIEW,
  FIXTURE_READY_DUE_TODAY,
  SAMPLE_FUTURE,
  SAMPLE_DRAFT,
];

const DEMO_SHOP = {
  ...SHOP_FIXTURE,
  shopName: 'Meenakshi Tailors',
  shopCode: 'BTC-DEMO-0001',
  ownerName: 'Demo Owner',
};

function DemoWorkspaceHeader() {
  return (
    <header className="sticky top-0 z-30 w-full border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream)]/95 backdrop-blur-sm">
      <div className="mx-auto flex min-h-16 sm:min-h-[72px] max-w-[1440px] items-center justify-between gap-3 sm:gap-6 px-4 py-2.5 sm:px-8 lg:px-12">
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-5">
          <Link
            href="/"
            aria-label="Before the Cut — Home"
            className="fx-focus inline-flex shrink-0 items-center py-1 transition-opacity hover:opacity-85"
          >
            <img
              src={beforeTheCutLogo}
              alt="Before the Cut"
              referrerPolicy="no-referrer"
              className="h-8 sm:h-10 w-auto object-contain"
            />
          </Link>

          <span aria-hidden="true" className="h-7 w-px shrink-0 bg-[var(--fx-ink-line)]" />

          <div className="min-w-0 flex-1">
            <p className="text-[14px] sm:text-[15px] font-bold leading-snug tracking-[-0.01em] text-[var(--fx-ink)] break-words line-clamp-2">
              {DEMO_SHOP.shopName}
            </p>
            <p className="mt-0.5 font-mono text-[11px] sm:text-xs font-medium tabular-nums text-[var(--fx-ink-muted)] truncate">
              {DEMO_SHOP.shopCode}
            </p>
          </div>
        </div>

        <Link
          href="/"
          className="fx-focus inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-[8px] border border-[var(--fx-ink)]/30 bg-[var(--fx-cream-card)] px-3.5 py-2 text-sm font-semibold text-[var(--fx-ink)] whitespace-nowrap transition-colors duration-150 hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35"
        >
          <ArrowLeft className="h-4 w-4 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
          <span>Back to site</span>
        </Link>
      </div>
    </header>
  );
}

function DemoNotice() {
  return (
    <div className="border-b border-[var(--fx-ink-line)] bg-[var(--fx-lilac)]/45">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-2.5 gap-y-1 px-4 py-2.5 text-[13px] font-semibold text-[var(--fx-lilac-ink)] sm:px-8 lg:px-12">
        <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Sample screen — four demo orders, not a live shop.</span>
        <span className="font-medium text-[var(--fx-ink-muted)]">
          Real tickets open after{' '}
          <Link href="/sign-in" className="font-bold text-[var(--fx-lilac-ink)] underline underline-offset-4">
            Google sign-in
          </Link>
          .
        </span>
      </div>
    </div>
  );
}

export function DemoQueuePreview() {
  const [tickets, setTickets] = useState<TicketRecord[]>(DEMO_TICKETS);
  return (
    <div className="min-h-screen bg-[var(--fx-cream)]">
      <DemoNotice />
      <DemoWorkspaceHeader />
      <DashboardView
        shop={DEMO_SHOP}
        tickets={tickets}
        onDeleteTicket={(t) => setTickets((all) => all.filter((x) => x.ticketId !== t.ticketId))}
        loading={false}
        error={null}
        onRetryLoad={() => undefined}
        now={FIXED_NOW}
      />
    </div>
  );
}
