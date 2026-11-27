'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Languages,
  Loader2,
  Mic,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { SupportedLanguage } from '@/lib/types';
import {
  fileExtensionForAudioMime,
  getLanguageDisplayLabel,
  isExtractedVoiceDraft,
  MAX_RECORDING_SECONDS,
  MAX_TRANSCRIPT_CHARS,
  PREFERRED_RECORDER_MIME_TYPES,
  SUPPORTED_STT_LANGUAGES,
  validateAudioUpload,
  validateTranscriptInput,
  type ExtractedVoiceDraft,
  type FieldConflict,
  type MergeFieldKey,
  type SarvamSttLanguageCode,
} from '@/lib/voice-intake';

interface VoiceIntakePanelProps {
  getAuthToken: () => Promise<string>;
  ownerLanguage: SupportedLanguage;
  timezone: string;
  capturedAt: string;
  transcript: string;
  onTranscriptChange: (value: string) => void;
  spokenLanguageCode: SarvamSttLanguageCode;
  onSpokenLanguageCodeChange: (code: SarvamSttLanguageCode) => void;
  extracted: ExtractedVoiceDraft | null;
  conflicts: FieldConflict[];
  onRecordingCaptured: (params: {
    capturedAt: string;
    transcript: string;
    detectedLanguageCode: string;
  }) => void;
  onExtracted: (draft: ExtractedVoiceDraft) => void;
  onResolveConflict: (field: MergeFieldKey, useExtracted: boolean) => void;
  onApplyCustomerReference: (value: string) => void;
  onClearIntake: () => void;
}

const MISSING_FIELD_LABELS: Record<string, string> = {
  garment: 'Garment',
  alteration: 'Alteration',
  measurement: 'Amount / measurement',
  method: 'Method / finish',
};

function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.min(seconds, MAX_RECORDING_SECONDS));
  return `00:${String(safe).padStart(2, '0')}`;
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

function mapMediaErrorMessage(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Microphone access was blocked. Allow microphone permission in your browser settings, or dictate/type the instruction in the box below.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was found on this device. You can type, paste, or dictate directly in the transcript box below.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your microphone is busy in another app. Close the other app or type/dictate below.';
  }
  return 'Could not start microphone recording in this browser. You can still dictate or type the instruction below.';
}

