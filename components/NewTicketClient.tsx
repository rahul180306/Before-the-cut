"use client";


import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MotionConfig } from 'motion/react';
import { ArrowLeft, Keyboard, Mic, RotateCcw, WifiOff } from 'lucide-react';
import { useAuth } from './AuthProvider';
import { useLocale } from './LocaleProvider';
import { LanguageSwitcher } from './LanguageSwitcher';
import { useMicCoordinator } from './MicCoordinatorProvider';
import { useOnlineStatus } from '@/lib/use-online-status';
import { ProtectedWorkspaceShell } from './ProtectedWorkspaceShell';
import {
  VoiceCaptureStage,
  type DraftSyncStatus,
  type VoiceRecordingState,
  type VoiceSttEngineChoice,
} from './new-ticket/VoiceCaptureStage';
import {
  GeminiLiveBrowserSession,
  type GeminiLiveConnectionState,
} from '@/lib/gemini-live-client';
import { ManualEntryStage } from './new-ticket/ManualEntryStage';
import { TicketReviewStage } from './new-ticket/TicketReviewStage';
import { createTicketWithRevision } from '@/lib/ticket-store';
import { createGuestDemoSampleDraft } from '@/lib/guest-session';
import {
  buildInstructionSummary,
  sanitizeAlterationFields,
} from '@/lib/types';
import {
  applyTargetedAnswerToDraft,
  applyUnitToDraft,
  buildCombinedTurnsTranscript,
  buildTurnsForPersistence,
  classifyMicrophoneError,
  classifyVoiceApiError,
  createBlankDraftState,
  createTurnSnapshotFromDraft,
  deriveNextIntakeQuestion,
  detectCriticalConflicts,
  fileExtensionForAudioMime,
  isExtractedVoiceDraft,
  isValidSttLanguageCode,
  mapBcp47ToFirestoreLanguage,
  MAX_RECORDING_SECONDS,
  normalizePreservedPhraseKey,
  PREFERRED_RECORDER_MIME_TYPES,
  recalculateDraftFromExtraction,
  validateAudioUpload,
  validateTranscriptInput,
  type ClassifiedVoiceApiError,
  type CriticalConflict,
  type CriticalConflictOption,
  type DraftConversationTurn,
  type DraftTurnSpeaker,
  type ExtractedVoiceDraft,
  type FieldConflict,
  type FormDraftState,
  type IntakeFollowUpQuestion,
  type IntakeQuestionTarget,
  type MergeFieldKey,
  type MicIssueState,
  type SarvamSttLanguageCode,
  type VoiceApiErrorKind,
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

class VoiceRequestError extends Error {
  readonly classified: ClassifiedVoiceApiError;

  constructor(classified: ClassifiedVoiceApiError) {
    super(classified.message);
    this.name = 'VoiceRequestError';
    this.classified = classified;
  }
}

function isRunningInEmbeddedFrame(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function mapMediaErrorState(err: unknown): MicIssueState {
  const isEmbeddedFrame = isRunningInEmbeddedFrame();
  const isSecureContext =
    typeof window !== 'undefined' ? window.isSecureContext !== false : true;
  return classifyMicrophoneError(err, { isEmbeddedFrame, isSecureContext });
}

function NewTicketInner() {
  const { shop, firebaseUser, storageMode, isGuest } = useAuth();
  const { t } = useLocale();
  const { acquireMic, releaseMic } = useMicCoordinator();
  const isOnline = useOnlineStatus();
  const router = useRouter();

  // Stable idempotency key + monotonic session guard so stale requests never cross drafts
  const clientTicketIdRef = useRef<string>(createIdempotentTicketId());
  const draftSessionIdRef = useRef<number>(1);
  const submittingLockRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);

  // Navigation & view state (Voice is the default and only screen visible on entry)
  const [view, setView] = useState<WorkspaceView>('voice');
  const [previousCaptureView, setPreviousCaptureView] = useState<'voice' | 'manual'>('voice');
  const [pendingSwitch, setPendingSwitch] = useState<PendingRecordingSwitch>(null);
  const [pendingDiscard, setPendingDiscard] = useState(false);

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
  const [dirtyFieldsState, setDirtyFieldsState] = useState<ReadonlySet<MergeFieldKey>>(
    () => new Set()
  );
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
  const [sttProvider, setSttProvider] = useState<VoiceSttEngineChoice>('auto');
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
  const [micIssue, setMicIssue] = useState<MicIssueState | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceErrorKind, setVoiceErrorKind] = useState<VoiceApiErrorKind | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [loadedFromDemoSample, setLoadedFromDemoSample] = useState(false);

  // Opt-in Gemini 3.8 Live bilateral counter conversation state
  const [liveState, setLiveState] = useState<GeminiLiveConnectionState>('idle');
  const [liveUserPartial, setLiveUserPartial] = useState('');
  const [liveModelMessage, setLiveModelMessage] = useState('');
  const [liveModelSpeaking, setLiveModelSpeaking] = useState(false);
  const liveSessionRef = useRef<GeminiLiveBrowserSession | null>(null);
  const liveTokenAbortRef = useRef<AbortController | null>(null);
  const liveSpeakerRef = useRef<DraftTurnSpeaker>(speaker);
  const liveLangRef = useRef<SarvamSttLanguageCode>(spokenLanguageCode);

  useEffect(() => {
    liveSpeakerRef.current = speaker;
  }, [speaker]);

  useEffect(() => {
    liveLangRef.current = spokenLanguageCode;
  }, [spokenLanguageCode]);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelledRef = useRef<boolean>(false);
  const recordedMimeRef = useRef<string>('audio/webm');
  const recordingSpeakerRef = useRef<DraftTurnSpeaker>('customer');
  const recordingLangRef = useRef<SarvamSttLanguageCode>('unknown');
  const recordingTargetFieldRef = useRef<IntakeQuestionTarget | null>(null);
  const activeQuestionRef = useRef<IntakeFollowUpQuestion | null>(null);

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
    releaseMic('new-ticket');
  }, [releaseMic]);

  const stopLiveHardwareOnly = useCallback(() => {
    liveTokenAbortRef.current?.abort();
    liveTokenAbortRef.current = null;
    if (liveSessionRef.current) {
      try {
        liveSessionRef.current.stop();
      } catch {
        // Ignore teardown error
      }
      liveSessionRef.current = null;
    }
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
      setMicIssue({
        kind: 'unsupported-browser',
        title: 'In-browser recording is unavailable',
        message:
          'This browser does not support in-browser audio recording. Use Type instead or Paste / dictate below.',
        canRetryMic: false,
      });
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
      draftSyncAbortRef.current?.abort();
      stopLiveHardwareOnly();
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
  }, [releaseMicrophone, stopLiveHardwareOnly]);

  const getAuthToken = useCallback(async (): Promise<string> => {
    if (!firebaseUser) {
      throw new VoiceRequestError(
        classifyVoiceApiError({
          status: 401,
          code: 'AUTH_REQUIRED',
          serverError: 'Your shop session is not active. Please sign in again.',
          phase: 'extract',
        })
      );
    }
    return firebaseUser.getIdToken();
  }, [firebaseUser]);

  const applyDraftState = useCallback((nextDraft: FormDraftState) => {
    setCustomerReference(nextDraft.customerReference);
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

  /**
   * Cleanly isolates and resets the workspace to a blank ticket with a fresh clientTicketId
   * and incremented draftSessionIdRef so no in-flight async request can cross drafts.
   */
  const resetToBlankDraft = useCallback(() => {
    draftSessionIdRef.current += 1;
    draftSyncRequestIdRef.current += 1;
    draftSyncAbortRef.current?.abort();
    draftSyncAbortRef.current = null;
    turnRevisionMapRef.current.clear();

    stopLiveHardwareOnly();
    setLiveState('idle');
    setLiveUserPartial('');
    setLiveModelMessage('');
    setLiveModelSpeaking(false);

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

    const blank = createBlankDraftState();
    draftRef.current = blank;
    applyDraftState(blank);
    dirtyFieldsRef.current.clear();
    setDirtyFieldsState(new Set());
    manualPhrasesRef.current.clear();
    removedPhrasesRef.current.clear();

    turnsRef.current = [];
    setTurns([]);
    setExtracted(null);
    setManualConflicts([]);
    setResolvedConflictIds(new Set());
    setDraftSyncStatus('idle');
    setLoadedFromDemoSample(false);
    setVoiceError(null);
    setVoiceErrorKind(null);
    setVoiceNotice(null);
    setSaveError(null);
    setPendingDiscard(false);
    setPendingSwitch(null);

    clientTicketIdRef.current = createIdempotentTicketId();
    setCapturedAt(new Date().toISOString());
    setPreviousCaptureView('voice');
    setView('voice');
  }, [applyDraftState, releaseMicrophone, stopLiveHardwareOnly]);

  const callExtractEndpoint = useCallback(
    async (
      textToExtract: string,
      langCode: string,
      captureIso: string,
      signal?: AbortSignal
    ): Promise<ExtractedVoiceDraft> => {
      if (isGuest || storageMode === 'preview') {
        throw new VoiceRequestError(
          classifyVoiceApiError({
            status: 401,
            code: 'AUTH_REQUIRED',
            serverError:
              'Live AI extraction requires a signed-in shop account. Use Type instead in guest demo mode.',
            phase: 'extract',
          })
        );
      }
      const validated = validateTranscriptInput(textToExtract);
      if (!validated.ok) {
        throw new VoiceRequestError(
          classifyVoiceApiError({
            status: 400,
            code: 'INVALID_INPUT',
            serverError: validated.error,
            phase: 'extract',
          })
        );
      }
      const token = await getAuthToken();
      let response: Response;
      try {
        response = await fetch('/api/voice/extract', {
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
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw err;
        }
        throw new VoiceRequestError(
          classifyVoiceApiError({
            status: 0,
            code: 'NETWORK_ERROR',
            phase: 'extract',
          })
        );
      }

      const rawPayload = (await response.json().catch(() => null)) as
        | Record<string, unknown>
        | null;
      const serverError =
        rawPayload && typeof rawPayload['error'] === 'string' && rawPayload['error'].trim()
          ? rawPayload['error'].trim()
          : '';
      const serverCode =
        rawPayload && typeof rawPayload['code'] === 'string' && rawPayload['code'].trim()
          ? rawPayload['code'].trim()
          : '';

      if (!response.ok) {
        throw new VoiceRequestError(
          classifyVoiceApiError({
            status: response.status,
            code: serverCode,
            serverError,
            phase: 'extract',
          })
        );
      }

      if (!isExtractedVoiceDraft(rawPayload)) {
        throw new VoiceRequestError(
          classifyVoiceApiError({
            status: 502,
            code: 'INVALID_DRAFT',
            serverError:
              serverError ||
              'Extraction returned an unexpected response. Your transcript is preserved — you can edit the fields manually.',
            phase: 'extract',
          })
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
      const sessionId = draftSessionIdRef.current;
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

        if (
          !mountedRef.current ||
          sessionId !== draftSessionIdRef.current ||
          requestId !== draftSyncRequestIdRef.current
        ) {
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
        draftRef.current = recalculated.nextDraft;
        applyDraftState(recalculated.nextDraft);
        setManualConflicts(recalculated.manualConflicts);
        setDraftSyncStatus('synced');
        setVoiceError(null);
        setVoiceErrorKind(null);
        setVoiceNotice(null);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        if (
          !mountedRef.current ||
          sessionId !== draftSessionIdRef.current ||
          requestId !== draftSyncRequestIdRef.current
        ) {
          return;
        }
        setDraftSyncStatus('error');
        if (err instanceof VoiceRequestError) {
          setVoiceError(err.classified.message);
          setVoiceErrorKind(err.classified.kind);
        } else {
          setVoiceError(
            err instanceof Error
              ? err.message
              : 'Could not update ticket details from the latest turns. You can retry or edit manually.'
          );
          setVoiceErrorKind('temporary');
        }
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
      answeredField?: IntakeQuestionTarget;
    }) => {
      const trimmed = params.originalText.trim();
      if (!trimmed) return;

      const sessionId = draftSessionIdRef.current;

      // Apply direct short answers to the targeted field immediately so visible editable fields
      // update right away (including in Guest demo or if extraction temporarily fails).
      // Targeted conversation replies are NOT manual form edits, so do not mark them dirty.
      if (params.answeredField && params.answeredField !== 'conflict') {
        const targeted = applyTargetedAnswerToDraft(
          draftRef.current,
          params.answeredField,
          trimmed
        );
        if (targeted.updatedFields.length > 0) {
          draftRef.current = targeted.nextDraft;
          applyDraftState(targeted.nextDraft);
        }
      }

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
        ...(params.answeredField ? { answeredField: params.answeredField } : {}),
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

          if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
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
          draftRef.current = recalculated.nextDraft;
          applyDraftState(recalculated.nextDraft);
          setManualConflicts(recalculated.manualConflicts);
          setDraftSyncStatus('synced');
          setVoiceError(null);
          setVoiceErrorKind(null);
          setVoiceNotice(null);
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') return;
          if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
          const msg =
            err instanceof Error
              ? err.message
              : 'Could not translate or extract this clip. You can edit manually.';
          const kind: VoiceApiErrorKind =
            err instanceof VoiceRequestError ? err.classified.kind : 'temporary';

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
            setVoiceErrorKind(kind);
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

      let skipFullRecalcError: VoiceRequestError | null = null;
      try {
        const clipDraft = await callExtractEndpoint(
          trimmed,
          params.spokenLanguageCode || 'unknown',
          params.capturedAt
        );
        if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;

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
      } catch (err) {
        if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
        if (err instanceof VoiceRequestError && !err.classified.retryable) {
          skipFullRecalcError = err;
        }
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

      if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
      if (skipFullRecalcError) {
        if (pendingTurnBatchId === draftSyncRequestIdRef.current) {
          setDraftSyncStatus('error');
          setVoiceError(skipFullRecalcError.classified.message);
          setVoiceErrorKind(skipFullRecalcError.classified.kind);
        }
        return;
      }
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

      const sessionId = draftSessionIdRef.current;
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
      const controller = new AbortController();
      draftSyncAbortRef.current = controller;
      setDraftSyncStatus('checking');
      setVoiceError(null);
      setVoiceErrorKind(null);

      // Single-turn edit fast path: one /api/voice/extract call updates both turn & draft without duplicate requests
      if (updatedTurns.length === 1) {
        try {
          const clipDraft = await callExtractEndpoint(
            trimmed,
            existing.spokenLanguageCode || 'unknown',
            existing.capturedAt,
            controller.signal
          );
          if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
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

          if (editBatchId !== draftSyncRequestIdRef.current) {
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
          draftRef.current = recalculated.nextDraft;
          applyDraftState(recalculated.nextDraft);
          setManualConflicts(recalculated.manualConflicts);
          setDraftSyncStatus('synced');
          setVoiceError(null);
          setVoiceErrorKind(null);
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') return;
          if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
          if (turnRevisionMapRef.current.get(turnId) === nextRev) {
            const refreshed = turnsRef.current.map((t) =>
              t.id === turnId
                ? { ...t, translationPending: false, translationError: null }
                : t
            );
            turnsRef.current = refreshed;
            setTurns(refreshed);
          }
          if (editBatchId === draftSyncRequestIdRef.current) {
            setDraftSyncStatus('error');
            if (err instanceof VoiceRequestError) {
              setVoiceError(err.classified.message);
              setVoiceErrorKind(err.classified.kind);
            } else {
              setVoiceError(
                err instanceof Error
                  ? err.message
                  : 'Could not update ticket details from your edit. Your wording is preserved.'
              );
              setVoiceErrorKind('temporary');
            }
          }
        }
        return;
      }

      let nonRetryableEditError: VoiceRequestError | null = null;
      try {
        const clipDraft = await callExtractEndpoint(
          trimmed,
          existing.spokenLanguageCode || 'unknown',
          existing.capturedAt,
          controller.signal
        );
        if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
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
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
        if (err instanceof VoiceRequestError && !err.classified.retryable) {
          nonRetryableEditError = err;
        }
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

      if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
      if (nonRetryableEditError) {
        if (editBatchId === draftSyncRequestIdRef.current) {
          setDraftSyncStatus('error');
          setVoiceError(nonRetryableEditError.classified.message);
          setVoiceErrorKind(nonRetryableEditError.classified.kind);
        }
        return;
      }
      if (editBatchId === draftSyncRequestIdRef.current) {
        void recalculateFromTurns(turnsRef.current);
      }
    },
    [applyDraftState, callExtractEndpoint, isGuest, recalculateFromTurns, storageMode, timezone]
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
    setLoadedFromDemoSample(true);
    setVoiceError(null);
    setVoiceNotice('Loaded fictional demo sample locally (no AI call; excluded from real-account import). Click Review ticket or Type instead to edit.');
  }, [isGuest, storageMode]);

  // Audio transcription flow (reuses existing POST /api/voice/transcribe untouched)
  const transcribeRecordedBlob = useCallback(
    async (
      blob: Blob,
      clipSpeaker: DraftTurnSpeaker,
      clipLang: SarvamSttLanguageCode,
      clipTargetField: IntakeQuestionTarget | null,
      sessionId: number
    ) => {
      if (sessionId !== draftSessionIdRef.current) return;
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
      setVoiceErrorKind(null);
      setVoiceNotice('Transcribing clip…');

      try {
        const token = await getAuthToken();
        const formData = new FormData();
        const ext = fileExtensionForAudioMime(validation.normalizedMime);
        formData.append('file', blob, `instruction.${ext}`);
        formData.append('languageCode', clipLang);
        if (sttProvider !== 'auto') {
          formData.append('provider', sttProvider);
        }

        let response: Response;
        try {
          response = await fetch('/api/voice/transcribe', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
            },
            body: formData,
          });
        } catch {
          throw new VoiceRequestError(
            classifyVoiceApiError({
              status: 0,
              code: 'NETWORK_ERROR',
              phase: 'transcribe',
            })
          );
        }

        const payload = (await response.json().catch(() => ({}))) as {
          transcript?: string;
          detectedLanguageCode?: string;
          capturedAt?: string;
          error?: string;
          code?: string;
        };

        if (!response.ok || !payload.transcript) {
          throw new VoiceRequestError(
            classifyVoiceApiError({
              status: response.ok ? 422 : response.status,
              code: payload.code,
              serverError: payload.error,
              phase: 'transcribe',
            })
          );
        }

        if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;

        const captureIso = payload.capturedAt || new Date().toISOString();
        const detectedCode = payload.detectedLanguageCode || clipLang;
        if (isValidSttLanguageCode(detectedCode)) {
          setSpokenLanguageCode(detectedCode);
        }

        setRecordingState('idle');
        setElapsedSeconds(0);
        setVoiceNotice(null);
        setVoiceError(null);
        setVoiceErrorKind(null);

        await appendAndProcessTurn({
          speaker: clipSpeaker,
          spokenLanguageCode: detectedCode,
          originalText: payload.transcript,
          capturedAt: captureIso,
          ...(clipTargetField ? { answeredField: clipTargetField } : {}),
        });
      } catch (err) {
        if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
        setRecordingState('idle');
        setElapsedSeconds(0);
        setVoiceNotice(null);
        if (err instanceof VoiceRequestError) {
          setVoiceError(err.classified.message);
          setVoiceErrorKind(err.classified.kind);
        } else {
          setVoiceError(
            err instanceof Error
              ? err.message
              : 'Transcription failed. Try again or switch to Type instead.'
          );
          setVoiceErrorKind('temporary');
        }
      }
    },
    [appendAndProcessTurn, getAuthToken, isGuest, storageMode, sttProvider]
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
    setVoiceErrorKind(null);
  }, [releaseMicrophone]);

  const startRecording = useCallback(async () => {
    setVoiceError(null);
    setVoiceErrorKind(null);
    setVoiceNotice(null);

    if (isGuest || storageMode === 'preview') {
      return;
    }

    if (!isOnline) {
      setVoiceError(t('newTicket.offlineNotice'));
      setVoiceErrorKind('temporary');
      return;
    }

    if (!acquireMic('new-ticket')) {
      setVoiceError(t('newTicket.micBusyByLuna'));
      setVoiceErrorKind('temporary');
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      releaseMic('new-ticket');
      setMicIssue({
        kind: 'unsupported-browser',
        title: 'In-browser recording is unavailable',
        message:
          'This browser does not support in-browser audio recording. Use Type instead or Paste / dictate below.',
        canRetryMic: false,
      });
      return;
    }

    const mimeType = pickSupportedRecorderMime();
    if (!mimeType) {
      releaseMic('new-ticket');
      setMicIssue({
        kind: 'unsupported-browser',
        title: 'Audio recording format unavailable',
        message:
          'No compatible audio recording format was found in this browser. Use Type instead or Paste / dictate below.',
        canRetryMic: false,
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        releaseMic('new-ticket');
        return;
      }

      setMicIssue(null);
      mediaStreamRef.current = stream;
      setActiveStream(stream);
      chunksRef.current = [];
      cancelledRef.current = false;
      const recordingSessionId = draftSessionIdRef.current;
      recordedMimeRef.current = mimeType;
      recordingSpeakerRef.current = speaker;
      recordingLangRef.current = spokenLanguageCode;
      recordingTargetFieldRef.current = activeQuestionRef.current?.targetField ?? null;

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
        if (mountedRef.current && recordingSessionId === draftSessionIdRef.current) {
          setRecordingState('idle');
          setElapsedSeconds(0);
          setVoiceError('Recording stopped unexpectedly. Try again or use Type instead.');
          setVoiceErrorKind('temporary');
        }
      };

      recorder.onstop = () => {
        const wasCancelled = cancelledRef.current;
        const collectedChunks = chunksRef.current;
        const finalMime = recorder.mimeType || recordedMimeRef.current || 'audio/webm';
        const clipSpeaker = recordingSpeakerRef.current;
        const clipLang = recordingLangRef.current;
        const clipTargetField = recordingTargetFieldRef.current;
        chunksRef.current = [];
        releaseMicrophone();

        if (!mountedRef.current || wasCancelled || recordingSessionId !== draftSessionIdRef.current) {
          return;
        }

        const blob = new Blob(collectedChunks, { type: finalMime });
        void transcribeRecordedBlob(
          blob,
          clipSpeaker,
          clipLang,
          clipTargetField,
          recordingSessionId
        );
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
      setMicIssue(mapMediaErrorState(err));
    }
  }, [acquireMic, isGuest, isOnline, releaseMic, releaseMicrophone, speaker, spokenLanguageCode, stopRecording, storageMode, t, transcribeRecordedBlob]);

  const handleRetryMic = useCallback(() => {
    setMicIssue(null);
    void startRecording();
  }, [startRecording]);

  const stopLiveConversation = useCallback(
    (notice?: string) => {
      setLiveState('stopping');
      stopLiveHardwareOnly();
      releaseMicrophone();
      if (mountedRef.current) {
        setLiveState('idle');
        setLiveUserPartial('');
        setLiveModelSpeaking(false);
        if (notice) {
          setVoiceNotice(notice);
        }
      }
    },
    [releaseMicrophone, stopLiveHardwareOnly]
  );

  const handleInterruptLivePlayback = useCallback(() => {
    liveSessionRef.current?.interruptPlayback();
    setLiveModelSpeaking(false);
  }, []);

  const handleLiveSpeakerChange = useCallback(
    (nextSpeaker: DraftTurnSpeaker) => {
      const prevSpeaker = liveSpeakerRef.current;
      if (liveState === 'live' && prevSpeaker !== nextSpeaker && liveSessionRef.current) {
        const flushed = liveSessionRef.current.flushAndResetTurnBuffer();
        if (flushed) {
          void appendAndProcessTurn({
            speaker: prevSpeaker,
            spokenLanguageCode: liveLangRef.current,
            originalText: flushed,
            capturedAt: new Date().toISOString(),
            ...(activeQuestionRef.current
              ? { answeredField: activeQuestionRef.current.targetField }
              : {}),
          });
          setLiveUserPartial('');
        }
      }
      liveSpeakerRef.current = nextSpeaker;
      setSpeaker(nextSpeaker);
    },
    [appendAndProcessTurn, liveState]
  );

  const startLiveConversation = useCallback(async () => {
    if (isGuest || storageMode === 'preview') return;
    if (recordingState !== 'idle' || liveState !== 'idle') return;

    setVoiceError(null);
    setVoiceErrorKind(null);
    setVoiceNotice(null);

    if (!isOnline) {
      setVoiceError(t('newTicket.offlineNotice'));
      setVoiceErrorKind('temporary');
      return;
    }

    if (
      typeof window === 'undefined' ||
      typeof WebSocket === 'undefined' ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setVoiceError(
        'Live voice conversation is unavailable in this browser. Use Record clip or Type instead.'
      );
      setVoiceErrorKind('temporary');
      return;
    }

    if (!acquireMic('new-ticket')) {
      setVoiceError(t('newTicket.micBusyByLuna'));
      setVoiceErrorKind('temporary');
      return;
    }

    const sessionId = draftSessionIdRef.current;
    setLiveState('connecting');
    setLiveUserPartial('');
    setLiveModelMessage('');
    setLiveModelSpeaking(false);

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch (err) {
      releaseMicrophone();
      if (mountedRef.current && sessionId === draftSessionIdRef.current) {
        setLiveState('idle');
        setMicIssue(mapMediaErrorState(err));
      }
      return;
    }

    if (!mountedRef.current || sessionId !== draftSessionIdRef.current) {
      stream.getTracks().forEach((tr) => tr.stop());
      releaseMicrophone();
      return;
    }

    mediaStreamRef.current = stream;
    setActiveStream(stream);
    setMicIssue(null);

    const abortController = new AbortController();
    liveTokenAbortRef.current = abortController;

    type LiveTokenResponsePayload = {
      token?: unknown;
      wsUrl?: unknown;
      model?: unknown;
      error?: unknown;
      code?: unknown;
    } | null;
    let tokenData: LiveTokenResponsePayload = null;
    let responseStatus = 0;
    try {
      const authToken = await getAuthToken();
      const resp = await fetch('/api/voice/live-token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          ownerLanguage,
          spokenLanguageCode,
        }),
        signal: abortController.signal,
      });
      responseStatus = resp.status;
      tokenData = (await resp.json().catch(() => null)) as LiveTokenResponsePayload;
      if (!resp.ok) {
        const serverErr =
          tokenData && typeof tokenData.error === 'string' && tokenData.error.trim()
            ? tokenData.error.trim()
            : 'Could not start live conversation right now. Use Record clip or Type instead.';
        const serverCode =
          tokenData && typeof tokenData.code === 'string' ? tokenData.code : '';
        throw new VoiceRequestError(
          classifyVoiceApiError({
            status: responseStatus,
            code: serverCode,
            serverError: serverErr,
            phase: 'transcribe',
          })
        );
      }
    } catch (err) {
      releaseMicrophone();
      liveTokenAbortRef.current = null;
      if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
      setLiveState('idle');
      if (err instanceof Error && err.name === 'AbortError') return;
      if (err instanceof VoiceRequestError) {
        setVoiceError(err.classified.message);
        setVoiceErrorKind(err.classified.kind);
      } else {
        setVoiceError(
          'Could not connect live conversation right now. You can still use Record clip or Type instead.'
        );
        setVoiceErrorKind('temporary');
      }
      return;
    }

    liveTokenAbortRef.current = null;
    if (!mountedRef.current || sessionId !== draftSessionIdRef.current) {
      releaseMicrophone();
      return;
    }

    const token = typeof tokenData?.token === 'string' ? tokenData.token : '';
    const wsUrl = typeof tokenData?.wsUrl === 'string' ? tokenData.wsUrl : '';
    const model = typeof tokenData?.model === 'string' ? tokenData.model : 'gemini-3.8-live';
    if (!token || !wsUrl) {
      releaseMicrophone();
      setLiveState('idle');
      setVoiceError('Live session credentials were incomplete. Use Record clip or Type instead.');
      setVoiceErrorKind('temporary');
      return;
    }

    const liveSession = new GeminiLiveBrowserSession({
      wsUrl,
      token,
      model,
      stream,
      onReady: () => {
        if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
        setLiveState('live');
        setVoiceNotice(
          'Live conversation active with Gemini 3.8 Live. Speak naturally and verify measurements before saving.'
        );
      },
      onUserTranscriptUpdate: (partial) => {
        if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
        setLiveUserPartial(partial);
      },
      onModelTranscriptUpdate: (partial) => {
        if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
        setLiveModelMessage(partial);
      },
      onTurnComplete: ({ userTranscript, modelTranscript }) => {
        if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
        setLiveUserPartial('');
        if (modelTranscript) {
          setLiveModelMessage(modelTranscript);
        }
        if (userTranscript) {
          void appendAndProcessTurn({
            speaker: liveSpeakerRef.current,
            spokenLanguageCode: liveLangRef.current,
            originalText: userTranscript,
            capturedAt: new Date().toISOString(),
            ...(activeQuestionRef.current
              ? { answeredField: activeQuestionRef.current.targetField }
              : {}),
          });
        }
      },
      onPlaybackChange: (speaking) => {
        if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
        setLiveModelSpeaking(speaking);
      },
      onError: (msg) => {
        liveSessionRef.current = null;
        releaseMicrophone();
        if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
        setLiveState('idle');
        setLiveModelSpeaking(false);
        setLiveUserPartial('');
        setVoiceError(msg);
        setVoiceErrorKind('temporary');
      },
      onClosed: (reason) => {
        liveSessionRef.current = null;
        releaseMicrophone();
        if (!mountedRef.current || sessionId !== draftSessionIdRef.current) return;
        setLiveState('idle');
        setLiveModelSpeaking(false);
        setLiveUserPartial('');
        setVoiceNotice(reason || 'Live conversation stopped. Microphone released.');
      },
    });

    liveSessionRef.current = liveSession;
    liveSession.start();
  }, [
    acquireMic,
    appendAndProcessTurn,
    getAuthToken,
    isGuest,
    isOnline,
    liveState,
    ownerLanguage,
    recordingState,
    releaseMicrophone,
    spokenLanguageCode,
    storageMode,
    t,
  ]);

  // Safe mode switching & navigation when recording or live session is active
  const requestSwitchToManual = useCallback(() => {
    if (recordingState === 'recording' || liveState !== 'idle') {
      setPendingSwitch('manual');
      return;
    }
    setPreviousCaptureView('manual');
    setView('manual');
  }, [liveState, recordingState]);

  const requestBackToDashboard = useCallback(() => {
    if (recordingState === 'recording' || liveState !== 'idle') {
      setPendingSwitch('dashboard');
      return;
    }
    void router.push('/dashboard');
  }, [liveState, recordingState, router]);

  const handleConfirmSwitchStopAndKeep = useCallback(() => {
    const target = pendingSwitch;
    setPendingSwitch(null);
    if (liveState !== 'idle') {
      stopLiveConversation('Live conversation stopped. Captured turns kept in draft.');
    }
    if (recordingState === 'recording') {
      stopRecording('user');
    }
    if (target === 'manual') {
      setPreviousCaptureView('manual');
      setView('manual');
    }
  }, [liveState, pendingSwitch, recordingState, stopLiveConversation, stopRecording]);

  const handleConfirmSwitchDiscard = useCallback(() => {
    const target = pendingSwitch;
    setPendingSwitch(null);
    if (liveState !== 'idle') {
      stopLiveConversation();
    }
    if (recordingState === 'recording') {
      cancelRecording();
    }
    if (target === 'manual') {
      setPreviousCaptureView('manual');
      setView('manual');
    } else if (target === 'dashboard') {
      void router.push('/dashboard');
    }
  }, [cancelRecording, liveState, pendingSwitch, recordingState, router, stopLiveConversation]);

  // Field change handlers (mark edited fields dirty so recalculation preserves manual work)
  const markDirty = useCallback((field: MergeFieldKey) => {
    if (!dirtyFieldsRef.current.has(field)) {
      dirtyFieldsRef.current.add(field);
      setDirtyFieldsState(new Set(dirtyFieldsRef.current));
    }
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
    const key = normalizePreservedPhraseKey(phrase);
    if (key) {
      removedPhrasesRef.current.add(key);
    }
    manualPhrasesRef.current.delete(phrase);
    setPreservedPhrases((prev) =>
      prev.filter((p) => normalizePreservedPhraseKey(p) !== key && p !== phrase)
    );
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
      setDirtyFieldsState(new Set(dirtyFieldsRef.current));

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

  const activeQuestion = useMemo(() => {
    const currentDraft: FormDraftState = {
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
    return deriveNextIntakeQuestion({
      draft: currentDraft,
      extracted,
      criticalConflicts,
      turnsCount: turns.length,
      dirtyFields: dirtyFieldsState,
      ownerLanguage,
    });
  }, [
    alteration,
    amount,
    criticalConflicts,
    customUnit,
    customerReference,
    dirtyFieldsState,
    extracted,
    garment,
    method,
    notes,
    ownerLanguage,
    pickupDeadline,
    preservedPhrases,
    turns.length,
    unit,
  ]);

  useEffect(() => {
    activeQuestionRef.current = activeQuestion;
  }, [activeQuestion]);

  const draftPreview = useMemo(
    () => ({
      garment,
      alteration,
      amount,
      unitDisplay: resolvedUnit,
      method,
      notes,
      preservedPhrases,
    }),
    [alteration, amount, garment, method, notes, preservedPhrases, resolvedUnit]
  );

  const hasDraftContent = useMemo(() => {
    return (
      turns.length > 0 ||
      Boolean(
        customerReference.trim() ||
          garment.trim() ||
          alteration.trim() ||
          amount.trim() ||
          method.trim() ||
          pickupDeadline.trim() ||
          notes.trim() ||
          preservedPhrases.length > 0
      )
    );
  }, [
    alteration,
    amount,
    customerReference,
    garment,
    method,
    notes,
    pickupDeadline,
    preservedPhrases.length,
    turns.length,
  ]);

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
        ...(storageMode === 'preview'
          ? { localOrigin: loadedFromDemoSample ? 'guest-sample' : 'guest-created' }
          : {}),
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

      const createdTicketId = created.ticket.ticketId;
      resetToBlankDraft();
      submittingLockRef.current = false;
      setSubmitting(null);
      await router.replace(`/tickets/${createdTicketId}`);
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
                <span className="hidden sm:inline">{t('common.backToQueue')}</span>
                <span className="sm:hidden">{t('header.ticketsDashboard')}</span>
              </button>
            )}

            {/* Center title + subtle shop context */}
            <div className="min-w-0 text-center">
              <div className="flex items-center justify-center gap-2">
                <h1 className="truncate text-[16px] sm:text-[18px] font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]">
                  {view === 'review' ? t('newTicket.reviewTab') : t('newTicket.title')}
                </h1>
                {isGuest && (
                  <span className="inline-flex shrink-0 items-center rounded-[5px] border border-[var(--fx-ink)]/40 bg-[var(--fx-gold)]/55 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.04em] text-[var(--fx-ink)]">
                    {t('header.guestDemo')}
                  </span>
                )}
              </div>
              <p className="hidden sm:block truncate text-[11px] font-medium text-[var(--fx-ink-muted)]">
                {shop.shopName} · <span className="font-mono tabular-nums">{shop.shopCode}</span>
              </p>
            </div>

            {/* Right: Language switcher + Intentional Discard / New blank + Mode switcher */}
            <div className="flex items-center gap-2 shrink-0">
              <div className="hidden md:block">
                <LanguageSwitcher compact />
              </div>

              {hasDraftContent && recordingState === 'idle' && liveState === 'idle' && !submitting && (
                <button
                  type="button"
                  onClick={() => setPendingDiscard(true)}
                  className="fx-focus inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/25 bg-[var(--fx-cream)] px-2.5 sm:px-3 py-2 text-xs font-semibold text-[var(--fx-ink-muted)] whitespace-nowrap hover:border-[var(--fx-ink)] hover:text-[var(--fx-ink)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('newTicket.discard')}</span>
                </button>
              )}

              {view === 'voice' && (
                <button
                  type="button"
                  onClick={requestSwitchToManual}
                  className="fx-focus inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/30 bg-[var(--fx-cream-card)] px-3 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-[var(--fx-ink)] whitespace-nowrap transition-colors duration-150 hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35"
                >
                  <Keyboard className="h-4 w-4 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                  <span>{t('newTicket.manualTab')}</span>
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
                  <span>{t('newTicket.voiceTab')}</span>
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
                      <span>{t('newTicket.manualTab')}</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                      <span>{t('newTicket.voiceTab')}</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
          {!isOnline && !isGuest && (
            <div
              role="status"
              className="border-t border-[var(--fx-ink-line)] bg-[var(--fx-gold)]/35 px-4 py-2 text-center text-xs font-bold text-[var(--fx-ink)] flex items-center justify-center gap-2"
            >
              <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t('newTicket.offlineNotice')}</span>
            </div>
          )}
        </header>

        {/* Active screen inside the fixed-height shell */}
        <main className="flex flex-1 min-h-0 flex-col overflow-hidden">
          {view === 'voice' && (
            <VoiceCaptureStage
              isGuest={isGuest}
              onLoadGuestSample={handleLoadGuestSample}
              speaker={speaker}
              onSpeakerChange={handleLiveSpeakerChange}
              spokenLanguageCode={spokenLanguageCode}
              onSpokenLanguageCodeChange={setSpokenLanguageCode}
              sttProvider={sttProvider}
              onSttProviderChange={setSttProvider}
              recordingState={recordingState}
              elapsedSeconds={elapsedSeconds}
              activeStream={activeStream}
              micUnavailableReason={micIssue?.message ?? null}
              micIssue={micIssue}
              voiceError={voiceError}
              voiceErrorKind={voiceErrorKind}
              voiceNotice={voiceNotice}
              draftSyncStatus={draftSyncStatus}
              combinedTranscriptLength={combinedTurns.length}
              turns={turns}
              timezone={timezone}
              ownerLanguage={ownerLanguage}
              canReview={canReviewFromVoice}
              draftPreview={draftPreview}
              activeQuestion={activeQuestion}
              liveState={liveState}
              liveUserPartial={liveUserPartial}
              liveModelMessage={liveModelMessage}
              liveModelSpeaking={liveModelSpeaking}
              onStartLive={() => void startLiveConversation()}
              onStopLive={() => stopLiveConversation()}
              onInterruptLivePlayback={handleInterruptLivePlayback}
              onAnswerQuestion={(answer, targetField) =>
                void appendAndProcessTurn({
                  speaker,
                  spokenLanguageCode,
                  originalText: answer,
                  capturedAt: new Date().toISOString(),
                  answeredField: targetField,
                })
              }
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
                  ...(activeQuestion ? { answeredField: activeQuestion.targetField } : {}),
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

        {/* Safe transition modal when attempting to switch modes or leave while recording or live */}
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
                  {liveState !== 'idle'
                    ? 'Live conversation in progress'
                    : `Recording in progress (00:${String(Math.min(elapsedSeconds, MAX_RECORDING_SECONDS)).padStart(2, '0')})`}
                </h2>
                <p className="text-sm leading-relaxed text-[var(--fx-ink-muted)]">
                  {liveState !== 'idle'
                    ? pendingSwitch === 'manual'
                      ? 'Stop the live dialogue and keep captured turns while switching to manual entry, or stay in the live session.'
                      : 'Leaving this ticket will stop the active live conversation and release the microphone.'
                    : pendingSwitch === 'manual'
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
                    {liveState !== 'idle'
                      ? 'Stop live & keep turns, switch to manual'
                      : 'Stop & keep clip, switch to manual'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleConfirmSwitchDiscard}
                  className="fx-focus inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] border-[1.5px] border-red-700 bg-red-50 px-4 py-2.5 text-sm font-bold text-red-900 hover:bg-red-100"
                >
                  {liveState !== 'idle'
                    ? pendingSwitch === 'manual'
                      ? 'Stop live & switch to manual'
                      : 'Stop live & leave to dashboard'
                    : pendingSwitch === 'manual'
                      ? 'Discard clip & switch to manual'
                      : 'Discard clip & leave to dashboard'}
                </button>

                <button
                  type="button"
                  onClick={() => setPendingSwitch(null)}
                  className="fx-focus inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] border border-[var(--fx-ink)]/35 bg-white px-4 py-2.5 text-sm font-semibold text-[var(--fx-ink)] hover:border-[var(--fx-ink)]"
                >
                  {liveState !== 'idle' ? 'Keep live conversation' : 'Keep recording'}
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Intentional discard confirmation modal */}
        {pendingDiscard && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="discard-draft-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          >
            <div className="w-full max-w-md rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-5 sm:p-6 fx-editorial-shadow space-y-4">
              <div className="space-y-1.5">
                <h2
                  id="discard-draft-title"
                  className="text-lg font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]"
                >
                  Start a blank ticket?
                </h2>
                <p className="text-sm leading-relaxed text-[var(--fx-ink-muted)]">
                  This clears the current transcript and draft fields and starts a fresh ticket with a new ID.
                </p>
              </div>

              <div className="flex flex-col gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={resetToBlankDraft}
                  className="fx-focus inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] border-[1.5px] border-red-700 bg-red-50 px-4 py-2.5 text-sm font-bold text-red-900 hover:bg-red-100"
                >
                  Discard draft &amp; start blank
                </button>
                <button
                  type="button"
                  onClick={() => setPendingDiscard(false)}
                  className="fx-focus inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] border border-[var(--fx-ink)]/35 bg-white px-4 py-2.5 text-sm font-semibold text-[var(--fx-ink)] hover:border-[var(--fx-ink)]"
                >
                  Keep editing current draft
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
