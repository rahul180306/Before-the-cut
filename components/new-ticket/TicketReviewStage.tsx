"use client";


import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Clock,
  Languages,
  Loader2,
  Pencil,
  RotateCcw,
  Save,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { formatShopTimestamp } from '@/lib/types';
import {
  formatSpeakerLabel,
  getLanguageDisplayLabel,
  isExtractedVoiceDraft,
  MAX_TRANSCRIPT_CHARS,
  type CriticalConflict,
  type CriticalConflictOption,
  type DraftConversationTurn,
  type MergeFieldKey,
} from '@/lib/voice-intake';
import {
  TicketFieldsEditor,
  type TicketFieldsEditorProps,
} from './TicketFieldsEditor';
import type { DraftSyncStatus } from './VoiceCaptureStage';

interface TicketReviewStageProps
  extends Omit<TicketFieldsEditorProps, 'idPrefix' | 'focusField'> {
  capturedAt: string;
  previewSummary: string;
  resolvedUnit: string;
  turns: DraftConversationTurn[];
  draftSyncStatus: DraftSyncStatus;
  combinedTranscriptLength: number;
  criticalConflicts: CriticalConflict[];
  onSelectConflictOption: (
    conflict: CriticalConflict,
    option: CriticalConflictOption
  ) => void;
  onAcknowledgeConflict: (conflictId: string) => void;
  onApplyCustomerReference: (value: string) => void;
  onRetrySync: () => void;
  submitting: 'awaiting' | 'confirm' | null;
  saveError: string | null;
  onSave: (modeAction: 'awaiting' | 'confirm') => void;
}

const MISSING_FIELD_LABELS: Record<string, string> = {
  garment: 'Requested garment',
  alteration: 'Alteration',
  measurement: 'Amount / measurement',
  method: 'Method / finish',
};