export function VoiceIntakePanel({
  getAuthToken,
  ownerLanguage,
  timezone,
  capturedAt,
  transcript,
  onTranscriptChange,
  spokenLanguageCode,
  onSpokenLanguageCodeChange,
  extracted,
  conflicts,
  onRecordingCaptured,
  onExtracted,
  onResolveConflict,
  onApplyCustomerReference,
  onClearIntake,
}: VoiceIntakePanelProps) {
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [extracting, setExtracting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [appliedCustomerRefNote, setAppliedCustomerRefNote] = useState<string | null>(null);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelledRef = useRef(false);
  const mountedRef = useRef(true);
  const recordedMimeRef = useRef<string>('audio/webm');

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
          // Ignore track stop failures during teardown
        }
      }
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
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

  const runExtraction = useCallback(
    async (
      textToExtract: string,
      langCode: string,
      captureIso: string
    ) => {
      const validated = validateTranscriptInput(textToExtract);
      if (!validated.ok) {
        setError(validated.error);
        return;
      }

      setExtracting(true);
      setError(null);
      setAppliedCustomerRefNote(null);

      try {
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
        });

        const rawPayload = (await response.json().catch(() => null)) as
          | Record<string, unknown>
          | null;
        const serverError =
          rawPayload && typeof rawPayload.error === 'string' && rawPayload.error.trim()
            ? rawPayload.error.trim()
            : '';

        if (!response.ok) {
          throw new Error(
            serverError ||
              'Could not extract ticket details right now. You can edit the form manually below.'
          );
        }

        if (!isExtractedVoiceDraft(rawPayload)) {
          throw new Error(
            serverError ||
              'Extraction returned an unexpected response. Your transcript is still intact — you can fill the form manually below.'
          );
        }

        if (!mountedRef.current) return;
        onExtracted(rawPayload);
        setNotice(
          'Draft fields updated below. Review every detail carefully before saving the ticket.'
        );
      } catch (err) {
        if (!mountedRef.current) return;
        setNotice(null);
        setError(
          err instanceof Error
            ? err.message
            : 'Could not extract ticket details right now. You can still fill the form manually.'
        );
      } finally {
        if (mountedRef.current) {
          setExtracting(false);
        }
      }
    },
    [getAuthToken, onExtracted, ownerLanguage, timezone]
  );

  const transcribeRecordedBlob = useCallback(
    async (blob: Blob) => {
      const validation = validateAudioUpload(blob.size, blob.type || recordedMimeRef.current);
      if (!validation.ok) {
        setRecordingState('idle');
        setError(validation.error);
        return;
      }

      setRecordingState('transcribing');
      setError(null);
      setNotice('Transcribing recording...');

      try {
        const token = await getAuthToken();
        const formData = new FormData();
        const ext = fileExtensionForAudioMime(validation.normalizedMime);
        formData.append('file', blob, `instruction.${ext}`);
        formData.append('languageCode', spokenLanguageCode);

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
              'Could not transcribe the recording. Try again or type the instruction below.'
          );
        }

        if (!mountedRef.current) return;

        const captureIso = payload.capturedAt || new Date().toISOString();
        const detectedCode = payload.detectedLanguageCode || spokenLanguageCode;

        onRecordingCaptured({
          capturedAt: captureIso,
          transcript: payload.transcript,
          detectedLanguageCode: detectedCode,
        });

        setRecordingState('idle');
        setNotice('Transcript captured. Extracting ticket details...');

        await runExtraction(payload.transcript, detectedCode, captureIso);
      } catch (err) {
        if (!mountedRef.current) return;
        setRecordingState('idle');
        setNotice(null);
        setError(
          err instanceof Error
            ? err.message
            : 'Transcription failed. You can still type, paste, or dictate below.'
        );
      }
    },
    [getAuthToken, onRecordingCaptured, runExtraction, spokenLanguageCode]
  );

  const stopRecording = useCallback((reason?: 'limit' | 'user') => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      releaseMicrophone();
      setRecordingState('idle');
      return;
    }
    if (reason === 'limit') {
      setNotice(`Reached the ${MAX_RECORDING_SECONDS}s short-clip limit — transcribing now.`);
    }
    try {
      recorder.stop();
    } catch {
      releaseMicrophone();
      setRecordingState('idle');
    }
  }, [releaseMicrophone]);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    chunksRef.current = [];
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore stop failure on cancel
      }
    }
    releaseMicrophone();
    setRecordingState('idle');
    setElapsedSeconds(0);
    setNotice('Recording cancelled. Microphone released.');
    setError(null);
  }, [releaseMicrophone]);

  const startRecording = useCallback(async () => {
    setError(null);
    setNotice(null);
    setAppliedCustomerRefNote(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError(
        'In-browser voice recording is not supported on this browser. Type, paste, or use Wispr Flow dictation in the transcript box below.'
      );
      return;
    }

    const mimeType = pickSupportedRecorderMime();
    if (!mimeType) {
      setError(
        'This browser does not support a compatible audio recording format. Type, paste, or dictate in the box below.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      mediaStreamRef.current = stream;
      chunksRef.current = [];
      cancelledRef.current = false;
      recordedMimeRef.current = mimeType;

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
          setError('Recording stopped unexpectedly. Please try again or type below.');
        }
      };

      recorder.onstop = () => {
        const wasCancelled = cancelledRef.current;
        const collectedChunks = chunksRef.current;
        const finalMime = recorder.mimeType || recordedMimeRef.current || 'audio/webm';
        chunksRef.current = [];
        releaseMicrophone();

        if (!mountedRef.current || wasCancelled) {
          return;
        }

        const blob = new Blob(collectedChunks, { type: finalMime });
        void transcribeRecordedBlob(blob);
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
      setError(mapMediaErrorMessage(err));
    }
  }, [releaseMicrophone, stopRecording, transcribeRecordedBlob]);

  const handleManualExtract = () => {
    void runExtraction(transcript, spokenLanguageCode, capturedAt);
  };

  const handleUseOptionalCustomer = (label: string, value: string) => {
    onApplyCustomerReference(value);
    setAppliedCustomerRefNote(`Copied "${value}" (${label}) into Customer reference below.`);
  };

  const isBusy = recordingState !== 'idle' || extracting;
  const validExtracted = isExtractedVoiceDraft(extracted) ? extracted : null;
  const optionalCustomer = validExtracted?.optionalCustomerMention;
  const optionalName = typeof optionalCustomer?.name === 'string' ? optionalCustomer.name : '';
  const optionalOrderRef =
    typeof optionalCustomer?.orderReference === 'string' ? optionalCustomer.orderReference : '';
  const optionalPhone = typeof optionalCustomer?.phone === 'string' ? optionalCustomer.phone : '';
  const hasOptionalMention = Boolean(optionalName || optionalOrderRef || optionalPhone);
  const contradictions = Array.isArray(validExtracted?.contradictions)
    ? validExtracted.contradictions
    : [];
  const missingFields = Array.isArray(validExtracted?.missingFields)
    ? validExtracted.missingFields
    : [];
  const ambiguities = Array.isArray(validExtracted?.ambiguities)
    ? validExtracted.ambiguities
    : [];

  return (
    <section
      aria-labelledby="voice-intake-heading"
      className="mt-7 rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-5 sm:p-6 fx-editorial-shadow-sm space-y-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2
            id="voice-intake-heading"
            className="text-lg sm:text-[20px] font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]"
          >
            Voice or dictated intake
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-[var(--fx-ink-muted)]">
            Ask the customer for permission before recording. Audio may be transcribed with Sarvam or Groq and is never stored.
          </p>
        </div>

        <div className="w-full sm:w-auto sm:min-w-[210px]">
          <label
            htmlFor="voice-spoken-language"
            className="block text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--fx-ink-muted)]"
          >
            Customer language
          </label>
          <select
            id="voice-spoken-language"
            value={spokenLanguageCode}
            disabled={recordingState === 'recording' || recordingState === 'transcribing'}
            onChange={(e) => onSpokenLanguageCodeChange(e.target.value as SarvamSttLanguageCode)}
            className="fx-focus mt-1 min-h-[44px] w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3 py-2 text-sm font-semibold text-[var(--fx-ink)] disabled:opacity-60"
          >
            {SUPPORTED_STT_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Primary Record / Active Recording Control Bar */}
      {recordingState === 'recording' ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-[10px] border-[1.5px] border-red-700 bg-red-50/85 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span
                className="h-3 w-3 rounded-full bg-red-600 animate-pulse"
                aria-hidden="true"
              />
              <span className="text-sm font-extrabold text-red-950">
                Recording customer instruction
              </span>
            </div>
            <span className="tabular-nums text-sm font-extrabold text-red-950">
              {formatElapsed(elapsedSeconds)} / {formatElapsed(MAX_RECORDING_SECONDS)}
            </span>
          </div>

          <p className="text-xs font-medium text-red-900">
            Keep clips short (auto-stops at {MAX_RECORDING_SECONDS}s). Tap Stop when the customer finishes speaking.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => stopRecording('user')}
              className="fx-focus inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm font-bold text-[var(--fx-cream)] transition-all hover:bg-[#2A2724]"
            >
              <Square className="h-4 w-4 fill-current text-[var(--fx-gold)]" aria-hidden="true" />
              <span>Stop &amp; transcribe</span>
            </button>

            <button
              type="button"
              onClick={cancelRecording}
              className="fx-focus inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-4 py-2.5 text-sm font-bold text-[var(--fx-ink)] hover:bg-[var(--fx-cream)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Cancel</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void startRecording()}
            className="fx-focus inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2.5 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-3 text-[15px] font-bold text-[var(--fx-cream)] transition-all hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] disabled:opacity-60"
          >
            {recordingState === 'transcribing' ? (
              <Loader2 className="h-4 w-4 animate-spin text-[var(--fx-gold)]" aria-hidden="true" />
            ) : (
              <Mic className="h-4 w-4 text-[var(--fx-gold)]" aria-hidden="true" />
            )}
            <span>
              {recordingState === 'transcribing'
                ? 'Transcribing clip...'
                : 'Record customer instruction'}
            </span>
          </button>

          <span className="text-xs font-medium text-[var(--fx-ink-muted)]">
            Up to {MAX_RECORDING_SECONDS}s per clip · phone or desktop mic
          </span>
        </div>
      )}

      {/* Always-available editable transcript box for typing, pasting, or Wispr Flow Pro dictation */}
      <div className="space-y-2 border-t border-[var(--fx-ink-line)] pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label
            htmlFor="voice-transcript-input"
            className="block text-sm font-bold text-[var(--fx-ink)]"
          >
            Editable transcript
          </label>
          <span className="text-xs tabular-nums text-[var(--fx-ink-muted)]">
            {transcript.length} / {MAX_TRANSCRIPT_CHARS}
          </span>
        </div>

        <textarea
          id="voice-transcript-input"
          rows={3}
          maxLength={MAX_TRANSCRIPT_CHARS}
          value={transcript}
          onChange={(e) => {
            onTranscriptChange(e.target.value);
            if (error) setError(null);
          }}
          placeholder="Record above, paste a message, or dictate directly here with Wispr Flow Pro (e.g., Silk saree blouse sleeves shorten by 1/4 inch, fold only, do not cut, pickup tomorrow evening)"
          className="fx-focus w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium leading-relaxed text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/60"
        />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isBusy || !transcript.trim()}
              onClick={handleManualExtract}
              className="fx-focus inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)] px-4 py-2.5 text-sm font-bold text-[var(--fx-ink)] transition-all hover:-translate-y-0.5 fx-editorial-shadow-xs disabled:opacity-55 disabled:hover:translate-y-0"
            >
              {extracting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{extracting ? 'Extracting details...' : 'Extract ticket details'}</span>
            </button>

            {(transcript.trim() || extracted) && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  setAppliedCustomerRefNote(null);
                  onClearIntake();
                }}
                className="fx-focus inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[8px] border-[1.5px] border-[var(--fx-ink)]/35 bg-white px-3.5 py-2 text-xs font-bold text-[var(--fx-ink-muted)] hover:border-[var(--fx-ink)] hover:text-[var(--fx-ink)] disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear transcript</span>
              </button>
            )}
          </div>

          <p className="text-xs text-[var(--fx-ink-muted)]">
            Manual entry below always stays active. Nothing is auto-saved.
          </p>
        </div>
      </div>

      {/* Status & Error feedback */}
      {notice && !error && (
        <div
          role="status"
          className="rounded-[8px] border border-[var(--fx-ink)]/25 bg-white px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[var(--fx-ink)]"
        >
          {notice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-[10px] border-[1.5px] border-red-700 bg-red-50 px-4 py-3 text-xs sm:text-sm font-semibold text-red-900"
        >
          {error}
        </div>
      )}

      {/* Review callouts after extraction */}
      {validExtracted && (
        <div className="space-y-3.5 border-t border-[var(--fx-ink-line)] pt-4">
          {/* Original vs Translated transcript side-by-side / stacked */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-[10px] border border-[var(--fx-ink)]/30 bg-white p-3.5">
              <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--fx-ink-muted)]">
                <Languages className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Original transcript ({getLanguageDisplayLabel(validExtracted.spokenLanguageCode)})</span>
              </p>
              <p className="mt-1.5 text-sm font-medium leading-relaxed text-[var(--fx-ink)]">
                {validExtracted.originalTranscript}
              </p>
            </div>

            <div className="rounded-[10px] border border-[var(--fx-ink)]/30 bg-[var(--fx-lilac)]/30 p-3.5">
              <p className="text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--fx-ink-muted)]">
                {validExtracted.wasTranslated
                  ? `Translated for shop (${validExtracted.translatedLanguage === 'ta' ? 'Tamil' : 'English'})`
                  : 'Shop working text (no translation needed)'}
              </p>
              <p className="mt-1.5 text-sm font-medium leading-relaxed text-[var(--fx-ink)]">
                {validExtracted.translatedText}
              </p>
            </div>
          </div>

          {/* Contradictions (highest priority) */}
          {contradictions.length > 0 && (
            <div
              role="alert"
              className="rounded-[10px] border-[1.5px] border-red-700 bg-red-50 p-3.5 space-y-1.5"
            >
              <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.04em] text-red-900">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Conflicting instruction detected — verify before cutting</span>
              </p>
              <ul className="list-disc pl-5 text-xs sm:text-sm font-semibold text-red-950 space-y-1">
                {contradictions.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Relative / ambiguous pickup warning */}
          {validExtracted.pickupNeedsReview && (
            <div className="rounded-[10px] border-[1.5px] border-amber-700 bg-amber-50 p-3.5 space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.04em] text-amber-950">
                <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Pickup deadline needs your confirmation</span>
              </p>
              <p className="text-xs sm:text-sm font-medium text-amber-950">
                Customer mentioned{' '}
                <span className="font-extrabold">
                  &ldquo;{validExtracted.pickupReviewQuote || 'a relative time'}&rdquo;
                </span>
                . Pick the exact pickup date and time in{' '}
                <span className="font-bold">{timezone}</span> below — we did not guess a deadline.
              </p>
            </div>
          )}

          {/* Missing critical fields & ambiguities */}
          {(missingFields.length > 0 || ambiguities.length > 0) && (
            <div className="rounded-[10px] border border-[var(--fx-ink)]/40 bg-white p-3.5 space-y-2">
              {missingFields.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--fx-ink)]">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                    <span>Missing critical fields (fill below before saving):</span>
                  </p>
                  <p className="mt-1 text-xs sm:text-sm font-bold text-amber-900">
                    {missingFields
                      .map((key) => MISSING_FIELD_LABELS[key] || key)
                      .join(' · ')}
                  </p>
                </div>
              )}

              {ambiguities.length > 0 && (
                <div className="pt-1">
                  <p className="text-xs font-extrabold text-[var(--fx-ink-muted)]">
                    Notes to clarify with the customer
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

          {/* Non-destructive conflict resolution when manual edits exist */}
          {conflicts.length > 0 && (
            <div className="rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream)] p-3.5 space-y-2.5">
              <p className="text-xs font-extrabold text-[var(--fx-ink)]">
                Your manual edits were kept. Choose if you want to replace any field with the extracted value:
              </p>
              <div className="space-y-2">
                {conflicts.map((conflict) => (
                  <div
                    key={conflict.field}
                    className="flex flex-col gap-2 rounded-[8px] border border-[var(--fx-ink)]/25 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="text-xs sm:text-sm">
                      <p className="font-extrabold text-[var(--fx-ink)]">{conflict.label}</p>
                      <p className="text-[var(--fx-ink-muted)]">
                        Yours: <span className="font-semibold text-[var(--fx-ink)]">{conflict.currentValue}</span>
                      </p>
                      <p className="text-[var(--fx-ink-muted)]">
                        Extracted: <span className="font-semibold text-[var(--fx-ink)]">{conflict.extractedValue}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onResolveConflict(conflict.field, true)}
                        className="fx-focus inline-flex min-h-[38px] items-center gap-1 rounded-[6px] border border-[var(--fx-ink)] bg-[var(--fx-gold)] px-3 py-1.5 text-xs font-bold text-[var(--fx-ink)]"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Use extracted</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onResolveConflict(conflict.field, false)}
                        className="fx-focus inline-flex min-h-[38px] items-center rounded-[6px] border border-[var(--fx-ink)]/35 bg-white px-3 py-1.5 text-xs font-bold text-[var(--fx-ink-muted)] hover:text-[var(--fx-ink)]"
                      >
                        Keep mine
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Optional spoken customer details — clearly optional, never required */}
          {hasOptionalMention && (
            <div className="rounded-[10px] border border-[var(--fx-ink)]/30 bg-white p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--fx-ink)]">
                  <UserPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Optional customer details heard (phone is never required)</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {optionalName && (
                  <button
                    type="button"
                    onClick={() => handleUseOptionalCustomer('name', optionalName)}
                    className="fx-focus inline-flex min-h-[38px] items-center gap-1.5 rounded-[6px] border border-[var(--fx-ink)]/40 bg-[var(--fx-cream)] px-3 py-1.5 text-xs font-bold text-[var(--fx-ink)] hover:border-[var(--fx-ink)]"
                  >
                    <span>Use name: {optionalName}</span>
                  </button>
                )}
                {optionalOrderRef && (
                  <button
                    type="button"
                    onClick={() => handleUseOptionalCustomer('order ref', optionalOrderRef)}
                    className="fx-focus inline-flex min-h-[38px] items-center gap-1.5 rounded-[6px] border border-[var(--fx-ink)]/40 bg-[var(--fx-cream)] px-3 py-1.5 text-xs font-bold text-[var(--fx-ink)] hover:border-[var(--fx-ink)]"
                  >
                    <span>Use ref: {optionalOrderRef}</span>
                  </button>
                )}
                {optionalPhone && (
                  <button
                    type="button"
                    onClick={() => handleUseOptionalCustomer('phone', optionalPhone)}
                    className="fx-focus inline-flex min-h-[38px] items-center gap-1.5 rounded-[6px] border border-[var(--fx-ink)]/40 bg-[var(--fx-cream)] px-3 py-1.5 text-xs font-bold text-[var(--fx-ink)] hover:border-[var(--fx-ink)]"
                  >
                    <span>Use phone: {optionalPhone}</span>
                  </button>
                )}
              </div>
              {appliedCustomerRefNote && (
                <p className="text-xs font-semibold text-emerald-900">{appliedCustomerRefNote}</p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
