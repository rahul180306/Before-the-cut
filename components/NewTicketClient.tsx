"use client";


import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MotionConfig } from 'motion/react';
import { ArrowLeft, Keyboard, Mic } from 'lucide-react';
import { useAuth } from './AuthProvider';
import { ProtectedWorkspaceShell } from './ProtectedWorkspaceShell';
import {
  VoiceCaptureStage,
  type DraftSyncStatus,
  type VoiceRecordingState,
} from './new-ticket/VoiceCaptureStage';
import { ManualEntryStage } from './new-ticket/ManualEntryStage';
import { TicketReviewStage } from './new-ticket/TicketReviewStage';
import { createTicketWithRevision } from '@/lib/ticket-store';
import { createGuestDemoSampleDraft } from '@/lib/guest-session';
import {
  buildInstructionSummary,
  sanitizeAlterationFields,
} from '@/lib/types';
import {
  applyUnitToDraft,
  buildCombinedTurnsTranscript,
  buildTurnsForPersistence,
  createTurnSnapshotFromDraft,
  detectCriticalConflicts,
  fileExtensionForAudioMime,
  isExtractedVoiceDraft,
  isValidSttLanguageCode,
  mapBcp47ToFirestoreLanguage,
  MAX_RECORDING_SECONDS,
  PREFERRED_RECORDER_MIME_TYPES,
  recalculateDraftFromExtraction,
  validateAudioUpload,
  validateTranscriptInput,
  type CriticalConflict,
  type CriticalConflictOption,
  type DraftConversationTurn,
  type DraftTurnSpeaker,
  type ExtractedVoiceDraft,
  type FieldConflict,
  type FormDraftState,
  type MergeFieldKey,
  type SarvamSttLanguageCode,
} from '@/lib/voice-intake';

type WorkspaceView = 'voice' | 'manual' | 'review';
type PendingRecordingSwitch = 'manual' | 'dashboard' | null;

function createIdempotentTicketId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tkt-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `tkt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function createTurnId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `turn-${crypto.randomUUID().slice(0, 10)}`;
  }
  return `turn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function pickSupportedRecorderMime(): string | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return null;
  }
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  for (const candidate of PREFERRED_RECORDER_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return null;
}

function mapMediaErrorMessage(err: unknown): { message: string; unavailable: boolean } {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      unavailable: true,
      message:
        'Microphone access was blocked in this browser. Allow microphone permission in site settings, or use Type instead or Paste / dictate right away.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      unavailable: true,
      message:
        'No microphone was detected on this device. You can switch to Type instead or paste/dictate wording.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      unavailable: true,
      message:
        'Your microphone is currently in use by another app. Close the other app and try again, or use Type instead.',
    };
  }
  return {
    unavailable: true,
    message:
      'In-browser voice recording is unavailable in this browser context. You can use Type instead or paste/dictate wording.',
  };
}

