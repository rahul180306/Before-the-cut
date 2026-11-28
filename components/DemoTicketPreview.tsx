"use client";

// Demo-only order ticket: the real ticket screen with a sample order,
// so it can be seen without Google sign-in. Nothing here is saved.
import React, { useState } from 'react';
import Link from 'next/link';

import { ArrowLeft, Sparkles } from 'lucide-react';
import {
  TicketDetailView,
  type CorrectionFormValues,
  type TicketActionBusy,
} from '@/components/TicketDetailClient';
import { FIXTURE_REVISED_AWAITING_REVIEW, SHOP_FIXTURE } from '@/test/dashboard-fixtures';
import type { TicketDetail } from '@/lib/types';

const T = FIXTURE_REVISED_AWAITING_REVIEW;

const SAMPLE_DETAIL: TicketDetail = {
  ticket: T,
  turns: [],
  revisions: [
    {
      revisionId: 'demo-rev-2',
      revisionNumber: 2,
      ticketId: T.ticketId,
      shopId: T.shopId,
      spokenLanguage: 'ta',
      translatedLanguage: 'en',
      originalTranscript: '',
      translatedText: T.latestInstructionSummary,
      instructionSummary: T.latestInstructionSummary,
      fields: T.latestFields,
      changes: [
        { field: 'measurement', label: 'Amount', before: '1/2 inch', after: '1/4 inch' },
        { field: 'method', label: 'Method', before: 'Cut and hem', after: 'Fold only, do not cut' },
      ],
      missingFields: [],
      instructionAt: '2026-11-27T04:15:00.000Z',
      status: 'Awaiting confirmation',
      createdAt: '2026-11-27T04:15:00.000Z',
    },
    {
      revisionId: 'demo-rev-1',
      revisionNumber: 1,
      ticketId: T.ticketId,
      shopId: T.shopId,
      spokenLanguage: 'en',
      translatedLanguage: 'en',
      originalTranscript: '',
      translatedText: 'Silk saree blouse · Shorten sleeves · 1/2 inch · Cut and hem',
      instructionSummary: 'Silk saree blouse · Shorten sleeves · 1/2 inch · Cut and hem',
      fields: { ...T.latestFields, measurement: '1/2', method: 'Cut and hem' },
      changes: [],
      missingFields: [],
      instructionAt: '2026-11-27T03:30:00.000Z',
      status: 'Superseded',
      createdAt: '2026-11-27T03:30:00.000Z',
    },
  ],
};

export function DemoTicketPreview() {
  const [detail, setDetail] = useState<TicketDetail>(SAMPLE_DETAIL);
  const [busy] = useState<TicketActionBusy>(null);
  const [correcting, setCorrecting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const f = T.latestFields;
  const [form, setForm] = useState<CorrectionFormValues>({
    garment: f.garment, alteration: f.alteration, amount: f.measurement, unit: f.unit,
    method: f.method, pickup: '', notes: '',
  });

  return (
    <div className="min-h-screen bg-[var(--fx-cream)]">
      <div className="border-b border-[var(--fx-ink-line)] bg-[var(--fx-lilac)]/45">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[13px] font-semibold text-[var(--fx-lilac-ink)] sm:px-8 lg:px-12">
          <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Sample order ticket — nothing here is saved.</span>
          <Link href="/preview-queue" className="inline-flex items-center gap-1 font-bold underline underline-offset-4">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Sample queue
          </Link>
        </div>
      </div>
      <TicketDetailView
        shop={SHOP_FIXTURE}
        detail={detail}
        actionBusy={busy}
        staleConflictMessage={null}
        actionError={null}
        actionSuccess={message}
        correcting={correcting}
        form={form}
        onFormChange={(p) => setForm((prev) => ({ ...prev, ...p }))}
        onToggleCorrecting={() => setCorrecting((c) => !c)}
        onCancelCorrecting={() => setCorrecting(false)}
        onRefresh={() => setDetail(SAMPLE_DETAIL)}
        onConfirm={() => {
          setDetail((d) => ({
            ...d,
            ticket: { ...d.ticket, status: 'Ready for work', confirmedRevisionNumber: d.ticket.latestRevisionNumber },
            revisions: d.revisions.map((r, i) => (i === 0 ? { ...r, status: 'Confirmed' as const } : r)),
          }));
          setMessage('Confirmed Revision #2. Ticket is now Ready for work. (Sample only)');
        }}
        onSaveCorrection={(e: React.FormEvent) => {
          e.preventDefault();
          setCorrecting(false);
          setMessage('Sample screen — corrections are not saved here.');
        }}
        onMarkCompleted={() => {
          setDetail((d) => ({ ...d, ticket: { ...d.ticket, status: 'Completed' } }));
          setMessage('Ticket marked completed. (Sample only)');
        }}
        onReopen={() => {
          setDetail((d) => ({ ...d, ticket: { ...d.ticket, status: 'Ready for work' } }));
          setMessage('Ticket reopened — back in Ready for work. (Sample only)');
        }}
        onDelete={() => {
          if (window.confirm(`Delete ticket ${detail.ticket.ticketNumber}? This can't be undone.`)) {
            setMessage('Sample screen — tickets are not deleted here.');
          }
        }}
      />
    </div>
  );
}
