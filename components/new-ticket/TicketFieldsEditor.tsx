"use client";


import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import {
  FORM_UNIT_OPTIONS,
  type ExtractedVoiceDraft,
  type MergeFieldKey,
} from '@/lib/voice-intake';

export interface TicketFieldsEditorProps {
  idPrefix: 'manual' | 'review';
  customerReference: string;
  onCustomerReferenceChange: (value: string) => void;
  garment: string;
  onGarmentChange: (value: string) => void;
  alteration: string;
  onAlterationChange: (value: string) => void;
  amount: string;
  onAmountChange: (value: string) => void;
  unit: string;
  onUnitChange: (value: string) => void;
  customUnit: string;
  onCustomUnitChange: (value: string) => void;
  method: string;
  onMethodChange: (value: string) => void;
  pickupDeadline: string;
  onPickupDeadlineChange: (value: string) => void;
  notes: string;
  onNotesChange: (value: string) => void;
  preservedPhrases: string[];
  onRemovePreservedPhrase: (phrase: string) => void;
  extracted: ExtractedVoiceDraft | null;
  timezone: string;
  focusField?: { field: MergeFieldKey; nonce: number } | null;
}

const INPUT_CLASS =
  'fx-focus mt-1.5 min-h-[44px] w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/60';

export function TicketFieldsEditor({
  idPrefix,
  customerReference,
  onCustomerReferenceChange,
  garment,
  onGarmentChange,
  alteration,
  onAlterationChange,
  amount,
  onAmountChange,
  unit,
  onUnitChange,
  customUnit,
  onCustomUnitChange,
  method,
  onMethodChange,
  pickupDeadline,
  onPickupDeadlineChange,
  notes,
  onNotesChange,
  preservedPhrases,
  onRemovePreservedPhrase,
  extracted,
  timezone,
  focusField,
}: TicketFieldsEditorProps) {
  const garmentRef = useRef<HTMLInputElement>(null);
  const alterationRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const unitRef = useRef<HTMLSelectElement>(null);
  const methodRef = useRef<HTMLInputElement>(null);
  const pickupRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!focusField) return;
    const map: Record<
      MergeFieldKey,
      React.RefObject<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null>
    > = {
      garment: garmentRef,
      alteration: alterationRef,
      amount: amountRef,
      unit: unitRef,
      method: methodRef,
      pickupDeadline: pickupRef,
      notes: notesRef,
    };
    const el = map[focusField.field]?.current;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.focus();
    }
  }, [focusField]);

  const missingSet = new Set(
    Array.isArray(extracted?.missingFields) ? extracted.missingFields : []
  );

  const handleFieldFocus = (e: React.FocusEvent<HTMLElement>) => {
    // Keep active inputs visible above mobile keyboards without jumping the layout
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      const target = e.currentTarget;
      window.setTimeout(() => {
        target.scrollIntoView({ block: 'nearest' });
      }, 120);
    }
  };

  return (
    <div className="rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-4 sm:p-6 fx-editorial-shadow-sm space-y-6">
      {/* Group 1: Requested garment & customer */}
      <fieldset className="space-y-4">
        <legend className="text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--fx-ink-muted)]">
          1. Requested garment &amp; customer
        </legend>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor={`${idPrefix}-garment`}
              className="block text-sm font-bold text-[var(--fx-ink)]"
            >
              Requested garment <span className="text-red-700" aria-hidden="true">*</span>
              {missingSet.has('garment') && !garment.trim() && (
                <span className="ml-2 text-xs font-extrabold text-amber-800">
                  Needs input
                </span>
              )}
            </label>
            <input
              ref={garmentRef}
              id={`${idPrefix}-garment`}
              name="garment"
              type="text"
              required
              maxLength={100}
              value={garment}
              onFocus={handleFieldFocus}
              onChange={(e) => onGarmentChange(e.target.value)}
              placeholder="e.g., Silk saree blouse"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-customer-ref`}
              className="block text-sm font-bold text-[var(--fx-ink)]"
            >
              Customer reference{' '}
              <span className="font-normal text-[var(--fx-ink-muted)]">(optional)</span>
            </label>
            <input
              id={`${idPrefix}-customer-ref`}
              name="customerReference"
              type="text"
              maxLength={60}
              value={customerReference}
              onFocus={handleFieldFocus}
              onChange={(e) => onCustomerReferenceChange(e.target.value)}
              placeholder="e.g., Meenakshi R. or Slip #14"
              className={INPUT_CLASS}
            />
          </div>
        </div>
      </fieldset>

      {/* Group 2: Alteration & measurement */}
      <fieldset className="space-y-4 border-t border-[var(--fx-ink-line)] pt-5">
        <legend className="text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--fx-ink-muted)]">
          2. Alteration &amp; measurement
        </legend>

        <div>
          <label
            htmlFor={`${idPrefix}-alteration`}
            className="block text-sm font-bold text-[var(--fx-ink)]"
          >
            Alteration <span className="text-red-700" aria-hidden="true">*</span>
            {missingSet.has('alteration') && !alteration.trim() && (
              <span className="ml-2 text-xs font-extrabold text-amber-800">
                Needs input
              </span>
            )}
          </label>
          <input
            ref={alterationRef}
            id={`${idPrefix}-alteration`}
            name="alteration"
            type="text"
            required
            maxLength={200}
            value={alteration}
            onFocus={handleFieldFocus}
            onChange={(e) => onAlterationChange(e.target.value)}
            placeholder="e.g., Adjust sleeve length"
            className={INPUT_CLASS}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
          <div className={unit === 'custom' ? 'sm:col-span-5' : 'sm:col-span-6'}>
            <label
              htmlFor={`${idPrefix}-amount`}
              className="block text-sm font-bold text-[var(--fx-ink)]"
            >
              Amount <span className="text-red-700" aria-hidden="true">*</span>
              {missingSet.has('measurement') && !amount.trim() && (
                <span className="ml-2 text-xs font-extrabold text-amber-800">
                  Needs input
                </span>
              )}
            </label>
            <input
              ref={amountRef}
              id={`${idPrefix}-amount`}
              name="amount"
              type="text"
              required
              maxLength={60}
              value={amount}
              onFocus={handleFieldFocus}
              onChange={(e) => onAmountChange(e.target.value)}
              placeholder="e.g., 9½ or 1/4"
              className={INPUT_CLASS}
            />
          </div>

          <div className={unit === 'custom' ? 'sm:col-span-4' : 'sm:col-span-6'}>
            <label
              htmlFor={`${idPrefix}-unit`}
              className="block text-sm font-bold text-[var(--fx-ink)]"
            >
              Unit
            </label>
            <select
              ref={unitRef}
              id={`${idPrefix}-unit`}
              name="unit"
              value={unit}
              onFocus={handleFieldFocus}
              onChange={(e) => onUnitChange(e.target.value)}
              className={INPUT_CLASS}
            >
              {FORM_UNIT_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt === 'custom' ? 'Other unit…' : opt}
                </option>
              ))}
            </select>
          </div>

          {unit === 'custom' && (
            <div className="sm:col-span-3">
              <label
                htmlFor={`${idPrefix}-custom-unit`}
                className="block text-sm font-bold text-[var(--fx-ink)]"
              >
                Custom unit
              </label>
              <input
                id={`${idPrefix}-custom-unit`}
                type="text"
                maxLength={32}
                value={customUnit}
                onFocus={handleFieldFocus}
                onChange={(e) => onCustomUnitChange(e.target.value)}
                placeholder="e.g., inches"
                className={INPUT_CLASS}
              />
            </div>
          )}
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-method`}
            className="block text-sm font-bold text-[var(--fx-ink)]"
          >
            Method / finish <span className="text-red-700" aria-hidden="true">*</span>
            {missingSet.has('method') && !method.trim() && (
              <span className="ml-2 text-xs font-extrabold text-amber-800">
                Needs confirmation
              </span>
            )}
          </label>
          <input
            ref={methodRef}
            id={`${idPrefix}-method`}
            name="method"
            type="text"
            required
            maxLength={140}
            value={method}
            onFocus={handleFieldFocus}
            onChange={(e) => onMethodChange(e.target.value)}
            placeholder="e.g., Fold only, do not cut, or Cut and hem"
            className={INPUT_CLASS}
          />
        </div>
      </fieldset>

      {/* Group 3: Pickup & notes (source fabric + additional named measurements) */}
      <fieldset className="space-y-4 border-t border-[var(--fx-ink-line)] pt-5">
        <legend className="text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--fx-ink-muted)]">
          3. Pickup &amp; notes
        </legend>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor={`${idPrefix}-pickup`}
              className="block text-sm font-bold text-[var(--fx-ink)]"
            >
              Pickup date &amp; time{' '}
              <span className="font-normal text-[var(--fx-ink-muted)]">(optional)</span>
            </label>
            <input
              ref={pickupRef}
              id={`${idPrefix}-pickup`}
              name="pickupDeadline"
              type="datetime-local"
              value={pickupDeadline}
              onFocus={handleFieldFocus}
              onChange={(e) => onPickupDeadlineChange(e.target.value)}
              className={INPUT_CLASS}
            />
            {extracted?.pickupNeedsReview && !pickupDeadline && (
              <p className="mt-1.5 text-xs font-bold text-amber-900">
                Heard &ldquo;{extracted.pickupReviewQuote}&rdquo; — pick exact date &amp; time ({timezone}).
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-notes`}
              className="block text-sm font-bold text-[var(--fx-ink)]"
            >
              Notes{' '}
              <span className="font-normal text-[var(--fx-ink-muted)]">
                (source fabric &amp; extra measurements)
              </span>
            </label>
            <textarea
              ref={notesRef}
              id={`${idPrefix}-notes`}
              name="notes"
              rows={2}
              maxLength={300}
              value={notes}
              onFocus={handleFieldFocus}
              onChange={(e) => onNotesChange(e.target.value)}
              placeholder="e.g., Pure Kanchipuram silk; chest ease +1/2 in; keep gold border"
              className="fx-focus mt-1.5 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium leading-relaxed text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/60"
            />
            <p className="mt-1 text-xs text-[var(--fx-ink-muted)]">
              Keep source fabric and any additional named measurements here, separate from the requested garment.
            </p>
          </div>
        </div>

        {preservedPhrases.length > 0 && (
          <div className="rounded-[10px] border border-[var(--fx-ink)]/30 bg-white px-3.5 py-3 space-y-2">
            <p className="text-xs font-extrabold text-[var(--fx-ink)]">
              Preserved critical instructions (saved with Rev #1)
            </p>
            <div className="flex flex-wrap gap-2">
              {preservedPhrases.map((phrase) => (
                <span
                  key={phrase}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--fx-ink)] bg-[var(--fx-cream)] px-2.5 py-1 text-xs font-bold text-[var(--fx-ink)]"
                >
                  <span>{phrase}</span>
                  <button
                    type="button"
                    aria-label={`Remove critical instruction ${phrase}`}
                    onClick={() => onRemovePreservedPhrase(phrase)}
                    className="fx-focus inline-flex h-6 w-6 items-center justify-center rounded text-[var(--fx-ink-muted)] hover:text-red-700"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
      </fieldset>
    </div>
  );
}