function NewTicketInner() {
  const { shop, firebaseUser, storageMode, isGuest } = useAuth();
  const router = useRouter();

  // Stable idempotency key for this ticket workspace instance
  const clientTicketIdRef = useRef<string>(createIdempotentTicketId());
  const submittingLockRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);

  // Navigation & view state (Voice is the default and only screen visible on entry)
  const [view, setView] = useState<WorkspaceView>('voice');
  const [previousCaptureView, setPreviousCaptureView] = useState<'voice' | 'manual'>('voice');
  const [pendingSwitch, setPendingSwitch] = useState<PendingRecordingSwitch>(null);

  // Shared ticket draft fields
  const [capturedAt, setCapturedAt] = useState<string>(() => new Date().toISOString());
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

  // Track manual edits & phrase removals separately from AI recalculation
  const dirtyFieldsRef = useRef<Set<MergeFieldKey>>(new Set());
  const manualPhrasesRef = useRef<Set<string>>(new Set());
  const removedPhrasesRef = useRef<Set<string>>(new Set());

  const draftRef = useRef<FormDraftState>({
    customerReference: '',
    garment: '',
    alteration: '',
    amount: '',
    unit: 'inch',
    customUnit: '',
    method: '',
    pickupDeadline: '',
    notes: '',
    preservedPhrases: [],
  });

  // Multi-turn voice conversation & sync state
  const [speaker, setSpeaker] = useState<DraftTurnSpeaker>('customer');
  const [spokenLanguageCode, setSpokenLanguageCode] =
    useState<SarvamSttLanguageCode>('unknown');
  const [turns, setTurns] = useState<DraftConversationTurn[]>([]);
  const turnsRef = useRef<DraftConversationTurn[]>([]);

  useEffect(() => {
    draftRef.current = {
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
    };
  }, [
    alteration,
    amount,
    customUnit,
    customerReference,
    garment,
    method,
    notes,
    pickupDeadline,
    preservedPhrases,
    unit,
  ]);

  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  const [extracted, setExtracted] = useState<ExtractedVoiceDraft | null>(null);
  const [manualConflicts, setManualConflicts] = useState<FieldConflict[]>([]);
  const [resolvedConflictIds, setResolvedConflictIds] = useState<Set<string>>(
    () => new Set()
  );
  const [draftSyncStatus, setDraftSyncStatus] = useState<DraftSyncStatus>('idle');

  // Monotonic request IDs & AbortController to strictly ignore stale extraction results
  const draftSyncRequestIdRef = useRef<number>(0);
  const draftSyncAbortRef = useRef<AbortController | null>(null);
  const turnRevisionMapRef = useRef<Map<string, number>>(new Map());

  // Recording hardware state
  const [recordingState, setRecordingState] = useState<VoiceRecordingState>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [activeStream, setActiveStream] = useState<MediaStream | null>(null);
  const [micUnavailableReason, setMicUnavailableReason] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelledRef = useRef<boolean>(false);
  const recordedMimeRef = useRef<string>('audio/webm');
  const recordingSpeakerRef = useRef<DraftTurnSpeaker>('customer');
  const recordingLangRef = useRef<SarvamSttLanguageCode>('unknown');

  // Save state
  const [submitting, setSubmitting] = useState<'awaiting' | 'confirm' | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const ownerLanguage = shop?.defaultOwnerLanguage || 'en';
  const timezone = shop?.timezone || 'Asia/Kolkata';
  const resolvedUnit = unit === 'custom' ? customUnit.trim() : unit;

  const releaseMicrophone = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore teardown errors
        }
      }
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setActiveStream(null);
  }, []);

  // Check upfront if browser lacks MediaRecorder / getUserMedia support (after mount to avoid SSR hydration mismatch)
  useEffect(() => {
    const unsupported =
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined' ||
      !pickSupportedRecorderMime();
    if (!unsupported) return;
    const id = window.setTimeout(() => {
      setMicUnavailableReason(
        'This browser does not support in-browser audio recording. Use Type instead or Paste / dictate below.'
      );
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
      draftSyncAbortRef.current?.abort();
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore teardown error
        }
      }
      releaseMicrophone();
    };
  }, [releaseMicrophone]);

  const getAuthToken = useCallback(async (): Promise<string> => {
    if (!firebaseUser) {
      throw new Error('Your shop session is not active. Please sign in again.');
    }
    return firebaseUser.getIdToken();
  }, [firebaseUser]);

  const applyDraftState = useCallback((nextDraft: FormDraftState) => {
    setGarment(nextDraft.garment);
    setAlteration(nextDraft.alteration);
    setAmount(nextDraft.amount);
    setUnit(nextDraft.unit);
    setCustomUnit(nextDraft.customUnit);
    setMethod(nextDraft.method);
    setPickupDeadline(nextDraft.pickupDeadline);
    setNotes(nextDraft.notes);
    setPreservedPhrases(nextDraft.preservedPhrases);
  }, []);

  const callExtractEndpoint = useCallback(
    async (
      textToExtract: string,
      langCode: string,
      captureIso: string,
      signal?: AbortSignal
    ): Promise<ExtractedVoiceDraft> => {
      if (isGuest || storageMode === 'preview') {
        throw new Error(
          'Live AI extraction requires a signed-in shop account. Use Type instead in guest demo mode.'
        );
      }
      const validated = validateTranscriptInput(textToExtract);
      if (!validated.ok) {
        throw new Error(validated.error);
      }
      const token = await getAuthToken();
      const response = await fetch('/api/voice/extract', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          transcript: validated.transcript,
          spokenLanguageCode: langCode,
          ownerLanguage,
          timezone,
          capturedAt: captureIso,
        }),
        signal: signal ?? null,
      });

      const rawPayload = (await response.json().catch(() => null)) as
        | Record<string, unknown>
        | null;
      const serverError =
        rawPayload && typeof rawPayload['error'] === 'string' && rawPayload['error'].trim()
          ? rawPayload['error'].trim()
          : '';

      if (!response.ok) {
        throw new Error(
          serverError ||
            'Could not extract ticket details right now. Your transcript is preserved — you can review or edit manually.'
        );
      }

      if (!isExtractedVoiceDraft(rawPayload)) {
        throw new Error(
          serverError ||
            'Extraction returned an unexpected response. Your transcript is preserved — you can edit the fields manually.'
        );
      }

      return rawPayload;
    },
    [getAuthToken, isGuest, ownerLanguage, storageMode, timezone]
  );

  /**
   * Recalculates AI-suggested fields cleanly from the current full set of turns,
   * preserving manual (`dirtyFieldsRef`) edits, clearing stale AI fields on delete,
   * ignoring any older in-flight responses, and never silently truncating >2,000 chars.
   */
  const recalculateFromTurns = useCallback(
    async (targetTurns: DraftConversationTurn[]) => {
      draftSyncRequestIdRef.current += 1;
      const requestId = draftSyncRequestIdRef.current;

      draftSyncAbortRef.current?.abort();
      draftSyncAbortRef.current = null;

      if (isGuest || storageMode === 'preview') {
        setDraftSyncStatus('idle');
        return;
      }

      if (targetTurns.length === 0) {
        setExtracted(null);
        setManualConflicts([]);
        setResolvedConflictIds(new Set());
        setDraftSyncStatus('idle');
        setVoiceError(null);
        const cleared = recalculateDraftFromExtraction(
          draftRef.current,
          dirtyFieldsRef.current,
          null,
          {
            timezone,
            turns: [],
            manualPreservedPhrases: manualPhrasesRef.current,
            removedPreservedPhrases: removedPhrasesRef.current,
          }
        );
        applyDraftState(cleared.nextDraft);
        return;
      }

      const combined = buildCombinedTurnsTranscript(targetTurns);
      if (combined.exceedsLimit) {
        setDraftSyncStatus('needs-manual-review');
        setVoiceError(null);
        setVoiceNotice(null);
        return;
      }

      const controller = new AbortController();
      draftSyncAbortRef.current = controller;
      setDraftSyncStatus('checking');
      setVoiceError(null);

      const latestTurn = targetTurns[targetTurns.length - 1];
      if (!latestTurn) {
        setDraftSyncStatus('needs-manual-review');
        return;
      }
      const langHint =
        targetTurns.length === 1
          ? latestTurn.spokenLanguageCode
          : ownerLanguage === 'ta'
            ? 'ta-IN'
            : 'en-IN';

      try {
        const draft = await callExtractEndpoint(
          combined.text,
          langHint,
          latestTurn.capturedAt,
          controller.signal
        );

        if (!mountedRef.current || requestId !== draftSyncRequestIdRef.current) {
          return;
        }

        setExtracted(draft);
        const recalculated = recalculateDraftFromExtraction(
          draftRef.current,
          dirtyFieldsRef.current,
          draft,
          {
            timezone,
            turns: turnsRef.current,
            manualPreservedPhrases: manualPhrasesRef.current,
            removedPreservedPhrases: removedPhrasesRef.current,
          }
        );
        applyDraftState(recalculated.nextDraft);
        setManualConflicts(recalculated.manualConflicts);
        setDraftSyncStatus('synced');
        setVoiceNotice(null);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        if (!mountedRef.current || requestId !== draftSyncRequestIdRef.current) {
          return;
        }
        setDraftSyncStatus('error');
        setVoiceError(
          err instanceof Error
            ? err.message
            : 'Could not update ticket details from the latest turns. You can retry or edit manually.'
        );
      }
    },
    [applyDraftState, callExtractEndpoint, isGuest, ownerLanguage, storageMode, timezone]
  );

  /**
   * Appends a new turn (from recording or Wispr Flow / paste), runs instant per-clip
   * translation, and recalculates AI-suggested fields across all active turns.
   */
  const appendAndProcessTurn = useCallback(
    async (params: {
      speaker: DraftTurnSpeaker;
      spokenLanguageCode: string;
      originalText: string;
      capturedAt: string;
    }) => {
      const trimmed = params.originalText.trim();
      if (!trimmed) return;

      const turnId = createTurnId();
      const nextRev = 1;
      turnRevisionMapRef.current.set(turnId, nextRev);

      const newTurn: DraftConversationTurn = {
        id: turnId,
        speaker: params.speaker,
        spokenLanguageCode: params.spokenLanguageCode || 'unknown',
        originalText: trimmed,
        translatedText: trimmed,
        wasTranslated: false,
        capturedAt: params.capturedAt,
        translationPending: true,
        translationError: null,
        extractedSnapshot: null,
      };

      const nextTurns = [...turnsRef.current, newTurn];
      turnsRef.current = nextTurns;
      setTurns(nextTurns);
      setCapturedAt(params.capturedAt);
      setVoiceError(null);

      // Guest demo mode never calls authenticated AI extraction endpoints
      if (isGuest || storageMode === 'preview') {
        const localTurns = nextTurns.map((t) =>
          t.id === turnId ? { ...t, translationPending: false } : t
        );
        turnsRef.current = localTurns;
        setTurns(localTurns);
        setDraftSyncStatus('idle');
        return;
      }

      // Single-turn fast path: one /api/voice/extract call provides instant translation + full draft
      if (nextTurns.length === 1) {
        draftSyncRequestIdRef.current += 1;
        const requestId = draftSyncRequestIdRef.current;
        draftSyncAbortRef.current?.abort();
        const controller = new AbortController();
        draftSyncAbortRef.current = controller;
        setDraftSyncStatus('checking');

        try {
          const clipDraft = await callExtractEndpoint(
            trimmed,
            params.spokenLanguageCode || 'unknown',
            params.capturedAt,
            controller.signal
          );

          if (!mountedRef.current) return;
          const stillSameTurn =
            turnRevisionMapRef.current.get(turnId) === nextRev &&
            turnsRef.current.some((t) => t.id === turnId);

          if (stillSameTurn) {
            const snapshot = createTurnSnapshotFromDraft(clipDraft);
            const updated = turnsRef.current.map((t) =>
              t.id === turnId
                ? {
                    ...t,
                    spokenLanguageCode: clipDraft.spokenLanguageCode || t.spokenLanguageCode,
                    translatedText: clipDraft.translatedText || t.originalText,
                    wasTranslated: clipDraft.wasTranslated,
                    translationPending: false,
                    translationError: null,
                    extractedSnapshot: snapshot,
                  }
                : t
            );
            turnsRef.current = updated;
            setTurns(updated);
          }

          if (requestId !== draftSyncRequestIdRef.current) {
            return;
          }

          setExtracted(clipDraft);
          const recalculated = recalculateDraftFromExtraction(
            draftRef.current,
            dirtyFieldsRef.current,
            clipDraft,
            {
              timezone,
              turns: turnsRef.current,
              manualPreservedPhrases: manualPhrasesRef.current,
              removedPreservedPhrases: removedPhrasesRef.current,
            }
          );
          applyDraftState(recalculated.nextDraft);
          setManualConflicts(recalculated.manualConflicts);
          setDraftSyncStatus('synced');
          setVoiceNotice(null);
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') return;
          if (!mountedRef.current) return;
          const msg =
            err instanceof Error
              ? err.message
              : 'Could not translate or extract this clip. You can edit manually.';

          if (turnRevisionMapRef.current.get(turnId) === nextRev) {
            const updated = turnsRef.current.map((t) =>
              t.id === turnId
                ? { ...t, translationPending: false, translationError: null }
                : t
            );
            turnsRef.current = updated;
            setTurns(updated);
          }

          if (requestId === draftSyncRequestIdRef.current) {
            setDraftSyncStatus('error');
            setVoiceError(msg);
          }
        }
        return;
      }

      // Multi-turn path: mark checking right away (blocks Confirm and save while pending),
      // translate the new clip immediately, then recalculate from the full current turn list.
      draftSyncRequestIdRef.current += 1;
      const pendingTurnBatchId = draftSyncRequestIdRef.current;
      draftSyncAbortRef.current?.abort();
      setDraftSyncStatus('checking');

      try {
        const clipDraft = await callExtractEndpoint(
          trimmed,
          params.spokenLanguageCode || 'unknown',
          params.capturedAt
        );
        if (!mountedRef.current) return;

        const stillSameTurn =
          turnRevisionMapRef.current.get(turnId) === nextRev &&
          turnsRef.current.some((t) => t.id === turnId);

        if (stillSameTurn) {
          const snapshot = createTurnSnapshotFromDraft(clipDraft);
          const updated = turnsRef.current.map((t) =>
            t.id === turnId
              ? {
                  ...t,
                  spokenLanguageCode: clipDraft.spokenLanguageCode || t.spokenLanguageCode,
                  translatedText: clipDraft.translatedText || t.originalText,
                  wasTranslated: clipDraft.wasTranslated,
                  translationPending: false,
                  translationError: null,
                  extractedSnapshot: snapshot,
                }
              : t
          );
          turnsRef.current = updated;
          setTurns(updated);
        }
      } catch {
        if (!mountedRef.current) return;
        if (turnRevisionMapRef.current.get(turnId) === nextRev) {
          const updated = turnsRef.current.map((t) =>
            t.id === turnId
              ? {
                  ...t,
                  translationPending: false,
                  translationError: 'Translation unavailable — showing original wording.',
                }
              : t
          );
          turnsRef.current = updated;
          setTurns(updated);
        }
      }

      if (!mountedRef.current) return;
      // Only trigger full recalculation if no newer turn mutation superseded this turn addition
      if (pendingTurnBatchId === draftSyncRequestIdRef.current) {
        void recalculateFromTurns(turnsRef.current);
      }
    },
    [applyDraftState, callExtractEndpoint, isGuest, recalculateFromTurns, storageMode, timezone]
  );

  const handleEditTurn = useCallback(
    async (turnId: string, nextOriginalText: string) => {
      const trimmed = nextOriginalText.trim();
      if (!trimmed) return;
      const existing = turnsRef.current.find((t) => t.id === turnId);
      if (!existing) return;

      const nextRev = (turnRevisionMapRef.current.get(turnId) ?? 0) + 1;
      turnRevisionMapRef.current.set(turnId, nextRev);

      const updatedTurns = turnsRef.current.map((t) =>
        t.id === turnId
          ? {
              ...t,
              originalText: trimmed,
              translatedText: trimmed,
              wasTranslated: false,
              translationPending: true,
              translationError: null,
              extractedSnapshot: null,
            }
          : t
      );
      turnsRef.current = updatedTurns;
      setTurns(updatedTurns);

      if (isGuest || storageMode === 'preview') {
        const localUpdated = updatedTurns.map((t) =>
          t.id === turnId ? { ...t, translationPending: false } : t
        );
        turnsRef.current = localUpdated;
        setTurns(localUpdated);
        setDraftSyncStatus('idle');
        return;
      }

      draftSyncRequestIdRef.current += 1;
      const editBatchId = draftSyncRequestIdRef.current;
      draftSyncAbortRef.current?.abort();
      setDraftSyncStatus('checking');
      setVoiceError(null);

      try {
        const clipDraft = await callExtractEndpoint(
          trimmed,
          existing.spokenLanguageCode || 'unknown',
          existing.capturedAt
        );
        if (!mountedRef.current) return;
        if (
          turnRevisionMapRef.current.get(turnId) === nextRev &&
          turnsRef.current.some((t) => t.id === turnId)
        ) {
          const snapshot = createTurnSnapshotFromDraft(clipDraft);
          const refreshed = turnsRef.current.map((t) =>
            t.id === turnId
              ? {
                  ...t,
                  spokenLanguageCode: clipDraft.spokenLanguageCode || t.spokenLanguageCode,
                  translatedText: clipDraft.translatedText || t.originalText,
                  wasTranslated: clipDraft.wasTranslated,
                  translationPending: false,
                  translationError: null,
                  extractedSnapshot: snapshot,
                }
              : t
          );
          turnsRef.current = refreshed;
          setTurns(refreshed);
        }
      } catch {
        if (!mountedRef.current) return;
        if (turnRevisionMapRef.current.get(turnId) === nextRev) {
          const refreshed = turnsRef.current.map((t) =>
            t.id === turnId
              ? { ...t, translationPending: false, translationError: null }
              : t
          );
          turnsRef.current = refreshed;
          setTurns(refreshed);
        }
      }

      if (!mountedRef.current) return;
      if (editBatchId === draftSyncRequestIdRef.current) {
        void recalculateFromTurns(turnsRef.current);
      }
    },
    [callExtractEndpoint, isGuest, recalculateFromTurns, storageMode]
  );

  const handleDeleteTurn = useCallback(
    (turnId: string) => {
      turnRevisionMapRef.current.delete(turnId);
      const nextTurns = turnsRef.current.filter((t) => t.id !== turnId);
      turnsRef.current = nextTurns;
      setTurns(nextTurns);
      void recalculateFromTurns(nextTurns);
    },
    [recalculateFromTurns]
  );

  const handleLoadGuestSample = useCallback(() => {
    if (!isGuest && storageMode !== 'preview') return;
    const nowIso = new Date().toISOString();
    const sample = createGuestDemoSampleDraft(nowIso);
    setCapturedAt(nowIso);
    setCustomerReference(sample.customerReference);
    setGarment(sample.fields.garment);
    setAlteration(sample.fields.alteration);
    setAmount(sample.fields.measurement);
    const mappedUnit = applyUnitToDraft(sample.fields.unit);
    setUnit(mappedUnit.unit);
    setCustomUnit(mappedUnit.customUnit);
    setMethod(sample.fields.method);
    setPickupDeadline(sample.fields.pickupDeadline);
    setNotes(sample.fields.notes);
    setPreservedPhrases(sample.fields.preservedPhrases);
    turnsRef.current = sample.turns;
    setTurns(sample.turns);
    setExtracted(null);
    setManualConflicts([]);
    setResolvedConflictIds(new Set());
    setDraftSyncStatus('idle');
    setVoiceError(null);
    setVoiceNotice('Loaded fictional demo sample locally (no AI call). Click Review ticket or Type instead to edit.');
  }, [isGuest, storageMode]);

  // Audio transcription flow (reuses existing POST /api/voice/transcribe untouched)
  const transcribeRecordedBlob = useCallback(
    async (blob: Blob, clipSpeaker: DraftTurnSpeaker, clipLang: SarvamSttLanguageCode) => {
      if (isGuest || storageMode === 'preview') {
        setRecordingState('idle');
        setVoiceError(
          'Live voice transcription requires a signed-in shop account. Switch to Type instead in guest demo mode.'
        );
        return;
      }
      const validation = validateAudioUpload(blob.size, blob.type || recordedMimeRef.current);
      if (!validation.ok) {
        setRecordingState('idle');
        setVoiceError(validation.error);
        return;
      }

      setRecordingState('transcribing');
      setVoiceError(null);
      setVoiceNotice('Transcribing clip…');

      try {
        const token = await getAuthToken();
        const formData = new FormData();
        const ext = fileExtensionForAudioMime(validation.normalizedMime);
        formData.append('file', blob, `instruction.${ext}`);
        formData.append('languageCode', clipLang);

        const response = await fetch('/api/voice/transcribe', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        });

        const payload = (await response.json().catch(() => ({}))) as {
          transcript?: string;
          detectedLanguageCode?: string;
          capturedAt?: string;
          error?: string;
        };

        if (!response.ok || !payload.transcript) {
          throw new Error(
            payload.error ||
              'Could not transcribe the recording. Try again or use Type instead.'
          );
        }

        if (!mountedRef.current) return;

        const captureIso = payload.capturedAt || new Date().toISOString();
        const detectedCode = payload.detectedLanguageCode || clipLang;
        if (isValidSttLanguageCode(detectedCode)) {
          setSpokenLanguageCode(detectedCode);
        }

        setRecordingState('idle');
        setElapsedSeconds(0);
        setVoiceNotice(null);

        await appendAndProcessTurn({
          speaker: clipSpeaker,
          spokenLanguageCode: detectedCode,
          originalText: payload.transcript,
          capturedAt: captureIso,
        });
      } catch (err) {
        if (!mountedRef.current) return;
        setRecordingState('idle');
        setElapsedSeconds(0);
        setVoiceNotice(null);
        setVoiceError(
          err instanceof Error
            ? err.message
            : 'Transcription failed. Try again or switch to Type instead.'
        );
      }
    },
    [appendAndProcessTurn, getAuthToken, isGuest, storageMode]
  );

  const stopRecording = useCallback(
    (reason?: 'limit' | 'user') => {
      const recorder = mediaRecorderRef.current;
      if (!recorder || recorder.state === 'inactive') {
        releaseMicrophone();
        setRecordingState('idle');
        return;
      }
      if (reason === 'limit') {
        setVoiceNotice(`Reached ${MAX_RECORDING_SECONDS}s clip limit — transcribing now.`);
      }
      try {
        recorder.stop();
      } catch {
        releaseMicrophone();
        setRecordingState('idle');
      }
    },
    [releaseMicrophone]
  );

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    chunksRef.current = [];
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore stop failure
      }
    }
    releaseMicrophone();
    setRecordingState('idle');
    setElapsedSeconds(0);
    setVoiceNotice('Recording cancelled. Microphone released.');
    setVoiceError(null);
  }, [releaseMicrophone]);

  const startRecording = useCallback(async () => {
    setVoiceError(null);
    setVoiceNotice(null);

    if (isGuest || storageMode === 'preview') {
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMicUnavailableReason(
        'This browser does not support in-browser audio recording. Use Type instead or Paste / dictate below.'
      );
      return;
    }

    const mimeType = pickSupportedRecorderMime();
    if (!mimeType) {
      setMicUnavailableReason(
        'No compatible audio recording format was found in this browser. Use Type instead or Paste / dictate below.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      setMicUnavailableReason(null);
      mediaStreamRef.current = stream;
      setActiveStream(stream);
      chunksRef.current = [];
      cancelledRef.current = false;
      recordedMimeRef.current = mimeType;
      recordingSpeakerRef.current = speaker;
      recordingLangRef.current = spokenLanguageCode;

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, { mimeType });
      } catch {
        recorder = new MediaRecorder(stream);
        recordedMimeRef.current = recorder.mimeType || 'audio/webm';
      }

      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        releaseMicrophone();
        if (mountedRef.current) {
          setRecordingState('idle');
          setElapsedSeconds(0);
          setVoiceError('Recording stopped unexpectedly. Try again or use Type instead.');
        }
      };

      recorder.onstop = () => {
        const wasCancelled = cancelledRef.current;
        const collectedChunks = chunksRef.current;
        const finalMime = recorder.mimeType || recordedMimeRef.current || 'audio/webm';
        const clipSpeaker = recordingSpeakerRef.current;
        const clipLang = recordingLangRef.current;
        chunksRef.current = [];
        releaseMicrophone();

        if (!mountedRef.current || wasCancelled) {
          return;
        }

        const blob = new Blob(collectedChunks, { type: finalMime });
        void transcribeRecordedBlob(blob, clipSpeaker, clipLang);
      };

      recorder.start(250);
      setRecordingState('recording');
      setElapsedSeconds(0);

      const startedAt = Date.now();
      timerRef.current = setInterval(() => {
        const seconds = Math.floor((Date.now() - startedAt) / 1000);
        if (!mountedRef.current) return;
        setElapsedSeconds(seconds);
        if (seconds >= MAX_RECORDING_SECONDS) {
          stopRecording('limit');
        }
      }, 250);
    } catch (err) {
      releaseMicrophone();
      setRecordingState('idle');
      setElapsedSeconds(0);
      const mapped = mapMediaErrorMessage(err);
      if (mapped.unavailable) {
        setMicUnavailableReason(mapped.message);
      } else {
        setVoiceError(mapped.message);
      }
    }
  }, [isGuest, releaseMicrophone, speaker, spokenLanguageCode, stopRecording, storageMode, transcribeRecordedBlob]);

  const handleRetryMic = useCallback(() => {
    setMicUnavailableReason(null);
    void startRecording();
  }, [startRecording]);

  // Safe mode switching & navigation when recording is active
  const requestSwitchToManual = useCallback(() => {
    if (recordingState === 'recording') {
      setPendingSwitch('manual');
      return;
    }
    setPreviousCaptureView('manual');
    setView('manual');
  }, [recordingState]);

  const requestBackToDashboard = useCallback(() => {
    if (recordingState === 'recording') {
      setPendingSwitch('dashboard');
      return;
    }
    void router.push('/dashboard');
  }, [recordingState, router]);

  const handleConfirmSwitchStopAndKeep = useCallback(() => {
    const target = pendingSwitch;
    setPendingSwitch(null);
    stopRecording('user');
    if (target === 'manual') {
      setPreviousCaptureView('manual');
      setView('manual');
    }
  }, [pendingSwitch, stopRecording]);

  const handleConfirmSwitchDiscard = useCallback(() => {
    const target = pendingSwitch;
    setPendingSwitch(null);
    cancelRecording();
    if (target === 'manual') {
      setPreviousCaptureView('manual');
      setView('manual');
    } else if (target === 'dashboard') {
      void router.push('/dashboard');
    }
  }, [cancelRecording, pendingSwitch, router]);

  // Field change handlers (mark edited fields dirty so recalculation preserves manual work)
  const markDirty = useCallback((field: MergeFieldKey) => {
    dirtyFieldsRef.current.add(field);
  }, []);

  const handleGarmentChange = useCallback(
    (v: string) => {
      markDirty('garment');
      setGarment(v);
      if (saveError) setSaveError(null);
    },
    [markDirty, saveError]
  );

  const handleAlterationChange = useCallback(
    (v: string) => {
      markDirty('alteration');
      setAlteration(v);
      if (saveError) setSaveError(null);
    },
    [markDirty, saveError]
  );

  const handleAmountChange = useCallback(
    (v: string) => {
      markDirty('amount');
      setAmount(v);
      if (saveError) setSaveError(null);
    },
    [markDirty, saveError]
  );

  const handleUnitChange = useCallback(
    (v: string) => {
      markDirty('unit');
      setUnit(v);
    },
    [markDirty]
  );

  const handleCustomUnitChange = useCallback(
    (v: string) => {
      markDirty('unit');
      setCustomUnit(v);
    },
    [markDirty]
  );

  const handleMethodChange = useCallback(
    (v: string) => {
      markDirty('method');
      setMethod(v);
      if (saveError) setSaveError(null);
    },
    [markDirty, saveError]
  );

  const handlePickupDeadlineChange = useCallback(
    (v: string) => {
      markDirty('pickupDeadline');
      setPickupDeadline(v);
    },
    [markDirty]
  );

  const handleNotesChange = useCallback(
    (v: string) => {
      markDirty('notes');
      setNotes(v);
    },
    [markDirty]
  );

  const handleRemovePreservedPhrase = useCallback((phrase: string) => {
    removedPhrasesRef.current.add(phrase.toLowerCase());
    manualPhrasesRef.current.delete(phrase);
    setPreservedPhrases((prev) => prev.filter((p) => p !== phrase));
  }, []);

  const handleApplyCustomerReference = useCallback((value: string) => {
    setCustomerReference(value.trim().slice(0, 60));
  }, []);

  // Conflict resolution on Review
  const criticalConflicts = useMemo(
    () =>
      detectCriticalConflicts({
        turns,
        extracted,
        manualConflicts,
        resolvedConflictIds,
      }),
    [extracted, manualConflicts, resolvedConflictIds, turns]
  );

  const handleSelectConflictOption = useCallback(
    (conflict: CriticalConflict, option: CriticalConflictOption) => {
      switch (conflict.field) {
        case 'garment':
          dirtyFieldsRef.current.add('garment');
          setGarment(option.value);
          break;
        case 'alteration':
          dirtyFieldsRef.current.add('alteration');
          setAlteration(option.value);
          break;
        case 'amount':
          dirtyFieldsRef.current.add('amount');
          setAmount(option.value);
          if (option.unitValue) {
            dirtyFieldsRef.current.add('unit');
            const mapped = applyUnitToDraft(option.unitValue);
            setUnit(mapped.unit);
            setCustomUnit(mapped.customUnit);
          }
          break;
        case 'unit': {
          dirtyFieldsRef.current.add('unit');
          const mapped = applyUnitToDraft(option.value);
          setUnit(mapped.unit);
          setCustomUnit(mapped.customUnit);
          break;
        }
        case 'method':
          dirtyFieldsRef.current.add('method');
          setMethod(option.value);
          break;
        case 'pickupDeadline':
          dirtyFieldsRef.current.add('pickupDeadline');
          setPickupDeadline(option.value);
          break;
        case 'notes':
          dirtyFieldsRef.current.add('notes');
          setNotes(option.value);
          break;
        default:
          break;
      }

      setResolvedConflictIds((prev) => {
        const next = new Set(prev);
        next.add(conflict.id);
        return next;
      });
      if (conflict.field !== 'instruction') {
        setManualConflicts((prev) => prev.filter((c) => c.field !== conflict.field));
      }
      if (saveError) setSaveError(null);
    },
    [saveError]
  );

  const handleAcknowledgeConflict = useCallback((conflictId: string) => {
    setResolvedConflictIds((prev) => {
      const next = new Set(prev);
      next.add(conflictId);
      return next;
    });
  }, []);

  const combinedTurns = useMemo(() => buildCombinedTurnsTranscript(turns), [turns]);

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

  const canReviewFromVoice = useMemo(() => {
    return (
      turns.length > 0 ||
      Boolean(
        garment.trim() ||
          alteration.trim() ||
          amount.trim() ||
          method.trim() ||
          notes.trim()
      )
    );
  }, [alteration, amount, garment, method, notes, turns.length]);

  if (!shop) return null;

  const handleSave = async (modeAction: 'awaiting' | 'confirm') => {
    if (submittingLockRef.current) return;

    // Confirm and save is strictly blocked while latest turns check is pending or conflicts are unresolved
    if (modeAction === 'confirm') {
      if (draftSyncStatus === 'checking') {
        setSaveError(
          'Latest turns are still being checked. Wait a moment or use Save as awaiting.'
        );
        return;
      }
      if (criticalConflicts.length > 0) {
        setSaveError(
          'Resolve the highlighted conflicts before confirming, or use Save as awaiting.'
        );
        return;
      }
    }

    if (!garment.trim() || !alteration.trim() || !amount.trim() || !method.trim()) {
      setSaveError(
        'Please fill in requested garment, alteration, amount, and method before saving.'
      );
      return;
    }

    submittingLockRef.current = true;
    setSubmitting(modeAction);
    setSaveError(null);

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
    const hasTurns = turns.length > 0;
    const rawCombinedOriginal = turns
      .map((t, i) => `Turn ${i + 1} (${t.speaker === 'owner' ? 'Tailor' : 'Customer'}): ${t.originalText.trim()}`)
      .join('\n');

    const spokenLanguage = hasTurns
      ? extracted?.spokenLanguage ||
        mapBcp47ToFirestoreLanguage(
          turns[0]?.spokenLanguageCode || spokenLanguageCode,
          rawCombinedOriginal
        )
      : ownerLanguage;

    const originalTranscriptToSave = hasTurns ? rawCombinedOriginal : summary;
    const translatedTextToSave = hasTurns
      ? combinedTurns.text || rawCombinedOriginal
      : summary;

    try {
      const created = await createTicketWithRevision(storageMode, shop.shopId, {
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
        turns: buildTurnsForPersistence(turns, ownerLanguage),
        modeAction,
      });

      await router.replace(`/tickets/${created.ticket.ticketId}`);
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Could not save the ticket right now. You can safely retry without creating duplicates.'
      );
      submittingLockRef.current = false;
      setSubmitting(null);
    }
  };

  const sharedFieldProps = {
    customerReference,
    onCustomerReferenceChange: setCustomerReference,
    garment,
    onGarmentChange: handleGarmentChange,
    alteration,
    onAlterationChange: handleAlterationChange,
    amount,
    onAmountChange: handleAmountChange,
    unit,
    onUnitChange: handleUnitChange,
    customUnit,
    onCustomUnitChange: handleCustomUnitChange,
    method,
    onMethodChange: handleMethodChange,
    pickupDeadline,
    onPickupDeadlineChange: handlePickupDeadlineChange,
    notes,
    onNotesChange: handleNotesChange,
    preservedPhrases,
    onRemovePreservedPhrase: handleRemovePreservedPhrase,
    extracted,
    timezone,
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--fx-cream)] text-[var(--fx-ink)]">
        {/* Dedicated compact fixed workspace header matching Before the Cut signed-in styling */}
        <header className="shrink-0 border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream)] pt-[env(safe-area-inset-top)]">
          <div className="mx-auto flex min-h-14 sm:min-h-16 max-w-[1440px] items-center justify-between gap-2.5 px-4 py-2 sm:px-8 lg:px-12">
            {/* Left: Back to dashboard (Voice/Manual) or Back to capture view (Review) */}
            {view === 'review' ? (
              <button
                type="button"
                onClick={() => setView(previousCaptureView)}
                className="fx-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-2 -ml-2 text-sm font-semibold text-[var(--fx-ink-muted)] hover:text-[var(--fx-ink)] whitespace-nowrap"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {previousCaptureView === 'voice' ? 'Back to voice' : 'Back to manual'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={requestBackToDashboard}
                className="fx-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-2 -ml-2 text-sm font-semibold text-[var(--fx-ink-muted)] hover:text-[var(--fx-ink)] whitespace-nowrap"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Back to dashboard</span>
                <span className="sm:hidden">Dashboard</span>
              </button>
            )}

            {/* Center title + subtle shop context */}
            <div className="min-w-0 text-center">
              <div className="flex items-center justify-center gap-2">
                <h1 className="truncate text-[16px] sm:text-[18px] font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]">
                  {view === 'review' ? 'Review ticket' : 'New ticket'}
                </h1>
                {isGuest && (
                  <span className="inline-flex shrink-0 items-center rounded-[5px] border border-[var(--fx-ink)]/40 bg-[var(--fx-gold)]/55 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.04em] text-[var(--fx-ink)]">
                    Guest demo
                  </span>
                )}
              </div>
              <p className="hidden sm:block truncate text-[11px] font-medium text-[var(--fx-ink-muted)]">
                {shop.shopName} · <span className="font-mono tabular-nums">{shop.shopCode}</span>
              </p>
            </div>

            {/* Right: Mode switcher */}
            {view === 'voice' && (
              <button
                type="button"
                onClick={requestSwitchToManual}
                className="fx-focus inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/30 bg-[var(--fx-cream-card)] px-3 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-[var(--fx-ink)] whitespace-nowrap transition-colors duration-150 hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35"
              >
                <Keyboard className="h-4 w-4 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                <span>Type instead</span>
              </button>
            )}

            {view === 'manual' && (
              <button
                type="button"
                onClick={() => {
                  setPreviousCaptureView('voice');
                  setView('voice');
                }}
                className="fx-focus inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/30 bg-[var(--fx-cream-card)] px-3 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-[var(--fx-ink)] whitespace-nowrap transition-colors duration-150 hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35"
              >
                <Mic className="h-4 w-4 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                <span>Back to voice</span>
              </button>
            )}

            {view === 'review' && (
              <button
                type="button"
                onClick={() => {
                  const target = previousCaptureView === 'voice' ? 'manual' : 'voice';
                  setPreviousCaptureView(target);
                  setView(target);
                }}
                className="fx-focus inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/30 bg-[var(--fx-cream-card)] px-3 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-[var(--fx-ink)] whitespace-nowrap transition-colors duration-150 hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35"
              >
                {previousCaptureView === 'voice' ? (
                  <>
                    <Keyboard className="h-4 w-4 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                    <span className="hidden sm:inline">Manual view</span>
                    <span className="sm:hidden">Manual</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                    <span className="hidden sm:inline">Add voice</span>
                    <span className="sm:hidden">Voice</span>
                  </>
                )}
              </button>
            )}
          </div>
        </header>

        {/* Active screen inside the fixed-height shell */}
        <main className="flex flex-1 min-h-0 flex-col overflow-hidden">
          {view === 'voice' && (
            <VoiceCaptureStage
              isGuest={isGuest}
              onLoadGuestSample={handleLoadGuestSample}
              speaker={speaker}
              onSpeakerChange={setSpeaker}
              spokenLanguageCode={spokenLanguageCode}
              onSpokenLanguageCodeChange={setSpokenLanguageCode}
              recordingState={recordingState}
              elapsedSeconds={elapsedSeconds}
              activeStream={activeStream}
              micUnavailableReason={micUnavailableReason}
              voiceError={voiceError}
              voiceNotice={voiceNotice}
              draftSyncStatus={draftSyncStatus}
              combinedTranscriptLength={combinedTurns.length}
              turns={turns}
              timezone={timezone}
              canReview={canReviewFromVoice}
              onStartRecording={() => void startRecording()}
              onStopRecording={() => stopRecording('user')}
              onCancelRecording={cancelRecording}
              onRetryMic={handleRetryMic}
              onAddTextTurn={(text) =>
                void appendAndProcessTurn({
                  speaker,
                  spokenLanguageCode,
                  originalText: text,
                  capturedAt: new Date().toISOString(),
                })
              }
              onEditTurn={(id, text) => void handleEditTurn(id, text)}
              onDeleteTurn={handleDeleteTurn}
              onSwitchToManual={requestSwitchToManual}
              onGoToReview={() => {
                setPreviousCaptureView('voice');
                setSaveError(null);
                setView('review');
              }}
              onRetryLastSync={() => void recalculateFromTurns(turnsRef.current)}
            />
          )}

          {view === 'manual' && (
            <ManualEntryStage
              capturedAt={capturedAt}
              turnsCount={turns.length}
              onGoToReview={() => {
                setPreviousCaptureView('manual');
                setSaveError(null);
                setView('review');
              }}
              onBackToVoice={() => {
                setPreviousCaptureView('voice');
                setView('voice');
              }}
              {...sharedFieldProps}
            />
          )}

          {view === 'review' && (
            <TicketReviewStage
              capturedAt={capturedAt}
              previewSummary={previewSummary}
              resolvedUnit={resolvedUnit}
              turns={turns}
              draftSyncStatus={draftSyncStatus}
              combinedTranscriptLength={combinedTurns.length}
              criticalConflicts={criticalConflicts}
              onSelectConflictOption={handleSelectConflictOption}
              onAcknowledgeConflict={handleAcknowledgeConflict}
              onApplyCustomerReference={handleApplyCustomerReference}
              onRetrySync={() => void recalculateFromTurns(turnsRef.current)}
              submitting={submitting}
              saveError={saveError}
              onSave={(modeAction) => void handleSave(modeAction)}
              {...sharedFieldProps}
            />
          )}
        </main>

        {/* Safe transition modal when attempting to switch modes or leave while recording */}
        {pendingSwitch && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="recording-switch-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          >
            <div className="w-full max-w-md rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-5 sm:p-6 fx-editorial-shadow space-y-4">
              <div className="space-y-1.5">
                <h2
                  id="recording-switch-title"
                  className="text-lg font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]"
                >
                  Recording in progress (00:{String(Math.min(elapsedSeconds, MAX_RECORDING_SECONDS)).padStart(2, '0')})
                </h2>
                <p className="text-sm leading-relaxed text-[var(--fx-ink-muted)]">
                  {pendingSwitch === 'manual'
                    ? 'Stop and keep this clip while switching to manual entry, or discard the clip and release the microphone.'
                    : 'Leaving this ticket will discard the active recording and release the microphone.'}
                </p>
              </div>

              <div className="flex flex-col gap-2.5 pt-1">
                {pendingSwitch === 'manual' && (
                  <button
                    type="button"
                    onClick={handleConfirmSwitchStopAndKeep}
                    className="fx-focus inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-4 py-2.5 text-sm font-bold text-[var(--fx-cream)] hover:bg-[#2A2724]"
                  >
                    Stop &amp; keep clip, switch to manual
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleConfirmSwitchDiscard}
                  className="fx-focus inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] border-[1.5px] border-red-700 bg-red-50 px-4 py-2.5 text-sm font-bold text-red-900 hover:bg-red-100"
                >
                  {pendingSwitch === 'manual'
                    ? 'Discard clip & switch to manual'
                    : 'Discard clip & leave to dashboard'}
                </button>

                <button
                  type="button"
                  onClick={() => setPendingSwitch(null)}
                  className="fx-focus inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] border border-[var(--fx-ink)]/35 bg-white px-4 py-2.5 text-sm font-semibold text-[var(--fx-ink)] hover:border-[var(--fx-ink)]"
                >
                  Keep recording
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </MotionConfig>
  );
}

export function NewTicketClient() {
  return (
    <ProtectedWorkspaceShell variant="focused">
      <NewTicketInner />
    </ProtectedWorkspaceShell>
  );
}
