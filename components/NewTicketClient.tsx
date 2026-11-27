'use client';

import React, { useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Check, Clock, Loader2, Save, X } from 'lucide-react';
import { useAuth } from './AuthProvider';
import { ProtectedWorkspaceShell } from './ProtectedWorkspaceShell';
import { VoiceIntakePanel } from './VoiceIntakePanel';
import { createTicketWithRevision } from '@/lib/ticket-store';
import {
  buildInstructionSummary,
  formatShopTimestamp,
  sanitizeAlterationFields,
} from '@/lib/types';
import {
  applyUnitToDraft,
  isExtractedVoiceDraft,
  isValidSttLanguageCode,
  mapBcp47ToFirestoreLanguage,
  mergeExtractionIntoDraft,
  type ExtractedVoiceDraft,
  type FieldConflict,
  type MergeFieldKey,
  type SarvamSttLanguageCode,
} from '@/lib/voice-intake';

const UNIT_OPTIONS = ['inch', 'cm', 'mm', 'fingers', 'custom'] as const;

function createIdempotentTicketId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tkt-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `tkt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function NewTicketInner() {
  const { shop, firebaseUser } = useAuth();
  const router = useRouter();

  // Stable idempotency key for this form instance: prevents duplicate tickets on retry or double-tap
  const clientTicketIdRef = useRef<string>(createIdempotentTicketId());
  const [capturedAt, setCapturedAt] = useState<string>(() => new Date().toISOString());
  const submittingLockRef = useRef<boolean>(false);

  // Track fields manually edited by the shop owner so extraction never unexpectedly overwrites them
  const dirtyFieldsRef = useRef<Set<MergeFieldKey>>(new Set());

  const [customerReference, setCustomerReference] = useState('');
  const [garment, setGarment] = useState('');
  const [alteration, setAlteration] = useState('');
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState<string>('inch');
  const [customUnit, setCustomUnit] = useState('');
  const [method, setMethod] = useState('');
  const [pickupDeadline, setPickupDeadline] = useState('');
  const [notes, setNotes] = useState('');
  const [preservedPhrases, setPreservedPhrases] = useState<string[]>([]);

  // Voice / dictated intake state (transient until the owner clicks Save)
  const [transcript, setTranscript] = useState('');
  const [spokenLanguageCode, setSpokenLanguageCode] = useState<SarvamSttLanguageCode>('unknown');
  const [extracted, setExtracted] = useState<ExtractedVoiceDraft | null>(null);
  const [conflicts, setConflicts] = useState<FieldConflict[]>([]);

  const [submitting, setSubmitting] = useState<'awaiting' | 'confirm' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const resolvedUnit = unit === 'custom' ? customUnit.trim() : unit;

  const markDirty = useCallback((field: MergeFieldKey) => {
    dirtyFieldsRef.current.add(field);
  }, []);

  const getAuthToken = useCallback(async (): Promise<string> => {
    if (!firebaseUser) {
      throw new Error('Your shop session is not active. Please sign in again.');
    }
    return firebaseUser.getIdToken();
  }, [firebaseUser]);

  const handleRecordingCaptured = useCallback(
    (params: { capturedAt: string; transcript: string; detectedLanguageCode: string }) => {
      setCapturedAt(params.capturedAt);
      setTranscript(params.transcript);
      if (isValidSttLanguageCode(params.detectedLanguageCode)) {
        setSpokenLanguageCode(params.detectedLanguageCode);
      }
    },
    []
  );

  const handleExtracted = useCallback(
    (draft: ExtractedVoiceDraft) => {
      if (!isExtractedVoiceDraft(draft)) {
        return;
      }
      setExtracted(draft);
      if (isValidSttLanguageCode(draft.spokenLanguageCode)) {
        setSpokenLanguageCode(draft.spokenLanguageCode);
      }

      const merged = mergeExtractionIntoDraft(
        {
          customerReference,
          garment,
          alteration,
          amount,
          unit,
          customUnit,
          method,
          pickupDeadline,
          notes,
          preservedPhrases,
        },
        dirtyFieldsRef.current,
        draft,
        shop?.timezone || 'Asia/Kolkata'
      );

      setGarment(merged.nextDraft.garment);
      setAlteration(merged.nextDraft.alteration);
      setAmount(merged.nextDraft.amount);
      setUnit(merged.nextDraft.unit);
      setCustomUnit(merged.nextDraft.customUnit);
      setMethod(merged.nextDraft.method);
      setPickupDeadline(merged.nextDraft.pickupDeadline);
      setNotes(merged.nextDraft.notes);
      setPreservedPhrases(merged.nextDraft.preservedPhrases);
      setConflicts(merged.conflicts);
    },
    [
      alteration,
      amount,
      customUnit,
      customerReference,
      garment,
      method,
      notes,
      pickupDeadline,
      preservedPhrases,
      shop?.timezone,
      unit,
    ]
  );

  const handleResolveConflict = useCallback(
    (field: MergeFieldKey, useExtracted: boolean) => {
      const target = conflicts.find((item) => item.field === field);
      if (useExtracted && target) {
        switch (field) {
          case 'garment':
            setGarment(target.extractedValue);
            break;
          case 'alteration':
            setAlteration(target.extractedValue);
            break;
          case 'amount':
            setAmount(target.extractedValue);
            break;
          case 'unit': {
            const mapped = applyUnitToDraft(target.extractedValue);
            setUnit(mapped.unit);
            setCustomUnit(mapped.customUnit);
            break;
          }
          case 'method':
            setMethod(target.extractedValue);
            break;
          case 'pickupDeadline':
            setPickupDeadline(target.extractedValue);
            break;
          case 'notes':
            setNotes(target.extractedValue);
            break;
        }
      }
      setConflicts((prev) => prev.filter((item) => item.field !== field));
    },
    [conflicts]
  );

  const handleApplyCustomerReference = useCallback((value: string) => {
    setCustomerReference(value.trim().slice(0, 60));
  }, []);

  const handleClearIntake = useCallback(() => {
    setTranscript('');
    setExtracted(null);
    setConflicts([]);
  }, []);

  const removePreservedPhrase = useCallback((phraseToRemove: string) => {
    setPreservedPhrases((prev) => prev.filter((p) => p !== phraseToRemove));
  }, []);

  const previewSummary = useMemo(() => {
    const clean = sanitizeAlterationFields({
      garment,
      alteration,
      measurement: amount,
      unit: resolvedUnit,
      method,
      pickupDeadline,
      preservedPhrases,
      notes,
    });
    return buildInstructionSummary(clean);
  }, [garment, alteration, amount, resolvedUnit, method, pickupDeadline, preservedPhrases, notes]);

  if (!shop) return null;

  const handleSave = async (modeAction: 'awaiting' | 'confirm') => {
    if (submittingLockRef.current) return;

    if (!garment.trim() || !alteration.trim() || !amount.trim() || !method.trim()) {
      setError('Please fill in garment, alteration, amount, and method before saving.');
      return;
    }

    submittingLockRef.current = true;
    setSubmitting(modeAction);
    setError(null);

    const fields = sanitizeAlterationFields({
      garment,
      alteration,
      measurement: amount,
      unit: resolvedUnit,
      method,
      pickupDeadline: pickupDeadline ? new Date(pickupDeadline).toISOString() : '',
      preservedPhrases,
      notes,
    });

    const summary = buildInstructionSummary(fields);
    const ownerLanguage = shop.defaultOwnerLanguage || 'en';
    const trimmedTranscript = transcript.trim();
    const hasVoiceOrDictatedText = trimmedTranscript.length > 0;

    const spokenLanguage = hasVoiceOrDictatedText
      ? extracted?.spokenLanguage ||
        mapBcp47ToFirestoreLanguage(spokenLanguageCode, trimmedTranscript)
      : ownerLanguage;

    const originalTranscriptToSave = hasVoiceOrDictatedText ? trimmedTranscript : summary;
    const translatedTextToSave =
      hasVoiceOrDictatedText && extracted && extracted.originalTranscript === trimmedTranscript
        ? extracted.translatedText || trimmedTranscript
        : originalTranscriptToSave;

    try {
      const created = await createTicketWithRevision('firebase', shop.shopId, {
        clientTicketId: clientTicketIdRef.current,
        customerName: '',
        customerReference: customerReference.trim(),
        ownerLanguage,
        customerLanguage: spokenLanguage,
        spokenLanguage,
        translatedLanguage: ownerLanguage,
        originalTranscript: originalTranscriptToSave,
        translatedText: translatedTextToSave,
        fields,
        instructionAt: capturedAt,
        modeAction,
      });

      router.replace(`/tickets/${created.ticket.ticketId}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not save the ticket right now. You can safely retry without creating duplicates.'
      );
      submittingLockRef.current = false;
      setSubmitting(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleSave('awaiting');
  };

  const missingSet = new Set(Array.isArray(extracted?.missingFields) ? extracted.missingFields : []);

  return (
    <div className="mx-auto max-w-[1040px] px-4 py-8 sm:px-8 sm:py-10 lg:px-12">
      <div className="mb-6">
        <Link
          href="/dashboard"
          className="fx-focus inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--fx-ink-muted)] hover:text-[var(--fx-ink)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to dashboard</span>
        </Link>
      </div>

      <div className="border-b border-[var(--fx-ink-line)] pb-6">
        <p className="text-xs font-semibold text-[var(--fx-ink-muted)]">
          {shop.shopName} · {shop.shopCode}
        </p>
        <h1 className="mt-1 text-[28px] sm:text-[34px] font-extrabold tracking-[-0.03em] leading-[1.1] text-[var(--fx-ink)]">
          New alteration ticket
        </h1>
        <p className="mt-1.5 text-sm sm:text-[15px] text-[var(--fx-ink-muted)]">
          Record the customer&apos;s instruction clearly, dictate with Wispr Flow, or fill in the ticket manually below. Saving assigns a sequential ticket number and opens the ticket for confirmation or future corrections.
        </p>
      </div>

      <VoiceIntakePanel
        getAuthToken={getAuthToken}
        ownerLanguage={shop.defaultOwnerLanguage || 'en'}
        timezone={shop.timezone || 'Asia/Kolkata'}
        capturedAt={capturedAt}
        transcript={transcript}
        onTranscriptChange={setTranscript}
        spokenLanguageCode={spokenLanguageCode}
        onSpokenLanguageCodeChange={setSpokenLanguageCode}
        extracted={extracted}
        conflicts={conflicts}
        onRecordingCaptured={handleRecordingCaptured}
        onExtracted={handleExtracted}
        onResolveConflict={handleResolveConflict}
        onApplyCustomerReference={handleApplyCustomerReference}
        onClearIntake={handleClearIntake}
      />

      <form onSubmit={handleSubmit} className="mt-7 space-y-7" noValidate>
        {/* Instruction captured timestamp notice (separate from pickup deadline) */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border-[1.5px] border-[var(--fx-ink)]/30 bg-[var(--fx-cream-card)] px-4 py-3 text-xs sm:text-sm">
          <div className="flex items-center gap-2 font-semibold text-[var(--fx-ink)]">
            <Clock className="h-4 w-4 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
            <span>Instruction captured:</span>
            <span className="tabular-nums font-bold">
              {formatShopTimestamp(capturedAt, shop.timezone)}
            </span>
          </div>
          <span className="text-xs text-[var(--fx-ink-muted)]">
            Stored separately from pickup deadline
          </span>
        </div>

        <div className="rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-5 sm:p-7 fx-editorial-shadow-sm space-y-6">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="ticket-customer-ref"
                className="block text-sm font-bold text-[var(--fx-ink)]"
              >
                Customer reference
              </label>
              <input
                id="ticket-customer-ref"
                name="customerReference"
                type="text"
                maxLength={60}
                value={customerReference}
                onChange={(e) => setCustomerReference(e.target.value)}
                placeholder="e.g., Meenakshi R. or Slip #14"
                className="fx-focus mt-1.5 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/60"
              />
              <p className="mt-1 text-xs text-[var(--fx-ink-muted)]">
                Optional name, receipt slip, or walk-in tag.
              </p>
            </div>

            <div>
              <label
                htmlFor="ticket-garment"
                className="block text-sm font-bold text-[var(--fx-ink)]"
              >
                Garment <span className="text-red-700" aria-hidden="true">*</span>
                {missingSet.has('garment') && !garment.trim() && (
                  <span className="ml-2 text-xs font-extrabold text-amber-800">Needs input</span>
                )}
              </label>
              <input
                id="ticket-garment"
                name="garment"
                type="text"
                required
                maxLength={100}
                value={garment}
                onChange={(e) => {
                  markDirty('garment');
                  setGarment(e.target.value);
                }}
                placeholder="e.g., Silk saree blouse"
                className="fx-focus mt-1.5 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/60"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="ticket-alteration"
              className="block text-sm font-bold text-[var(--fx-ink)]"
            >
              Alteration <span className="text-red-700" aria-hidden="true">*</span>
              {missingSet.has('alteration') && !alteration.trim() && (
                <span className="ml-2 text-xs font-extrabold text-amber-800">Needs input</span>
              )}
            </label>
            <input
              id="ticket-alteration"
              name="alteration"
              type="text"
              required
              maxLength={200}
              value={alteration}
              onChange={(e) => {
                markDirty('alteration');
                setAlteration(e.target.value);
              }}
              placeholder="e.g., Shorten both sleeves"
              className="fx-focus mt-1.5 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/60"
            />
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <label
                htmlFor="ticket-amount"
                className="block text-sm font-bold text-[var(--fx-ink)]"
              >
                Amount <span className="text-red-700" aria-hidden="true">*</span>
                {missingSet.has('measurement') && !amount.trim() && (
                  <span className="ml-2 text-xs font-extrabold text-amber-800">Needs input</span>
                )}
              </label>
              <input
                id="ticket-amount"
                name="amount"
                type="text"
                required
                maxLength={60}
                value={amount}
                onChange={(e) => {
                  markDirty('amount');
                  setAmount(e.target.value);
                }}
                placeholder="e.g., 1/4 or 1/2"
                className="fx-focus mt-1.5 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/60"
              />
            </div>

            <div className="sm:col-span-4">
              <label
                htmlFor="ticket-unit"
                className="block text-sm font-bold text-[var(--fx-ink)]"
              >
                Unit
              </label>
              <select
                id="ticket-unit"
                name="unit"
                value={unit}
                onChange={(e) => {
                  markDirty('unit');
                  setUnit(e.target.value);
                }}
                className="fx-focus mt-1.5 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)]"
              >
                {UNIT_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt === 'custom' ? 'Other unit...' : opt}
                  </option>
                ))}
              </select>
            </div>

            {unit === 'custom' && (
              <div className="sm:col-span-3">
                <label
                  htmlFor="ticket-custom-unit"
                  className="block text-sm font-bold text-[var(--fx-ink)]"
                >
                  Custom unit
                </label>
                <input
                  id="ticket-custom-unit"
                  type="text"
                  maxLength={32}
                  value={customUnit}
                  onChange={(e) => {
                    markDirty('unit');
                    setCustomUnit(e.target.value);
                  }}
                  placeholder="e.g., inches"
                  className="fx-focus mt-1.5 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)]"
                />
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="ticket-method"
              className="block text-sm font-bold text-[var(--fx-ink)]"
            >
              Method / finish <span className="text-red-700" aria-hidden="true">*</span>
              {missingSet.has('method') && !method.trim() && (
                <span className="ml-2 text-xs font-extrabold text-amber-800">Needs confirmation</span>
              )}
            </label>
            <input
              id="ticket-method"
              name="method"
              type="text"
              required
              maxLength={140}
              value={method}
              onChange={(e) => {
                markDirty('method');
                setMethod(e.target.value);
              }}
              placeholder="e.g., Cut and hem, or Fold only, do not cut"
              className="fx-focus mt-1.5 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/60"
            />
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 pt-2 border-t border-[var(--fx-ink-line)]">
            <div>
              <label
                htmlFor="ticket-pickup"
                className="block text-sm font-bold text-[var(--fx-ink)]"
              >
                Pickup date and time <span className="font-normal text-[var(--fx-ink-muted)]">(optional)</span>
              </label>
              <input
                id="ticket-pickup"
                name="pickupDeadline"
                type="datetime-local"
                value={pickupDeadline}
                onChange={(e) => {
                  markDirty('pickupDeadline');
                  setPickupDeadline(e.target.value);
                }}
                className="fx-focus mt-1.5 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)]"
              />
              {extracted?.pickupNeedsReview && !pickupDeadline && (
                <p className="mt-1 text-xs font-bold text-amber-900">
                  Heard &ldquo;{extracted.pickupReviewQuote}&rdquo; — choose exact local date &amp; time ({shop.timezone}).
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="ticket-notes"
                className="block text-sm font-bold text-[var(--fx-ink)]"
              >
                Notes <span className="font-normal text-[var(--fx-ink-muted)]">(optional)</span>
              </label>
              <input
                id="ticket-notes"
                name="notes"
                type="text"
                maxLength={300}
                value={notes}
                onChange={(e) => {
                  markDirty('notes');
                  setNotes(e.target.value);
                }}
                placeholder="e.g., Keep gold border intact"
                className="fx-focus mt-1.5 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/60"
              />
            </div>
          </div>

          {preservedPhrases.length > 0 && (
            <div className="rounded-[10px] border border-[var(--fx-ink)]/35 bg-white px-4 py-3 space-y-2">
              <p className="text-xs font-extrabold text-[var(--fx-ink)]">
                Preserved critical phrases (saved with Rev #1)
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
                      aria-label={`Remove critical phrase ${phrase}`}
                      onClick={() => removePreservedPhrase(phrase)}
                      className="fx-focus rounded p-0.5 text-[var(--fx-ink-muted)] hover:text-red-700"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Live instruction summary preview */}
          <div className="rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)]/45 px-4 py-3.5">
            <p className="text-xs font-bold text-[var(--fx-ink-muted)]">
              Instruction summary preview (Rev #1)
            </p>
            <p className="mt-1 text-[15px] font-bold text-[var(--fx-ink)]">
              {previewSummary}
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-[10px] border-[1.5px] border-red-700 bg-red-50 px-4 py-3.5 text-sm font-semibold text-red-900"
          >
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3.5">
          <button
            type="submit"
            disabled={submitting !== null}
            className="fx-focus inline-flex items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-6 py-3.5 text-[15px] font-bold text-[var(--fx-cream)] whitespace-nowrap transition-all hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] disabled:opacity-55"
          >
            {submitting === 'awaiting' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4 text-[var(--fx-gold)]" aria-hidden="true" />
            )}
            <span>
              {submitting === 'awaiting' ? 'Saving ticket...' : 'Save ticket for confirmation'}
            </span>
          </button>

          <button
            type="button"
            disabled={submitting !== null}
            onClick={() => void handleSave('confirm')}
            className="fx-focus inline-flex items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)] px-5 py-3.5 text-[15px] font-bold text-[var(--fx-ink)] whitespace-nowrap transition-all hover:-translate-y-0.5 fx-editorial-shadow-xs disabled:opacity-55"
          >
            {submitting === 'confirm' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="h-4 w-4" strokeWidth={2.4} aria-hidden="true" />
            )}
            <span>
              {submitting === 'confirm' ? 'Saving & confirming...' : 'Save & confirm Rev #1'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}

export function NewTicketClient() {
  return (
    <ProtectedWorkspaceShell>
      <NewTicketInner />
    </ProtectedWorkspaceShell>
  );
}