export function TicketReviewStage({
  capturedAt,
  previewSummary,
  resolvedUnit,
  turns,
  draftSyncStatus,
  combinedTranscriptLength,
  criticalConflicts,
  onSelectConflictOption,
  onAcknowledgeConflict,
  onApplyCustomerReference,
  onRetrySync,
  submitting,
  saveError,
  onSave,
  ...fieldProps
}: TicketReviewStageProps) {
  const [focusField, setFocusField] = useState<{
    field: MergeFieldKey;
    nonce: number;
  } | null>(null);
  const [conversationOpen, setConversationOpen] = useState(false);
  const [appliedCustomerNote, setAppliedCustomerNote] = useState<string | null>(null);

  const validExtracted = isExtractedVoiceDraft(fieldProps.extracted)
    ? fieldProps.extracted
    : null;
  const optionalCustomer = validExtracted?.optionalCustomerMention;
  const optionalName =
    typeof optionalCustomer?.name === 'string' ? optionalCustomer.name : '';
  const optionalOrderRef =
    typeof optionalCustomer?.orderReference === 'string'
      ? optionalCustomer.orderReference
      : '';
  const optionalPhone =
    typeof optionalCustomer?.phone === 'string' ? optionalCustomer.phone : '';
  const hasOptionalMention = Boolean(optionalName || optionalOrderRef || optionalPhone);

  const missingFields = Array.isArray(validExtracted?.missingFields)
    ? validExtracted.missingFields
    : [];
  const ambiguities = Array.isArray(validExtracted?.ambiguities)
    ? validExtracted.ambiguities
    : [];

  const isChecking = draftSyncStatus === 'checking';
  const hasUnresolvedConflicts = criticalConflicts.length > 0;
  const isConfirmBlocked = isChecking || hasUnresolvedConflicts;
  const exceedsLimit = combinedTranscriptLength > MAX_TRANSCRIPT_CHARS;

  const confirmBlockReason = isChecking
    ? 'Checking latest turns… Confirm and save unlocks once the check finishes.'
    : hasUnresolvedConflicts
      ? `Resolve ${criticalConflicts.length} ${
          criticalConflicts.length === 1 ? 'conflict' : 'conflicts'
        } above before confirming. Save as awaiting stays available.`
      : null;

  const handleEditConflictField = (field: MergeFieldKey | 'instruction') => {
    const targetField: MergeFieldKey = field === 'instruction' ? 'method' : field;
    setFocusField((prev) => ({
      field: targetField,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  };

  const handleUseOptionalCustomer = (label: string, value: string) => {
    onApplyCustomerReference(value);
    setAppliedCustomerNote(`Added "${value}" (${label}) to Customer reference.`);
  };

  const primaryMeasurementDisplay = fieldProps.amount.trim()
    ? `${fieldProps.amount.trim()}${resolvedUnit ? ` ${resolvedUnit}` : ''}`
    : '';

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
      {/* Scrollable Review content */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 pb-10 scroll-pb-24 sm:px-8 sm:py-6 lg:px-12">
        <div className="mx-auto max-w-4xl space-y-5">
          {/* 1. Latest-turns sync status */}
          {isChecking && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-3 rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)]/55 px-4 py-3 text-xs sm:text-sm font-bold text-[var(--fx-lilac-ink)]"
            >
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              <span>
                Checking latest turns against ticket details… Confirm and save will unlock once finished.
              </span>
            </div>
          )}

          {/* 2. Over-2,000-char or failed-check manual review notice (never silently truncated) */}
          {(draftSyncStatus === 'needs-manual-review' || exceedsLimit) && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-[10px] border-[1.5px] border-amber-700 bg-amber-50 px-4 py-3 text-xs sm:text-sm font-semibold text-amber-950"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-800" aria-hidden="true" />
              <span>
                Combined conversation is {combinedTranscriptLength.toLocaleString()} characters
                (over the {MAX_TRANSCRIPT_CHARS.toLocaleString()}-character automatic extraction
                limit). Nothing was truncated — all {turns.length} turns remain below, and this
                draft requires manual review before confirming.
              </span>
            </div>
          )}

          {draftSyncStatus === 'error' && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border-[1.5px] border-amber-700 bg-amber-50 px-4 py-3 text-xs sm:text-sm font-semibold text-amber-950"
            >
              <span>
                Could not finish checking the latest turns automatically. Review the fields below manually or retry the check.
              </span>
              <button
                type="button"
                onClick={onRetrySync}
                className="fx-focus inline-flex min-h-[38px] items-center gap-1.5 rounded-[8px] border border-amber-800 bg-white px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry check</span>
              </button>
            </div>
          )}

          {/* 3. Unresolved critical conflicts with source turns (blocks Confirm and save) */}
          {hasUnresolvedConflicts && (
            <section
              role="alert"
              aria-labelledby="review-conflicts-heading"
              className="rounded-[12px] border-[1.5px] border-red-700 bg-red-50 p-4 sm:p-5 space-y-3.5"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert
                  className="h-5 w-5 shrink-0 mt-0.5 text-red-800"
                  aria-hidden="true"
                />
                <div>
                  <h2
                    id="review-conflicts-heading"
                    className="text-sm sm:text-base font-extrabold text-red-950"
                  >
                    Resolve before confirming ({criticalConflicts.length})
                  </h2>
                  <p className="mt-0.5 text-xs sm:text-sm font-medium text-red-900">
                    Choose the exact value from the turns below or edit the field manually before confirming.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                {criticalConflicts.map((conflict) => (
                  <div
                    key={conflict.id}
                    className="rounded-[10px] border border-red-700/35 bg-white p-3.5 sm:p-4 space-y-3"
                  >
                    <div>
                      <p className="text-sm font-extrabold text-[var(--fx-ink)]">
                        {conflict.label}
                      </p>
                      <p className="mt-0.5 text-xs sm:text-sm text-[var(--fx-ink-muted)]">
                        {conflict.summary}
                      </p>
                    </div>

                    {conflict.options.length > 0 && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {conflict.options.map((opt) => (
                          <div
                            key={opt.id}
                            className="flex flex-col justify-between gap-2.5 rounded-[8px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream)] p-3"
                          >
                            <div className="space-y-1">
                              <p className="text-[11px] font-extrabold uppercase tracking-[0.04em] text-[var(--fx-ink-muted)]">
                                {opt.sourceLabel}
                              </p>
                              <p className="text-sm font-extrabold text-[var(--fx-ink)]">
                                {opt.displayValue}
                              </p>
                              {opt.sourceQuote &&
                                opt.sourceQuote.toLowerCase() !==
                                  opt.displayValue.toLowerCase() && (
                                  <p className="text-xs text-[var(--fx-ink-muted)] break-words">
                                    &ldquo;{opt.sourceQuote}&rdquo;
                                  </p>
                                )}
                            </div>

                            {conflict.field !== 'instruction' && (
                              <button
                                type="button"
                                onClick={() => onSelectConflictOption(conflict, opt)}
                                className="fx-focus inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)] px-3 py-2 text-xs sm:text-sm font-bold text-[var(--fx-ink)] fx-editorial-shadow-xs transition-transform duration-150 hover:-translate-y-0.5"
                              >
                                <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                                <span>Use {opt.displayValue}</span>
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleEditConflictField(conflict.field)}
                        className="fx-focus inline-flex min-h-[40px] items-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] px-3 py-1.5 text-xs font-bold text-[var(--fx-ink)] hover:border-[var(--fx-ink)]"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Edit field manually</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onAcknowledgeConflict(conflict.id)}
                        className="fx-focus inline-flex min-h-[40px] items-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[var(--fx-ink-muted)] hover:border-[var(--fx-ink)] hover:text-[var(--fx-ink)]"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Keep current edited value</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 4. Structured Review Summary — clearly separates Requested Garment from Notes (fabric & extra measurements) */}
          <section
            aria-labelledby="review-summary-heading"
            className="rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)]/35 p-4 sm:p-5 space-y-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--fx-ink-line)] pb-2.5">
              <h2
                id="review-summary-heading"
                className="text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--fx-lilac-ink)]"
              >
                Rev #1 review summary
              </h2>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums text-[var(--fx-ink-muted)]">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{formatShopTimestamp(capturedAt, fieldProps.timezone)}</span>
                {turns.length > 0 && (
                  <span>
                    · {turns.length} {turns.length === 1 ? 'turn' : 'turns'}
                  </span>
                )}
              </span>
            </div>

            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-[8px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] px-3.5 py-2.5">
                <dt className="text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--fx-ink-muted)]">
                  Requested garment
                </dt>
                <dd className="mt-0.5 text-sm sm:text-[15px] font-extrabold text-[var(--fx-ink)]">
                  {fieldProps.garment.trim() || (
                    <span className="font-semibold text-amber-900">Needs garment</span>
                  )}
                </dd>
              </div>

              <div className="rounded-[8px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] px-3.5 py-2.5">
                <dt className="text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--fx-ink-muted)]">
                  Primary alteration &amp; measurement
                </dt>
                <dd className="mt-0.5 text-sm sm:text-[15px] font-bold text-[var(--fx-ink)]">
                  {[
                    fieldProps.alteration.trim(),
                    primaryMeasurementDisplay,
                    fieldProps.method.trim(),
                  ]
                    .filter(Boolean)
                    .join(' · ') || (
                    <span className="font-semibold text-amber-900">
                      Fill alteration, amount, and method below
                    </span>
                  )}
                </dd>
              </div>

              {fieldProps.notes.trim() && (
                <div className="sm:col-span-2 rounded-[8px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] px-3.5 py-2.5">
                  <dt className="text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--fx-ink-muted)]">
                    Notes — source fabric &amp; additional measurements
                  </dt>
                  <dd className="mt-0.5 text-sm font-medium leading-relaxed text-[var(--fx-ink)] break-words">
                    {fieldProps.notes.trim()}
                  </dd>
                </div>
              )}
            </dl>

            {fieldProps.preservedPhrases.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span className="text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--fx-lilac-ink)]">
                  Preserved:
                </span>
                {fieldProps.preservedPhrases.map((phrase) => (
                  <span
                    key={phrase}
                    className="inline-flex items-center rounded-[6px] border border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-2.5 py-0.5 text-xs font-bold text-[var(--fx-ink)]"
                  >
                    {phrase}
                  </span>
                ))}
              </div>
            )}

            <p className="border-t border-[var(--fx-ink-line)] pt-2.5 text-sm font-bold text-[var(--fx-ink)]">
              {previewSummary}
            </p>
          </section>

          {/* 5. Non-blocking review callouts (relative pickup, missing fields, optional customer details) */}
          {validExtracted?.pickupNeedsReview && !fieldProps.pickupDeadline && (
            <div className="rounded-[10px] border-[1.5px] border-amber-700 bg-amber-50 p-3.5 space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.04em] text-amber-950">
                <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Pickup deadline needs your confirmation</span>
              </p>
              <p className="text-xs sm:text-sm font-medium text-amber-950">
                Mentioned{' '}
                <span className="font-extrabold">
                  &ldquo;{validExtracted.pickupReviewQuote || 'a relative time'}&rdquo;
                </span>
                . Choose the exact date &amp; time in{' '}
                <span className="font-bold">{fieldProps.timezone}</span> below — we did not guess a deadline.
              </p>
            </div>
          )}

          {(missingFields.length > 0 || ambiguities.length > 0) && (
            <div className="rounded-[10px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] p-3.5 space-y-2">
              {missingFields.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--fx-ink)]">
                    <AlertTriangle
                      className="h-3.5 w-3.5 text-amber-700 shrink-0"
                      aria-hidden="true"
                    />
                    <span>Check before saving:</span>
                  </p>
                  <p className="mt-1 text-xs sm:text-sm font-bold text-amber-900">
                    {missingFields
                      .map((key) => MISSING_FIELD_LABELS[key] || key)
                      .join(' · ')}
                  </p>
                </div>
              )}

              {ambiguities.length > 0 && (
                <div>
                  <p className="text-xs font-extrabold text-[var(--fx-ink-muted)]">
                    Details to double-check
                  </p>
                  <ul className="mt-1 list-disc pl-5 text-xs sm:text-sm text-[var(--fx-ink)] space-y-0.5">
                    {ambiguities.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {hasOptionalMention && (
            <div className="rounded-[10px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] p-3.5 space-y-2">
              <p className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--fx-ink)]">
                <UserPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Optional customer details heard (phone is never required)</span>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {optionalName && (
                  <button
                    type="button"
                    onClick={() => handleUseOptionalCustomer('name', optionalName)}
                    className="fx-focus inline-flex min-h-[38px] items-center rounded-[6px] border border-[var(--fx-ink)]/35 bg-white px-3 py-1.5 text-xs font-bold text-[var(--fx-ink)] hover:border-[var(--fx-ink)]"
                  >
                    Use name: {optionalName}
                  </button>
                )}
                {optionalOrderRef && (
                  <button
                    type="button"
                    onClick={() => handleUseOptionalCustomer('order ref', optionalOrderRef)}
                    className="fx-focus inline-flex min-h-[38px] items-center rounded-[6px] border border-[var(--fx-ink)]/35 bg-white px-3 py-1.5 text-xs font-bold text-[var(--fx-ink)] hover:border-[var(--fx-ink)]"
                  >
                    Use ref: {optionalOrderRef}
                  </button>
                )}
                {optionalPhone && (
                  <button
                    type="button"
                    onClick={() => handleUseOptionalCustomer('phone', optionalPhone)}
                    className="fx-focus inline-flex min-h-[38px] items-center rounded-[6px] border border-[var(--fx-ink)]/35 bg-white px-3 py-1.5 text-xs font-bold text-[var(--fx-ink)] hover:border-[var(--fx-ink)]"
                  >
                    Use phone: {optionalPhone}
                  </button>
                )}
              </div>
              {appliedCustomerNote && (
                <p className="text-xs font-semibold text-[#18381D]">
                  {appliedCustomerNote}
                </p>
              )}
            </div>
          )}

          {/* 6. Shared editable ticket fields */}
          <TicketFieldsEditor
            idPrefix="review"
            focusField={focusField}
            {...fieldProps}
          />

          {/* 7. Full captured conversation reference (never truncated) */}
          {turns.length > 0 && (
            <div className="rounded-[12px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] overflow-hidden">
              <button
                type="button"
                aria-expanded={conversationOpen}
                onClick={() => setConversationOpen((open) => !open)}
                className="fx-focus flex min-h-[48px] w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-bold text-[var(--fx-ink)] hover:bg-[var(--fx-cream)]/60"
              >
                <span>
                  Full captured conversation ({turns.length}{' '}
                  {turns.length === 1 ? 'turn' : 'turns'})
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[var(--fx-ink-muted)] transition-transform duration-150 ${
                    conversationOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {conversationOpen && (
                <div className="border-t border-[var(--fx-ink-line)] divide-y divide-[var(--fx-ink-line)]">
                  {turns.map((turn, idx) => (
                    <div key={turn.id} className="px-4 py-3 space-y-1">
                      <p className="text-[11px] font-extrabold uppercase tracking-[0.04em] text-[var(--fx-ink-muted)]">
                        Turn {idx + 1} · {formatSpeakerLabel(turn.speaker)} ·{' '}
                        {formatShopTimestamp(turn.capturedAt, fieldProps.timezone)}
                      </p>
                      <p className="text-sm font-semibold text-[var(--fx-ink)] break-words">
                        {turn.translatedText || turn.originalText}
                      </p>
                      {turn.wasTranslated &&
                        turn.originalText.trim().toLowerCase() !==
                          turn.translatedText.trim().toLowerCase() && (
                          <p className="flex items-start gap-1.5 text-xs text-[var(--fx-ink-muted)] break-words">
                            <Languages
                              className="h-3.5 w-3.5 shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <span>
                              Original ({getLanguageDisplayLabel(turn.spokenLanguageCode)}):{' '}
                              {turn.originalText}
                            </span>
                          </p>
                        )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Fixed Bottom Action Bar */}
      <div className="shrink-0 border-t border-[var(--fx-ink-line)] bg-[var(--fx-cream)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8 lg:px-12">
        <div className="mx-auto max-w-4xl space-y-2.5">
          {saveError && (
            <div
              role="alert"
              className="rounded-[8px] border-[1.5px] border-red-700 bg-red-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-red-900"
            >
              {saveError}
            </div>
          )}

          {confirmBlockReason && !saveError && (
            <p
              role="status"
              className="text-xs font-semibold text-[var(--fx-ink-muted)]"
            >
              {confirmBlockReason}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            {/* Secondary: Save as awaiting — stays available under existing validation rules */}
            <button
              type="button"
              disabled={submitting !== null}
              onClick={() => onSave('awaiting')}
              className="fx-focus inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-[8px] border border-[var(--fx-ink)]/40 bg-[var(--fx-cream-card)] px-4 py-2.5 text-sm font-bold text-[var(--fx-ink)] whitespace-nowrap transition-colors duration-150 hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35 disabled:opacity-55"
            >
              {submitting === 'awaiting' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4 text-[var(--fx-ink-muted)]" aria-hidden="true" />
              )}
              <span>
                {submitting === 'awaiting'
                  ? 'Saving as awaiting…'
                  : 'Save as awaiting'}
              </span>
            </button>

            {/* Primary: Confirm and save — blocked while turns check pending or critical conflict unresolved */}
            <button
              type="button"
              disabled={submitting !== null || isConfirmBlocked}
              onClick={() => onSave('confirm')}
              className="fx-focus inline-flex min-h-[48px] w-full sm:w-auto sm:min-w-[210px] items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-6 py-2.5 text-sm sm:text-[15px] font-bold text-[var(--fx-cream)] whitespace-nowrap transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] active:translate-y-0 disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none"
            >
              {submitting === 'confirm' ? (
                <Loader2
                  className="h-4 w-4 animate-spin text-[var(--fx-gold)]"
                  aria-hidden="true"
                />
              ) : (
                <Check
                  className="h-4 w-4 text-[var(--fx-gold)]"
                  strokeWidth={2.4}
                  aria-hidden="true"
                />
              )}
              <span>
                {submitting === 'confirm'
                  ? 'Confirming & saving…'
                  : 'Confirm and save'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
