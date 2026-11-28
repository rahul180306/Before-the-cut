"use client";


import React from 'react';
import { ArrowRight, Clock, Mic } from 'lucide-react';
import { formatShopTimestamp } from '@/lib/types';
import {
  TicketFieldsEditor,
  type TicketFieldsEditorProps,
} from './TicketFieldsEditor';

interface ManualEntryStageProps
  extends Omit<TicketFieldsEditorProps, 'idPrefix' | 'focusField'> {
  capturedAt: string;
  turnsCount: number;
  onGoToReview: () => void;
  onBackToVoice: () => void;
}

export function ManualEntryStage({
  capturedAt,
  turnsCount,
  onGoToReview,
  onBackToVoice,
  ...fieldProps
}: ManualEntryStageProps) {
  const filledRequiredCount = [
    fieldProps.garment.trim(),
    fieldProps.alteration.trim(),
    fieldProps.amount.trim(),
    fieldProps.method.trim(),
  ].filter(Boolean).length;

  const missingLabels: string[] = [];
  if (!fieldProps.garment.trim()) missingLabels.push('Garment');
  if (!fieldProps.alteration.trim()) missingLabels.push('Alteration');
  if (!fieldProps.amount.trim()) missingLabels.push('Amount');
  if (!fieldProps.method.trim()) missingLabels.push('Method');

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
      {/* Scrollable manual form area */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 pb-10 scroll-pb-24 sm:px-8 sm:py-6 lg:px-12">
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] px-3.5 py-2.5 text-xs sm:text-sm">
            <div className="flex items-center gap-2 font-semibold text-[var(--fx-ink)]">
              <Clock className="h-4 w-4 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
              <span>Captured:</span>
              <span className="tabular-nums font-bold">
                {formatShopTimestamp(capturedAt, fieldProps.timezone)}
              </span>
            </div>

            {turnsCount > 0 ? (
              <button
                type="button"
                onClick={onBackToVoice}
                className="fx-focus inline-flex items-center gap-1.5 text-xs font-bold text-[var(--fx-ink)] underline underline-offset-4 hover:text-[var(--fx-ink-muted)]"
              >
                <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {turnsCount} {turnsCount === 1 ? 'voice turn' : 'voice turns'} preserved
                </span>
              </button>
            ) : (
              <span className="text-xs text-[var(--fx-ink-muted)]">
                Stored separately from pickup deadline
              </span>
            )}
          </div>

          <TicketFieldsEditor idPrefix="manual" {...fieldProps} />
        </div>
      </div>

      {/* Fixed bottom action bar */}
      <div className="shrink-0 border-t border-[var(--fx-ink-line)] bg-[var(--fx-cream)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8 lg:px-12">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <p className="text-xs sm:text-sm font-semibold text-[var(--fx-ink-muted)] truncate">
            {filledRequiredCount === 4 ? (
              <span className="text-[#18381D] font-bold">4/4 required fields ready</span>
            ) : (
              <span>
                <span className="tabular-nums font-bold text-[var(--fx-ink)]">
                  {filledRequiredCount}/4
                </span>{' '}
                required · Missing {missingLabels.join(', ')}
              </span>
            )}
          </p>

          <button
            type="button"
            onClick={onGoToReview}
            className="fx-focus inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm sm:text-[15px] font-bold text-[var(--fx-cream)] whitespace-nowrap transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] active:translate-y-0"
          >
            <span>Review ticket</span>
            <ArrowRight className="h-4 w-4 text-[var(--fx-gold)]" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
